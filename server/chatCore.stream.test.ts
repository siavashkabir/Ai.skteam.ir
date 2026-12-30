import { describe, expect, it } from "vitest";
import { ChatError, prepareChatTurn, streamChatTurn, type ChatStore, type Router, type Runtime } from "./chatCore";
import { createRouter, type RouterDeps } from "./router";
import type { Target } from "./lib/providers";

const target = (id: string): Target => ({ providerId: id, provider: `P-${id}`, endpoint: `https://${id}.example/v1`, model: `${id}-model` });
const runtime: Runtime = { chain: [target("a"), target("b")], systemPrompt: "", creditsPer1k: 1, minBalance: 1 };
const signal = () => new AbortController().signal;
const usage = (tokens: number) => ({ totalTokens: tokens, promptTokens: 1, completionTokens: tokens - 1 });

function fakeStore() {
  const saved: string[] = [];
  const settled: unknown[] = [];
  const store: ChatStore = {
    async balance() { return 100; },
    async conversationExists() { return true; },
    async conversationPersona() { return null; },
    async personaPrompt() { return null; },
    async createConversation() { return "c1"; },
    async lastMessage() { return null; },
    async insertMemberMessage() { /* stored */ },
    async recentMessages() { return [{ id: "u1", actor: "member", body: "فقط بنویس: یک" }]; },
    async saveAssistantMessage(_c, body) { saved.push(body); return "m1"; },
    async deleteMessage() { /* none */ },
    async touchConversation() { /* touch */ },
    async settleUsage(input) { settled.push(input); },
  };
  return { store, saved, settled };
}

const answer = (text: string, aborted = false): Router => async () => ({
  text, usage: usage(20), aborted, target: target("a"), keyId: "k1", attempts: 1,
});

function sink() {
  const events: Array<{ event: string; data: any }> = [];
  return { events, send: (event: string, data: unknown) => { events.push({ event, data }); } };
}

const preparedWith = async (router: Router, store: ChatStore) =>
  prepareChatTurn({ store, runtime, router, body: { conversationId: "c1", message: "فقط بنویس: یک" } });

describe("chat stream", () => {
  it("sends one complete answer, then done, for a short request", async () => {
    const { store, saved } = fakeStore();
    const out = sink();
    await streamChatTurn(await preparedWith(answer("یک"), store), { signal: signal(), send: out.send });
    expect(out.events.map(e => e.event)).toEqual(["start", "delta", "done"]);
    expect(out.events[1].data).toEqual({ text: "یک" });
    expect(out.events[2].data).toMatchObject({ conversationId: "c1", messageId: "m1", tokens: 20 });
    expect(typeof out.events[2].data.createdAt).toBe("string");
    expect(saved).toEqual(["یک"]);
  });

  it("sends no half answer and a clear error when the provider cuts the stream", async () => {
    const { store, saved, settled } = fakeStore();
    const out = sink();
    const cut: Router = async () => { throw new ChatError(502, "AI_STREAM_FAILED"); };
    await streamChatTurn(await preparedWith(cut, store), { signal: signal(), send: out.send });
    expect(out.events.map(e => e.event)).toEqual(["start", "error"]);
    expect(out.events[1].data).toEqual({ error: "AI_STREAM_FAILED" });
    expect(saved).toEqual([]);
    expect(settled).toEqual([]);
  });

  it("still delivers a whole answer when the first model breaks mid-answer", async () => {
    const { store, saved } = fakeStore();
    const out = sink();
    const tried: string[] = [];
    const deps: RouterDeps = {
      async claimKey(providerId) {
        // One key per provider, so the chain moves on to the next model after the cut stream.
        if (tried.includes(providerId)) return null;
        tried.push(providerId);
        return { id: `k-${providerId}`, ciphertext: "c", keyVersion: 1, label: "k" };
      },
      async reportResult() { /* bookkeeping */ },
      async decrypt() { return "sk-test"; },
      async callOnce({ target: t, onDelta }) {
        if (t.providerId === "a") { onDelta?.("نیمه"); throw new ChatError(502, "AI_STREAM_FAILED"); }
        return { text: "پاسخ کامل و سالم است.", usage: usage(30), aborted: false };
      },
    };
    const router = createRouter(deps, runtime.chain, undefined, { acceptText: () => true });
    await streamChatTurn(await preparedWith(router, store), { signal: signal(), send: out.send });
    expect(out.events.map(e => e.event)).toEqual(["start", "delta", "done"]);
    expect(out.events[1].data).toEqual({ text: "پاسخ کامل و سالم است." });
    expect(saved).toEqual(["پاسخ کامل و سالم است."]);
    expect(tried).toEqual(["a", "b"]); // the cut stream did not reach the member
  });

  it("cleans the live rejected samples (Latin glued to Persian, stray Chinese) before streaming and saving", async () => {
    const { store, saved } = fakeStore();
    const out = sink();
    const raw = "جانم، نگiran و جونتdataم خوبند و دور و برت بگردم کهماش، جانِdelta.";
    const cleaned = "جانم، نگ و جونتم خوبند و دور و برت بگردم کهماش، جان.";
    const router: Router = async (_messages, _signal, onDelta) => {
      onDelta?.("جانم، نگiran و جونت");
      onDelta?.("dataم خوبند و دور و برت بگردم کهماش، جانِdelta.");
      return { text: raw, usage: usage(20), aborted: false, target: target("a"), keyId: "k1", attempts: 1 };
    };
    await streamChatTurn(await preparedWith(router, store), { signal: signal(), send: out.send });
    expect(out.events.map(e => e.event)).toEqual(["start", "delta", "delta", "done"]);
    const streamed = out.events.filter(e => e.event === "delta").map(e => e.data.text).join("");
    expect(streamed).toBe(cleaned);
    expect(streamed).not.toMatch(/[A-Za-z]/);
    expect(streamed).not.toContain("data");
    expect(streamed).not.toContain("delta");
    expect(streamed).not.toContain("iran");
    expect(saved).toEqual([cleaned]);
  });

  it("rejects a mixed broken answer: error only, nothing saved, nothing charged", async () => {
    const { store, saved, settled } = fakeStore();
    const out = sink();
    const mixed: Router = async () => ({
      text: "یکی از ميزات پنل SK Team، همگی از مسئله‌های مربی و حرفه‌ای را ارائه می‌دهیم و برای هر عضو یک مسیر روشن می‌سازیم. The panel language is fixed and every answer must stay in this language.",
      usage: usage(40), aborted: false, target: target("a"), keyId: "k1", attempts: 1,
    });
    await streamChatTurn(await preparedWith(mixed, store), { signal: signal(), send: out.send });
    expect(out.events.map(e => e.event)).toEqual(["start", "error"]);
    expect(out.events[1].data).toEqual({ error: "BROKEN_ANSWER" });
    expect(saved).toEqual([]);
    expect(settled).toEqual([]);
  });
});
