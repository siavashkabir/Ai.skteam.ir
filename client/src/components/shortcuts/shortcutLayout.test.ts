import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..", "..");
const css = readFileSync(path.join(root, "index.css"), "utf8");
const home = readFileSync(path.join(root, "pages", "Home.tsx"), "utf8");

describe("shortcut bar never covers page controls", () => {
  it("sits in the shell flow below the page instead of a fixed overlay", () => {
    const start = css.indexOf(".shortcut-bar {");
    const end = css.indexOf(".shortcut-bar button", start);
    const rule = css.slice(start, end);
    expect(start).toBeGreaterThan(-1);
    expect(rule).not.toContain("position: fixed");
    expect(rule).toContain("position: relative");
    expect(rule).toContain("overflow-x: auto");
    expect(rule).toContain("max-width: calc(100vw - 24px)");
  });

  it("renders after the scrollable page content so the chat composer stays clickable", () => {
    const pageAt = home.indexOf('className="page-content"');
    const barAt = home.indexOf("<ShortcutBar />");
    expect(pageAt).toBeGreaterThan(-1);
    expect(barAt).toBeGreaterThan(pageAt);
  });
});
