import { describe, expect, it } from "vitest";
import { ASSISTANT_IDENTITY, pickProfileText } from "./prompts";

describe("role prompts", () => {
  it("gives the member prompt to a member profile and the admin prompt to an admin", () => {
    expect(pickProfileText("member", { system_prompt: "member rules" })).toBe("member rules");
    expect(pickProfileText("admin", { system_prompt: "admin rules" })).toBe("admin rules");
  });

  it("never falls back to the old admin prompt for a member", () => {
    expect(pickProfileText("member", null, { system_prompt: "old admin rules" })).toBe("");
    expect(pickProfileText("admin", null, { system_prompt: "old admin rules" })).toBe("old admin rules");
  });

  it("ignores an empty profile and trims the text", () => {
    expect(pickProfileText("member", { system_prompt: "   " })).toBe("");
    expect(pickProfileText("admin", { system_prompt: "  x  " })).toBe("x");
  });

  it("bans the canned opening and the extra offer", () => {
    expect(ASSISTANT_IDENTITY).toContain("در خدمتم");
    expect(ASSISTANT_IDENTITY).toContain("چه می‌توانم برایتان انجام دهم");
    expect(ASSISTANT_IDENTITY).toContain("پیشنهاد کار اضافه");
  });
});
