import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  approveMediaOrder, createMediaOrder, mediaOrderQuote, rejectMediaOrder, toPublicMediaOrder,
  type RunOrderJob,
} from "./mediaOrders";

type Row = Record<string, unknown>;

/** Minimal in-memory Supabase query builder for the media_orders tables. */
function fakeClient(): { svc: SupabaseClient; tables: Record<string, Row[]>; inserts: Array<{ table: string; row: Row }> } {
  const tables: Record<string, Row[]> = { media_orders: [], media_jobs: [], audit_logs: [] };
  const inserts: Array<{ table: string; row: Row }> = [];
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row | Row[]; filters: Array<(row: Row) => boolean>; mode: "many" | "single" | "maybe" } = { op: "select", filters: [], mode: "many" };
    const execute = () => {
      if (state.op === "insert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        const created = list.map(row => {
          const next = { ...row };
          if (!next.id) next.id = state.mode === "single" || table === "media_orders" ? crypto.randomUUID() : crypto.randomUUID();
          if (!next.created_at) next.created_at = new Date().toISOString();
          rows().push(next);
          inserts.push({ table, row: next });
          return { ...next };
        });
        return state.mode === "many" ? created : created[0] ?? null;
      }
      if (state.op === "update") {
        const changed = rows().filter(row => state.filters.every(filter => filter(row)));
        for (const row of changed) Object.assign(row, state.payload ?? {});
        return changed;
      }
      return rows().filter(row => state.filters.every(filter => filter(row)));
    };
    const query = {
      select() { return query; },
      insert(payload: Row | Row[]) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      order() { return query; },
      limit() { return query; },
      maybeSingle() { state.mode = "maybe"; return query; },
      single() { state.mode = "single"; return query; },
      then(resolve: (value: { data: unknown; error: null }) => unknown) {
        const data = execute();
        const result = state.mode === "many" ? data : Array.isArray(data) ? data[0] ?? null : data;
        return Promise.resolve({ data: result, error: null }).then(resolve);
      },
    };
    return query;
  };
  return { svc: { from } as unknown as SupabaseClient, tables, inserts };
}

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ADMIN_ID = "22222222-2222-4222-8222-222222222222";

describe("separate paid video/music orders", () => {
  it("quotes a separate price for video and music, in Rial", () => {
    const video = mediaOrderQuote("video.generate");
    const music = mediaOrderQuote("music.generate");
    expect(video.priceMinor).toBeGreaterThan(0);
    expect(music.priceMinor).toBeGreaterThan(0);
    expect(video.currency).toBe("IRR");
    expect(video.kind).toBe("video.generate");
  });

  it("creates a pending invoice and does not run any job before the owner approves it", async () => {
    const { svc, tables } = fakeClient();
    const created = await createMediaOrder(svc, { ownerId: OWNER_ID, kind: "video.generate", prompt: "غروب در ساحل" });
    expect("error" in created).toBe(false);
    if ("error" in created) return;
    expect(created.order.status).toBe("pending_owner_approval");
    expect(created.order.priceMinor).toBe(mediaOrderQuote("video.generate").priceMinor);
    expect(tables.media_jobs).toHaveLength(0);

    // Rejecting the invoice never creates or runs a job.
    const runJob = vi.fn<RunOrderJob>();
    const rejected = await rejectMediaOrder(svc, created.order.id, ADMIN_ID);
    expect("error" in rejected).toBe(false);
    if (!("error" in rejected)) expect(rejected.order.status).toBe("rejected");
    expect(runJob).not.toHaveBeenCalled();
    expect(tables.media_jobs).toHaveLength(0);
  });

  it("runs the job for the invoice owner only after the owner approves and marks it completed", async () => {
    const { svc, tables } = fakeClient();
    const created = await createMediaOrder(svc, { ownerId: OWNER_ID, kind: "music.generate", prompt: "یک قطعهٔ آرام" });
    if ("error" in created) throw new Error("create failed");
    const runJob = vi.fn<RunOrderJob>(async (_svc, _job) => ({
      status: "succeeded", provider: "Test", adapter: "test", outputId: "o1", storagePath: "p", mimeType: "audio/mpeg",
    }));
    const approved = await approveMediaOrder(svc, { id: created.order.id, adminId: ADMIN_ID, runJob });
    expect("error" in approved).toBe(false);
    if ("error" in approved) return;
    expect(runJob).toHaveBeenCalledTimes(1);
    const [calledSvc, job, opts] = runJob.mock.calls[0];
    expect(calledSvc).toBe(svc);
    expect(job.owner_id).toBe(OWNER_ID);
    expect(job.kind).toBe("music.generate");
    expect(opts).toEqual({ allowAllProviders: false });
    expect(approved.order.status).toBe("completed");
    expect(approved.order.jobId).toBeTruthy();
    expect(tables.media_jobs).toHaveLength(1);
    expect(tables.media_jobs[0].owner_id).toBe(OWNER_ID);
    expect(tables.media_jobs[0].estimated_credits).toBe(0);

    // A second approval does nothing: the same invoice is never run twice.
    await approveMediaOrder(svc, { id: created.order.id, adminId: ADMIN_ID, runJob });
    expect(runJob).toHaveBeenCalledTimes(1);
    expect(toPublicMediaOrder(approved.order).priceMinor).toBe(mediaOrderQuote("music.generate").priceMinor);
  });
});
