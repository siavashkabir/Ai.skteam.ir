import { describe, expect, it } from "vitest";
import { makeWorkspaceSlug, slugFrom } from "./slug";

describe("workspace slug", () => {
  it("keeps a latin name readable", () => {
    expect(slugFrom("SK Control Room")).toBe("sk-control-room");
  });

  it("never returns an empty slug for a Persian-only name", () => {
    // The old code sent "" here, so the server answered INVALID_WORKSPACE and nothing was saved.
    expect(slugFrom("پروژه من")).toBe("");
    const slug = makeWorkspaceSlug("پروژه من", "abcdef12-3456");
    expect(slug).toBe("ws-abcdef");
  });

  it("adds a short tail so two equal names never collide", () => {
    const first = makeWorkspaceSlug("Demo", "11111111");
    const second = makeWorkspaceSlug("Demo", "22222222");
    expect(first).toBe("demo-111111");
    expect(second).toBe("demo-222222");
    expect(first).not.toBe(second);
  });

  it("stays inside the 48 character column limit", () => {
    const slug = makeWorkspaceSlug("a".repeat(120), "ffffffff");
    expect(slug.length).toBeLessThanOrEqual(48);
  });
});
