import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BackupBanner from "./BackupDoor";

describe("backup door UI", () => {
  it("renders the short Persian backup notice with a retry button", () => {
    const html = renderToStaticMarkup(<BackupBanner onRetry={() => {}} />);
    expect(html).toContain("نسخهٔ پشتیبان");
    expect(html).toContain("ارتباط با نسخهٔ اصلی برقرار نشد");
    expect(html).toContain("بررسی دوباره");
    expect(html).toContain('role="status"');
    expect(html).toContain('dir="rtl"');
  });

  it("wires /door to the health check, the Cloudflare redirect and the backup panel", () => {
    const app = readFileSync(path.resolve(import.meta.dirname, "../../App.tsx"), "utf8");
    expect(app).toContain("isPrimaryHealthy()");
    expect(app).toContain("doorRedirectTarget(healthy)");
    expect(app).toContain("window.location.replace(target)");
    expect(app).toContain('=== "/door"');
    expect(app).toContain("<BackupBanner");
    expect(app).toContain('<AuthGate pathOverride="/" />');
  });

  it("pins the banner as a fixed layer over the backup panel", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../index.css"), "utf8");
    expect(css).toMatch(/\.backup-banner \{[^}]*position: fixed;[^}]*z-index:/u);
  });
});
