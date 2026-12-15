import { describe, expect, it } from "vitest";
import { canSeeMenu, panelRole } from "./panelRole";

describe("panel role from the database", () => {
  it("never turns an unknown role into an owner", () => {
    expect(panelRole(null)).toBe("member");
    expect(panelRole(undefined)).toBe("member");
    expect(panelRole("")).toBe("member");
    expect(panelRole("owner")).toBe("member");
    expect(panelRole("super_admin")).toBe("owner");
    expect(panelRole("admin")).toBe("admin");
  });

  it("closes owner menu keys to an admin", () => {
    expect(canSeeMenu("admin", "modelsProviders")).toBe(false);
    expect(canSeeMenu("admin", "ownerPreview")).toBe(false);
    expect(canSeeMenu("admin", "membersQuota")).toBe(true);
    expect(canSeeMenu("admin", "inbox")).toBe(true);
    expect(canSeeMenu("owner", "modelsProviders")).toBe(true);
  });
});
