import { describe, expect, it } from "vitest";
import { resolveModelRate } from "./chatCore";

describe("resolveModelRate", () => {
  it("uses the model price when the admin set one", () => {
    expect(resolveModelRate({ "gpt-4o": 4 }, "gpt-4o", 1)).toBe(4);
  });

  it("falls back to the global rate when the model has no price", () => {
    expect(resolveModelRate({ "gpt-4o": 4 }, "small-model", 1)).toBe(1);
    expect(resolveModelRate(undefined, "any-model", 2)).toBe(2);
  });

  it("ignores a broken price and keeps the global rate", () => {
    expect(resolveModelRate({ broken: 0 }, "broken", 3)).toBe(3);
    expect(resolveModelRate({ broken: Number.NaN }, "broken", 3)).toBe(3);
  });
});
