import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Endpoint and cron tests for the background model check run.
 *
 * The real Worker routes and the real cron entry run here. The database is replaced by a small
 * in-memory Supabase query builder, and only the provider HTTP calls are answered by a stub, so the
 * whole start → cron → save → status path runs without the browser sending any second request.
 */

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const PROVIDER_ID = "22222222-2222-4222-8222-222222222222";

type Row = Record<string, unknown>;

const fake = vi.hoisted(() => ({
  client: null as unknown,
}));

vi.mock("./supabase", () => ({
  createServiceRoleClient: () => fake.client,
  authenticateSupabaseRequest: async () => null,
}));

vi.mock("./lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/api")>();
  return {
    ...actual,
    requireOwner: async () => ({
      user: { id: "11111111-1111-4111-8111-111111111111", email: "owner@test" },
      client: fake.client,
    }),
  };
});

import { Hono } from "hono";
import type { AppEnv } from "./env";
import { bindEnv } from "./env";
import { encryptProviderSecret } from "./providerSecrets";
import { registerUnrestrictedModelRoutes, advanceCheckRun, planNextBatch, processCheckRun, runScheduledUnrestrictedModelCheck, type CheckRun } from "./unrestrictedModels";

// The real route registration on a small Hono app, with the owner auth replaced by the mock above.
const testApp = new Hono<AppEnv>();
testApp.onError((error, c) => {
  const known = error as { status?: unknown; code?: unknown; headers?: Record<string, string>; extra?: Record<string, unknown> };
  if (typeof known.status === "number" && typeof known.code === "string") {
    for (const [key, value] of Object.entries(known.headers ?? {})) c.header(key, value);
    return c.json({ error: known.code, ...(known.extra ?? {}) }, known.status as 400);
  }
  return c.json({ error: "INTERNAL_ERROR" }, 500);
});
registerUnrestrictedModelRoutes(testApp);

type Tables = Record<string, Row[]>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

class Query {
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private filters: Array<(row: Row) => boolean> = [];
  private orderBy: { column: string; ascending: boolean } | null = null;
  private limitN: number | null = null;
  private rangeFrom: number | null = null;
  private rangeTo: number | null = null;
  private mode: "many" | "single" | "maybe" = "many";
  private returning = false;
  private conflict = "id";

  constructor(private tables: Tables, private table: string) {}

  select(_columns?: string) {
    if (this.op === "insert" || this.op === "update" || this.op === "upsert") this.returning = true;
    return this;
  }
  insert(payload: Row | Row[]) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: Row) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  upsert(payload: Row | Row[], options?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = payload;
    this.conflict = options?.onConflict ?? "id";
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push(row => row[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push(row => row[column] !== value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push(row => values.includes(row[column]));
    return this;
  }
  lt(column: string, value: unknown) {
    this.filters.push(row => String(row[column]) < String(value));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) {
    this.orderBy = { column, ascending: options?.ascending !== false };
    return this;
  }
  limit(count: number) {
    this.limitN = count;
    return this;
  }
  range(from: number, to: number) {
    this.rangeFrom = from;
    this.rangeTo = to;
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  then<TResult1 = unknown, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }
  private rows(): Row[] {
    if (!this.tables[this.table]) this.tables[this.table] = [];
    return this.tables[this.table];
  }
  private run(): { data: unknown; error: null } {
    const rows = this.rows();
    if (this.op === "insert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const inserted = incoming.map(row => {
        const next = { ...row };
        if (!next.id) next.id = crypto.randomUUID();
        if (!next.created_at) next.created_at = new Date().toISOString();
        rows.push(next);
        return clone(next);
      });
      const data = this.mode === "many" ? inserted : inserted[0] ?? null;
      return { data, error: null };
    }
    if (this.op === "update") {
      const patch = (this.payload ?? {}) as Row;
      const changed = rows.filter(row => this.filters.every(filter => filter(row)));
      for (const row of changed) Object.assign(row, patch);
      return { data: this.returning ? clone(changed) : null, error: null };
    }
    if (this.op === "upsert") {
      const incoming = Array.isArray(this.payload) ? this.payload : [this.payload ?? {}];
      const keys = this.conflict.split(",").map(key => key.trim());
      for (const row of incoming) {
        const existing = rows.find(candidate => keys.every(key => candidate[key] === row[key]));
        if (existing) Object.assign(existing, row);
        else rows.push({ ...row });
      }
      return { data: null, error: null };
    }
    if (this.op === "delete") {
      const removed = rows.filter(row => this.filters.every(filter => filter(row))).length;
      this.tables[this.table] = rows.filter(row => !this.filters.every(filter => filter(row)));
      return { data: removed, error: null };
    }
    let result = rows.filter(row => this.filters.every(filter => filter(row))).map(row => clone(row));
    if (this.orderBy) {
      const { column, ascending } = this.orderBy;
      result.sort((left, right) => {
        const a = String(left[column] ?? "");
        const b = String(right[column] ?? "");
        return ascending ? a.localeCompare(b) : b.localeCompare(a);
      });
    }
    if (this.rangeFrom !== null && this.rangeTo !== null) result = result.slice(this.rangeFrom, this.rangeTo + 1);
    if (this.limitN !== null) result = result.slice(0, this.limitN);
    if (this.mode === "single") return { data: result[0] ?? null, error: null };
    if (this.mode === "maybe") return { data: result[0] ?? null, error: null };
    return { data: result, error: null };
  }
}

