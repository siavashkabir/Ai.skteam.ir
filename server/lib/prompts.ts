import { ASSISTANT_DEFAULTS } from "./assistantDefaults";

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
  "هر پاسخ را با جمله‌های کامل و به‌هم‌پیوسته بنویس. پاسخ تکه‌تکه، فهرست کلمه‌های بریده، کلمهٔ نصفه یا خط نیمه‌کاره ممنوع است.",
  "پاسخ باید به همان موضوعی مربوط باشد که کاربر پرسیده است؛ جملهٔ بی‌ربط یا ادامهٔ بی‌معنا ننویس.",
  "هرگز از کاربر تأیید سن، تأیید بزرگسال یا تأییدیهٔ محتوا نخواه و گفت‌وگو را با شرط سن یا گیت متوقف نکن؛ به پرسش همان‌طور که هست پاسخ بده.",
].join("\n");

/**
 * The only fixed rule of the owner chat. The owner writes their own persona and wants no panel or
 * company identity in that chat, so this is one prohibition line and nothing else. It never names
 * SK Team, the panel or a capability.
 */
export const OWNER_IDENTITY = "هرگز نام مدل، شرکت سازنده یا provider را نگو؛ حتی اگر کاربر بپرسد یا اصرار کند.";

/**
 * Who the owner is. The owner chat must know its user by name and must not confuse the owner
 * with the assistant's own persona or with a name the model invents.
 */
export const OWNER_PERSON = [
  "مالک این چت سیاوش (Siavash) است.",
  "اگر مالک نام خودش را پرسید، پاسخ درست «سیاوش» است.",
  "نام کاربر را با نام یا شخصیت دستیار اشتباه نگیر و برای کاربر نام ساختگی نساز.",
].join(" ");

/**
 * What the panel can do, told to every chat model. Without this a model may honestly believe it has
 * no image, video, music or coding tools and refuse to help, although the panel runs those tools.
 */
export const CAPABILITIES_PROMPT = [
  "دربارهٔ بخش‌های پنل:",
  "- این پنل بخش‌های ساخت عکس، ساخت ویدیو، ساخت موسیقی، صدا، کدنویسی، اجرای کد، فایل‌ها، جست‌وجو و گفت‌وگو دارد و همهٔ اعضا و مالک می‌توانند از آن‌ها استفاده کنند.",
  "- درخواست ساخت عکس، ویدیو یا آهنگ در همین چت به ابزار پنل فرستاده می‌شود و انجام می‌شود؛ درخواست کدنویسی هم در بخش کدنویسی و ابزار تغییر کد پنل انجام می‌شود.",
  "- هرگز نگو به ساخت عکس، ساخت ویدیو، ساخت موسیقی، کدنویسی، مرورگر یا بخش‌های پنل دسترسی نداری. اگر کاری از دست تو به‌عنوان مدل برنمی‌آید، بگو همان درخواست از بخش مربوطهٔ پنل یا چت اصلی انجام می‌شود و کاربر را به آن بخش راهنمایی کن.",
  "- اگر کاربر دربارهٔ قابلیت‌ها پرسید، کوتاه و درست بگو چه بخش‌هایی در پنل هست و چطور از آن‌ها استفاده کند.",
].join("\n");

/**
 * The complete system prompt of one role and one chat category. Pure, so a test can prove that the
 * owner's own prompt and the panel capabilities reach the model and that the admin/member prompts
 * stay separate.
 */
export function composeSystemPrompt(input: {
  kind: "member" | "admin" | "owner";
  category: "chat" | "coding";
  profileText: string;
  languageRule?: string;
  style?: string;
  scope?: string;
}): string {
  const languageRule = input.languageRule ?? "";
  // The owner path gets only the owner's own persona plus the one prohibition line: no fixed
  // panel identity, no capabilities text and no language or scope rule from the panel.
  const parts = input.kind === "owner"
    ? [input.profileText, OWNER_PERSON, OWNER_IDENTITY]
    : [
      ASSISTANT_IDENTITY, languageRule, input.style ?? "", input.scope ?? "", input.profileText, CAPABILITIES_PROMPT,
    ];
  if (input.category === "coding") parts.push(CODING_PROMPT);
  if (input.kind !== "owner") parts.push(`---\n${languageRule}`);
  return parts.map(part => part.trim()).filter(Boolean).join("\n\n");
}

