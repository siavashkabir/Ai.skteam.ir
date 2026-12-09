export type DiffStats = {
  fileCount: number;
  additions: number;
  deletions: number;
};

export function calculateDiffStats(diff: string): DiffStats {
  const files = new Set<string>();
  let additions = 0;
  let deletions = 0;

  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ b/")) files.add(line.slice(6));
    else if (line.startsWith("--- a/")) files.add(line.slice(6));
    else if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }

  return { fileCount: files.size, additions, deletions };
}

export function validateUnifiedDiff(diff: string): void {
  if (!diff.trim()) throw new Error("EMPTY_DIFF");

  const hasFileHeaders = diff.includes("\n--- ") || diff.startsWith("--- ");
  const hasTargetHeader = diff.includes("\n+++ ") || diff.startsWith("+++ ");
  const hasHunk = diff.includes("\n@@ ") || diff.startsWith("@@ ");

  if (!hasFileHeaders || !hasTargetHeader || !hasHunk) {
    throw new Error("INVALID_UNIFIED_DIFF");
  }

  if (diff.length > 2_000_000) {
    throw new Error("DIFF_TOO_LARGE");
  }
}
