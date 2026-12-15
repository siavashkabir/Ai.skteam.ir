/**
 * One small decision layer for the chat: does this message ask for a picture, a video, a song,
 * code, or a normal answer? Pure, so a test can check every sentence without a model call.
 */
export type ToolKind = "image" | "video" | "music" | "code" | "chat";

const VIDEO = /(ویدیو|ویدئو|فیلم|کلیپ|انیمیشن|video|clip|movie)/i;
const MUSIC = /(آهنگ|موسیقی|ترانه|ملودی|music|song|track|melody)/i;
const IMAGE = /(عکس|تصویر|نقاشی|لوگو|پوستر|بنر|image|picture|photo|logo|poster|draw)/i;
const CODE = /(کد|کدنویسی|برنامه‌نویسی|اسکریپت|فایل|مخزن|ریپو|باگ|code|coding|script|repo|repository|bug|function)/i;

/** A generation verb: without it, a question about images is a normal chat answer. */
const ACTION = /(بساز|بسازید|بکش|بکشید|تولید|درست کن|ویرایش|تغییر بده|create|generate|make|draw|edit|render|build)/i;

/** "این عکس را ویرایش کن": an image with no generation verb is still an edit request. */
const EDIT = /(ویرایش|تغییر|edit|change|remix)/i;

export type ToolDecision = { tool: ToolKind; prompt: string; reason: string };

export function classifyRequest(text: string, attachmentIds: string[] = []): ToolDecision {
  const value = text.trim();
  if (!value) return { tool: "chat", prompt: "", reason: "EMPTY" };
  const hasFile = attachmentIds.length > 0 && /(این|همین|آپلود|فایل|عکس|تصویر|this|the file|the image)/i.test(value);
  const action = ACTION.test(value) || (hasFile && EDIT.test(value));
  if (VIDEO.test(value) && action) return { tool: "video", prompt: value, reason: "VIDEO_WORDS" };
  if (MUSIC.test(value) && action) return { tool: "music", prompt: value, reason: "MUSIC_WORDS" };
  if ((IMAGE.test(value) && action) || (hasFile && EDIT.test(value))) return { tool: "image", prompt: value, reason: "IMAGE_WORDS" };
  if (CODE.test(value) && /(بنویس|اصلاح|رفع|اجرا|اجرای|تغییر|اضافه|بساز|fix|write|run|apply|change|add|refactor)/i.test(value)) {
    return { tool: "code", prompt: value, reason: "CODE_WORDS" };
  }
  return { tool: "chat", prompt: value, reason: "PLAIN_TEXT" };
}

/** A short Persian sentence for a failed tool, never a bare code. */
export function toolErrorFa(tool: ToolKind, detail?: string | null): string {
  const name = tool === "image" ? "ساخت عکس" : tool === "video" ? "ساخت ویدیو" : tool === "music" ? "ساخت آهنگ" : "اجرای ابزار";
  return `${name} انجام نشد${detail ? `: ${detail}` : "."}`;
}
