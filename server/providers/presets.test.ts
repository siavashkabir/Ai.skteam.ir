import { describe, expect, it } from "vitest";
import { keyHint, presetBySlug, presetsForKey, PROVIDER_PRESETS, publicPreset } from "./presets";

describe("provider presets", () => {
  it("has unique slugs and https endpoints (or an empty endpoint with a note)", () => {
    const slugs = new Set(PROVIDER_PRESETS.map(preset => preset.slug));
    expect(slugs.size).toBe(PROVIDER_PRESETS.length);
    for (const preset of PROVIDER_PRESETS) {
      if (preset.endpoint) expect(preset.endpoint.startsWith("https://")).toBe(true);
      else expect(preset.note).toBeTruthy();
      expect(preset.modelsPath.startsWith("/")).toBe(true);
    }
  });

  it("never exposes an auth header or a key in the public preset", () => {
    const open = publicPreset(PROVIDER_PRESETS[0]);
    expect(open).not.toHaveProperty("extraHeaders");
    expect(JSON.stringify(open).toLowerCase()).not.toContain("authorization");
  });
});

describe("key identification", () => {
  it("matches unambiguous prefixes only", () => {
    expect(presetsForKey("gsk_1234567890abcdef").map(p => p.slug)).toEqual(["groq"]);
    expect(presetsForKey("sk-or-v1-abcdef123456").map(p => p.slug)).toEqual(["openrouter"]);
    expect(presetsForKey("AIzaSyA1234567890").map(p => p.slug)).toEqual(["google"]);
    expect(presetsForKey("xai-1234567890").map(p => p.slug)).toEqual(["xai"]);
  });

  it("does not guess for a shared or unknown shape, so the key is never sprayed at random hosts", () => {
    expect(presetsForKey("sk-1234567890abcdef")).toEqual([]);
    expect(keyHint("sk-1234567890abcdef")).toBe("ambiguous");
    expect(keyHint("randomkeyvalue")).toBe("unknown");
    expect(keyHint("gsk_1234567890")).toBe("matched");
  });

  it("ignores short strings and looks up presets by slug", () => {
    expect(presetsForKey("gsk_12")).toEqual([]);
    expect(presetBySlug("groq")?.endpoint).toBe("https://api.groq.com/openai/v1");
    expect(presetBySlug("nope")).toBeNull();
  });
});
