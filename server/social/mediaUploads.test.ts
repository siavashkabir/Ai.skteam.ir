import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";
import { encryptSecret } from "../providerSecrets";
import { publishActionNow, runSocialScheduler, sessionAad } from "./service";
import {
  cleanupMediaUploads, loadMediaQuota, MEDIA_ERRORS, scheduleUploadedAction, storeUploadedMedia, UPLOAD_TTL_DAYS,
} from "./mediaUploads";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const OWNER = "11111111-1111-4111-8111-111111111111";
const ACCOUNT = "22222222-2222-4222-8222-222222222222";

beforeEach(() => {
  env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY;
  env.TURSO_DATABASE_URL = "";
  env.TURSO_AUTH_TOKEN = "";
});

type Row = Record<string, any>;

function fakeSvc(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {};
  for (const [key, rows] of Object.entries(seed)) tables[key] = rows.map(row => ({ ...row }));
  const inserts: Array<{ table: string; row: Row }> = [];
  const updates: Array<{ table: string; row: Row }> = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const files = new Map<string, { bytes: Uint8Array; type: string; created_at: string }>();
  const from = (table: string) => {
    const rows = () => (tables[table] ??= []);
    const state: { op: string; payload?: Row | Row[]; filters: Array<(row: Row) => boolean>; orders: Array<{ column: string; ascending: boolean }>; limit: number | null; mode: "many" | "single" | "maybe" } = { op: "select", filters: [], orders: [], limit: null, mode: "many" };
    const execute = () => {
      if (state.op === "insert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        const created = list.map(row => {
          const next = { ...row };
          if (!next.id) next.id = crypto.randomUUID();
          if (!next.created_at) next.created_at = new Date().toISOString();
          rows().push(next);
          inserts.push({ table, row: next });
          return { ...next };
        });
        return created;
      }
      if (state.op === "update") {
        const changed = rows().filter(row => state.filters.every(filter => filter(row)));
        for (const row of changed) { Object.assign(row, state.payload ?? {}); updates.push({ table, row }); }
        return changed.map(row => ({ ...row }));
      }
      if (state.op === "upsert") {
        const list = Array.isArray(state.payload) ? state.payload : [state.payload ?? {}];
        for (const row of list) {
          const existing = rows().find(candidate => candidate.owner_id && candidate.owner_id === row.owner_id);
          if (existing) Object.assign(existing, row); else rows().push({ ...row });
        }
        return list;
      }
      if (state.op === "delete") {
        const removed = rows().filter(row => state.filters.every(filter => filter(row)));
        tables[table] = rows().filter(row => !state.filters.every(filter => filter(row)));
        return removed;
      }
      let result = rows().filter(row => state.filters.every(filter => filter(row)));
      for (const order of state.orders) {
        result = [...result].sort((a, b) => {
          const left = String(a[order.column] ?? ""); const right = String(b[order.column] ?? "");
          return (left < right ? -1 : left > right ? 1 : 0) * (order.ascending ? 1 : -1);
        });
      }
      if (state.limit !== null) result = result.slice(0, state.limit);
      return result.map(row => ({ ...row }));
    };
    const query: any = {
      select() { return query; },
      insert(payload: Row | Row[]) { state.op = "insert"; state.payload = payload; return query; },
      update(payload: Row) { state.op = "update"; state.payload = payload; return query; },
      upsert(payload: Row | Row[]) { state.op = "upsert"; state.payload = payload; return query; },
      delete() { state.op = "delete"; return query; },
      eq(column: string, value: unknown) { state.filters.push(row => row[column] === value); return query; },
      in(column: string, values: unknown[]) { state.filters.push(row => values.includes(row[column])); return query; },
      is(column: string, value: unknown) { state.filters.push(row => (row[column] ?? null) === value); return query; },
      order(column: string, opts?: { ascending?: boolean }) { state.orders.push({ column, ascending: opts?.ascending !== false }); return query; },
      limit(count: number) { state.limit = count; return query; },
      maybeSingle() { state.mode = "maybe"; return query; },
      single() { state.mode = "single"; return query; },
      then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
        try {
          const result = execute();
          const data = state.mode === "many" ? result : (result[0] ?? null);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        } catch (error) { return Promise.reject(error).then(resolve, reject); }
      },
    };
    return query;
  };
  const storageBucket = {
    upload: async (file: string, body: Uint8Array, opts?: { contentType?: string }) => {
      files.set(file, { bytes: body instanceof Uint8Array ? body : new Uint8Array(body), type: opts?.contentType ?? "application/octet-stream", created_at: new Date().toISOString() });
      return { error: null };
    },
    remove: async (paths: string[]) => {
      for (const file of paths) files.delete(file);
      return { error: null };
    },
    download: async (file: string) => {
      const stored = files.get(file);
      if (!stored) return { data: null, error: { message: "not found" } };
      return { data: new Blob([stored.bytes as unknown as BlobPart], { type: stored.type }), error: null };
    },
    list: async (prefix: string, _opts?: { limit?: number }) => {
      const items: Array<{ name: string; created_at: string }> = [];
      for (const [file, meta] of files.entries()) {
        if (!file.startsWith(`${prefix}/`)) continue;
        items.push({ name: file.slice(prefix.length + 1), created_at: meta.created_at });
      }
      return { data: items, error: null };
    },
  };
  const client = {
    from,
    rpc: async (name: string, args: Record<string, unknown>) => { rpcCalls.push({ name, args }); return { data: null, error: null }; },
    storage: { from: () => storageBucket },
  };
  return { svc: client as unknown as SupabaseClient, tables, inserts, updates, rpcCalls, files };
}

