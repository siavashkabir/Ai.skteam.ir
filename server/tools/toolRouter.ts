/**
 * One small decision layer for the chat: does this message ask for a picture, a video, a song,
 * code, or a normal answer? Pure, so a test can check every sentence without a model call.
 */
export type ToolKind = "image" | "video" | "music" | "code" | "trade" | "chat";

const VIDEO = /(ویدیو|ویدئو|فیلم|کلیپ|انیمیشن|video|clip|movie)/i;
const MUSIC = /(آهنگ|موسیقی|ترانه|ملودی|music|song|track|melody)/i;
const IMAGE = /(عکس|تصویر|نقاشی|لوگو|پوستر|بنر|image|picture|photo|logo|poster|draw)/i;
const CODE = /(کد|کدنویسی|برنامه‌نویسی|اسکریپت|فایل|مخزن|ریپو|باگ|code|coding|script|repo|repository|bug|function)/i;
/** Market assets and a price question: "دلار چنده؟" goes to the trade assistant, not model memory. */
const TRADE_ASSET = /(دلار|یورو|طلا|سکه|بیت[\s‌-]*کوین|اتریوم|دوج|ارز\s*دیجیتال|کریپتو|رمزارز|تتر|انس|گرم|مثقال|بورس|usd|btc|eth|doge|gold|coin)/i;
const TRADE_ASK = /(قیمت|نرخ|چنده|چند|چقدر|الان|امروز|لحظه|بازار)/i;
/** Personal portfolio words: these always belong to the trade assistant. */
const TRADE_PORTFOLIO = /(پرتفوی|پورتفو|سر\s*به\s*سر|سربه\s*سر|میانگین\s*خرید|بفروشم|بخرم|نگه\s*دارم|خریدم|فروختم)/i;
/** Profit/holding words need a market asset too, so a general "سود بانکی" stays plain chat. */
const TRADE_HOLDING = /(سود|ضرر|دارایی|سبد)/i;

/** A generation verb: without it, a question about images is a normal chat answer. */
const ACTION = /(بساز|بسازید|بکش|بکشید|تولید|درست کن|ویرایش|تغییر بده|بفرست|بفرستید|بده|بدهید|create|generate|make|draw|edit|render|build)/i;

/** A request for a real face, a real public figure, or a picture of the user/assistant. */
const FACE = /(چهره|صورت|سلفی|پرتره|خودم|خودت|خودمان|من و تو|منو تو|عکس من|عکس تو|selfie|portrait|my face|your face|me and you|you and me|us together|بازیگر|سلبریتی|افراد مشهور|آدم مشهور|شخصیت واقعی|آدم واقعی|چهرهٔ واقعی|چهره واقعی|عکس واقعی|خواننده مشهور|فوتبالیست|سیاستمدار|رئیس\s*جمهور|\bcelebrity\b|\breal\s+(?:person|face|people|human)\b|\bfamous\s+(?:person|people|singer|actor|actress|footballer)\b|\bactor\b|\bactress\b|\bsinger\b|\bpolitician\b|\bfootballer\b|\bpresident\b)/i;

/** Short honest replies for the chat tool. They never name a provider, a company or a model. */
export const IMAGE_UNAVAILABLE_FA = "ساخت عکس الان از این تب انجام نمی‌شود. از بخش «ساخت عکس» در استودیو امتحان کن.";
export const IMAGE_FACE_FA = "نمی‌توانم چهرهٔ واقعی افراد را بسازم؛ من چهره‌ای ندارم و ساخت چهرهٔ واقعی از این تب انجام نمی‌شود. اگر بخواهی، می‌توانم یک تصویر خیالی از دو شخصیت بدون چهرهٔ واقعی بسازم.";
export const IMAGE_PROMPT_FAILED_FA = "پرامپت دقیق تصویر ساخته نشد؛ درخواست را کمی روشن‌تر بنویس و دوباره تلاش کن.";

/** True when the request asks for a face, a selfie or a picture of the user and the assistant. */
export function mentionsFaceOrPerson(text: string): boolean {
  return FACE.test(text);
}

/** True when the prompt really is English, so a raw Persian request never reaches the image tool. */
export function isEnglishImagePrompt(text: string): boolean {
  const value = text.trim();
  if (value.length < 8) return false;
  if (/[\u0600-\u06FF\u0750-\u077F]/.test(value)) return false;
  return /[A-Za-z]{3,}/.test(value) && value.split(/\s+/).length >= 2;
}

