import { describe, expect, it } from "vitest";
import { summarizeUsage } from "./usageSummary";
import type { UsageBreakdownRow } from "../turso";

const row = (day: string, category: string, tokens: number, requests = 1): UsageBreakdownRow => ({
  day, category, model: "hidden-model", requests, tokens, credits: Math.ceil(tokens / 1000), failures: 0,
});

describe("summarizeUsage", () => {
  it("adds today and the week, and keeps model names out", () => {
    const view = summarizeUsage([
      row("2026-12-11", "chat", 2000, 2),
      row("2026-12-11", "image", 500),
      row("2026-12-10", "chat", 1000),
    ], "2026-12-11");
    expect(view.today).toEqual({ requests: 3, tokens: 2500, credits: 3 });
    expect(view.week).toEqual({ requests: 4, tokens: 3500, credits: 4 });
    expect(view.categories.map(item => item.category)).toEqual(["chat", "image"]);
    expect(JSON.stringify(view)).not.toContain("hidden-model");
  });

  it("lists days newest first and ignores upload logging", () => {
    const view = summarizeUsage([
      row("2026-12-09", "chat", 10),
      row("2026-12-11", "upload", 0),
      row("2026-12-10", "coding", 20),
    ], "2026-12-11");
    expect(view.days.map(item => item.day)).toEqual(["2026-12-10", "2026-12-09"]);
    expect(view.week.tokens).toBe(30);
  });

  it("returns zeros when nothing was used, not an error", () => {
    const view = summarizeUsage([], "2026-12-11");
    expect(view.today.tokens).toBe(0);
    expect(view.week.requests).toBe(0);
    expect(view.days).toEqual([]);
  });
});
