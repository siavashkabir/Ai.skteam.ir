import { describe, expect, it } from "vitest";
import { mascotMood } from "./mascotMood";
import { shouldWarnModelChange } from "./modelWarning";

describe("mascotMood", () => {
  it("looks sad on a real error or an empty purse", () => {
    expect(mascotMood({ sending: false, draft: "", hasError: true, creditsLow: false, lastRole: "assistant" })).toBe("sad");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: true })).toBe("sad");
  });

  it("follows the chat: thinking, then happy after an answer", () => {
    expect(mascotMood({ sending: true, draft: "", hasError: false, creditsLow: false })).toBe("curious");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: false, lastRole: "assistant" })).toBe("happy");
  });

  it("is curious for a question and surprised for a tiny request", () => {
    expect(mascotMood({ sending: false, draft: "چرا؟", hasError: false, creditsLow: false })).toBe("curious");
    expect(mascotMood({ sending: false, draft: "ب", hasError: false, creditsLow: false })).toBe("surprised");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: false })).toBe("idle");
  });
});

describe("shouldWarnModelChange", () => {
  it("warns only when the panel default really changed between two answers", () => {
    expect(shouldWarnModelChange([
      { role: "assistant", panelFingerprint: "aaaa" },
      { role: "user" },
      { role: "assistant", panelFingerprint: "bbbb" },
    ])).toBe(true);
    expect(shouldWarnModelChange([
      { role: "assistant", panelFingerprint: "aaaa" },
      { role: "assistant", panelFingerprint: "aaaa" },
    ])).toBe(false);
  });

  it("stays quiet with one answer, and on a substitute model after a failure", () => {
    expect(shouldWarnModelChange([{ role: "assistant", panelFingerprint: "aaaa" }])).toBe(false);
    expect(shouldWarnModelChange([])).toBe(false);
    // The answer came from another model, but the panel default never changed.
    expect(shouldWarnModelChange([
      { role: "assistant", panelFingerprint: "aaaa" },
      { role: "assistant", panelFingerprint: "aaaa" },
    ])).toBe(false);
  });
});
