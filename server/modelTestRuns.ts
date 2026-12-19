import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceRoleClient } from "./supabase";
import { testModelsByIds, type TestRow } from "./modelTestRoutes";

/**
 * Background runs of the admin "test models" page.
 *
 * The browser starts a run and polls it; it never sends the tests one by one. A five-minute cron
 * tick checks a bounded batch, stores each real result in ai_model_tests and moves the run forward
 * until every selected model is handled, even when the page is closed.
 *
 * The run lives in ai_model_test_runs. When that migration is not applied yet, the same run is kept
 * in audit_logs (action owner.model_test.run), so the feature still works.
 */

export const MODEL_TEST_RUN_TABLE = "ai_model_test_runs";
export const MODEL_TEST_RUN_AUDIT_ACTION = "owner.model_test.run";
/** Models checked by one cron tick. Bounded so one tick stays well inside the Worker limits. */
export const MODEL_TEST_BATCH_PER_TICK = 12;
export const MODEL_TEST_CONCURRENCY = 6;

export type ModelTestRunStatus = "running" | "completed" | "failed" | "cancelled";
export type ModelTestRun = {
  id: string;
  status: ModelTestRunStatus;
  total: number;
  done: number;
  remainingIds: string[];
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  error: string | null;
  actorId: string | null;
};
export type PublicModelTestRun = {
  id: string;
  status: ModelTestRunStatus;
  total: number;
  done: number;
  remaining: number;
  startedAt: string;
  updatedAt: string;
  finishedAt: string | null;
  error: string | null;
};
export type ModelTestRunStore = "table" | "audit";

export function toPublicModelTestRun(run: ModelTestRun): PublicModelTestRun {
  return {
    id: run.id,
    status: run.status,
    total: run.total,
    done: run.done,
    remaining: run.remainingIds.length,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    finishedAt: run.finishedAt,
    error: run.error,
  };
}

export function planModelTestBatch(remainingIds: string[], limit = MODEL_TEST_BATCH_PER_TICK): { batch: string[]; rest: string[] } {
  const safe = Math.max(0, Math.floor(limit));
  return { batch: remainingIds.slice(0, safe), rest: remainingIds.slice(safe) };
}

export function advanceModelTestRun(run: ModelTestRun, processedIds: string[], now = Date.now()): ModelTestRun {
  const doneSet = new Set(processedIds);
  const remainingIds = run.remainingIds.filter(id => !doneSet.has(id));
  const done = Math.min(run.total, run.done + processedIds.length);
  const complete = remainingIds.length === 0;
  const stamp = new Date(now).toISOString();
  return {
    ...run,
    remainingIds,
    done,
    status: complete ? "completed" : "running",
    updatedAt: stamp,
    finishedAt: complete ? stamp : run.finishedAt,
  };
}

type RunDbRow = {
  id: string;
  status: ModelTestRunStatus;
  total: number;
  done: number;
  remaining_ids: string[] | null;
  actor_id: string | null;
  started_at: string;
  updated_at: string | null;
  finished_at: string | null;
  error: string | null;
};

function runFromDb(row: Partial<RunDbRow> | null | undefined, idFallback = ""): ModelTestRun | null {
  if (!row) return null;
  const status = row.status;
  if (status !== "running" && status !== "completed" && status !== "failed" && status !== "cancelled") return null;
  return {
    id: String(row.id ?? idFallback),
    status,
    total: Number(row.total ?? 0),
    done: Number(row.done ?? 0),
    remainingIds: Array.isArray(row.remaining_ids) ? row.remaining_ids.filter((value): value is string => typeof value === "string") : [],
    startedAt: typeof row.started_at === "string" ? row.started_at : new Date().toISOString(),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : typeof row.started_at === "string" ? row.started_at : new Date().toISOString(),
    finishedAt: typeof row.finished_at === "string" ? row.finished_at : null,
    error: typeof row.error === "string" ? row.error : null,
    actorId: typeof row.actor_id === "string" ? row.actor_id : null,
  };
}

function runToDb(run: ModelTestRun): Omit<RunDbRow, "id"> {
  return {
    status: run.status,
    total: run.total,
    done: run.done,
    remaining_ids: run.remainingIds,
    actor_id: run.actorId,
    started_at: run.startedAt,
    updated_at: run.updatedAt,
    finished_at: run.finishedAt,
    error: run.error,
  };
}

async function createRun(svc: SupabaseClient, input: ModelTestRun): Promise<{ run: ModelTestRun; store: ModelTestRunStore } | null> {
  const row = runToDb(input);
  try {
    const { data, error } = await svc.from(MODEL_TEST_RUN_TABLE).insert(row).select("id").single();
    const id = (data as { id?: unknown } | null)?.id;
    if (!error && typeof id === "string" && id) return { run: { ...input, id }, store: "table" };
  } catch { /* fall back to the audit log store */ }
  try {
    const { data, error } = await svc.from("audit_logs").insert({
      actor_id: input.actorId,
      action: MODEL_TEST_RUN_AUDIT_ACTION,
      metadata: row,
    }).select("id").single();
    const id = (data as { id?: unknown } | null)?.id;
    if (!error && typeof id === "string" && id) return { run: { ...input, id }, store: "audit" };
  } catch { /* handled by the caller */ }
  return null;
}

