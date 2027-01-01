import type { Hono } from "hono";
import { env, type AppEnv } from "./env";
import { isUuid, readBody, requireAdmin } from "./lib/api";
import { cacheInvalidate, usageSummary } from "./turso";
import { ROUTING_CATEGORIES } from "./lib/categories";
import { modelBilling } from "./lib/modelCost";
import { isImageEditCapable } from "./media/mediaModels";
import { modelSupportsTools, withToolSupport } from "./lib/toolSupport";
import { usageSummaryFromSupabase } from "./lib/usageFallback";
import { createServiceRoleClient } from "./supabase";

/**
 * The six categories the owner can put a model in. A model may be in several at once.
 * Defined once in `lib/categories.ts` and re-exported here for the panel routes.
 */
export const MODEL_CATEGORIES = ROUTING_CATEGORIES;
export type ModelCategory = (typeof MODEL_CATEGORIES)[number];

/** Fixed price units for non-token work (images, video seconds, music tracks, audio minutes). */
export const FIXED_UNITS = ["none", "image", "video_second", "music_track", "audio_minute"] as const;
export type FixedUnit = (typeof FIXED_UNITS)[number];

/** Names that usually mean "this model makes music". Used to surface music models from any provider. */
const MUSIC_PATTERN = /(suno|udio|lyria|riff|ace[-_ ]?step|music|song|melody|harmon)/i;

/** True when a model name looks like a music model, whatever category it was filed under. */
export const isMusicModelName = (name: string): boolean => MUSIC_PATTERN.test(name);

/**
 * Providers that are known to sell music models but have no key flow in the panel yet.
 * They are listed instead of silently disappearing, with the reason.
 */
export const UNSUPPORTED_MUSIC_PROVIDERS = [
  { name: "Suno", note: "کلید API عمومی برای ساخت موسیقی نمی‌دهد؛ فقط از پنل خودش کار می‌کند.", docsUrl: "https://suno.com" },
  { name: "Udio", note: "درگاه API عمومی ندارد؛ افزودن مدل فقط با آدرس اختصاصی خودت ممکن است (حالت دستی).", docsUrl: "https://www.udio.com" },
  { name: "Riffusion", note: "API عمومی پایدار ندارد؛ دسترسی فقط با هماهنگی خودشان است.", docsUrl: "https://www.riffusion.com" },
  { name: "ElevenLabs Music", note: "فقط در پلن‌های خاص باز است و مسیر تولیدش با کلاینت ما نمی‌خواند.", docsUrl: "https://elevenlabs.io" },
];

const isCategory = (value: unknown): value is ModelCategory =>
  typeof value === "string" && (MODEL_CATEGORIES as readonly string[]).includes(value);

const isFixedUnit = (value: unknown): value is FixedUnit =>
  typeof value === "string" && (FIXED_UNITS as readonly string[]).includes(value);

const numberOrNull = (value: unknown): number | null => {
  const number = Number(value);
  return value === null || value === undefined || value === "" || !Number.isFinite(number) ? null : number;
};

const clampNumber = (value: unknown, min: number, max: number, fallback: number): number => {
  const number = numberOrNull(value);
  return number === null ? fallback : Math.min(Math.max(number, min), max);
};

type PricingInput = {
  costPer1kTokens?: unknown;
  fixedUnit?: unknown;
  fixedUnitCost?: unknown;
  freeDailyUnits?: unknown;
};

const pricingColumns = (pricing: PricingInput | undefined) => ({
  cost_per_1k_tokens: clampNumber(pricing?.costPer1kTokens, 0, 100_000, 0),
  fixed_unit: isFixedUnit(pricing?.fixedUnit) ? pricing.fixedUnit : "none",
  fixed_unit_cost: clampNumber(pricing?.fixedUnitCost, 0, 100_000, 0),
  free_daily_units: Math.round(clampNumber(pricing?.freeDailyUnits, 0, 1_000_000, 0)),
});

const categoriesOf = (value: unknown): ModelCategory[] => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter(isCategory))];
};