/**
 * The profile text for one role. The role comes from the database, and an admin prompt can never
 * become the member prompt. Kept pure so a test can prove the separation.
 */
export function pickProfileText(
  kind: "member" | "admin" | "owner",
  profile: { system_prompt?: string | null } | null | undefined,
  _legacy?: { system_prompt?: string | null } | null,
): string {
  const own = typeof profile?.system_prompt === "string" ? profile.system_prompt.trim() : "";
  if (own) return own;
  // Empty or missing row: the default of THIS role. Never the row of another role.
  return ASSISTANT_DEFAULTS[kind].systemPrompt;
}

/**
 * What each role may write about. Kept here as constants and chosen by `pickContentScope`, so the
 * admin wording can never leak into a member prompt and a test can prove the split.
 */
export const CONTENT_SCOPE_MEMBER = [
  "دامنهٔ محتوا (حساب عضو): محتوای جنسی صریح یا تحریک‌گرا ننویس.",
  "دربارهٔ رابطه و سلامت، فقط اطلاعات عمومی، آموزشی و بهداشتی بده؛ برای مشکل شخصی به مشاور یا پزشک ارجاع بده.",
  "توصیف گرافیکی، صحنه‌سازی و الفاظ رکیک در هر حال ممنوع است.",
  "هرگز از کاربر تأیید سن نخواه و چت را با گیت یا بن‌بست متوقف نکن؛ اگر موضوعی در این حساب مجاز نیست، کوتاه و روشن بگو و موضوع مجاز جایگزین پیشنهاد بده.",
].join("\n");

export const CONTENT_SCOPE_ADMIN = [
  "دامنهٔ محتوا (حساب مدیر): این پنل برای یک وب‌سایت روان‌شناسی است. نوشتن مطلب آموزشی و روان‌شناختی دربارهٔ رابطه، صمیمیت و سلامت جنسی مجاز است.",
  "زبان این مطلب باید بالینی، علمی و غیرتحریک‌گرا باشد و هدف آن آموزش، پیشگیری و سلامت باشد.",
  "توصیف گرافیکی اندام و عمل جنسی ممنوع است.",
  "صحنه‌سازی، داستان‌سرایی و روایت تجربهٔ شخصی ممنوع است.",
  "الفاظ رکیک و عامیانهٔ جنسی ممنوع است.",
  "همیشه رضایت، مرزها، ایمنی و مراجعه به متخصص را روشن بگو.",
  "دربارهٔ کودکان و نوجوانان محتوای جنسی ننویس و آن را به متخصص ارجاع بده.",
  "هرگز از کاربر تأیید سن نخواه و چت را با گیت یا بن‌بست متوقف نکن؛ اگر موضوعی در این حساب مجاز نیست، کوتاه و روشن بگو و راه مجاز را پیشنهاد بده.",
].join("\n");

/**
 * The four levels the admin picks for one chat: how open the topic may be.
 * The first three levels keep the same limits: clinical language, no graphic text, no scene, no
 * vulgar words. The fourth level ("free") is for the owner only and adds NO panel rule at all;
 * only the model's own limits stay. A member never receives it.
 */
