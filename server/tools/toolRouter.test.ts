import { describe, expect, it } from "vitest";
import { classifyRequest, IMAGE_FACE_FA, IMAGE_UNAVAILABLE_FA, isEnglishImagePrompt, mentionsFaceOrPerson, neutralMediaName, toolErrorFa } from "./toolRouter";

describe("chat tool decision", () => {
  it("sends picture requests to the image tool", () => {
    expect(classifyRequest("یک عکس از گربه بساز").tool).toBe("image");
    expect(classifyRequest("generate a logo for my shop").tool).toBe("image");
    expect(classifyRequest("این عکس را ویرایش کن", ["file-1"]).tool).toBe("image");
  });

  it("sends video and song requests to their tools", () => {
    expect(classifyRequest("یک ویدیو از غروب دریا بساز").tool).toBe("video");
    expect(classifyRequest("یک آهنگ آرام بساز").tool).toBe("music");
  });

  it("keeps a normal question about pictures in the chat", () => {
    expect(classifyRequest("عکس گرفتن با دوربین چطور کار می‌کند؟").tool).toBe("chat");
    expect(classifyRequest("سلام، امروز چه خبر؟").tool).toBe("chat");
  });

  it("recognises a coding request", () => {
    expect(classifyRequest("این باگ را در فایل اصلاح کن").tool).toBe("code");
    expect(classifyRequest("write a script and run it").tool).toBe("code");
  });

  it("sends \"send me a picture\" and \"make a picture of you and me\" to the image tool", () => {
    expect(classifyRequest("عکس خودت رو برام بفرست").tool).toBe("image");
    expect(classifyRequest("برام یه عکس بساز خودم و خودت در حال عاشقی").tool).toBe("image");
    expect(classifyRequest("یه عکس بساز").tool).toBe("image");
    expect(classifyRequest("یه عکس از یک باغ بارانی بساز").tool).toBe("image");
  });

  it("detects face and self requests so no unrelated picture is generated", () => {
    expect(mentionsFaceOrPerson("عکس خودت رو برام بفرست")).toBe(true);
    expect(mentionsFaceOrPerson("برام یه عکس بساز خودم و خودت در حال عاشقی")).toBe(true);
    expect(mentionsFaceOrPerson("a selfie of me and you")).toBe(true);
    expect(mentionsFaceOrPerson("یه کاسه دسر با توت‌فرنگی بساز")).toBe(false);
    expect(IMAGE_FACE_FA).toContain("چهره");
    expect(IMAGE_FACE_FA).not.toMatch(/cloudflare|workers ai|openai|model/i);
  });

  it("only accepts an English image prompt and never the raw Persian request", () => {
    expect(isEnglishImagePrompt("A cozy bowl of strawberry dessert on a wooden table, soft daylight")).toBe(true);
    expect(isEnglishImagePrompt("یه کاسه دسر با توت‌فرنگی")).toBe(false);
    expect(isEnglishImagePrompt("A bowl of dessert یه کاسه")).toBe(false);
    expect(isEnglishImagePrompt("dragon")).toBe(false);
  });

  it("builds a neutral provider-free file name for chat media", () => {
    const name = neutralMediaName("image", "image/png", "a1b2c3d4e5f6");
    expect(name).toBe("skteam-image-a1b2c3d4e5.png");
    expect(name).not.toMatch(/cloudflare|workers|openai|google|meta/i);
    expect(neutralMediaName("audio", "audio/mpeg", "abcdef123456")).toBe("skteam-audio-abcdef1234.mp3");
    expect(IMAGE_UNAVAILABLE_FA).toContain("ساخت عکس");
    expect(toolErrorFa("image")).toContain("ساخت عکس");
  });
});
