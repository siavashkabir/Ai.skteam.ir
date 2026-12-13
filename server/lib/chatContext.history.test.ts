import { describe, expect, it } from "vitest";
import { buildModelMessages, stripMemberPrefix } from "./chatContext";

describe("model history", () => {
  it("sends only member and assistant rows, newest last, without repeating text", () => {
    const messages = buildModelMessages([
      { actor: "assistant", body: "answer 2" },
      { actor: "system", body: "internal note" },
      { actor: "admin", body: "admin note" },
      { actor: "member", body: "question" },
    ]);
    expect(messages).toEqual([
      { role: "user", content: "question" },
      { role: "assistant", content: "answer 2" },
    ]);
  });

  it("removes the old [کاربر] prefix from stored member text", () => {
    expect(stripMemberPrefix("[کاربر] سلام")).toBe("سلام");
    expect(stripMemberPrefix("  [کاربر]  چه خبر؟")).toBe("چه خبر؟");
    expect(stripMemberPrefix("سلام")).toBe("سلام");
    const built = buildModelMessages([{ actor: "member", body: "[کاربر] سلام" }]);
    expect(built).toEqual([{ role: "user", content: "سلام" }]);
  });

  it("skips empty rows instead of sending blank turns", () => {
    const built = buildModelMessages([
      { actor: "assistant", body: "real answer" },
      { actor: "assistant", body: "   " },
      { actor: "member", body: "" },
    ]);
    expect(built).toEqual([{ role: "assistant", content: "real answer" }]);
  });
});
