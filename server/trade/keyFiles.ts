import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Optional local key files (keys/brsapi.txt, keys/tindex.txt, keys/wallex.txt, ...).
 * Used by the Node entry (Render/local) only; Cloudflare Workers use dashboard secrets.
 */
const KEY_FILES: Record<string, string> = {
  brsapi: "BRSAPI_KEY",
  tindex: "TINDEX_KEY",
  wallex: "WALLEX_KEY",
  coingecko: "COINGECKO_API_KEY",
  okx: "OKX_API_KEY",
};

export function loadTradeKeyFiles(root = process.cwd()): string[] {
  const loaded: string[] = [];
  for (const [file, envName] of Object.entries(KEY_FILES)) {
    if (process.env[envName]?.trim()) continue;
    const path = resolve(root, "keys", `${file}.txt`);
    try {
      if (!existsSync(path)) continue;
      const value = readFileSync(path, "utf8").trim();
      if (value) {
        process.env[envName] = value;
        loaded.push(envName);
      }
    } catch {
      // An unreadable optional key file never stops the server.
    }
  }
  return loaded;
}
