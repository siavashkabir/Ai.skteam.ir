import { ChatError, type Completed, type RouteAttempt, type Router } from "./chatCore";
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
 * Default budget. The chain is tried model after model; three keys per model keep the round-robin
 * useful, and the overall deadline (20 s) stops a slow chain far before the 6-attempt wall that
 * used to turn a normal answer into a 502.
 */
export const DEFAULT_LIMITS: RouterLimits = { maxAttempts: 18, maxKeysPerTarget: 3 };
/** How long one whole answer may take, across every model in the chain. */
export const DEFAULT_DEADLINE_MS = 20_000;
/** Owner chat: the head model gets a short try, then the next model answers fast. */
export const OWNER_CHAT_DEADLINE_MS = 60_000;
/** The first sentence is checked before anything is shown; this is the hard cap for "one sentence". */
const FIRST_CHECK_CHARS = 160;
/** A sentence ends at one of these, so the language of the first line can be judged early. */
const SENTENCE_END = /[.؟?!…\n]/;

/**
 * The guard on an answer. `partial` is true while only the first sentence is being checked: the
 * language can be judged there, but the broken-text rule needs the whole answer.
 */
export type RouterOptions = {
  acceptText?: (text: string, messages: ModelMessage[], partial: boolean) => boolean;
  /** A rejected answer that is still usable when no model passes the check (an honest refusal). */
  keepRejected?: (text: string) => boolean;
  /** True when this rejected answer is worth one more try with the same model (wrong language). */
  shouldRepair?: (text: string, messages: ModelMessage[]) => boolean;
  /** A short nudge for the same model: "answer in Persian only". */
  repairMessages?: (messages: ModelMessage[], failedText: string) => ModelMessage[] | null;
  /** One short line put before the repaired answer, so the member sees one single message. */
  repairPrefix?: string;
  /** Overall time budget for the whole turn. */
  deadlineMs?: number;
  /** On a rate-limited or dead key, skip the rest of this model and try the next model at once. */
  failFast?: boolean;
};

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

/** First sentence boundary in the buffer, or -1 when the sentence is not finished yet. */
function firstBoundary(text: string): number {
  const match = SENTENCE_END.exec(text);
  return match ? match.index + 1 : -1;
}

/** A signal that fires on the outer abort or when the remaining time runs out. */
function deadlineSignal(outer: AbortSignal, ms: number): { signal: AbortSignal; clear: () => void } {
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (outer.aborted) controller.abort();
  else outer.addEventListener("abort", stop, { once: true });
  const timer = setTimeout(stop, Math.max(ms, 0));
  return {
    signal: controller.signal,
    clear: () => { clearTimeout(timer); outer.removeEventListener("abort", stop); },
  };
}

/**
 * Builds the AI router for one fallback chain.
 *   models in order -> for each model: keys round-robin -> next model, until the budget or the
 *   deadline runs out.
 *
 * When a guard is set (`acceptText`) the answer is not held back as a whole any more: the first
 * sentence is checked, and the rest is streamed live. A rejected first sentence never reaches the
 * member, and the same model may get one nudge before the chain moves on.
 */
