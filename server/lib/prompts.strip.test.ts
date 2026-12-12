import { describe, expect, it } from "vitest";
import { IDENTITY_SENTENCE, stripIdentityTail } from "./prompts";

describe("stripIdentityTail", () => {
  it("removes the identity sentence from the end of an answer", () => {
    expect(stripIdentityTail("پایتخت ایران تهران است.\n" + IDENTITY_SENTENCE)).toBe("پایتخت ایران تهران است.");
    expect(stripIdentityTail("پایتخت ایران تهران است. " + IDENTITY_SENTENCE + ".")).toBe("پایتخت ایران تهران است.");
  });

  it("removes it even when it sits in the same paragraph", () => {
    expect(stripIdentityTail(`کد آماده است.${IDENTITY_SENTENCE}`)).toBe("کد آماده است.");
  });

  it("keeps the identity sentence when it is the whole answer", () => {
    expect(stripIdentityTail(IDENTITY_SENTENCE)).toBe(IDENTITY_SENTENCE);
    expect(stripIdentityTail(IDENTITY_SENTENCE + ".")).toBe(IDENTITY_SENTENCE + ".");
  });

  it("keeps an identity sentence in the middle: it is content there, not a tail", () => {
    const text = `${IDENTITY_SENTENCE} و همین کافی است.`;
    expect(stripIdentityTail(text)).toBe(text);
  });

  it("leaves a normal answer alone", () => {
    expect(stripIdentityTail("سلام! چه کاری می‌توانم انجام دهم؟")).toBe("سلام! چه کاری می‌توانم انجام دهم؟");
  });
});
