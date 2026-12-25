import { describe, expect, it } from "vitest";
import { finishStream, repairEmptyAnswers, withReadState, type ChatRow } from "./chatTurn";

const row = (id: string, role: ChatRow["role"], text: string, extra: Partial<ChatRow> = {}): ChatRow => ({ id, role, text, ...extra });

describe("chat turn helpers", () => {
  it("marks a member message as read only when an answer follows it", () => {
    const rows = withReadState([row("u1", "user", "hi"), row("a1", "assistant", "hello"), row("u2", "user", "more")]);
    expect(rows.map(r => r.read)).toEqual([true, undefined, false]);
  });

  it("turns an old empty assistant row into an error with a retry", () => {
    const rows = repairEmptyAnswers([row("u1", "user", "hi"), row("a1", "assistant", "  ")]);
    expect(rows[1].role).toBe("error");
    expect(rows[1].retry).toBe(true);
    expect(rows[0].read).toBe(true);
  });

  it("keeps a finished answer and its real id", () => {
    const rows = finishStream([row("u1", "user", "hi"), row("a-1", "assistant", "answer")], "a-1", { messageId: "m9" });
    expect(rows[1]).toEqual({ id: "m9", role: "assistant", text: "answer" });
    expect(rows[0].read).toBe(true);
  });

  it("uses the server message time when the answer finishes", () => {
    const rows = finishStream([row("u1", "user", "hi"), row("a-1", "assistant", "answer", { createdAt: "2026-12-25T10:00:00.000Z" })], "a-1", { messageId: "m9", createdAt: "2026-12-25T10:00:05.000Z" });
    expect(rows[1].id).toBe("m9");
    expect(rows[1].createdAt).toBe("2026-12-25T10:00:05.000Z");
  });

  it("drops a half answer and shows only a clear error with a retry when the stream breaks", () => {
    const rows = finishStream([row("u1", "user", "hi"), row("a-1", "assistant", "half")], "a-1", { failed: true, errorText: "cut" });
    expect(rows.map(r => r.role)).toEqual(["user", "error"]);
    expect(rows[1]).toMatchObject({ text: "cut", retry: true });
    expect(rows[0].read).toBe(true);
  });

  it("drops an empty bubble and shows only the error", () => {
    const rows = finishStream([row("u1", "user", "hi"), row("a-1", "assistant", "")], "a-1", { failed: true, errorText: "no answer" });
    expect(rows.map(r => r.role)).toEqual(["user", "error"]);
    expect(rows[1]).toMatchObject({ text: "no answer", retry: true });
  });
});
