import { describe, expect, it } from "vitest";
import { asciiBlock, looksLikeAsciiArt } from "./asciiArt";

const tree = `  root
   |
  +-- a
  +-- b`;

const box = `┌──────┐
│ test │
└──────┘`;

describe("ascii art in the chat", () => {
  it("recognises a drawn shape, not a normal paragraph", () => {
    expect(looksLikeAsciiArt(tree)).toBe(true);
    expect(looksLikeAsciiArt(box)).toBe(true);
    expect(looksLikeAsciiArt("سلام، حالت چطور است؟\nامروز هوا خوب است.")).toBe(false);
    expect(looksLikeAsciiArt("یک خط")).toBe(false);
  });

  it("never treats Persian text as a diagram, even with markdown or tables", () => {
    const longPersian = "این یک جواب طولانی فارسی است.\n\n**نکتهٔ مهم:** برای بهتر شدن نتیجه، این کارها را انجام بده:\n- اول هدف را بنویس\n- بعد قدم‌ها را ردیف کن\n- آخر نتیجه را بررسی کن";
    expect(looksLikeAsciiArt(longPersian)).toBe(false);
    expect(looksLikeAsciiArt("| ستون | مقدار |\n|---|---|\n| الف | ۱ |")).toBe(false);
    expect(looksLikeAsciiArt("┌──────┐\n│ سلام │\n└──────┘")).toBe(false);
  });

  it("does not mistake long markdown for a diagram", () => {
    const markdown = "## عنوان\n\nاین متن **پررنگ** است و [لینک](https://example.com) دارد.\n\n1. قدم اول\n2. قدم دوم";
    expect(looksLikeAsciiArt(markdown)).toBe(false);
    const english = "# Plan\n\n**Step one:** write the goal clearly.\n\n- First item with a long sentence\n- Second item with a long sentence";
    expect(looksLikeAsciiArt(english)).toBe(false);
    expect(looksLikeAsciiArt("This is a normal answer with a dash - inside.\nAnd a second line with more words.")).toBe(false);
  });

  it("accepts drawings with arrows and spaced boxes", () => {
    const arrows = "┌─────┐      ┌─────┐\n│  A  │ ---> │  B  │\n└─────┘      └─────┘";
    expect(looksLikeAsciiArt(arrows)).toBe(true);
    const steps = "  +------+\n  | step | --> done\n  +------+";
    expect(looksLikeAsciiArt(steps)).toBe(true);
  });

  it("keeps every line and every space", () => {
    expect(asciiBlock(`${tree}\n\n`)).toBe(tree);
    expect(asciiBlock("  a  b\n  c  d").split("\n")[0]).toBe("  a  b");
  });
});
