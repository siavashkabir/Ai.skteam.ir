import { describe, expect, it } from "vitest";
import { ASSISTANT_IDENTITY, LANGUAGES, TONES, styleInstructions } from "./prompts";

describe("assistant identity rule", () => {
  it("always names only the SK Team panel assistant", () => {
    expect(ASSISTANT_IDENTITY).toContain("دستیار هوشمند پنل SK Team هستم");
    // The fixed answer is the only identity the model may give.
    expect(ASSISTANT_IDENTITY).toContain("تنها استثنا");
    expect(ASSISTANT_IDENTITY).toContain("خودت را معرفی نکن");
    expect(ASSISTANT_IDENTITY).not.toMatch(/gpt|openai|anthropic|gemini|claude/i);
  });
});

describe("style instructions", () => {
  it("maps tone and language to one prompt part each", () => {
    const text = styleInstructions({ tone: "short", language_policy: "fa", response_style: "detailed" });
    expect(text).toContain(TONES.short);
    expect(text).toContain(TONES.full);
    expect(text).toContain(LANGUAGES.fa);
  });

  it("falls back to the user's language and no tone for unknown values", () => {
    const text = styleInstructions({ tone: "unknown", language_policy: "kl" });
    expect(text).toBe(LANGUAGES["user-language"]);
  });
});
