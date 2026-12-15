import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const index = readFileSync(path.join(path.resolve(import.meta.dirname, ".."), "index.css"), "utf8");

describe("panel cards fit the phone", () => {
  it("keeps every card inside its container", () => {
    expect(index).toMatch(/\.admin-panel,[\s\S]*?max-width: 100%;/);
    expect(index).toContain("min-width: 0;");
    expect(index).toContain("grid-template-columns: minmax(0, 1fr);");
  });

  it("never lets the page scroll sideways", () => {
    expect(index).toContain("overflow-x: clip;");
  });
});

describe("the quota card is short and scrolls inside itself", () => {
  it("has a 280px cap and its own scrollbar", () => {
    const block = index.slice(index.lastIndexOf(".member-quota-panel"));
    expect(block).toContain("max-height: 280px;");
    expect(block).toContain("overflow-y: auto;");
    expect(block).toContain("overscroll-behavior: contain;");
  });
});
