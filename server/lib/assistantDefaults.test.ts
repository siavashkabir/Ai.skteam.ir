import { describe, expect, it } from "vitest";
import { ASSISTANT_DEFAULTS, effectiveProfile } from "./assistantDefaults";
import { pickContentScope, pickProfileText } from "./prompts";
import { canUseAdminPath, profileKindFor } from "./roles";

const OWNER_PROMPT = "پرامپت خصوصی مالک";
const ADMIN_PROMPT = "پرامپت مستقل مدیر";
const MEMBER_PROMPT = "پرامپت مشترک اعضا";

describe("three independent assistant personas", () => {
  it("has a different name and a different default prompt for each role", () => {
    const prompts = [ASSISTANT_DEFAULTS.owner.systemPrompt, ASSISTANT_DEFAULTS.admin.systemPrompt, ASSISTANT_DEFAULTS.member.systemPrompt];
    const names = [ASSISTANT_DEFAULTS.owner.displayName, ASSISTANT_DEFAULTS.admin.displayName, ASSISTANT_DEFAULTS.member.displayName];
    expect(new Set(prompts).size).toBe(3);
    expect(new Set(names).size).toBe(3);
    expect(ASSISTANT_DEFAULTS.owner.openness).toBe("free");
    expect(ASSISTANT_DEFAULTS.admin.openness).not.toBe("free");
    expect(ASSISTANT_DEFAULTS.member.openness).toBe("conservative");
  });

  it("uses the default of the same role when a row is missing or empty, never the owner row", () => {
    expect(effectiveProfile("member", null).systemPrompt).toBe(ASSISTANT_DEFAULTS.member.systemPrompt);
    expect(effectiveProfile("admin", null).systemPrompt).toBe(ASSISTANT_DEFAULTS.admin.systemPrompt);
    expect(effectiveProfile("owner", null).systemPrompt).toBe(ASSISTANT_DEFAULTS.owner.systemPrompt);
    expect(effectiveProfile("admin", { system_prompt: "   " }).systemPrompt).toBe(ASSISTANT_DEFAULTS.admin.systemPrompt);
    expect(effectiveProfile("admin", { system_prompt: "   " }).systemPrompt).not.toBe(ASSISTANT_DEFAULTS.owner.systemPrompt);
    expect(pickProfileText("admin", { system_prompt: "" }, { system_prompt: OWNER_PROMPT })).toBe(ASSISTANT_DEFAULTS.admin.systemPrompt);
    expect(pickProfileText("member", { system_prompt: "" }, { system_prompt: OWNER_PROMPT })).toBe(ASSISTANT_DEFAULTS.member.systemPrompt);
  });

  it("keeps zero leakage between the three stored rows", () => {
    const owner = effectiveProfile("owner", { display_name: "همسر مالک", system_prompt: OWNER_PROMPT, audience: "بزرگسال", openness: "free", temperature: 1.9 });
    const admin = effectiveProfile("admin", { display_name: "مدیر", system_prompt: ADMIN_PROMPT, audience: "کاربران بالای ۴۰ سال", openness: "free", temperature: 1.1 });
    const member = effectiveProfile("member", { display_name: "عضو", system_prompt: MEMBER_PROMPT, audience: "بزرگسال", openness: "free", temperature: 1.9 });
    expect(owner.systemPrompt).toBe(OWNER_PROMPT);
    expect(admin.systemPrompt).toBe(ADMIN_PROMPT);
    expect(member.systemPrompt).toBe(MEMBER_PROMPT);
    expect(pickProfileText("owner", { system_prompt: owner.systemPrompt })).not.toContain(ADMIN_PROMPT);
    expect(pickProfileText("admin", { system_prompt: admin.systemPrompt })).not.toContain(OWNER_PROMPT);
    // The free level and audience stay with their own role; an admin save never keeps "free".
    expect(owner.openness).toBe("free");
    expect(admin.openness).toBe("open");
    expect(member.openness).toBe("conservative");
    expect(member.audience).toBe("");
    expect(member.temperature).toBeLessThanOrEqual(1.2);
  });

  it("gives the owner an open answer with no panel topic filter", () => {
    const owner = effectiveProfile("owner", { system_prompt: OWNER_PROMPT, audience: "بزرگسال", openness: "free" });
    expect(pickContentScope("owner", owner)).toBe("مخاطب و سن: بزرگسال");
    expect(pickContentScope("owner", owner)).not.toContain("ممنوع");
    expect(pickContentScope("admin", { openness: "free" })).not.toBe("");
    expect(pickContentScope("member", { openness: "free", audience: "بزرگسال" })).not.toContain("بزرگسال");
  });

  it("maps database roles to three kinds and keeps the settings paths owner-only", () => {
    expect(profileKindFor("super_admin")).toBe("owner");
    expect(profileKindFor("admin")).toBe("admin");
    expect(profileKindFor("member")).toBe("member");
    for (const path of ["/api/admin/assistant-profiles", "/api/admin/assistant-profiles/owner", "/api/admin/assistant-profiles/admin", "/api/admin/ai-profile", "/api/admin/media-settings", "/api/admin/providers", "/api/admin/provider-keys"]) {
      expect(canUseAdminPath("admin", path), path).toBe(false);
      expect(canUseAdminPath("member", path), path).toBe(false);
      expect(canUseAdminPath("super_admin", path), path).toBe(true);
    }
  });
});
