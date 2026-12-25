/**
 * Time context for chat: the current UTC time, the browser's time zone and a timestamp for each
 * history message. All helpers are pure and never trust free text from the client as a zone name:
 * a bad value falls back to UTC and can never inject text into the prompt.
 */

const ZONE_PATTERN = /^[A-Za-z0-9_+\-/]{1,64}$/;

/** Returns a valid IANA time zone or "UTC". */
export function normalizeTimeZone(value: unknown): string {
  if (typeof value !== "string") return "UTC";
  const raw = value.trim();
  if (!raw || !ZONE_PATTERN.test(raw)) return "UTC";
  try {
    const resolved = new Intl.DateTimeFormat("en-US", { timeZone: raw }).resolvedOptions().timeZone;
    return resolved || raw;
  } catch {
    return "UTC";
  }
}

/** A short name for people: "Asia/Tehran" -> "Tehran", "America/New_York" -> "New York". */
export function zoneLabel(timeZone: unknown): string {
  const zone = normalizeTimeZone(timeZone);
  if (zone === "UTC" || zone === "Etc/UTC") return "UTC";
  const last = zone.split("/").filter(Boolean).pop() ?? zone;
  return last.replace(/_/g, " ");
}

function offsetText(raw: string): string {
  if (raw === "GMT" || raw === "UTC") return "UTC";
  const match = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(raw);
  if (!match) return raw;
  return `UTC${match[1]}${match[2].padStart(2, "0")}:${match[3] ?? "00"}`;
}

type ZonedParts = { date: string; time: string; offset: string };

function zonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "shortOffset",
  });
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) parts[part.type] = part.value;
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    offset: offsetText(parts.timeZoneName ?? "GMT"),
  };
}

/** Current UTC time plus the user's local time and zone, for the system prompt. */
export function currentTimeBlock(now: Date, timeZoneInput: unknown): string {
  const timeZone = normalizeTimeZone(timeZoneInput);
  const local = zonedParts(now, timeZone);
  const label = zoneLabel(timeZone);
  return [
    "زمان جاری:",
    `- UTC: ${now.toISOString()}`,
    `- زمان محلی کاربر: ${local.date} ${local.time} (${timeZone}، ${local.offset})`,
    `- منطقهٔ زمانی کاربر: ${timeZone} (${label})`,
    "در تاریخچه، ابتدای هر پیام زمان UTC و زمان محلی کاربر آن پیام نوشته شده است. اگر پرسیدند چیزی چه ساعتی یا چه روزی گفته شد، همان زمان پیام را به وقت محلی کاربر بگو. زمان‌ها را حدس نزن و از خودت نساز. اگر کاربر ساعتش را پرسید، زمان محلی بالا را بگو.",
  ].join("\n");
}

/** Compact timestamp prefix placed before one history message: UTC and the user's local time. */
export function messageTimePrefix(createdAt: unknown, timeZoneInput: unknown): string {
  if (typeof createdAt !== "string" || !createdAt.trim()) return "";
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return "";
  const timeZone = normalizeTimeZone(timeZoneInput);
  const local = zonedParts(date, timeZone);
  return `[UTC ${date.toISOString()} | ${local.date} ${local.time} ${timeZone}]`;
}

export function stampMessage(body: string, createdAt: unknown, timeZoneInput: unknown): string {
  const prefix = messageTimePrefix(createdAt, timeZoneInput);
  return prefix ? `${prefix} ${body}` : body;
}
