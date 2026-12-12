import { describe, expect, it } from "vitest";
import { formatCount, formatRial, toRialInput } from "./money";

describe("money formatting", () => {
  it("shows Rial with a thousands separator and the unit", () => {
    expect(formatRial(1500000, "fa-IR")).toContain("۱٬۵۰۰٬۰۰۰");
    expect(formatRial(1500000, "fa-IR")).toContain("ریال");
    expect(formatRial(2500, "en-US")).toBe("2,500 IRR");
  });

  it("counts credits without inventing numbers", () => {
    expect(formatCount(1234, "en-US")).toBe("1,234");
    expect(formatCount(null, "en-US")).toBe("0");
  });

  it("reads a typed price back to a number", () => {
    expect(toRialInput("1,500,000")).toBe(1500000);
    expect(toRialInput("")).toBe(0);
  });
});
