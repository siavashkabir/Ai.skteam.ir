import type { SupabaseClient } from "@supabase/supabase-js";
import { allow, isUuid } from "../lib/api";
import { IMAGE_EDIT_NOT_CONFIGURED_FA } from "../lib/imageEditIntent";
import { mediaChain, type MediaConnection } from "./mediaProviders";
import { hasReadyMediaModel, pickMediaModels, type MediaModelRow } from "./mediaModels";

export type ReferenceImage = {
  id: string;
  name: string;
  mimeType: string;
  /** Raw base64 without the data: prefix, for JSON image APIs such as Gemini. */
  base64: string;
  /** Data URL, useful for debugging or providers that take a URL. */
  dataUrl: string;
  bytes: Uint8Array;
};

const BUCKET = "sk-private-files";
const MAX_REFERENCE_IMAGES = 4;
const MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp"]);

/** Keeps only real file ids, in order, with a small cap. */
export function sanitizeReferenceIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== "string" || !isUuid(value)) continue;
    if (!out.includes(value)) out.push(value);
    if (out.length >= MAX_REFERENCE_IMAGES) break;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

export type LoadReferencesResult =
  | { ok: true; images: ReferenceImage[] }
  | { ok: false; error: "IMAGE_EDIT_INPUT_REQUIRED" | "REFERENCE_IMAGE_NOT_FOUND" | "REFERENCE_IMAGE_NOT_ALLOWED" | "REFERENCE_IMAGE_TOO_LARGE" | "REFERENCE_IMAGE_READ_FAILED"; detail: string };

/**
 * Loads the member's uploaded reference photos from the private bucket. Ownership is checked for
 * every id, so one member can never attach another member's file to an image request.
 */
export async function loadReferenceImages(
  svc: SupabaseClient,
  ownerId: string,
  rawIds: unknown,
): Promise<LoadReferencesResult> {
  const ids = sanitizeReferenceIds(rawIds);
  if (ids.length === 0) {
    return { ok: false, error: "IMAGE_EDIT_INPUT_REQUIRED", detail: "برای ویرایش عکس، عکس مدل/آدم و عکس لباس/محصول را آپلود کن." };
  }
  const { data: rows, error } = await svc
    .from("files")
    .select("id,original_name,mime_type,size_bytes,object_key")
    .in("id", ids)
    .eq("owner_id", ownerId);
  if (error) return { ok: false, error: "REFERENCE_IMAGE_READ_FAILED", detail: "خواندن عکس‌های آپلودی انجام نشد؛ دوباره تلاش کن." };
  const byId = new Map((rows ?? []).map(row => [String((row as { id: string }).id), row as Record<string, unknown>]));
  const images: ReferenceImage[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row) {
      return { ok: false, error: "REFERENCE_IMAGE_NOT_FOUND", detail: "یکی از عکس‌های مرجع پیدا نشد؛ دوباره آپلود کن." };
    }
    const mime = String(row.mime_type ?? "").toLowerCase().split(";")[0].trim();
    if (!mime.startsWith("image/") || !ALLOWED_IMAGE_TYPES.has(mime)) {
      return { ok: false, error: "REFERENCE_IMAGE_NOT_ALLOWED", detail: "فقط عکس PNG، JPG یا WebP برای ویرایش تصویر قبول می‌شود." };
    }
    const size = Number(row.size_bytes ?? 0);
    if (size > MAX_REFERENCE_BYTES) {
      return { ok: false, error: "REFERENCE_IMAGE_TOO_LARGE", detail: "حجم هر عکس مرجع باید کمتر از ۱۰ مگابایت باشد." };
    }
    const key = String(row.object_key ?? "");
    if (!key) return { ok: false, error: "REFERENCE_IMAGE_NOT_FOUND", detail: "یکی از عکس‌های مرجع پیدا نشد؛ دوباره آپلود کن." };
    const { data: blob, error: downloadError } = await svc.storage.from(BUCKET).download(key);
    if (downloadError || !blob) {
      return { ok: false, error: "REFERENCE_IMAGE_READ_FAILED", detail: "خواندن عکس آپلودی از فضای خصوصی انجام نشد؛ دوباره آپلود کن." };
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_REFERENCE_BYTES) {
      return { ok: false, error: "REFERENCE_IMAGE_TOO_LARGE", detail: "حجم هر عکس مرجع باید کمتر از ۱۰ مگابایت باشد." };
    }
    const base64 = bytesToBase64(bytes);
    images.push({
      id,
      name: String(row.original_name ?? `reference-${images.length + 1}.png`),
      mimeType: mime === "image/jpg" ? "image/jpeg" : mime,
      base64,
      dataUrl: `data:${mime === "image/jpg" ? "image/jpeg" : mime};base64,${base64}`,
      bytes,
    });
  }
  return { ok: true, images };
}

