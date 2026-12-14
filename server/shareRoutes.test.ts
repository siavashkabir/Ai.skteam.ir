import { describe, expect, it } from "vitest";
import { makeShareToken, publicSharePayload } from "./shareRoutes";

describe("conversation share", () => {
  it("makes a short token from safe letters only", () => {
    const token = makeShareToken();
    expect(token).toHaveLength(12);
    expect(token).toMatch(/^[a-z0-9]+$/);
    expect(token).not.toMatch(/[01lo]/);
  });

  it("makes a different token each time", () => {
    const tokens = new Set(Array.from({ length: 20 }, () => makeShareToken()));
    expect(tokens.size).toBeGreaterThan(15);
  });

  it("returns the messages of an open share", () => {
    const payload = publicSharePayload({
      title: "  ", createdAt: "2026-12-15T10:00:00Z", revokedAt: null,
      messages: [{ id: "m1", actor: "member", body: "سلام", created_at: "2026-12-15T10:01:00Z" }],
    });
    expect(payload.title).toBe("گفتگوی اشتراکی");
    expect(payload.revoked).toBe(false);
    expect(payload.messages).toHaveLength(1);
    expect(payload.messages[0].body).toBe("سلام");
  });

  it("hides the messages of a revoked share", () => {
    const payload = publicSharePayload({
      title: "گفتگو", createdAt: "2026-12-15T10:00:00Z", revokedAt: "2026-12-15T11:00:00Z",
      messages: [{ id: "m1", actor: "member", body: "سلام", created_at: "2026-12-15T10:01:00Z" }],
    });
    expect(payload.revoked).toBe(true);
    expect(payload.messages).toEqual([]);
  });
});
