import { describe, expect, it } from "vitest";
import { formatShortTime, shortAction } from "./shortTime";

const now = new Date("2026-12-15T12:00:00.000Z");

describe("short event time", () => {
  it("says now for a very fresh event", () => {
    expect(formatShortTime(new Date(now.getTime() - 20_000).toISOString(), now)).toBe("الان");
  });

  it("counts minutes and hours", () => {
    expect(formatShortTime(new Date(now.getTime() - 5 * 60_000).toISOString(), now)).toContain("دقیقه پیش");
    expect(formatShortTime(new Date(now.getTime() - 3 * 3600_000).toISOString(), now)).toContain("ساعت پیش");
  });

  it("shows a short date for an old event and nothing for a broken value", () => {
    expect(formatShortTime("2026-09-01T10:00:00.000Z", now)).not.toBe("");
    expect(formatShortTime("not-a-date", now)).toBe("");
  });

  it("translates a known action and keeps an unknown one", () => {
    expect(shortAction("chat.route_failed")).toBe("شکست مسیریابی مدل");
    expect(shortAction("admin.unknown.thing")).toBe("admin.unknown.thing");
  });
});
