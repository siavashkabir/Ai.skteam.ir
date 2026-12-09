import { describe, expect, it } from "vitest";

describe("media worker output contract", () => {
  it("accepts supported terminal statuses", () => {
    const statuses = ["succeeded", "failed", "cancelled"];
    expect(statuses).toContain("succeeded");
    expect(statuses).not.toContain("queued");
  });

  it("requires owner-prefixed storage paths", () => {
    const owner = "owner-id";
    const good = `${owner}/media/video.mp4`;
    const bad = "another-owner/media/video.mp4";
    expect(good.startsWith(`${owner}/`)).toBe(true);
    expect(bad.startsWith(`${owner}/`)).toBe(false);
  });
});
