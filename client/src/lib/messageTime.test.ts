import { describe, expect, it } from "vitest";
import { afterEach, vi } from "vitest";
import { browserTimeZone, formatMessageTime, storedTimeZone, userTimeZone, zoneName } from "./messageTime";

afterEach(() => { vi.unstubAllGlobals(); });

describe("chat message time", () => {
  it("shows the time and zone name for a message from today", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const text = formatMessageTime("2026-12-25T11:05:00.000Z", { now, timeZone: "Asia/Tehran", language: "en" });
    expect(text).toBe("14:35 · Tehran");
  });

  it("adds the date for older messages", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const text = formatMessageTime("2026-12-23T10:00:00.000Z", { now, timeZone: "Asia/Tehran", language: "en" });
    expect(text).toBe("Dec 23, 2026 · 13:30 · Tehran");
  });

  it("uses the user's zone for the date, not the UTC date", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const text = formatMessageTime("2026-12-25T22:00:00.000Z", { now, timeZone: "Asia/Tehran", language: "en" });
    expect(text).toBe("Dec 26, 2026 · 01:30 · Tehran");
  });

  it("works for other regions and keeps the region name", () => {
    const now = new Date("2026-12-25T12:00:00.000Z");
    const text = formatMessageTime("2026-12-25T06:05:00.000Z", { now, timeZone: "America/New_York", language: "en" });
    expect(text).toBe("01:05 · New York");
    expect(zoneName("Europe/Istanbul")).toBe("Istanbul");
    expect(zoneName("UTC")).toBe("UTC");
  });

  it("returns nothing for an invalid date and falls back safely for an unknown zone", () => {
    expect(formatMessageTime("not-a-date", { timeZone: "Asia/Tehran" })).toBe("");
    expect(formatMessageTime(undefined)).toBe("");
    const fallback = formatMessageTime("2026-12-25T11:05:00.000Z", { now: new Date("2026-12-25T12:00:00.000Z"), timeZone: "Mars/Phobos", language: "en" });
    expect(fallback).toContain("·");
    expect(typeof browserTimeZone()).toBe("string");
  });

  it("uses the zone the user picked and falls back to the browser or Tehran for the owner", () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => { memory.set(key, value); },
      removeItem: (key: string) => { memory.delete(key); },
    });
    expect(storedTimeZone()).toBeNull();
    expect(userTimeZone(false)).toBe(browserTimeZone());
    expect(userTimeZone(true)).toBe("Asia/Tehran");
    memory.set("sk-timezone", "America/New_York");
    expect(userTimeZone(true)).toBe("America/New_York");
    memory.set("sk-timezone", "Mars/Phobos");
    expect(storedTimeZone()).toBeNull();
    expect(userTimeZone(true)).toBe("Asia/Tehran");
  });
});
