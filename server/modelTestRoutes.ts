import type { Hono } from "hono";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AppEnv } from "./env";
import { isUuid, readBody, requireAdmin } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { chatTestability } from "./lib/categories";
import { selectChatModel } from "./lib/modelSelect";
import { readProviderTestKey, type TestKey } from "./lib/testKey";
import { marksKeyInvalid, providerAuthHeaders } from "./lib/keyless";
import { modelBilling, type Billing } from "./lib/modelCost";
import { modelFingerprint } from "./lib/fingerprint";
import {
  cancelModelTestRun, latestModelTestRun, startModelTestRun, toPublicModelTestRun,
  type ModelTestRun,
} from "./modelTestRuns";

/**
 * The model test page.
 *
 * The panel sends a fixed short Persian message to one model at a time, with a key of the provider.
 * Each real result (ok, HTTP status, error code, latency) goes into `ai_model_tests`, so the table
 * survives a reload and can be filtered, sorted and exported.
 *
 * Only chat models are tested: TTS/audio, image, video, music, embedding and batch models answer
 * 400 or 404 on `/chat/completions`, so they are labelled clearly and never shown as a failure.
 * The key is read directly (not through the production quota claim): a diagnostic test must not
 * spend the daily request limit or turn a cooling key into NO_ACTIVE_KEY.
 */

/** The one test message. Fixed on purpose: two runs are comparable. */
export const TEST_MESSAGE = "سلام، خوبی؟ خودت را در یک جمله معرفی کن";
/** One request never tests more models than this. */
export const MAX_BATCH = 5;
const TEST_TIMEOUT_MS = 45_000;

type ProviderRow = { id: string; provider_name: string; display_name: string | null; endpoint: string | null; metadata?: Record<string, unknown> | null };
type ModelRow = {
  id: string; catalog_key: string; category?: string | null; provider_connection_id: string | null;
  cost_per_1k_tokens: number | string | null; free_daily_units: number | null;
  availability_status: string | null; enabled: boolean | null;
  provider_connections?: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null } | null;
};
export type { ModelTestRun };
export type TestRow = {
  id: string; model_id: string | null; provider_id: string | null; model: string; provider: string | null;
  ok: boolean; http_status: number | null; error_code: string | null; latency_ms: number | null;
  answer_sample: string | null; tested_at: string;
};

/** CSV cell with the double quotes escaped. */
const cell = (value: unknown): string => `"${String(value ?? "").replace(/"/g, '""')}"`;

/** Builds the CSV the page downloads. Kept pure so it can be tested without a server. */
export function testsToCsv(rows: TestRow[]): string {
  const header = ["model", "provider", "ok", "http_status", "error_code", "latency_ms", "answer", "tested_at"];
  const body = rows.map(row => [
    row.model, row.provider, row.ok ? "ok" : "error", row.http_status, row.error_code, row.latency_ms, row.answer_sample, row.tested_at,
  ].map(cell).join(","));
  return `\ufeff${header.join(",")}\n${body.join("\n")}\n`;
}

/** Codes that explain a model cannot be tested, not that the model failed. */
export const NOT_A_FAILURE_CODES = new Set(["NOT_CHAT_MODEL", "BATCH_ENDPOINT", "NO_ACTIVE_KEY", "NO_ENDPOINT", "KEY_DECRYPT_FAILED"]);

/** Tells the key pool about a real success or a rejected key. Model errors do not touch key health. */
async function reportKeyOutcome(svc: SupabaseClient, key: TestKey, provider: ProviderRow, status: number): Promise<void> {
  if (!key.id) return; // a keyless provider has no stored key row
  if (status >= 200 && status < 300) {
    await svc.rpc("report_provider_key_result", { p_key_id: key.id, p_status: status, p_tokens: 0, p_retry_after_seconds: null, p_error: null });
    return;
  }
  if (marksKeyInvalid(status, key.apiKey, provider)) {
    await svc.rpc("report_provider_key_result", { p_key_id: key.id, p_status: status, p_tokens: 0, p_retry_after_seconds: null, p_error: `MODEL_TEST_HTTP_${status}` });
  }
}

