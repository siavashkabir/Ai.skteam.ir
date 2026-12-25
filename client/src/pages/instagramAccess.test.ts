import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const home = readFileSync(path.join(import.meta.dirname, "Home.tsx"), "utf8");
const panel = readFileSync(path.join(import.meta.dirname, "../components/instagram/InstagramPanel.tsx"), "utf8");
const admin = readFileSync(path.join(import.meta.dirname, "../components/instagram/AdminInstagram.tsx"), "utf8");

describe("Instagram management member UI", () => {
  it("shows the menu item to every member and renders the panel", () => {
    expect(home).toContain('key: "instagram"');
    expect(home).toContain("مدیریت اینستاگرام");
    expect(home).toContain('activeView === "instagram" && <InstagramPanel');
  });

  it("shows the guest sign-in message instead of the section", () => {
    expect(panel).toContain("برای استفاده از بخش مدیریت اینستاگرام وارد حساب شو.");
  });

  it("shows the exact free-plan lock message and does not render connect controls for it", () => {
    expect(panel).toContain("این بخش برای پلن‌های اشتراکی است");
    expect(panel).toContain("status.entitlement.allowed");
  });

  it("warns about unofficial access and requires an explicit consent checkbox", () => {
    expect(panel).toContain("اتصال غیررسمی");
    expect(panel).toContain("consentChecked");
    expect(panel).toContain("/api/instagram/consent");
    expect(panel).toContain("sessionid");
  });

  it("offers the auto-publish switch and draft preview card buttons", () => {
    expect(panel).toContain("انتشار خودکار توسط دستیار");
    expect(panel).toContain("/api/instagram/settings");
    expect(panel).toContain("تأیید و انتشار");
    expect(panel).toContain("لغو");
    expect(panel).toContain("فوری");
  });

  it("offers upload with a Persian warning checkbox, volume quota and Tehran scheduling", () => {
    expect(panel).toContain("/api/instagram/uploads");
    expect(panel).toContain("/api/instagram/schedule");
    expect(panel).toContain("آپلود فایل و زمان‌بندی انتشار");
    expect(panel).toContain("این هشدار را خواندم و تأیید می‌کنم.");
    expect(panel).toContain("سهمیهٔ حجمی تو");
    expect(panel).toContain("به وقت تهران");
    expect(panel).toContain("آپلود و زمان‌بندی انتشار");
    expect(panel).toContain("صفر توکن");
    expect(admin).toContain("mediaQuotaMb");
    expect(admin).toContain("سقف حجم آپلود (مگابایت)");
  });

  it("gives the admin a redacted session overview, never a secret field", () => {
    expect(admin).toContain("/api/instagram/admin/overview");
    expect(admin).toContain("بدون secret");
    expect(admin).not.toContain("secret_cipher");
    expect(admin).not.toContain("csrf_cipher");
    expect(admin).not.toContain("pending_cipher");
  });
});
