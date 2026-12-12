import { describe, expect, it } from "vitest";
import { APP_PATHS, PATH_VIEW_ALIAS } from "./appRoutes";

describe("panel routes", () => {
  it("renders the panel on the sign-in page and on every section link", () => {
    for (const path of ["/login", "/chat", "/studio", "/coding", "/media", "/files", "/credits", "/admin", "/invite"]) {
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
});
