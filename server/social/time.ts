/** Iran has no daylight saving since 2022; Asia/Tehran is UTC+03:30 all year. */
export const TEHRAN_OFFSET_MINUTES = 210;

/**
 * Accepts an ISO instant with `Z`/offset, or a Tehran local date-time (`YYYY-MM-DDTHH:mm[:ss]`)
 * and returns the UTC instant. Returns null for anything else, so bad schedules never publish.
 */
export function parseTehranSchedule(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const instant = new Date(trimmed);
    return Number.isNaN(instant.getTime()) ? null : instant;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = "0"] = match;
  const asUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  if (!Number.isFinite(asUtc)) return null;
  // Reject impossible dates such as 2026-02-31 that Date.UTC silently rolls over.
  const check = new Date(asUtc);
  if (check.getUTCFullYear() !== Number(year) || check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day)) return null;
  return new Date(asUtc - TEHRAN_OFFSET_MINUTES * 60_000);
}
