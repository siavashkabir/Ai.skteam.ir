import { describe, expect, it, vi } from "vitest";
import { isOwnerMenuItem, loadViewerRole, menuVisible, panelRole, panelViewAllowed, roleAfterRefresh, safeAdminTab } from "./viewerRole";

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
    expect(safeAdminTab("admin", "instagram")).toBe("instagram");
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

describe("role lookup survives a transient first-load failure", () => {
  const response = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body as { role?: string | null },
  });
  const fast = { retryDelaysMs: [0, 0], wait: async () => undefined, requestTimeoutMs: 1000 };

  it("retries a network error and returns the owner role", async () => {
    const request = vi.fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response(200, { role: "super_admin" }));
    const outcome = await loadViewerRole(request, fast);
    expect(outcome).toEqual({ ok: true, role: "owner", attempts: 2 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("retries a 5xx role response and then returns the owner role", async () => {
    const request = vi.fn()
      .mockResolvedValueOnce(response(502, { error: "ROLE_READ_FAILED" }))
      .mockResolvedValueOnce(response(200, { role: "super_admin" }));
    const outcome = await loadViewerRole(request, fast);
    expect(outcome).toEqual({ ok: true, role: "owner", attempts: 2 });
  });

  it("does not treat a transient failure as a member role", async () => {
    const request = vi.fn().mockRejectedValue(new Error("offline"));
    const outcome = await loadViewerRole(request, fast);
    expect(outcome).toEqual({ ok: false, transient: true, attempts: 3 });
  });

  it("stops at once on 401 and reports a non-transient answer", async () => {
    const request = vi.fn().mockResolvedValue(response(401, { error: "UNAUTHORIZED" }));
    const outcome = await loadViewerRole(request, fast);
    expect(outcome).toEqual({ ok: false, transient: false, attempts: 1 });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
