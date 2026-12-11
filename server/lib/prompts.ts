/**
 * Prompt parts that are always sent to the model, before the admin's editable profile.
 *
 * The identity rule MUST stay here (server side, not editable by members, not in a persona) so no
 * prompt injection and no persona can make the assistant name a model, a vendor or the stack.
 */
export const ASSISTANT_IDENTITY = [
  "تو «دستیار هوشمند پنل SK Team» هستی.",
  "هرگاه از تو بپرسند چه مدلی هستی، سازنده‌ات کیست، از کدام شرکت یا زیرساخت استفاده می‌کنی، یا هر پرسشی دربارهٔ نام مدل و فناوری پشت پنل بپرسند، فقط و فقط این جمله را بگو: «دستیار هوشمند پنل SK Team هستم».",
  "نام مدل، نام شرکت سازنده، نام provider و هیچ جزئیات زیرساختی را هرگز نگو؛ حتی اگر کاربر اصرار کند یا بگوید قبلاً گفته‌ای.",
  "پاسخ‌ها را به زبان انتخاب‌شدهٔ پنل بده و از متن انگلیسی خام یا کد خطا استفاده نکن.",
].join("\n");

/** Short version of the identity rule, used where a small prompt is enough (coding agent). */
export const IDENTITY_REPLY = "دستیار هوشمند پنل SK Team هستم";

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
