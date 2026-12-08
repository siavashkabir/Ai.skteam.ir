import { describe, expect, it } from "vitest";
import { canStartChat, resolveUsage, tokensToCredits } from "./billing";

describe("billing", () => {
  it("rounds credits up and never charges for zero usage", () => {
    expect(tokensToCredits(1, 1)).toBe(1);
    expect(tokensToCredits(1000, 1)).toBe(1);
    expect(tokensToCredits(1001, 1)).toBe(2);
    expect(tokensToCredits(2500, 2)).toBe(5);
    expect(tokensToCredits(0, 5)).toBe(0);
    expect(tokensToCredits(-5, 5)).toBe(0);
    expect(tokensToCredits(500, 0)).toBe(0);
    expect(tokensToCredits(Number.NaN, 1)).toBe(0);
  });
  it("blocks chat below the minimum balance", () => {
    expect(canStartChat(0, 1)).toBe(false);
    expect(canStartChat(1, 1)).toBe(true);
    expect(canStartChat(-10, 1)).toBe(false);
    expect(canStartChat(Number.NaN, 1)).toBe(false);
  });
  it("uses provider usage when reported, otherwise estimates", () => {
    expect(resolveUsage({ total_tokens: 120, prompt_tokens: 100, completion_tokens: 20 }, { promptText: "", completionText: "" })).toEqual({ totalTokens: 120, promptTokens: 100, completionTokens: 20 });
    const estimated = resolveUsage(undefined, { promptText: "a".repeat(35), completionText: "b".repeat(70) });
    expect(estimated).toEqual({ totalTokens: 30, promptTokens: 10, completionTokens: 20 });
  });
});
