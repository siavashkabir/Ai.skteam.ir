/**
 * True when an image request with uploaded reference photos asks to change those photos
 * (for example: put the clothing from the second photo on the person in the first photo).
 * Only a request with at least one reference photo is an edit; a plain text prompt stays generate.
 */
// eslint-disable-next-line no-useless-escape
const NEW_IMAGE_PATTERN = /(عکس تازه|عکس جدید|تصویر جدید|از نو بساز|از اول بساز|new image|from scratch|generate (?:a )?(?:new|another) (?:image|photo|picture))/i;

export function isImageEditRequest(prompt: string, referenceCount = 0): boolean {
  const text = String(prompt ?? "").trim();
  if (referenceCount <= 0 || !text) return false;
  if (NEW_IMAGE_PATTERN.test(text)) return false;
  // With uploaded reference photos and a non-empty instruction, the user wants those photos
  // edited. With two photos (person + product/clothing) it is always an image-to-image edit.
  return true;
}

export const IMAGE_EDIT_NOT_CONFIGURED_FA =
  "مدل یا ارائه‌دهندهٔ ویرایش تصویر تنظیم نشده است. برای ویرایش عکس با عکس آپلودی، یک ارائه‌دهندهٔ تصویری با قابلیت ویرایش (مثل OpenAI gpt-image-1 یا Gemini flash-image) وصل کن و مدل تصویر را روشن کن.";
