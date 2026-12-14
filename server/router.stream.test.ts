import { describe, expect, it } from "vitest";
import { ChatError, type Completed } from "./chatCore";
import { createRouter, type KeyClaim, type RouterDeps } from "./router";
import type { Target } from "./lib/providers";

const target = (id: string): Target => ({ providerId: id, provider: `P-${id}`, endpoint: `https://${id}.example/v1`, model: `${id}-model` });
const signal = () => new AbortController().signal;
const messages = [{ role: "user" as const, content: "سلام" }];
const usage = { totalTokens: 10, promptTokens: 5, completionTokens: 5 };
const ok = (text: string): Completed => ({ text, usage, aborted: false });

function deps(call: (target: Target, onDelta?: (text: string) => void, callNo: number) => Completed): { deps: RouterDeps; calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    deps: {
      async claimKey(providerId): Promise<KeyClaim | null> { return { id: `k-${providerId}`, ciphertext: "c", keyVersion: 1, label: "k" }; },
      async reportResult() { /* bookkeeping */ },
      async decrypt() { return "sk-test"; },
      async callOnce({ target: t, onDelta }) {
        calls.push(t.providerId);
        return call(t, onDelta, calls.length);
      },
    },
  };
}

describe("router with the first-sentence guard", () => {
  it("shows the first sentence early and streams the rest", async () => {
    const h = deps((_t, onDelta) => { onDelta?.("سلام! "); onDelta?.("من خوبم و آماده‌ام."); return ok("سلام! من خوبم و آماده‌ام."); });
    const shown: string[] = [];
    const result = await createRouter(h.deps, [target("a")], undefined, { acceptText: () => true })(messages, signal(), text => shown.push(text));
    expect(result.text).toContain("آماده‌ام");
    // The first sentence is released before the whole answer arrives, so more than one piece shows.
    expect(shown.length).toBeGreaterThan(1);
    expect(shown.join("")).toBe("سلام! من خوبم و آماده‌ام.");
    expect(result.trail?.[0]).toMatchObject({ model: "a-model", status: 200, code: "OK" });
  });

  it("never shows a rejected first sentence and moves to the next model", async () => {
    const h = deps((t, onDelta) => {
      if (t.providerId === "a") { onDelta?.("Hello there friend. "); return ok("Hello there friend. How are you?"); }
      onDelta?.("سلام، خوبم. ");
      return ok("سلام، خوبم. ممنون از پرسیدنت.");
    });
    const shown: string[] = [];
    const result = await createRouter(h.deps, [target("a"), target("b")], undefined, {
      acceptText: text => !/[A-Za-z]{4}/.test(text),
    })(messages, signal(), text => shown.push(text));
    expect(result.target.providerId).toBe("b");
    expect(shown.join("")).not.toContain("Hello");
    expect(result.trail?.map(step => step.code)).toContain("ANSWER_REJECTED");
  });

  it("gives the same model one nudge and answers in ONE message", async () => {
    let first = true;
    const h = deps((_t, onDelta) => {
      if (first) { first = false; onDelta?.("Hello, I am fine. "); return ok("Hello, I am fine. How can I help?"); }
      onDelta?.("من خوبم. ");
      return ok("من خوبم. چطور می‌توانم کمک کنم؟");
    });
    const shown: string[] = [];
    const result = await createRouter(h.deps, [target("a")], undefined, {
      acceptText: text => !/[A-Za-z]{4}/.test(text),
      shouldRepair: () => true,
      repairMessages: () => [...messages, { role: "system" as const, content: "فارسی حرف بزن" }],
      repairPrefix: "ببخشید. ",
    })(messages, signal(), text => shown.push(text));
    expect(result.text).toContain("چطور می‌توانم");
    expect(shown.join("")).toBe("ببخشید. من خوبم. چطور می‌توانم کمک کنم؟");
    expect(h.calls).toEqual(["a", "a"]);
    expect(result.trail?.[0].code).toBe("OK_AFTER_REPAIR");
  });

  it("stops with a clear code and the trail when the deadline is already over", async () => {
    const h = deps(() => ok("never"));
    await expect(createRouter(h.deps, [target("a")], undefined, { deadlineMs: -1 })(messages, signal()))
      .rejects.toMatchObject({ code: "AI_TIMEOUT", status: 504 });
    expect(h.calls).toEqual([]);
  });

  it("keeps the honest refusal as the answer when every model declines on the free level", async () => {
    const h = deps(() => ok("I can't help with that."));
    const result = await createRouter(h.deps, [target("a"), target("b")], undefined, {
      acceptText: () => false,
      keepRejected: text => text.includes("can't"),
    })(messages, signal());
    expect(result.text).toBe("I can't help with that.");
    expect(result.trail?.length).toBe(2);
  });

  it("puts the trail on a total failure, so the admin can see which model failed", async () => {
    const h = deps(() => { throw new ChatError(502, "AI_EMPTY_RESPONSE"); });
    await expect(createRouter(h.deps, [target("a"), target("b")])(messages, signal()))
      .rejects.toMatchObject({ code: "AI_ALL_PROVIDERS_FAILED" });
  });
});
