import type { Context, Hono } from "hono";
import type { AppEnv } from "./env";
import { env } from "./env";
import { isUuid, readBody, requireAdmin, requireOwner } from "./lib/api";
import { validateEndpoint } from "./lib/providers";
import { addProviderKey, keyCounts, type KeyCounts } from "./providerKeys";
import { cacheInvalidate, cacheSet, usageBreakdown, usageBreakdownForUser } from "./turso";
import { routingPolicyForSave } from "./lib/routing";
import { summarizeUsage } from "./lib/usageSummary";
import { usageBreakdownFromSupabase } from "./lib/usageFallback";
import { authenticateSupabaseRequest, createServiceRoleClient } from "./supabase";
import { profileFields } from "./lib/profileFields";
import { ASSISTANT_DEFAULTS } from "./lib/assistantDefaults";
import { decryptSecret, providerKeyAad } from "./providerSecrets";
import { listProviderModels } from "./providers/modelList";
import { ROUTING_CATEGORIES, normalizeCategory, type RoutingCategory } from "./lib/categories";
import { notifyMember } from "./push/notifyMember";
import { adapterFor, type MediaConnection, type MediaKind } from "./media/mediaProviders";
import { mediaProviderStatus } from "./media/mediaProviderStatus";
import { mediaReadiness } from "./media/mediaReadiness";
import { modelSupportsTools } from "./lib/toolSupport";
import { isKeylessProvider } from "./lib/keyless";

const BUILTIN_PROVIDERS = [
  "Cloudflare", "DeepSeek", "Gemini", "Groq", "HuggingFace", "Mistral", "OpenRouter", "SambaNova", "xAI/Grok", "Apinex",
] as const;

type ProviderInput = {
  providerName?: unknown;
  displayName?: unknown;
  endpoint?: unknown;
  apiType?: unknown;
  defaultModel?: unknown;
  apiKey?: unknown;
  enabled?: unknown;
  memberVisible?: unknown;
  monthlyLimitTokens?: unknown;
  monthlyLimitUsd?: unknown;
};

function configuredProvider() {
  return {
    provider: env.SK_AI_PROVIDER?.trim() || null,
    model: env.SK_AI_MODEL?.trim() || null,
    baseUrlConfigured: Boolean(env.SK_AI_BASE_URL?.trim()),
    keyConfigured: Boolean(env.SK_AI_API_KEY?.trim()),
  };
}

export function hasConfiguredProvider(
  providers: Array<{ id?: unknown; endpoint?: unknown; enabled?: unknown; provider_name?: unknown; display_name?: unknown; metadata?: Record<string, unknown> | null }>,
  counts: KeyCounts,
): boolean {
  return providers.some(provider => {
    const id = typeof provider.id === "string" ? provider.id : "";
    const endpoint = typeof provider.endpoint === "string" ? provider.endpoint.trim() : "";
    return provider.enabled === true && endpoint !== "" &&
      ((counts.get(id)?.active ?? 0) > 0 || isKeylessProvider({
        provider_name: typeof provider.provider_name === "string" ? provider.provider_name : null,
        display_name: typeof provider.display_name === "string" ? provider.display_name : null,
        endpoint,
        metadata: provider.metadata,
      }));
  });
}

function text(value: unknown, fallback = "") { return typeof value === "string" ? value.trim() : fallback; }
function safeLimit(value: unknown) { const number = Number(value); return Number.isSafeInteger(number) && number >= 0 ? number : null; }
function publicProvider(row: Record<string, unknown>, counts?: KeyCounts, media?: { ineffective: boolean; ineffectiveReason: string | null }) {
  const keys = counts?.get(row.id as string);
  return {
    id: row.id, providerName: row.provider_name, displayName: row.display_name, endpoint: row.endpoint,
    apiType: row.api_type, defaultModel: row.default_model, enabled: row.enabled, healthStatus: row.health_status,
    lastError: row.last_error, lastTestedAt: row.last_tested_at, usageTokens: row.usage_tokens ?? 0,
    usageAmountMinor: row.usage_amount_minor ?? 0, usageResetAt: row.usage_reset_at, lastUsageAt: row.last_usage_at,
    keyConfigured: (keys?.total ?? 0) > 0 || Boolean(row.secret_ref), keyCount: keys?.total ?? 0, activeKeyCount: keys?.active ?? 0, metadata: row.metadata ?? {},
    // false = "فقط مدیر". The panel warns when this is true but no key is healthy.
    memberVisible: row.member_visible === true,
    ineffective: media?.ineffective === true,
    ineffectiveReason: media?.ineffectiveReason ?? null,
  };
}

/** Media-only providers get an honest badge; ordinary chat providers are left untouched. */
function mediaStatusFor(row: Record<string, unknown>, readyModels: Array<{ provider_connection_id: string; category: string | null }>) {
  const metadata = (row.metadata ?? {}) as Record<string, unknown>;
  if (metadata.media !== true) return undefined;
  const connection = { ...row, metadata } as unknown as MediaConnection;
  const adapter = adapterFor(connection);
  const hasReadyModel = readyModels.some(model => model.provider_connection_id === row.id && adapter.kinds.includes(String(model.category) as MediaKind));
  return mediaProviderStatus(connection, { hasReadyModel });
}

async function effectiveMediaSettings(base: Record<string, unknown> | null) {
  const svc = createServiceRoleClient();
  const [image, music, voice] = svc
    ? await Promise.all([
        mediaReadiness(svc, "image", { allowAllProviders: true }),
        mediaReadiness(svc, "music", { allowAllProviders: true }),
        mediaReadiness(svc, "voice", { allowAllProviders: true }),
      ])
    : [null, null, null];
  const row = base ?? {
    id: true, music_provider: null, voice_provider: null, image_provider: null, enabled: false,
    voice_consent_required: true, voice_sample_bucket: "sk-private-files", updated_at: null,
  };
  return {
    ...row,
    // The live chain is the only truth: a stale row must never disagree with /api/media/ready.
    image_provider: image?.ready ? image.provider : null,
    music_provider: music?.ready ? music.provider : null,
    voice_provider: voice?.ready ? voice.provider : null,
    enabled: Boolean(image?.ready || music?.ready || voice?.ready),
    readiness: { image, music, voice },
  };
}

