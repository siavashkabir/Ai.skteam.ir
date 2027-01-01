import type { Hono } from "hono";
import { env, type AppEnv } from "./env";
import { ApiError, isUuid, readBody, requireAdmin, requireMember } from "./lib/api";
import { createServiceRoleClient } from "./supabase";
import { addProviderKey, parseKeyList } from "./providerKeys";
import { decryptSecret, providerKeyAad } from "./providerSecrets";
import { cacheGet, cacheSet, usageSummary } from "./turso";
import { providerAuthHeaders } from "./lib/keyless";
import { usageSummaryFromSupabase } from "./lib/usageFallback";

const KEY_COLUMNS = "id,provider_connection_id,label,key_hint,status,priority,daily_request_limit,usage_day,requests_today,tokens_today,requests_total,tokens_total,consecutive_failures,cooldown_until,last_used_at,last_status,last_error,created_at";
const CATEGORIES = new Set(["content", "chat", "coding", "image", "media", "voice", "music", "other"]);

function publicKey(row: Record<string, unknown>) {
  const resting = typeof row.cooldown_until === "string" && new Date(row.cooldown_until).getTime() > Date.now();
  return {
    id: row.id, providerId: row.provider_connection_id, label: row.label, hint: row.key_hint ? `••••${row.key_hint}` : null, status: resting && row.status === "active" ? "cooling_down" : row.status,
    priority: row.priority, dailyRequestLimit: row.daily_request_limit, requestsToday: row.usage_day === new Date().toISOString().slice(0, 10) ? row.requests_today : 0,
    tokensToday: row.usage_day === new Date().toISOString().slice(0, 10) ? row.tokens_today : 0, requestsTotal: row.requests_total, tokensTotal: row.tokens_total,
    consecutiveFailures: row.consecutive_failures, cooldownUntil: row.cooldown_until, lastUsedAt: row.last_used_at, lastStatus: row.last_status, lastError: row.last_error, createdAt: row.created_at,
  };
}

const intOrNull = (value: unknown) => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

