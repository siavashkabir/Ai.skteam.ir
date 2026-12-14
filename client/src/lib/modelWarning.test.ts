import { describe, expect, it } from "vitest";
import { shouldWarnModelChange } from "./modelWarning";

describe("model change bar", () => {
  it("warns when the panel default really changed between two answers", () => {
    expect(shouldWarnModelChange([
      { role: "user" },
      { role: "assistant", panelFingerprint: "aaaa" },
      { role: "user" },
      { role: "assistant", panelFingerprint: "bbbb" },
    ])).toBe(true);
  });

  it("stays quiet when a fallback answer came from another model but the panel default did not change", () => {
    // `panelFingerprint` is the panel default, so both answers carry the same mark.
    expect(shouldWarnModelChange([
      { role: "assistant", panelFingerprint: "aaaa" },
      { role: "assistant", panelFingerprint: "aaaa" },
    ])).toBe(false);
  });

  it("stays quiet with one answer, no answers, or a member-only change", () => {
    expect(shouldWarnModelChange([{ role: "assistant", panelFingerprint: "aaaa" }])).toBe(false);
    expect(shouldWarnModelChange([])).toBe(false);
    expect(shouldWarnModelChange([{ role: "assistant", panelFingerprint: "aaaa" }, { role: "user", panelFingerprint: "bbbb" }])).toBe(false);
  });

  it("ignores a missing mark", () => {
    expect(shouldWarnModelChange([{ role: "assistant", panelFingerprint: null }, { role: "assistant", panelFingerprint: "bbbb" }])).toBe(false);
  });
});
