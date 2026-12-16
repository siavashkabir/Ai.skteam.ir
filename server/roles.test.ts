import { describe, expect, it } from "vitest";
import { isAdminRole, profileKindFor, sameEmail, shouldPromoteOwner } from "./lib/roles";
import { pickContentScope, pickProfileText } from "./lib/prompts";

const memberProfile = { system_prompt: "متن پرامپت عضو." };
const adminProfile = { system_prompt: "متن پرامپت مدیر." };

/** What the chat builds for one account: the profile text and the scope for its role. */
function promptFor(role: string | null, profile: { system_prompt: string }) {
  const kind = profileKindFor(role);
  return {
    kind,
    text: pickProfileText(kind, profile),
    scope: pickContentScope(kind, kind === "admin" ? { audience: "بالای ۴۰ سال", openness: "clinical" } : undefined),
  };
}

describe("role from the database", () => {
  it("treats both admin roles as admin and everything else as member", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("super_admin")).toBe(true);
    expect(isAdminRole("member")).toBe(false);
    expect(isAdminRole(null)).toBe(false);
    expect(profileKindFor("super_admin")).toBe("owner");
    expect(profileKindFor("member")).toBe("member");
  });

  it("gives the admin account the admin prompt and the member account the member prompt", () => {
    const admin = promptFor("admin", adminProfile);
    const member = promptFor("member", memberProfile);
    expect(admin.kind).toBe("admin");
    expect(admin.text).toBe("متن پرامپت مدیر.");
    expect(admin.scope).toContain("سلامت جنسی");
    // The admin scope never gets the age/audience line; only the owner profile owns that field.
    expect(admin.scope).not.toContain("بالای ۴۰ سال");
    expect(member.kind).toBe("member");
    expect(member.text).toBe("متن پرامپت عضو.");
    expect(member.scope).not.toContain("سلامت جنسی");
    expect(member.scope).not.toContain("بالای ۴۰ سال");
  });

  it("repairs the owner row when it still says member", () => {
    expect(sameEmail(" Owner@SKTeam.ir ", "owner@skteam.ir")).toBe(true);
    expect(shouldPromoteOwner({ role: "member", email: "owner@skteam.ir", ownerEmail: "owner@skteam.ir" })).toBe(true);
    expect(shouldPromoteOwner({ role: "admin", email: "owner@skteam.ir", ownerEmail: "owner@skteam.ir" })).toBe(false);
    expect(shouldPromoteOwner({ role: "member", email: "other@skteam.ir", ownerEmail: "owner@skteam.ir" })).toBe(false);
    expect(shouldPromoteOwner({ role: "member", email: "x@y.z", ownerEmail: "" })).toBe(false);
  });
});
