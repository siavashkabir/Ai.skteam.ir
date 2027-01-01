import type { SupabaseClient } from "@supabase/supabase-js";
import { adapterFor, mediaChain, type MediaConnection, type MediaKind } from "./mediaProviders";
import { effectiveMediaModel, hasReadyMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

export type ReadyKind = "image" | "image.edit" | "video" | "music" | "voice";

/** Maps every key the panel sends (short or full) to one media kind; null means invalid. */
export function parseMediaReadyKind(raw: string): ReadyKind | null {
  const value = String(raw ?? "").trim().toLowerCase();
  if (value === "image" || value === "image.generate") return "image";
  if (value === "image.edit" || value === "image-edit") return "image.edit";
  if (value === "video" || value === "video.generate") return "video";
  if (value === "music" || value === "music.generate") return "music";
  if (value === "voice" || value === "voice.generate") return "voice";
  return null;
}

const KIND_LABEL_FA: Record<MediaKind, string> = { image: "ساخت عکس", video: "ساخت ویدیو", music: "ساخت موسیقی", voice: "صدا" };

function noProviderHint(kind: MediaKind, allowAll: boolean): string {
  if (allowAll) return `ارائه‌دهنده‌ای برای ${KIND_LABEL_FA[kind]} وصل نیست. در تب رسانه یک ارائه‌دهنده اضافه کن.`;
  return `ارائه‌دهنده‌ای برای ${KIND_LABEL_FA[kind]} برای اعضا فعال نیست. به مدیر بگو ارائه‌دهنده را برای اعضا روشن کند.`;
}

export type MediaReadiness = {
  ready: boolean;
  reason: string | null;
  hint: string | null;
  provider: string | null;
  providerId?: string | null;
  model: string | null;
  adapter?: string | null;
};

export type MemberMediaReadiness = { ready: boolean; reason: string | null; hint: string | null };

export class MediaReadinessQueryError extends Error {
  constructor(readonly query: "providers" | "models" | "keys") {
    super(`MEDIA_${query.toUpperCase()}_QUERY_FAILED`);
  }
}

export const MEMBER_MEDIA_FAILED_FA = "ساخت رسانه انجام نشد. کمی بعد دوباره تلاش کن یا به مدیر پنل اطلاع بده.";
export const MEMBER_MEDIA_SETUP_FA = "این امکان برای اعضا آماده نیست. به مدیر پنل اطلاع بده.";

/** Members never see provider or model names in readiness data, hints or raw failure text. */
export function memberReadiness(readiness: { ready: boolean; reason: string | null; hint: string | null }): MemberMediaReadiness {
  if (readiness.ready) return { ready: true, reason: null, hint: null };
  const providerMissing = readiness.reason === "NO_MEDIA_PROVIDER" || readiness.reason === "NO_IMAGE_EDIT_PROVIDER";
  return { ready: false, reason: readiness.reason, hint: providerMissing ? readiness.hint : MEMBER_MEDIA_SETUP_FA };
}

/** Replaces internal job errors and provider metadata before a member sees a media job. */
export function memberMediaJob<T extends Record<string, unknown>>(job: T, privileged: boolean): T {
  if (privileged || !job || typeof job !== "object") return job;
  const copy = { ...job } as Record<string, unknown>;
  if (copy.error) copy.error = "MEDIA_FAILED";
  return copy as T;
}

export function memberOutputMetadata(metadata: unknown, privileged: boolean): Record<string, unknown> {
  if (!metadata || typeof metadata !== "object") return {};
  if (privileged) return metadata as Record<string, unknown>;
  const { provider, providerId, adapter, model, ...rest } = metadata as Record<string, unknown>;
  return rest;
}

/** Job events are visible to the job owner; strip provider/model data and raw errors for members. */
export function memberMediaEvent<T extends Record<string, unknown>>(event: T, privileged: boolean): T {
  if (privileged || !event || typeof event !== "object") return event;
  const copy = { ...event } as Record<string, unknown>;
  if (copy.payload && typeof copy.payload === "object") {
    const payload = memberOutputMetadata(copy.payload, false);
    if (payload.error) payload.error = "MEDIA_FAILED";
    copy.payload = payload;
  }
  return copy as T;
}

/**
 * One source of truth for "can this panel make a real image/video/song right now?".
 * Both /api/media/ready and /api/admin/media-settings use this, so they can never disagree.
 */
export async function mediaReadiness(
  svc: SupabaseClient,
  kind: MediaKind,
  options: { allowAllProviders?: boolean; memberVisibleOnly?: boolean } = {},
): Promise<MediaReadiness> {
  const { data: connections, error: connectionError } = await svc
    .from("provider_connections")
    .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
    .eq("enabled", true)
    .limit(100);
  if (connectionError || !connections) throw new MediaReadinessQueryError("providers");
  const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean | null }>)
    .filter(row => options.allowAllProviders === true || options.memberVisibleOnly !== true || row.member_visible === true);
  const chain = mediaChain(rows, kind);
  if (chain.length === 0) {
    return {
      ready: false, reason: "NO_MEDIA_PROVIDER", provider: null, providerId: null, model: null, adapter: null,
      hint: noProviderHint(kind, options.allowAllProviders === true || options.memberVisibleOnly !== true),
    };
  }
  const ids = chain.map(item => item.id);
  const { data: models, error: modelsError } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
    .in("provider_connection_id", ids)
    .eq("enabled", true)
    .limit(2_000);
  if (modelsError || !models) throw new MediaReadinessQueryError("models");
  const modelRows = (models ?? []) as MediaModelRow[];
  if (!hasReadyMediaModel(kind, modelRows)) {
    const label = kind === "image" ? "تصویر" : kind === "video" ? "ویدیو" : kind === "music" ? "موسیقی" : "صدا";
    return {
      ready: false, reason: "NO_MEDIA_MODEL", provider: null, providerId: null, model: null, adapter: null,
      hint: `مدل ${label} آماده‌ای روشن نیست. در فهرست مدل‌ها یکی از مدل‌های همین دسته را روشن کن.`,
    };
  }
  const { data: keys, error: keysError } = await svc
    .from("ai_provider_keys")
    .select("provider_connection_id,status")
    .in("provider_connection_id", ids)
    .eq("status", "active")
    .limit(500);
  if (keysError || !keys) throw new MediaReadinessQueryError("keys");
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
