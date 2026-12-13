import { afterEach, describe, expect, it, vi } from "vitest";
import { streamChat } from "./chatStream";

const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

function respond(chunks: string[], options: { hang?: boolean } = {}) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      if (options.hang) return;
      controller.close();
    },
  });
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })));
}

const call = (extra: { onEvent: (event: any) => void; idleTimeoutMs?: number }) =>
  streamChat({ token: "t", body: { message: "hi" }, ...extra });

afterEach(() => vi.unstubAllGlobals());

describe("streamChat failures", () => {
  it("resolves only after the done event", async () => {
    respond([sse("start", { conversationId: "c1" }), sse("delta", { text: "hello" }), sse("done", { conversationId: "c1", messageId: "m1", tokens: 3 })]);
    const events: string[] = [];
    await expect(call({ onEvent: event => events.push(event.type) })).resolves.toEqual({ completed: true });
    expect(events).toEqual(["start", "delta", "done"]);
  });

  it("reports a stream that closed before done as STREAM_INCOMPLETE", async () => {
    respond([sse("start", { conversationId: "c1" }), sse("delta", { text: "half" })]);
    await expect(call({ onEvent: () => undefined })).rejects.toMatchObject({ code: "STREAM_INCOMPLETE" });
  });

  it("reports a quiet connection as STREAM_TIMEOUT", async () => {
    respond([sse("start", { conversationId: "c1" })], { hang: true });
    await expect(call({ onEvent: () => undefined, idleTimeoutMs: 30 })).rejects.toMatchObject({ code: "STREAM_TIMEOUT" });
  });

  it("passes a server error event through and still ends", async () => {
    respond([sse("start", { conversationId: "c1" }), sse("error", { error: "EMPTY_ANSWER" })]);
    const events: string[] = [];
    await expect(call({ onEvent: event => events.push(event.error ?? event.type) })).resolves.toEqual({ completed: true });
    expect(events).toContain("EMPTY_ANSWER");
  });
});
