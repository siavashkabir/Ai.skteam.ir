import { describe, expect, it } from "vitest";
import { ERROR_CODES, matchErrorCodes } from "./searchRoutes";

describe("global search error codes", () => {
  it("finds a code by its English name or its Persian name", () => {
    expect(matchErrorCodes("rate").map(item => item.code)).toContain("RATE_LIMITED");
    expect(matchErrorCodes("سقف").map(item => item.code)).toContain("DAILY_MESSAGE_LIMIT");
  });

  it("ignores a one-letter query", () => {
    expect(matchErrorCodes("r")).toEqual([]);
  });

  it("limits a group to five rows", () => {
    expect(matchErrorCodes("e").length).toBeLessThanOrEqual(5);
  });

  it("has a Persian name for every code", () => {
    for (const item of ERROR_CODES) expect(item.fa.trim().length).toBeGreaterThan(0);
  });
});