async function readLatestRun(svc: SupabaseClient): Promise<{ run: ModelTestRun; store: ModelTestRunStore } | null> {
  let tableRun: ModelTestRun | null = null;
  try {
    const { data, error } = await svc
      .from(MODEL_TEST_RUN_TABLE)
      .select("id,status,total,done,remaining_ids,actor_id,started_at,updated_at,finished_at,error")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error) tableRun = runFromDb((data ?? null) as Partial<RunDbRow> | null);
  } catch { /* table not migrated yet */ }
  let auditRun: ModelTestRun | null = null;
  try {
    const { data, error } = await svc
      .from("audit_logs")
      .select("id,metadata,created_at")
      .eq("action", MODEL_TEST_RUN_AUDIT_ACTION)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error && data) {
      const row = data as { id: string; metadata?: Partial<RunDbRow> | null; created_at?: string };
      auditRun = runFromDb({ ...(row.metadata ?? {}), started_at: row.metadata?.started_at ?? row.created_at }, String(row.id ?? ""));
    }
  } catch { /* audit fallback */ }
  if (tableRun && auditRun) {
    // Newest wins: the audit fallback may hold a newer run started before the migration.
    return Date.parse(auditRun.startedAt) > Date.parse(tableRun.startedAt)
      ? { run: auditRun, store: "audit" }
      : { run: tableRun, store: "table" };
  }
  if (tableRun) return { run: tableRun, store: "table" };
  if (auditRun) return { run: auditRun, store: "audit" };
  return null;
}

async function saveRun(svc: SupabaseClient, store: ModelTestRunStore, run: ModelTestRun): Promise<void> {
  const row = runToDb(run);
  try {
    if (store === "table") {
      const { error } = await svc.from(MODEL_TEST_RUN_TABLE).update(row).eq("id", run.id);
      if (!error) return;
    }
    // Audit rows are append-only: each update writes a new event that points at the same run id.
    await svc.from("audit_logs").insert({
      actor_id: run.actorId,
      action: MODEL_TEST_RUN_AUDIT_ACTION,
      metadata: { ...row, run_id: run.id },
    });
  } catch { /* status save is best effort; the next tick reads the stored row */ }
}

export async function startModelTestRun(
  svc: SupabaseClient,
  input: { actorId: string; modelIds: string[]; now?: number },
): Promise<{ run: ModelTestRun; store: ModelTestRunStore; created: boolean } | { error: string }> {
  const ids = [...new Set(input.modelIds)];
  if (ids.length === 0) return { error: "NO_MODELS" };
  const now = input.now ?? Date.now();
  const latest = await readLatestRun(svc);
  if (latest?.run.status === "running") {
    const stamp = new Date(now).toISOString();
    await saveRun(svc, latest.store, { ...latest.run, status: "cancelled", updatedAt: stamp, finishedAt: stamp, error: "SUPERSEDED" });
  }
  const stamp = new Date(now).toISOString();
  const run: ModelTestRun = {
    id: "",
    status: "running",
    total: ids.length,
    done: 0,
    remainingIds: ids,
    startedAt: stamp,
    updatedAt: stamp,
    finishedAt: null,
    error: null,
    actorId: input.actorId,
  };
  const created = await createRun(svc, run);
  if (!created) return { error: "RUN_CREATE_FAILED" };
  return { run: created.run, store: created.store, created: true };
}

export async function cancelModelTestRun(svc: SupabaseClient, now = Date.now()): Promise<ModelTestRun | null> {
  const latest = await readLatestRun(svc);
  if (!latest) return null;
  if (latest.run.status !== "running") return latest.run;
  const stamp = new Date(now).toISOString();
  const run: ModelTestRun = { ...latest.run, status: "cancelled", updatedAt: stamp, finishedAt: stamp, error: "CANCELLED" };
  await saveRun(svc, latest.store, run);
  return run;
}

export async function latestModelTestRun(svc: SupabaseClient): Promise<{ run: ModelTestRun; store: ModelTestRunStore } | null> {
  return readLatestRun(svc);
}

export type ProcessTestRunDeps = {
  limit?: number;
  concurrency?: number;
  now?: () => number;
  runModels?: (svc: SupabaseClient, ids: string[], actorId: string | null) => Promise<TestRow[]>;
};

export async function processModelTestRun(
  svc: SupabaseClient,
  deps: ProcessTestRunDeps = {},
): Promise<{ run: ModelTestRun | null; processed: number; results: TestRow[] }> {
  const limit = deps.limit ?? MODEL_TEST_BATCH_PER_TICK;
  const concurrency = Math.max(1, deps.concurrency ?? MODEL_TEST_CONCURRENCY);
  const runModels = deps.runModels ?? (async (client, ids, actorId) => testModelsByIds(client, ids, actorId));
  const latest = await readLatestRun(svc);
  if (!latest) return { run: null, processed: 0, results: [] };
  let run = latest.run;
  if (run.status !== "running") return { run, processed: 0, results: [] };
  let processed = 0;
  const results: TestRow[] = [];
  try {
    const { batch } = planModelTestBatch(run.remainingIds, limit);
    for (let index = 0; index < batch.length; index += concurrency) {
      const chunk = batch.slice(index, index + concurrency);
      const rows = await runModels(svc, chunk, run.actorId);
      results.push(...rows);
      run = advanceModelTestRun(run, chunk, deps.now ? deps.now() : Date.now());
      await saveRun(svc, latest.store, run);
      processed += chunk.length;
    }
    return { run, processed, results };
  } catch (error) {
    const stamp = new Date(deps.now ? deps.now() : Date.now()).toISOString();
    run = {
      ...run,
      status: "failed",
      error: error instanceof Error ? error.message.slice(0, 200) : "RUN_FAILED",
      updatedAt: stamp,
      finishedAt: stamp,
    };
    await saveRun(svc, latest.store, run);
    return { run, processed, results };
  }
}

/** Cron entry: continue a running model test run, if any. */
export async function runScheduledModelTestRun(): Promise<{ processed: number } | null> {
  let svc: SupabaseClient;
  try { svc = createServiceRoleClient(); } catch { return null; }
  if (!svc) return null;
  const result = await processModelTestRun(svc);
  return { processed: result.processed };
}
