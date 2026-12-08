import { describe, expect, it } from "vitest";
import { createSseParser } from "./chatStream";

const message = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

describe("client SSE parser", () => {
  it("parses the full event sequence", () => {
    const parser = createSseParser();
    const events = parser.push(message("start", { conversationId: "c1" }) + message("delta", { text: "سلام" }) + message("done", { conversationId: "c1", messageId: "m1", tokens: 42 }));
    expect(events).toEqual([
      { type: "start", conversationId: "c1" },
      { type: "delta", text: "سلام" },
      { type: "done", conversationId: "c1", messageId: "m1", tokens: 42 },
    ]);
  });
  it("waits for a complete message when chunks are split", () => {
    const parser = createSseParser();
    const whole = message("delta", { text: "hello" });
    expect(parser.push(whole.slice(0, 10))).toEqual([]);
    expect(parser.push(whole.slice(10, whole.length - 1))).toEqual([]);
    expect(parser.push(whole.slice(whole.length - 1))).toEqual([{ type: "delta", text: "hello" }]);
  });
  it("reports server errors and ignores unknown or malformed events", () => {
    const parser = createSseParser();
    const events = parser.push(message("error", { error: "INSUFFICIENT_CREDITS" }) + "event: ping\ndata: {}\n\n" + "event: delta\ndata: not-json\n\n");
    expect(events).toEqual([{ type: "error", error: "INSUFFICIENT_CREDITS" }]);
  });
});
