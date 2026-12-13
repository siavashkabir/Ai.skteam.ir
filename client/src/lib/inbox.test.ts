import { describe, expect, it } from "vitest";
import { countUnread } from "./inbox";

describe("inbox badge", () => {
  it("counts only unread messages", () => {
    expect(countUnread([{ read_at: null }, { read_at: "2026-12-13T10:00:00Z" }, {}])).toBe(2);
  });

  it("is zero for an empty or missing list", () => {
    expect(countUnread([])).toBe(0);
    expect(countUnread(null)).toBe(0);
    expect(countUnread(undefined)).toBe(0);
  });
});