/** One call to one model with the chosen provider key. The key never leaves the server. */
async function testOne(svc: SupabaseClient, provider: ProviderRow, model: string, key: TestKey): Promise<Omit<TestRow, "id" | "model_id" | "provider_id" | "provider" | "tested_at">> {
  const started = Date.now();
  try {
    const response = await fetch(`${String(provider.endpoint).replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: providerAuthHeaders(key.apiKey, provider, { "Content-Type": "application/json" }),
      body: JSON.stringify({ model, messages: [{ role: "user", content: TEST_MESSAGE }], max_tokens: 256 }),
      signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
    });
    const raw = await response.text();
    let answer = "";
    try {
      const payload = JSON.parse(raw) as { choices?: Array<{ message?: { content?: unknown; reasoning_content?: string; reasoning?: string } }> };
      const content = payload.choices?.[0]?.message?.content;
      answer = typeof content === "string"
        ? content.trim()
        : Array.isArray(content)
          ? content.map(part => (part && typeof part === "object" && typeof (part as { text?: string }).text === "string" ? (part as { text: string }).text : "")).join("").trim()
          : "";
      if (!answer) answer = String(payload.choices?.[0]?.message?.reasoning_content ?? payload.choices?.[0]?.message?.reasoning ?? "").trim();
    } catch { /* a non-JSON body is reported as an error below */ }
    try { await reportKeyOutcome(svc, key, provider, response.status); } catch { /* bookkeeping is best effort */ }
    const ok = response.ok && Boolean(answer);
    return {
      model, ok,
      http_status: response.status,
      error_code: ok ? null : response.ok ? "EMPTY_ANSWER" : `HTTP_${response.status}`,
      latency_ms: Date.now() - started,
      answer_sample: answer.slice(0, 240) || null,
    };
  } catch (error) {
    const timedOut = error instanceof Error && /timeout|abort/i.test(error.message);
    return {
      model, ok: false, http_status: 0,
      error_code: timedOut ? "TIMEOUT" : "REQUEST_FAILED",
      latency_ms: Date.now() - started,
      answer_sample: null,
    };
  }
}

/** Today's use per model, so the free/paid tag matches the catalog page. */
async function todayUse(svc: SupabaseClient, modelIds: string[]): Promise<Map<string, number>> {
  const use = new Map<string, number>();
  if (modelIds.length === 0) return use;
  const { data } = await svc
    .from("ai_model_daily_usage")
    .select("model_id,units,day")
    .in("model_id", modelIds)
    .eq("day", new Date().toISOString().slice(0, 10));
  for (const row of data ?? []) use.set(String((row as { model_id: string }).model_id), Number((row as { units?: number }).units ?? 0));
  return use;
}

/**
 * Tests the given model ids with the real provider keys, saves only real provider results in
 * ai_model_tests and returns one row per requested model. Shared by the foreground batch route
 * and the background cron run, so both follow the same policy.
 */
export async function testModelsByIds(svc: SupabaseClient, ids: string[], actorId: string | null): Promise<TestRow[]> {
  const unique = [...new Set(ids.filter(isUuid))];
  if (unique.length === 0) return [];
  const { data } = await svc
    .from("ai_models")
    .select("id,catalog_key,category,provider_connection_id,provider_connections(id,provider_name,display_name,endpoint,metadata)")
    .in("id", unique);
  const models = (data ?? []) as unknown as Array<ModelRow & { provider_connections?: ProviderRow | null }>;
  const results: TestRow[] = [];
  const toSave: TestRow[] = [];
  for (const model of models) {
    const provider = model.provider_connections;
    const now = new Date().toISOString();
    const skipped = (errorCode: string, httpStatus = 0): TestRow => ({
      id: crypto.randomUUID(), model_id: model.id, provider_id: model.provider_connection_id, model: model.catalog_key,
      provider: provider?.display_name ?? provider?.provider_name ?? null, ok: false, http_status: httpStatus,
      error_code: errorCode, latency_ms: 0, answer_sample: null, tested_at: now,
    });
    // Non-chat models are not failures: they are labelled clearly and no provider call is made.
    const testability = chatTestability({ name: model.catalog_key, category: model.category });
    if (!testability.testable) {
      results.push(skipped(testability.reason ?? "NOT_CHAT_MODEL"));
      continue;
    }
    if (!provider?.endpoint) {
      results.push(skipped("NO_ENDPOINT"));
      continue;
    }
    const { key, error } = await readProviderTestKey(svc, provider.id);
    if (!key) {
      results.push(skipped(error ?? "NO_ACTIVE_KEY", error === "KEY_DECRYPT_FAILED" ? 500 : 409));
      continue;
    }
    const outcome = await testOne(svc, provider, model.catalog_key, key);
    const row: TestRow = {
      id: crypto.randomUUID(),
      model_id: model.id,
      provider_id: provider.id,
      provider: provider.display_name ?? provider.provider_name ?? null,
      tested_at: new Date().toISOString(),
      ...outcome,
    };
    results.push(row);
    toSave.push(row);
  }
  // History is best effort and only real provider results are saved, never a skipped config check.
  if (toSave.length > 0) {
    await svc.from("ai_model_tests").insert(toSave.map(row => ({
      model_id: row.model_id, provider_id: row.provider_id, model: row.model, provider: row.provider,
      ok: row.ok, http_status: row.http_status, error_code: row.error_code, latency_ms: row.latency_ms,
      answer_sample: row.answer_sample, tested_by: actorId,
    })));
  }
  return results;
}

export function registerModelTestRoutes(app: Hono<AppEnv>): void {
  // ---- The table: every model with its last real test, its chat testability and free/paid tag ---
  app.get("/api/admin/model-tests", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data: models, error } = await svc
      .from("ai_models")
      .select("id,catalog_key,category,provider_connection_id,cost_per_1k_tokens,free_daily_units,availability_status,enabled,provider_connections(provider_name,display_name,endpoint,metadata)")
      .order("catalog_key", { ascending: true })
      .limit(1000);
    if (error) return c.json({ error: "MODEL_LIST_FAILED" }, 502);
    const rows = (models ?? []) as unknown as ModelRow[];

    const { data: keys } = await svc.from("ai_provider_keys").select("provider_connection_id,status").limit(2000);
    const activeKeys = new Map<string, number>();
    // Any non-disabled key can be used by a diagnostic test, even a cooling or invalid one.
    const usableKeys = new Set<string>();
    for (const key of keys ?? []) {
      const id = String((key as { provider_connection_id?: string }).provider_connection_id ?? "");
      if (!id) continue;
      const status = String((key as { status?: string }).status ?? "");
      if (status === "active") activeKeys.set(id, (activeKeys.get(id) ?? 0) + 1);
      if (status !== "disabled") usableKeys.add(id);
    }
    const today = await todayUse(svc, rows.map(row => row.id));

    // The test table may not exist before the migration runs: the page still works, without history.
    const { data: tests, error: testError } = await svc
      .from("ai_model_tests")
      .select("id,model_id,provider_id,model,provider,ok,http_status,error_code,latency_ms,answer_sample,tested_at")
      .order("tested_at", { ascending: false })
      .limit(2000);
    const latest = new Map<string, TestRow>();
    if (!testError) {
      for (const row of (tests ?? []) as TestRow[]) {
        // Old rows from non-chat models are not a real model failure: do not show them as latest.
        if (row.error_code && NOT_A_FAILURE_CODES.has(row.error_code)) continue;
        const key = row.model_id ?? `${row.provider_id}:${row.model}`;
        if (!latest.has(key)) latest.set(key, row);
      }
    }

    const list = rows.map(row => {
      const providerId = row.provider_connection_id ?? "";
      const freeQuota = Number(row.free_daily_units ?? 0);
      const billing: Billing = modelBilling({
        costPer1kTokens: Number(row.cost_per_1k_tokens ?? 0),
        freeDailyUnits: freeQuota,
        freeRemaining: Math.max(freeQuota - (today.get(row.id) ?? 0), 0),
        hasActiveKey: (activeKeys.get(providerId) ?? 0) > 0 && Boolean(row.provider_connections?.endpoint),
        providerFree: (row.provider_connections?.metadata ?? {}).free_tier === true,
      });
      const testability = chatTestability({ name: row.catalog_key, category: row.category });
      return {
        id: row.id,
        model: row.catalog_key,
        providerId,
        provider: row.provider_connections?.display_name ?? row.provider_connections?.provider_name ?? null,
        category: row.category ?? null,
        availability: row.availability_status ?? "unknown",
        enabled: row.enabled === true,
        testable: testability.testable,
        notTestableReason: testability.reason,
        hasKey: usableKeys.has(providerId),
        hasEndpoint: Boolean(row.provider_connections?.endpoint),
        billing,
        // A model that is not a chat model never shows an old stored result as its latest (a guard
        // model tested before the classification fix must not appear as "successful" any more).
        last: testability.testable ? latest.get(row.id) ?? null : null,
      };
    });
    return c.json({
      models: list,
      message: TEST_MESSAGE,
      historyReady: !testError,
      historyNote: testError ? "برای ثبت نتیجه، migration جدول ai_model_tests را اجرا کن." : null,
    });
  });

  // ---- Test up to MAX_BATCH models in this request ---------------------------------------------
  app.post("/api/admin/model-tests/batch", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const ids = Array.isArray(body.modelIds) ? [...new Set<string>(body.modelIds.filter(isUuid))].slice(0, MAX_BATCH) : [];
    if (ids.length === 0) return c.json({ error: "NO_MODELS" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);

    const results = await testModelsByIds(svc, ids, auth.user.id);
    const tested = results.filter(row => row.ok || !NOT_A_FAILURE_CODES.has(row.error_code ?? "")).length;
    try {
      await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.model_test.batch", metadata: { count: results.length, tested, ok: results.filter(row => row.ok).length } });
    } catch { /* audit is best effort */ }
    return c.json({ results, saved: true, skipped: results.length - tested, saveNote: null });
  });

  // ---- Start a background run: the browser only polls, closing the page does not stop it --------
  app.post("/api/admin/model-tests/run", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    const raw: string[] = Array.isArray(body.modelIds) ? body.modelIds.filter((id: unknown): id is string => isUuid(id)) : [];
    const ids = [...new Set<string>(raw)].slice(0, 500);
    if (ids.length === 0) return c.json({ error: "NO_MODELS" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const result = await startModelTestRun(svc, { actorId: auth.user.id, modelIds: ids });
    if ("error" in result) return c.json({ error: result.error }, 502);
    try {
      await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.model_test.run.started", metadata: { run_id: result.run.id, total: result.run.total } });
    } catch { /* audit is best effort */ }
    return c.json({ run: toPublicModelTestRun(result.run), created: true, active: true }, 201);
  });

  app.get("/api/admin/model-tests/run", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const latest = await latestModelTestRun(svc);
    return c.json({ run: latest ? toPublicModelTestRun(latest.run) : null, active: latest?.run.status === "running" });
  });

  app.post("/api/admin/model-tests/run/cancel", async c => {
    const auth = await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const run = await cancelModelTestRun(svc);
    if (run) {
      try {
        await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.model_test.run.cancelled", metadata: { run_id: run.id } });
      } catch { /* audit is best effort */ }
    }
    return c.json({ run: run ? toPublicModelTestRun(run) : null });
  });

  // ---- CSV of the stored results ---------------------------------------------------------------
  app.get("/api/admin/model-tests/csv", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc
      .from("ai_model_tests")
      .select("id,model_id,provider_id,model,provider,ok,http_status,error_code,latency_ms,answer_sample,tested_at")
      .order("tested_at", { ascending: false })
      .limit(5000);
    if (error) return c.json({ error: "MIGRATION_REQUIRED" }, 409);
    return new Response(testsToCsv((data ?? []) as TestRow[]), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=model-tests.csv", "Cache-Control": "no-store" },
    });
  });

  // ---- Pick this model for the chat panel -------------------------------------------------------
  app.post("/api/admin/model-tests/select", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    if (!isUuid(body.modelId)) return c.json({ error: "INVALID_MODEL" }, 400);
    const category = typeof body.category === "string" && /^[a-z_]{3,20}$/.test(body.category) ? body.category : "chat";
    const result = await selectChatModel(auth.client, { modelId: body.modelId, category, userId: auth.user.id });
    if (!result.ok) {
      if (result.code === "SELECT_FAILED") {
        console.error("model select failed", result.detail ?? "unknown");
        return c.json({ error: "SELECT_FAILED", detail: result.detail ?? null }, 502);
      }
      const status = result.code === "MODEL_NOT_FOUND" ? 404 : 409;
      return c.json({ error: result.code }, status);
    }
    try {
      await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.model_test.select", metadata: { model_id: body.modelId, category } });
    } catch { /* audit is best effort */ }
    return c.json({ ok: true, modelTag: modelFingerprint(String(body.modelId)).slice(0, 6) });
  });

  // ---- Recent failed turns: which model was rejected and with what code -------------------------
  app.get("/api/admin/model-failures", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("audit_logs")
      .select("id,action,metadata,created_at")
      .eq("action", "chat.route_failed")
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) return c.json({ error: "FAILURES_READ_FAILED" }, 502);
    return c.json({
      failures: (data ?? []).map(row => ({
        id: row.id,
        at: row.created_at,
        code: (row.metadata as { code?: string } | null)?.code ?? null,
        trail: Array.isArray((row.metadata as { trail?: unknown } | null)?.trail) ? (row.metadata as { trail: unknown[] }).trail : [],
      })),
    });
  });
}
