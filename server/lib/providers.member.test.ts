import { describe, expect, it } from "vitest";
import { filterMemberChain, type Target } from "./providers";

const chain: Target[] = [
  { providerId: "p1", provider: "freellmapi", endpoint: "https://a.example.com", model: "m1" },
  { providerId: "p2", provider: "admin-only", endpoint: "https://b.example.com", model: "m2" },
];

describe("member gateway filter", () => {
  it("keeps only the gateways switched to members", () => {
    expect(filterMemberChain(chain, new Set(["p1"])).map(item => item.providerId)).toEqual(["p1"]);
  });

  it("returns nothing when no gateway is open to members", () => {
    expect(filterMemberChain(chain, new Set())).toEqual([]);
  });

  it("keeps the owner's order", () => {
    expect(filterMemberChain(chain, new Set(["p2", "p1"])).map(item => item.providerId)).toEqual(["p1", "p2"]);
  });
});
