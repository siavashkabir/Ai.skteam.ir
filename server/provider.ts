import { env } from "./env";
import { ChatError, type Completed } from "./chatCore";
import { resolveUsage } from "./lib/billing";
import type { ModelMessage } from "./lib/chatContext";
import { readCompletionStream } from "./lib/sse";
import type { ModelImage } from "./lib/chatContext";
import type { Target } from "./lib/providers";
import { ProviderHttpError } from "./router";
import type { Tuning } from "./chatCore";
import { providerAuthHeaders } from "./lib/keyless";

// The first-byte deadline must allow reasoning models (Cloudflare glm/gemma/qwen/mistral) to think
// before they answer. 8 s was too short and aborted them while they were still working. The outer
// router deadline still bounds member requests (20 s) and owner requests (120 s).
export const DEFAULT_FIRST_BYTE_TIMEOUT_MS = 45_000;
export const TOTAL_TIMEOUT_MS = 300_000;
/** Owner reasoning models may think for minutes on a long prompt before they write the answer. */
export const OWNER_FIRST_BYTE_TIMEOUT_MS = 90_000;
export const OWNER_TOTAL_TIMEOUT_MS = 300_000;

export function resolveFirstByteTimeout(tuning?: Tuning): number {
  const value = Number(tuning?.firstByteTimeoutMs);
  return Number.isFinite(value) && value >= 1_000 ? value : DEFAULT_FIRST_BYTE_TIMEOUT_MS;
}

export function resolveTotalTimeout(tuning?: Tuning): number {
  const value = Number(tuning?.totalTimeoutMs);
  return Number.isFinite(value) && value >= 1_000 ? value : TOTAL_TIMEOUT_MS;
}

function maxOutputTokens(limit?: number): number {
  const configured = Number(env.SK_MAX_OUTPUT_TOKENS);
  const fallback = Number.isInteger(configured) && configured >= 64 && configured <= 16_384 ? configured : 2048;
  const value = Number(limit);
  return Number.isInteger(value) && value >= 64 && value <= 16_384 ? value : fallback;
}

/**
 * One request to one OpenAI-compatible `/chat/completions` endpoint with one key (Apinex, Groq,
 * OpenRouter, ...). The base URL comes from the provider's settings. Streams when `onDelta` is given.
 */
export async function callOnce(input: { target: Target; apiKey: string; messages: ModelMessage[]; signal: AbortSignal; onDelta?: (text: string) => void; tuning?: Tuning }): Promise<Completed> {
  const { target, apiKey, messages, signal, onDelta, tuning } = input;
  const streaming = Boolean(onDelta);
  const controller = new AbortController();
  const forward = () => controller.abort();
  if (signal.aborted) controller.abort(); else signal.addEventListener("abort", forward, { once: true });
  let timedOut = false;
  let firstByteTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => { timedOut = true; controller.abort(); }, resolveFirstByteTimeout(tuning));
  const totalTimer = setTimeout(() => { timedOut = true; controller.abort(); }, resolveTotalTimeout(tuning));
  const wireMessages = messages.map(message => {
    const images = message.images ?? [];
    if (images.length === 0) return { role: message.role, content: message.content };
    // OpenAI-compatible vision input: a text part plus one image_url part per real photo.
    return {
      role: message.role,
      content: [
        { type: "text", text: message.content },
        ...images.map((image: ModelImage) => ({
          type: "image_url",
          image_url: { url: `data:${image.mimeType};base64,${image.base64}` },
        })),
      ],
    };
  });
  const send = (temperature: number) => fetch(`${target.endpoint}/chat/completions`, {
    method: "POST",
    // A keyless endpoint (for example OVHcloud anonymous) rejects every Authorization header.
    headers: providerAuthHeaders(apiKey, { provider: target.provider, endpoint: target.endpoint }, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      model: target.model,
      messages: wireMessages,
      max_tokens: maxOutputTokens(tuning?.maxTokens),
      ...(tuning ? { temperature, top_p: tuning.topP } : {}),
      stream: streaming,
      ...(streaming ? { stream_options: { include_usage: true } } : {}),
    }),
    signal: controller.signal,
  });
  try {
    const wantedTemperature = tuning?.temperature ?? 0.7;
    let response = await send(wantedTemperature);
    // Some providers reject a high or unusual temperature with 400. Retry once, cooler, instead of
    // failing the whole answer for the member.
    if (response.status === 400 && wantedTemperature > 0.25) {
      void response.body?.cancel().catch(() => undefined);
      response = await send(0.2);
    }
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
      const payload = (await response.json()) as { choices?: Array<{ message?: { content?: unknown; reasoning_content?: string } }>; usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } };
      // Some models answer with parts or put the text in reasoning_content (e.g. gpt-oss on Workers AI).
      const rawContent = payload.choices?.[0]?.message?.content;
      const contentText = typeof rawContent === "string"
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent.map(part => (part && typeof part === "object" && typeof (part as { text?: string }).text === "string" ? (part as { text: string }).text : "")).join("")
          : "";
      const text = (contentText.trim() || String(payload.choices?.[0]?.message?.reasoning_content ?? "").trim());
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
      // A deadline/timeout abort still keeps every streamed byte: the caller saves it as a partial
      // answer instead of losing a long reasoning answer that was almost complete.
      if (!signal.aborted && !timedOut) throw new ChatError(502, "AI_STREAM_FAILED");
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
