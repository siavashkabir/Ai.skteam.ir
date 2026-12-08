import { env } from "./env";
import { ChatError, type Completed } from "./chatCore";
import { resolveUsage } from "./lib/billing";
import type { ModelMessage } from "./lib/chatContext";
import { readCompletionStream } from "./lib/sse";
import type { Target } from "./lib/providers";
import { ProviderHttpError } from "./router";

const FIRST_BYTE_TIMEOUT_MS = 25_000; // no answer by then: let the router try another key
const TOTAL_TIMEOUT_MS = 120_000;

function maxOutputTokens(): number {
  const configured = Number(env.SK_MAX_OUTPUT_TOKENS);
  return Number.isInteger(configured) && configured >= 64 && configured <= 16_384 ? configured : 2048;
}

/**
 * One request to one OpenAI-compatible `/chat/completions` endpoint with one key (Apinex, Groq,
 * OpenRouter, ...). The base URL comes from the provider's settings. Streams when `onDelta` is given.
 */
export async function callOnce(input: { target: Target; apiKey: string; messages: ModelMessage[]; signal: AbortSignal; onDelta?: (text: string) => void }): Promise<Completed> {
  const { target, apiKey, messages, signal, onDelta } = input;
  const streaming = Boolean(onDelta);
  const controller = new AbortController();
  const forward = () => controller.abort();
  if (signal.aborted) controller.abort(); else signal.addEventListener("abort", forward, { once: true });
  let firstByteTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => controller.abort(), FIRST_BYTE_TIMEOUT_MS);
  const totalTimer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);
  try {
    const response = await fetch(`${target.endpoint}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: target.model, messages, max_tokens: maxOutputTokens(), stream: streaming, ...(streaming ? { stream_options: { include_usage: true } } : {}) }),
      signal: controller.signal,
    });
    clearTimeout(firstByteTimer);
    firstByteTimer = null;
    if (!response.ok) {
      let detail = "";
      try { detail = (await response.text()).replace(/\s+/g, " ").slice(0, 160); } catch { /* ignore */ }
      const retryAfter = Number(response.headers.get("retry-after"));
      throw new ProviderHttpError(response.status, Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : undefined, detail || undefined);
    }
    const promptText = messages.map(m => m.content).join("\n");
    if (!streaming) {
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } };
      const text = payload.choices?.[0]?.message?.content?.trim() ?? "";
      if (!text) throw new ChatError(502, "AI_EMPTY_RESPONSE");
      return { text, usage: resolveUsage(payload.usage, { promptText, completionText: text }), aborted: false };
    }
    if (!response.body) throw new ChatError(502, "AI_REQUEST_FAILED");
    let text = "";
    let reported: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | undefined;
    let aborted = false;
    try {
      for await (const event of readCompletionStream(response.body)) {
        if (event.type === "delta") { text += event.text; onDelta!(event.text); }
        else if (event.type === "usage") reported = event.usage;
      }
    } catch {
      if (!signal.aborted) throw new ChatError(502, "AI_STREAM_FAILED");
      aborted = true;
    }
    if (signal.aborted) aborted = true;
    if (!text.trim() && !aborted) throw new ChatError(502, "AI_EMPTY_RESPONSE");
    return { text, usage: resolveUsage(reported, { promptText, completionText: text }), aborted };
  } finally {
    if (firstByteTimer) clearTimeout(firstByteTimer);
    clearTimeout(totalTimer);
    signal.removeEventListener("abort", forward);
  }
}
