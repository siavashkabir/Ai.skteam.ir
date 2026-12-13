import { describe, expect, it } from "vitest";
import { MAX_FILE_BYTES, fileLimitText } from "./upload";

describe("upload limit text", () => {
  it("names the same limit the upload check uses", () => {
    const mb = Math.round(MAX_FILE_BYTES / (1024 * 1024));
    expect(mb).toBe(50);
    for (const language of ["fa", "en", "tr"] as const) {
      expect(fileLimitText(language)).toContain(String(mb));
    }
  });
});
