import { describe, expect, it } from "vitest";
import { mascotMood } from "./mascotMood";
import { shouldWarnModelChange } from "./modelWarning";

describe("mascotMood", () => {
  it("frowns on a real error and gets sleepy when credits run out", () => {
    expect(mascotMood({ sending: false, draft: "", hasError: true, creditsLow: false, lastRole: "assistant" })).toBe("error");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: true })).toBe("lowcredit");
  });

  it("thinks while answering, then nods when the answer is ready", () => {
    expect(mascotMood({ sending: true, draft: "", hasError: false, creditsLow: false })).toBe("thinking");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: false, lastRole: "assistant", lastText: "پایتخت ایران تهران است." })).toBe("ready");
  });

  it("taps the table while the member writes, and shrugs for an honest 'I do not know'", () => {
    expect(mascotMood({ sending: false, draft: "سلام", hasError: false, creditsLow: false })).toBe("typing");
    expect(mascotMood({ sending: false, draft: "ب", hasError: false, creditsLow: false })).toBe("typing");
    expect(mascotMood({ sending: false, draft: "", hasError: false, creditsLow: false, lastRole: "assistant", lastText: "نمی‌دانم." })).toBe("unknown");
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
