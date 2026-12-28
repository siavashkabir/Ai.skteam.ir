/**
 * Keyless (no-auth) provider support.
 *
 * Some free OpenAI-compatible endpoints need no key at all: OVHcloud's anonymous endpoint rejects
 * every Authorization header, even a dummy one. Others use one public shared key (Kilo Free uses
 * the literal key "anonymous"). Both must work without ever being treated as a missing key.
 */
export type AuthTarget = {
  provider_name?: string | null;
  display_name?: string | null;
  provider?: string | null;
  endpoint?: string | null;
  metadata?: Record<string, unknown> | null;
};

/** Keys that mean "send no Authorization header at all". */
const NO_AUTH_KEYS = new Set(["", "none", "no-key", "no_key", "noauth", "no-auth", "keyless"]);
/** Public/shared keys that must never be marked invalid by one model's 401. */
const SHARED_FREE_KEYS = new Set(["", "anonymous", "none", "no-key", "no_key", "noauth", "no-auth", "keyless"]);
/** OVHcloud's public anonymous endpoint (only this host is keyless; other OVH hosts need a key). */
export const OVH_ANONYMOUS_HOST = "oai.endpoints.kepler.ai.cloud.ovh.net";

/** True for the fixed public key of a free gateway, for example "anonymous" on Kilo Free. */
export function isSharedFreeKey(apiKey: string): boolean {
  return SHARED_FREE_KEYS.has(apiKey.trim().toLowerCase());
}

/** True when the provider accepts anonymous calls with no API key. */
export function isKeylessProvider(target: AuthTarget | null | undefined): boolean {
  if (!target) return false;
  if (target.metadata?.keyless === true) return true;
  const endpoint = String(target.endpoint ?? "").toLowerCase();
  return endpoint.includes(OVH_ANONYMOUS_HOST);
}

/** True when the request must not carry an Authorization header. */
export function omitsAuthorization(apiKey: string, target?: AuthTarget | null): boolean {
  const key = apiKey.trim().toLowerCase();
  if (NO_AUTH_KEYS.has(key)) return true;
  return isKeylessProvider(target);
}

/** Auth headers for one provider call: Authorization only when a real key is needed. */
export function providerAuthHeaders(
  apiKey: string,
  target?: AuthTarget | null,
  extra?: Record<string, string>,
): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  const key = apiKey.trim();
  if (key && !omitsAuthorization(key, target)) headers.Authorization = `Bearer ${key}`;
  return headers;
}

/**
 * A 401/403 on a shared free key or a keyless provider is model-specific: it must not disable
 * the provider's key pool entry.
 */
export function marksKeyInvalid(status: number, apiKey: string, target?: AuthTarget | null): boolean {
  if (status !== 401 && status !== 403) return false;
  if (isSharedFreeKey(apiKey) || isKeylessProvider(target)) return false;
  return true;
}