const todayIso = () => new Date().toISOString().slice(0, 10);

type CatalogModelRow = {
  id: string; catalog_key: string; category: string | null; enabled: boolean | null;
  visible_to_member: boolean | null; availability_status: string | null; provider_connection_id: string | null;
  capabilities?: Record<string, unknown> | null;
  cost_per_1k_tokens: number | string | null; fixed_unit: string | null; fixed_unit_cost: number | string | null;
  free_daily_units: number | null;
  provider_connections?: { provider_name?: string | null; display_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null } | null;
  ai_model_categories?: Array<{ category: string; sort_order: number; enabled: boolean; is_default: boolean }> | null;
  ai_model_daily_usage?: Array<{ day: string; units: number; requests: number; credits: number }> | null;
};

export function registerModelCatalogRoutes(app: Hono<AppEnv>) {
  // ---- Full catalog, one row per model, with categories, key state, price and today's usage -------
  app.get("/api/admin/catalog/models", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("ai_models")
      .select("id,catalog_key,category,enabled,visible_to_member,availability_status,provider_connection_id,capabilities,cost_per_1k_tokens,fixed_unit,fixed_unit_cost,free_daily_units,provider_connections(provider_name,display_name,endpoint,metadata),ai_model_categories(category,sort_order,enabled,is_default),ai_model_daily_usage(day,units,requests,credits)")
      .order("catalog_key", { ascending: true })
      .limit(1000);
    if (error) return c.json({ error: "CATALOG_READ_FAILED" }, 502);

    const { data: keys } = await auth.client
      .from("ai_provider_keys")
      .select("provider_connection_id,key_hint,status")
      .limit(500);
    const keyState = new Map<string, { active: number; hint: string | null }>();
    for (const key of keys ?? []) {
      const providerId = String((key as { provider_connection_id?: string }).provider_connection_id ?? "");
      if (!providerId) continue;
      const state = keyState.get(providerId) ?? { active: 0, hint: null };
      if ((key as { status?: string }).status === "active") {
        state.active += 1;
        state.hint = state.hint ?? ((key as { key_hint?: string | null }).key_hint ?? null);
      }
      keyState.set(providerId, state);
    }

    const today = todayIso();
    const models = ((data ?? []) as CatalogModelRow[]).map(row => {
      const providerId = row.provider_connection_id ?? "";
      const key = keyState.get(providerId) ?? { active: 0, hint: null };
      const usage = (row.ai_model_daily_usage ?? []).find(item => item.day === today) ?? null;
      return {
        id: row.id,
        catalogKey: row.catalog_key,
        // The single stored hint; the full list is in `categories` below.
        category: row.category ?? null,
        providerId,
        providerName: row.provider_connections?.provider_name ?? null,
        providerLabel: row.provider_connections?.display_name ?? row.provider_connections?.provider_name ?? null,
        endpoint: row.provider_connections?.endpoint ?? null,
        enabled: row.enabled === true,
        visibleToMember: row.visible_to_member === true,
        availability: row.availability_status ?? "unknown",
        // Marked editable: the photo editor may use this model for an uploaded photo.
        supportsImageEdit: isImageEditCapable({ provider_connection_id: row.provider_connection_id, catalog_key: row.catalog_key, category: row.category, capabilities: row.capabilities }),
        supportsTools: modelSupportsTools(row.capabilities),
        ineffective: row.capabilities?.ineffective === true,
        ineffectiveReason: typeof row.capabilities?.ineffectiveReason === "string" ? row.capabilities.ineffectiveReason : null,
        categories: (row.ai_model_categories ?? [])
          .filter(item => isCategory(item.category))
          .map(item => ({ category: item.category as ModelCategory, sortOrder: item.sort_order, enabled: item.enabled, isDefault: item.is_default })),
        keyCount: key.active,
        keyHint: key.hint,
        pricing: {
          costPer1kTokens: Number(row.cost_per_1k_tokens ?? 0),
          fixedUnit: isFixedUnit(row.fixed_unit) ? row.fixed_unit : "none",
          fixedUnitCost: Number(row.fixed_unit_cost ?? 0),
          freeDailyUnits: Number(row.free_daily_units ?? 0),
        },
        freeRemaining: Math.max(Number(row.free_daily_units ?? 0) - Number(usage?.units ?? 0), 0),
        // The small free/paid tag and its reason. Members never see this list.
        billing: modelBilling({
          costPer1kTokens: Number(row.cost_per_1k_tokens ?? 0),
          freeDailyUnits: Number(row.free_daily_units ?? 0),
          freeRemaining: Math.max(Number(row.free_daily_units ?? 0) - Number(usage?.units ?? 0), 0),
          hasActiveKey: key.active > 0 && Boolean(row.provider_connections?.endpoint),
          providerFree: (row.provider_connections?.metadata ?? {}).free_tier === true,
        }),
        today: { units: Number(usage?.units ?? 0), requests: Number(usage?.requests ?? 0), credits: Number(usage?.credits ?? 0) },
      };
    });

    return c.json({ categories: MODEL_CATEGORIES, fixedUnits: FIXED_UNITS, models });
  });

  // ---- Change categories, enable state or price of one model --------------------------------------
  app.patch("/api/admin/catalog/models/:id", async c => {
    const auth = await requireAdmin(c);
    const id = c.req.param("id");
    if (!isUuid(id)) return c.json({ error: "INVALID_MODEL" }, 400);
    const body = await readBody(c);
    const categories = categoriesOf(body.categories);
    if (Array.isArray(body.categories) && categories.length === 0) return c.json({ error: "NO_CATEGORY" }, 400);

    const patch: Record<string, unknown> = {};
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body.visibleToMember === "boolean") patch.visible_to_member = body.visibleToMember;
    if (categories.length > 0) patch.category = categories[0];
    if (body.pricing && typeof body.pricing === "object") Object.assign(patch, pricingColumns(body.pricing as PricingInput));
    if (typeof body.supportsTools === "boolean") {
      const current = await auth.client.from("ai_models").select("capabilities").eq("id", id).maybeSingle();
      patch.capabilities = withToolSupport((current.data as { capabilities?: unknown } | null)?.capabilities, body.supportsTools);
    }

    const { error } = await auth.client.from("ai_models").update(patch).eq("id", id);
    if (error) return c.json({ error: "MODEL_SAVE_FAILED" }, 502);

    if (categories.length > 0) {
      const { data: existing } = await auth.client
        .from("ai_model_categories")
        .select("category,sort_order,is_default")
        .eq("model_id", id);
      const previous = new Map((existing ?? []).map(row => [String((row as { category: string }).category), row as { sort_order: number; is_default: boolean }]));

      // New categories go to the end of their own list, so the owner's order is not disturbed.
      const appended: Array<{ category: string; model_id: string; sort_order: number; enabled: boolean }> = [];
      for (const category of categories) {
        if (previous.has(category)) continue;
        const { data: last } = await auth.client
          .from("ai_model_categories")
          .select("sort_order")
          .eq("category", category)
          .order("sort_order", { ascending: false })
          .limit(1);
        const next = Number(((last ?? [])[0] as { sort_order?: number } | undefined)?.sort_order ?? 0) + 10;
        appended.push({ category, model_id: id, sort_order: next, enabled: true });
      }
      const rows = categories.map(category => ({
        category,
        model_id: id,
        sort_order: previous.get(category)?.sort_order ?? appended.find(item => item.category === category)?.sort_order ?? 100,
        enabled: true,
        is_default: previous.get(category)?.is_default === true,
      }));
      const save = await auth.client.from("ai_model_categories").upsert(rows, { onConflict: "category,model_id" });
      if (save.error) return c.json({ error: "CATEGORY_SAVE_FAILED" }, 502);
      const removed = [...previous.keys()].filter(category => !categories.includes(category as ModelCategory));
      if (removed.length > 0) {
        await auth.client.from("ai_model_categories").delete().eq("model_id", id).in("category", removed);
      }
    }

    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.model_catalog.update",
      metadata: { model_id: id, categories, enabled: body.enabled ?? null },
    });
    await cacheInvalidate("models:");
    await cacheInvalidate("runtime:");
    return c.json({ ok: true });
  });

  // ---- Exact order and default model for one category ---------------------------------------------
  app.put("/api/admin/catalog/order", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    if (!isCategory(body.category)) return c.json({ error: "INVALID_CATEGORY" }, 400);
    const modelIds = Array.isArray(body.modelIds)
      ? [...new Set<string>(body.modelIds.filter(isUuid))].slice(0, 200)
      : [];
    const defaultModelId = isUuid(body.defaultModelId) && modelIds.includes(body.defaultModelId) ? body.defaultModelId : modelIds[0] ?? null;
    if (modelIds.length === 0) return c.json({ error: "NO_MODELS" }, 400);

    const rows = modelIds.map((modelId, index) => ({
      category: body.category as ModelCategory,
      model_id: modelId,
      sort_order: (index + 1) * 10,
      enabled: true,
      is_default: modelId === defaultModelId,
    }));
    // The partial unique index allows one default per category; clear the old one first.
    await auth.client.from("ai_model_categories").update({ is_default: false }).eq("category", body.category).eq("is_default", true);
    const { error } = await auth.client.from("ai_model_categories").upsert(rows, { onConflict: "category,model_id" });
    if (error) return c.json({ error: "ORDER_SAVE_FAILED" }, 502);
    await auth.client.from("ai_model_categories").delete().eq("category", body.category).not("model_id", "in", `(${modelIds.join(",")})`);
    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.model_catalog.order",
      metadata: { category: body.category, count: modelIds.length, default_model_id: defaultModelId },
    });
    await cacheInvalidate("models:");
    await cacheInvalidate("runtime:");
    await cacheInvalidate("chain:");
    return c.json({ saved: modelIds.length, defaultModelId });
  });

  // ---- Add one model by hand (for example a paid music model the provider list does not know) -----
  app.post("/api/admin/catalog/models", async c => {
    const auth = await requireAdmin(c);
    const body = await readBody(c);
    if (!isUuid(body.providerId)) return c.json({ error: "INVALID_PROVIDER" }, 400);
    const catalogKey = typeof body.catalogKey === "string" ? body.catalogKey.trim().slice(0, 200) : "";
    if (!catalogKey) return c.json({ error: "INVALID_MODEL" }, 400);
    const categories = categoriesOf(body.categories);
    if (categories.length === 0) return c.json({ error: "NO_CATEGORY" }, 400);

    const { data: provider } = await auth.client
      .from("provider_connections")
      .select("id")
      .eq("id", body.providerId)
      .maybeSingle();
    if (!provider) return c.json({ error: "PROVIDER_NOT_FOUND" }, 404);

    const { data: model, error } = await auth.client
      .from("ai_models")
      .upsert({
        provider_connection_id: body.providerId,
        catalog_key: catalogKey,
        category: categories[0],
        enabled: body.enabled !== false,
        visible_to_member: true,
        availability_status: "available",
        source: "manual",
        ...pricingColumns(body.pricing as PricingInput | undefined),
      }, { onConflict: "provider_connection_id,catalog_key" })
      .select("id")
      .maybeSingle();
    if (error || !model) return c.json({ error: "MODEL_SAVE_FAILED" }, 502);

    const modelId = String((model as { id: string }).id);
    const { data: lastByCategory } = await auth.client
      .from("ai_model_categories")
      .select("category,sort_order")
      .in("category", categories as unknown as string[])
      .order("sort_order", { ascending: false })
      .limit(20);
    const rows = categories.map(category => {
      const top = ((lastByCategory ?? []) as Array<{ category: string; sort_order: number }>)
        .filter(row => row.category === category)
        .reduce((max, row) => Math.max(max, Number(row.sort_order)), 0);
      return { category, model_id: modelId, sort_order: top + 10, enabled: true, is_default: false };
    });
    const saved = await auth.client.from("ai_model_categories").upsert(rows, { onConflict: "category,model_id" });
    if (saved.error) return c.json({ error: "CATEGORY_SAVE_FAILED" }, 502);

    await auth.client.from("audit_logs").insert({
      actor_id: auth.user.id,
      action: "admin.model_catalog.add",
      metadata: { model_id: modelId, catalog_key: catalogKey, categories },
    });
    await cacheInvalidate("models:");
    await cacheInvalidate("runtime:");
    return c.json({ model: { id: modelId, catalogKey, categories } }, 201);
  });

  // ---- Usage and cost log (admin only; members never see a model name) ----------------------------
  app.get("/api/admin/catalog/usage", async c => {
    const auth = await requireAdmin(c);
    const days = Math.min(Math.max(Number(c.req.query("days")) || 7, 1), 90);
    const tursoRows = await usageSummary(days);
    const service = env.SUPABASE_URL?.trim() && env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      ? createServiceRoleClient()
      : null;
    const rows = tursoRows ?? await usageSummaryFromSupabase(service, days);
    const { data: todayRows } = await auth.client
      .from("ai_model_daily_usage")
      .select("model_id,day,units,requests,credits,ai_models(catalog_key,provider_connections(display_name,provider_name))")
      .eq("day", todayIso())
      .order("units", { ascending: false })
      .limit(200);
    return c.json({
      configured: rows !== null,
      source: tursoRows !== null ? "turso" : rows !== null ? "supabase" : null,
      rows: rows ?? [],
      today: ((todayRows ?? []) as Array<Record<string, unknown>>).map(row => {
        const model = (row.ai_models ?? {}) as { catalog_key?: string; provider_connections?: { display_name?: string; provider_name?: string } | null };
        return {
          modelId: String(row.model_id),
          catalogKey: model.catalog_key ?? null,
          provider: model.provider_connections?.display_name ?? model.provider_connections?.provider_name ?? null,
          units: Number(row.units ?? 0),
          requests: Number(row.requests ?? 0),
          credits: Number(row.credits ?? 0),
        };
      }),
    });
  });

  // ---- Music: what the current keys already offer, and what cannot be supported -------------------
  app.get("/api/admin/catalog/music", async c => {
    const auth = await requireAdmin(c);
    const { data, error } = await auth.client
      .from("ai_models")
      .select("id,catalog_key,enabled,availability_status,provider_connection_id,fixed_unit,fixed_unit_cost,free_daily_units,provider_connections(provider_name,display_name),ai_model_categories(category)")
      .order("catalog_key", { ascending: true })
      .limit(1000);
    if (error) return c.json({ error: "CATALOG_READ_FAILED" }, 502);

    const music = ((data ?? []) as unknown as CatalogModelRow[])
      .filter(row => {
        const inMusic = (row.ai_model_categories ?? []).some(item => item.category === "music");
        return inMusic || isMusicModelName(row.catalog_key);
      })
      .map(row => ({
        id: row.id,
        catalogKey: row.catalog_key,
        providerName: row.provider_connections?.display_name ?? row.provider_connections?.provider_name ?? null,
        enabled: row.enabled === true && (row.ai_model_categories ?? []).some(item => item.category === "music" && item.enabled),
        availability: row.availability_status ?? "unknown",
        inMusicCategory: (row.ai_model_categories ?? []).some(item => item.category === "music"),
        pricing: {
          fixedUnit: isFixedUnit(row.fixed_unit) ? row.fixed_unit : "none",
          fixedUnitCost: Number(row.fixed_unit_cost ?? 0),
          freeDailyUnits: Number(row.free_daily_units ?? 0),
        },
      }));

    return c.json({
      music,
      detected: music.filter(row => row.inMusicCategory).length,
      unsupported: UNSUPPORTED_MUSIC_PROVIDERS,
      note: "مدل موسیقی فقط وقتی در مسیر موسیقی می‌آید که در دستهٔ موسیقی فعال باشد.",
    });
  });
}
