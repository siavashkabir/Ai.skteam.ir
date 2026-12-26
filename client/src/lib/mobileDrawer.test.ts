import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const home = readFileSync(path.join(root, "pages", "Home.tsx"), "utf8");
const css = readFileSync(path.join(root, "index.css"), "utf8");
const navBlock = home.slice(home.indexOf("const navItems"), home.indexOf("const languageLabels"));
const drawerCss = css.slice(css.indexOf("Mobile drawer cleanup"));

describe("mobile drawer at 390px", () => {
  it("uses a Persian workspace label in the menu and keeps English and Turkish labels", () => {
    expect(navBlock).not.toContain("workspaceها");
    expect(navBlock).toContain('{ key: "workspaces", icon: FolderKanban, fa: "فضای کار", en: "Workspaces", tr: "Çalışma alanları" }');
  });

  it("puts the logo, app name and a small borderless close button in one header row", () => {
    const brand = home.slice(home.indexOf('<div className="brand">'), home.indexOf('<div className="workspace-switcher">'));
    expect(brand).toContain('<div className="brand-mark"><img src="/skteam-ring.png" alt="SK Team" /></div>');
    expect(brand).toContain('<span className="brand-name" dir="ltr">SK Team</span>');
    expect(brand).toContain('<button className="sidebar-close"');
    expect(brand.indexOf("brand-mark")).toBeLessThan(brand.indexOf("brand-name"));
    expect(brand.indexOf("brand-name")).toBeLessThan(brand.indexOf("sidebar-close"));

    expect(drawerCss).toContain(".sidebar .brand { display: flex; align-items: center; justify-content: flex-start; gap: 10px;");
    expect(drawerCss).toContain(".sidebar .brand-mark, .neon-dashboard .sidebar .brand-mark { width: 36px; height: 36px; flex: 0 0 36px;");
    expect(drawerCss).toContain("background: transparent; box-shadow: 0 0 0 1px rgba(78, 234, 255, .22);");
    expect(drawerCss).toContain(".sidebar .brand-name { display: block; flex: 0 1 auto; min-width: 0; max-width: calc(100% - 100px);");
    expect(drawerCss).toContain(".sidebar .sidebar-close, .neon-dashboard .sidebar .sidebar-close { display: grid; place-items: center; position: static; transform: none; margin: 0; margin-inline-start: auto; flex: 0 0 36px; width: 36px; height: 36px;");
    expect(drawerCss).toContain("border: 0;");
    expect(drawerCss).toContain("background: transparent; box-shadow: none; backdrop-filter: none;");
  });

  it("compacts the active workspace card", () => {
    expect(drawerCss).toContain(".sidebar .workspace-switcher { margin: 0 0 12px; padding: 8px 10px; gap: 8px; border-radius: 12px;");
    expect(drawerCss).toContain(".sidebar .workspace-switcher-icon { width: 28px; height: 28px; flex: 0 0 28px;");
  });

  it("gives every menu row the same alignment, height, spacing and no horizontal overflow", () => {
    expect(drawerCss).toContain(".sidebar { padding: 14px 12px 12px; overflow-x: hidden; box-sizing: border-box; max-width: 100vw; }");
    expect(drawerCss).toContain(".sidebar .main-nav { gap: 6px; width: 100%; min-width: 0; }");
    expect(drawerCss).toContain(".sidebar .nav-label { margin: 0; padding: 0 10px 2px;");
    expect(drawerCss).toContain("text-align: start;");
    expect(drawerCss).toContain(".sidebar .main-nav button, .sidebar .sidebar-link { display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 100%; min-width: 0; height: 44px; min-height: 44px; margin: 0; padding: 0 10px; box-sizing: border-box;");
    expect(drawerCss).toContain(".sidebar .main-nav button > svg, .sidebar .sidebar-link > svg { flex: 0 0 auto; width: 17px; height: 17px; }");
    expect(drawerCss).toContain(".sidebar .sidebar-bottom { display: flex; flex-direction: column; gap: 6px; }");
    expect(drawerCss).toContain(".sidebar .sidebar-bottom .quota-mini { margin: 8px 0 4px; width: 100%; box-sizing: border-box; }");
  });
});
