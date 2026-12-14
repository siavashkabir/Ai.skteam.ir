import { describe, expect, it } from "vitest";
import { detectLanguage, expectedLanguage, hasForeignSentence, hasMixedSentence, languageInstruction, matchesLanguage } from "./language";
import { modelFingerprint } from "./fingerprint";

describe("answer language detection", () => {
  it("separates Persian from Arabic, which share a script", () => {
    expect(detectLanguage("سلام، امروز چه کاری می‌توانم برایت انجام دهم؟")).toBe("fa");
    expect(detectLanguage("مرحبا، كيف يمكنني مساعدتك اليوم في هذا العمل؟")).toBe("ar");
  });

  it("reads English and Turkish", () => {
    expect(detectLanguage("Hello, how can I help you with this task today?")).toBe("en");
    expect(detectLanguage("Merhaba, bugün size nasıl yardımcı olabilirim? Çok iyi görünüyor.")).toBe("tr");
  });

  it("accepts a language only when it matches the panel choice", () => {
    expect(matchesLanguage("fa", detectLanguage("این یک پاسخ فارسی است که باید پذیرفته شود."))).toBe(true);
    expect(matchesLanguage("fa", detectLanguage("هذه إجابة عربية يجب رفضها الآن."))).toBe(false);
    expect(matchesLanguage("en", detectLanguage("This answer is in English, so it passes."))).toBe(true);
    expect(matchesLanguage("fa", "unknown")).toBe(true);
  });

  it("follows the panel policy, and the user language when the policy is automatic", () => {
    expect(expectedLanguage("fa", "hello there friend")).toBe("fa");
    expect(expectedLanguage("en", "سلام حالت چطور است")).toBe("en");
    expect(expectedLanguage("user-language", "سلام، یک سؤال دارم")).toBe("fa");
    expect(expectedLanguage("user-language", "1234")).toBeNull();
  });

  it("rejects a whole sentence in the other language inside one answer", () => {
    const mixed = "یکی از ميزات پنل SK Team، همگی از مسئله‌های مربی و حرفه‌ای را ارائه می‌دهیم و برای هر عضو یک مسیر روشن می‌سازیم. The panel language is fixed and every answer must stay in this language.";
    expect(hasMixedSentence(mixed)).toBe(true);
    expect(hasForeignSentence(mixed, "fa")).toBe(true);
    // Technical names and short English phrases are normal in a Persian answer.
    const clean = "این پاسخ را با SK Team و API بساز. سپس فایل index.ts را ذخیره کن و دوباره اجرا کن.";
    expect(hasMixedSentence(clean)).toBe(false);
    expect(hasForeignSentence(clean, "fa")).toBe(false);
  });

  it("puts the rule in words for every language", () => {
    expect(languageInstruction("fa")).toContain("فارسی");
    expect(languageInstruction("en")).toContain("English");
    expect(languageInstruction("tr")).toContain("Türkçe");
    expect(languageInstruction("user-language")).toContain("زبان پیام آخر");
  });
});

describe("model fingerprint", () => {
  it("is stable, short and does not contain the model name", () => {
    const mark = modelFingerprint("some-model-name");
    expect(mark).toMatch(/^[0-9a-f]{8}$/);
    expect(mark).toBe(modelFingerprint("some-model-name"));
    expect(mark).not.toContain("some");
    expect(modelFingerprint("another-model")).not.toBe(mark);
  });
});
