import { describe, expect, it } from "vitest";
import { healthPercent, routeStatus, worstStatus } from "./health";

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

  it("only warns when the route validates input before auth", () => {
    expect(routeStatus(400).status).toBe("warn");
    expect(routeStatus(200).status).toBe("warn");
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
