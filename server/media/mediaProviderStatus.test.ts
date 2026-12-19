import { describe, expect, it } from "vitest";
import { mediaProviderStatus } from "./mediaProviderStatus";
import type { MediaConnection } from "./mediaProviders";

const everypixel: MediaConnection = {
  id: "ep", provider_name: "Everypixel", display_name: "Everypixel", endpoint: "https://api.everypixel.com/v1",
  default_model: null, enabled: true, metadata: { media: true, media_kinds: ["video"] },
};

const musicApi: MediaConnection = {
  id: "mu", provider_name: "MusicAPI", display_name: "MusicAPI", endpoint: "https://api.musicapi.test",
  default_model: null, enabled: true, metadata: { media: true, media_kinds: ["music"] },
};

describe("media provider status", () => {
  it("marks analysis-only Everypixel ineffective with a reason even when it is enabled", () => {
    const status = mediaProviderStatus(everypixel, { hasReadyModel: true });
    expect(status.media).toBe(true);
    expect(status.ineffective).toBe(true);
    expect(status.ineffectiveReason).toContain("تحلیل تصویر");
  });

  it("marks MusicAPI ineffective when no media model is switched on, and healthy when one is", () => {
    expect(mediaProviderStatus(musicApi, { hasReadyModel: false }).ineffective).toBe(true);
    expect(mediaProviderStatus(musicApi, { hasReadyModel: false }).ineffectiveReason).toContain("مدل آماده");
    expect(mediaProviderStatus(musicApi, { hasReadyModel: true })).toEqual({ media: true, ineffective: false, ineffectiveReason: null });
  });

  it("uses the stored ineffective reason after a failed real test", () => {
    const failed = { ...musicApi, enabled: false, last_error: "HTTP 500", metadata: { ...musicApi.metadata, ineffective: true, ineffectiveReason: "تست واقعی ناموفق بود: HTTP 500" } };
    const status = mediaProviderStatus(failed, { hasReadyModel: true });
    expect(status.ineffective).toBe(true);
    expect(status.ineffectiveReason).toBe("تست واقعی ناموفق بود: HTTP 500");
  });

  it("leaves ordinary chat providers alone and never marks them ineffective", () => {
    const chat: MediaConnection = { id: "ch", provider_name: "Apinex", display_name: "Apinex", endpoint: "https://apinex.test/v1", default_model: "deepseek", enabled: true, metadata: {} };
    const status = mediaProviderStatus(chat, { hasReadyModel: false });
    expect(status.media).toBe(false);
    expect(status.ineffective).toBe(false);
    // A provider that has an image adapter is media-capable, but metadata.media is what the admin panel filters on.
    const openai: MediaConnection = { id: "oa", provider_name: "OpenAI", display_name: "OpenAI", endpoint: "https://api.openai.com/v1", default_model: "gpt-4o", enabled: true, metadata: {} };
    expect(mediaProviderStatus(openai, { hasReadyModel: true }).ineffective).toBe(false);
  });
});
