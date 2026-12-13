import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import TursoCard, { tursoValidation } from "./TursoCard";

describe("Turso card", () => {
  it("explains an empty field instead of disabling the button", () => {
    expect(tursoValidation("", "")).toContain("توکن");
    expect(tursoValidation("libsql://db.turso.io", "")).toContain("توکن");
    expect(tursoValidation("", "token")).toContain("نشانی");
  });

  it("rejects a URL without a scheme and accepts a real one", () => {
    expect(tursoValidation("db.turso.io", "token")).toContain("libsql://");
    expect(tursoValidation("libsql://db.turso.io", "token")).toBeNull();
  });

  it("keeps the save button enabled so a tap always gives an answer", () => {
    const html = renderToStaticMarkup(<TursoCard />);
    expect(html).toContain("ذخیره و تست");
    expect(html).not.toMatch(/<button[^>]*\sdisabled=""[^>]*>[\s\S]*?ذخیره و تست/);
  });
});
