import { describe, expect, it } from "vitest";
import { CONTENT_SCOPE_ADMIN, CONTENT_SCOPE_MEMBER, pickContentScope } from "./lib/prompts";

describe("content scope per role", () => {
  it("lets the admin write clinical education about relationships and sex", () => {
    expect(CONTENT_SCOPE_ADMIN).toContain("آموزشی و روان‌شناختی");
    expect(CONTENT_SCOPE_ADMIN).toContain("سلامت جنسی");
    expect(CONTENT_SCOPE_ADMIN).toContain("بالینی");
    expect(CONTENT_SCOPE_ADMIN).toContain("غیرتحریک‌گرا");
    // The limits stay in the same prompt: no graphic text, no scene, no vulgar words.
    expect(CONTENT_SCOPE_ADMIN).toContain("توصیف گرافیکی");
    expect(CONTENT_SCOPE_ADMIN).toContain("صحنه‌سازی");
    expect(CONTENT_SCOPE_ADMIN).toContain("الفاظ رکیک");
  });

  it("keeps the member scope conservative", () => {
    expect(CONTENT_SCOPE_MEMBER).toContain("صریح یا تحریک‌گرا ننویس");
    expect(CONTENT_SCOPE_MEMBER).not.toContain("سلامت جنسی مجاز است");
    expect(CONTENT_SCOPE_MEMBER).not.toContain("مجاز است");
  });

  it("picks one scope by role and never mixes them", () => {
    expect(pickContentScope("admin")).toBe(CONTENT_SCOPE_ADMIN);
    expect(pickContentScope("member")).toBe(CONTENT_SCOPE_MEMBER);
    expect(pickContentScope("member")).not.toBe(CONTENT_SCOPE_ADMIN);
  });
});
