import { describe, expect, it } from "vitest";
import { profileFields, readProfileFields, temperatureLimit } from "./lib/profileFields";

describe("admin profile fields", () => {
  it("saves and reads back the audience and the openness of the admin", () => {
    const saved = profileFields("admin", { audience: "  مخاطب من بالای ۴۰ سال است  ", openness: "clinical" });
    expect(saved).toEqual({ audience: "مخاطب من بالای ۴۰ سال است", openness: "clinical" });
    expect(readProfileFields(saved)).toEqual(saved);
  });

  it("falls back to the conservative level for an unknown value", () => {
    expect(profileFields("admin", { audience: 42, openness: "wild" })).toEqual({ audience: "", openness: "conservative" });
    expect(readProfileFields(null)).toEqual({ audience: "", openness: "conservative" });
  });

  it("never stores admin fields on the member row", () => {
    expect(profileFields("member", { audience: "بالای ۴۰ سال", openness: "open" })).toEqual({ audience: "", openness: "conservative" });
    expect(profileFields("member", { openness: "free" })).toEqual({ audience: "", openness: "conservative" });
    // Even a bad row that already says "free" is read back as the member level.
    expect(readProfileFields({ audience: "x", openness: "free" }, "member")).toEqual({ audience: "", openness: "conservative" });
  });

  it("saves the free level for the owner only; an admin row gets the open level", () => {
    expect(profileFields("owner", { openness: "free" })).toEqual({ audience: "", openness: "free" });
    expect(profileFields("admin", { openness: "free" })).toEqual({ audience: "", openness: "open" });
  });

  it("allows the full temperature only for the admin", () => {
    expect(temperatureLimit("admin")).toBe(2);
    expect(temperatureLimit("member")).toBe(1.2);
  });

  it("cuts a very long audience text to a safe length", () => {
    const saved = profileFields("admin", { audience: "ا".repeat(500), openness: "open" });
    expect(saved.audience).toHaveLength(300);
  });
});
