/** Small in-memory fixed-window limiter with a hard cap on tracked keys. */
export type RateRule = { limit: number; windowMs: number };

export function createRateLimiter(options: { now?: () => number; maxKeys?: number } = {}) {
  const now = options.now ?? Date.now;
  const maxKeys = options.maxKeys ?? 50_000;
  const buckets = new Map<string, { count: number; resetAt: number }>();

  function sweep(time: number) {
    for (const [key, bucket] of buckets) if (bucket.resetAt <= time) buckets.delete(key);
    for (const key of buckets.keys()) {
      if (buckets.size <= maxKeys) break;
      buckets.delete(key);
    }
  }

  /** Counts one attempt. Returns `{ ok: false, retryAfterSec }` when over the limit. */
  function hit(key: string, rule: RateRule): { ok: true } | { ok: false; retryAfterSec: number } {
    const time = now();
    const current = buckets.get(key);
    if (!current || current.resetAt <= time) {
      buckets.set(key, { count: 1, resetAt: time + rule.windowMs });
      if (buckets.size > maxKeys) sweep(time);
      return { ok: true };
    }
    current.count += 1;
    if (current.count > rule.limit) return { ok: false, retryAfterSec: Math.max(1, Math.ceil((current.resetAt - time) / 1000)) };
    return { ok: true };
  }

  return { hit, size: () => buckets.size };
}

export const sharedLimiter = createRateLimiter();
