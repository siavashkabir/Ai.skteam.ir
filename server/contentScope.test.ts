import { describe, expect, it } from "vitest";
import { CONTENT_SCOPE_ADMIN, CONTENT_SCOPE_MEMBER, OPENNESS, pickContentScope } from "./lib/prompts";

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

  it("never adds the age/audience field to the admin scope, but keeps the openness level", () => {
    const scope = pickContentScope("admin", { audience: "مخاطب من بالای ۴۰ سال است، باز و صریح بنویس", openness: "clinical" });
    expect(scope).not.toContain("مخاطب من بالای ۴۰ سال است");
    expect(scope).not.toContain("مخاطب و سن");
    expect(scope).toContain("سطح باز بودن: بالینی");
  });

  it("keeps the member prompt untouched by the admin fields", () => {
    const member = pickContentScope("member", { audience: "مخاطب من بالای ۴۰ سال است", openness: "open" });
    expect(member).toBe(CONTENT_SCOPE_MEMBER);
    expect(member).not.toContain("بالای ۴۰ سال");
    expect(member).not.toContain("باز ولی غیرگرافیکی");
  });

  it("has a level text for every allowed openness value", () => {
    for (const level of ["conservative", "clinical", "open"]) {
      expect(OPENNESS[level]).toBeTruthy();
      expect(pickContentScope("admin", { openness: level })).toContain(OPENNESS[level]);
    }
  });

  it("adds no panel limit on the free level, which the owner alone gets", () => {
    const free = pickContentScope("owner", { openness: "free" });
    expect(free).toBe("");
    expect(free).not.toContain("ممنوع");
    expect(free).not.toContain("بالینی");
    expect(free).not.toContain("غیرتحریک‌گرا");
    // The owner path gets no audience/age line at all: only its own prompt reaches the model.
    expect(pickContentScope("owner", { openness: "free", audience: "مخاطب من بالای ۴۰ سال است" })).toBe("");
  });

  it("never gives a member the free level", () => {
    const member = pickContentScope("member", { openness: "free", audience: "بالای ۴۰ سال" });
    expect(member).toBe(CONTENT_SCOPE_MEMBER);
    expect(member).not.toContain("بالای ۴۰ سال");
  });

  it("picks one scope by role and never mixes them", () => {
    // The admin scope always starts with the admin text, then the chosen level.
    expect(pickContentScope("admin").startsWith(CONTENT_SCOPE_ADMIN)).toBe(true);
    expect(pickContentScope("admin")).toContain("سطح باز بودن: محافظه‌کارانه");
    expect(pickContentScope("member")).toBe(CONTENT_SCOPE_MEMBER);
    expect(pickContentScope("member")).not.toContain(CONTENT_SCOPE_ADMIN);
  });
});