export function createRouter(deps: RouterDeps, chain: Target[], limits?: RouterLimits, options: RouterOptions = {}): Router {
  const budget: RouterLimits = limits ?? {
    maxAttempts: Math.max(1, chain.length) * DEFAULT_LIMITS.maxKeysPerTarget,
    maxKeysPerTarget: DEFAULT_LIMITS.maxKeysPerTarget,
  };
  return async (messages, signal, onDelta) => {
    if (chain.length === 0) throw new ChatError(503, "AI_NOT_CONFIGURED");
    let attempts = 0;
    let decryptFailures = 0;
    let emitted = false;
    const trail: RouteAttempt[] = [];
    const deadlineAt = Date.now() + (options.deadlineMs ?? DEFAULT_DEADLINE_MS);
    // The last rejected answer that is a real answer (an honest refusal): shown when nothing else passes.
    let kept: (Completed & { target: Target; keyId: string; attempts: number }) | null = null;
    const guarded = onDelta ? (text: string) => { if (!text) return; emitted = true; onDelta(text); } : undefined;
    const report = async (keyId: string, result: Parameters<RouterDeps["reportResult"]>[1]) => {
      try { await deps.reportResult(keyId, result); } catch { /* bookkeeping must never break an answer */ }
    };
    const note = (target: Target, status: number, code: string, startedAt: number) => {
      if (trail.length < 40) trail.push({ model: target.model, provider: target.provider, status, code, latencyMs: Date.now() - startedAt });
    };
    const timeout = () => new ChatError(504, "AI_TIMEOUT", { trail });

    /**
     * One model call with the first-sentence guard. Emits `prefix + text` when the guard passes.
     * Returns the completed answer, or the rejected text when the guard said no.
     */
    const callGuarded = async (target: Target, apiKey: string, input: ModelMessage[], attemptSignal: AbortSignal, prefix = ""): Promise<{ result: Completed } | { rejected: Completed }> => {
      let buffer = "";
      let released = false;
      let earlyFail = false;
      const push = (chunk: string) => {
        if (!chunk) return;
        if (released) { buffer += chunk; guarded?.(chunk); return; }
        if (earlyFail) { buffer += chunk; return; }
        buffer += chunk;
        const boundary = firstBoundary(buffer);
        if (boundary < 0 && buffer.length < FIRST_CHECK_CHARS) return;
        const head = boundary > 0 ? buffer.slice(0, boundary) : buffer;
        if (options.acceptText?.(head, input, true) !== false) {
          released = true;
          guarded?.(`${prefix}${buffer}`);
          return;
        }
        earlyFail = true;
      };
      const result = await deps.callOnce({ target, apiKey, messages: input, signal: attemptSignal, onDelta: push });
      if (earlyFail) return { rejected: result };
      if (!released) {
        if (options.acceptText?.(result.text, input, false) === false) return { rejected: result };
        guarded?.(`${prefix}${result.text}`);
        return { result };
      }
      // A provider that streams nothing (or more text after the last chunk) is handled here.
      const tail = result.text.startsWith(buffer) ? result.text.slice(buffer.length) : "";
      if (tail) guarded?.(tail);
      return { result };
    };

    for (const target of chain) {
      if (Date.now() >= deadlineAt) throw timeout();
      const excluded: string[] = [];
      let keysTried = 0;
      let repaired = false;
      while (keysTried < budget.maxKeysPerTarget && attempts < budget.maxAttempts) {
        if (signal.aborted) throw new ChatError(499, "REQUEST_ABORTED");
        if (Date.now() >= deadlineAt) throw timeout();
        const claim = await deps.claimKey(target.providerId, excluded);
        if (!claim) break; // no healthy key left for this provider: next model
        excluded.push(claim.id);
        keysTried++;
        attempts++;
        const apiKey = await deps.decrypt(claim, target.providerId);
        if (!apiKey) { decryptFailures++; continue; } // a configuration problem, not the key's health

        const startedAt = Date.now();
        const timer = deadlineSignal(signal, deadlineAt - startedAt);
        try {
          if (options.acceptText) {
            const first = await callGuarded(target, apiKey, messages, timer.signal);
            if ("result" in first) {
              await report(claim.id, { status: 200, tokens: first.result.usage.totalTokens });
              note(target, 200, "OK", startedAt);
              return { ...first.result, target, keyId: claim.id, attempts, trail };
            }
            await report(claim.id, { status: 200, tokens: first.rejected.usage.totalTokens });
            // Wrong language: the same model gets one clear nudge, and the member sees one message.
            if (!repaired && !emitted && options.shouldRepair?.(first.rejected.text, messages)) {
              repaired = true;
              const repairInput = options.repairMessages?.(messages, first.rejected.text) ?? null;
              if (repairInput) {
                const second = await callGuarded(target, apiKey, repairInput, timer.signal, options.repairPrefix ?? "");
                if ("result" in second) {
                  await report(claim.id, { status: 200, tokens: second.result.usage.totalTokens });
                  note(target, 200, "OK_AFTER_REPAIR", startedAt);
                  return { ...second.result, target, keyId: claim.id, attempts, trail };
                }
                note(target, 0, "LANGUAGE_REPAIR_FAILED", startedAt);
              }
            }
            // Wrong language or broken text: try the next model. A refused request is kept aside.
            note(target, 0, "ANSWER_REJECTED", startedAt);
            if (options.keepRejected?.(first.rejected.text)) kept = { ...first.rejected, target, keyId: claim.id, attempts };
            break;
          }
          const result = await deps.callOnce({ target, apiKey, messages, signal: timer.signal, onDelta: guarded });
          await report(claim.id, { status: 200, tokens: result.usage.totalTokens });
          note(target, 200, "OK", startedAt);
          return { ...result, target, keyId: claim.id, attempts, trail };
        } catch (error) {
          if (signal.aborted) throw error;
          if (Date.now() >= deadlineAt) throw timeout();
          const verdict = classify(error);
          if (verdict.report) await report(claim.id, { status: verdict.status, retryAfterSec: verdict.retryAfterSec, error: verdict.detail });
          note(target, verdict.status, error instanceof ChatError ? error.code : error instanceof Error ? error.message.slice(0, 60) : "PROVIDER_ERROR", startedAt);
          if (emitted) throw error; // text already reached the member: cannot switch models mid-answer
          if (verdict.outcome === "next-model" || options.failFast) break;
        } finally {
          timer.clear();
        }
      }
      if (attempts >= budget.maxAttempts) break;
    }
    // Every model passed on the request: the honest refusal is the answer, not a general error.
    if (kept) { guarded?.(kept.text); return { ...kept, trail }; }
    if (Date.now() >= deadlineAt) throw timeout();
    if (attempts > 0 && decryptFailures === attempts) throw new ChatError(503, "AI_NOT_CONFIGURED");
    throw new ChatError(attempts === 0 ? 503 : 502, attempts === 0 ? "AI_NO_KEY_AVAILABLE" : "AI_ALL_PROVIDERS_FAILED", { trail });
  };
}
