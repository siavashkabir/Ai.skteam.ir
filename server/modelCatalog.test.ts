import { describe, expect, it } from "vitest";
import { FIXED_UNITS, MODEL_CATEGORIES, UNSUPPORTED_MUSIC_PROVIDERS, isMusicModelName } from "./modelCatalog";

describe("model catalog categories", () => {
  it("offers the six categories the owner asked for, without duplicates", () => {
    expect(MODEL_CATEGORIES).toEqual(["chat", "coding", "image", "video", "music", "voice"]);
    expect(new Set(MODEL_CATEGORIES).size).toBe(MODEL_CATEGORIES.length);
  });

  it("has one fixed price unit per kind of work", () => {
    expect(FIXED_UNITS).toEqual(["none", "image", "video_second", "music_track", "audio_minute"]);
  });
});

describe("music models", () => {
  it("finds music models whatever their name style", () => {
    expect(isMusicModelName("suno-v4")).toBe(true);
    expect(isMusicModelName("lyria-002")).toBe(true);
    expect(isMusicModelName("ace-step-1.5")).toBe(true);
    expect(isMusicModelName("elevenlabs/music-large")).toBe(true);
    expect(isMusicModelName("gpt-4o-mini")).toBe(false);
    expect(isMusicModelName("text-embedding-3-small")).toBe(false);
  });

  it("lists providers that cannot be supported, each with a reason and a link", () => {
    expect(UNSUPPORTED_MUSIC_PROVIDERS.length).toBeGreaterThan(0);
    for (const provider of UNSUPPORTED_MUSIC_PROVIDERS) {
      expect(provider.name).toBeTruthy();
      expect(provider.note.length).toBeGreaterThan(10);
      expect(provider.docsUrl.startsWith("https://")).toBe(true);
    }
  });
});
