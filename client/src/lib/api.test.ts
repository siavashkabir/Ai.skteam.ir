import { describe, expect, it } from "vitest";
import { resolveApiPath } from "./api";

describe("client API path resolution", () => {
  it("preserves absolute API routes", () => {
    expect(resolveApiPath("/api/admin/providers")).toBe("/api/admin/providers");
    expect(resolveApiPath("/api/v1/conversations?limit=20")).toBe("/api/v1/conversations?limit=20");
  });

  it("prefixes only version-relative routes", () => {
    expect(resolveApiPath("/profile")).toBe("/api/v1/profile");
    expect(resolveApiPath("usage")).toBe("/api/v1/usage");
  });
});
