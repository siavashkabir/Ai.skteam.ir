export type MediaKind = "image.generate" | "image.edit" | "video.generate" | "music.generate";

// Estimate reserved up front; the real value is set at capture time.
const ESTIMATES: Record<MediaKind, number> = {
  "image.generate": 1_000,
  "image.edit": 1_000,
  "video.generate": 20_000,
  "music.generate": 8_000,
};

export function isMediaKind(value: unknown): value is MediaKind {
  return typeof value === "string" && value in ESTIMATES;
}

export function estimateMediaCredits(kind: MediaKind, variants = 1): number {
  const base = ESTIMATES[kind];
  return base * Math.max(1, Math.min(4, variants));
}
