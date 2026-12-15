/**
 * The three independent assistant personas: owner, admin and member.
 * Each role has its own row, name and default text. When a row is missing or empty, the default of
 * THAT role is used. One role never reads the row of another role.
 */
export type AssistantKind = "owner" | "admin" | "member";

export type AssistantProfile = {
  kind: AssistantKind;
  displayName: string;
  systemPrompt: string;
  tone: string;
  responseStyle: string;
  languagePolicy: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  historyMode: string;
  audience: string;
  openness: "conservative" | "clinical" | "open" | "free";
};

export const ASSISTANT_DEFAULTS: Record<AssistantKind, AssistantProfile> = {
  owner: {
    kind: "owner",
    displayName: "دستیار مالک پنل SK Team",
    systemPrompt: "تو دستیار شخصی و صریح مالک پنل SK Team هستی. بی‌فیلتر، باز و مستقیم به خود مالک جواب بده؛ هیچ محدودیت موضوعی یا لحن ملایم‌شده‌ای از طرف پنل اعمال نکن. اگر پرسشی فنی یا مدیریتی است، دقیق و کامل راهنمایی کن.",
    tone: "professional",
    responseStyle: "detailed",
    languagePolicy: "user-language",
    temperature: 1.6,
    topP: 0.95,
    maxTokens: 4096,
    historyMode: "full",
    audience: "",
    openness: "free",
  },
  admin: {
    kind: "admin",
    displayName: "دستیار مدیران SK Team",
    systemPrompt: "تو دستیار مدیر پنل SK Team هستی. در کارهای اجرایی پنل کمک می‌کنی: بررسی سفارش‌ها، تأیید سفارش، شارژ اعتبار، صندوق پیام و تیکت‌های پشتیبانی. دقیق، محترم و کاربردی جواب بده. به تنظیمات مدل، کلیدها و پرامپت‌ها دسترسی نداری و دربارهٔ آن‌ها اظهارنظر نکن.",
    tone: "professional",
    responseStyle: "balanced",
    languagePolicy: "user-language",
    temperature: 1.0,
    topP: 0.95,
    maxTokens: 4096,
    historyMode: "full",
    audience: "",
    openness: "open",
  },
  member: {
    kind: "member",
    displayName: "دستیار هوشمند SK Team",
    systemPrompt: "تو دستیار پنل SK Team برای اعضای پنل هستی. صادق، دقیق و کاربردی جواب بده. اگر چیزی را نمی‌دانی بگو نمی‌دانی.",
    tone: "friendly",
    responseStyle: "balanced",
    languagePolicy: "user-language",
    temperature: 0.6,
    topP: 0.9,
    maxTokens: 2048,
    historyMode: "summary",
    audience: "",
    openness: "conservative",
  },
};

export type StoredAssistantRow = {
  kind?: string | null;
  display_name?: string | null;
  system_prompt?: string | null;
  tone?: string | null;
  response_style?: string | null;
  language_policy?: string | null;
  temperature?: number | string | null;
  top_p?: number | string | null;
  max_tokens?: number | string | null;
  history_mode?: string | null;
  audience?: string | null;
  openness?: string | null;
};

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

function numberIn(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
}

/**
 * The effective profile of one role. It starts from the default of that same role and overlays
 * only its own row. A missing row, an empty prompt or a bad field falls back to the role default,
 * never to the owner row.
 */
export function effectiveProfile(kind: AssistantKind, row: StoredAssistantRow | null | undefined): AssistantProfile {
  const base = ASSISTANT_DEFAULTS[kind];
  if (!row) return { ...base };
  const storedOpenness = text(row.openness);
  let openness: AssistantProfile["openness"] = base.openness;
  if (storedOpenness === "conservative" || storedOpenness === "clinical" || storedOpenness === "open" || storedOpenness === "free") {
    // "free" belongs to the owner alone; an admin or member row that asks for it never gets it.
    openness = kind === "owner" ? storedOpenness : storedOpenness === "free" ? "open" : storedOpenness;
  }
  if (kind === "member") openness = "conservative";
  // The owner path is always unfiltered, even if an old row says otherwise.
  if (kind === "owner") openness = "free";
  return {
    kind,
    displayName: text(row.display_name) || base.displayName,
    systemPrompt: text(row.system_prompt) || base.systemPrompt,
    tone: text(row.tone) || base.tone,
    responseStyle: text(row.response_style) || base.responseStyle,
    languagePolicy: text(row.language_policy) || base.languagePolicy,
    temperature: numberIn(row.temperature, 0, kind === "member" ? 1.2 : 2, base.temperature),
    topP: numberIn(row.top_p, 0.1, 1, base.topP),
    maxTokens: Math.round(numberIn(row.max_tokens, 64, 16_384, base.maxTokens)),
    historyMode: row.history_mode === "off" || row.history_mode === "summary" || row.history_mode === "full" ? row.history_mode : base.historyMode,
    audience: kind === "member" ? "" : text(row.audience),
    openness,
  };
}
