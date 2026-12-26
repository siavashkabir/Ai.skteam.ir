import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DownloadView, { DownloadGuides } from "./DownloadView";
import { InstallAppBarView } from "./InstallAppBar";
import { APK_DOWNLOAD_URL, DOWNLOAD_TEXT, MAC_DOWNLOAD_URL, WINDOWS_DOWNLOAD_URL } from "@/lib/downloadContent";

const source = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");
const plainHtml = (html: string) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

describe("application download section", () => {
  it("has the fixed official APK link and a big download button", () => {
    expect(APK_DOWNLOAD_URL).toBe("https://github.com/siavashkabir/Ai.skteam.ir/releases/download/android-latest/sk-team-android.apk");
    const html = renderToStaticMarkup(<DownloadView language="fa" />);
    expect(html).toContain(APK_DOWNLOAD_URL);
    expect(html).toContain("download-apk-button");
    expect(html).toContain("دانلود اپلیکیشن اندروید (APK)");
  });

  it("adds Windows and macOS download buttons beside Android in the panel section", () => {
    expect(WINDOWS_DOWNLOAD_URL).toBe("https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest/sk-team-setup.exe");
    expect(MAC_DOWNLOAD_URL).toBe("https://github.com/siavashkabir/Ai.skteam.ir/releases/download/desktop-latest/sk-team-mac.dmg");
    const html = renderToStaticMarkup(<DownloadView language="fa" />);
    expect(html).toContain(WINDOWS_DOWNLOAD_URL);
    expect(html).toContain(MAC_DOWNLOAD_URL);
    expect(html).toContain("دانلود نسخهٔ ویندوز (Setup)");
    expect(html).toContain("دانلود نسخهٔ مک (DMG)");
    expect(html).toContain("download-windows-button");
    expect(html).toContain("download-mac-button");
    expect(html).toContain("ai.skteam.ir");
    expect(html).toContain("بدون امضای اپل");
    expect(html).toMatch(new RegExp(`<a[^>]+download-windows-button[^>]+href="${WINDOWS_DOWNLOAD_URL}"`));
    expect(html).toMatch(new RegExp(`<a[^>]+download-mac-button[^>]+href="${MAC_DOWNLOAD_URL}"`));
  });

  it("shows install cards with numbered short steps for Android, Windows, macOS, web and iPhone", () => {
    const html = renderToStaticMarkup(<DownloadView language="fa" />);
    const guides = DOWNLOAD_TEXT.fa.guides;
    expect(Object.keys(guides)).toEqual(["android", "windows", "mac", "web", "iphone"]);
    expect(html.match(/<details /g)).toHaveLength(5);
    expect(html.match(/<ol /g)).toHaveLength(5);
    expect(html.match(/<li>/g)).toHaveLength(17);
    for (const [key, guide] of Object.entries(guides)) {
      expect(guide.title.length).toBeGreaterThan(1);
      expect(guide.size.length).toBeGreaterThan(1);
      expect(guide.steps.length).toBeGreaterThanOrEqual(3);
      expect(html).toContain(`download-card-${key}`);
      expect(html).toContain(guide.title);
      expect(html).toContain(guide.size);
      for (const step of guide.steps) expect(html).toContain(step);
    }
    // The desktop note appears in the hero and on both desktop cards.
    expect(html.split(DOWNLOAD_TEXT.fa.desktopNote).length - 1).toBeGreaterThanOrEqual(3);
    expect(guides.android.steps.join(" ")).toContain("منبع ناشناس");
    expect(guides.windows.steps.join(" ")).toContain("SmartScreen");
    expect(guides.mac.steps.join(" ")).toContain("Applications");
    expect(guides.web.steps.join(" ")).toContain("Add to Home Screen");
    expect(guides.iphone.steps.join(" ")).toContain("Add to Home Screen");
  });

  it("switches every guide, size and desktop note with the selected panel language", () => {
    for (const language of ["en", "tr"] as const) {
      const html = plainHtml(renderToStaticMarkup(<DownloadView language={language} />));
      const t = DOWNLOAD_TEXT[language];
      expect(html).toContain(t.guideLabel);
      expect(html).toContain(t.desktopNote);
      expect(html).toContain("ai.skteam.ir");
      for (const guide of Object.values(t.guides)) {
        expect(html).toContain(guide.title);
        expect(html).toContain(guide.size);
        for (const step of guide.steps) expect(html).toContain(step);
      }
    }
    const english = renderToStaticMarkup(<DownloadGuides language="en" />);
    expect(english).toContain("Install guide");
    expect(english).toContain("Approx. size: 116 MB");
    expect(english).toContain("SmartScreen");
    expect(english).toContain("Add to Home Screen");
    const turkish = renderToStaticMarkup(<DownloadGuides language="tr" />);
    expect(turkish).toContain("Kurulum rehberi");
    expect(turkish).toContain("Yaklaşık boyut: 215 MB");
    expect(turkish).toContain("Ana Ekrana Ekle");
    expect(turkish).not.toContain(DOWNLOAD_TEXT.fa.desktopNote);
  });

  it("offers the download option at the bottom of the panel side menu and mounts the download page", () => {
    const home = source("../../pages/Home.tsx");
    expect(home).toContain("Smartphone");
    expect(home).toContain("downloadApp");
    expect(home).toContain('navigate("download")');
    expect(home).toContain("DownloadView");
    // The download button sits in the bottom block of the side menu, next to settings and help.
    const bottom = home.slice(home.indexOf("sidebar-bottom"), home.indexOf("profile-chip"));
    expect(bottom).toContain('navigate("download")');
    expect(bottom).toContain("<Smartphone");
    expect(home).toContain('{activeView === "download" && <DownloadView');
  });

  it("puts a closable «اپ SK Team را نصب کن» bar at the top of the main page", () => {
    const view = renderToStaticMarkup(
      <InstallAppBarView language="fa" href="/download" onClose={() => undefined} />,
    );
    expect(view).toContain('role="region"');
    expect(view).toContain("اپ SK Team را نصب کن");
    expect(view).toContain('href="/download"');
    expect(view).toContain('aria-label="بستن"');

    // A signed-in user goes to the panel download section; a guest goes to /download.
    const home = source("../../pages/Home.tsx");
    expect(home).toContain("<InstallAppBar");
    expect(home).toContain('window.location.assign("/download")');
    expect(home).toContain('navigate("download")');
    const bar = source("./InstallAppBar.tsx");
    expect(bar).toContain("sk-install-bar-dismissed");
    expect(bar).toContain("localStorage");
  });
});
