import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callOnce } from "../provider";
import { parseKeyList } from "../providerKeys";
import { isKeylessProvider, marksKeyInvalid, omitsAuthorization, providerAuthHeaders } from "./keyless";
import { readProviderTestKey } from "./testKey";

const OVH_ENDPOINT = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1";
const KILO_ENDPOINT = "https://api.kilo.ai/api/gateway";

afterEach(() => vi.unstubAllGlobals());

describe("keyless provider auth", () => {
  it("detects the OVHcloud anonymous endpoint and explicit keyless metadata", () => {
    expect(isKeylessProvider({ endpoint: OVH_ENDPOINT })).toBe(true);
    expect(isKeylessProvider({ endpoint: "https://api.example.com/v1", metadata: { keyless: true } })).toBe(true);
    expect(isKeylessProvider({ endpoint: KILO_ENDPOINT })).toBe(false);
  });

  it("omits Authorization for keyless endpoints and special keys, but keeps Kilo's shared bearer key", () => {
    expect(providerAuthHeaders("anonymous", { endpoint: OVH_ENDPOINT }, { "Content-Type": "application/json" })).toEqual({ "Content-Type": "application/json" });
    expect(providerAuthHeaders("", { endpoint: "https://api.example.com/v1" })).toEqual({});
    expect(providerAuthHeaders("no-key", { endpoint: "https://api.example.com/v1" })).toEqual({});
    expect(omitsAuthorization("none", { endpoint: KILO_ENDPOINT })).toBe(true);
    expect(providerAuthHeaders("anonymous", { endpoint: KILO_ENDPOINT })).toEqual({ Authorization: "Bearer anonymous" });
    expect(providerAuthHeaders("sk-real-key", { endpoint: "https://api.example.com/v1" })).toEqual({ Authorization: "Bearer sk-real-key" });
  });

  it("never marks a shared free key or a keyless provider invalid on 401", () => {
    expect(marksKeyInvalid(401, "anonymous", { endpoint: KILO_ENDPOINT })).toBe(false);
    expect(marksKeyInvalid(401, "anonymous", { endpoint: OVH_ENDPOINT })).toBe(false);
    expect(marksKeyInvalid(403, "sk-real-key", { endpoint: OVH_ENDPOINT })).toBe(false);
    expect(marksKeyInvalid(401, "sk-real-key", { endpoint: "https://api.example.com/v1" })).toBe(true);
    expect(marksKeyInvalid(429, "sk-real-key", { endpoint: "https://api.example.com/v1" })).toBe(false);
  });

  it("accepts short special key tokens in the key pool", () => {
    expect(parseKeyList("anonymous\nno-key\nshort")).toEqual(["anonymous", "no-key"]);
  });
});

describe("keyless HTTP calls", () => {
  it("sends no Authorization header to an OVHcloud anonymous target", async () => {
    let headers: Record<string, string> = {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      headers = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({ choices: [{ message: { content: "سلام" } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }));
    const result = await callOnce({
      target: { providerId: "p1", provider: "OVHcloud", endpoint: OVH_ENDPOINT, model: "gpt-oss-120b" },
      apiKey: "anonymous",
      messages: [{ role: "user", content: "hi" }],
      signal: new AbortController().signal,
    });
    expect(result.text).toBe("سلام");
    expect(headers.Authorization).toBeUndefined();
    expect(headers["Content-Type"]).toBe("application/json");
  });

  it("still sends the bearer key to a normal provider", async () => {
    let headers: Record<string, string> = {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      headers = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
    }));
    await callOnce({
      target: { providerId: "p2", provider: "Kilo Free", endpoint: KILO_ENDPOINT, model: "kilo-auto/free" },
      apiKey: "anonymous",
      messages: [{ role: "user", content: "hi" }],
      signal: new AbortController().signal,
    });
    expect(headers.Authorization).toBe("Bearer anonymous");
  });
});

function fakeProviderSvc(provider: Record<string, unknown> | null): SupabaseClient {
  const keyChain = {
    select: () => keyChain,
    eq: () => keyChain,
    neq: () => keyChain,
    limit: async () => ({ data: [], error: null }),
  };
  const providerChain = {
    select: () => providerChain,
    eq: () => providerChain,
    maybeSingle: async () => ({ data: provider, error: null }),
  };
  return { from: (table: string) => (table === "provider_connections" ? providerChain : keyChain) } as unknown as SupabaseClient;
}

describe("keyless diagnostic key", () => {
  it("returns a virtual key instead of NO_ACTIVE_KEY for OVHcloud anonymous", async () => {
    const result = await readProviderTestKey(fakeProviderSvc({ provider_name: "ovhcloud", endpoint: OVH_ENDPOINT, metadata: {} }), "p-ovh");
    expect(result).toEqual({ key: { id: "", apiKey: "" }, error: null });
  });

  it("still reports NO_ACTIVE_KEY for a normal provider with no key", async () => {
    const result = await readProviderTestKey(fakeProviderSvc({ provider_name: "OpenAI", endpoint: "https://api.openai.com/v1", metadata: {} }), "p-openai");
    expect(result).toEqual({ key: null, error: "NO_ACTIVE_KEY" });
  });
});
