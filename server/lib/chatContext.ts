import { isBrokenAnswer } from "./answerQuality";
import { messageTimePrefix, normalizeTimeZone } from "./chatTime";

export type StoredMessage = { actor: string; body: string; created_at?: string };
export type ModelImage = { mimeType: string; base64: string; name?: string };
export type ModelMessage = { role: "system" | "user" | "assistant"; content: string; images?: ModelImage[] };

/** Rough size estimate: about 3.5 characters per token, good enough for a budget. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/** Old rows stored the member text with a `[کاربر]` label. The model must never see it. */
export function stripMemberPrefix(body: string): string {
  return body.replace(/^\s*\[کاربر\]\s*/u, "");
}

/**
 * Builds the messages sent to the model: an optional system prompt, then the most
 * RECENT messages that fit the budget, oldest first. The newest message is always kept
 * (cut down if it alone exceeds the budget).
 * `recent` must be ordered newest first, as returned by `order created_at desc`.
 */
export function buildModelMessages(
  recent: StoredMessage[],
  options: { systemPrompt?: string; maxInputTokens?: number; maxMessages?: number; timeZone?: string } = {}
): ModelMessage[] {
  const maxInputTokens = options.maxInputTokens ?? 24_000;
  const maxMessages = options.maxMessages ?? 60;
  const timeZone = normalizeTimeZone(options.timeZone);
  const system = options.systemPrompt?.trim();
  let remaining = maxInputTokens - (system ? estimateTokens(system) : 0);
  const kept: ModelMessage[] = [];
  for (const item of recent) {
    if (kept.length >= maxMessages) break;
    if (item.actor !== "member" && item.actor !== "assistant") continue;
    const role = item.actor === "member" ? "user" : "assistant";
    const body = role === "user" ? stripMemberPrefix(item.body) : item.body;
    if (!body.trim()) continue;
    // An old broken answer must never be copied: the next model would repeat the same shape.
    if (role === "assistant" && isBrokenAnswer(body)) continue;
    const prefix = messageTimePrefix(item.created_at, timeZone);
    const withTime = prefix ? `${prefix} ${body}` : body;
    const cost = estimateTokens(withTime);
    if (kept.length === 0) {
      const stampCost = prefix ? estimateTokens(`${prefix} `) : 0;
      const maxChars = Math.max(1, Math.floor(Math.max(remaining - stampCost, 1) * 3.5));
      const content = body.length > maxChars ? `${prefix ? `${prefix} ` : ""}${body.slice(0, maxChars)}` : withTime;
      kept.push({ role, content });
      remaining -= Math.min(cost, Math.max(remaining, 0));
      continue;
    }
    if (cost > remaining) break;
    kept.push({ role, content: withTime });
    remaining -= cost;
  }
  kept.reverse();
  return system ? [{ role: "system", content: system }, ...kept] : kept;
}

/** One-line conversation title from the first user message. */
export function makeTitle(message: string, maxLength = 60): string {
  const oneLine = message.replace(/\s+/g, " ").trim();
  if (!oneLine) return "گفت‌وگوی جدید";
  return oneLine.length <= maxLength ? oneLine : `${oneLine.slice(0, maxLength - 1).trimEnd()}…`;
}
