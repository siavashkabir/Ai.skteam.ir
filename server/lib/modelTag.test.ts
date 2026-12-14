import { describe, expect, it } from "vitest";
import { modelTagText, tagForRole } from "./modelTag";
import { modelFingerprint } from "./fingerprint";

const metadata = { model: "openai/gpt-4.1-mini", provider: "OpenAI", latencyMs: 1840 };
const fingerprint = (model: string) => modelFingerprint(model);

describe("model tag", () => {
  it("gives an admin the model, provider and latency of an answer", () => {
    const tag = tagForRole("assistant", metadata, true, fingerprint);
    expect(tag.modelFingerprint).toBe(modelFingerprint("openai/gpt-4.1-mini"));
    expect(tag.providerLabel).toBe("OpenAI");
    expect(tag.latencyMs).toBe(1840);
    expect(modelTagText(tag)).toContain("1.8s");
  });

  it("gives a member nothing: no model name and no provider name", () => {
    const tag = tagForRole("assistant", metadata, false, fingerprint);
    expect(tag).toEqual({ modelFingerprint: null, providerLabel: null, latencyMs: null });
    expect(modelTagText(tag)).toBe("");
  });

  it("does not tag a member message, even for an admin", () => {
    expect(tagForRole("member", metadata, true, fingerprint)).toEqual({ modelFingerprint: null, providerLabel: null, latencyMs: null });
  });
});
