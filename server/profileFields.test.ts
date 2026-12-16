import { describe, expect, it } from "vitest";
import { profileFields, readProfileFields, temperatureLimit } from "./lib/profileFields";

describe("admin profile fields", () => {
  it("clears the age/audience field for the admin and keeps it for the owner", () => {
    const admin = profileFields("admin", { audience: "  مخاطب من بالای ۴۰ سال است  ", openness: "clinical" });
    expect(admin).toEqual({ audience: "", openness: "clinical" });
    expect(readProfileFields(admin)).toEqual(admin);
    const owner = profileFields("owner", { audience: "  مخاطب من بالای ۴۰ سال است  ", openness: "free" });
    expect(owner).toEqual({ audience: "مخاطب من بالای ۴۰ سال است", openness: "free" });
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

  it("cuts a very long owner audience text to a safe length", () => {
    const saved = profileFields("owner", { audience: "ا".repeat(500), openness: "free" });
    expect(saved.audience).toHaveLength(300);
  });
});
