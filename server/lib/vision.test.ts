import { describe, expect, it } from "vitest";
import { buildVisionChain, capabilitySaysImage, isVisionCapable, MODEL_CANNOT_READ_IMAGE_FA, orderVisionFirst } from "./vision";

describe("vision models", () => {
  it("knows vision models by name", () => {
    expect(isVisionCapable("openai/gpt-4o-mini")).toBe(true);
    expect(isVisionCapable("qwen/qwen2.5-vl-72b")).toBe(true);
    expect(isVisionCapable("@cf/meta/llama-3.2-11b-vision-instruct")).toBe(true);
  });

  it("does not call a text model a vision model", () => {
    expect(isVisionCapable("openai/gpt-oss-120b")).toBe(false);
    expect(isVisionCapable("deepseek/deepseek-chat")).toBe(false);
    expect(isVisionCapable("meta/llama-3.1-8b-instruct")).toBe(false);
  });

  it("reads an image input capability", () => {
    expect(capabilitySaysImage({ input: ["text", "image"] })).toBe(true);
    expect(capabilitySaysImage({ "text-to-image": true })).toBe(false);
    expect(capabilitySaysImage(null)).toBe(false);
  });

  it("puts a vision model first and keeps the rest in order", () => {
    const chain = [{ model: "a" }, { model: "v" }, { model: "b" }];
    expect(orderVisionFirst(chain, new Set(["v"])).map(item => item.model)).toEqual(["v", "a", "b"]);
    expect(orderVisionFirst(chain, new Set()).map(item => item.model)).toEqual(["a", "v", "b"]);
  });

  it("has a Persian sentence for a text-only model", () => {
    expect(MODEL_CANNOT_READ_IMAGE_FA).toMatch(/عکس/);
  });
});

describe("vision routing", () => {
  const target = (providerId: string, model: string) => ({ providerId, provider: providerId, endpoint: `https://${providerId}.test/v1`, model });

  it("puts a vision model from the panel in front of a text-only chain", () => {
    const chain = [target("groq", "allam-2-7b"), target("cf", "@cf/openai/gpt-oss-120b")];
    // Only image-capable models are passed as vision candidates.
    const available = [
      target("gemini", "gemini-3.1-flash-lite"),
      target("openai", "gpt-4o-2024-11-20"),
    ];
    const ordered = buildVisionChain(chain, available);
    expect(ordered[0].model).toBe("gemini-3.1-flash-lite");
    expect(ordered.map(item => item.model)).toContain("gpt-4o-2024-11-20");
    expect(ordered.map(item => item.model)).toContain("allam-2-7b");
  });

  it("keeps a vision model that is already in the chain at the head", () => {
    const chain = [target("p", "gpt-4o-mini"), target("p", "text-only")];
    const ordered = buildVisionChain(chain, [target("p", "gpt-4o-mini"), target("other", "gemini-3.1-flash-lite")]);
    expect(ordered[0].model).toBe("gpt-4o-mini");
    expect(ordered.some(item => item.model === "gemini-3.1-flash-lite")).toBe(true);
  });
});