export async function refreshProviderCatalogs() {
  const service = createServiceRoleClient();
  if (!service) return { discovered: 0, error: "SERVICE_ROLE_NOT_CONFIGURED" };
  const startedAt = new Date().toISOString();
  await service.from("ai_catalog_refresh_settings").update({ last_started_at: startedAt, last_error: null, updated_at: startedAt }).eq("id", true);
  const { data: providers, error } = await service.from("provider_connections").select("id,provider_name,endpoint,enabled").eq("enabled", true).limit(100);
  if (error) return { discovered: 0, error: "PROVIDER_DISCOVERY_READ_FAILED" };
  let discovered = 0;
  for (const provider of providers ?? []) {
    if (!provider.endpoint) continue;
    const { data: claimed } = await service.rpc("claim_provider_key", { p_provider_id: provider.id, p_exclude: [] });
    const claim = Array.isArray(claimed) ? claimed[0] : null;
    const key = claim ? await decryptSecret(claim.r_ciphertext as string, providerKeyAad(claim.r_id as string, provider.id as string)) : null;
    if (!key) continue;
    try {
      // Cloudflare Workers AI has no /models endpoint: the adapter reads its search API instead.
      const listing = await listProviderModels(provider, key);
      await service.rpc("report_provider_key_result", { p_key_id: claim.r_id, p_status: listing.status, p_tokens: 0, p_retry_after_seconds: null, p_error: listing.error });
      if (!listing.ok) continue;
      const rows: Array<Record<string, unknown>> = listing.models.map(model => ({
        provider_connection_id: provider.id,
        catalog_key: model.key,
        capabilities: model.capabilities,
        category: model.categories[0] ?? "chat",
        availability_status: "available",
        source: "provider-catalog",
        discovered_at: new Date().toISOString(),
        description: model.description,
      }));
      const categoriesByKey = new Map(listing.models.map(model => [model.key, model.categories]));
      if (rows.length) {
        await service.from("ai_models").upsert(rows, { onConflict: "provider_connection_id,catalog_key" });
        const { data: saved } = await service
          .from("ai_models")
          .select("id,catalog_key,category")
          .eq("provider_connection_id", provider.id)
          .limit(1000);
        const categoryRows = (saved ?? []).flatMap(row => {
          const key = String((row as { catalog_key: string }).catalog_key);
          const groups = categoriesByKey.get(key) ?? [normalizeCategory((row as { category?: string }).category) ?? "chat"];
          return groups.map(category => ({
            model_id: String((row as { id: string }).id),
            category,
            sort_order: 100,
            enabled: true,
          }));
        }).filter(row => (ROUTING_CATEGORIES as readonly string[]).includes(row.category));
        if (categoryRows.length) {
          await service.from("ai_model_categories").upsert(categoryRows, { onConflict: "category,model_id" });
        }
        await cacheSet(`catalog:${provider.id}`, rows.map(row => ({ key: row.catalog_key, category: row.category })), 1800);
      }
      discovered += rows.length;
      await service.from("provider_connections").update({ health_status: "healthy", last_tested_at: new Date().toISOString(), last_error: null }).eq("id", provider.id);
    } catch (error) {
      await service.from("provider_connections").update({ health_status: "error", last_tested_at: new Date().toISOString(), last_error: error instanceof Error ? error.message.slice(0, 240) : "catalog discovery failed" }).eq("id", provider.id);
    }
  }
  await service.from("ai_catalog_refresh_settings").update({ last_completed_at: new Date().toISOString(), last_discovered_count: discovered, last_error: null, updated_at: new Date().toISOString() }).eq("id", true);
  return { discovered, error: null };
}

/** Called by the Cron Trigger (every 30 minutes); refreshes only when the admin's schedule says it is due. */
export async function runScheduledCatalogRefresh() {
  const service = createServiceRoleClient();
  if (!service) return;
  const { data: settings } = await service.from("ai_catalog_refresh_settings").select("enabled,runs_per_day,last_completed_at").eq("id", true).limit(1).maybeSingle();
  if (!settings?.enabled) return;
  const intervalMs = 24 * 60 * 60 * 1000 / (settings.runs_per_day === 2 ? 2 : 3);
  if (!settings.last_completed_at || Date.now() - new Date(settings.last_completed_at).getTime() >= intervalMs) await refreshProviderCatalogs();
}

