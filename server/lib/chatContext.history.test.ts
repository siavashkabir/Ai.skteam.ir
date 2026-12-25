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

  it("drops an old broken answer so the next model does not copy its shape", () => {
    const broken = "لاز. رای: آخر، بیر:\nمن تو را امش و با دل با حرف ساده تا صدم.\nمیان شب هم بده — لوز:\nمگر بس.\nاین باری و «دیگر شعر نیست».";
    const built = buildModelMessages([
      { actor: "member", body: "سؤال تازه" },
      { actor: "assistant", body: broken },
      { actor: "member", body: "سؤال قبلی" },
    ]);
    expect(built).toEqual([
      { role: "user", content: "سؤال قبلی" },
      { role: "user", content: "سؤال تازه" },
    ]);
  });

  it("puts UTC and the user's local time next to each history message", () => {
    const built = buildModelMessages([
      { actor: "assistant", body: "answer", created_at: "2026-12-25T11:05:00.000Z" },
      { actor: "member", body: "question", created_at: "2026-12-24T21:30:00.000Z" },
    ], { timeZone: "Asia/Tehran" });
    expect(built).toEqual([
      { role: "user", content: "[UTC 2026-12-24T21:30:00.000Z | 2026-12-25 01:00 Asia/Tehran] question" },
      { role: "assistant", content: "[UTC 2026-12-25T11:05:00.000Z | 2026-12-25 14:35 Asia/Tehran] answer" },
    ]);
  });

  it("uses UTC when the zone is unknown and skips a broken timestamp", () => {
    const built = buildModelMessages([
      { actor: "member", body: "bad time", created_at: "not-a-date" },
    ], { timeZone: "Asia/Tehran" });
    expect(built).toEqual([{ role: "user", content: "bad time" }]);
    const utc = buildModelMessages([
      { actor: "member", body: "hello", created_at: "2026-12-25T11:05:00.000Z" },
    ], { timeZone: "Mars/Phobos" });
    expect(utc[0].content).toBe("[UTC 2026-12-25T11:05:00.000Z | 2026-12-25 11:05 UTC] hello");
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
