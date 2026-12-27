import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PublicSite, { PUBLIC_PATHS } from "./PublicSite";
import { NAV_LABELS, PAGES_EN, PAGES_TR, PUBLIC_UI, publicPageFor, type PublicPage, type PublicPageKey } from "./publicI18n";
import { APK_DOWNLOAD_URL, MAC_DOWNLOAD_URL, WINDOWS_DOWNLOAD_URL } from "@/lib/downloadContent";

const src = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");
const css = src("../index.css");
const htmlShell = src("../../index.html");

describe("public first page layout", () => {
  it("shows one centered glowing logo without the leftover brand texts", () => {
    const html = renderToStaticMarkup(<PublicSite path="/" />);
    expect(html).toContain('class="public-logo"');
    expect(html).toContain("/skteam-ring.png");
    expect(html).not.toContain("Ai.Skteam");
    expect(html).not.toContain("public-brand");
    // The old global 100% rule on the header image was what made the logo giant.
    expect(css).not.toContain(".public-brand img");
    expect(css).toContain("grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr)");
    expect(css).toContain(".public-logo img");
    expect(css).toContain("justify-self: center");
    expect(css).toContain("rgba(34,211,238,.45)");
  });

  it("keeps the top menu on one line on desktop and moves it into a menu button on phones", () => {
    const html = renderToStaticMarkup(<PublicSite path="/" />);
    expect(html).toContain("public-nav");
    expect(html).toContain("public-menu-toggle");
    expect(html).toContain('aria-controls="public-mobile-menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(css).toContain("white-space: nowrap");
    expect(css).toMatch(/@media \(max-width: 1040px\)[\s\S]*?\.public-nav \{ display: none; \}/);
    expect(css).toMatch(/@media \(max-width: 1040px\)[\s\S]*?\.public-menu-toggle \{ display: inline-flex; \}/);
    // The header grid stays the same when the menu opens, so the logo stays centered.
    expect(css).toContain(".public-mobile-menu nav");
  });

  it("has an active language selector with Persian, English and Turkish", () => {
    const html = renderToStaticMarkup(<PublicSite path="/" />);
    expect(html).toContain("public-language");
    expect(html).toContain('aria-label="زبان"');
    expect(html).toMatch(/<option value="fa"[^>]*>فارسی<\/option>/);
    expect(html).toMatch(/<option value="en"[^>]*>English<\/option>/);
    expect(html).toMatch(/<option value="tr"[^>]*>Türkçe<\/option>/);
    const site = src("./PublicSite.tsx");
    expect(site).toContain("setLanguage");
    expect(site).toContain("saveStoredLanguage");
    expect(site).toContain("document.documentElement.dir = dir");
  });

  it("really translates every public page and navigation label for English and Turkish", () => {
    const faPages = Object.fromEntries(
      (Object.keys(PAGES_EN) as PublicPageKey[]).map(key => [key, { title: "fa", description: "fa", eyebrow: "fa", h1: "fa", lead: "fa", cta: "fa", sections: [] } as PublicPage]),
    ) as Record<PublicPageKey, PublicPage>;
    for (const key of Object.keys(PAGES_EN) as PublicPageKey[]) {
      expect(publicPageFor("en", key, faPages).title).toBe(PAGES_EN[key].title);
      expect(publicPageFor("tr", key, faPages).title).toBe(PAGES_TR[key].title);
      expect(PAGES_EN[key].h1.length).toBeGreaterThan(5);
      expect(PAGES_TR[key].lead.length).toBeGreaterThan(5);
      for (const language of ["fa", "en", "tr"] as const) {
        expect(NAV_LABELS[language][key]).toBeTruthy();
        expect(PUBLIC_UI[language].startGuest).toBeTruthy();
      }
    }
    const site = src("./PublicSite.tsx");
    expect(site).toContain("publicPageFor(language, key, PAGES)");
    expect(site).toContain("publicFaqFor(language, FAQ)");
  });

  it("shows the slim install bar on the home page and sends guests to the download page", () => {
    const html = renderToStaticMarkup(<PublicSite path="/" />);
    expect(html).toContain("install-app-bar");
    expect(html).toContain("اپ SK Team را نصب کن");
    expect(html).toContain('href="/download"');
    expect(html).toContain("دانلود اپلیکیشن");
    // Other public pages do not repeat the bar.
    expect(renderToStaticMarkup(<PublicSite path="/faq" />)).not.toContain("install-app-bar");
  });

  it("shows Windows and macOS download buttons beside Android on the first page", () => {
    const html = renderToStaticMarkup(<PublicSite path="/" />);
    for (const url of [WINDOWS_DOWNLOAD_URL, MAC_DOWNLOAD_URL, APK_DOWNLOAD_URL]) expect(html).toContain(url);
    expect(html).toContain("public-home-downloads");
    expect(html).toContain("دانلود نسخهٔ ویندوز (Setup)");
    expect(html).toContain("دانلود نسخهٔ مک (DMG)");
    expect(html).not.toContain("releases/download/desktop-latest/latest");
  });

  it("serves the public download page with all platform download buttons and install guides", () => {
    expect(PUBLIC_PATHS).toContain("/download");
    const html = renderToStaticMarkup(<PublicSite path="/download" />);
    for (const url of [APK_DOWNLOAD_URL, WINDOWS_DOWNLOAD_URL, MAC_DOWNLOAD_URL]) expect(html).toContain(url);
    expect(html).toContain("download-windows-button");
    expect(html).toContain("download-mac-button");
    expect(html).toContain("public-download-guides");
    expect(html).toContain("منبع ناشناس");
    expect(html).toContain("وب (PWA)");
    expect(html).toContain("آیفون");
    expect(html.match(/<details /g)).toHaveLength(5);
    expect(css).toContain(".download-apk-button");
    expect(css).toContain(".download-platform-button");
    expect(css).toContain(".download-steps");
  });
});

describe("refresh logo and centering", () => {
  it("shows the centered SK ring logo with a neon blue glow before React boots", () => {
    expect(htmlShell).toContain("boot-splash");
    expect(htmlShell).toContain('/skteam-ring.png');
    expect(htmlShell).toContain("boot-glow");
    expect(htmlShell).toContain("object-fit: contain");
    expect(htmlShell).toContain("justify-content: center");
  });

  it("self-hosts Vazirmatn and never leaves the boot splash without a retry", () => {
    expect(htmlShell).not.toContain("fonts.googleapis.com");
    expect(htmlShell).not.toContain("fonts.gstatic.com");
    expect(htmlShell).toContain('rel="preload" href="/fonts/Vazirmatn-arabic.woff2" as="font" type="font/woff2" crossorigin');
    expect(htmlShell).toContain('rel="preload" href="/fonts/Vazirmatn-latin.woff2" as="font" type="font/woff2" crossorigin');
    expect(css).toContain("@font-face");
    expect(css).toContain("font-display: swap");
    expect(css).toContain("/fonts/Vazirmatn-arabic.woff2");
    expect(css).toContain("/fonts/Vazirmatn-latin-ext.woff2");
    // The invented slow message is gone; only real errors show on the splash.
    expect(htmlShell).not.toContain("اتصال کند است، دوباره تلاش کن");
    expect(htmlShell).not.toContain("setTimeout(slow, 6000)");
    expect(htmlShell).toContain("تلاش دوباره");
    expect(htmlShell).toContain("boot-splash-retry");
    expect(htmlShell).toContain("boot-splash-status");
    expect(htmlShell).toContain("__skBootStage");
    expect(htmlShell).toContain("__skBootFail");
    expect(htmlShell).toContain("خطا در بارگذاری پنل");
    expect(htmlShell).toContain("<noscript>");
    expect(htmlShell).toContain("جاوااسکریپت را در مرورگر فعال کنید");
    const app = src("../App.tsx");
    expect(app).toContain("__skAppStarted");
    expect(app).toContain('lazy(() => import("./pages/Home"))');
    expect(app).toContain('lazy(() => import("./pages/Auth"))');
    expect(app).toContain('lazy(() => import("./pages/PublicSite"))');
    expect(app).not.toContain('import Home from');
    expect(app).not.toContain('import { isSupabaseConfigured, supabase }');
  });

  it("lazy-loads every heavy panel section and splits vendor chunks", () => {
    const home = src("./Home.tsx");
    for (const module of ["chat/ChatWorkspace", "coding/CodingPage", "media/MemberImageStudio", "studio/UnifiedStudio", "instagram/InstagramPanel", "admin/AdminOrders", "admin/AdminHealth", "settings/TursoCard", "account/SessionsPanel"]) {
      expect(home).toContain(`import("@/components/${module}")`);
    }
    expect(home).toContain("lazy(() => import(\"@/components/chat/ChatWorkspace\"))");
    expect(home).toContain("<Suspense fallback={");
    expect(home).not.toContain('import ChatWorkspace from');
    expect(home).not.toContain('import UnifiedStudio from');
    const vite = readFileSync(path.resolve(import.meta.dirname, "../../../vite.config.ts"), "utf8");
    expect(vite).toContain("manualChunks");
    expect(vite).toContain("vendor-react");
    expect(vite).toContain("vendor-supabase");
    const auth = src("./Auth.tsx");
    expect(auth).toContain('import("@/lib/supabase")');
    expect(auth).not.toContain('import { isSupabaseConfigured, supabase }');
  });

  it("uses the same centered glowing logo while the session and role load", () => {
    const app = src("../App.tsx");
    expect(app).toContain("skteam-ring.png");
    expect(app).not.toContain("BrandTypeLine");
    expect(app).not.toContain("RobotAvatar");
    const home = src("./Home.tsx");
    expect(home).toContain('<div className="role-loading-card">\n            <img className="role-loading-logo" src="/skteam-ring.png"');
    expect(css).toContain(".role-loading-logo");
    expect(css).toContain("sk-logo-glow");
  });

  it("centers the logo on desktop and puts the logo, name and close button in one phone-drawer row", () => {
    const home = src("./Home.tsx");
    expect(home).toContain('<div className="brand"><div className="brand-mark"><img src="/skteam-ring.png" alt="SK Team" /></div><span className="brand-name" dir="ltr">SK Team</span><button className="sidebar-close"');
    expect(home).not.toContain('<strong>Ai.Skteam</strong><small>');
    expect(css).toContain(".sidebar .brand { justify-content: center;");
    expect(css).toContain(".sidebar .brand-name { display: none; }");
    expect(css).toContain(".sidebar .sidebar-close, .neon-dashboard .sidebar .sidebar-close { display: grid;");
    // Language direction follows the selected language instead of being fixed to RTL.
    expect(css).toContain("body { font-family: \"Vazirmatn\", Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Tahoma, Arial, sans-serif; color: var(--ink); background: var(--paper); direction: inherit; }");
  });
});
