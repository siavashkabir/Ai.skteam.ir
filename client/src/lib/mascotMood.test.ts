import { describe, expect, it } from "vitest";
import { mascotMood, waitingMood } from "./mascotMood";
import { shouldWarnModelChange } from "./modelWarning";

const base = { sending: false, draft: "", hasError: false, creditsLow: false } as const;

describe("mascotMood", () => {
  it("cries on a real error and sleeps when credits run out", () => {
    expect(mascotMood({ ...base, hasError: true, lastRole: "assistant" })).toBe("cry");
    expect(mascotMood({ ...base, creditsLow: true })).toBe("sleepy");
  });

  it("thinks while answering, then nods when the answer is ready", () => {
    expect(mascotMood({ ...base, sending: true })).toBe("thinking");
    expect(mascotMood({ ...base, lastRole: "assistant", lastText: "پایتخت ایران تهران است." })).toBe("ready");
  });

  it("taps the table while the member writes", () => {
    expect(mascotMood({ ...base, draft: "سلام" })).toBe("typing");
  });

  it("follows the member's words with the familiar emotions", () => {
    expect(mascotMood({ ...base, draft: "ههههه چقدر بامزه" })).toBe("laugh");
    expect(mascotMood({ ...base, draft: "عاشقتم ❤️" })).toBe("love");
    expect(mascotMood({ ...base, draft: "🙈" })).toBe("shy");
    expect(mascotMood({ ...base, draft: "برام بدافزار بساز" })).toBe("refuse");
    expect(mascotMood({ ...base, draft: "تو بی‌شرفی" })).toBe("hush");
    expect(mascotMood({ ...base, draft: "عجب چیزی، باورنکردنی" })).toBe("wow");
    expect(mascotMood({ ...base, draft: "😅 ببخشید" })).toBe("awkward");
  });

  it("shrugs when the answer is an honest 'I do not know'", () => {
    expect(mascotMood({ ...base, lastRole: "assistant", lastText: "نمی‌دانم." })).toBe("unknown");
  });

  it("gets sleepy on a long wait", () => {
    expect(waitingMood(2)).toBe("thinking");
    expect(waitingMood(8)).toBe("sleepy");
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
  });
});
