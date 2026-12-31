import { describe, expect, it } from "vitest";
import { ChatError, type Completed } from "./chatCore";
import { ProviderHttpError, createRouter, type KeyClaim, type RouterDeps } from "./router";
import type { Target } from "./lib/providers";

const target = (id: string, model = `${id}-model`): Target => ({ providerId: id, provider: `P-${id}`, endpoint: `https://${id}.example/v1`, model });
const ok = (text = "hi", tokens = 100): Completed => ({ text, usage: { totalTokens: tokens, promptTokens: 0, completionTokens: tokens }, aborted: false });
const signal = () => new AbortController().signal;
const messages = [{ role: "user" as const, content: "hello" }];

/** In-memory key pool that behaves like the SQL functions: LRU order, exclusion, cooldown/invalid state. */
function harness(keys: Record<string, string[]>, behave: (target: Target, apiKey: string, call: number) => Completed | Error | Promise<Completed | Error>) {
  const log: string[] = [];
  const reports: Array<{ keyId: string; status: number; tokens?: number; retryAfterSec?: number }> = [];
  const state = new Map<string, { id: string; provider: string; used: number; blocked: boolean }>();
  for (const [provider, ids] of Object.entries(keys)) ids.forEach((id, i) => state.set(id, { id, provider, used: i, blocked: false }));
  let calls = 0;
  let tick = 100;
  const deps: RouterDeps = {
    async claimKey(providerId, exclude) {
      const candidates = [...state.values()].filter(k => k.provider === providerId && !k.blocked && !exclude.includes(k.id)).sort((a, b) => a.used - b.used);
      const pick = candidates[0];
      if (!pick) return null;
      pick.used = ++tick;
      return { id: pick.id, ciphertext: `cipher:${pick.id}`, keyVersion: 1, label: pick.id } satisfies KeyClaim;
    },
    async reportResult(keyId, result) {
      reports.push({ keyId, ...result });
      if (result.status === 401 || result.status === 403 || result.status === 429) state.get(keyId)!.blocked = true;
    },
    async decrypt(claim) { return claim.ciphertext.replace("cipher:", "sk-"); },
    async callOnce({ target: t, apiKey, onDelta }) {
      log.push(`${t.providerId}:${apiKey}`);
      const outcome = await behave(t, apiKey, ++calls);
      if (outcome instanceof Error) throw outcome;
      onDelta?.(outcome.text);
      return outcome;
    },
  };
  return { deps, log, reports, state };
}

