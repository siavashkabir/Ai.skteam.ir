import { describe, expect, it } from "vitest";
import { executeChatTurn, prepareChatTurn, type ChatStore, type Router, type Runtime } from "./chatCore";
import type { Target } from "./lib/providers";

const target = (id: string): Target => ({ providerId: id, provider: `P-${id}`, endpoint: `https://${id}.example/v1`, model: `${id}-model` });
const runtime: Runtime = { chain: [target("a")], systemPrompt: "", creditsPer1k: 1, minBalance: 1 };
const signal = () => new AbortController().signal;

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
    async recentMessages() { return [{ id: "u1", actor: "member", body: "hi" }]; },
    async saveAssistantMessage(_c, body) { saved.push(body); return "m1"; },
    async deleteMessage() { /* none */ },
    async touchConversation() { /* touch */ },
    async settleUsage(input) { settled.push(input); },
  };
  return { store, saved, settled };
}

const emptyRouter: Router = async () => ({
  text: "   ", usage: { totalTokens: 0, promptTokens: 0, completionTokens: 0 }, aborted: false,
  target: target("a"), keyId: "k1", attempts: 1,
});

describe("empty answer", () => {
  it("ends with EMPTY_ANSWER and saves nothing when the model says nothing", async () => {
    const { store, saved, settled } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime, router: emptyRouter, body: { conversationId: "c1", message: "hi" } });
    await expect(executeChatTurn(prepared, { signal: signal() })).rejects.toThrow("EMPTY_ANSWER");
    expect(saved).toEqual([]);
    expect(settled).toEqual([]);
  });

  it("stays silent when the member stopped it on purpose", async () => {
    const { store, saved } = fakeStore();
    const stopped: Router = async () => ({ text: "", usage: { totalTokens: 0, promptTokens: 0, completionTokens: 0 }, aborted: true, target: target("a"), keyId: "k1", attempts: 1 });
    const prepared = await prepareChatTurn({ store, runtime, router: stopped, body: { conversationId: "c1", message: "hi" } });
    const result = await executeChatTurn(prepared, { signal: signal() });
    expect(result.messageId).toBeNull();
    expect(saved).toEqual([]);
  });
});
