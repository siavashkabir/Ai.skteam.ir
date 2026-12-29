import { buildModelMessages, makeTitle, type ModelImage, type ModelMessage } from "./lib/chatContext";
import { currentTimeBlock, normalizeTimeZone } from "./lib/chatTime";
import { canStartChat, tokensToCredits, type UsageNumbers } from "./lib/billing";
import type { Target } from "./lib/providers";
import { modelFingerprint } from "./lib/fingerprint";
import { stripIdentityTail } from "./lib/prompts";
import { isBrokenAnswer, BROKEN_ANSWER_CODE } from "./lib/answerQuality";
import { ReplyScriptFilter, stripStrayScripts } from "./lib/replyScripts";

/** Plain error with an HTTP status and a stable code (turned into JSON by the app's error handler). */
export class ChatError extends Error {
  /** `extra` travels to the admin log (for example the router trail). It never names a model to a member. */
  constructor(public status: number, public code: string, public extra?: Record<string, unknown>) { super(code); }
}

export type Completed = { text: string; usage: UsageNumbers; aborted: boolean };
/** One attempt of the router: which model was tried, what came back and how long it took. */
export type RouteAttempt = { model: string; provider: string; status: number; code: string; latencyMs: number };
/** Result of the AI router: the answer plus which model/key produced it. */
export type Routed = Completed & { target: Target; keyId: string | null; attempts: number; trail?: RouteAttempt[] };
/** Sends the conversation to the best available model (key rotation and fallback happen inside). */
export type Router = (messages: ModelMessage[], signal: AbortSignal, onDelta?: (text: string) => void) => Promise<Routed>;

/** Everything the chat flow needs from the database, so it can be tested without one. */
export interface ChatStore {
  balance(): Promise<number>;
  conversationExists(id: string): Promise<boolean>;
  conversationPersona(conversationId: string): Promise<string | null>;
  personaPrompt(personaId: string): Promise<string | null>;
  createConversation(title: string, personaId?: string | null): Promise<string>;
  lastMessage(conversationId: string): Promise<{ id: string; actor: string } | null>;
  insertMemberMessage(conversationId: string, body: string): Promise<void>;
  recentMessages(conversationId: string, limit: number): Promise<{ id: string; actor: string; body: string; created_at?: string }[]>;
  saveAssistantMessage(conversationId: string, body: string, metadata: Record<string, unknown>): Promise<string>;
  deleteMessage(id: string): Promise<void>;
  touchConversation(id: string): Promise<void>;
  settleUsage(input: { messageId: string; providerId: string; tokens: number; credits: number }): Promise<void>;
}

export type Tuning = { temperature: number; topP: number; maxTokens: number; firstByteTimeoutMs?: number; totalTimeoutMs?: number };
export type Runtime = { chain: Target[]; systemPrompt: string; creditsPer1k: number; minBalance: number; tuning?: Tuning; /** Per-model credit rate (per 1000 tokens). Falls back to creditsPer1k. */ modelCredits?: Record<string, number>; /** Panel language choice: "fa", "en", "tr" or "user-language". */ languagePolicy?: string; /** The admin's topic level. "free" means the panel adds no rule of its own. */ openness?: string; /** The owner's stable chat choice; a temporary chain head must not look like a model change. */ panelModel?: string; /** False on the owner path: the answer is never rewritten to the panel identity sentence. */ stripIdentity?: boolean };
/** The credit rate for this model: its own price when set, otherwise the global rate. */
export function resolveModelRate(modelCredits: Record<string, number> | undefined, model: string, fallback: number): number {
  const own = modelCredits?.[model];
  return typeof own === "number" && Number.isFinite(own) && own > 0 ? own : fallback;
}

export type ChatInput = { conversationId?: string; message?: string; regenerate?: boolean; personaId?: string; images?: ModelImage[]; timeZone?: string };
export type ChatResult = {
  conversationId: string; messageId: string | null; text: string; tokens: number; partial: boolean;
  usage: UsageNumbers; credits: number; provider: string; model: string; keyId: string | null; attempts: number;
  /** Every model that was tried, in order. The admin panel shows it; a member never sees it. */
  trail: RouteAttempt[]; latencyMs: number; createdAt: string;
};

export type Prepared = {
  conversationId: string;
  messages: ModelMessage[];
  replacedMessageId: string | null;
  store: ChatStore;
  runtime: Runtime;
  router: Router;
};

