import { describe, expect, it } from "vitest";
import { MediaReadinessQueryError, mediaReadiness, parseMediaReadyKind } from "./mediaReadiness";

type Data = { connections?: Array<Record<string, unknown>>; models?: Array<Record<string, unknown>>; keys?: Array<Record<string, unknown>>; failedTable?: string };

function fakeSvc(data: Data) {
  return {
    from: (table: string) => {
      const rows = table === "provider_connections" ? data.connections ?? [] : table === "ai_models" ? data.models ?? [] : data.keys ?? [];
      const chain = {
        select: () => chain,
        eq: () => chain,
        in: () => chain,
        limit: async () => ({ data: data.failedTable === table ? null : rows, error: data.failedTable === table ? { message: "database down" } : null }),
      };
      return chain;
    },
  } as never;
}

const cloudflare = {
  id: "cf", provider_name: "Cloudflare", display_name: "Workers AI", endpoint: "https://api.cloudflare.com/client/v4/accounts/x/ai/v1",
  default_model: "@cf/openai/gpt-oss-120b", enabled: true, member_visible: false, metadata: {},
};
const everypixel = {
  id: "ep", provider_name: "Everypixel", display_name: "Everypixel", endpoint: "https://api.everypixel.com/v1",
  default_model: null, enabled: true, member_visible: true, metadata: { media: true, media_kinds: ["image", "video"] },
};
const fluxModel = { provider_connection_id: "cf", catalog_key: "@cf/black-forest-labs/flux-1-schnell", category: "image", enabled: true, availability_status: "available" };
const key = { provider_connection_id: "cf", status: "active" };

describe("media readiness is the single truth for media settings and /api/media/ready", () => {
  it("is ready with the real Cloudflare flux model and provider name", async () => {
    const ready = await mediaReadiness(fakeSvc({ connections: [cloudflare], models: [fluxModel], keys: [key] }), "image", { allowAllProviders: true });
    expect(ready.ready).toBe(true);
    expect(ready.provider).toBe("Workers AI");
    expect(ready.model).toBe("@cf/black-forest-labs/flux-1-schnell");
    expect(ready.adapter).toBe("workers-ai");
    expect(ready.reason).toBeNull();
  });

  it("hides an admin-only provider from members but shows it to the owner", async () => {
    const member = await mediaReadiness(fakeSvc({ connections: [cloudflare], models: [fluxModel], keys: [key] }), "image", { memberVisibleOnly: true });
    expect(member.ready).toBe(false);
    expect(member.reason).toBe("NO_MEDIA_PROVIDER");
    const owner = await mediaReadiness(fakeSvc({ connections: [cloudflare], models: [fluxModel], keys: [key] }), "image", { allowAllProviders: true });
    expect(owner.ready).toBe(true);
  });

  it("never counts analysis-only Everypixel as ready", async () => {
    const ready = await mediaReadiness(fakeSvc({
      connections: [everypixel],
      models: [{ provider_connection_id: "ep", catalog_key: "video-1", category: "video", enabled: true, availability_status: "available" }],
      keys: [{ provider_connection_id: "ep", status: "active" }],
    }), "image", { allowAllProviders: true });
    expect(ready.ready).toBe(false);
    expect(ready.reason).toBe("NO_MEDIA_PROVIDER");
  });

  it("says no model for music when MusicAPI has no enabled music model", async () => {
    const music = {
      id: "mu", provider_name: "MusicAPI", display_name: "MusicAPI", endpoint: "https://api.musicapi.test",
      default_model: null, enabled: true, member_visible: true, metadata: { media: true, media_kinds: ["music"] },
    };
    const ready = await mediaReadiness(fakeSvc({ connections: [music], models: [], keys: [{ provider_connection_id: "mu", status: "active" }] }), "music", { allowAllProviders: true });
    expect(ready.ready).toBe(false);
    expect(ready.reason).toBe("NO_MEDIA_MODEL");
    expect(ready.hint).toContain("موسیقی");
  });

  it("accepts the voice key the voice section sends", () => {
    expect(parseMediaReadyKind("voice")).toBe("voice");
    expect(parseMediaReadyKind("voice.generate")).toBe("voice");
    expect(parseMediaReadyKind("video")).toBe("video");
    expect(parseMediaReadyKind("music.generate")).toBe("music");
    expect(parseMediaReadyKind("image.edit")).toBe("image.edit");
    expect(parseMediaReadyKind("nope")).toBeNull();
  });

  it("gives a clear status for voice without a provider instead of a 400", async () => {
    const ready = await mediaReadiness(fakeSvc({ connections: [], models: [], keys: [] }), "voice", { allowAllProviders: true });
    expect(ready.ready).toBe(false);
    expect(ready.reason).toBe("NO_MEDIA_PROVIDER");
    expect(ready.hint).toContain("صدا");
  });

  it("gives clear status sentences for video and music with no provider", async () => {
    const video = await mediaReadiness(fakeSvc({ connections: [], models: [], keys: [] }), "video", { allowAllProviders: true });
    const music = await mediaReadiness(fakeSvc({ connections: [], models: [], keys: [] }), "music", { allowAllProviders: true });
    expect(video).toMatchObject({ ready: false, reason: "NO_MEDIA_PROVIDER" });
    expect(video.hint).toContain("ویدیو");
    expect(music).toMatchObject({ ready: false, reason: "NO_MEDIA_PROVIDER" });
    expect(music.hint).toContain("موسیقی");
  });

  it.each(["provider_connections", "ai_models", "ai_provider_keys"])("surfaces %s query errors instead of reporting unconfigured", async table => {
    const svc = fakeSvc({
      connections: [cloudflare],
      models: [fluxModel],
      keys: [key],
      failedTable: table,
    });
    const query = table === "provider_connections" ? "providers" : table === "ai_models" ? "models" : "keys";
    await expect(mediaReadiness(svc, "image", { allowAllProviders: true }))
      .rejects.toMatchObject<Partial<MediaReadinessQueryError>>({ query });
  });
});
