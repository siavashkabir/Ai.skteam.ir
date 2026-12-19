import { describe, expect, it } from "vitest";
import { probeProviderEndpoint } from "./providerDiscovery";

describe("provider endpoint probe", () => {
  it("uses a short real chat completion for Cloudflare Workers AI instead of GET /models", async () => {
    const calls: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        body: init?.body ? JSON.parse(String(init.body)) : null,
      });
      return new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;

    const result = await probeProviderEndpoint({
      provider_name: "Cloudflare",
      endpoint: "https://api.cloudflare.com/client/v4/accounts/fb9d/ai/v1/",
      default_model: "@cf/openai/gpt-oss-120b",
      metadata: {},
    }, "secret-key", fakeFetch);

    expect(result).toEqual({ ok: true, status: 200, error: null });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.cloudflare.com/client/v4/accounts/fb9d/ai/v1/chat/completions");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].body?.model).toBe("@cf/openai/gpt-oss-120b");
    expect(calls[0].body?.max_tokens).toBe(8);
  });

  it("reports a rejected key from the completion status", async () => {
    const fakeFetch = (async () => new Response("bad key", { status: 401 })) as typeof fetch;
    const result = await probeProviderEndpoint({ endpoint: "https://api.example.test/v1", default_model: "gpt-x", metadata: {} }, "bad", fakeFetch);
    expect(result).toEqual({ ok: false, status: 401, error: "HTTP_401" });
  });

  it("keeps GET /models for media-only providers and providers without a default model", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${String(input)}`);
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;

    const media = await probeProviderEndpoint({ endpoint: "https://api.everypixel.com/v1", default_model: "x", metadata: { media: true } }, "k", fakeFetch);
    const noModel = await probeProviderEndpoint({ endpoint: "https://api.musicapi.test/v1", default_model: null, metadata: { media: true } }, "k", fakeFetch);

    expect(media.ok).toBe(true);
    expect(noModel.ok).toBe(true);
    expect(calls).toEqual(["GET https://api.everypixel.com/v1/models", "GET https://api.musicapi.test/v1/models"]);
  });

  it("does not double the /chat/completions suffix", async () => {
    let url = "";
    const fakeFetch = (async (input: RequestInfo | URL) => {
      url = String(input);
      return new Response("{}", { status: 200 });
    }) as typeof fetch;
    await probeProviderEndpoint({ endpoint: "https://api.example.test/v1/chat/completions", default_model: "m", metadata: {} }, "k", fakeFetch);
    expect(url).toBe("https://api.example.test/v1/chat/completions");
  });
});
