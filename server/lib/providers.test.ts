import { describe, expect, it } from "vitest";
import { chainFromDefaults, chainFromRows, normalizeEndpoint, validateEndpoint } from "./providers";

describe("provider chains", () => {
  it("builds the fallback chain in the given order, normalising the base URL and dropping duplicates", () => {
    const chain = chainFromRows([
      { catalog_key: "m1", provider_id: "a", provider_name: "Apinex", endpoint: "https://api.apinex.example/v1/" },
      { catalog_key: "m2", provider_id: "b", provider_name: "Groq", endpoint: "https://api.groq.com/openai/v1" },
      { catalog_key: "m1", provider_id: "a", provider_name: "Apinex", endpoint: "https://api.apinex.example/v1" },
      { catalog_key: "m3", provider_id: "c", provider_name: "X", endpoint: null },
    ]);
    expect(chain.map(t => `${t.provider}/${t.model}`)).toEqual(["Apinex/m1", "Groq/m2"]);
    expect(chain[0].endpoint).toBe("https://api.apinex.example/v1");
  });
  it("falls back to every enabled provider's default model", () => {
    const chain = chainFromDefaults([
      { id: "a", provider_name: "A", endpoint: "https://a.example.com/v1", default_model: "da", enabled: false },
      { id: "b", provider_name: "B", endpoint: "https://b.example.com/v1/", default_model: "db", enabled: true },
      { id: "c", provider_name: "C", endpoint: "https://c.example.com/v1", default_model: null, enabled: true },
    ]);
    expect(chain).toEqual([{ providerId: "b", provider: "B", endpoint: "https://b.example.com/v1", model: "db" }]);
  });
  it("accepts public https endpoints and rejects unsafe ones", () => {
    expect(validateEndpoint(" https://api.groq.com/openai/v1/ ")).toBe("https://api.groq.com/openai/v1");
    for (const bad of ["http://api.example.com/v1", "https://localhost/v1", "https://10.0.0.5/v1", "https://[::1]/v1", "https://intranet/v1", "https://user:pw@api.example.com/v1", "not a url", "https://x.internal/v1"]) {
      expect(validateEndpoint(bad)).toBeNull();
    }
    expect(normalizeEndpoint("https://a.example.com///")).toBe("https://a.example.com");
  });
});
