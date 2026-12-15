import { describe, expect, it } from "vitest";
import { classifyRequest } from "./toolRouter";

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
});