const account = { id: ACCOUNT, owner_id: OWNER, platform: "instagram" as const, username: "demo", status: "connected", active: true };

describe("media upload migration", () => {
  const sql = readFileSync(path.join(import.meta.dirname, "../../supabase/migrations/20261225_1300_instagram_media_scheduling.sql"), "utf8");

  it("adds the volume quota and upload tracking additively without any drop", () => {
    expect(sql).toMatch(/alter table public\.instagram_entitlements\s+add column if not exists media_quota_mb integer not null default 100/i);
    expect(sql).toMatch(/create table if not exists public\.instagram_media_uploads/i);
    expect(sql).toMatch(/create unique index if not exists instagram_media_uploads_path_idx/i);
    expect(sql).toMatch(/enable row level security/i);
    expect(sql).toMatch(/revoke all on table public\.instagram_media_uploads from anon/i);
    expect(sql).toMatch(/grant select on table public\.instagram_media_uploads to authenticated/i);
    expect(sql).not.toMatch(/drop\s+(table|column|constraint|policy|index)/i);
  });
});

describe("media uploads with volume quota", () => {
  it("stores a photo and a video inside the quota and rejects a file over it", async () => {
    const fake = fakeSvc({ instagram_entitlements: [{ owner_id: OWNER, media_quota_mb: 1 }] });
    const photo = await storeUploadedMedia(fake.svc, { ownerId: OWNER, bytes: new Uint8Array(1000).fill(1), mimeType: "image/jpeg", fileName: "a.jpg" });
    expect(photo.ok).toBe(true);
    if (photo.ok) {
      expect(photo.upload.status).toBe("stored");
      expect(photo.upload.storage_path).toContain(`${OWNER}/instagram/uploads/`);
      expect(photo.quota).toEqual({ quotaMb: 1, usedBytes: 1000, remainingBytes: 1024 * 1024 - 1000 });
      expect(fake.files.has(photo.upload.storage_path)).toBe(true);
    }
    const video = await storeUploadedMedia(fake.svc, { ownerId: OWNER, bytes: new Uint8Array(2000).fill(2), mimeType: "video/mp4" });
    expect(video.ok).toBe(true);
    const tooBig = await storeUploadedMedia(fake.svc, { ownerId: OWNER, bytes: new Uint8Array(1024 * 1024).fill(3), mimeType: "image/png" });
    expect(tooBig.ok).toBe(false);
    if (!tooBig.ok) {
      expect(tooBig.code).toBe("MEDIA_QUOTA_EXCEEDED");
      expect(tooBig.status).toBe(402);
      expect(tooBig.message).toBe(MEDIA_ERRORS.QUOTA);
    }
    const badType = await storeUploadedMedia(fake.svc, { ownerId: OWNER, bytes: new Uint8Array([1]), mimeType: "text/html" });
    expect(badType.ok).toBe(false);
    // Uploading never touches model tokens or usage reports.
    expect(fake.rpcCalls).toHaveLength(0);
    expect(fake.inserts.some(item => item.table === "instagram_action_usage")).toBe(false);
    const quota = await loadMediaQuota(fake.svc, OWNER);
    expect(quota.usedBytes).toBe(3000);
    expect(quota.quotaMb).toBe(1);
  });

  it("falls back to the default quota when the row or column is missing and supports extra purchased volume", async () => {
    const empty = fakeSvc({});
    expect((await loadMediaQuota(empty.svc, OWNER)).quotaMb).toBe(100);
    const extra = fakeSvc({ instagram_entitlements: [{ owner_id: OWNER, media_quota_mb: 500 }] });
    expect((await loadMediaQuota(extra.svc, OWNER)).quotaMb).toBe(500);
    expect((await loadMediaQuota(extra.svc, OWNER)).remainingBytes).toBe(500 * 1024 * 1024);
  });
});

