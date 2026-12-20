import { afterEach, describe, expect, it, vi } from "vitest";
import { callOnce } from "./provider";

afterEach(() => vi.unstubAllGlobals());

describe("provider vision input", () => {
  it("sends the real image as an OpenAI-compatible image_url content part", async () => {
    let body: { messages?: Array<{ role: string; content: unknown }> } = {};
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body ?? "{}")) as typeof body;
      return new Response(JSON.stringify({
        choices: [{ message: { content: "A red square." } }],
        usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 },
      }), { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);
    const result = await callOnce({
      target: { providerId: "p1", provider: "Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.1-flash-lite" },
      apiKey: "k",
      messages: [
        { role: "system", content: "system" },
        { role: "assistant", content: "old answer" },
        { role: "user", content: "what is in this photo?", images: [{ mimeType: "image/png", base64: "QUJD", name: "face.png" }] },
      ],
      signal: new AbortController().signal,
    });
    expect(result.text).toBe("A red square.");
    expect(body.messages?.[0]).toEqual({ role: "system", content: "system" });
    expect(body.messages?.[1]).toEqual({ role: "assistant", content: "old answer" });
    expect(body.messages?.[2]).toEqual({
      role: "user",
      content: [
        { type: "text", text: "what is in this photo?" },
        { type: "image_url", image_url: { url: "data:image/png;base64,QUJD" } },
      ],
    });
    // The placeholder text alone must never be the only thing the model gets.
    expect(JSON.stringify(body.messages)).toContain("data:image/png;base64,QUJD");
  });

  it("keeps plain text messages as strings", async () => {
    let body: { messages?: Array<{ role: string; content: unknown }> } = {};
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body ?? "{}")) as typeof body;
      return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
    }));
    await callOnce({
      target: { providerId: "p1", provider: "P", endpoint: "https://api.example/v1", model: "m" },
      apiKey: "k",
      messages: [{ role: "user", content: "hello" }],
      signal: new AbortController().signal,
    });
    expect(body.messages?.[0]).toEqual({ role: "user", content: "hello" });
  });
});
