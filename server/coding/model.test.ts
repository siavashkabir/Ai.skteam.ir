import { describe, expect, it } from "vitest";
import { AGENT_MODEL, askModel } from "./model";

describe("agent model", () => {
  it("uses the Workers AI binding first", async () => {
    const calls: Array<{ model: string; input: unknown }> = [];
    const answer = await askModel({
      ai: { run: async (model, input) => { calls.push({ model, input }); return { response: "===FILE: a.ts===\nx\n===END===" }; } },
    }, "fix it");
    expect(answer.ok).toBe(true);
    expect(answer.via).toBe("workers-ai");
    expect(calls[0].model).toBe(AGENT_MODEL);
    expect((calls[0].input as { messages: unknown[] }).messages).toHaveLength(2);
  });

  it("reads a chat-style answer from the binding", async () => {
    const answer = await askModel({ ai: { run: async () => ({ choices: [{ message: { content: "hello" } }] }) } }, "hi");
    expect(answer.text).toBe("hello");
  });

  it("reports an empty answer instead of a silent success", async () => {
    const answer = await askModel({ ai: { run: async () => ({}) } }, "hi");
    expect(answer.ok).toBe(false);
    expect(answer.reason).toBe("EMPTY_ANSWER");
  });

  it("reports a binding error", async () => {
    const answer = await askModel({ ai: { run: async () => { throw new Error("boom"); } } }, "hi");
    expect(answer.reason).toBe("MODEL_ERROR");
  });

  it("falls back to the panel AI settings", async () => {
    const request = { url: "", init: undefined as RequestInit | undefined };
    const fetcher = (async (url: string, init?: RequestInit) => {
      request.url = url;
      request.init = init;
      return new Response(JSON.stringify({ choices: [{ message: { content: "===NOCHANGE===" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const answer = await askModel({ baseUrl: "https://api.example.com/v1", apiKey: "k", model: "m" }, "hi", fetcher);
    expect(answer.ok).toBe(true);
    expect(answer.via).toBe("rest");
    expect(request.url).toBe("https://api.example.com/v1/chat/completions");
    expect((request.init?.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });

  it("calls a keyless endpoint without an Authorization header", async () => {
    let headers: Record<string, string> = {};
    const fetcher = (async (_url: string, init?: RequestInit) => {
      headers = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify({ choices: [{ message: { content: "===NOCHANGE===" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const answer = await askModel({ baseUrl: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1", model: "gpt-oss-120b" }, "hi", fetcher);
    expect(answer.ok).toBe(true);
    expect(headers.Authorization).toBeUndefined();
  });

  it("says it is not configured when nothing is set", async () => {
    const answer = await askModel({}, "hi");
    expect(answer).toMatchObject({ ok: false, via: "none", reason: "MODEL_NOT_CONFIGURED" });
  });
});
