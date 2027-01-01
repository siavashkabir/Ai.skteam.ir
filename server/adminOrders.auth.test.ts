import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { ApiError } from "./lib/api";

const mocks = vi.hoisted(() => ({
  authenticateSupabaseRequest: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));

vi.mock("./supabase", () => mocks);

import { registerAdminRoutes } from "./admin";

describe("admin order actions authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authenticateSupabaseRequest.mockResolvedValue({
      user: { id: "123e4567-e89b-12d3-a456-426614174000", email: "member@example.test" },
      client: {
        from: () => ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { role: "member", suspended_at: null }, error: null }),
            }),
          }),
        }),
      },
    });
  });

  it.each(["approve", "reject"])("returns 403 to a member on the %s route", async action => {
    const app = new Hono();
    app.onError((error, c) => {
      if (error instanceof ApiError) return c.json({ error: error.code }, error.status as 403);
      return c.json({ error: "INTERNAL_ERROR" }, 500);
    });
    registerAdminRoutes(app);
    const response = await app.request(
      `/api/admin/orders/123e4567-e89b-12d3-a456-426614174001/${action}`,
      { method: "POST", headers: { authorization: "Bearer member-token" } },
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: "FORBIDDEN" });
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});
