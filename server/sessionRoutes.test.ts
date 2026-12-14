import { describe, expect, it } from "vitest";
import { describeClient, IDLE_REVOKE_DAYS, MAX_SESSIONS } from "./sessionRoutes";

describe("session description", () => {
  it("reads an iPhone with Safari in Persian", () => {
    expect(describeClient("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Version/17.0 Safari/605.1.15")).toEqual({ device: "آیفون", browser: "سافاری" });
  });

  it("reads an Android phone with Chrome", () => {
    expect(describeClient("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/121.0 Mobile Safari/537.36")).toEqual({ device: "اندروید", browser: "کروم" });
  });

  it("prefers Edge over Chrome on Windows", () => {
    expect(describeClient("Mozilla/5.0 (Windows NT 10.0) Chrome/121.0 Edg/121.0")).toEqual({ device: "ویندوز", browser: "Edge" });
  });

  it("keeps the old-session and list limits", () => {
    expect(IDLE_REVOKE_DAYS).toBe(30);
    expect(MAX_SESSIONS).toBeGreaterThan(0);
  });
});
