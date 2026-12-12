import { describe, expect, it } from "vitest";
import { cloudflareAccountBase, isCloudflareAi } from "./modelList";

const ENDPOINT = "https://api.cloudflare.com/client/v4/accounts/fb9d3c24d908ce3ac789178d9b903d43/ai/v1";

describe("Cloudflare Workers AI adapter", () => {
  it("recognises the Cloudflare connection by name or endpoint", () => {
    expect(isCloudflareAi({ provider_name: "Cloudflare Workers AI" })).toBe(true);
    expect(isCloudflareAi({ provider_name: "Apinex", endpoint: ENDPOINT })).toBe(true);
    expect(isCloudflareAi({ provider_name: "Groq", endpoint: "https://api.groq.com/openai/v1" })).toBe(false);
  });

  it("finds the account base for the model search endpoint", () => {
    expect(cloudflareAccountBase(ENDPOINT)).toBe("https://api.cloudflare.com/client/v4/accounts/fb9d3c24d908ce3ac789178d9b903d43");
    expect(cloudflareAccountBase("https://api.groq.com/openai/v1")).toBeNull();
  });
});
