/** Client side of the chat streaming protocol (see docs/API-v1.md). */
export type ChatEvent =
  | { type: "start"; conversationId: string }
  | { type: "delta"; text: string }
  | { type: "done"; conversationId: string; messageId: string | null; tokens: number }
  | { type: "error"; error: string };

export class ChatApiError extends Error {
  constructor(public code: string, public status: number, public retryAfterSec?: number) {
    super(code);
  }
}

/** Incremental parser for the server's `event:` / `data:` messages. */
export function createSseParser() {
  let buffer = "";
  return {
    push(chunk: string): ChatEvent[] {
      buffer += chunk;
      const events: ChatEvent[] = [];
      let boundary: number;
      while ((boundary = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary).replace(/^\r?\n\r?\n/, "");
        let name = "message";
        const data: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) name = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (!data.length) continue;
        let payload: any;
        try { payload = JSON.parse(data.join("\n")); } catch { continue; }
        if (name === "start" && typeof payload.conversationId === "string") events.push({ type: "start", conversationId: payload.conversationId });
        else if (name === "delta" && typeof payload.text === "string") events.push({ type: "delta", text: payload.text });
        else if (name === "done") events.push({ type: "done", conversationId: String(payload.conversationId ?? ""), messageId: typeof payload.messageId === "string" ? payload.messageId : null, tokens: Number(payload.tokens) || 0 });
        else if (name === "error") events.push({ type: "error", error: String(payload.error ?? "AI_REQUEST_FAILED") });
      }
      return events;
    },
  };
}

export async function streamChat(options: {
  token: string;
  body: { conversationId?: string; message?: string; regenerate?: boolean };
  signal?: AbortSignal;
  onEvent: (event: ChatEvent) => void;
}): Promise<void> {
  const response = await fetch("/api/v1/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${options.token}` },
    body: JSON.stringify(options.body),
    signal: options.signal,
  });
  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.includes("text/event-stream")) {
    let code = "AI_REQUEST_FAILED";
    try { code = ((await response.json()) as { error?: string }).error ?? code; } catch { /* keep default */ }
    throw new ChatApiError(code, response.status, Number(response.headers.get("retry-after")) || undefined);
  }
  if (!response.body) throw new ChatApiError("AI_REQUEST_FAILED", 502);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = createSseParser();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const event of parser.push(decoder.decode(value, { stream: true }))) options.onEvent(event);
    }
    for (const event of parser.push(decoder.decode() + "\n\n")) options.onEvent(event);
  } finally {
    reader.releaseLock();
  }
}
