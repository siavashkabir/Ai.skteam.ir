import { describe, expect, it } from "vitest";
import { resolveMediaTestModel, testMediaConnection } from "./mediaTest";
import type { MediaConnection } from "./mediaProviders";

const openai: MediaConnection = {
  id: "oa", provider_name: "OpenAI", display_name: "OpenAI", endpoint: "https://api.openai.com/v1",
  default_model: "gpt-4o-2024-11-20", enabled: true, metadata: {},
};
const cloudflare: MediaConnection = {
  id: "cf", provider_name: "Cloudflare", display_name: "Workers AI", endpoint: "https://api.cloudflare.com/client/v4/accounts/x/ai/v1",
  default_model: "@cf/openai/gpt-oss-120b", enabled: true, metadata: {},
};
const everypixel: MediaConnection = {
  id: "ep", provider_name: "Everypixel", display_name: "Everypixel", endpoint: "https://api.everypixel.com/v1",
  default_model: null, enabled: true, metadata: { media: true, media_kinds: ["video"] },
};

describe("media connection test model resolution", () => {
  it("rejects the chat default model for OpenAI image tests and explains what is needed", () => {
    const result = resolveMediaTestModel(openai, "image", "openai", []);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("مدل تصویر");
  });

  it("accepts an enabled real image model such as gpt-image-2", () => {
    const result = resolveMediaTestModel(openai, "image", "openai", [
      { provider_connection_id: "oa", catalog_key: "gpt-image-2", category: "image", enabled: true, availability_status: "available" },
    ]);
    expect(result).toEqual({ ok: true, model: "gpt-image-2" });
  });

  it("uses Cloudflare flux for Workers AI image tests", () => {
    const result = resolveMediaTestModel(cloudflare, "image", "workers-ai", []);
    expect(result).toEqual({ ok: true, model: "@cf/black-forest-labs/flux-1-schnell" });
  });

  it("never calls the network for analysis-only Everypixel", async () => {
    const result = await testMediaConnection({} as never, everypixel, "image");
    expect(result.ok).toBe(false);
    expect(result.adapter).toBe("everypixel");
    expect(result.detail).toContain("تحلیل تصویر");
  });
});