export type ImageEditReadiness = {
  ready: boolean;
  reason: string | null;
  hint: string | null;
  provider: string | null;
  model: string | null;
};

/**
 * Is any connected provider able to edit a photo with reference images? Workers AI flux and
 * Everypixel are generation/analysis only, so they do not count here. When false, the caller must
 * say so plainly and log it for the owner instead of sending the request to a text model.
 */
export async function imageEditReadiness(svc: SupabaseClient, options: { allowAllProviders?: boolean; memberVisibleOnly?: boolean } = {}): Promise<ImageEditReadiness> {
  const { data: connections } = await svc
    .from("provider_connections")
    .select("id,provider_name,display_name,endpoint,default_model,enabled,member_visible,metadata")
    .eq("enabled", true)
    .limit(100);
  const rows = ((connections ?? []) as Array<MediaConnection & { member_visible?: boolean | null }>)
    .filter(row => options.allowAllProviders === true || options.memberVisibleOnly !== true || row.member_visible === true);
  const chain = mediaChain(rows, "image", { edit: true });
  if (chain.length === 0) {
    return { ready: false, reason: "NO_IMAGE_EDIT_PROVIDER", hint: IMAGE_EDIT_NOT_CONFIGURED_FA, provider: null, model: null };
  }
  const ids = chain.map(row => row.id);
  const { data: models } = await svc
    .from("ai_models")
    .select("provider_connection_id,catalog_key,category,enabled,availability_status,capabilities")
    .in("provider_connection_id", ids)
    .eq("enabled", true)
    .limit(2_000);
  // Only edit-capable models count: flux-1-schnell and other text-to-image models cannot edit photos.
  const modelRows = ((models ?? []) as MediaModelRow[]).filter(row => ids.includes(String(row.provider_connection_id)));
  if (!hasReadyMediaModel("image", modelRows, { edit: true })) {
    return { ready: false, reason: "NO_IMAGE_EDIT_MODEL", hint: "مدل تصویر برای ویرایش روشن نیست. در فهرست مدل‌ها یک مدل تصویری قابل ویرایش (مثل Cloudflare flux-2-klein-4b، gpt-image-1 یا gemini-2.5-flash-image) را روشن کن.", provider: null, model: null };
  }
  const { data: keys } = await svc
    .from("ai_provider_keys")
    .select("provider_connection_id,status")
    .in("provider_connection_id", ids)
    .eq("status", "active")
    .limit(500);
  if ((keys ?? []).length === 0) {
    return { ready: false, reason: "NO_IMAGE_EDIT_KEY", hint: "کلید فعالی برای ارائه‌دهندهٔ ویرایش تصویر ذخیره نشده است. در تب رسانه یک کلید ذخیره کن.", provider: null, model: null };
  }
  const chosen = pickMediaModels("image", modelRows, { edit: true });
  const provider = chain.find(item => chosen[item.id]) ?? chain[0];
  const model = provider ? chosen[provider.id] ?? provider.default_model ?? null : null;
  return { ready: true, reason: null, hint: null, provider: provider?.display_name ?? provider?.provider_name ?? null, model };
}

/** Writes one owner-visible audit row when an image edit request had no image-edit provider. */
export async function logImageEditUnavailable(svc: SupabaseClient, input: { actorId: string; reason: string | null; hint?: string | null; referenceCount?: number; conversationId?: string | null }): Promise<void> {
  try {
    await svc.from("audit_logs").insert({
      actor_id: input.actorId,
      action: "media.image_edit.unavailable",
      metadata: {
        reason: input.reason ?? "IMAGE_EDIT_NOT_CONFIGURED",
        hint: input.hint ?? IMAGE_EDIT_NOT_CONFIGURED_FA,
        referenceCount: input.referenceCount ?? 0,
        conversationId: input.conversationId ?? null,
      },
    });
  } catch { /* audit is best effort */ }
}

/** Small helper for routes: one per-actor rate limit for image-edit requests. */
export function limitImageEdit(c: Parameters<typeof allow>[0], actorId: string): void {
  allow(c, `media-image-edit:${actorId}`, { limit: 20, windowMs: 60_000 });
}
