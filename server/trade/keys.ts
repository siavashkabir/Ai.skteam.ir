import { env } from "../env";
import type { TradeKeys } from "./types";

function valueOf(name: string): string | undefined {
  const fromBindings = (env as unknown as Record<string, unknown>)[name];
  if (typeof fromBindings === "string" && fromBindings.trim()) return fromBindings.trim();
  if (typeof process !== "undefined" && process.env) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/** Keys come from Worker secrets/vars or the Node environment. No key is ever sent to the client. */
export function tradeKeysFromEnv(): TradeKeys {
  return {
    brsapi: valueOf("BRSAPI_KEY"),
    tindex: valueOf("TINDEX_KEY"),
    wallex: valueOf("WALLEX_KEY"),
    coingecko: valueOf("COINGECKO_API_KEY"),
    okx: valueOf("OKX_API_KEY"),
  };
}

/** Tindex has no reachable public documentation here; the URL is a setting so it can be changed. */
export function tindexApiUrlFromEnv(): string {
  const configured = valueOf("TINDEX_API_URL");
  // The old api.tindex.ir host does not resolve; use the documented public API unless an override is set.
  if (configured && !configured.includes("api.tindex.ir")) return configured;
  return "https://tindex.app/api/public/boards";
}
