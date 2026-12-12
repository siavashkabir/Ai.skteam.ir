import { describe, expect, it } from "vitest";
import {
  ROUTING_CATEGORIES,
  categoriesForCapabilities,
  classifyModelName,
  normalizeCategory,
  resolveModelCategories,
} from "./categories";

describe("one source of truth for categories", () => {
  it("has exactly the six groups the routing chain uses", () => {
    expect([...ROUTING_CATEGORIES]).toEqual(["chat", "coding", "image", "video", "music", "voice"]);
  });

  it("maps old category names onto the six groups", () => {
    expect(normalizeCategory("content")).toBe("chat");
    expect(normalizeCategory("other")).toBe("chat");
    expect(normalizeCategory("media")).toBe("video");
    expect(normalizeCategory("image-media")).toBe("image");
    expect(normalizeCategory("voice-music")).toBe("voice");
    expect(normalizeCategory("coding")).toBe("coding");
    expect(normalizeCategory("nonsense")).toBeNull();
    expect(normalizeCategory(7)).toBeNull();
  });

  it("classifies real model names", () => {
    expect(classifyModelName("@cf/openai/gpt-oss-120b")).toBe("chat");
    expect(classifyModelName("@cf/meta/llama-3.3-70b-instruct-fp8-fast")).toBe("chat");
    expect(classifyModelName("deepseek-coder-v2")).toBe("coding");
    expect(classifyModelName("@cf/black-forest-labs/flux-1-schnell")).toBe("image");
    expect(classifyModelName("whisper-large-v3")).toBe("voice");
    expect(classifyModelName("lyria-002")).toBe("music");
    expect(classifyModelName("sora-2")).toBe("video");
  });

  it("reads capabilities and puts chips and routing on the same groups", () => {
    expect(categoriesForCapabilities({ "text-to-image": true })).toEqual(["image"]);
    expect(categoriesForCapabilities({ tasks: ["Text Generation", "Text-to-Image"] }).sort()).toEqual(["chat", "image"]);
    // A false capability is not a category.
    expect(categoriesForCapabilities({ "text-to-video": false })).toEqual([]);
  });

  it("prefers explicit categories, then capabilities, then the name", () => {
    expect(resolveModelCategories({ name: "gpt-oss-120b", categories: ["coding"] })).toEqual(["coding"]);
    expect(resolveModelCategories({ name: "gpt-oss-120b", capabilities: { "text-to-image": true } })).toEqual(["image"]);
    expect(resolveModelCategories({ name: "flux-1-schnell" })).toEqual(["image"]);
  });
});