/** A neutral, provider-free file name for a chat media answer. */
export function neutralMediaName(kind: string, mimeType: string, randomHex?: string): string {
  const ext = mimeType.includes("png") ? "png" : mimeType.includes("jpeg") || mimeType.includes("jpg") ? "jpg" : mimeType.includes("webp") ? "webp" : mimeType.includes("mp4") ? "mp4" : mimeType.includes("mpeg") || mimeType.includes("mp3") ? "mp3" : mimeType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "bin";
  const token = (randomHex ?? crypto.randomUUID().replace(/-/g, "")).slice(0, 10);
  return `skteam-${kind}-${token}.${ext}`;
}

/** "این عکس را ویرایش کن": an image with no generation verb is still an edit request. */
const EDIT = /(ویرایش|تغییر|edit|change|remix)/i;

/** A plain question or explanation about photos stays in normal chat. */
const IMAGE_QUESTION = /(چطور|چگونه|چیست|چیه|چرا|کجا|آموزش|راهنما|how\s+(?:do|does|to)|what\s+is|why\b|\.|\?|؟)/i;
/** A request that simply states what image the user wants; no "بساز" verb is needed. */
const IMAGE_WISH = /(?:^|\s)(?:یه|یک|برام|برای\s+من|لطفا|لطفاً|می‌خوام|می‌خواهم|میخوام|می‌خوای|میخوای|میشه|می‌شه|میشه\s+یه|عکس|تصویر|نقاشی|لوگو|پوستر|بنر)(?:\s|$)/i;
const IMAGE_WISH_START = /^(?:یه\s+|یک\s+|برام\s+|برای\s+من\s+)?(?:عکس|تصویر|نقاشی|لوگو|پوستر|بنر)(?:\s+(?:از|برای|با|یک|یه|دختر|پسر|مرد|زن|کودک|بچه|گربه|سگ|محصول|بطری|غذا|کافه|مغازه|برند|سفید|ساده)|\s*$)/i;
const IMAGE_WISH_EN = /^(?:(?:a|an|the)\s+)?(?:photo|image|picture|illustration|poster|logo)\s+(?:of|for|showing)\b/i;

/** True when the member simply describes the picture they want, without a verb like "بساز". */
export function isImageWish(text: string): boolean {
  const value = text.trim();
  if (!value || !IMAGE.test(value)) return false;
  if (/^\s*عکس\s*گرفتن/.test(value) || IMAGE_QUESTION.test(value)) return false;
  return IMAGE_WISH_START.test(value) || IMAGE_WISH_EN.test(value) || (/(?:یه|یک)\s+(?:عکس|تصویر|نقاشی|لوگو|پوستر|بنر)/i.test(value) && !/(چیه|چیست|چطور)/i.test(value));
}

export type ToolDecision = { tool: ToolKind; prompt: string; reason: string };

export function classifyRequest(text: string, attachmentIds: string[] = []): ToolDecision {
  const value = text.trim();
  if (!value) return { tool: "chat", prompt: "", reason: "EMPTY" };
  const hasFile = attachmentIds.length > 0 && /(این|همین|آپلود|فایل|عکس|تصویر|this|the file|the image)/i.test(value);
  const action = ACTION.test(value) || (hasFile && EDIT.test(value));
  if (VIDEO.test(value) && action) return { tool: "video", prompt: value, reason: "VIDEO_WORDS" };
  if (MUSIC.test(value) && action) return { tool: "music", prompt: value, reason: "MUSIC_WORDS" };
  if ((IMAGE.test(value) && action) || (hasFile && EDIT.test(value)) || isImageWish(value)) return { tool: "image", prompt: value, reason: "IMAGE_WORDS" };
  if (CODE.test(value) && /(بنویس|اصلاح|رفع|اجرا|اجرای|تغییر|اضافه|بساز|fix|write|run|apply|change|add|refactor)/i.test(value)) {
    return { tool: "code", prompt: value, reason: "CODE_WORDS" };
  }
  if (TRADE_PORTFOLIO.test(value) || (TRADE_HOLDING.test(value) && TRADE_ASSET.test(value)) || (TRADE_ASSET.test(value) && TRADE_ASK.test(value))) {
    return { tool: "trade", prompt: value, reason: TRADE_PORTFOLIO.test(value) ? "PORTFOLIO_WORDS" : "TRADE_WORDS" };
  }
  return { tool: "chat", prompt: value, reason: "PLAIN_TEXT" };
}

/** A short Persian sentence for a failed tool, never a bare code. */
export function toolErrorFa(tool: ToolKind, detail?: string | null): string {
  const name = tool === "image" ? "ساخت عکس" : tool === "video" ? "ساخت ویدیو" : tool === "music" ? "ساخت آهنگ" : tool === "trade" ? "دستیار ترید" : "اجرای ابزار";
  return `${name} انجام نشد${detail ? `: ${detail}` : "."}`;
}
