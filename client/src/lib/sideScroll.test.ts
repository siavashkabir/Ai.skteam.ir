import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readSideScroll, saveSideScroll, sideScrollKey } from "./sideScroll";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
  };
}

describe("sidebar scroll memory", () => {
  it("saves and restores the scroll of each tab separately", () => {
    const storage = memoryStorage();
    saveSideScroll(storage, "unrestricted", 420);
    saveSideScroll(storage, "active", 75);
    expect(readSideScroll(storage, "unrestricted")).toBe(420);
    expect(readSideScroll(storage, "active")).toBe(75);
    expect(readSideScroll(storage, "archived")).toBe(0);
    expect(sideScrollKey("unrestricted")).toBe("skc-side-scroll:unrestricted");
  });

  it("ignores missing, bad, negative or crashing storage", () => {
    const storage = memoryStorage();
    storage.setItem("skc-side-scroll:active", "not-a-number");
    storage.setItem("skc-side-scroll:archived", "-50");
    expect(readSideScroll(storage, "active")).toBe(0);
    expect(readSideScroll(storage, "archived")).toBe(0);
    expect(readSideScroll(null, "active")).toBe(0);
    const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(readSideScroll(broken, "active")).toBe(0);
    expect(() => saveSideScroll(broken, "active", 10)).not.toThrow();
    saveSideScroll(storage, "active", -3);
    expect(readSideScroll(storage, "active")).toBe(0);
  });
});

describe("sidebar scroll layout rules", () => {
  const fullCss = readFileSync(new URL("../chat.css", import.meta.url), "utf8");
  // The repair block at the end of chat.css overrides the earlier base rules.
  const css = fullCss.slice(fullCss.indexOf("Sidebar scroll repair"));
  expect(fullCss).toContain("Sidebar scroll repair");
  const rule = (selector: string) => {
    const start = css.indexOf(`${selector} {`);
    expect(start, selector).toBeGreaterThanOrEqual(0);
    return css.slice(start, css.indexOf("}", start));
  };

  it("gives the unrestricted model panel its own vertical scroll inside the sidebar", () => {
    const panel = rule(".unrestricted-panel");
    expect(panel).toContain("flex: 1 1 auto");
    expect(panel).toContain("min-height: 0");
    expect(panel).toContain("overflow-y: auto");
    expect(panel).toContain("overscroll-behavior: contain");
    expect(panel).toContain("-webkit-overflow-scrolling: touch");
  });

  it("keeps the sidebar a bounded column and the conversation list scrollable on phones", () => {
    expect(rule(".skc-side")).toContain("min-height: 0");
    const list = rule(".skc-list");
    expect(list).toContain("flex: 1 1 auto");
    expect(list).toContain("min-height: 0");
    expect(list).toContain("overflow-y: auto");
    expect(css).toContain(".skc-side-top, .skc-search, .skc-tabs, .skc-credits { flex: 0 0 auto; }");
    // The phone drawer is exactly the screen height, so a long list scrolls inside it.
    const mobile = css.slice(css.indexOf("@media (max-width: 860px) {\n  .skc-side"));
    expect(mobile).toContain("height: 100dvh");
    expect(mobile).toContain("max-height: 100dvh");
  });
});
