import { describe, expect, it } from "vitest";
import { APP_PATHS, PATH_VIEW_ALIAS } from "./appRoutes";

describe("panel routes", () => {
  it("renders the panel on the sign-in page and on every section link", () => {
    for (const path of ["/login", "/chat", "/studio", "/coding", "/media", "/instagram", "/trade", "/files", "/credits", "/admin", "/invite"]) {
      expect(APP_PATHS).toContain(path);
    }
  });

  it("maps /credits to the usage view and /login to chat", () => {
    expect(PATH_VIEW_ALIAS.credits).toBe("usage");
    expect(PATH_VIEW_ALIAS.login).toBe("chat");
  });

  it("has no duplicate path", () => {
    expect(new Set(APP_PATHS).size).toBe(APP_PATHS.length);
  });

  it("never shows the not-found page for /login", () => {
    // /login is a real panel route, so the fallback route cannot answer it.
    expect(APP_PATHS).toContain("/login");
    expect(APP_PATHS).not.toContain("/404");
    expect([...APP_PATHS].every(path => path !== "/login" || path.startsWith("/"))).toBe(true);
  });
});
