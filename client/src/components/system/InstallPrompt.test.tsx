import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import InstallPrompt, { InstallGuide } from "./InstallPrompt";

const publicDir = path.resolve(import.meta.dirname, "../../../public");

function pngSize(file: string): { width: number; height: number } {
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe("PWA manifest, icons and service worker", () => {
  it("declares the installable manifest with SK Team identity and theme colors", () => {
    const manifest = JSON.parse(readFileSync(path.join(publicDir, "manifest.webmanifest"), "utf8"));
    expect(manifest.name).toBe("SK Team");
    expect(manifest.short_name).toBe("SK Team");
    expect(manifest.start_url).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#0a0c10");
    expect(manifest.background_color).toBe("#0a0c10");
    expect(manifest.dir).toBe("rtl");
    expect(manifest.lang).toBe("fa");
  });

  it("ships 192, 512 and maskable icons that really have the declared pixel sizes", () => {
    const manifest = JSON.parse(readFileSync(path.join(publicDir, "manifest.webmanifest"), "utf8"));
    const icons = manifest.icons as Array<{ src: string; sizes: string; purpose?: string }>;
    for (const [src, size, purpose] of [
      ["/icons/icon-192.png", 192, "any"],
      ["/icons/icon-512.png", 512, "any"],
      ["/icons/icon-maskable-192.png", 192, "maskable"],
      ["/icons/icon-maskable-512.png", 512, "maskable"],
    ] as const) {
      const icon = icons.find(item => item.src === src);
      expect(icon, src).toBeTruthy();
      expect(icon?.sizes).toBe(`${size}x${size}`);
      expect(icon?.purpose).toBe(purpose);
      const file = path.join(publicDir, src.replace(/^\//, ""));
      expect(existsSync(file)).toBe(true);
      expect(pngSize(file)).toEqual({ width: size, height: size });
    }
  });

  it("registers the manifest in client/index.html and ships a Persian offline page", () => {
    const html = readFileSync(path.resolve(import.meta.dirname, "../../../index.html"), "utf8");
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain('name="theme-color" content="#0a0c10"');
    const offline = readFileSync(path.join(publicDir, "offline.html"), "utf8");
    expect(offline).toContain('lang="fa"');
    expect(offline).toContain('dir="rtl"');
    expect(offline).toContain("اتصال اینترنت قطع است");
    expect(offline).toContain("دوباره امتحان کن");
  });

  it("has an app-shell service worker with offline fallback and keeps push and model cache handlers", () => {
    const sw = readFileSync(path.join(publicDir, "sw.js"), "utf8");
    expect(sw).toContain("const SHELL_CACHE =");
    expect(sw).toContain('const OFFLINE_URL = "/offline.html"');
    expect(sw).toContain('const SHELL_URL = "/"');
    expect(sw).toContain('importScripts("/push-sw.js")');
    expect(sw).toContain('importScripts("/model-cache-sw.js")');
    expect(sw).toContain("request.mode === \"navigate\"");
    expect(sw).toContain("cache.match(OFFLINE_URL)");
    expect(sw).toContain("cache.match(SHELL_URL)");
    // API responses and cross-origin requests must never be cached by the shell worker.
    expect(sw).toContain("url.origin !== self.location.origin");
    expect(sw).toContain("url.pathname.startsWith(\"/api/\")");
  });

  it("registers the main worker on load instead of separate root workers", () => {
    const main = readFileSync(path.resolve(import.meta.dirname, "../../main.tsx"), "utf8");
    expect(main).toContain('navigator.serviceWorker.register("/sw.js")');
    const notify = readFileSync(path.resolve(import.meta.dirname, "../../lib/notify.ts"), "utf8");
    expect(notify).toContain('navigator.serviceWorker.register("/sw.js")');
    const localModel = readFileSync(path.resolve(import.meta.dirname, "../../lib/localModel.ts"), "utf8");
    expect(localModel).toContain('navigator.serviceWorker.register("/sw.js")');
  });
});

describe("install guide", () => {
  it("renders the Persian «نصب روی گوشی» guide with install and later buttons", () => {
    const html = renderToStaticMarkup(<InstallGuide onInstall={() => {}} onDismiss={() => {}} />);
    expect(html).toContain("نصب روی گوشی");
    expect(html).toContain("نصب");
    expect(html).toContain("بعداً");
    expect(html).toContain('dir="rtl"');
    expect(html).toContain('role="dialog"');
  });

  it("listens for beforeinstallprompt, prevents the default banner, and calls prompt()", () => {
    const source = readFileSync(path.resolve(import.meta.dirname, "./InstallPrompt.tsx"), "utf8");
    expect(source).toContain('window.addEventListener("beforeinstallprompt"');
    expect(source).toContain("event.preventDefault()");
    expect(source).toContain("await event.prompt()");
    expect(source).toContain('window.addEventListener("appinstalled"');
    expect(source).toContain("isStandaloneOrWebView");
    // The component is mounted at the app root so every page can show the guide.
    const app = readFileSync(path.resolve(import.meta.dirname, "../../App.tsx"), "utf8");
    expect(app).toContain("InstallPrompt");
    expect(app).toContain("<InstallPrompt />");
  });
});
