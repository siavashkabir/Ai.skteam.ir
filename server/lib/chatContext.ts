export type StoredMessage = { actor: string; body: string };
export type ModelMessage = { role: "system" | "user" | "assistant"; content: string };

/** Rough size estimate: about 3.5 characters per token, good enough for a budget. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3.5);
}

/**
 * Builds the messages sent to the model: an optional system prompt, then the most
 * RECENT messages that fit the budget, oldest first. The newest message is always kept
 * (cut down if it alone exceeds the budget).
 * `recent` must be ordered newest first, as returned by `order created_at desc`.
 */
export function buildModelMessages(
  recent: StoredMessage[],
  options: { systemPrompt?: string; maxInputTokens?: number; maxMessages?: number } = {}
): ModelMessage[] {
  const maxInputTokens = options.maxInputTokens ?? 24_000;
  const maxMessages = options.maxMessages ?? 60;
  const system = options.systemPrompt?.trim();
  let remaining = maxInputTokens - (system ? estimateTokens(system) : 0);
  const kept: ModelMessage[] = [];
  for (const item of recent) {
    if (kept.length >= maxMessages) break;
    if (item.actor !== "member" && item.actor !== "assistant") continue;
    const role = item.actor === "member" ? "user" : "assistant";
    const cost = estimateTokens(item.body);
    if (kept.length === 0) {
      const maxChars = Math.max(1, Math.floor(Math.max(remaining, 1) * 3.5));
      kept.push({ role, content: item.body.length > maxChars ? item.body.slice(0, maxChars) : item.body });
      remaining -= Math.min(cost, Math.max(remaining, 0));
      continue;
    }
    if (cost > remaining) break;
    kept.push({ role, content: item.body });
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
