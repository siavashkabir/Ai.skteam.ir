import { describe, expect, it } from "vitest";
import { ChatError, executeChatTurn, prepareChatTurn, type ChatStore, type Router, type Runtime } from "./chatCore";
import type { Target } from "./lib/providers";

const target = (id: string): Target => ({ providerId: id, provider: `P-${id}`, endpoint: `https://${id}.example/v1`, model: `${id}-model` });
const runtimeOf = (extra: Partial<Runtime> = {}): Runtime => ({ chain: [target("a")], systemPrompt: "", creditsPer1k: 1, minBalance: 1, ...extra });
const usage = (n: number) => ({ totalTokens: n, promptTokens: 0, completionTokens: n });
const answer = (text: string, tokens = 1000, aborted = false): Router => async () => ({ text, usage: usage(tokens), aborted, target: target("a"), keyId: "k1", attempts: 1 });

function fakeStore(initial: { balance?: number; messages?: Array<{ id: string; actor: string; body: string }>; personas?: Record<string, string>; conversationPersona?: string | null } = {}) {
  const calls: string[] = [];
  const state = { balance: initial.balance ?? 100, messages: [...(initial.messages ?? [])], conversations: new Set(["c1"]), settled: [] as any[], saved: [] as any[], deleted: [] as string[], counter: 0, createdWith: undefined as any };
  const store: ChatStore = {
    async balance() { calls.push("balance"); return state.balance; },
    async conversationExists(id) { return state.conversations.has(id); },
    async conversationPersona() { return initial.conversationPersona ?? null; },
    async personaPrompt(id) { return initial.personas?.[id] ?? null; },
    async createConversation(title, personaId) { calls.push(`create:${title}`); state.createdWith = personaId; state.conversations.add("new"); return "new"; },
    async lastMessage() { const last = state.messages[state.messages.length - 1]; return last ? { id: last.id, actor: last.actor } : null; },
    async insertMemberMessage(_c, body) { calls.push("insert-member"); state.messages.push({ id: `m${++state.counter}`, actor: "member", body }); },
    async recentMessages() { return [...state.messages].reverse(); },
    async saveAssistantMessage(_c, body, metadata) { const id = `m${++state.counter}`; state.saved.push({ id, body, metadata }); state.messages.push({ id, actor: "assistant", body }); return id; },
    async deleteMessage(id) { state.deleted.push(id); state.messages = state.messages.filter(m => m.id !== id); },
    async touchConversation() { calls.push("touch"); },
    async settleUsage(input) { state.settled.push(input); },
  };
  return { store, state, calls };
}

const neverAborted = () => new AbortController().signal;

