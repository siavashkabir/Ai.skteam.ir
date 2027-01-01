import { describe, expect, it } from "vitest";
import { hasConfiguredProvider } from "./admin";

describe("provider status configuration", () => {
  it("uses enabled database providers with an active key instead of only environment defaults", () => {
    const counts = new Map([["p1", { total: 1, active: 1 }]]);
    expect(hasConfiguredProvider([
      { id: "p1", enabled: true, endpoint: "https://provider.test/v1" },
      { id: "p2", enabled: true, endpoint: "https://other.test/v1" },
    ], counts)).toBe(true);
  });

  it("does not call disabled, endpoint-less, or keyless database rows configured", () => {
    const counts = new Map([["p1", { total: 1, active: 0 }]]);
    expect(hasConfiguredProvider([
      { id: "p1", enabled: true, endpoint: "https://provider.test/v1" },
      { id: "p2", enabled: false, endpoint: "https://other.test/v1" },
      { id: "p3", enabled: true, endpoint: "" },
    ], counts)).toBe(false);
  });

  it("recognizes enabled providers that explicitly support keyless access", () => {
    expect(hasConfiguredProvider([
      { id: "anonymous", enabled: true, endpoint: "https://api.test/v1", metadata: { keyless: true } },
    ], new Map())).toBe(true);
  });
});
