import { describe, expect, it } from "vitest";
import { PUBLIC_PATHS, TERMS_CARD_HOLDER, TERMS_CARD_NUMBER } from "./PublicSite";

describe("terms page", () => {
  it("is a public path", () => {
    expect(PUBLIC_PATHS).toContain("/terms");
  });

  it("shows the owner's card in Persian digits", () => {
    expect(TERMS_CARD_NUMBER.replace(/[^۰-۹]/g, "")).toBe("۶۱۰۴۳۳۷۸۷۲۱۱۱۱۱۵");
    expect(TERMS_CARD_HOLDER).toBe("صداقت مقدم");
  });
});
