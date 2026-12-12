import { describe, expect, it } from "vitest";
import { healthPercent, isPublicApiRoute, PUBLIC_API_ROUTES, routeStatus, worstStatus } from "./health";

describe("routeStatus", () => {
  it("accepts 401 as a registered route", () => {
    expect(routeStatus(401)).toEqual({ status: "ok", detail: expect.stringContaining("۴۰۱") });
    expect(routeStatus(403).status).toBe("ok");
  });

  it("fails a route that is not on this release", () => {
    expect(routeStatus(404).status).toBe("fail");
    expect(routeStatus(500).status).toBe("fail");
    expect(routeStatus(502).status).toBe("fail");
  });

  it("accepts a write route that rejects the empty probe body", () => {
    expect(routeStatus(400, { method: "POST", path: "/api/admin/x" }).status).toBe("ok");
    expect(routeStatus(422, { method: "POST", path: "/api/admin/x" }).status).toBe("ok");
  });

  it("still warns when a protected GET answers 200 without a token", () => {
    expect(routeStatus(200).status).toBe("warn");
    expect(routeStatus(200, { path: "/api/admin/members" }).status).toBe("warn");
  });

  it("treats the public routes as healthy when they answer 200", () => {
    for (const path of PUBLIC_API_ROUTES) {
      expect(isPublicApiRoute(path)).toBe(true);
      expect(routeStatus(200, { path, method: "GET" })).toEqual({ status: "ok", detail: expect.any(String) });
    }
    expect(PUBLIC_API_ROUTES).toContain("/api/health");
    expect(PUBLIC_API_ROUTES).toContain("/api/v1/meta");
  });

  it("treats readiness 503 as a warning, not a broken route", () => {
    expect(routeStatus(200, { path: "/api/health/ready" }).status).toBe("ok");
    expect(routeStatus(503, { path: "/api/health/ready" }).status).toBe("warn");
    expect(routeStatus(404, { path: "/api/health/ready" }).status).toBe("fail");
  });

  it("fails a public route that is broken", () => {
    expect(routeStatus(404, { path: "/api/health" }).status).toBe("fail");
    expect(routeStatus(500, { path: "/api/v1/meta" }).status).toBe("fail");
  });
});

describe("healthPercent", () => {
  it("counts ok as one, warn as half, fail as zero", () => {
    expect(healthPercent([])).toBe(0);
    expect(healthPercent([{ name: "a", status: "ok", detail: "" }])).toBe(100);
    expect(healthPercent([
      { name: "a", status: "ok", detail: "" },
      { name: "b", status: "warn", detail: "" },
      { name: "c", status: "fail", detail: "" },
    ])).toBe(50);
  });

  it("shows the worst status of a group", () => {
    expect(worstStatus([])).toBe("ok");
    expect(worstStatus([{ name: "a", status: "ok", detail: "" }, { name: "b", status: "warn", detail: "" }])).toBe("warn");
    expect(worstStatus([{ name: "a", status: "warn", detail: "" }, { name: "b", status: "fail", detail: "" }])).toBe("fail");
  });
});
