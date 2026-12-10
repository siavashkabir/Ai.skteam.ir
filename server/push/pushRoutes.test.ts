import { describe, expect, it } from "vitest";
import { parsePushRegistration } from "./pushRoutes";

const token = "f".repeat(64);
const deviceId = "device-1234";

describe("parsePushRegistration", () => {
  it("accepts a valid registration", () => {
    expect(parsePushRegistration({ token, deviceId, platform: "android" })).toEqual({
      token,
      deviceId,
      platform: "android",
    });
  });

  it("rejects a short token", () => {
    expect(parsePushRegistration({ token: "abc", deviceId, platform: "android" })).toBeNull();
  });

  it("rejects a token with spaces or control characters", () => {
    expect(parsePushRegistration({ token: `${"a".repeat(30)} b`, deviceId, platform: "android" })).toBeNull();
  });

  it("rejects a bad device id", () => {
    expect(parsePushRegistration({ token, deviceId: "short", platform: "android" })).toBeNull();
    expect(parsePushRegistration({ token, deviceId: "device id with space", platform: "android" })).toBeNull();
  });

  it("rejects an unknown platform", () => {
    expect(parsePushRegistration({ token, deviceId, platform: "symbian" })).toBeNull();
  });
});
