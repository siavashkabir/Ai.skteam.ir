import { ChatError, type Completed, type Router } from "./chatCore";
import type { ModelMessage } from "./lib/chatContext";
import type { Target } from "./lib/providers";

/** A non-2xx answer from a provider. */
export class ProviderHttpError extends Error {
  constructor(public status: number, public retryAfterSec?: number, public detail?: string) { super(`HTTP ${status}`); }
}

export type KeyClaim = { id: string; ciphertext: string; keyVersion: number; label: string };

export interface RouterDeps {
  /** Atomic round-robin: next healthy key of the provider, not in `exclude`. null when none is left. */
  claimKey(providerId: string, exclude: string[]): Promise<KeyClaim | null>;
  /** Tells the key pool how the call went (cooldown on 429, invalid on 401/403, ...). */
  reportResult(keyId: string, result: { status: number; tokens?: number; retryAfterSec?: number; error?: string }): Promise<void>;
  decrypt(claim: KeyClaim, providerId: string): Promise<string | null>;
  /** One request to one model with one key. Throws ProviderHttpError on non-2xx. */
  callOnce(input: { target: Target; apiKey: string; messages: ModelMessage[]; signal: AbortSignal; onDelta?: (text: string) => void }): Promise<Completed>;
}

export type RouterLimits = { maxAttempts: number; maxKeysPerTarget: number };
/**
 * Optional check on a full answer (for example: is it in the panel language?).
 * A failed check drops the answer before it is shown and the next model is tried, silently.
 * When this is set the answer is collected first, then shown as one piece.
 */
export type RouterOptions = {
  acceptText?: (text: string, messages: ModelMessage[]) => boolean;
  /**
   * A rejected answer that is still usable when no model passes the check (an honest refusal).
   * Without it a rejected answer is always dropped.
   */
  keepRejected?: (text: string) => boolean;
};
/** A Worker may only make a limited number of outgoing requests; each attempt costs about three. */
export const DEFAULT_LIMITS: RouterLimits = { maxAttempts: 6, maxKeysPerTarget: 3 };

type Outcome = "next-key" | "next-model";

/** What to do after a failed attempt. */
function classify(error: unknown): { status: number; outcome: Outcome; report: boolean; retryAfterSec?: number; detail?: string } {
  if (error instanceof ProviderHttpError) {
    const { status } = error;
    if (status === 401 || status === 403 || status === 429 || status >= 500) return { status, outcome: "next-key", report: true, retryAfterSec: error.retryAfterSec, detail: error.detail };
    // 400/404/413/422 ...: the request or the model is the problem, not the key. Try another model.
    return { status, outcome: "next-model", report: true, detail: error.detail };
  }
  // The model answered nothing useful: not the key's fault, try another model.
  if (error instanceof ChatError && error.code === "AI_EMPTY_RESPONSE") return { status: 0, outcome: "next-model", report: false };
  // Network error, timeout, broken stream: treat like a server failure of this key.
  return { status: 0, outcome: "next-key", report: true, detail: error instanceof Error ? error.message.slice(0, 120) : undefined };
}

/**
 * Builds the AI router for one fallback chain.
 *   models in order -> for each model: keys round-robin (retry the next key on 429/5xx/401/403) -> next model.
 * Failover only happens while nothing has been streamed to the member yet.
 */
export function createRouter(deps: RouterDeps, chain: Target[], limits: RouterLimits = DEFAULT_LIMITS, options: RouterOptions = {}): Router {
  return async (messages, signal, onDelta) => {
    if (chain.length === 0) throw new ChatError(503, "AI_NOT_CONFIGURED");
    let attempts = 0;
    let decryptFailures = 0;
    let emitted = false;
    // The last rejected answer that is a real answer (an honest refusal): shown when nothing else passes.
    let kept: (Completed & { target: Target; keyId: string; attempts: number }) | null = null;
    const guarded = onDelta ? (text: string) => { emitted = true; onDelta(text); } : undefined;
    const report = async (keyId: string, result: Parameters<RouterDeps["reportResult"]>[1]) => {
      try { await deps.reportResult(keyId, result); } catch { /* bookkeeping must never break an answer */ }
    };

    for (const target of chain) {
      const excluded: string[] = [];
      let keysTried = 0;
      while (keysTried < limits.maxKeysPerTarget && attempts < limits.maxAttempts) {
        if (signal.aborted) throw new ChatError(499, "REQUEST_ABORTED");
        const claim = await deps.claimKey(target.providerId, excluded);
        if (!claim) break; // no healthy key left for this provider: next model
        excluded.push(claim.id);
        keysTried++;
        attempts++;
        const apiKey = await deps.decrypt(claim, target.providerId);
        if (!apiKey) { decryptFailures++; continue; } // a configuration problem, not the key's health

        try {
          if (options.acceptText && !emitted) {
            // The answer is held back until the guard passes, so a wrong answer is never shown.
            const held = await deps.callOnce({ target, apiKey, messages, signal });
            await report(claim.id, { status: 200, tokens: held.usage.totalTokens });
            if (!options.acceptText(held.text, messages)) {
              // Wrong language or broken text: try the next model. A refused request is kept aside.
              if (options.keepRejected?.(held.text)) kept = { ...held, target, keyId: claim.id, attempts };
              break;
            }
            guarded?.(held.text);
            return { ...held, target, keyId: claim.id, attempts };
          }
          const result = await deps.callOnce({ target, apiKey, messages, signal, onDelta: guarded });
          await report(claim.id, { status: 200, tokens: result.usage.totalTokens });
          return { ...result, target, keyId: claim.id, attempts };
        } catch (error) {
          if (signal.aborted) throw error;
          const verdict = classify(error);
          if (verdict.report) await report(claim.id, { status: verdict.status, retryAfterSec: verdict.retryAfterSec, error: verdict.detail });
          if (emitted) throw error; // text already reached the member: cannot switch models mid-answer
          if (verdict.outcome === "next-model") break;
        }
      }
      if (attempts >= limits.maxAttempts) break;
    }
    // Every model passed on the request: the honest refusal is the answer, not a general error.
    if (kept) { guarded?.(kept.text); return kept; }
    if (attempts > 0 && decryptFailures === attempts) throw new ChatError(503, "AI_NOT_CONFIGURED");
    throw new ChatError(attempts === 0 ? 503 : 502, attempts === 0 ? "AI_NO_KEY_AVAILABLE" : "AI_ALL_PROVIDERS_FAILED");
  };
}