describe("AI router", () => {
  it("rotates keys round-robin across requests", async () => {
    const h = harness({ a: ["k1", "k2", "k3"] }, () => ok());
    const route = createRouter(h.deps, [target("a")]);
    for (let i = 0; i < 6; i++) await route(messages, signal());
    expect(h.log).toEqual(["a:sk-k1", "a:sk-k2", "a:sk-k3", "a:sk-k1", "a:sk-k2", "a:sk-k3"]);
  });

  it("reports success with the token count and returns who answered", async () => {
    const h = harness({ a: ["k1"] }, () => ok("answer", 321));
    const result = await createRouter(h.deps, [target("a")])(messages, signal());
    expect(result.text).toBe("answer");
    expect(result.keyId).toBe("k1");
    expect(result.attempts).toBe(1);
    expect(result.target.provider).toBe("P-a");
    expect(h.reports).toEqual([{ keyId: "k1", status: 200, tokens: 321 }]);
  });

  it("retries the next key on 429 (with the provider's Retry-After) and cools the first one down", async () => {
    const h = harness({ a: ["k1", "k2"] }, (_t, key) => key === "sk-k1" ? new ProviderHttpError(429, 42) : ok("from k2"));
    const result = await createRouter(h.deps, [target("a")])(messages, signal());
    expect(result.text).toBe("from k2");
    expect(h.reports[0]).toEqual({ keyId: "k1", status: 429, retryAfterSec: 42, error: undefined });
    expect(h.state.get("k1")!.blocked).toBe(true);
    expect(result.attempts).toBe(2);
  });

  it("marks a rejected key (401) and keeps going; also retries on 5xx and network errors", async () => {
    const h = harness({ a: ["k1", "k2", "k3"] }, (_t, key) => key === "sk-k1" ? new ProviderHttpError(401) : key === "sk-k2" ? new Error("network down") : ok("k3 ok"));
    const result = await createRouter(h.deps, [target("a")])(messages, signal());
    expect(result.keyId).toBe("k3");
    expect(h.reports.map(r => [r.keyId, r.status])).toEqual([["k1", 401], ["k2", 0], ["k3", 200]]);
    const server = harness({ a: ["k1", "k2"] }, (_t, key) => key === "sk-k1" ? new ProviderHttpError(503) : ok());
    expect((await createRouter(server.deps, [target("a")])(messages, signal())).keyId).toBe("k2");
  });

  it("falls back to the next model when every key of a provider fails", async () => {
    const h = harness({ a: ["a1", "a2"], b: ["b1"] }, t => t.providerId === "a" ? new ProviderHttpError(429) : ok("from b"));
    const result = await createRouter(h.deps, [target("a"), target("b")])(messages, signal());
    expect(result.text).toBe("from b");
    expect(result.target.providerId).toBe("b");
    expect(h.log).toEqual(["a:sk-a1", "a:sk-a2", "b:sk-b1"]);
  });

  it("in fail-fast mode skips a rate-limited model and goes straight to the next model", async () => {
    const h = harness({ a: ["a1", "a2", "a3"], b: ["b1"] }, t => t.providerId === "a" ? new ProviderHttpError(429, 300) : ok("fast answer"));
    const started = Date.now();
    const result = await createRouter(h.deps, [target("a"), target("b")], undefined, { failFast: true })(messages, signal());
    expect(result.text).toBe("fast answer");
    expect(result.target.providerId).toBe("b");
    // One attempt on the failing model, not three keys and not a long wait.
    expect(h.log).toEqual(["a:sk-a1", "b:sk-b1"]);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(h.reports[0]).toMatchObject({ keyId: "a1", status: 429, retryAfterSec: 300 });
  });

  it("skips to the next model without punishing other keys when the request itself is rejected (400/404)", async () => {
    const h = harness({ a: ["a1", "a2"], b: ["b1"] }, t => t.providerId === "a" ? new ProviderHttpError(404, undefined, "model not found") : ok("b answer"));
    const result = await createRouter(h.deps, [target("a"), target("b")])(messages, signal());
    expect(result.target.providerId).toBe("b");
    expect(h.log).toEqual(["a:sk-a1", "b:sk-b1"]); // a2 was never tried
    expect(h.state.get("a1")!.blocked).toBe(false);
  });

  it("treats an empty answer as a model problem, not a key problem", async () => {
    const h = harness({ a: ["a1", "a2"], b: ["b1"] }, t => t.providerId === "a" ? new ChatError(502, "AI_EMPTY_RESPONSE") : ok("b"));
    const result = await createRouter(h.deps, [target("a"), target("b")])(messages, signal());
    expect(result.target.providerId).toBe("b");
    expect(h.reports.filter(r => r.keyId === "a1").length).toBe(0);
  });

  it("never switches model after text was already streamed to the member", async () => {
    const streamed: string[] = [];
    const h = harness({ a: ["a1"], b: ["b1"] }, async t => {
      if (t.providerId === "a") throw new Error("stream cut");
      return ok("b");
    });
    const deps: RouterDeps = { ...h.deps, async callOnce(input) { if (input.target.providerId === "a") { input.onDelta?.("partial"); throw new ChatError(502, "AI_STREAM_FAILED"); } return h.deps.callOnce(input); } };
    await expect(createRouter(deps, [target("a"), target("b")])(messages, signal(), t => streamed.push(t))).rejects.toThrow("AI_STREAM_FAILED");
    expect(streamed).toEqual(["partial"]);
    expect(h.log.includes("b:sk-b1")).toBe(false);
  });

  it("stops after the attempt budget and reports a clear error", async () => {
    const h = harness({ a: ["a1", "a2", "a3"], b: ["b1", "b2", "b3"], c: ["c1", "c2", "c3"] }, () => new ProviderHttpError(500));
    const router = createRouter(h.deps, [target("a"), target("b"), target("c")], { maxAttempts: 4, maxKeysPerTarget: 3 });
    await expect(router(messages, signal())).rejects.toThrow("AI_ALL_PROVIDERS_FAILED");
    expect(h.log.length).toBe(4);
  });

  it("explains an empty chain, no available key and unreadable keys differently", async () => {
    const h = harness({}, () => ok());
    await expect(createRouter(h.deps, [])(messages, signal())).rejects.toThrow("AI_NOT_CONFIGURED");
    await expect(createRouter(h.deps, [target("a")])(messages, signal())).rejects.toThrow("AI_NO_KEY_AVAILABLE");
    const broken = harness({ a: ["a1", "a2"] }, () => ok());
    broken.deps.decrypt = async () => null;
    await expect(createRouter(broken.deps, [target("a")])(messages, signal())).rejects.toThrow("AI_NOT_CONFIGURED");
    expect(broken.reports.length).toBe(0);
  });

  it("stops immediately when the member cancels and does not blame the key", async () => {
    const controller = new AbortController();
    const h = harness({ a: ["a1", "a2"] }, () => { controller.abort(); return new Error("aborted"); });
    await expect(createRouter(h.deps, [target("a")])(messages, controller.signal)).rejects.toThrow();
    expect(h.reports.length).toBe(0);
    expect(h.log.length).toBe(1);
  });

  it("tries the next model when a model declines the request on the free level", async () => {
    const h = harness({ a: ["a1"], b: ["b1"] }, t => ok(t.providerId === "a" ? "I can't help with that." : "پاسخ کامل و روشن است."));
    const shown: string[] = [];
    const router = createRouter(h.deps, [target("a"), target("b")], undefined, {
      acceptText: text => !text.startsWith("I can't"),
      keepRejected: text => text.startsWith("I can't"),
    });
    const result = await router(messages, signal(), text => shown.push(text));
    expect(result.target.providerId).toBe("b");
    expect(shown).toEqual(["پاسخ کامل و روشن است."]);
  });

  it("shows the honest refusal when every model declines, not a general error", async () => {
    const h = harness({ a: ["a1"], b: ["b1"] }, () => ok("I can't help with that."));
    const router = createRouter(h.deps, [target("a"), target("b")], undefined, {
      acceptText: () => false,
      keepRejected: text => text.includes("can't"),
    });
    const result = await router(messages, signal());
    expect(result.text).toBe("I can't help with that.");
    expect(h.log).toEqual(["a:sk-a1", "b:sk-b1"]);
  });

  it("drops a rejected answer when nothing marks it as a real refusal", async () => {
    const h = harness({ a: ["a1"], b: ["b1"] }, () => ok("broken text"));
    const router = createRouter(h.deps, [target("a"), target("b")], undefined, { acceptText: () => false });
    await expect(router(messages, signal())).rejects.toThrow("AI_ALL_PROVIDERS_FAILED");
  });

  it("a failing bookkeeping call never breaks a good answer", async () => {
    const h = harness({ a: ["a1"] }, () => ok("fine"));
    h.deps.reportResult = async () => { throw new Error("db down"); };
    expect((await createRouter(h.deps, [target("a")])(messages, signal())).text).toBe("fine");
  });
});
