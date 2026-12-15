import { describe, expect, it } from "vitest";
import { isNearBottom, needsScrollIntoView } from "./scroll";

describe("chat auto scroll", () => {
  it("follows the end when the reader is at the bottom", () => {
    expect(isNearBottom({ scrollTop: 920, scrollHeight: 1500, clientHeight: 580 })).toBe(true);
    expect(isNearBottom({ scrollTop: 1000, scrollHeight: 1500, clientHeight: 500 })).toBe(true);
  });

  it("keeps the place when the reader went up", () => {
    expect(isNearBottom({ scrollTop: 200, scrollHeight: 1500, clientHeight: 500 })).toBe(false);
  });
});

describe("quota card scroll", () => {
  it("scrolls only when the card is partly outside the window", () => {
    expect(needsScrollIntoView({ top: 100, bottom: 380 }, 800)).toBe(false);
    expect(needsScrollIntoView({ top: -20, bottom: 260 }, 800)).toBe(true);
    expect(needsScrollIntoView({ top: 600, bottom: 900 }, 800)).toBe(true);
  });
});