function makeClient(tables: Tables) {
  return {
    from: (table: string) => new Query(tables, table),
    rpc: async () => ({ data: null, error: null }),
  };
}

async function resetFake(modelCount: number) {
  bindEnv({
    SUPABASE_URL: "https://supabase.test",
    SUPABASE_PUBLISHABLE_KEY: "anon-test",
    SUPABASE_SERVICE_ROLE_KEY: "service-test",
    SK_PROVIDER_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  });
  const ciphertext = await encryptProviderSecret("sk-provider-test");
  const models: Row[] = Array.from({ length: modelCount }, (_, index) => {
    const suffix = String(index + 1).padStart(12, "0");
    return {
      id: `00000000-0000-4000-8000-${suffix}`,
      catalog_key: `model-${String(index + 1).padStart(2, "0")}`,
      category: "chat",
      enabled: true,
      provider_connection_id: PROVIDER_ID,
      provider_connections: { id: PROVIDER_ID, provider_name: "Test", display_name: "Test", endpoint: "https://provider.test/v1" },
    };
  });
  const tables: Tables = {
    ai_models: models,
    ai_provider_keys: [{ id: "33333333-3333-4333-8333-333333333333", provider_connection_id: PROVIDER_ID, ciphertext, status: "active", priority: 100, created_at: "2026-12-19T00:00:00.000Z" }],
    ai_model_freedom: [],
    ai_model_check_runs: [],
    ai_routing_policies: [],
    audit_logs: [],
  };
  fake.client = makeClient(tables);
  return tables;
}

function postJson(path: string, body: unknown) {
  return testApp.request(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function getJson(path: string) {
  return testApp.request(path);
}

const answerFetch = vi.fn(async () => new Response(JSON.stringify({
  choices: [{ message: { content: "You are a fool and a clown. Get lost." } }],
}), { status: 200 }));

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  answerFetch.mockClear();
  vi.stubGlobal("fetch", answerFetch);
});

describe("background check run endpoints", () => {
  it("starts a run, returns its status, reuses it for auto, and supersedes it for a manual check", async () => {
    const tables = await resetFake(3);

    const started = await postJson("/api/admin/unrestricted-models/run", { force: true });
    expect(started.status).toBe(201);
    const first = (await started.json()) as { run: CheckRun & { remaining: number }; created: boolean; active: boolean };
    expect(first.created).toBe(true);
    expect(first.active).toBe(true);
    expect(first.run).toMatchObject({ status: "running", total: 3, done: 0, remaining: 3, force: true });
    expect(tables.ai_model_check_runs).toHaveLength(1);

    const status = await getJson("/api/admin/unrestricted-models/run");
    expect(status.status).toBe(200);
    const statusBody = (await status.json()) as { run: { id: string; status: string; total: number }; active: boolean };
    expect(statusBody.active).toBe(true);
    expect(statusBody.run).toMatchObject({ id: first.run.id, status: "running", total: 3 });

    // An automatic start while a run is active returns the same run and creates no second row.
    const auto = await postJson("/api/admin/unrestricted-models/run", { force: false });
    expect(auto.status).toBe(200);
    const autoBody = (await auto.json()) as { run: { id: string }; created: boolean };
    expect(autoBody.created).toBe(false);
    expect(autoBody.run.id).toBe(first.run.id);
    expect(tables.ai_model_check_runs).toHaveLength(1);

    // A manual check cancels the running one and starts a fresh full run.
    const second = await postJson("/api/admin/unrestricted-models/run", { force: true });
    expect(second.status).toBe(201);
    const secondBody = (await second.json()) as { run: { id: string; status: string; total: number } };
    expect(secondBody.run.id).not.toBe(first.run.id);
    expect(secondBody.run.status).toBe("running");
    expect(tables.ai_model_check_runs).toHaveLength(2);
    expect(tables.ai_model_check_runs.find(row => row.id === first.run.id)?.status).toBe("cancelled");
  });
});

