import type { SupabaseClient } from "@supabase/supabase-js";
import { adapterFor, mediaChain, type MediaConnection, type MediaKind } from "./mediaProviders";
import { effectiveMediaModel, hasReadyMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

export type MediaReadiness = {
  ready: boolean;
  reason: string | null;
  hint: string | null;
  provider: string | null;
  providerId?: string | null;
  model: string | null;
  adapter?: string | null;
};

/**
 * One source of truth for "can this panel make a real image/video/song right now?".
 * Both /api/media/ready and /api/admin/media-settings use this, so they can never disagree.
 */
export async function mediaReadiness(
  svc: SupabaseClient,
  kind: MediaKind,
  options: { allowAllProviders?: boolean; memberVisibleOnly?: boolean } = {},
): Promise<MediaReadiness> {
  const { data: connections } = await svc
    .from("provider_connections")
    .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
    .eq("enabled", true)
    .limit(100);
  const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean | null }>)
    .filter(row => options.allowAllProviders === true || options.memberVisibleOnly !== true || row.member_visible === true);
  const chain = mediaChain(rows, kind);
  if (chain.length === 0) {
    return {
      ready: false, reason: "NO_MEDIA_PROVIDER", provider: null, providerId: null, model: null, adapter: null,
      hint: options.allowAllProviders === true || options.memberVisibleOnly !== true
        ? "هیچ ارائه‌دهنده‌ای برای این دسته وصل نیست. در تب رسانه یک ارائه‌دهنده اضافه کن."
        : "هیچ ارائه‌دهنده‌ای برای اعضا فعال نیست. به مدیر بگو ارائه‌دهنده را برای اعضا روشن کند.",
    };
  }
  const ids = chain.map(item => item.id);
  const { data: models } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status")
    .in("provider_connection_id", ids)
    .eq("enabled", true)
    .limit(2_000);
  const modelRows = (models ?? []) as MediaModelRow[];
  if (!hasReadyMediaModel(kind, modelRows)) {
    const label = kind === "image" ? "تصویر" : kind === "video" ? "ویدیو" : kind === "music" ? "موسیقی" : "صدا";
    return {
      ready: false, reason: "NO_MEDIA_MODEL", provider: null, providerId: null, model: null, adapter: null,
      hint: `مدل ${label} آماده‌ای روشن نیست. در فهرست مدل‌ها یکی از مدل‌های همین دسته را روشن کن.`,
    };
  }
  const { data: keys } = await svc
    .from("ai_provider_keys")
    .select("provider_connection_id,status")
    .in("provider_connection_id", ids)
    .eq("status", "active")
    .limit(500);
  if ((keys ?? []).length === 0) {
    return {
      ready: false, reason: "NO_MEDIA_KEY", provider: null, providerId: null, model: null, adapter: null,
      hint: "کلید فعالی برای ارائه‌دهنده‌های رسانه ذخیره نشده است.",
    };
  }
  const chosen = pickMediaModels(kind, modelRows);
  const provider = chain.find(item => chosen[item.id]) ?? chain[0];
  const adapter = provider ? adapterFor(provider) : null;
  const model = provider ? effectiveMediaModel(kind, chosen[provider.id], provider.default_model, adapter?.id) : null;
  return {
    ready: true,
    reason: null,
    hint: null,
    provider: provider?.display_name ?? provider?.provider_name ?? null,
    providerId: provider?.id ?? null,
    model,
    adapter: adapter?.id ?? null,
  };
}