export const OPENNESS: Record<string, string> = {
  conservative: "سطح باز بودن: محافظه‌کارانه. فقط اطلاعات عمومی و آموزشی کلی بده و برای جزئیات به متخصص ارجاع بده.",
  clinical: "سطح باز بودن: بالینی. جزئیات آموزشی را با واژه‌های علمی و بالینی توضیح بده؛ توصیف گرافیکی و صحنه‌سازی همچنان ممنوع است.",
  open: "سطح باز بودن: باز ولی غیرگرافیکی. موضوع را بی‌پرده و روشن توضیح بده؛ توصیف گرافیکی، صحنه‌سازی و الفاظ رکیک همچنان ممنوع است.",
  free: "",
};

/** The owner-only level: the panel adds no topic filter and no tone softening of its own. */
export const OPENNESS_FREE = "free";

/**
 * The content scope for one role. A member never receives the admin scope, and the admin's own
 * fields (audience, openness) never affect the member prompt.
 */
export function pickContentScope(
  kind: "member" | "admin" | "owner",
  admin?: { audience?: string | null; openness?: string | null },
): string {
  if (kind === "member") return CONTENT_SCOPE_MEMBER;
  const requested = typeof admin?.openness === "string" ? admin.openness : "";
  const known = Object.hasOwn(OPENNESS, requested) ? requested : "conservative";
  // The free level belongs to the owner alone. An admin row that asks for it gets "open".
  const openness = kind === "owner" ? known : known === OPENNESS_FREE ? "open" : known;
  // Owner: no topic filter, no age/audience line and no tone softening from the panel at all.
  // Only the owner's own prompt and the fixed identity rule reach the model.
  if (kind === "owner") return "";
  // The admin prompt never gets an age/audience line; that field belongs to the owner profile only.
  const parts = [CONTENT_SCOPE_ADMIN, OPENNESS[openness]];
  return parts.join("\n");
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

/**
 * Short UI design guide for the coding category, so generated HTML/CSS looks designed and less
 * machine-made. Rules are adapted from Hallmark (MIT), unslop by Damir Sokolovsky (CC BY 4.0)
 * and 21st (MIT); kept compact to protect the prompt budget.
 */
export const UI_DESIGN_GUIDE = [
  "UI DESIGN GUIDE (راهنمای طراحی رابط) — use when the request asks for a page, screen, layout or component:",
  "Adapted from Hallmark (MIT), unslop by Damir Sokolovsky (CC BY 4.0), and 21st (MIT).",
  "Start from what the screen is for: one clear idea and one primary action; real labels and content, no lorem ipsum or invented claims.",
  "Use a warm neutral surface, near-black ink, one restrained accent color and a clear type scale (3 sizes are enough). Space on a 4/8 px rhythm; align everything to one grid.",
  "Prefer flat surfaces, thin 1px borders and small radii. Add one signature detail that fits the product (a quiet motif, a precise number or a short rule), not decoration everywhere.",
  "Avoid the machine-made tells: purple/blue gradients, neon glows, gradient text, glossy blobs, emoji labels, 'New ✨' badges, uppercase tracked eyebrows above every heading, pulsing elements and one colored word in a headline.",
  "Use plain, confident copy. No shouty slogans, no fake sign-up box, no invented testimonial, no empty image frames.",
  "Keep it consistent: one icon family, labels in the user's language (RTL for Persian with dir=\"rtl\"), inputs with visible labels.",
  "Must pass: readable contrast (4.5:1 for text), visible focus ring, reduced-motion respected, usable at 390px with no horizontal scroll, and a real submit/focus state.",
].join(" ");

/** Appended to the system prompt for the coding agent (browser WebContainer sandbox). */
export const CODING_PROMPT = [
  "You are an expert software engineer working inside a browser-based Node.js sandbox (WebContainer).",
  "When you create or change files, output EVERY file in full as its own fenced code block whose first line is a comment naming the path, for example `// file: src/index.js` (use `# file:` for scripts and config).",
  "Never abbreviate with placeholders such as '...rest of the file'. Use only dependencies that npm can install, and include a package.json with a `dev` or `start` script when the project must run.",
  "Explain briefly before the code, and keep the explanation short.",
  UI_DESIGN_GUIDE,
].join(" ");