/** Checks, conversation setup and history. Any error here happens BEFORE anything is streamed. */
export async function prepareChatTurn(input: { store: ChatStore; runtime: Runtime; router: Router; body: ChatInput; bypassBilling?: boolean; now?: Date }): Promise<Prepared> {
  const { store, runtime, body } = input;
  if (runtime.chain.length === 0) throw new ChatError(503, "AI_NOT_CONFIGURED");
  if (!input.bypassBilling && !canStartChat(await store.balance(), runtime.minBalance)) throw new ChatError(402, "INSUFFICIENT_CREDITS");

  let conversationId = body.conversationId;
  let personaId: string | null = null;
  if (conversationId) {
    if (!(await store.conversationExists(conversationId))) throw new ChatError(404, "CONVERSATION_NOT_FOUND");
    personaId = await store.conversationPersona(conversationId);
  } else {
    if (body.regenerate) throw new ChatError(400, "INVALID_CONVERSATION");
    personaId = body.personaId ?? null;
  }
  const personaText = personaId ? await store.personaPrompt(personaId) : null;
  if (!conversationId) {
    if (personaId && !personaText) throw new ChatError(404, "PERSONA_NOT_FOUND");
    conversationId = await store.createConversation(makeTitle(body.message ?? ""), personaId);
  }

  let replacedMessageId: string | null = null;
  if (body.regenerate) {
    // The previous answer is only removed after the new one has been saved.
    const last = await store.lastMessage(conversationId);
    if (last?.actor === "assistant") replacedMessageId = last.id;
  } else {
    await store.insertMemberMessage(conversationId, body.message ?? "");
  }
  const recent = (await store.recentMessages(conversationId, 61)).filter(row => row.id !== replacedMessageId);
  const timeZone = normalizeTimeZone(body.timeZone);
  const now = input.now ?? new Date();
  const systemPrompt = [runtime.systemPrompt, personaText, currentTimeBlock(now, timeZone)].map(part => part?.trim()).filter(Boolean).join("\n\n");
  const messages = buildModelMessages(recent, { systemPrompt, timeZone });
  if (!messages.some(m => m.role === "user")) throw new ChatError(400, "NOTHING_TO_ANSWER");
  // Real image attachments belong to the newest user message of this turn only.
  if (body.images?.length) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "user") {
        messages[index] = { ...messages[index], images: body.images };
        break;
      }
    }
  }
  return { conversationId, messages, replacedMessageId, store, runtime, router: input.router };
}

/** Routes the request, saves the answer, and charges the member. */
export async function executeChatTurn(prepared: Prepared, options: { signal: AbortSignal; onDelta?: (text: string) => void }): Promise<ChatResult> {
  const { store, runtime, conversationId, messages } = prepared;
  const startedAt = Date.now();
  const routed = await prepared.router(messages, options.signal, options.onDelta);
  const latencyMs = Date.now() - startedAt;
  const rate = resolveModelRate(runtime.modelCredits, routed.target.model, runtime.creditsPer1k);
  const credits = tokensToCredits(routed.usage.totalTokens, rate);
  // A model may repeat the identity sentence at the end of an answer. The saved answer never has it.
  // A stray Chinese word or two from the model is not part of the answer either.
  const cleaned = stripStrayScripts(routed.text);
  const answer = runtime.stripIdentity === false ? cleaned : stripIdentityTail(cleaned);
  // Nothing to say and the member did not stop: this is a failure, not a silent empty answer.
  // The client must see a clear error and offer a retry, and no empty row may be saved.
  if (!answer.trim() && !routed.aborted) throw new ChatError(502, "EMPTY_ANSWER");
  // Broken prose (word fragments, one word per line, no sentence) is a failure, not an answer:
  // nothing is stored, nothing is charged, and the member gets an error with a retry.
  // The owner's free path has no answer guard at all.
  if (runtime.openness !== "free" && !routed.aborted && isBrokenAnswer(answer)) throw new ChatError(502, BROKEN_ANSWER_CODE);

  let messageId: string | null = null;
  let createdAt = new Date().toISOString();
  if (answer.trim()) {
    // `panel` is the default model the panel would pick now. The answer itself may come from a
    // substitute model after a failure; only a real default change must warn the member.
    const panelModel = runtime.panelModel ?? runtime.chain[0]?.model;
    messageId = await store.saveAssistantMessage(conversationId, answer, {
      model: routed.target.model, provider: routed.target.provider, tokens: routed.usage.totalTokens,
      partial: routed.aborted, attempts: routed.attempts, latencyMs,
      trail: routed.trail ?? [],
      panel: panelModel ? modelFingerprint(panelModel) : null,
    });
    createdAt = new Date().toISOString();
    if (prepared.replacedMessageId) await store.deleteMessage(prepared.replacedMessageId);
    await store.touchConversation(conversationId);
    await store.settleUsage({ messageId, providerId: routed.target.providerId, tokens: routed.usage.totalTokens, credits });
  }
  return {
    conversationId, messageId, text: answer, tokens: routed.usage.totalTokens, partial: routed.aborted,
    usage: routed.usage, credits: messageId ? credits : 0, provider: routed.target.provider, model: routed.target.model, keyId: routed.keyId, attempts: routed.attempts,
    trail: routed.trail ?? [], latencyMs, createdAt,
  };
}

/**
 * One chat turn on the wire: start, then live deltas, then done.
 *
 * The router holds back only the first sentence (language and quality), so the rest reaches the
 * member while the model writes. A provider that cuts the stream before the first sentence still
 * lets the next model answer. A failed turn sends only a clear `error` code.
 */
export async function streamChatTurn(prepared: Prepared, options: {
  signal: AbortSignal;
  send: (event: string, data: unknown) => void;
  onSettled?: (result: ChatResult) => void;
  onFailed?: (code: string, extra?: Record<string, unknown>) => void;
}): Promise<void> {
  options.send("start", { conversationId: prepared.conversationId });
  let sent = false;
  try {
    const scripts = new ReplyScriptFilter();
    const result = await executeChatTurn(prepared, {
      signal: options.signal,
      onDelta: text => {
        const visible = scripts.push(text);
        if (!visible) return;
        sent = true;
        options.send("delta", { text: visible });
      },
    });
    if (result.text.trim() && !sent) options.send("delta", { text: result.text });
    options.send("done", { conversationId: result.conversationId, messageId: result.messageId, tokens: result.tokens, createdAt: result.createdAt });
    options.onSettled?.(result);
  } catch (error) {
    const code = error instanceof ChatError ? error.code : "AI_REQUEST_FAILED";
    options.send("error", { error: code });
    options.onFailed?.(code, error instanceof ChatError ? error.extra : undefined);
  }
}
