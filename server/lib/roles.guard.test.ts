import { describe, expect, it } from "vitest";
import { adminAllowedPath, canUseAdminPath, isOwnerRole, profileKindFor } from "./roles";
import { pickContentScope, pickProfileText } from "./prompts";

/** The model-management paths that belong to the owner alone. */
const OWNER_ONLY = [
  "/api/admin/providers",
  "/api/admin/providers/abc",
  "/api/admin/provider-keys",
  "/api/admin/provider-status",
  "/api/admin/models/routing",
  "/api/admin/models/catalog",
  "/api/admin/catalog/order",
  "/api/admin/catalog/models",
  "/api/admin/assistant-profiles",
  "/api/admin/assistant-profiles/owner",
  "/api/admin/assistant-profiles/admin",
  "/api/admin/ai-profile",
  "/api/admin/media-settings",
  "/api/admin/personas",
  "/api/admin/model-tests",
  "/api/admin/backup",
  "/api/admin/capabilities",
  "/api/admin/media-providers",
  "/api/admin/health",
  "/api/admin/unrestricted-models",
  "/api/admin/unrestricted-models/check",
  "/api/admin/unrestricted-models/select",
];

/** The small set a plain admin keeps. */
const ADMIN_ALLOWED = [
  "/api/admin/orders",
  "/api/admin/orders/1/approve",
  "/api/admin/inbox",
  "/api/admin/tickets/2",
  "/api/admin/members",
  "/api/admin/members/abc/quota",
  "/api/admin/credits",
  "/api/admin/billing/orders/9/approve",
  "/api/admin/mfa/factors",
];

describe("admin and owner are separate roles", () => {
  it("recognises only super_admin as the owner", () => {
    expect(isOwnerRole("super_admin")).toBe(true);
    expect(isOwnerRole("admin")).toBe(false);
    expect(profileKindFor("super_admin")).toBe("owner");
    expect(profileKindFor("admin")).toBe("admin");
  });

  it("closes every model path to a plain admin", () => {
    for (const path of OWNER_ONLY) {
      expect(canUseAdminPath("admin", path), path).toBe(false);
      expect(canUseAdminPath("super_admin", path), path).toBe(true);
    }
  });

  it("keeps orders, credit and the inbox open to a plain admin", () => {
    for (const path of ADMIN_ALLOWED) {
      expect(canUseAdminPath("admin", path), path).toBe(true);
      expect(canUseAdminPath("super_admin", path), path).toBe(true);
    }
  });

  it("closes everything to a member", () => {
    expect(canUseAdminPath("member", "/api/admin/orders")).toBe(false);
    expect(canUseAdminPath(null, "/api/admin/members")).toBe(false);
  });

  it("never treats a model route as an admin route by a prefix mistake", () => {
    expect(adminAllowedPath("/api/admin/orders-export")).toBe(false);
    expect(adminAllowedPath("/api/admin/models")).toBe(false);
    expect(adminAllowedPath("/api/public/orders")).toBe(false);
  });

  it("gives the admin its own prompt and no owner text", () => {
    const admin = pickProfileText("admin", { system_prompt: "" }, { system_prompt: "متن مالک" });
    expect(admin).not.toBe("متن مالک");
    expect(admin).not.toContain("متن مالک");
    expect(pickProfileText("owner", { system_prompt: "متن مالک" })).toBe("متن مالک");
  });

  it("never gives an admin the owner's free topic level", () => {
    expect(pickContentScope("admin", { openness: "free" })).not.toBe("");
    expect(pickContentScope("owner", { openness: "free" })).toBe("");
  });
});