describe("server-side scheduling and cleanup", () => {
  it("schedules an uploaded story at Tehran time with zero tokens", async () => {
    const fake = fakeSvc({
      instagram_entitlements: [{ owner_id: OWNER, media_quota_mb: 100 }],
      instagram_media_uploads: [{
        id: "upload-1", owner_id: OWNER, action_id: null, storage_path: `${OWNER}/instagram/uploads/upload-1.jpg`,
        mime_type: "image/jpeg", size_bytes: 1200, status: "stored", expires_at: new Date(Date.now() + UPLOAD_TTL_DAYS * 86400000).toISOString(),
      }],
    });
    const result = await scheduleUploadedAction(fake.svc, {
      ownerId: OWNER, account, uploadId: "upload-1", destination: "story", caption: "کپشن",
      scheduledAt: "2026-12-26T20:30", now: () => Date.UTC(2026, 11, 25, 10, 0),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.action.action_type).toBe("story");
      expect(result.action.status).toBe("scheduled");
      expect(result.action.scheduled_at).toBe("2026-12-26T17:00:00.000Z");
      expect(result.action.media_path).toBe(`${OWNER}/instagram/uploads/upload-1.jpg`);
      expect(result.action.timezone).toBe("Asia/Tehran");
    }
    const upload = fake.tables.instagram_media_uploads[0];
    expect(upload.status).toBe("attached");
    expect(upload.action_id).toBe(result.ok ? result.action.id : null);
    expect(fake.rpcCalls).toHaveLength(0);
    expect(fake.inserts.some(item => item.table === "instagram_action_usage")).toBe(false);
    // The same upload cannot be scheduled twice.
    const again = await scheduleUploadedAction(fake.svc, {
      ownerId: OWNER, account, uploadId: "upload-1", destination: "feed", caption: "دوباره", scheduledAt: "2026-12-26T21:00",
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("UPLOAD_ALREADY_USED");
    const invalid = await scheduleUploadedAction(fake.svc, { ownerId: OWNER, account, uploadId: "upload-1", destination: "feed", scheduledAt: "bad" });
    expect(invalid.ok).toBe(false);
  });

  it("removes the stored file right after the scheduled publish succeeds", async () => {
    const cipher = await encryptSecret(JSON.stringify({ sessionId: "pipeline-secret", csrfToken: "c" }), sessionAad(ACCOUNT, OWNER));
    const path = `${OWNER}/instagram/uploads/upload-2.jpg`;
    const fake = fakeSvc({
      instagram_accounts: [{ id: ACCOUNT, owner_id: OWNER, platform: "instagram", username: "demo", status: "connected", active: true }],
      instagram_sessions: [{ account_id: ACCOUNT, owner_id: OWNER, platform: "instagram", secret_cipher: cipher }],
      instagram_actions: [{
        id: "55555555-5555-4555-8555-555555555555", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram",
        action_type: "post", status: "scheduled", caption: "کپشن", media_path: path, media_type: "image/jpeg",
        params: {}, attempt_count: 0, scheduled_at: "2026-12-25T08:00:00.000Z",
      }],
      instagram_media_uploads: [{ id: "upload-2", owner_id: OWNER, action_id: "55555555-5555-4555-8555-555555555555", storage_path: path, mime_type: "image/jpeg", size_bytes: 100, status: "attached" }],
    });
    fake.files.set(path, { bytes: new Uint8Array([1, 2, 3]), type: "image/jpeg", created_at: new Date().toISOString() });
    const gatewayFetch = (async (url: any) => String(url).includes("rupload")
      ? new Response(JSON.stringify({ upload_id: "u-1" }), { status: 200 })
      : new Response(JSON.stringify({ media: { pk: "42", code: "scheduled-post" } }), { status: 200 })) as unknown as typeof fetch;
    // Atomic claim RPC is simulated by the scheduler; publish directly from the scheduled row.
    fake.svc.rpc = (async (name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push({ name, args });
      if (name === "instagram_claim_due_actions") {
        const row = fake.tables.instagram_actions[0];
        if (row.status !== "scheduled") return { data: [], error: null };
        Object.assign(row, { status: "publishing" });
        return { data: [{ ...row }], error: null };
      }
      return { data: null, error: null };
    }) as never;
    const result = await runSocialScheduler(fake.svc, { gatewayFetch });
    expect(result.published).toBe(1);
    expect(fake.tables.instagram_actions[0].status).toBe("published");
    expect(fake.files.has(path)).toBe(false);
    expect(fake.tables.instagram_media_uploads[0].status).toBe("deleted");
  });

  it("cleanup removes expired uploads, published files and orphan storage files", async () => {
    const past = new Date(Date.now() - 2 * 86400000).toISOString();
    const future = new Date(Date.now() + 86400000).toISOString();
    const fake = fakeSvc({
      instagram_actions: [
        { id: "a-published", owner_id: OWNER, status: "published" },
        { id: "a-future", owner_id: OWNER, status: "scheduled", scheduled_at: future },
      ],
      instagram_media_uploads: [
        { id: "u-expired", owner_id: OWNER, action_id: null, storage_path: `${OWNER}/instagram/uploads/expired.jpg`, mime_type: "image/jpeg", size_bytes: 10, status: "stored", expires_at: past },
        { id: "u-published", owner_id: OWNER, action_id: "a-published", storage_path: `${OWNER}/instagram/uploads/published.jpg`, mime_type: "image/jpeg", size_bytes: 10, status: "attached", expires_at: future },
        { id: "u-orphan-row", owner_id: OWNER, action_id: "a-missing", storage_path: `${OWNER}/instagram/uploads/orphan-row.jpg`, mime_type: "image/jpeg", size_bytes: 10, status: "attached", expires_at: future },
        { id: "u-keep", owner_id: OWNER, action_id: "a-future", storage_path: `${OWNER}/instagram/uploads/keep.jpg`, mime_type: "image/jpeg", size_bytes: 10, status: "attached", expires_at: past },
      ],
    });
    for (const name of ["expired.jpg", "published.jpg", "orphan-row.jpg", "keep.jpg"]) {
      fake.files.set(`${OWNER}/instagram/uploads/${name}`, { bytes: new Uint8Array([1]), type: "image/jpeg", created_at: past });
    }
    // An old object with no upload row at all is an orphan too.
    fake.files.set(`${OWNER}/instagram/uploads/unknown.jpg`, { bytes: new Uint8Array([1]), type: "image/jpeg", created_at: past });
    const result = await cleanupMediaUploads(fake.svc);
    expect(result.error).toBeUndefined();
    expect(result.expired).toBe(1);
    expect(result.orphans).toBeGreaterThanOrEqual(1);
    expect(result.deleted).toBe(1);
    expect(fake.files.has(`${OWNER}/instagram/uploads/expired.jpg`)).toBe(false);
    expect(fake.files.has(`${OWNER}/instagram/uploads/published.jpg`)).toBe(false);
    expect(fake.files.has(`${OWNER}/instagram/uploads/orphan-row.jpg`)).toBe(false);
    expect(fake.files.has(`${OWNER}/instagram/uploads/unknown.jpg`)).toBe(false);
    // A file of a still-scheduled action is kept even after its old expiry.
    expect(fake.files.has(`${OWNER}/instagram/uploads/keep.jpg`)).toBe(true);
    const byId = new Map(fake.tables.instagram_media_uploads.map(row => [row.id, row]));
    expect(byId.get("u-expired")?.status).toBe("expired");
    expect(byId.get("u-published")?.status).toBe("deleted");
    expect(byId.get("u-orphan-row")?.status).toBe("expired");
    expect(byId.get("u-keep")?.status).toBe("attached");
  });

  it("keeps publishActionNow working for an uploaded draft", async () => {
    const cipher = await encryptSecret(JSON.stringify({ sessionId: "pipeline-secret" }), sessionAad(ACCOUNT, OWNER));
    const path = `${OWNER}/instagram/uploads/draft.jpg`;
    const fake = fakeSvc({
      instagram_accounts: [{ id: ACCOUNT, owner_id: OWNER, platform: "instagram", username: "demo", status: "connected", active: true }],
      instagram_sessions: [{ account_id: ACCOUNT, owner_id: OWNER, platform: "instagram", secret_cipher: cipher }],
      instagram_actions: [{
        id: "55555555-5555-4555-8555-555555555556", owner_id: OWNER, account_id: ACCOUNT, platform: "instagram",
        action_type: "story", status: "draft", caption: "", media_path: path, media_type: "image/jpeg", params: {}, attempt_count: 0,
      }],
      instagram_media_uploads: [{ id: "upload-3", owner_id: OWNER, action_id: "55555555-5555-4555-8555-555555555556", storage_path: path, mime_type: "image/jpeg", size_bytes: 100, status: "attached" }],
    });
    fake.files.set(path, { bytes: new Uint8Array([1, 2, 3]), type: "image/jpeg", created_at: new Date().toISOString() });
    const gatewayFetch = (async (url: any) => String(url).includes("rupload")
      ? new Response(JSON.stringify({ upload_id: "u-2" }), { status: 200 })
      : new Response(JSON.stringify({ media: { pk: "77", code: "story-code" } }), { status: 200 })) as unknown as typeof fetch;
    const result = await publishActionNow(fake.svc, OWNER, "55555555-5555-4555-8555-555555555556", { gatewayFetch });
    expect(result.ok).toBe(true);
    expect(fake.files.has(path)).toBe(false);
    expect(fake.tables.instagram_media_uploads[0].status).toBe("deleted");
  });
});
