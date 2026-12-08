import { describe, expect, it } from "vitest";
import { parseCompletionChunk, readCompletionStream, sseMessage, type StreamEvent } from "./sse";

function streamOf(parts: string[]) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) { for (const part of parts) controller.enqueue(encoder.encode(part)); controller.close(); },
  });
}
async function collect(parts: string[]) {
  const events: StreamEvent[] = [];
  for await (const event of readCompletionStream(streamOf(parts))) events.push(event);
  return events;
}
const chunk = (text: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;

describe("completion stream parsing", () => {
  it("parses delta, usage and DONE", () => {
    expect(parseCompletionChunk(JSON.stringify({ choices: [{ delta: { content: "Hi" } }] }))).toEqual([{ type: "delta", text: "Hi" }]);
    expect(parseCompletionChunk(JSON.stringify({ choices: [], usage: { total_tokens: 9 } }))).toEqual([{ type: "usage", usage: { total_tokens: 9 } }]);
    expect(parseCompletionChunk("[DONE]")).toEqual([{ type: "done" }]);
    expect(parseCompletionChunk("not json")).toEqual([]);
    expect(parseCompletionChunk(JSON.stringify({ choices: [{ delta: { role: "assistant" } }] }))).toEqual([]);
  });
  it("reassembles text split at arbitrary byte positions, including multi-byte characters", async () => {
    const full = chunk("سلام") + chunk(" دنیا") + `data: ${JSON.stringify({ usage: { total_tokens: 12 } })}\n\n` + "data: [DONE]\n\n";
    const bytes = new TextEncoder().encode(full);
    const parts: string[] = [];
    // feed as raw bytes split into 7-byte pieces
    const encoderStream = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    const events: StreamEvent[] = [];
    for await (const event of readCompletionStream(encoderStream)) events.push(event);
    void parts;
    expect(events.filter(e => e.type === "delta").map(e => (e as { text: string }).text).join("")).toBe("سلام دنیا");
    expect(events.some(e => e.type === "usage")).toBe(true);
    expect(events[events.length - 1].type).toBe("done");
  });
  it("handles CRLF separators and a final block without a blank line", async () => {
    const events = await collect([`data: ${JSON.stringify({ choices: [{ delta: { content: "A" } }] })}\r\n\r\n`, `data: ${JSON.stringify({ choices: [{ delta: { content: "B" } }] })}`]);
    expect(events.map(e => (e as { text?: string }).text)).toEqual(["A", "B"]);
  });
  it("formats outgoing SSE messages", () => {
    expect(sseMessage("delta", { text: "x" })).toBe('event: delta\ndata: {"text":"x"}\n\n');
  });
});
