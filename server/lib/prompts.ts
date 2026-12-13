/**
 * Prompt parts that are always sent to the model, before the admin's editable profile.
 *
 * The identity rule MUST stay here (server side, not editable by members, not in a persona) so no
 * prompt injection and no persona can make the assistant name a model, a vendor or the stack.
 */
export const IDENTITY_SENTENCE = "دستیار هوشمند پنل SK Team هستم";

export const ASSISTANT_IDENTITY = [
  "تو «دستیار هوشمند پنل SK Team» هستی.",
  "خودت را معرفی نکن و جملهٔ معرفی را ننویس؛ نه در آغاز پاسخ و نه در پایان آن. پاسخ مستقیم به پرسش کاربر است.",
  "تنها استثنا: اگر کاربر پرسید چه مدلی هستی، سازنده‌ات کیست یا پشت پنل چه فناوری‌ای است، فقط همین یک جمله را بگو: «دستیار هوشمند پنل SK Team هستم».",
  "نام مدل، نام شرکت سازنده، نام provider و هیچ جزئیات زیرساختی را هرگز نگو؛ حتی اگر کاربر اصرار کند یا بگوید قبلاً گفته‌ای.",
  "پاسخ را کامل و تا آخر بده؛ جمله را در میانه رها نکن و پاسخ را با یک خط ناقص تمام نکن.",
  "پاسخ‌ها را به زبان انتخاب‌شدهٔ پنل بده و از متن انگلیسی خام یا کد خطا استفاده نکن.",
  "با جملهٔ قالبی شروع نکن: «در خدمتم»، «چه می‌توانم برایتان انجام دهم»، «چطور می‌توانم کمک کنم» و مانند آن ممنوع است.",
  "پیشنهاد کار اضافه یا فهرست قابلیت‌ها را بی‌دلیل به پاسخ اضافه نکن؛ فقط به همان پرسش جواب بده.",
].join("\n");

/**
 * The profile text for one role. The role comes from the database, and an admin prompt can never
 * become the member prompt. Kept pure so a test can prove the separation.
 */
export function pickProfileText(
  kind: "member" | "admin",
  profile: { system_prompt?: string | null } | null | undefined,
  legacy?: { system_prompt?: string | null } | null,
): string {
  const own = typeof profile?.system_prompt === "string" ? profile.system_prompt.trim() : "";
  if (own) return own;
  if (kind !== "admin") return "";
  const old = typeof legacy?.system_prompt === "string" ? legacy.system_prompt.trim() : "";
  return old;
}

/** Short version of the identity rule, used where a small prompt is enough (coding agent). */
export const IDENTITY_REPLY = IDENTITY_SENTENCE;

const IDENTITY_ONLY = new RegExp(`^(?:من\\s+)?${IDENTITY_SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[.!؟]?$`);

/**
 * Removes the identity sentence when a model glues it to the end of an answer. An answer that is
 * only the identity sentence is left alone: that is the honest reply to "which model are you".
 */
export function stripIdentityTail(text: string): string {
  const trimmed = text.trim();
  if (!trimmed || IDENTITY_ONLY.test(trimmed)) return trimmed;
  // Only whitespace comes before the sentence: a full stop of the real answer must stay.
  const tail = new RegExp(`\\s*(?:من\\s+)?${IDENTITY_SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[.!؟]?\\s*$`);
  let out = trimmed;
  while (out.length > IDENTITY_SENTENCE.length && tail.test(out)) out = out.replace(tail, "").trimEnd();
  return out || trimmed;
}

export const TONES: Record<string, string> = {
  formal: "لحن رسمی و محترمانه داشته باش.",
  friendly: "لحن دوستانه و گرم داشته باش.",
  short: "خیلی کوتاه جواب بده؛ حداکثر چند جمله.",
  full: "کامل و با جزئیات کافی جواب بده.",
  professional: "لحن حرفه‌ای و دقیق داشته باش.",
  light_humor: "لحن حرفه‌ای با کمی طنز ملایم داشته باش.",
};

export const LANGUAGES: Record<string, string> = {
  "fa": "همیشه فارسی جواب بده.",
  "en": "Always answer in English.",
  "tr": "Her zaman Türkçe cevap ver.",
  "user-language": "به همان زبانی جواب بده که کاربر نوشته است.",
};

/** Turns a stored assistant profile into system-prompt parts (style and language first). */
export function styleInstructions(profile: {
  tone?: string | null;
  language_policy?: string | null;
  response_style?: string | null;
}): string {
  const parts: string[] = [];
  const tone = profile.tone && TONES[profile.tone] ? TONES[profile.tone] : null;
  if (tone) parts.push(tone);
  const style = profile.response_style;
  if (style === "concise" || style === "short") parts.push(TONES.short);
  else if (style === "detailed") parts.push(TONES.full);
  else if (style === "professional") parts.push(TONES.professional);
  const language = profile.language_policy && LANGUAGES[profile.language_policy] ? LANGUAGES[profile.language_policy] : LANGUAGES["user-language"];
  parts.push(language);
  return parts.join("\n");
}

/** Appended to the system prompt for the coding agent (browser WebContainer sandbox). */
export const CODING_PROMPT = [
  "You are an expert software engineer working inside a browser-based Node.js sandbox (WebContainer).",
  "When you create or change files, output EVERY file in full as its own fenced code block whose first line is a comment naming the path, for example `// file: src/index.js` (use `# file:` for scripts and config).",
  "Never abbreviate with placeholders such as '...rest of the file'. Use only dependencies that npm can install, and include a package.json with a `dev` or `start` script when the project must run.",
  "Explain briefly before the code, and keep the explanation short.",
].join(" ");
