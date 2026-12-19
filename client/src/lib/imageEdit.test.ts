import { describe, expect, it } from "vitest";
import { IMAGE_EDIT_NOT_CONFIGURED_FA, isImageEditRequest } from "./imageEdit";

describe("image edit request detection", () => {
  it("detects an edit when reference photos are uploaded", () => {
    expect(isImageEditRequest("لباس عکس دوم را تن آدم عکس اول کن", 2)).toBe(true);
    expect(isImageEditRequest("put the shirt from photo 2 on the person in photo 1", 2)).toBe(true);
    expect(isImageEditRequest("این عکس را ویرایش کن", 1)).toBe(true);
  });

  it("does not treat a plain prompt or a new-image request as an edit", () => {
    expect(isImageEditRequest("یک گربهٔ نارنجی روی میز", 0)).toBe(false);
    expect(isImageEditRequest("", 2)).toBe(false);
    expect(isImageEditRequest("یک عکس تازه از یک ربات بساز", 2)).toBe(false);
    expect(isImageEditRequest("generate a new image of a robot", 2)).toBe(false);
  });

  it("has a clear Persian sentence for a missing image-edit provider", () => {
    expect(IMAGE_EDIT_NOT_CONFIGURED_FA).toContain("ارائه‌دهندهٔ ویرایش تصویر");
    expect(IMAGE_EDIT_NOT_CONFIGURED_FA).toContain("gpt-image-1");
  });
});
