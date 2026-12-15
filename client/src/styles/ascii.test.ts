import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const index = readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "index.css"), "utf8");

describe("ascii block style", () => {
  it("uses one fixed-width font, no line break and its own horizontal scroll", () => {
    const block = index;
    expect(block).toContain("font-family");
    expect(block).toContain("monospace");
    expect(block).toContain("white-space: pre;");
    expect(block).toContain("overflow-x: auto;");
    expect(block).toContain("max-width: 100%;");
  });
});
