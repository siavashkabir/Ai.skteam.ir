import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const home = readFileSync(path.join(import.meta.dirname, "Home.tsx"), "utf8");

describe("member cannot open the admin panel view", () => {
  it("renders AdminView only after the server role allows admin access", () => {
    expect(home).toContain('activeView === "admin" && isAdmin && <AdminView');
  });

  it("ignores an unauthorized view in the URL hash", () => {
    expect(home).toContain("viewKeys.includes(fromHash) && panelViewAllowed(viewer.role, fromHash)");
  });
});
