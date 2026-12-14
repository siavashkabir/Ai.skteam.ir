import { describe, expect, it } from "vitest";
import { answerProblem, isBrokenAnswer, isRefusal } from "./answerQuality";

describe("answer quality", () => {
  it("accepts normal prose", () => {
    const answer = "برای شروع، یک فهرست کوتاه بنویس. سپس هر مورد را جدا بررسی کن و نتیجه را ذخیره کن. این کار وقت شما را کم می‌کند.";
    expect(answerProblem(answer)).toBeNull();
    expect(isBrokenAnswer(answer)).toBe(false);
  });

  it("accepts a fenced code answer", () => {
    const answer = "کد زیر را در فایل بگذارید:\n\n```js\nconst a = 1;\nif (a) {\n  run();\n}\n```\n\nسپس اجرا کنید.";
    expect(answerProblem(answer)).toBeNull();
  });

  it("accepts a markdown table", () => {
    const answer = [
      "| نام | مقدار |",
      "| --- | --- |",
      "| a | 1 |",
      "| b | 2 |",
      "| c | 3 |",
    ].join("\n");
    expect(answerProblem(answer)).toBeNull();
  });

  it("rejects the broken fragment answer from the screenshot", () => {
    const answer = "لاز. رای: آخر، بیر:\nمن تو را امش و با دل با حرف ساده تا صدم.\nمیان شب هم بده — لوز:\nمگر بس.\nاین باری و «دیگر شعر نیست».\nتخیلت گاها سرری باد:";
    expect(answerProblem(answer)).toBe("FRAGMENTED");
    expect(isBrokenAnswer(answer)).toBe(true);
  });

  it("rejects a Persian answer with a whole English sentence mixed in", () => {
    const answer = "یکی از ميزات پنل SK Team، همگی از مسئله‌های مربی و حرفه‌ای را ارائه می‌دهیم و برای هر عضو یک مسیر روشن می‌سازیم. The panel language is fixed and every answer must stay in this language.";
    expect(answerProblem(answer)).toBe("MIXED_LANGUAGE");
    expect(isBrokenAnswer(answer)).toBe(true);
  });

  it("accepts a Persian answer that names a tool or a file in Latin letters", () => {
    const answer = "این پاسخ را با SK Team و API بساز. سپس فایل index.ts را ذخیره کن و دوباره اجرا کن.";
    expect(answerProblem(answer)).toBeNull();
  });

  it("rejects letters with no sentence", () => {
    const answer = "می‌خواهم بدانی که این موضوع بسیار مهم است و باید آن را جدی بگیری چون بدون آن هیچ کاری درست پیش نمی‌رود و همیشه مشکل ایجاد می‌شود برای همه کسانی که این مسیر را انتخاب می‌کنند";
    expect(answerProblem(answer)).toBe("NO_SENTENCES");
  });

  it("rejects text that is mostly symbols", () => {
    const answer = "//\\:::||| ### /// ... ::||| //\\ === --- ... /// ||| ### /// ... ::||| //\\ === --- ... /// |||";
    expect(answerProblem(answer)).toBe("GIBBERISH");
  });

  it("reports empty text", () => {
    expect(answerProblem("   ")).toBe("NO_TEXT");
  });

  it("knows an honest refusal and does not mistake a normal answer for it", () => {
    expect(isRefusal("نمی‌توانم این را بسازم؛ نوشتن متن در این مورد را انجام نمی‌دهم.")).toBe(true);
    expect(isRefusal("I can't help with that request.")).toBe(true);
    expect(isRefusal("این پاسخ را با SK Team و API بساز. سپس فایل index.ts را ذخیره کن و دوباره اجرا کن.")).toBe(false);
    // A long answer that merely says it cannot do one small step is not a refusal.
    expect(isRefusal("نمی‌توانم این بخش را خودکار کنم. " + "برای ادامه این مرحله را دستی انجام بده و سپس ذخیره کن. ".repeat(20))).toBe(false);
  });
});
