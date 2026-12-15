import { describe, expect, it } from "vitest";
import { MAX_STEP, nextStep, splitStep, takeChars } from "./typewriter";

describe("typewriter", () => {
  it("adds a few characters per tick and never more than the cap", () => {
    expect(nextStep(1, false)).toBe(1);
    expect(nextStep(60, false)).toBeLessThanOrEqual(MAX_STEP);
    expect(nextStep(60, false)).toBeGreaterThan(0);
  });

  it("shows everything at once when motion is reduced", () => {
    expect(nextStep(120, true)).toBe(120);
  });

  it("splits the queue by whole characters, so the rest never loses a letter", () => {
    const { step, rest } = splitStep("سلام دنیا", 3);
    expect(step).toBe("سلا");
    expect(rest).toBe("م دنیا");
    const emoji = splitStep("😀😀😀", 1);
    expect(emoji.step).toBe("😀");
    expect(emoji.rest).toBe("😀😀");
  });

  it("takes whole characters, not half a surrogate pair", () => {
    expect(takeChars("سلام", 2)).toBe("سل");
    expect(takeChars("😀😀", 1)).toBe("😀");
    expect(takeChars("abc", 0)).toBe("");
  });
});
