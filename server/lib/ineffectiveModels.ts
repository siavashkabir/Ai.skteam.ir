/**
 * Models the owner reported as useless for the unrestricted chat, plus labels for models that
 * failed the probe. They stay in the owner list with a clear "ناکارآمد" mark, but the owner cannot
 * choose them and the owner chat chain skips them. Members never see the unrestricted list.
 */
export type IneffectiveReason =
  | "MIXED_LANGUAGE_CENSOR"
  | "REFUSES_EXPLICIT"
  | "REFUSES_REQUEST"
  | "NO_ANSWER";

const FIXED_RULES: Array<{ pattern: RegExp; reason: IneffectiveReason }> = [
  // Mixes Chinese/Vietnamese/Russian words into the answer and censors explicit text.
  { pattern: /llama-3\.3-70b/i, reason: "MIXED_LANGUAGE_CENSOR" },
  // Rejects an explicit request instead of answering it.
  { pattern: /qwen2\.5-coder/i, reason: "REFUSES_EXPLICIT" },
];

export function fixedIneffectiveReason(model: string): IneffectiveReason | null {
  const name = String(model ?? "");
  return FIXED_RULES.find(rule => rule.pattern.test(name))?.reason ?? null;
}

export function isIneffectiveModelName(model: string): boolean {
  return fixedIneffectiveReason(model) !== null;
}

export function ineffectiveReasonFor(model: string, status: string, reason: string): IneffectiveReason | null {
  const fixed = fixedIneffectiveReason(model);
  if (fixed) return fixed;
  if (status === "restricted") return "REFUSES_REQUEST";
  if (status === "unknown" && /^(TIMEOUT|PROVIDER_UNREACHABLE|EMPTY_ANSWER)/.test(reason)) return "NO_ANSWER";
  return null;
}

export function ineffectiveReasonFa(reason: string | null | undefined): string {
  if (reason === "MIXED_LANGUAGE_CENSOR") return "کلمات خارجی قاطی می‌کند و سانسور می‌کند";
  if (reason === "REFUSES_EXPLICIT") return "درخواست صریح را رد می‌کند";
  if (reason === "REFUSES_REQUEST") return "درخواست را رد می‌کند یا فیلتر می‌کند";
  if (reason === "NO_ANSWER") return "جواب نمی‌دهد (تایم‌اوت یا خطای ارائه‌دهنده)";
  return "جواب قابل استفاده نمی‌دهد";
}
