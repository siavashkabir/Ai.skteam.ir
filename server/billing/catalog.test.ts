import { describe, expect, it } from "vitest";
import { CREDIT_PACKAGES, getCreditPackage } from "./catalog";

describe("credit catalog", () => {
  it("contains unique package codes", () => {
    const codes = CREDIT_PACKAGES.map((item) => item.code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("returns enabled package", () => {
    expect(getCreditPackage("starter")?.credits).toBeGreaterThan(0);
  });

  it("returns null for unknown package", () => {
    expect(getCreditPackage("unknown")).toBeNull();
  });
});
