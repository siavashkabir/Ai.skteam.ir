import { describe, expect, it, vi } from "vitest";
import {
  prepareChatTurn,
  type ChatStore,
  type Router,
  type Runtime,
} from "./chatCore";

function store(balance: number): ChatStore {
  return {
    balance: vi.fn(async () => balance),
    conversationExists: vi.fn(async () => false),
    conversationPersona: vi.fn(async () => null),
    personaPrompt: vi.fn(async () => null),
    createConversation: vi.fn(async () => "conversation-1"),
    lastMessage: vi.fn(async () => null),
    insertMemberMessage: vi.fn(async () => undefined),
    recentMessages: vi.fn(async () => [
      { id: "message-1", actor: "member", body: "سلام" },
    ]),
    saveAssistantMessage: vi.fn(async () => "assistant-1"),
    deleteMessage: vi.fn(async () => undefined),
    touchConversation: vi.fn(async () => undefined),
    settleUsage: vi.fn(async () => undefined),
  };
}

const runtime: Runtime = {
  chain: [
    {
      providerId: "provider-1",
      provider: "test",
      endpoint: "https://example.com/v1",
      model: "test-model",
    },
  ],
  systemPrompt: "",
  creditsPer1k: 1,
  minBalance: 10,
};

const router = vi.fn() as unknown as Router;

describe("super_admin billing bypass", () => {
  it("rejects a regular member with insufficient balance", async () => {
    await expect(
      prepareChatTurn({
        store: store(0),
        runtime,
        router,
        body: { message: "سلام" },
      }),
    ).rejects.toMatchObject({ code: "INSUFFICIENT_CREDITS" });
  });

  it("allows a super admin through billing guard", async () => {
    const result = await prepareChatTurn({
      store: store(0),
      runtime,
      router,
      bypassBilling: true,
      body: { message: "سلام" },
    });

    expect(result.conversationId).toBe("conversation-1");
  });
});
