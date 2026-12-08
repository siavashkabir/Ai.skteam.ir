export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "usage"; usage: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } }
  | { type: "done" };

/** Parses one SSE `data:` payload from an OpenAI-compatible chat stream. */
export function parseCompletionChunk(data: string): StreamEvent[] {
  const trimmed = data.trim();
  if (!trimmed) return [];
  if (trimmed === "[DONE]") return [{ type: "done" }];
  let json: any;
  try { json = JSON.parse(trimmed); } catch { return []; }
  const events: StreamEvent[] = [];
  const text = json?.choices?.[0]?.delta?.content;
  if (typeof text === "string" && text.length > 0) events.push({ type: "delta", text });
  if (json?.usage && typeof json.usage === "object") events.push({ type: "usage", usage: json.usage });
  return events;
}

/** First `data:` line of an SSE block, without the prefix. Empty for comments / keep-alives. */
function dataOf(block: string): string {
  const at = block.startsWith("data:") ? 0 : block.indexOf("\ndata:") + 1;
  if (at < 0 || (at === 0 && !block.startsWith("data:"))) return "";
  const end = block.indexOf("\n", at);
  const line = end < 0 ? block.slice(at + 5) : block.slice(at + 5, end);
  return line.charCodeAt(0) === 32 ? line.slice(1) : line;
}

/**
 * Reads an SSE byte stream and yields events. Handles chunks split anywhere (including inside
 * multi-byte characters or between CR and LF). Written to be cheap: it runs inside a Worker
 * where CPU time is limited, so it avoids regexes and per-event allocations where it can.
 */
export async function* readCompletionStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let carryCr = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      let text = decoder.decode(value, { stream: true });
      if (carryCr) { text = "\r" + text; carryCr = false; }
      if (text.indexOf("\r") >= 0) {
        if (text.endsWith("\r")) { carryCr = true; text = text.slice(0, -1); }
        text = text.replace(/\r\n?/g, "\n");
      }
      buffer += text;
      let from = 0;
      let at: number;
      while ((at = buffer.indexOf("\n\n", from)) >= 0) {
        const payload = dataOf(buffer.slice(from, at));
        from = at + 2;
        if (payload) for (const event of parseCompletionChunk(payload)) yield event;
      }
      if (from > 0) buffer = buffer.slice(from);
    }
    buffer += decoder.decode() + (carryCr ? "\n" : "");
    for (const block of buffer.split("\n\n")) {
      const payload = dataOf(block.replace(/\n+$/, ""));
      if (payload) for (const event of parseCompletionChunk(payload)) yield event;
    }
  } finally {
    reader.releaseLock();
  }
}

/** Formats one server-to-client SSE message. */
export function sseMessage(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}
