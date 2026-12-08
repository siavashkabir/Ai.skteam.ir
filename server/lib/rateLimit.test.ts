import { describe, expect, it } from "vitest";
import { createRateLimiter } from "./rateLimit";

describe("rate limiter", () => {
  it("allows up to the limit, then reports a retry delay, then resets", () => {
    let time = 0;
    const limiter = createRateLimiter({ now: () => time });
    const rule = { limit: 3, windowMs: 60_000 };
    for (let i = 0; i < 3; i++) expect(limiter.hit("u1", rule).ok).toBe(true);
    const blocked = limiter.hit("u1", rule);
    expect(blocked.ok).toBe(false);
    expect(blocked.ok === false && blocked.retryAfterSec).toBe(60);
    expect(limiter.hit("u2", rule).ok).toBe(true);
    time += 60_001;
    expect(limiter.hit("u1", rule).ok).toBe(true);
  });
  it("keeps memory bounded", () => {
    let time = 0;
    const limiter = createRateLimiter({ now: () => time, maxKeys: 500 });
    for (let i = 0; i < 5000; i++) { time += 1; limiter.hit(`k${i}`, { limit: 1, windowMs: 1_000_000 }); }
    expect(limiter.size()).toBeLessThanOrEqual(501);
  });
});
