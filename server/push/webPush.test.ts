import { describe, expect, it } from "vitest";
import { base64UrlToBytes, bytesToBase64Url, vapidJwtParts } from "./webPush";
import { decodeSubscription } from "./sendPush";

describe("web push helpers", () => {
  it("round-trips base64url without padding", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252]);
    const text = bytesToBase64Url(bytes);
    expect(text).not.toContain("=");
    expect(Array.from(base64UrlToBytes(text))).toEqual(Array.from(bytes));
  });

  it("builds a VAPID token with the audience, subject and a 12 hour life", () => {
    const { header, claims } = vapidJwtParts({ audience: "https://push.example.com", subject: "mailto:owner@skteam.ir", nowSeconds: 1_000 });
    expect(header).toEqual({ typ: "JWT", alg: "ES256" });
    expect(claims.aud).toBe("https://push.example.com");
    expect(claims.sub).toBe("mailto:owner@skteam.ir");
    expect(claims.exp).toBe(1_000 + 12 * 3600);
  });

  it("reads back a stored browser subscription and rejects junk", () => {
    const subscription = { endpoint: "https://push.example.com/x", p256dh: "abc", auth: "def" };
    const token = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(subscription)));
    expect(decodeSubscription(token)).toEqual(subscription);
    expect(decodeSubscription("bm90LWpzb24")).toBeNull();
  });
});
