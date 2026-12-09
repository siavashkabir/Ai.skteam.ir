import { describe, expect, it } from "vitest";
import { calculateDiffStats, validateUnifiedDiff } from "./diff";

const sample = `diff --git a/a.ts b/a.ts
index 111..222 100644
--- a/a.ts
+++ b/a.ts
@@ -1,2 +1,3 @@
-old
+new
+extra
context`;

describe("agent diff", () => {
  it("calculates statistics", () => {
    expect(calculateDiffStats(sample)).toEqual({ fileCount: 1, additions: 2, deletions: 1 });
  });

  it("accepts unified diff", () => {
    expect(() => validateUnifiedDiff(sample)).not.toThrow();
  });

  it("rejects invalid text", () => {
    expect(() => validateUnifiedDiff("hello")).toThrow("INVALID_UNIFIED_DIFF");
  });
});