export function registerRouterAdminRoutes(app: Hono<AppEnv>) {
  // ---- The key pool (admin only; plaintext keys are accepted once, encrypted, and never returned) ------
  app.get("/api/admin/provider-keys", async c => {
    const auth = await requireAdmin(c);
    const providerId = c.req.query("providerId");
    let query = auth.client.from("ai_provider_keys").select(KEY_COLUMNS).order("priority", { ascending: true }).order("created_at", { ascending: true }).limit(500);
    if (providerId) { if (!isUuid(providerId)) return c.json({ error: "INVALID_PROVIDER" }, 400); query = query.eq("provider_connection_id", providerId); }
    const { data, error } = await query;
    if (error) return c.json({ error: "PROVIDER_KEYS_READ_FAILED" }, 502);
    return c.json({ keys: (data ?? []).map(publicKey) });
  });

  // One key (`apiKey`) or many at once (`apiKeys`: array, or one per line).
  app.post("/api/admin/provider-keys", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    if (!isUuid(body.providerId)) return c.json({ error: "INVALID_PROVIDER" }, 400);
    const keys = parseKeyList(body.apiKeys ?? body.apiKey).slice(0, 20);
    if (!keys.length) return c.json({ error: "NO_VALID_KEYS" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    const { data: provider } = await svc.from("provider_connections").select("id").eq("id", body.providerId).maybeSingle();
    if (!provider) return c.json({ error: "PROVIDER_NOT_FOUND" }, 404);
    const { count } = await svc.from("ai_provider_keys").select("id", { count: "exact", head: true }).eq("provider_connection_id", body.providerId);
    const baseLabel = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : "key";
    const created: string[] = [];
    for (const [index, apiKey] of keys.entries()) {
      const result = await addProviderKey(svc, { providerId: body.providerId, label: keys.length === 1 && body.label ? baseLabel : `${baseLabel}-${(count ?? 0) + index + 1}`, apiKey, createdBy: auth.user.id, priority: intOrNull(body.priority) ?? 100, dailyRequestLimit: intOrNull(body.dailyRequestLimit) });
      if ("error" in result) return c.json({ error: result.error, created: created.length }, result.error === "PROVIDER_ENCRYPTION_NOT_CONFIGURED" ? 503 : 409);
      created.push(result.id);
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider_key.create", metadata: { provider_id: body.providerId, count: created.length } });
    return c.json({ created: created.length, ids: created }, 201);
  });

  app.patch("/api/admin/provider-keys/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_KEY" }, 400);
    const body = await readBody(c);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body.label === "string" && body.label.trim()) patch.label = body.label.trim().slice(0, 80);
    if (body.priority !== undefined && Number.isSafeInteger(Number(body.priority))) patch.priority = Number(body.priority);
    if (body.dailyRequestLimit !== undefined) patch.daily_request_limit = intOrNull(body.dailyRequestLimit);
    if (body.status === "disabled") patch.status = "disabled";
    // Re-enabling (also an `invalid` key the admin has replaced or fixed) clears its failure state.
    if (body.status === "active" || body.resetCooldown === true) Object.assign(patch, { ...(body.status === "active" ? { status: "active" } : {}), consecutive_failures: 0, cooldown_until: null, last_error: null });
    if (Object.keys(patch).length === 1) return c.json({ error: "NO_CHANGES" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.from("ai_provider_keys").update(patch).eq("id", id).select(KEY_COLUMNS).maybeSingle();
    if (error) return c.json({ error: "PROVIDER_KEY_UPDATE_FAILED" }, 502);
    if (!data) return c.json({ error: "PROVIDER_KEY_NOT_FOUND" }, 404);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider_key.update", metadata: { key_id: id, changed: Object.keys(patch).filter(key => key !== "updated_at") } });
    return c.json({ key: publicKey(data) });
  });

  app.delete("/api/admin/provider-keys/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_KEY" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.from("ai_provider_keys").delete().eq("id", id).select("id").maybeSingle();
    if (error) return c.json({ error: "PROVIDER_KEY_DELETE_FAILED" }, 502);
    if (!data) return c.json({ error: "PROVIDER_KEY_NOT_FOUND" }, 404);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider_key.delete", metadata: { key_id: id } });
    return c.body(null, 204);
  });

  // Quick check of one key: lists the provider's models (OpenAI-compatible `GET {baseUrl}/models`).
  app.post("/api/admin/provider-keys/:id/test", async c => {
    await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_KEY" }, 400);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    const { data: key } = await svc.from("ai_provider_keys").select("id,provider_connection_id,ciphertext").eq("id", id).maybeSingle();
    if (!key) return c.json({ error: "PROVIDER_KEY_NOT_FOUND" }, 404);
    const { data: provider } = await svc.from("provider_connections").select("provider_name,display_name,endpoint,metadata").eq("id", key.provider_connection_id).maybeSingle();
    const apiKey = await decryptSecret(key.ciphertext as string, providerKeyAad(key.id as string, key.provider_connection_id as string));
    if (!provider?.endpoint || !apiKey) return c.json({ ok: false, error: "KEY_UNREADABLE" }, 409);
    let status = 0;
    try {
      const response = await fetch(`${(provider.endpoint as string).replace(/\/+$/, "")}/models`, { headers: providerAuthHeaders(apiKey, provider as { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null }), signal: AbortSignal.timeout(15_000) });
      status = response.status;
    } catch { status = 0; }
    await svc.rpc("report_provider_key_result", { p_key_id: id, p_status: status || 0, p_tokens: 0, p_retry_after_seconds: null, p_error: status ? null : "no response" });
    return c.json({ ok: status >= 200 && status < 300, status });
  });

  // ---- Fallback chain: the order in which models are tried -------------------------------------------
  app.get("/api/admin/route-targets", async c => {
    const auth = await requireAdmin(c);
    const category = c.req.query("category") ?? "chat";
    if (!CATEGORIES.has(category)) return c.json({ error: "INVALID_CATEGORY" }, 400);
    const mapped = category === "content" || category === "other" ? "chat" : category === "media" ? "video" : category;
    const { data, error } = await auth.client.from("ai_model_categories").select("id,category,sort_order,enabled,is_default,model_id,ai_models(catalog_key,provider_connection_id,provider_connections(provider_name,display_name))").eq("category", mapped).order("sort_order", { ascending: true }).limit(100);
    if (error) return c.json({ error: "ROUTE_TARGETS_READ_FAILED" }, 502);
    return c.json({ category, targets: data ?? [] });
  });

  app.put("/api/admin/route-targets", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    if (!CATEGORIES.has(body.category)) return c.json({ error: "INVALID_CATEGORY" }, 400);
    const modelIds: string[] = Array.isArray(body.modelIds) ? [...new Set<string>(body.modelIds.filter(isUuid))].slice(0, 20) : [];
    if (!modelIds.length) return c.json({ error: "NO_MODELS" }, 400);
    const mapped = body.category === "content" || body.category === "other" ? "chat" : body.category === "media" ? "video" : body.category;
    const rows = modelIds.map((modelId, index) => ({ category: mapped, model_id: modelId, sort_order: (index + 1) * 10, enabled: true, is_default: index === 0 }));
    await auth.client.from("ai_model_categories").update({ is_default: false }).eq("category", mapped).eq("is_default", true);
    const { error } = await auth.client.from("ai_model_categories").upsert(rows, { onConflict: "category,model_id" });
    if (error) return c.json({ error: "ROUTE_TARGETS_SAVE_FAILED" }, 502);
    await auth.client.from("ai_model_categories").delete().eq("category", mapped).not("model_id", "in", `(${modelIds.join(",")})`);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.route_targets.update", metadata: { category: body.category, count: modelIds.length } });
    return c.json({ saved: modelIds.length });
  });

  // ---- Usage (Turso) ----------------------------------------------------------------------------------
  app.get("/api/admin/usage/summary", async c => {
    await requireAdmin(c);
    const days = Math.min(Math.max(Number(c.req.query("days")) || 7, 1), 90);
    const tursoRows = await usageSummary(days);
    const service = env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      ? createServiceRoleClient()
      : null;
    const rows = tursoRows ?? await usageSummaryFromSupabase(service, days);
    return c.json({ configured: rows !== null, source: tursoRows !== null ? "turso" : rows !== null ? "supabase" : null, rows: rows ?? [] });
  });

  // ---- Models members may see (cached for 5 minutes in Turso) ---------------------------------------
  app.get("/api/v1/models", async c => {
    await requireMember(c);
    const category = c.req.query("category") === "coding" ? "coding" : "chat";
    const cacheKey = `models:visible:${category}`;
    const cached = await cacheGet<unknown[]>(cacheKey);
    if (cached) return c.json({ models: cached, cached: true });
    const svc = createServiceRoleClient();
    if (!svc) throw new ApiError(503, "SERVER_NOT_CONFIGURED");
    const { data, error } = await svc.from("ai_models").select("id,catalog_key,category,ai_model_categories!inner(category,enabled,sort_order)").eq("enabled", true).eq("visible_to_member", true).eq("ai_model_categories.category", category).eq("ai_model_categories.enabled", true).order("catalog_key", { ascending: true }).limit(200);
    if (error) return c.json({ error: "MODELS_READ_FAILED" }, 502);
    await cacheSet(cacheKey, data ?? [], 300);
    return c.json({ models: data ?? [], cached: false });
  });
}
