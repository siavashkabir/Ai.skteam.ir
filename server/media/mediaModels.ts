import { normalizeCategory, type RoutingCategory } from "../lib/categories";
import type { MediaKind } from "./mediaProviders";

/** One row of the model catalog, as the media runner needs it. */
export type MediaModelRow = {
  provider_connection_id: string | null;
  catalog_key: string;
  category?: string | null;
  enabled?: boolean | null;
  availability_status?: string | null;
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

export function isUsableMediaModel(kind: MediaKind, row: MediaModelRow): boolean {
  if (kind !== "image") return true;
  const key = String(row.catalog_key ?? "");
  if (NOT_IMAGE_MODEL.test(key)) return false;
  return IMAGE_MODEL_NAME.test(key);
}

/** The model that will really run for one connection; Workers AI image always draws with flux. */
export function effectiveMediaModel(kind: MediaKind, chosen: string | undefined, fallback: string | null | undefined, adapterId?: string): string | null {
  if (adapterId === "workers-ai" && kind === "image") return "@cf/black-forest-labs/flux-1-schnell";
  return chosen ?? fallback ?? null;
}

/**
 * The chosen model for each provider connection: an enabled catalog model of the same group
 * (image with image, video with video). The first ready one wins; otherwise the provider default.
 */
export function pickMediaModels(kind: MediaKind, rows: MediaModelRow[]): Record<string, string> {
  const group = categoryForMedia(kind);
  const chosen: Record<string, string> = {};
  const usable = rows
    .filter(row => row.enabled !== false)
    .filter(row => isUsableMediaModel(kind, row))
    .filter(row => groupsOf(row).includes(group))
    .sort((a, b) => Number(String(b.availability_status ?? "") === "ready") - Number(String(a.availability_status ?? "") === "ready"));
  for (const row of usable) {
    if (!row.provider_connection_id || chosen[row.provider_connection_id]) continue;
    chosen[row.provider_connection_id] = row.catalog_key;
  }
  return chosen;
}

/** True when any catalog model of this group is switched on; false means "no model selected". */
export function hasReadyMediaModel(kind: MediaKind, rows: MediaModelRow[]): boolean {
  const group = categoryForMedia(kind);
  return rows.some(row => row.enabled !== false && isUsableMediaModel(kind, row) && groupsOf(row).includes(group));
}
