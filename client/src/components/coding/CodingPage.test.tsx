import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CodingPage from "./CodingPage";

/** The page renders without a browser; the four cards and their buttons must be in the markup. */
const html = renderToStaticMarkup(<CodingPage />);

describe("coding page", () => {
  it("shows the four sections", () => {
    for (const label of ["اتصال گیت‌هاب", "مخزن و فایل‌ها", "ترمینال", "عامل"]) {
      expect(html).toContain(label);
    }
    expect((html.match(/class="glass-card"/g) ?? []).length).toBe(4);
  });

  it("has the connect input and the token button before a connection", () => {
    expect(html).toContain('type="password"');
    expect(html).toContain("اتصال با توکن");
    expect(html).toContain("خواندن درخت");
  });

  it("has the terminal buttons and an empty state", () => {
    expect(html).toContain("اجرا");
    expect(html).toContain("توقف");
    expect(html).toContain("هنوز اجرایی نیست.");
  });

  it("has the agent box and the file actions", () => {
    expect(html).toContain("شروع عامل");
    expect(html).toContain("ذخیره");
    expect(html).toContain("حذف فایل");
  });

  it("keeps the working branch field and the workspace picker", () => {
    expect(html).toContain("شاخهٔ کاری");
    expect(html).toContain("فضای کاری");
  });
});
