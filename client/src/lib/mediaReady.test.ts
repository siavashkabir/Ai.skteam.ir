import { describe, expect, it } from "vitest";
import { mediaReadyMessage } from "./mediaReady";

describe("media ready message", () => {
  it("says the provider is not connected", () => {
    expect(mediaReadyMessage("NO_MEDIA_PROVIDER")).toContain("وصل نشده");
  });

  it("says the key is not healthy", () => {
    expect(mediaReadyMessage("NO_MEDIA_KEY")).toContain("کلید");
  });

  it("always returns a Persian sentence", () => {
    for (const reason of ["NO_MEDIA_PROVIDER", "NO_MEDIA_KEY", "SERVER_NOT_CONFIGURED", "OTHER", null]) {
      expect(mediaReadyMessage(reason)).toMatch(/[\u0600-\u06FF]/);
    }
  });
});
