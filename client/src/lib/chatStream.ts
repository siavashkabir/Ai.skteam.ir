/** Client side of the chat streaming protocol (see docs/API-v1.md). */
export type ChatEvent =
  | { type: "start"; conversationId: string }
  | { type: "delta"; text: string }
  | { type: "done"; conversationId: string; messageId: string | null; tokens: number; createdAt?: string }
  | { type: "error"; error: string };

export class ChatApiError extends Error {
  constructor(public code: string, public status: number, public retryAfterSec?: number) {
    super(code);
  }
}

/** A stream that sends nothing for this long is treated as dead, not as a slow model. */
export const DEFAULT_IDLE_TIMEOUT_MS = 90_000;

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
        else if (name === "done") events.push({ type: "done", conversationId: String(payload.conversationId ?? ""), messageId: typeof payload.messageId === "string" ? payload.messageId : null, tokens: Number(payload.tokens) || 0, ...(typeof payload.createdAt === "string" ? { createdAt: payload.createdAt } : {}) });
        else if (name === "error") events.push({ type: "error", error: String(payload.error ?? "AI_REQUEST_FAILED") });
      }
      return events;
    },
  };
}

export type StreamOutcome = { completed: boolean };

/**
 * Reads one chat answer. The promise resolves only when the server said `done` or `error`.
 * A connection that drops, or a stream that goes quiet, is an error: the caller shows a clear
 * message and a retry button instead of leaving a half answer on the screen.
 */
export async function streamChat(options: {
  token?: string | null;
  /** Guest device id, sent only when there is no signed-in token. */
  guestId?: string | null;
  body: {
    conversationId?: string; message?: string; regenerate?: boolean; category?: "chat" | "coding";
    timeZone?: string;
    history?: Array<{ role: "user" | "assistant"; content: string; createdAt?: string }>;
  };
  signal?: AbortSignal;
  onEvent: (event: ChatEvent) => void;
  idleTimeoutMs?: number;
}): Promise<StreamOutcome> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  else if (options.guestId) headers["X-Sk-Guest"] = options.guestId;
  const response = await fetch("/api/v1/chat/stream", {
    method: "POST",
    headers,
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
  let completed = false;
  let idle = false;
  const idleMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      idle = true;
      void reader.cancel("idle timeout").catch(() => undefined);
    }, idleMs);
  };
  const deliver = (event: ChatEvent) => {
    if (event.type === "done" || event.type === "error") completed = true;
    options.onEvent(event);
  };
  try {
    arm();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      arm();
      for (const event of parser.push(decoder.decode(value, { stream: true }))) deliver(event);
    }
    for (const event of parser.push(decoder.decode() + "\n\n")) deliver(event);
  } finally {
    if (timer) clearTimeout(timer);
    reader.releaseLock();
  }
  if (idle) throw new ChatApiError("STREAM_TIMEOUT", 504);
  if (!completed) throw new ChatApiError("STREAM_INCOMPLETE", 502);
  return { completed };
}
