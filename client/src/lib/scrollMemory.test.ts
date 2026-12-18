import { describe, expect, it } from "vitest";
import {
  chatDraftKey, chatRoleOf, pageScrollKey, readChatDraft, readScrollTop, saveChatDraft, saveScrollTop,
} from "./scrollMemory";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
  };
}

describe("panel scroll memory", () => {
  it("keeps a separate scroll position for every view and every admin tab", () => {
    const storage = memoryStorage();
    saveScrollTop(storage, pageScrollKey("chat"), 120);
    saveScrollTop(storage, pageScrollKey("settings"), 640);
    saveScrollTop(storage, pageScrollKey("coding"), 320);
    saveScrollTop(storage, pageScrollKey("admin", "members"), 900);
    saveScrollTop(storage, pageScrollKey("admin", "catalog"), 410);
    expect(readScrollTop(storage, pageScrollKey("chat"))).toBe(120);
    expect(readScrollTop(storage, pageScrollKey("settings"))).toBe(640);
    expect(readScrollTop(storage, pageScrollKey("coding"))).toBe(320);
    expect(readScrollTop(storage, pageScrollKey("admin", "members"))).toBe(900);
    expect(readScrollTop(storage, pageScrollKey("admin", "catalog"))).toBe(410);
    expect(pageScrollKey("admin", "members")).toBe("sk-scroll:admin:members");
    expect(pageScrollKey("settings")).toBe("sk-scroll:settings");
    expect(readScrollTop(storage, pageScrollKey("inbox"))).toBe(0);
  });

  it("ignores bad, negative or crashing storage instead of jumping to the top wrongly", () => {
    const storage = memoryStorage();
    storage.setItem(pageScrollKey("chat"), "not-a-number");
    storage.setItem(pageScrollKey("settings"), "-40");
    expect(readScrollTop(storage, pageScrollKey("chat"))).toBe(0);
    expect(readScrollTop(storage, pageScrollKey("settings"))).toBe(0);
    const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    expect(() => saveScrollTop(broken, pageScrollKey("chat"), 50)).not.toThrow();
    expect(readScrollTop(broken, pageScrollKey("chat"))).toBe(0);
  });
});

describe("chat draft memory per role", () => {
  it("stores a separate unfinished draft for the owner, the admin and the member", () => {
    const storage = memoryStorage();
    expect(chatRoleOf(false, false)).toBe("member");
    expect(chatRoleOf(true, false)).toBe("admin");
    expect(chatRoleOf(true, true)).toBe("owner");
    saveChatDraft(storage, "owner", "متن مالک");
    saveChatDraft(storage, "admin", "متن مدیر");
    saveChatDraft(storage, "member", "متن عضو");
    expect(readChatDraft(storage, "owner")).toBe("متن مالک");
    expect(readChatDraft(storage, "admin")).toBe("متن مدیر");
    expect(readChatDraft(storage, "member")).toBe("متن عضو");
    expect(chatDraftKey("owner")).toBe("sk-chat-draft:owner");
    expect(readChatDraft(memoryStorage(), "member")).toBe("");
  });
});