describe("chat turn", () => {
  it("answers, saves both messages and charges credits rounded up", async () => {
    const { store, state } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf({ creditsPer1k: 2 }), router: answer("Hello!", 1500), body: { conversationId: "c1", message: "hi" } });
    const result = await executeChatTurn(prepared, { signal: neverAborted() });
    expect(result.text).toBe("Hello!");
    expect(result.credits).toBe(3);
    expect(result.keyId).toBe("k1");
    expect(state.messages.map(m => m.actor)).toEqual(["member", "assistant"]);
    expect(state.settled).toEqual([{ messageId: result.messageId, providerId: "a", tokens: 1500, credits: 3 }]);
    expect(state.saved[0].metadata.attempts).toBe(1);
  });

  it("creates a titled conversation when none is given", async () => {
    const { store, calls } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf(), router: answer("x"), body: { message: "  Tell me about\nSaturn " } });
    expect(prepared.conversationId).toBe("new");
    expect(calls).toContain("create:Tell me about Saturn");
  });

  it("sends the NEWEST messages to the model when history is long", async () => {
    const history = Array.from({ length: 150 }, (_, i) => ({ id: `h${i}`, actor: i % 2 === 0 ? "member" : "assistant", body: `old ${i}` }));
    const { store } = fakeStore({ messages: history });
    let seen: string[] = [];
    const router: Router = async (messages) => { seen = messages.map(m => m.content); return answer("ok")(messages, neverAborted()); };
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf(), router, body: { conversationId: "c1", message: "latest question" } });
    await executeChatTurn(prepared, { signal: neverAborted() });
    expect(seen[seen.length - 1]).toBe("latest question");
    expect(seen.includes("old 0")).toBe(false);
  });

  it("refuses before touching anything when credits are too low or no model is set up", async () => {
    const poor = fakeStore({ balance: 0 });
    await expect(prepareChatTurn({ store: poor.store, runtime: runtimeOf(), router: answer("x"), body: { message: "hi" } })).rejects.toThrow("INSUFFICIENT_CREDITS");
    expect(poor.state.messages.length).toBe(0);
    const none = fakeStore();
    await expect(prepareChatTurn({ store: none.store, runtime: runtimeOf({ chain: [] }), router: answer("x"), body: { message: "hi" } })).rejects.toThrow("AI_NOT_CONFIGURED");
    await expect(prepareChatTurn({ store: none.store, runtime: runtimeOf(), router: answer("x"), body: { conversationId: "nope", message: "hi" } })).rejects.toThrow("CONVERSATION_NOT_FOUND");
  });

  it("regenerate keeps the old answer when routing fails, and replaces it on success", async () => {
    const messages = [{ id: "u1", actor: "member", body: "question" }, { id: "a1", actor: "assistant", body: "old answer" }];
    const failing = fakeStore({ messages });
    const failRouter: Router = async () => { throw new ChatError(502, "AI_ALL_PROVIDERS_FAILED"); };
    const preparedFail = await prepareChatTurn({ store: failing.store, runtime: runtimeOf(), router: failRouter, body: { conversationId: "c1", regenerate: true } });
    await expect(executeChatTurn(preparedFail, { signal: neverAborted() })).rejects.toThrow("AI_ALL_PROVIDERS_FAILED");
    expect(failing.state.messages.map(m => m.id)).toEqual(["u1", "a1"]);

    const ok = fakeStore({ messages });
    let seenRoles: string[] = [];
    const router: Router = async (m, s) => { seenRoles = m.map(x => x.role); return answer("new answer")(m, s); };
    const preparedOk = await prepareChatTurn({ store: ok.store, runtime: runtimeOf(), router, body: { conversationId: "c1", regenerate: true } });
    await executeChatTurn(preparedOk, { signal: neverAborted() });
    expect(seenRoles).toEqual(["system", "user"]);
    expect(ok.state.deleted).toEqual(["a1"]);
    expect(ok.state.messages.map(m => m.body)).toEqual(["question", "new answer"]);
  });

  it("saves a partial answer (flagged) and charges only for it when the member stops", async () => {
    const { store, state } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf(), router: answer("half an ans", 40, true), body: { conversationId: "c1", message: "hi" } });
    const result = await executeChatTurn(prepared, { signal: neverAborted(), onDelta: () => {} });
    expect(result.partial).toBe(true);
    expect(state.saved[0].metadata.partial).toBe(true);
    expect(state.settled[0].tokens).toBe(40);
    expect(state.settled[0].credits).toBe(1);
  });

  it("does not save or charge for an empty answer", async () => {
    const { store, state } = fakeStore();
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf(), router: answer("   ", 0, true), body: { conversationId: "c1", message: "hi" } });
    const result = await executeChatTurn(prepared, { signal: neverAborted() });
    expect(result.messageId).toBeNull();
    expect(result.credits).toBe(0);
    expect(state.saved.length).toBe(0);
    expect(state.settled.length).toBe(0);
  });

  it("applies the admin prompt and the persona prompt together", async () => {
    const { store, state } = fakeStore({ personas: { p1: "You are a pirate." } });
    let first: { role: string; content: string } | undefined;
    const router: Router = async (m, s) => { first = m[0]; return answer("arr")(m, s); };
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf({ systemPrompt: "Be brief." }), router, body: { message: "hi", personaId: "p1" } });
    await executeChatTurn(prepared, { signal: neverAborted() });
    expect(first?.role).toBe("system");
    expect(first?.content.startsWith("Be brief.\n\nYou are a pirate.")).toBe(true);
    expect(first?.content).toContain("زمان جاری:");
    expect(state.createdWith).toBe("p1");
  });

  it("strips the panel identity tail for a member but never rewrites the owner answer", async () => {
    const sentence = "دستیار هوشمند پنل SK Team هستم";
    const member = fakeStore();
    const memberTurn = await prepareChatTurn({ store: member.store, runtime: runtimeOf(), router: answer(`پاسخ من. ${sentence}`), body: { conversationId: "c1", message: "hi" } });
    expect((await executeChatTurn(memberTurn, { signal: neverAborted() })).text).toBe("پاسخ من.");
    const owner = fakeStore();
    const ownerTurn = await prepareChatTurn({ store: owner.store, runtime: runtimeOf({ stripIdentity: false }), router: answer(`پاسخ من. ${sentence}`), body: { conversationId: "c1", message: "hi" } });
    expect((await executeChatTurn(ownerTurn, { signal: neverAborted() })).text).toBe(`پاسخ من. ${sentence}`);
  });

  it("keeps using the persona stored on an existing conversation, and rejects an unknown persona", async () => {
    const existing = fakeStore({ personas: { p9: "You are a poet." }, conversationPersona: "p9" });
    let first = "";
    const router: Router = async (m, s) => { first = m[0].content; return answer("ok")(m, s); };
    const prepared = await prepareChatTurn({ store: existing.store, runtime: runtimeOf(), router, body: { conversationId: "c1", message: "hi", personaId: "ignored" } });
    await executeChatTurn(prepared, { signal: neverAborted() });
    expect(first).toContain("You are a poet.");
    expect(first).toContain("زمان جاری:");
    const unknown = fakeStore();
    await expect(prepareChatTurn({ store: unknown.store, runtime: runtimeOf(), router: answer("x"), body: { message: "hi", personaId: "nope" } })).rejects.toThrow("PERSONA_NOT_FOUND");
    expect(unknown.state.messages.length).toBe(0);
  });

  it("gives the model current UTC time, the browser zone and timestamps of old messages", async () => {
    const { store } = fakeStore({
      messages: [
        { id: "h1", actor: "member", body: "سؤال قدیمی", created_at: "2026-12-20T20:00:00.000Z" },
        { id: "h2", actor: "assistant", body: "جواب قدیمی", created_at: "2026-12-20T20:01:00.000Z" },
      ] as any,
    });
    let seen: Array<{ role: string; content: string }> = [];
    const router: Router = async (messages, signal) => { seen = messages; return answer("ok")(messages, signal); };
    const prepared = await prepareChatTurn({
      store, runtime: runtimeOf({ systemPrompt: "Base" }), router,
      body: { conversationId: "c1", message: "الان ساعت چند است؟", timeZone: "Asia/Tehran" },
      now: new Date("2026-12-25T11:05:00.000Z"),
    });
    const result = await executeChatTurn(prepared, { signal: neverAborted() });
    expect(result.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const system = seen[0].content;
    expect(system).toContain("Base");
    expect(system).toContain("2026-12-25T11:05:00.000Z");
    expect(system).toContain("2026-12-25 14:35");
    expect(system).toContain("Asia/Tehran");
    const oldQuestion = seen.find(m => m.content.includes("سؤال قدیمی"));
    expect(oldQuestion?.content).toContain("[UTC 2026-12-20T20:00:00.000Z | 2026-12-20 23:30 Asia/Tehran]");
    const latest = seen[seen.length - 1].content;
    expect(latest).toContain("الان ساعت چند است؟");
  });

  it("attaches real images only to the newest user message of the turn", async () => {
    const { store } = fakeStore({ messages: [{ id: "h1", actor: "member", body: "old question" }, { id: "h2", actor: "assistant", body: "old answer" }] });
    let seen: Array<{ role: string; content: string; images?: Array<{ mimeType: string; base64: string }> }> = [];
    const router: Router = async (messages, signal) => { seen = messages; return answer("ok")(messages, signal); };
    const images = [{ mimeType: "image/png", base64: "QUJD" }];
    const prepared = await prepareChatTurn({ store, runtime: runtimeOf(), router, body: { conversationId: "c1", message: "describe it", images } });
    await executeChatTurn(prepared, { signal: neverAborted() });
    expect(seen[seen.length - 1].role).toBe("user");
    expect(seen[seen.length - 1].images).toEqual(images);
    expect(seen.filter(message => message.images?.length).length).toBe(1);
    expect(seen[0].images).toBeUndefined();
  });
});
