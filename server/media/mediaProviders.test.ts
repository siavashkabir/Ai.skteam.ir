import { describe, expect, it } from "vitest";
import { adapterFor, mediaChain, type MediaConnection } from "./mediaProviders";

const workersAi: MediaConnection = {
  id: "p1", provider_name: "Cloudflare Workers AI", display_name: "Workers AI",
  endpoint: "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1",
  default_model: "@cf/openai/gpt-oss-120b", enabled: true, metadata: null,
};
const everypixel: MediaConnection = {
  id: "p2", provider_name: "Everypixel", display_name: "Everypixel",
  endpoint: "https://api.everypixel.com/v1", default_model: null, enabled: true, metadata: { media_kinds: ["video", "image"] },
};
const musicApi: MediaConnection = {
  id: "p3", provider_name: "MusicAPI", display_name: "MusicAPI",
  endpoint: "https://api.musicapi.ai/api/v1", default_model: null, enabled: true, metadata: { media_kinds: ["music"] },
};

describe("media providers as plug-ins", () => {
  it("picks the adapter from the provider name without code changes", () => {
    expect(adapterFor(workersAi).id).toBe("workers-ai");
    expect(adapterFor(everypixel).id).toBe("everypixel");
    expect(adapterFor(musicApi).id).toBe("musicapi");
    expect(adapterFor({ provider_name: "My Own Model", endpoint: "https://x.test/v1" }).id).toBe("generic");
  });

  it("draws with an image model, never with the chat default", () => {
    const request = adapterFor(workersAi).build({ endpoint: workersAi.endpoint!, model: workersAi.default_model, apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(request?.url).toContain("/ai/run/@cf/black-forest-labs/flux-1-schnell");
    expect(request?.body).toContain("a cat");
  });

  it("sends FLUX.2 a multipart form even for text-to-image", () => {
    const request = adapterFor(workersAi).build({ endpoint: workersAi.endpoint!, model: "@cf/black-forest-labs/flux-2-klein-4b", apiKey: "k", prompt: "a cat", kind: "image", spec: {} });
    expect(request?.url).toContain("/ai/run/@cf/black-forest-labs/flux-2-klein-4b");
    expect(request?.form).toBeInstanceOf(FormData);
    expect(request?.form?.get("prompt")).toBe("a cat");
  });

  it("calls the documented MusicAPI create path", () => {
    const request = adapterFor(musicApi).build({ endpoint: musicApi.endpoint!, model: null, apiKey: "k", prompt: "calm piano", kind: "music", spec: {} });
    expect(request?.url).toBe("https://api.musicapi.ai/api/v1/sonic/create");
    expect(request?.headers.Authorization).toBe("Bearer k");
    expect(request?.body).toContain("gpt_description_prompt");
  });

  it("sends Everypixel a Basic auth header and never a raw key in the body", () => {
    const request = adapterFor(everypixel).build({ endpoint: everypixel.endpoint!, model: null, apiKey: "id:secret", prompt: "https://x.test/a.jpg", kind: "video", spec: {} });
    expect(request?.headers.Authorization).toBe(`Basic ${btoa("id:secret")}`);
    expect(request?.body).toBeNull();
  });

  it("keeps analysis-only Everypixel out of the generation chain even when it is enabled", () => {
    expect(mediaChain([workersAi, everypixel, musicApi], "image").map(c => c.id)).toEqual(["p1"]);
    expect(mediaChain([workersAi, everypixel, musicApi], "music").map(c => c.id)).toEqual(["p3"]);
    expect(mediaChain([everypixel], "video")).toEqual([]);
  });
});
