import { describe, expect, it } from "vitest";
import { BACKUP_MAX_BYTES, PROFILE_BACKUP_COLUMNS, PROVIDER_BACKUP_COLUMNS } from "./backupRoutes";

describe("backup safety", () => {
  it("never selects a provider secret", () => {
    for (const column of ["secret", "key", "cipher", "token", "credential"]) {
      expect(PROVIDER_BACKUP_COLUMNS.toLowerCase()).not.toContain(column);
    }
  });

  it("never selects a profile email or token", () => {
    expect(PROFILE_BACKUP_COLUMNS.toLowerCase()).not.toContain("email");
    expect(PROFILE_BACKUP_COLUMNS.toLowerCase()).not.toContain("access_token");
    expect(PROFILE_BACKUP_COLUMNS.toLowerCase()).not.toContain("secret");
  });

  it("caps the file size", () => {
    expect(BACKUP_MAX_BYTES).toBe(8 * 1024 * 1024);
  });
});
