import { describe, expect, it } from "vitest";
import { ASSISTANT_IDENTITY, pickProfileText } from "./prompts";
import { ASSISTANT_DEFAULTS } from "./assistantDefaults";

describe("role prompts", () => {
  it("gives the member prompt to a member profile and the admin prompt to an admin", () => {
    expect(pickProfileText("member", { system_prompt: "member rules" })).toBe("member rules");
    expect(pickProfileText("admin", { system_prompt: "admin rules" })).toBe("admin rules");
  });

  it("uses the default of the same role for an empty row and ignores the old single prompt", () => {
    const owner = pickProfileText("owner", null, { system_prompt: "old admin rules" });
    const admin = pickProfileText("admin", null, { system_prompt: "old admin rules" });
    const member = pickProfileText("member", null, { system_prompt: "old admin rules" });
    expect(owner).not.toBe("old admin rules");
    expect(admin).not.toBe("old admin rules");
    expect(new Set([owner, admin, member]).size).toBe(3);
  });

  it("ignores an empty profile and trims the text", () => {
    expect(pickProfileText("member", { system_prompt: "   " })).toBe(ASSISTANT_DEFAULTS.member.systemPrompt);
    expect(pickProfileText("admin", { system_prompt: "  x  " })).toBe("x");
  });

  it("bans the canned opening and the extra offer", () => {
    expect(ASSISTANT_IDENTITY).toContain("در خدمتم");
    expect(ASSISTANT_IDENTITY).toContain("چه می‌توانم برایتان انجام دهم");
    expect(ASSISTANT_IDENTITY).toContain("پیشنهاد کار اضافه");
  });
});
