import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MODEL_TEST_BATCH_PER_TICK, advanceModelTestRun, planModelTestBatch, processModelTestRun,
  startModelTestRun, type ModelTestRun,
} from "./modelTestRuns";

type Row = Record<string, unknown>;

function fakeClient(): { svc: SupabaseClient; tables: Record<string, Row[]> } {
  const tables: Record<string, Row[]> = { ai_model_test_runs: [], audit_logs: [] };
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row; filters: Array<(row: Row) => boolean>; mode: "many" | "single" | "maybe" } = { op: "select", filters: [], mode: "many" };
    const execute = () => {
      if (state.op === "insert") {
        const next = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...(state.payload ?? {}) };
        rows().push(next);
        return { ...next };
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
      insert(payload: Row) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      order() { return query; },
      limit() { return query; },
      maybeSingle() { state.mode = "maybe"; return query; },
      single() { state.mode = "single"; return query; },
      then(resolve: (value: { data: unknown; error: null }) => unknown) {
        const data = execute();
        const shaped = state.mode === "many" ? (Array.isArray(data) ? data : [data]) : Array.isArray(data) ? data[0] ?? null : data;
        return Promise.resolve({ data: shaped, error: null }).then(resolve);
      },
    };
    return query;
  };
  return { svc: { from } as unknown as SupabaseClient, tables };
}

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ids = Array.from({ length: MODEL_TEST_BATCH_PER_TICK + 3 }, (_, index) => crypto.randomUUID());

describe("model test background runs", () => {
  it("plans a bounded batch per tick and advances counts until complete", () => {
    const first = planModelTestBatch(ids, MODEL_TEST_BATCH_PER_TICK);
    expect(first.batch).toHaveLength(MODEL_TEST_BATCH_PER_TICK);
    expect(first.rest).toHaveLength(3);
    expect(MODEL_TEST_BATCH_PER_TICK).toBeLessThanOrEqual(12);

    const base: ModelTestRun = {
      id: "run-1", status: "running", total: 2, done: 0, remainingIds: ["a", "b"],
      startedAt: "2026-12-19T10:00:00.000Z", updatedAt: "2026-12-19T10:00:00.000Z",
      finishedAt: null, error: null, actorId: OWNER_ID,
    };
    const middle = advanceModelTestRun(base, ["a"], Date.parse("2026-12-19T10:01:00.000Z"));
    expect(middle).toMatchObject({ status: "running", done: 1 });
    expect(middle.remainingIds).toEqual(["b"]);
    const end = advanceModelTestRun(middle, ["b"], Date.parse("2026-12-19T10:02:00.000Z"));
    expect(end).toMatchObject({ status: "completed", done: 2 });
    expect(end.remainingIds).toEqual([]);
    expect(end.finishedAt).toBe("2026-12-19T10:02:00.000Z");
  });

  it("starts a server run and finishes it on later cron ticks without any browser request", async () => {
    const { svc } = fakeClient();
    const started = await startModelTestRun(svc, { actorId: OWNER_ID, modelIds: ids });
    expect("error" in started).toBe(false);
    if ("error" in started) return;
    expect(started.run.status).toBe("running");
    expect(started.run.total).toBe(ids.length);

    const calls: string[][] = [];
    const runModels = async (_svc: SupabaseClient, batch: string[]) => {
      calls.push(batch);
      return [];
    };

    const firstTick = await processModelTestRun(svc, { runModels });
    expect(firstTick.processed).toBe(MODEL_TEST_BATCH_PER_TICK);
    expect(firstTick.run).toMatchObject({ status: "running", done: MODEL_TEST_BATCH_PER_TICK });
    expect(firstTick.run?.remainingIds).toHaveLength(3);
    expect(calls.flat()).toEqual(ids.slice(0, MODEL_TEST_BATCH_PER_TICK));

    const secondTick = await processModelTestRun(svc, { runModels });
    expect(secondTick.processed).toBe(3);
    expect(secondTick.run).toMatchObject({ status: "completed", done: ids.length });
    expect(secondTick.run?.remainingIds).toEqual([]);
    expect(calls.flat()).toEqual(ids);

    // A completed run is not processed again.
    const callsBefore = calls.length;
    const third = await processModelTestRun(svc, { runModels });
    expect(third.processed).toBe(0);
    expect(calls).toHaveLength(callsBefore);
  });

  it("cancels the previous running run when a new run starts", async () => {
    const { svc, tables } = fakeClient();
    const first = await startModelTestRun(svc, { actorId: OWNER_ID, modelIds: [ids[0], ids[1]] });
    if ("error" in first) throw new Error("start failed");
    const second = await startModelTestRun(svc, { actorId: OWNER_ID, modelIds: [ids[2]] });
    expect("error" in second).toBe(false);
    const firstRow = tables.ai_model_test_runs.find(row => row.id === first.run.id);
    expect(firstRow?.status).toBe("cancelled");
  });
});