export function registerAdminRoutes(app: Hono<AppEnv>) {
  app.get("/api/admin/provider-status", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("provider_connections").select("id,provider_name,display_name,endpoint,api_type,default_model,enabled,health_status,last_error,last_tested_at,usage_tokens,usage_amount_minor,usage_reset_at,last_usage_at,secret_ref,metadata").order("created_at", { ascending: true }).limit(100);
    if (error) return c.json({ error: "PROVIDERS_READ_FAILED" }, 502);
    const counts = await keyCounts(auth.client);
    const providers = (data ?? []) as Array<Record<string, unknown>>;
    const { data: mediaModels } = await auth.client.from("ai_models").select("provider_connection_id,category").eq("enabled", true).limit(2_000);
    const readyModels = (mediaModels ?? []) as Array<{ provider_connection_id: string; category: string | null }>;
    return c.json({ configured: hasConfiguredProvider(providers, counts) || Boolean(env.SK_AI_API_KEY?.trim() && env.SK_AI_BASE_URL?.trim() && env.SK_AI_MODEL?.trim()), ...configuredProvider(), providers: providers.map(row => publicProvider(row, counts, mediaStatusFor(row, readyModels))), supportedProviders: BUILTIN_PROVIDERS });
  });

  app.get("/api/admin/providers", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("provider_connections").select("id,provider_name,display_name,endpoint,api_type,default_model,enabled,member_visible,health_status,last_error,last_tested_at,usage_tokens,usage_amount_minor,usage_reset_at,last_usage_at,secret_ref,metadata").order("created_at", { ascending: true }).limit(100);
    if (error) return c.json({ error: "PROVIDERS_READ_FAILED" }, 502);
    const counts = await keyCounts(auth.client);
    const { data: mediaModels } = await auth.client.from("ai_models").select("provider_connection_id,category").eq("enabled", true).limit(2_000);
    const readyModels = (mediaModels ?? []) as Array<{ provider_connection_id: string; category: string | null }>;
    return c.json({ providers: (data ?? []).map(row => publicProvider(row, counts, mediaStatusFor(row, readyModels))), supportedProviders: BUILTIN_PROVIDERS });
  });

  app.post("/api/admin/providers", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const body = reqBody as ProviderInput;
    const providerName = text(body.providerName);
    const endpoint = validateEndpoint(text(body.endpoint));
    const apiKey = text(body.apiKey);
    if (!providerName) return c.json({ error: "PROVIDER_NAME_REQUIRED" }, 400);
    // The base URL is whatever the admin enters (any OpenAI-compatible service, e.g. Apinex); only https on public hosts.
    if (!endpoint) return c.json({ error: "INVALID_ENDPOINT" }, 400);
    if (apiKey && (!env.SUPABASE_URL?.trim() || !env.SUPABASE_SERVICE_ROLE_KEY?.trim())) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    if (apiKey && !env.SK_PROVIDER_ENCRYPTION_KEY?.trim()) return c.json({ error: "PROVIDER_ENCRYPTION_NOT_CONFIGURED" }, 503);
    const keyService = apiKey ? createServiceRoleClient() : null;
    const monthlyLimitTokens = safeLimit(body.monthlyLimitTokens);
    const monthlyLimitUsd = typeof body.monthlyLimitUsd === "number" && Number.isFinite(body.monthlyLimitUsd) && body.monthlyLimitUsd >= 0 ? body.monthlyLimitUsd : null;
    // A keyless endpoint (for example OVHcloud anonymous) is saved without a key and needs no encryption.
    const keyless = isKeylessProvider({ provider_name: providerName, display_name: text(body.displayName, providerName), endpoint });
    const { data, error } = await auth.client.from("provider_connections").insert({ provider_name: providerName, display_name: text(body.displayName, providerName), endpoint, api_type: text(body.apiType, "openai-compatible"), default_model: text(body.defaultModel) || null, enabled: body.enabled === true, health_status: "configured", metadata: { monthlyLimitTokens, monthlyLimitUsd, ...(keyless ? { keyless: true } : {}) }, created_by: auth.user.id }).select("id,provider_name,display_name,endpoint,api_type,default_model,enabled,health_status,last_error,last_tested_at,usage_tokens,usage_amount_minor,usage_reset_at,last_usage_at,secret_ref,metadata").limit(1).single();
    if (error || !data) return c.json({ error: "PROVIDER_CREATE_FAILED" }, 409);
    if (apiKey) {
      const added = await addProviderKey(keyService!, { providerId: data.id as string, label: "primary", apiKey, createdBy: auth.user.id });
      if ("error" in added) {
        await keyService!.from("provider_connections").delete().eq("id", data.id);
        return c.json({ error: added.error }, 502);
      }
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider.create", metadata: { provider_id: data.id, provider_name: data.provider_name } });
    return c.json({ provider: publicProvider(data, await keyCounts(auth.client)) }, 201);
  });

  app.patch("/api/admin/providers/:id", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const body = reqBody as ProviderInput;
    const patch: Record<string, unknown> = {};
    if (typeof body.displayName === "string") patch.display_name = body.displayName.trim();
    if (typeof body.endpoint === "string" && body.endpoint.trim()) { const checked = validateEndpoint(body.endpoint); if (!checked) return c.json({ error: "INVALID_ENDPOINT" }, 400); patch.endpoint = checked; }
    if (typeof body.apiType === "string") patch.api_type = body.apiType.trim();
    if (typeof body.defaultModel === "string") patch.default_model = body.defaultModel.trim() || null;
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body.memberVisible === "boolean") patch.member_visible = body.memberVisible;
    const newApiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";
    if (newApiKey && (!env.SUPABASE_URL?.trim() || !env.SUPABASE_SERVICE_ROLE_KEY?.trim())) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    if (newApiKey && !env.SK_PROVIDER_ENCRYPTION_KEY?.trim()) return c.json({ error: "PROVIDER_ENCRYPTION_NOT_CONFIGURED" }, 503);
    const keyService = newApiKey ? createServiceRoleClient() : null;
    if (body.monthlyLimitTokens !== undefined || body.monthlyLimitUsd !== undefined) patch.metadata = { monthlyLimitTokens: safeLimit(body.monthlyLimitTokens), monthlyLimitUsd: typeof body.monthlyLimitUsd === "number" && body.monthlyLimitUsd >= 0 ? body.monthlyLimitUsd : null };
    if (!Object.keys(patch).length && !newApiKey) return c.json({ error: "NO_PROVIDER_CHANGES" }, 400);
    const { data, error } = await auth.client.from("provider_connections").update(Object.keys(patch).length ? patch : { health_status: "configured" }).eq("id", c.req.param("id")).select("id,provider_name,display_name,endpoint,api_type,default_model,enabled,member_visible,health_status,last_error,last_tested_at,usage_tokens,usage_amount_minor,usage_reset_at,last_usage_at,secret_ref,metadata").limit(1).single();
    if (error || !data) return c.json({ error: "PROVIDER_UPDATE_FAILED" }, 404);
    if (newApiKey) {
      // A key sent here is ADDED to the provider's key pool (use /api/admin/provider-keys to manage the pool).
      const added = await addProviderKey(keyService!, { providerId: data.id as string, label: `key-${Date.now().toString(36)}`, apiKey: newApiKey, createdBy: auth.user.id });
      if ("error" in added) return c.json({ error: added.error }, 502);
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider.update", metadata: { provider_id: data.id, changed: [...Object.keys(patch), ...(newApiKey ? ["api_key_added"] : [])] } });
    return c.json({ provider: publicProvider(data, await keyCounts(auth.client)) });
  });

  app.delete("/api/admin/providers/:id", async c => {
    const auth = await requireAdmin(c);
    const { error } = await auth.client.from("provider_connections").delete().eq("id", c.req.param("id"));
    if (error) return c.json({ error: "PROVIDER_DELETE_FAILED" }, 404);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.provider.delete", metadata: { provider_id: c.req.param("id") } });
    return c.body(null, 204);
  });

  app.get("/api/admin/settings/backups", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("admin_settings_backups").select("id,label,created_at,restored_at").order("created_at", { ascending: false }).limit(50);
    if (error) return c.json({ error: "BACKUPS_READ_FAILED" }, 502);
    return c.json({ backups: data ?? [] });
  });

  app.post("/api/admin/settings/backups", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const label = text(reqBody?.label, `backup-${new Date().toISOString()}`);
    const { data, error } = await auth.client.from("provider_connections").select("id,provider_name,display_name,endpoint,api_type,default_model,enabled,health_status,last_error,last_tested_at,usage_tokens,usage_amount_minor,usage_reset_at,last_usage_at,secret_ref,metadata").order("created_at", { ascending: true }).limit(100);
    if (error) return c.json({ error: "BACKUP_SOURCE_READ_FAILED" }, 502);
    const payload = { version: 1, createdAt: new Date().toISOString(), providers: data ?? [] };
    const { data: backup, error: backupError } = await auth.client.from("admin_settings_backups").insert({ label, payload, created_by: auth.user.id }).select("id,label,created_at,restored_at").limit(1).single();
    if (backupError || !backup) return c.json({ error: "BACKUP_CREATE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.settings.backup.create", metadata: { backup_id: backup.id } });
    return c.json({ backup }, 201);
  });

  app.post("/api/admin/settings/backups/:id/restore", async c => {
    const auth = await requireAdmin(c);
    const { data: backup, error } = await auth.client.from("admin_settings_backups").select("id,payload").eq("id", c.req.param("id")).limit(1).single();
    if (error || !backup || !Array.isArray((backup.payload as { providers?: unknown[] }).providers)) return c.json({ error: "BACKUP_NOT_FOUND" }, 404);
    const providers = (backup.payload as { providers: Array<Record<string, unknown>> }).providers;
    for (const provider of providers.slice(0, 100)) {
      if (typeof provider.id !== "string" || typeof provider.provider_name !== "string" || typeof provider.endpoint !== "string" || typeof provider.secret_ref !== "string") continue;
      await auth.client.from("provider_connections").upsert({ id: provider.id, provider_name: provider.provider_name, display_name: provider.display_name, endpoint: provider.endpoint, api_type: provider.api_type, default_model: provider.default_model, enabled: provider.enabled === true, health_status: provider.health_status, last_error: provider.last_error, usage_tokens: Number(provider.usage_tokens) || 0, usage_amount_minor: Number(provider.usage_amount_minor) || 0, usage_reset_at: provider.usage_reset_at, last_usage_at: provider.last_usage_at, secret_ref: provider.secret_ref, metadata: provider.metadata ?? {}, created_by: auth.user.id }, { onConflict: "id" });
    }
    await auth.client.from("admin_settings_backups").update({ restored_at: new Date().toISOString() }).eq("id", c.req.param("id"));
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.settings.backup.restore", metadata: { backup_id: c.req.param("id"), provider_count: providers.length } });
    return c.json({ restored: true, providerCount: providers.length });
  });

  app.get("/api/admin/ai-profile", async c => {
    // The old personality row is the owner's alone and no longer feeds the chat.
    const auth = await requireOwner(c);
    const { data, error } = await auth.client.from("admin_ai_profiles").select("id,assistant_name,system_prompt,response_style,language_policy,enabled_tools,updated_at").eq("id", true).limit(1).maybeSingle();
    if (error) return c.json({ error: "AI_PROFILE_READ_FAILED" }, 502);
    return c.json({ profile: data });
  });

  app.put("/api/admin/ai-profile", async c => {
    const reqBody = await readBody(c);
    const auth = await requireOwner(c);
    const body = reqBody ?? {};
    const tools = Array.isArray(body.enabledTools) ? body.enabledTools.filter((tool: unknown): tool is string => typeof tool === "string").slice(0, 50) : [];
    const { data, error } = await auth.client.from("admin_ai_profiles").upsert({ id: true, assistant_name: typeof body.assistantName === "string" ? body.assistantName.trim().slice(0, 120) : "دستیار هوشمند SK", system_prompt: typeof body.systemPrompt === "string" ? body.systemPrompt.slice(0, 20_000) : "", response_style: typeof body.responseStyle === "string" ? body.responseStyle : "balanced", language_policy: typeof body.languagePolicy === "string" ? body.languagePolicy : "user-language", enabled_tools: tools, updated_by: auth.user.id, updated_at: new Date().toISOString() }).select("id,assistant_name,system_prompt,response_style,language_policy,enabled_tools,updated_at").limit(1).single();
    if (error || !data) return c.json({ error: "AI_PROFILE_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.ai_profile.update", metadata: { tool_count: tools.length } });
    return c.json({ profile: data });
  });

  // ---- Two assistant profiles (member and admin); only admins read or write them ---------------
  app.get("/api/admin/assistant-profiles", async c => {
    // Prompts, model settings and the three personas belong to the owner alone.
    await requireOwner(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    // Each role keeps its own row. The old single personality row is never copied into any role.
    const legacy = await svc.from("admin_ai_profiles").select("assistant_name,system_prompt,response_style,language_policy").eq("id", true).maybeSingle();
    const columns = "kind,display_name,system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,history_mode,audience,openness,updated_at";
    const baseColumns = "kind,display_name,system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,history_mode,updated_at";
    // An older database may not have the two admin columns yet: the page still loads, and says so.
    let needsMigration = false;
    const first = await svc.from("assistant_profiles").select(columns).order("kind", { ascending: true }).limit(10);
    let data = first.data as Array<Record<string, unknown>> | null;
    let error: { message: string } | null = first.error;
    if (error) {
      needsMigration = true;
      const second = await svc.from("assistant_profiles").select(baseColumns).order("kind", { ascending: true }).limit(10);
      data = second.data as Array<Record<string, unknown>> | null;
      error = second.error;
    }
    if (error) return c.json({ error: "ASSISTANT_PROFILES_READ_FAILED", detail: error.message }, 502);
    return c.json({
      profiles: data ?? [],
      needsMigration,
      legacyAvailable: Boolean(legacy.data?.system_prompt?.trim()),
      singleSource: "پرامپت‌ها فقط در همین بخش ذخیره می‌شوند؛ تب قدیمی «شخصیت هوش مصنوعی» حذف شده است.",
    });
  });

  app.put("/api/admin/assistant-profiles/:kind", async c => {
    const reqBody = await readBody(c);
    const auth = await requireOwner(c);
    const kind = c.req.param("kind");
    if (kind !== "member" && kind !== "admin" && kind !== "owner") return c.json({ error: "INVALID_PROFILE_KIND" }, 400);
    const defaults = ASSISTANT_DEFAULTS[kind];
    const body = reqBody ?? {};
    const number = (value: unknown, min: number, max: number) => {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : null;
    };
    const temperature = number(body.temperature, 0, 2);
    const topP = number(body.topP, 0.1, 1);
    const maxTokens = number(body.maxTokens, 64, 16_384);
    const tone = typeof body.tone === "string" ? body.tone.trim().slice(0, 40) : "friendly";
    const historyMode = body.historyMode === "off" || body.historyMode === "full" ? body.historyMode : "summary";
    // Audience and openness exist only for the admin chat; a member row is always cleared.
    const { audience, openness } = profileFields(kind, body);
    const patch: Record<string, unknown> = {
      update_at_placeholder: undefined,
      kind,
      display_name: typeof body.displayName === "string" && body.displayName.trim() ? body.displayName.trim().slice(0, 120) : defaults.displayName,
      // An empty prompt keeps the default of this role, never another role's text.
      system_prompt: typeof body.systemPrompt === "string" && body.systemPrompt.trim() ? body.systemPrompt.slice(0, 20_000) : defaults.systemPrompt,
      tone: tone || defaults.tone,
      response_style: typeof body.responseStyle === "string" && body.responseStyle.trim() ? body.responseStyle.trim().slice(0, 40) : defaults.responseStyle,
      language_policy: typeof body.languagePolicy === "string" && body.languagePolicy.trim() ? body.languagePolicy.trim().slice(0, 40) : defaults.languagePolicy,
      temperature: temperature ?? defaults.temperature,
      top_p: topP ?? defaults.topP,
      max_tokens: Math.round(maxTokens ?? defaults.maxTokens),
      history_mode: historyMode,
      audience,
      openness,
      updated_by: auth.user.id,
      updated_at: new Date().toISOString(),
    };
    delete patch.update_at_placeholder;
    // Service role: the row belongs to the panel, not to one login, and RLS must not block a save.
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    let save = await svc
      .from("assistant_profiles")
      .upsert(patch, { onConflict: "kind" })
      .select("kind,display_name,system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,history_mode,audience,openness,updated_at")
      .single();
    let needsMigration = false;
    if (save.error) {
      // Retry without the two new columns, so the rest of the profile is never lost.
      const { audience: _a, openness: _o, ...rest } = patch as Record<string, unknown>;
      needsMigration = true;
      save = await svc
        .from("assistant_profiles")
        .upsert(rest, { onConflict: "kind" })
        .select("kind,display_name,system_prompt,tone,response_style,language_policy,temperature,top_p,max_tokens,history_mode,updated_at")
        .single();
    }
    const { data, error } = save;
    if (error || !data) {
      return c.json({ error: "ASSISTANT_PROFILE_SAVE_FAILED", detail: error?.message ?? "ذخیره پروفایل برنگشت." }, 502);
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.assistant_profile.update", metadata: { kind } });
    return c.json({ profile: data, needsMigration });
  });

  app.get("/api/admin/media-settings", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("admin_media_settings").select("id,music_provider,voice_provider,image_provider,enabled,voice_consent_required,voice_sample_bucket,updated_at").eq("id", true).limit(1).maybeSingle();
    if (error) return c.json({ error: "MEDIA_SETTINGS_READ_FAILED" }, 502);
    const settings = await effectiveMediaSettings((data ?? null) as Record<string, unknown> | null);
    return c.json({ settings });
  });

  app.put("/api/admin/media-settings", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const body = reqBody ?? {};
    const { data, error } = await auth.client.from("admin_media_settings").upsert({ id: true, music_provider: typeof body.musicProvider === "string" ? body.musicProvider.trim() || null : null, voice_provider: typeof body.voiceProvider === "string" ? body.voiceProvider.trim() || null : null, image_provider: typeof body.imageProvider === "string" ? body.imageProvider.trim() || null : null, enabled: body.enabled === true, voice_consent_required: body.voiceConsentRequired !== false, voice_sample_bucket: "sk-private-files", updated_by: auth.user.id, updated_at: new Date().toISOString() }).select("id,music_provider,voice_provider,image_provider,enabled,voice_consent_required,voice_sample_bucket,updated_at").limit(1).single();
    if (error || !data) return c.json({ error: "MEDIA_SETTINGS_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.media_settings.update", metadata: { enabled: data.enabled } });
    const settings = await effectiveMediaSettings(data as Record<string, unknown>);
    return c.json({ settings });
  });

  /**
   * The complete model list plus counts computed by the database.
   * The old 500-row order-by-category page stopped before the coding group, so the panel showed
   * "0 ready models". The list is now read page by page until the end, and the counts come from here.
   */
  const catalogSnapshot = async (client: Parameters<typeof keyCounts>[0]) => {
    const columns = "id,provider_connection_id,catalog_key,capabilities,enabled,visible_to_member,category,availability_status,source,discovered_at,description";
    const models: Array<Record<string, unknown>> = [];
    const pageSize = 1000;
    for (let page = 0; page < 10; page += 1) {
      const { data, error } = await client.from("ai_models").select(columns).order("catalog_key", { ascending: true }).range(page * pageSize, page * pageSize + pageSize - 1);
      if (error) return { error: error.message } as const;
      models.push(...((data ?? []) as Array<Record<string, unknown>>));
      if ((data ?? []).length < pageSize) break;
    }
    const { data: chips, error: chipsError } = await client.from("ai_model_categories").select("category,model_id,enabled").limit(20_000);
    if (chipsError) return { error: chipsError.message } as const;
    const counts = Object.fromEntries(ROUTING_CATEGORIES.map(category => [category, 0])) as Record<RoutingCategory, number>;
    for (const chip of chips ?? []) {
      const category = normalizeCategory(chip.category);
      if (category && chip.enabled === true) counts[category] += 1;
    }
    const ready = Object.fromEntries(ROUTING_CATEGORIES.map(category => [category, 0])) as Record<RoutingCategory, number>;
    const modelRows = new Map(models.map(row => [String(row.id), row]));
    const keys = await keyCounts(client);
    for (const chip of chips ?? []) {
      const category = normalizeCategory(chip.category);
      if (!category || chip.enabled !== true) continue;
      const model = modelRows.get(String(chip.model_id));
      if (!model || model.enabled !== true) continue;
      const active = keys.get(String(model.provider_connection_id))?.active ?? 0;
      if (active > 0) ready[category] += 1;
    }
    return { models, counts, ready, total: models.length };
  };

  app.get("/api/admin/models/catalog", async c => {
    const auth = await requireAdmin(c);
    const snapshot = await catalogSnapshot(auth.client);
    if ("error" in snapshot) return c.json({ error: "MODEL_CATALOG_READ_FAILED", detail: snapshot.error }, 502);
    return c.json({
      models: snapshot.models.map(row => ({ ...row, supportsTools: modelSupportsTools(row.capabilities) })),
      total: snapshot.total,
      counts: snapshot.counts,
      ready: snapshot.ready,
      categories: ROUTING_CATEGORIES,
      source: "ai_model_categories",
    });
  });

  app.get("/api/admin/capabilities", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("ai_capability_policies").select("capability,enabled,availability_status,requires_approval,allowed_roles,provider_required,updated_at").order("capability", { ascending: true }).limit(50);
    if (error) return c.json({ error: "CAPABILITIES_READ_FAILED" }, 502);
    return c.json({ capabilities: data ?? [] });
  });

  app.put("/api/admin/capabilities", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const incoming = Array.isArray(reqBody?.capabilities) ? reqBody.capabilities : [];
    const allowedStatus = new Set(["ready", "unconfigured", "unsupported", "blocked"]);
    for (const item of incoming.slice(0, 50)) {
      if (!item || typeof item.capability !== "string") continue;
      const capability = item.capability.trim().slice(0, 80);
      if (!capability) continue;
      const status = allowedStatus.has(item.availabilityStatus) ? item.availabilityStatus : "unconfigured";
      const roles = Array.isArray(item.allowedRoles) ? item.allowedRoles.filter((role: unknown): role is string => role === "admin" || role === "member").slice(0, 5) : ["admin"];
      const { error } = await auth.client.from("ai_capability_policies").upsert({ capability, enabled: item.enabled === true, availability_status: status, requires_approval: item.requiresApproval !== false, allowed_roles: roles.length ? roles : ["admin"], provider_required: typeof item.providerRequired === "string" ? item.providerRequired.trim().slice(0, 120) || null : null, updated_by: auth.user.id, updated_at: new Date().toISOString() }, { onConflict: "capability" });
      if (error) return c.json({ error: "CAPABILITIES_SAVE_FAILED" }, 502);
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.capabilities.update", metadata: { capability_count: incoming.length } });
    const { data } = await auth.client.from("ai_capability_policies").select("capability,enabled,availability_status,requires_approval,allowed_roles,provider_required,updated_at").order("capability", { ascending: true }).limit(50);
    return c.json({ capabilities: data ?? [] });
  });

  app.get("/api/admin/models/routing", async c => {
    const auth = await requireAdmin(c);
    const [{ data: policies, error: policiesError }, { data: refresh, error: refreshError }] = await Promise.all([
      auth.client.from("ai_routing_policies").select("category,selection_mode,selected_model_id,fallback_model_id,enabled,updated_at").order("category", { ascending: true }).limit(20),
      auth.client.from("ai_catalog_refresh_settings").select("id,enabled,runs_per_day,last_started_at,last_completed_at,last_discovered_count,last_error,updated_at").eq("id", true).limit(1).maybeSingle(),
    ]);
    if (policiesError || refreshError) return c.json({ error: "MODEL_ROUTING_READ_FAILED" }, 502);
    const snapshot = await catalogSnapshot(auth.client);
    // The saved manual model may be deleted, disabled or without a healthy key. The panel must say
    // so in Persian and show which model really answers, instead of silently looking "not saved".
    const selectedIds = (policies ?? []).map(row => String((row as { selected_model_id?: string | null }).selected_model_id ?? "")).filter(Boolean);
    const counts = await keyCounts(auth.client);
    const { data: chosenRows } = selectedIds.length
      ? await auth.client.from("ai_models").select("id,catalog_key,enabled,availability_status,provider_connection_id").in("id", selectedIds).limit(50)
      : { data: [] as Array<Record<string, unknown>> };
    const chosenById = new Map((chosenRows ?? []).map(row => [String((row as { id: string }).id), row as Record<string, unknown>]));
    const policiesWithState = (policies ?? []).map(row => {
      const chosen = chosenById.get(String((row as { selected_model_id?: string | null }).selected_model_id ?? ""));
      const providerId = String(chosen?.provider_connection_id ?? "");
      const activeKeys = providerId ? (counts.get(providerId)?.active ?? 0) : 0;
      return {
        ...row,
        selected_model_key: chosen ? String(chosen.catalog_key ?? "") : null,
        selected_ready: Boolean(chosen && chosen.enabled === true && chosen.availability_status === "available" && activeKeys > 0),
      };
    });
    return c.json({
      policies: policiesWithState,
      refresh,
      categories: ROUTING_CATEGORIES,
      ...("error" in snapshot ? { counts: null, ready: null } : { counts: snapshot.counts, ready: snapshot.ready, total: snapshot.total }),
    });
  });

  app.put("/api/admin/models/routing", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const body = reqBody ?? {};
    const incoming = Array.isArray(body.policies) ? body.policies : [];
    // The panel sends database names, mobile clients send camelCase. Both must save the same model.
    for (const policy of incoming.slice(0, 20)) {
      if (!policy || typeof policy !== "object") continue;
      const normalized = routingPolicyForSave(policy as Record<string, unknown>);
      if (!normalized.category) continue;
      const { error } = await auth.client.from("ai_routing_policies").upsert({
        ...normalized,
        updated_by: auth.user.id,
        updated_at: new Date().toISOString(),
      }, { onConflict: "category" });
      if (error) return c.json({ error: "MODEL_ROUTING_SAVE_FAILED", detail: error.message }, 502);
    }
    const refresh = body.refresh ?? {};
    const runs = Number(refresh.runsPerDay) === 2 ? 2 : 3;
    const { data, error } = await auth.client.from("ai_catalog_refresh_settings").upsert({ id: true, enabled: refresh.enabled !== false, runs_per_day: runs, updated_by: auth.user.id, updated_at: new Date().toISOString() }).select("id,enabled,runs_per_day,last_started_at,last_completed_at,last_discovered_count,last_error,updated_at").limit(1).single();
    if (error) return c.json({ error: "MODEL_ROUTING_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.models.routing.update", metadata: { policy_count: incoming.length, runs_per_day: runs } });
    // The chat reads a one-minute cache: without this the old model would answer the next message.
    await cacheInvalidate("runtime:");
    await cacheInvalidate("chain:");
    const saved = await auth.client.from("ai_routing_policies").select("category,selection_mode,selected_model_id,fallback_model_id,enabled,updated_at").order("category", { ascending: true }).limit(20);
    return c.json({ refresh: data, policies: saved.data ?? [] });
  });

  app.post("/api/admin/models/refresh-now", async c => {
    const auth = await requireAdmin(c);
    return c.redirect("/api/admin/models/discover", 307);
  });

  app.post("/api/admin/models/discover", async c => {
    const auth = await requireAdmin(c);
    const result = await refreshProviderCatalogs();
    if (result.error === "SERVICE_ROLE_NOT_CONFIGURED") return c.json({ error: result.error }, 503);
    if (result.error) return c.json({ error: result.error }, 502);
    const discovered = result.discovered;
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.models.discover", metadata: { discovered } });
    return c.json({ discovered });
  });

  app.get("/api/admin/mfa/factors", async c => {
    const auth = await requireAdmin(c, true);
    const { data, error } = await auth.client.auth.mfa.listFactors();
    if (error) return c.json({ error: "MFA_FACTORS_READ_FAILED" }, 502);
    return c.json({ factors: data.all.map((factor) => ({ id: factor.id, type: factor.factor_type, status: factor.status, friendlyName: factor.friendly_name })) });
  });

  app.post("/api/admin/mfa/enroll", async c => {
    const auth = await requireAdmin(c, true);
    const { data, error } = await auth.client.auth.mfa.enroll({ factorType: "totp", friendlyName: "SK admin authenticator" });
    if (error) return c.json({ error: "MFA_ENROLL_FAILED" }, 502);
    return c.json({ factor: { id: data.id, type: data.type, friendlyName: data.friendly_name, qr: data.totp.qr_code, secret: data.totp.secret } }, 201);
  });

  app.post("/api/admin/mfa/verify", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c, true);
    const factorId = typeof reqBody?.factorId === "string" ? reqBody.factorId : "";
    const code = typeof reqBody?.code === "string" ? reqBody.code.trim() : "";
    if (!factorId || !/^\d{6}$/.test(code)) return c.json({ error: "INVALID_MFA_CODE" }, 400);
    const challenge = await auth.client.auth.mfa.challenge({ factorId });
    if (challenge.error) return c.json({ error: "MFA_CHALLENGE_FAILED" }, 502);
    const verification = await auth.client.auth.mfa.verify({ factorId, challengeId: challenge.data.id, code });
    if (verification.error) return c.json({ error: "MFA_VERIFY_FAILED" }, 401);
    return c.json({ verified: true });
  });

  // Real numbers for the admin overview. A zero always carries the reason, never a dash.
  app.get("/api/admin/overview", async c => {
    await requireAdmin(c);
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVER_NOT_CONFIGURED" }, 503);
    const count = async (query: PromiseLike<{ count: number | null }>): Promise<number> => {
      const { count: value } = await query;
      return Number(value ?? 0);
    };
    const [members, activeMembers, openTickets, pendingOrders, quotaRows, quotaMembers, ledgerUsers] = await Promise.all([
      count(svc.from("profiles").select("id", { count: "exact", head: true })),
      count(svc.from("profiles").select("id", { count: "exact", head: true }).is("suspended_at", null)),
      count(svc.from("support_tickets").select("id", { count: "exact", head: true }).eq("status", "open")),
      count(svc.from("payment_orders").select("id", { count: "exact", head: true }).in("status", ["pending", "redirected"])),
      count(svc.from("user_quotas").select("owner_id", { count: "exact", head: true }).not("daily_token_limit", "is", null)),
      count(svc.from("user_quotas").select("owner_id", { count: "exact", head: true })),
      count(svc.from("credits_ledger").select("id", { count: "exact", head: true })),
    ]);
    // Usage lives in Turso; when it is absent, read real numbers from Supabase or say so.
    const tursoRows = await usageBreakdown(1).catch(() => null);
    const rows = tursoRows ?? await usageBreakdownFromSupabase(svc, null, 1).catch(() => null);
    const today = new Date().toISOString().slice(0, 10);
    const todayRows = (rows ?? []).filter(row => row.day === today);
    const requests = todayRows.reduce((sum, row) => sum + row.requests, 0);
    const tokens = todayRows.reduce((sum, row) => sum + row.tokens, 0);
    return c.json({
      members, activeMembers, openTickets, pendingOrders,
      quotas: { members: quotaMembers, configured: quotaRows },
      ledgerEntries: ledgerUsers,
      usage: {
        configured: rows !== null,
        source: rows === null ? null : tursoRows !== null ? "turso" : "supabase",
        requests, tokens,
      },
    });
  });

  // One member's real numbers, used by the member preview in the owner panel.
  app.get("/api/admin/members/:id/overview", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_MEMBER" }, 400);
    const svc = createServiceRoleClient();
    const client = svc ?? auth.client;
    const { data: profile } = await client
      .from("profiles")
      .select("id,display_name,role,avatar_url,suspended_at")
      .eq("id", id)
      .maybeSingle();
    if (!profile) return c.json({ error: "PROFILE_NOT_FOUND" }, 404);
    const { data: balance } = svc ? await svc.rpc("credit_balance", { p_owner: id }) : { data: null };
    const tursoRows = await usageBreakdownForUser(id, 7);
    const rows = tursoRows ?? (svc ? await usageBreakdownFromSupabase(svc, id, 7).catch(() => null) : null);
    const view = summarizeUsage(rows ?? [], new Date().toISOString().slice(0, 10));
    const avatar = typeof profile.avatar_url === "string" && profile.avatar_url.startsWith("file:")
      ? profile.avatar_url.slice(5)
      : null;
    return c.json({
      member: {
        id: profile.id,
        displayName: profile.display_name,
        role: profile.role,
        avatarFileId: avatar,
        suspended: Boolean(profile.suspended_at),
      },
      balance: balance === null || balance === undefined ? null : Number(balance),
      usageConfigured: rows !== null,
      usageSource: rows === null ? null : tursoRows !== null ? "turso" : "supabase",
      ...view,
    });
  });

  // Paged so the list has a real end: `total` is the full count, `hasMore` closes the list.
  app.get("/api/admin/members", async c => {
    const auth = await requireAdmin(c);
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 25, 1), 100);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
    const { data, error, count } = await auth.client
      .from("profiles")
      .select("id,display_name,role,preferred_language,email_verified_at,suspended_at,created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (error) return c.json({ error: "MEMBERS_READ_FAILED" }, 502);
    const total = count ?? null;
    return c.json({ members: data ?? [], limit, offset, total, hasMore: total === null ? (data?.length ?? 0) === limit : offset + (data?.length ?? 0) < total });
  });

  app.post("/api/admin/inbox", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const recipientId = typeof reqBody?.recipientId === "string" ? reqBody.recipientId : "";
    const title = typeof reqBody?.title === "string" ? reqBody.title.trim() : "";
    const body = typeof reqBody?.body === "string" ? reqBody.body.trim() : "";
    if (!recipientId || !title || !body) return c.json({ error: "INVALID_MESSAGE" }, 400);
    const svc = createServiceRoleClient();
    const sender = svc ?? auth.client;
    const notice = await notifyMember(sender, { recipientId, senderId: auth.user.id, senderKind: "admin", title, body, url: "/inbox" });
    if (!notice.inboxMessageId) return c.json({ error: "INBOX_SEND_FAILED" }, 502);
    const { data } = await auth.client.from("inbox_messages").select("id,recipient_id,title,created_at").eq("id", notice.inboxMessageId).maybeSingle();
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, subject_user_id: recipientId, action: "admin.inbox.send", metadata: { message_id: notice.inboxMessageId, push_sent: notice.pushSent } });
    return c.json({ message: data ?? { id: notice.inboxMessageId, recipient_id: recipientId, title }, pushSent: notice.pushSent }, 201);
  });

  app.get("/api/admin/members/:userId/conversations", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("conversations").select("id,title,workspace_id,created_at,updated_at,archived_at").eq("owner_id", c.req.param("userId")).order("updated_at", { ascending: false }).limit(100);
    if (error) return c.json({ error: "CONVERSATIONS_READ_FAILED" }, 502);
    return c.json({ conversations: data ?? [] });
  });

  app.get("/api/admin/conversations/:conversationId/messages", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("messages").select("id,author_id,actor,body,metadata,created_at").eq("conversation_id", c.req.param("conversationId")).order("created_at", { ascending: true }).limit(500);
    if (error) return c.json({ error: "MESSAGES_READ_FAILED" }, 502);
    return c.json({ messages: data ?? [] });
  });

  app.post("/api/admin/credits", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const ownerId = typeof reqBody?.ownerId === "string" ? reqBody.ownerId : "";
    const amount = Number(reqBody?.amount);
    const note = typeof reqBody?.note === "string" ? reqBody.note.trim() : "";
    // Optional message to the member. Empty is allowed: the member then gets no inbox message.
    const message = typeof reqBody?.message === "string" ? reqBody.message.trim().slice(0, 1000) : "";
    if (!ownerId || !isUuid(ownerId) || !Number.isSafeInteger(amount) || amount === 0 || !note) return c.json({ error: "INVALID_CREDIT_ADJUSTMENT" }, 400);
    const idempotencyKey = `admin-adjustment:${auth.user.id}:${ownerId}:${crypto.randomUUID()}`;
    // The ledger note keeps both the reason and the message, so the history shows what the member was told.
    const ledgerNote = message ? `${note} | پیام به عضو: ${message}` : note;
    const { data, error } = await auth.client.from("credits_ledger").insert({ owner_id: ownerId, kind: "admin_adjustment", amount, idempotency_key: idempotencyKey, note: ledgerNote, created_by: auth.user.id }).select("id,owner_id,amount,note,created_at").limit(1).single();
    if (error || !data) return c.json({ error: "CREDIT_ADJUSTMENT_FAILED" }, 502);
    let inboxMessageId: string | null = null;
    let messageSent = true;
    let pushSent = 0;
    if (message) {
      const title = amount > 0 ? "شارژ اعتبار" : "کسر اعتبار";
      const body = `مبلغ: ${amount > 0 ? "+" : "−"}${Math.abs(amount).toLocaleString("fa-IR")} اعتبار\n\n${message}`;
      const svc = createServiceRoleClient();
      const writer = svc ?? auth.client;
      const notice = await notifyMember(writer, { recipientId: ownerId, senderId: auth.user.id, senderKind: "admin", title, body, url: "/inbox", tag: "credit" });
      inboxMessageId = notice.inboxMessageId;
      pushSent = notice.pushSent;
      if (!inboxMessageId) messageSent = false;
    }
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, subject_user_id: ownerId, action: "admin.credits.adjust", metadata: { ledger_id: data.id, amount, message: message || null, inbox_message_id: inboxMessageId, push_sent: pushSent } });
    return c.json({ entry: data, messageSent, inboxMessageId, pushSent }, 201);
  });

  app.get("/api/admin/orders", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("payment_orders").select("id,owner_id,status,package_code,credits,amount_minor,currency,metadata,paid_at,created_at").order("created_at", { ascending: false }).limit(200);
    if (error) return c.json({ error: "ORDERS_READ_FAILED" }, 502);
    const orders = (data ?? []).map(order => {
      const metadata = order.metadata && typeof order.metadata === "object" ? order.metadata as Record<string, unknown> : {};
      return {
        ...order,
        receipt_object_key: typeof metadata.receipt_object_key === "string" ? metadata.receipt_object_key : null,
        approved_at: typeof metadata.approved_at === "string" ? metadata.approved_at : order.paid_at,
      };
    });
    return c.json({ orders });
  });

  app.post("/api/admin/orders/:id/approve", async c => {
    const auth = await requireAdmin(c);
    if (!isUuid(c.req.param("id"))) return c.json({ error: "INVALID_ORDER" }, 400);
    const { data: result, error } = await auth.client.rpc("credit_payment_order", {
      p_order_id: c.req.param("id"),
      p_reference_id: `manual-${crypto.randomUUID()}`,
    });
    if (error) return c.json({ error: "ORDER_APPROVAL_FAILED" }, error.message.includes("not found") ? 404 : 409);
    return c.json({ order: result });
  });

  app.post("/api/admin/orders/:id/reject", async c => {
    const auth = await requireAdmin(c);
    if (!isUuid(c.req.param("id"))) return c.json({ error: "INVALID_ORDER" }, 400);
    const { data: current, error: readError } = await auth.client.from("payment_orders")
      .select("metadata")
      .eq("id", c.req.param("id"))
      .eq("status", "pending")
      .maybeSingle();
    if (readError) return c.json({ error: "ORDER_READ_FAILED" }, 502);
    if (!current) return c.json({ error: "ORDER_REJECT_FAILED" }, 409);
    const metadata = current.metadata && typeof current.metadata === "object"
      ? current.metadata as Record<string, unknown>
      : {};
    const { data, error } = await auth.client.from("payment_orders").update({
      status: "rejected",
      metadata: { ...metadata, reviewed_by: auth.user.id, reviewed_at: new Date().toISOString() },
      updated_at: new Date().toISOString(),
    }).eq("id", c.req.param("id")).eq("status", "pending").select("id,status,updated_at").limit(1).single();
    if (error || !data) return c.json({ error: "ORDER_REJECT_FAILED" }, 409);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.order.reject", metadata: { order_id: c.req.param("id") } });
    return c.json({ order: data });
  });

  app.get("/api/admin/audit", async c => {
    const auth = await requireAdmin(c);
    // The overview card takes the newest 20; the full page asks for more with `limit`.
    const limit = Math.min(Math.max(Number(c.req.query("limit")) || 20, 1), 200);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
    const { data, error } = await auth.client.from("audit_logs").select("id,actor_id,subject_user_id,action,metadata,created_at").order("created_at", { ascending: false }).range(offset, offset + limit - 1);
    if (error) return c.json({ error: "AUDIT_READ_FAILED" }, 502);
    return c.json({ events: data ?? [] });
  });
  app.get("/api/admin/packages", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("credit_packages").select("code,title,credits,amount_minor,currency,active,sort_order,updated_at").order("sort_order", { ascending: true }).limit(100);
    if (error) return c.json({ error: "PACKAGES_READ_FAILED" }, 502);
    return c.json({ packages: data ?? [] });
  });

  app.put("/api/admin/packages", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const incoming = Array.isArray(reqBody?.packages) ? reqBody.packages.slice(0, 50) : [];
    const rows: Array<Record<string, unknown>> = [];
    for (const item of incoming) {
      const code = typeof item?.code === "string" ? item.code.trim().toLowerCase() : "";
      const title = typeof item?.title === "string" ? item.title.trim().slice(0, 120) : "";
      const credits = Number(item?.credits);
      const amountMinor = Number(item?.amountMinor);
      if (!/^[a-z0-9_-]{2,40}$/.test(code) || !title || !Number.isSafeInteger(credits) || credits <= 0 || !Number.isSafeInteger(amountMinor) || amountMinor < 0) return c.json({ error: "INVALID_PACKAGE" }, 400);
      rows.push({ code, title, credits, amount_minor: amountMinor, currency: typeof item?.currency === "string" && item.currency.trim() ? item.currency.trim().toUpperCase().slice(0, 8) : "IRR", active: item?.active !== false, sort_order: Number.isSafeInteger(Number(item?.sortOrder)) ? Number(item.sortOrder) : 0, updated_at: new Date().toISOString() });
    }
    if (!rows.length) return c.json({ error: "NO_PACKAGES" }, 400);
    const { error } = await auth.client.from("credit_packages").upsert(rows, { onConflict: "code" });
    if (error) return c.json({ error: "PACKAGES_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.packages.update", metadata: { count: rows.length } });
    return c.json({ saved: rows.length });
  });

  app.get("/api/admin/billing", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client.from("billing_settings").select("credits_per_1k_tokens,free_grant_credits,min_balance_to_chat,updated_at").eq("id", true).maybeSingle();
    if (error) return c.json({ error: "BILLING_READ_FAILED" }, 502);
    return c.json({ settings: data });
  });

  app.put("/api/admin/billing", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    const rate = Number(reqBody?.creditsPer1kTokens);
    const grant = Number(reqBody?.freeGrantCredits);
    const minimum = Number(reqBody?.minBalanceToChat);
    if (!Number.isFinite(rate) || rate < 0 || rate > 1_000_000 || !Number.isSafeInteger(grant) || grant < 0 || !Number.isSafeInteger(minimum) || minimum < 0) return c.json({ error: "INVALID_BILLING_SETTINGS" }, 400);
    const { data, error } = await auth.client.from("billing_settings").upsert({ id: true, credits_per_1k_tokens: rate, free_grant_credits: grant, min_balance_to_chat: minimum, updated_at: new Date().toISOString() }).select("credits_per_1k_tokens,free_grant_credits,min_balance_to_chat,updated_at").single();
    if (error || !data) return c.json({ error: "BILLING_SAVE_FAILED" }, 502);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, action: "admin.billing.update", metadata: { rate, grant, minimum } });
    return c.json({ settings: data });
  });

  app.post("/api/admin/members/:userId/suspend", async c => {
    const reqBody = await readBody(c);
    const auth = await requireAdmin(c);
    if (!isUuid(c.req.param("userId"))) return c.json({ error: "INVALID_MEMBER" }, 400);
    if (c.req.param("userId") === auth.user.id) return c.json({ error: "CANNOT_SUSPEND_SELF" }, 400);
    const suspended = reqBody?.suspended !== false;
    const svc = createServiceRoleClient();
    if (!svc) return c.json({ error: "SERVICE_ROLE_NOT_CONFIGURED" }, 503);
    const { data, error } = await svc.from("profiles").update({ suspended_at: suspended ? new Date().toISOString() : null }).eq("id", c.req.param("userId")).select("id,suspended_at").maybeSingle();
    if (error) return c.json({ error: "MEMBER_UPDATE_FAILED" }, 502);
    if (!data) return c.json({ error: "MEMBER_NOT_FOUND" }, 404);
    await auth.client.from("audit_logs").insert({ actor_id: auth.user.id, subject_user_id: c.req.param("userId"), action: suspended ? "admin.member.suspend" : "admin.member.unsuspend", metadata: {} });
    return c.json({ member: data });
  });
}
