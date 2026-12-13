import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(path.join(import.meta.dirname, "data.ts"), "utf8");

describe("usage summary scope", () => {
  it("reads only the signed-in member's rows", () => {
    expect(source).toContain("usageBreakdownForUser(session.user.id, 7)");
    expect(source).not.toContain("await usageBreakdown(7)");
  });
});
