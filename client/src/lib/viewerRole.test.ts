import { describe, expect, it } from "vitest";
import { isOwnerMenuItem, menuVisible, panelRole, panelViewAllowed, roleAfterRefresh, safeAdminTab } from "./viewerRole";

describe("viewer role comes from the server only", () => {
  it("treats an unknown or missing role as member, never owner", () => {
    expect(panelRole(null)).toBe("member");
    expect(panelRole(undefined)).toBe("member");
    expect(panelRole("")).toBe("member");
    expect(panelRole("owner")).toBe("member");
    expect(panelRole("super_admin")).toBe("owner");
    expect(panelRole("admin")).toBe("admin");
  });

  it("shows no owner menu item to an admin", () => {
    for (const key of ["admin", "ownerPreview", "modelsProviders", "providers", "models", "routing", "catalog", "modelTest"]) {
      expect(isOwnerMenuItem(key), key).toBe(true);
      expect(menuVisible("admin", key), key).toBe(false);
      expect(menuVisible("owner", key), key).toBe(true);
      expect(menuVisible("member", key), key).toBe(false);
    }
  });

  it("keeps an admin on members or inbox, whatever tab was stored", () => {
    expect(safeAdminTab("admin", "models")).toBe("members");
    expect(safeAdminTab("admin", "routing")).toBe("members");
    expect(safeAdminTab("admin", "inbox")).toBe("inbox");
    expect(safeAdminTab("owner", "models")).toBe("models");
  });

  it("keeps the last role when a resume check fails or is offline", () => {
    expect(roleAfterRefresh("owner", { ok: false })).toBe("owner");
    expect(roleAfterRefresh("admin", { ok: false, role: "member" })).toBe("admin");
    expect(roleAfterRefresh("owner", { ok: true, role: "super_admin" })).toBe("owner");
    expect(roleAfterRefresh("owner", { ok: true, role: "member" })).toBe("member");
    expect(roleAfterRefresh("admin", { ok: true, role: null })).toBe("member");
  });

  it("allows the admin panel for owner and admin, and local models for the owner only", () => {
    expect(panelViewAllowed("owner", "admin")).toBe(true);
    expect(panelViewAllowed("owner", "localModels")).toBe(true);
    expect(panelViewAllowed("admin", "admin")).toBe(true);
    expect(panelViewAllowed("admin", "localModels")).toBe(false);
    expect(panelViewAllowed("member", "admin")).toBe(false);
    expect(panelViewAllowed("member", "localModels")).toBe(false);
    for (const view of ["chat", "settings", "coding", "usage", "inbox"]) {
      expect(panelViewAllowed("member", view)).toBe(true);
    }
  });
});
