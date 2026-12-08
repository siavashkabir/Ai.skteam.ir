/** Credits to charge for a number of model tokens. Rounds up so usage is never free. */
export function tokensToCredits(tokens: number, creditsPer1kTokens: number): number {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0;
  if (!Number.isFinite(creditsPer1kTokens) || creditsPer1kTokens <= 0) return 0;
  return Math.ceil((tokens / 1000) * creditsPer1kTokens);
}

export function canStartChat(balance: number, minBalance: number): boolean {
  return Number.isFinite(balance) && balance >= minBalance;
}

export type UsageNumbers = { totalTokens: number; promptTokens: number; completionTokens: number };

/** Provider usage when present, otherwise an estimate from the text sizes. */
export function resolveUsage(
  reported: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | undefined,
  fallback: { promptText: string; completionText: string }
): UsageNumbers {
  const total = Number(reported?.total_tokens);
  if (Number.isFinite(total) && total > 0) {
    return {
      totalTokens: Math.floor(total),
      promptTokens: Math.floor(Number(reported?.prompt_tokens) || 0),
      completionTokens: Math.floor(Number(reported?.completion_tokens) || 0),
    };
  }
  const promptTokens = Math.ceil(fallback.promptText.length / 3.5);
  const completionTokens = Math.ceil(fallback.completionText.length / 3.5);
  return { totalTokens: promptTokens + completionTokens, promptTokens, completionTokens };
}
