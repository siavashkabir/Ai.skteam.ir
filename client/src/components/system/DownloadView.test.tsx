import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DownloadView, { DownloadGuides } from "./DownloadView";
import { InstallAppBarView } from "./InstallAppBar";
import { APK_DOWNLOAD_URL, DOWNLOAD_TEXT, MAC_DOWNLOAD_URL, WINDOWS_DOWNLOAD_URL } from "@/lib/downloadContent";

const source = (relative: string) => readFileSync(path.resolve(import.meta.dirname, relative), "utf8");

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
    expect(html).toMatch(new RegExp(`<a[^>]+download-windows-button[^>]+href="${WINDOWS_DOWNLOAD_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
    expect(html).toMatch(new RegExp(`<a[^>]+download-mac-button[^>]+href="${MAC_DOWNLOAD_URL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  });

  it("shows the Android install guide in exactly three lines and mentions the unknown-source permission", () => {
    expect(DOWNLOAD_TEXT.fa.androidSteps).toHaveLength(3);
    expect(DOWNLOAD_TEXT.fa.androidSteps.join(" ")).toContain("منبع ناشناس");
    const html = renderToStaticMarkup(<DownloadView language="fa" />);
    for (const step of DOWNLOAD_TEXT.fa.androidSteps) expect(html).toContain(step);
    // Six list items: three Android steps and three PWA steps.
    expect(html.match(/<li>/g)).toHaveLength(6);
  });

  it("shows the PWA install guide", () => {
    const html = renderToStaticMarkup(<DownloadView language="fa" />);
    expect(html).toContain("نصب نسخهٔ وب (PWA)");
    expect(html).toContain("افزودن به صفحهٔ اصلی");
    const english = renderToStaticMarkup(<DownloadGuides language="en" />);
    expect(english).toContain("Install the web app (PWA)");
    expect(english).toContain("Install Android in three steps");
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
