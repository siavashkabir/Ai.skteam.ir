import { describe, expect, it } from "vitest";

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

describe("team slug", () => {
  it("normalizes latin names", () => {
    expect(slugify("SK Team Main")).toBe("sk-team-main");
  });

  it("supports Persian names", () => {
    expect(slugify("تیم اصلی")).toBe("تیم-اصلی");
  });
});