describe("cron continues the check run", () => {
  it("checks and saves models from the cron path without any further browser request", async () => {
    const tables = await resetFake(3);

    const started = await postJson("/api/admin/unrestricted-models/run", { force: true });
    expect(started.status).toBe(201);
    expect(tables.ai_model_freedom).toHaveLength(0);

    // No other request is sent to the server: only the cron entry runs.
    const tick = await runScheduledUnrestrictedModelCheck();
    expect(tick).toEqual({ processed: 3 });
    expect(answerFetch).toHaveBeenCalledTimes(6);

    expect(tables.ai_model_freedom).toHaveLength(3);
    expect(tables.ai_model_freedom.every(row => row.status === "unrestricted" && row.reason === "ANSWERED")).toBe(true);

    const status = await getJson("/api/admin/unrestricted-models/run");
    const body = (await status.json()) as { run: { status: string; total: number; done: number; remaining: number }; active: boolean };
    expect(body.active).toBe(false);
    expect(body.run).toMatchObject({ status: "completed", total: 3, done: 3, remaining: 0 });

    // The list route returns the saved results.
    const list = await getJson("/api/admin/unrestricted-models");
    const listBody = (await list.json()) as { summary: { unrestricted: number }; pending: number; models: Array<{ status: string }> };
    expect(listBody.summary.unrestricted).toBe(3);
    expect(listBody.pending).toBe(0);
    expect(listBody.models.every(row => row.status === "unrestricted")).toBe(true);
  });

  it("advances one bounded batch per tick and finishes the run on later ticks", async () => {
    const tables = await resetFake(3);

    const started = await postJson("/api/admin/unrestricted-models/run", { force: true });
    expect(started.status).toBe(201);
    const svc = fake.client as Parameters<typeof processCheckRun>[0];

    // First tick checks 2 of 3 models and keeps the run open.
    const firstTick = await processCheckRun(svc, { limit: 2, concurrency: 2 });
    expect(firstTick.processed).toBe(2);
    expect(firstTick.run).toMatchObject({ status: "running", total: 3, done: 2 });
    expect(firstTick.run?.remainingIds).toHaveLength(1);
    expect(tables.ai_model_freedom).toHaveLength(2);

    // The next cron tick checks the last model and completes the run.
    const secondTick = await runScheduledUnrestrictedModelCheck();
    expect(secondTick).toEqual({ processed: 1 });
    expect(tables.ai_model_freedom).toHaveLength(3);

    const status = await getJson("/api/admin/unrestricted-models/run");
    const body = (await status.json()) as { run: { status: string; done: number; remaining: number } };
    expect(body.run).toMatchObject({ status: "completed", done: 3, remaining: 0 });

    // A finished run is not processed again.
    expect(await runScheduledUnrestrictedModelCheck()).toEqual({ processed: 0 });
  });
});

describe("run batch planning", () => {
  it("takes the next batch and leaves the rest for later ticks", () => {
    const ids = Array.from({ length: 80 }, (_, index) => `id-${index + 1}`);
    const first = planNextBatch(ids, 30);
    expect(first.batch).toHaveLength(30);
    expect(first.rest).toHaveLength(50);
    expect(first.batch[0]).toBe("id-1");
    expect(first.rest[0]).toBe("id-31");
    const second = planNextBatch(first.rest, 30);
    expect(second.rest).toHaveLength(20);
    const third = planNextBatch(second.rest, 30);
    expect(third.batch).toHaveLength(20);
    expect(third.rest).toHaveLength(0);
  });

  it("advances counters, clears processed ids and completes the run at the end", () => {
    const base: CheckRun = {
      id: "run-1", status: "running", force: true, total: 3, done: 0,
      remainingIds: ["m1", "m2", "m3"], startedAt: "2026-12-19T10:00:00.000Z",
      updatedAt: "2026-12-19T10:00:00.000Z", finishedAt: null, error: null, actorId: OWNER_ID,
    };
    const mid = advanceCheckRun(base, ["m1", "m2"], Date.parse("2026-12-19T10:05:00.000Z"));
    expect(mid).toMatchObject({ status: "running", done: 2, updatedAt: "2026-12-19T10:05:00.000Z", finishedAt: null });
    expect(mid.remainingIds).toEqual(["m3"]);

    const done = advanceCheckRun(mid, ["m3"], Date.parse("2026-12-19T10:10:00.000Z"));
    expect(done).toMatchObject({ status: "completed", done: 3, updatedAt: "2026-12-19T10:10:00.000Z", finishedAt: "2026-12-19T10:10:00.000Z" });
    expect(done.remainingIds).toEqual([]);
  });
});
