/** Local message time formatting for chat: the browser's zone, with its region name. */

export type ChatLanguage = "fa" | "en" | "tr";

function usableZone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

/** The browser's IANA time zone, for example "Asia/Tehran", or "UTC". */
export function browserTimeZone(): string {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return usableZone(zone) ? zone : "UTC";
  } catch {
    return "UTC";
  }
}

export const USER_TIMEZONE_KEY = "sk-timezone";

/** A zone the user picked in settings; null when nothing valid is stored. */
export function storedTimeZone(): string | null {
  try {
    const value = localStorage.getItem(USER_TIMEZONE_KEY) ?? localStorage.getItem("sk-user-timezone");
    return usableZone(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The time zone used for every chat clock and prompt. A saved choice wins; otherwise the browser
 * zone is used. The owner account defaults to Tehran when the browser reports another region.
 */
export function userTimeZone(ownerDefault = false): string {
  return storedTimeZone() ?? (ownerDefault ? "Asia/Tehran" : browserTimeZone());
}

/** Short list offered in settings; any other valid zone can still be stored directly. */
export const TIMEZONE_CHOICES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "Asia/Tehran", label: "تهران" },
  { value: "UTC", label: "UTC" },
  { value: "Europe/Istanbul", label: "استانبول" },
  { value: "Europe/Berlin", label: "برلین" },
  { value: "Asia/Dubai", label: "دبی" },
  { value: "America/New_York", label: "نیویورک" },
];

/** A short region name: "Asia/Tehran" -> "Tehran", "America/New_York" -> "New York". */
export function zoneName(timeZone: string): string {
  const zone = usableZone(timeZone) ? timeZone : "UTC";
  if (zone === "UTC" || zone === "Etc/UTC") return "UTC";
  const last = zone.split("/").filter(Boolean).pop() ?? zone;
  return last.replace(/_/g, " ");
}

/**
 * Time of one message in the user's local zone with the zone name.
 * Today: "14:35 · Tehran". Older: "Dec 23, 2026 · 13:30 · Tehran".
 */
export function formatMessageTime(
  iso: string | undefined,
  options: { now?: Date; timeZone?: string; language?: ChatLanguage } = {},
): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const timeZone = usableZone(options.timeZone) ? options.timeZone : browserTimeZone();
  const language = options.language ?? "fa";
  const locale = language === "en" ? "en-US" : language === "tr" ? "tr-TR" : "fa-IR";
  const now = options.now ?? new Date();
  try {
    const dayFormat = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const timeText = new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
    const zone = zoneName(timeZone);
    if (dayFormat.format(date) === dayFormat.format(now)) return `${timeText} · ${zone}`;
    const dateText = new Intl.DateTimeFormat(locale, { timeZone, year: "numeric", month: "short", day: "numeric" }).format(date);
    return `${dateText} · ${timeText} · ${zone}`;
  } catch {
    return "";
  }
}
