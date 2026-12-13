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
    async recentMessages() { return [{ id: "u1", actor: "member", body: "دربارهٔ خواب بنویس" }]; },
    async saveAssistantMessage(_c, body) { saved.push(body); return "m1"; },
    async deleteMessage() { /* none */ },
    async touchConversation() { /* touch */ },
    async settleUsage(input) { settled.push(input); },
  };
  return { store, saved, settled };
}

const broken: Router = async () => ({
  text: "لاز. رای: آخر، بیر:\nمن تو را امش و با دل با حرف ساده تا صدم.\nمیان شب هم بده — لوز:\nمگر بس.\nاین باری و «دیگر شعر نیست».",
  usage: { totalTokens: 40, promptTokens: 10, completionTokens: 30 }, aborted: false,
  target: target("a"), keyId: "k1", attempts: 1,
});

describe("broken answer", () => {
  it("ends with BROKEN_ANSWER, saves nothing and charges nothing", async () => {
    const { store, saved, settled } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime, router: broken, body: { conversationId: "c1", message: "دربارهٔ خواب بنویس" } });
    await expect(executeChatTurn(prepared, { signal: signal() })).rejects.toThrow("BROKEN_ANSWER");
    expect(saved).toEqual([]);
    expect(settled).toEqual([]);
  });

  it("keeps a broken answer when the member stopped it on purpose", async () => {
    const { store, saved } = fakeStore();
    const stopped: Router = async () => ({
      text: "لاز. رای: آخر، بیر:\nمگر بس.",
      usage: { totalTokens: 8, promptTokens: 4, completionTokens: 4 }, aborted: true,
      target: target("a"), keyId: "k1", attempts: 1,
    });
    const prepared = await prepareChatTurn({ store, runtime, router: stopped, body: { conversationId: "c1", message: "hi" } });
    const result = await executeChatTurn(prepared, { signal: signal() });
    expect(result.messageId).toBe("m1");
    expect(saved.length).toBe(1);
  });
});
