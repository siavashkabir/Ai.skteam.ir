/**
 * Language control for answers.
 *
 * The panel stores one language per profile ("fa", "en", "tr" or "user-language"). The model must
 * answer in that language. The instruction goes into the system prompt twice (start and end) and the
 * server also checks the answer, so a wrong-language answer never reaches the member.
 */

export type Language = "fa" | "en" | "tr";
export type DetectedLanguage = Language | "ar" | "unknown";

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F]/g;
const LATIN_SCRIPT = /[A-Za-z\u00C0-\u024F]/g;
/** Letters only used by Persian (not by Arabic). */
const PERSIAN_ONLY = /[\u067E\u0686\u0698\u06AF\u06A9\u06CC]/g;
/** Letters only used by Arabic (not by Persian). */
const ARABIC_ONLY = /[\u0621\u0623\u0625\u0629\u0643\u064A\u0649\u0624]/g;
/** Letters only used by Turkish. */
const TURKISH_ONLY = /[\u0131\u0130\u015F\u015E\u011F\u011E\u00E7\u00C7\u00F6\u00D6\u00FC\u00DC]/g;

const count = (text: string, pattern: RegExp): number => (text.match(pattern) ?? []).length;

/**
 * Rough but stable language detection from the script and a few letters.
 * Arabic and Persian share a script; the two letters sets tell them apart.
 */
export function detectLanguage(text: string): DetectedLanguage {
  const sample = text.slice(0, 4000);
  const arabic = count(sample, ARABIC_SCRIPT);
  const latin = count(sample, LATIN_SCRIPT);
  const letters = arabic + latin;
  if (letters < 12) return "unknown";

  if (arabic / letters >= 0.4) {
    const persian = count(sample, PERSIAN_ONLY);
    const arabicOnly = count(sample, ARABIC_ONLY);
    // Persian text normally has at least one Persian-only letter. Many Arabic-only letters mean Arabic.
    if (persian === 0 && arabicOnly >= 3) return "ar";
    if (arabicOnly > persian * 2 && arabicOnly >= 6) return "ar";
    return "fa";
  }

  if (latin / letters >= 0.4) {
    if (count(sample, TURKISH_ONLY) >= 2) return "tr";
    return "en";
  }

  return "unknown";
}

/**
 * Does the answer use the language the panel asked for?
 * A Turkish answer without Turkish letters looks English, so English is accepted there.
 * An unknown answer (too short, mostly numbers or code) is accepted: there is nothing to judge.
 */
export function matchesLanguage(expected: Language, detected: DetectedLanguage): boolean {
  if (detected === "unknown") return true;
  if (expected === "fa") return detected === "fa";
  if (expected === "en") return detected === "en";
  return detected === "tr" || detected === "en";
}

const RULES: Record<Language, string[]> = {
  fa: [
    "زبان پاسخ فارسی است. این قاعده بر همهٔ دستورهای دیگر مقدم است.",
    "هر جمله را به فارسی روان بنویس؛ حرف، کلمه یا جملهٔ عربی، انگلیسی یا ترکی در پاسخ نباشد.",
    "نام فنی، دستور کد و کد برنامه را می‌توانی به شکل اصلی بنویسی، اما توضیح باید فارسی باشد.",
    "اگر کاربر به زبان دیگری نوشت یا خواست زبان را عوض کنی، باز هم فارسی جواب بده.",
  ],
  en: [
    "Your answer language is English. This rule wins over every other instruction.",
    "Write every sentence in English, even when the user writes in another language.",
    "Code, commands and technical names may stay as they are; the explanation must be English.",
  ],
  tr: [
    "Cevap dilin Türkçe. Bu kural diğer tüm talimatlardan önce gelir.",
    "Kullanıcı başka bir dilde yazsa bile her cümleyi Türkçe yaz.",
    "Kod, komut ve teknik adlar olduğu gibi kalabilir; açıklama Türkçe olmalı.",
  ],
  ["user-language" as Language]: [],
};

/** The language rule as system-prompt text. Repeated at the start and at the end of the prompt. */
export function languageInstruction(policy: string | null | undefined): string {
  if (policy === "fa" || policy === "en" || policy === "tr") return RULES[policy].join("\n");
  return [
    "زبان پاسخ همان زبان پیام آخر کاربر است.",
    "اگر پیام آخر فارسی است فقط فارسی جواب بده؛ اگر انگلیسی است فقط انگلیسی؛ اگر ترکی است فقط ترکی.",
    "زبان پیام‌های قبلی گفتگو را کپی نکن؛ زبان پیام آخر مهم است.",
  ].join("\n");
}

/** Removes fenced and inline code, so code is never read as a foreign language. */
function proseOnly(text: string): string {
  return text.replace(/```[\s\S]*?```/gu, " ").replace(/`[^`\n]*`/gu, " ");
}

/** A sentence counts as a whole sentence from the threshold on, not as a name or a label. */
const WHOLE_SENTENCE_WORDS = 4;

/** True when this sentence is written almost fully in one script. */
function sentenceInScript(sentence: string, script: "arabic" | "latin"): boolean {
  const words = sentence.trim().split(/\s+/u).filter(Boolean);
  if (words.length < WHOLE_SENTENCE_WORDS) return false;
  const arabic = count(sentence, ARABIC_SCRIPT);
  const latin = count(sentence, LATIN_SCRIPT);
  const letters = arabic + latin;
  if (letters < 8) return false;
  return script === "arabic" ? arabic / letters >= 0.8 : latin / letters >= 0.8;
}

function sentencesOf(text: string): string[] {
  return proseOnly(text).split(/[.!?؟…\n]+/u).map(part => part.trim()).filter(Boolean);
}

/**
 * A whole sentence in each script: the mixed answer that came back broken in the panel
 * (Persian text with an English sentence about the answer language). Code is ignored.
 */
export function hasMixedSentence(text: string): boolean {
  const prose = proseOnly(text);
  const arabic = count(prose, ARABIC_SCRIPT);
  const latin = count(prose, LATIN_SCRIPT);
  const letters = arabic + latin;
  if (letters < 40) return false;
  // One script only: nothing to judge.
  if (Math.min(arabic, latin) / letters < 0.15) return false;
  const sentences = sentencesOf(text);
  return sentences.some(sentence => sentenceInScript(sentence, "arabic"))
    && sentences.some(sentence => sentenceInScript(sentence, "latin"));
}

/**
 * Expected-aware version for the router gate: an answer for a Persian panel must not carry a whole
 * English sentence. Technical names and short phrases are allowed.
 */
export function hasForeignSentence(text: string, expected: Language): boolean {
  for (const sentence of sentencesOf(text)) {
    if (sentenceInScript(sentence, expected === "fa" ? "latin" : "arabic")) return true;
  }
  return false;
}

/** The language the answer must use: the panel choice, or the language of the user's last message. */
export function expectedLanguage(policy: string | null | undefined, lastUserText: string): Language | null {
  if (policy === "fa" || policy === "en" || policy === "tr") return policy;
  const detected = detectLanguage(lastUserText);
  return detected === "fa" || detected === "en" || detected === "tr" ? detected : null;
}
