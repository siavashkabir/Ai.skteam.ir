/** The agent never reads the whole repo: it scores paths against the request and stops at the caps. */
import type { GithubTreeEntry } from "../integrations/github";

export const MAX_FILES = 20;
export const MAX_BYTES = 200_000;

const SKIP_DIRS = ["node_modules/", ".git/", "dist/", "build/", ".next/", "coverage/", "vendor/"];
const SKIP_FILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lockb"];
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|mp4|mp3|woff2?|ttf|otf|so|dll|exe)$/i;

export function pickFiles(entries: GithubTreeEntry[], request: string, limits = { maxFiles: MAX_FILES, maxBytes: MAX_BYTES }) {
  const words = request.toLowerCase().split(/[^a-z0-9_.-]+/i).filter(word => word.length > 2);
  const scored = entries
    .filter(entry => entry.type === "blob")
    .filter(entry => !SKIP_DIRS.some(dir => entry.path.startsWith(dir) || entry.path.includes(`/${dir}`)))
    .filter(entry => !SKIP_FILES.includes(entry.path.split("/").pop() ?? ""))
    .filter(entry => !BINARY.test(entry.path))
    .map(entry => {
      const lower = entry.path.toLowerCase();
      let score = 0;
      for (const word of words) if (lower.includes(word)) score += 10;
      if (/(^|\/)(readme|index|main|app|server|route)\./i.test(entry.path)) score += 2;
      if (lower.includes("test") || lower.includes("spec")) score += 1;
      return { entry, score };
    })
    .filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.path.length - b.entry.path.length);

  const files: string[] = [];
  let bytes = 0;
  let skipped = 0;
  for (const row of scored) {
    if (files.length >= limits.maxFiles) { skipped += 1; continue; }
    const size = row.entry.size ?? 4_000;
    if (bytes + size > limits.maxBytes) { skipped += 1; continue; }
    files.push(row.entry.path);
    bytes += size;
  }
  return { files, bytes, skipped, candidates: scored.length };
}

export type LoadedFile = { path: string; text: string };

/** Reads the chosen files and drops anything that pushes the budget over the cap. */
export async function loadFiles(
  read: (path: string) => Promise<{ ok: boolean; text: string }>,
  paths: string[],
  limits = { maxFiles: MAX_FILES, maxBytes: MAX_BYTES },
): Promise<{ files: LoadedFile[]; skipped: string[]; bytes: number }> {
  const files: LoadedFile[] = [];
  const skipped: string[] = [];
  let bytes = 0;
  for (const path of paths.slice(0, limits.maxFiles)) {
    const result = await read(path);
    const size = new TextEncoder().encode(result.text).length;
    if (!result.ok || bytes + size > limits.maxBytes) { skipped.push(path); continue; }
    files.push({ path, text: result.text });
    bytes += size;
  }
  return { files, skipped, bytes };
}
