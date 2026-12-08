import { describe, expect, it } from "vitest";
import { buildModelMessages, estimateTokens, makeTitle } from "./chatContext";

const newestFirst = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const index = n - i; // newest has the highest number
    return { actor: index % 2 === 1 ? "member" : "assistant", body: `message ${index}` };
  });

describe("buildModelMessages", () => {
  it("keeps the NEWEST messages when history is long (the old code kept the oldest 40)", () => {
    const result = buildModelMessages(newestFirst(100), { maxMessages: 40 });
    expect(result).toHaveLength(40);
    expect(result[result.length - 1].content).toBe("message 100");
    expect(result[0].content).toBe("message 61");
  });

  it("returns messages oldest first with correct roles", () => {
    const result = buildModelMessages(newestFirst(3));
    expect(result.map(m => m.content)).toEqual(["message 1", "message 2", "message 3"]);
    expect(result.map(m => m.role)).toEqual(["user", "assistant", "user"]);
  });

  it("puts the system prompt first and ignores admin/system rows", () => {
    const result = buildModelMessages([{ actor: "member", body: "hi" }, { actor: "admin", body: "note" }], { systemPrompt: "  Be brief.  " });
    expect(result).toEqual([{ role: "system", content: "Be brief." }, { role: "user", content: "hi" }]);
  });

  it("drops old messages when the token budget is small but always keeps the newest", () => {
    const big = "x".repeat(3500); // about 1000 tokens
    const recent = [{ actor: "member", body: "latest question" }, { actor: "assistant", body: big }, { actor: "member", body: big }];
    const result = buildModelMessages(recent, { maxInputTokens: 1100 });
    expect(result[result.length - 1].content).toBe("latest question");
    expect(result.length).toBe(2);
  });

  it("cuts a single oversized newest message instead of returning nothing", () => {
    const result = buildModelMessages([{ actor: "member", body: "y".repeat(100_000) }], { maxInputTokens: 100 });
    expect(result).toHaveLength(1);
    expect(result[0].content.length).toBeLessThanOrEqual(350);
  });

  it("estimates tokens and builds one-line titles", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcdefg")).toBe(2);
    expect(makeTitle("  hello\n\n  world  ")).toBe("hello world");
    expect(makeTitle("a".repeat(200)).length).toBe(60);
    expect(makeTitle("   ")).toBe("گفت‌وگوی جدید");
  });
});
