/**
 * Server-side twin of the client helper: decides whether a prompt with reference photos is an
 * image edit (image-to-image) request instead of a plain text-to-image generation.
 */
export const IMAGE_EDIT_NOT_CONFIGURED_FA =
  "مدل یا ارائه‌دهندهٔ ویرایش تصویر تنظیم نشده است. برای ویرایش عکس با عکس آپلودی، یک ارائه‌دهندهٔ تصویری با قابلیت ویرایش (مثل OpenAI gpt-image-1 یا Gemini flash-image) وصل کن و مدل تصویر را روشن کن.";

const NEW_IMAGE_PATTERN = /(عکس تازه|عکس جدید|تصویر جدید|از نو بساز|از اول بساز|new image|from scratch|generate (?:a )?(?:new|another) (?:image|photo|picture))/i;

export function isImageEditRequest(prompt: unknown, referenceCount = 0): boolean {
  const text = typeof prompt === "string" ? prompt.trim() : "";
  if (referenceCount <= 0 || !text) return false;
  if (NEW_IMAGE_PATTERN.test(text)) return false;
  return true;
}
