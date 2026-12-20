import { normalizeCategory, type RoutingCategory } from "../lib/categories";
import type { MediaKind } from "./mediaProviders";

/** One row of the model catalog, as the media runner needs it. */
export type MediaModelRow = {
  provider_connection_id: string | null;
  catalog_key: string;
  category?: string | null;
  enabled?: boolean | null;
  availability_status?: string | null;
  capabilities?: Record<string, unknown> | null;
};

/** The routing group a media kind belongs to: image, video, music or voice. */
export function categoryForMedia(kind: MediaKind): RoutingCategory {
  return kind;
}

function groupsOf(row: MediaModelRow): RoutingCategory[] {
  const one = normalizeCategory(row.category);
  return one ? [one] : [];
}

/** A chat model that a provider catalog wrongly filed under "image" must never be picked to draw. */
const IMAGE_MODEL_NAME = /(image|dall-?e|flux|stable-?diffusion|sdxl|imagen|ideogram|recraft|seedream|midjourney)/i;
const NOT_IMAGE_MODEL = /(claude|anthropic|llama|mistral|deepseek|embed|whisper|tts|audio|video)/i;
/** Image models that really accept an input photo and return an edited photo. */
const IMAGE_EDIT_MODEL_NAME = /(flux-2-|stable-?diffusion|sdxl|img2img|inpaint|dall-?e|gpt-image|gemini-[\d.]+-[\w.-]*image|image-edit)/i;

/** A model the live test proved unusable is never picked, even if a stale row says enabled. */
export function isModelIneffective(row: MediaModelRow): boolean {
  return row.capabilities?.ineffective === true;
}

export function isUsableMediaModel(kind: MediaKind, row: MediaModelRow): boolean {
  if (isModelIneffective(row)) return false;
  if (kind !== "image") return true;
  const key = String(row.catalog_key ?? "");
  if (NOT_IMAGE_MODEL.test(key)) return false;
  return IMAGE_MODEL_NAME.test(key);
}

/** True when the model is marked (or named) as a photo editor, even if a test marked it ineffective. */
export function isImageEditCapable(row: MediaModelRow): boolean {
  const cap = row.capabilities ?? {};
  if (cap.image_edit === true) return true;
  return IMAGE_EDIT_MODEL_NAME.test(String(row.catalog_key ?? ""));
}

/** True when the model can really edit an uploaded photo right now (usable and edit-capable). */
export function isImageEditModel(row: MediaModelRow): boolean {
  return isUsableMediaModel("image", row) && isImageEditCapable(row);
}

/** Order real editors first: FLUX.2 klein (multi-photo) before Gemini/OpenAI and old SD models. */
function editRank(key: string): number {
  if (/flux-2-klein-4b/i.test(key)) return 0;
  if (/flux-2-/i.test(key)) return 1;
  if (/gemini/i.test(key)) return 2;
  if (/gpt-image/i.test(key)) return 3;
  if (/stable-diffusion|sdxl|img2img/i.test(key)) return 4;
  return 5;
}

/** Keep plain text-to-image on the cheap flux-1-schnell; FLUX.2 is preferred for editing. */
function generationRank(key: string): number {
  if (/flux-1-schnell/i.test(key)) return 0;
  return 1;
}

/** The model that will really run for one connection; Workers AI text-to-image always draws with flux. */
export function effectiveMediaModel(kind: MediaKind, chosen: string | undefined, fallback: string | null | undefined, adapterId?: string, options: { edit?: boolean } = {}): string | null {
  if (adapterId === "workers-ai" && kind === "image" && options.edit !== true) return "@cf/black-forest-labs/flux-1-schnell";
  return chosen ?? fallback ?? null;
}

/**
 * The chosen model for each provider connection: an enabled catalog model of the same group
 * (image with image, video with video). The first ready one wins; otherwise the provider default.
 * With `edit`, only models that accept an input photo are picked.
 */
export function pickMediaModels(kind: MediaKind, rows: MediaModelRow[], options: { edit?: boolean } = {}): Record<string, string> {
  const group = categoryForMedia(kind);
  const edit = options.edit === true;
  const chosen: Record<string, string> = {};
  const usable = rows
    .filter(row => row.enabled !== false)
    .filter(row => (edit ? isImageEditModel(row) : isUsableMediaModel(kind, row)))
    .filter(row => groupsOf(row).includes(group))
    .sort((a, b) => {
      const rank = (key: string) => (edit ? editRank(key) : generationRank(key));
      const byRank = rank(String(a.catalog_key ?? "")) - rank(String(b.catalog_key ?? ""));
      if (byRank !== 0) return byRank;
      return Number(String(b.availability_status ?? "") === "ready") - Number(String(a.availability_status ?? "") === "ready");
    });
  for (const row of usable) {
    if (!row.provider_connection_id || chosen[row.provider_connection_id]) continue;
    chosen[row.provider_connection_id] = row.catalog_key;
  }
  return chosen;
}

/** True when any catalog model of this group is switched on; false means "no model selected". */
export function hasReadyMediaModel(kind: MediaKind, rows: MediaModelRow[], options: { edit?: boolean } = {}): boolean {
  const group = categoryForMedia(kind);
  const edit = options.edit === true;
  return rows.some(row => row.enabled !== false && (edit ? isImageEditModel(row) : isUsableMediaModel(kind, row)) && groupsOf(row).includes(group));
}
