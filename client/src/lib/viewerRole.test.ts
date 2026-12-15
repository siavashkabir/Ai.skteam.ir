import { describe, expect, it } from "vitest";
import { isOwnerMenuItem, menuVisible, panelRole, safeAdminTab } from "./viewerRole";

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
});
