import { describe, expect, it } from "vitest";
import { ChatError, type Completed, type Router } from "./chatCore";
import { createRouter, DEFAULT_DEADLINE_MS, OWNER_CHAT_DEADLINE_MS, type RouterDeps } from "./router";
import { DEFAULT_FIRST_BYTE_TIMEOUT_MS, OWNER_FIRST_BYTE_TIMEOUT_MS, OWNER_TOTAL_TIMEOUT_MS, resolveFirstByteTimeout, TOTAL_TIMEOUT_MS } from "./provider";
import { fixedIneffectiveReason, isIneffectiveModelName } from "./lib/ineffectiveModels";
import { ownerChatChain } from "./lib/ownerModel";

const target = (model = "m1") => ({ providerId: "p1", provider: "P", endpoint: "https://x.example/v1", model });
const signal = () => new AbortController().signal;

describe("first-byte timeout and owner deadline", () => {
  it("gives reasoning models far more than the old 8 seconds", () => {
    expect(DEFAULT_FIRST_BYTE_TIMEOUT_MS).toBeGreaterThanOrEqual(30_000);
    expect(TOTAL_TIMEOUT_MS).toBeGreaterThanOrEqual(DEFAULT_FIRST_BYTE_TIMEOUT_MS);
    expect(resolveFirstByteTimeout()).toBe(DEFAULT_FIRST_BYTE_TIMEOUT_MS);
    expect(resolveFirstByteTimeout({ temperature: 0.7, topP: 1, maxTokens: 512, firstByteTimeoutMs: 60_000 })).toBe(60_000);
    // Too small or missing values fall back to the safe default.
    expect(resolveFirstByteTimeout({ temperature: 0.7, topP: 1, maxTokens: 512, firstByteTimeoutMs: 50 })).toBe(DEFAULT_FIRST_BYTE_TIMEOUT_MS);
  });

  it("keeps owner chat on a short deadline instead of the old multi-minute wait", () => {
    expect(DEFAULT_DEADLINE_MS).toBe(20_000);
    expect(OWNER_CHAT_DEADLINE_MS).toBeLessThanOrEqual(60_000);
    expect(OWNER_CHAT_DEADLINE_MS).toBeGreaterThanOrEqual(30_000);
    expect(OWNER_FIRST_BYTE_TIMEOUT_MS).toBeLessThanOrEqual(10_000);
    expect(OWNER_TOTAL_TIMEOUT_MS).toBeLessThanOrEqual(60_000);
  });

  it("passes the router deadline signal into callOnce so a slow model is aborted at the deadline", async () => {
    let sawSignal: AbortSignal | null = null;
    const deps: RouterDeps = {
      claimKey: async () => ({ id: "k1", ciphertext: "c", keyVersion: 1, label: "k1" }),
      reportResult: async () => undefined,
      decrypt: async () => "key",
      callOnce: ({ signal: attemptSignal }) => new Promise<Completed>((_resolve, reject) => {
        sawSignal = attemptSignal;
        attemptSignal.addEventListener("abort", () => reject(new Error("The operation was aborted")), { once: true });
      }),
    };
    const router: Router = createRouter(deps, [target()], undefined, { deadlineMs: 30 });
    await expect(router([{ role: "user", content: "hi" }], signal())).rejects.toMatchObject({ code: "AI_TIMEOUT" });
    expect(sawSignal?.aborted).toBe(true);
  });
});

describe("ineffective unrestricted models", () => {
  it("marks llama-3.3-70b and qwen2.5-coder as ineffective", () => {
    expect(fixedIneffectiveReason("@cf/meta/llama-3.3-70b-instruct-fp8-fast")).toBe("MIXED_LANGUAGE_CENSOR");
    expect(fixedIneffectiveReason("qwen2.5-coder:32b")).toBe("REFUSES_EXPLICIT");
    expect(fixedIneffectiveReason("@cf/google/gemma-4-26b-a4b-it")).toBeNull();
    expect(isIneffectiveModelName("@cf/meta/llama-3.3-70b-instruct-fp8-fast")).toBe(true);
  });

  it("removes ineffective models from the owner chat chain, even as a saved fallback", async () => {
    const svc = {
      from() {
        return {
          select() { return this; },
          in() { return this; },
          order() { return this; },
          limit() { return this; },
          maybeSingle: async () => ({ data: null, error: null }),
        };
      },
    };
    const chain = [target("@cf/meta/llama-3.3-70b-instruct-fp8-fast"), target("@cf/openai/gpt-oss-120b")];
    const result = await ownerChatChain(svc as never, chain);
    expect(result.map(item => item.model)).toEqual(["@cf/openai/gpt-oss-120b"]);
  });
});
