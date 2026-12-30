import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..", "..", "..");
const read = (relative: string) => readFileSync(path.join(root, relative), "utf8");

type MenuItem = {
  label?: string;
  role?: string;
  click?: () => void;
  submenu?: MenuItem[];
  type?: string;
};

const config = require(path.join(root, "desktop", "appConfig.cjs")) as {
  LIVE_URL: string;
  LIVE_HOST: string;
  isInternalUrl: (url: string) => boolean;
  externalLink: (url: string) => string | null;
  buildMenuTemplate: (actions: Record<string, (...args: unknown[]) => void>, isMac?: boolean) => MenuItem[];
};

describe("desktop app shell", () => {
  it("loads the live ai.skteam.ir site instead of a fixed bundle", () => {
    expect(config.LIVE_URL).toBe("https://ai.skteam.ir/");
    expect(config.LIVE_HOST).toBe("ai.skteam.ir");
    const main = read("desktop/main.cjs");
    expect(main).toContain("chooseStartUrl");
    expect(main).toContain("loadURL(target");
    expect(main).not.toContain("loadFile(");
  });

  it("keeps internal links in the app and sends external links to the system browser", () => {
    expect(config.isInternalUrl("https://ai.skteam.ir/chat")).toBe(true);
    expect(config.isInternalUrl("https://ai-skteam-backup.onrender.com/chat")).toBe(true);
    expect(config.isInternalUrl("https://ai-skteam-backup.onrender.com.evil.example/")).toBe(false);
    expect(config.isInternalUrl("http://ai.skteam.ir/chat")).toBe(false);
    expect(config.isInternalUrl("https://ai.skteam.ir.evil.example/")).toBe(false);
    expect(config.isInternalUrl("https://evil.example/https://ai.skteam.ir")).toBe(false);
    expect(config.isInternalUrl("javascript:alert(1)")).toBe(false);
    expect(config.externalLink("https://t.me/Siavashska")).toBe("https://t.me/Siavashska");
    expect(config.externalLink("mailto:owner@skteam.ir")).toBe("mailto:owner@skteam.ir");
    expect(config.externalLink("javascript:alert(1)")).toBeNull();
    expect(config.externalLink("file:///etc/passwd")).toBeNull();

    const main = read("desktop/main.cjs");
    expect(main).toContain("setWindowOpenHandler");
    expect(main).toContain("will-navigate");
    expect(main).toContain("shell.openExternal");
    expect(main).toContain("will-attach-webview");
  });

  it("uses a secure preload with no Node.js integration in the page", () => {
    const main = read("desktop/main.cjs");
    expect(main).toContain("nodeIntegration: false");
    expect(main).toContain("contextIsolation: true");
    expect(main).toContain("sandbox: true");
    expect(main).toContain("webSecurity: true");
    expect(main).toContain("preload: path.join(__dirname, \"preload.cjs\")");

    const preload = read("desktop/preload.cjs");
    expect(preload).toContain("contextBridge.exposeInMainWorld");
    expect(preload).toContain("isDesktop: true");
    expect(preload).not.toContain("ipcRenderer");
    expect(preload).not.toContain("require(\"fs\")");
    expect(preload).not.toContain("require(\"child_process\")");
    expect(preload).not.toContain("shell");
  });

  it("has a Persian menu with reload, fresh reload, links and clear-site-data actions", () => {
    const actions = {
      showAbout: vi.fn(),
      reloadFresh: vi.fn(),
      clearSiteData: vi.fn(),
      openExternal: vi.fn(),
    };
    const menu = config.buildMenuTemplate(actions, false);
    const labels = menu.map(item => item.label);
    expect(labels).toContain("برنامه");
    expect(labels).toContain("ویرایش");
    expect(labels).toContain("نمایش");
    expect(labels).toContain("پیوندها");
    expect(labels).toContain("حریم خصوصی");
    const allItems = menu.flatMap(item => [item, ...(item.submenu ?? [])]);
    expect(allItems.some(item => item.label === "بارگذاری تازه از سایت")).toBe(true);

    const find = (menuLabel: string, itemLabel: string) => {
      const top = menu.find(item => item.label === menuLabel);
      return top?.submenu?.find(item => item.label === itemLabel);
    };
    find("نمایش", "بارگذاری تازه از سایت")?.click?.();
    expect(actions.reloadFresh).toHaveBeenCalledTimes(1);
    find("حریم خصوصی", "پاک کردن داده‌های سایت و بارگذاری دوباره")?.click?.();
    expect(actions.clearSiteData).toHaveBeenCalledTimes(1);
    const telegram = find("پیوندها", "پشتیبانی در تلگرام");
    telegram?.click?.();
    expect(actions.openExternal).toHaveBeenCalledWith("https://t.me/Siavashska");
    find("برنامه", "دربارهٔ SK Team Panel")?.click?.();
    expect(actions.showAbout).toHaveBeenCalledTimes(1);
  });

  it("builds the Windows NSIS x64 installer and one universal macOS dmg without signing", () => {
    const pkg = JSON.parse(read("desktop/package.json")) as {
      main: string;
      build: {
        appId: string;
        productName: string;
        win: { target: Array<{ target: string; arch: string[] }>; artifactName: string };
        mac: { target: Array<{ target: string; arch: string[] }>; artifactName: string; identity: null };
      };
    };
    expect(pkg.build.productName).toBe("SK Team Panel");
    expect(pkg.main).toBe("main.cjs");
    expect(pkg.build.appId).toBe("ir.skteam.panel");
    expect(pkg.build.win.target).toEqual([{ target: "nsis", arch: ["x64"] }]);
    expect(pkg.build.win.artifactName).toBe("sk-team-setup.exe");
    expect(pkg.build.mac.target).toEqual([{ target: "dmg", arch: ["universal"] }]);
    expect(pkg.build.mac.artifactName).toBe("sk-team-mac.dmg");
    expect(pkg.build.mac.identity).toBeNull();

    const workflow = read(".github/workflows/desktop.yml");
    expect(workflow).toContain("workflow_dispatch");
    expect(workflow).toContain("tags: [\"desktop-v*\"]");
    expect(workflow).toContain("windows-latest");
    expect(workflow).toContain("macos-latest");
    expect(workflow).toContain("npm run dist:win");
    expect(workflow).toContain("npm run dist:mac");
    expect(workflow).toContain("desktop-latest");
    expect(workflow).toContain("sk-team-setup.exe");
    expect(workflow).toContain("sk-team-mac.dmg");
    expect(workflow).toContain("CSC_IDENTITY_AUTO_DISCOVERY: \"false\"");
  });
});
