import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(join(import.meta.dirname, "..", "..", "..", path), "utf8");

describe("public pages stay user-facing", () => {
  const source = read("client/src/pages/PublicSite.tsx");

  it("does not mention internal tools, providers, models, keys or admin setup", () => {
    for (const banned of [
      "Workers AI", "Everypixel", "MusicAPI", "OpenRouter", "Groq",
      "ارائه‌دهنده", "کلید", "ساختار کاری", "مدل روی دستگاه", "آیا نام مدل",
      "مدل‌ها", "مدل ", "توکن", "API", "مدیر", "کلیدها", "رابط جمع می‌کند",
    ]) {
      expect(source, `public text must not contain: ${banned}`).not.toContain(banned);
    }
  });

  it("says guests can start without an account and get a free credit", () => {
    expect(source).toContain("بدون ثبت‌نام");
    expect(source).toContain("مهمان");
    expect(source).toContain("شروع مهمان");
  });

  it("explains that video and music cost separately from credits", () => {
    expect(source).toContain("ساخت فیلم و آهنگ");
    expect(source).toContain("هزینهٔ جدا");
    expect(source).toContain("تأیید مالک");
  });
});
