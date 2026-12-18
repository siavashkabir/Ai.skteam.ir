import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AuthPage, { ForgotPasswordPage, ResetPasswordPage, recoveryErrorMessage, resetErrorMessage } from "./Auth";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", "..", "..", path), "utf8");

describe("auth pages", () => {
  it("links the sign-in page to the forgot-password page and styles the mode switch", () => {
    const html = renderToStaticMarkup(<AuthPage initialMode="signin" />);
    expect(html).toContain("رمز عبور را فراموش کردی؟");
    expect(html).toContain('href="/forgot-password"');
    expect(html).toContain("auth-switch");
    expect(html).toContain("ورود به حساب");
    const signup = renderToStaticMarkup(<AuthPage initialMode="signup" />);
    expect(signup).not.toContain("رمز عبور را فراموش کردی؟");
    expect(signup).toContain("ساخت حساب کاربری");
  });

  it("renders the forgot-password form and the new-password page", () => {
    const forgot = renderToStaticMarkup(<ForgotPasswordPage />);
    expect(forgot).toContain("فراموشی رمز عبور");
    expect(forgot).toContain('type="email"');
    expect(forgot).toContain("فرستادن لینک بازیابی");
    expect(forgot).toContain('href="/login"');
    const reset = renderToStaticMarkup(<ResetPasswordPage />);
    expect(reset).toContain("تعیین رمز عبور جدید");
  });

  it("turns recovery and password errors into clear Persian messages", () => {
    expect(recoveryErrorMessage("Email rate limit exceeded")).toContain("چند دقیقه صبر کن");
    expect(recoveryErrorMessage("User not found")).toContain("ثبت نشده");
    expect(recoveryErrorMessage("Error sending recovery email via SMTP")).toContain("سرویس ایمیل");
    expect(recoveryErrorMessage("boom")).toContain("ارسال ایمیل بازیابی انجام نشد");
    expect(resetErrorMessage("Token has expired or is invalid")).toContain("منقضی");
    expect(resetErrorMessage("Password should be at least 6 characters")).toContain("۶ کاراکتر");
    expect(resetErrorMessage("boom")).toContain("تغییر گذرواژه انجام نشد");
  });

  it("keeps auth labels, hints, links and the switch readable in dark and light themes", () => {
    const css = read("client/src/index.css");
    const light = read("client/src/styles/theme-light.css");
    expect(css).toContain(".auth-shell .auth-form label { color: #eaf7ff; }");
    expect(css).toContain(".auth-switch {");
    expect(css).toContain(".auth-hint");
    expect(css).toContain(".auth-notice");
    expect(css).toContain(".auth-card .auth-links a { color: #7ce8ff;");
    expect(light).toContain("html.theme-light .auth-shell .auth-form label { color: #1d2636; }");
    expect(light).toContain("html.theme-light .auth-switch { color: #0f5f86;");
    expect(light).toContain("html.theme-light .auth-card .auth-links a");
    expect(light).toContain("html.theme-light .auth-hint");
  });
});
