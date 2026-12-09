import { describe, expect, it } from "vitest";
import { estimateMediaCredits, isMediaKind } from "./cost";

describe("media cost", () => {
  it("validates kinds", () => {
    expect(isMediaKind("image.generate")).toBe(true);
    expect(isMediaKind("nope")).toBe(false);
  });

  it("scales with variants but caps at 4", () => {
    expect(estimateMediaCredits("image.generate", 1)).toBe(1_000);
    expect(estimateMediaCredits("image.generate", 10)).toBe(4_000);
  });
});
