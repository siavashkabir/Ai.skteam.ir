import { describe, expect, it } from "vitest";
import { getPlatform, isNativeApp } from "./platform";

describe("platform", () => {
  it("falls back to the web outside the app", () => {
    expect(isNativeApp()).toBe(false);
    expect(getPlatform()).toBe("web");
  });
});
