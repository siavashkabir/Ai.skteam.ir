/** A model on a provider. API keys are NOT part of it: the router claims one per attempt. */
export type Target = { providerId: string; provider: string; endpoint: string; model: string };

export type ProviderRow = { id: string; provider_name: string; endpoint: string | null; default_model: string | null; enabled: boolean };
/** One row of `get_route_chain()`. */
export type ChainRow = { catalog_key: string; provider_id: string; provider_name: string; endpoint: string | null };

/** The admin enters the base URL (any OpenAI-compatible service, e.g. Apinex); only trailing slashes are removed. */
export function normalizeEndpoint(endpoint: string): string {
  return endpoint.trim().replace(/\/+$/, "");
}

function dedupe(chain: Target[]): Target[] {
  const seen = new Set<string>();
  return chain.filter(target => {
    const key = `${target.providerId}|${target.model}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Ordered fallback chain from the admin's route targets. */
export function chainFromRows(rows: ChainRow[]): Target[] {
  return dedupe(rows.filter(row => row.endpoint && row.catalog_key).map(row => ({ providerId: row.provider_id, provider: row.provider_name, endpoint: normalizeEndpoint(row.endpoint!), model: row.catalog_key })));
}

/** Used when no route targets are configured yet: every enabled provider with a default model, oldest first. */
export function chainFromDefaults(providers: ProviderRow[]): Target[] {
  return dedupe(providers.filter(p => p.enabled && p.endpoint && p.default_model).map(p => ({ providerId: p.id, provider: p.provider_name, endpoint: normalizeEndpoint(p.endpoint!), model: p.default_model! })));
}

/**
 * A member may only use a gateway the owner switched to "برای عضوها". A gateway that is not in the
 * allowed set is dropped, so a member can never reach an admin-only provider.
 */
export function filterMemberChain(chain: Target[], allowedProviderIds: Set<string>): Target[] {
  return chain.filter(target => allowedProviderIds.has(target.providerId));
}

/** Only https endpoints on public host names (no localhost, private or literal IP addresses). */
export function validateEndpoint(value: string): string | null {
  let url: URL;
  try { url = new URL(value.trim()); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || !host.includes(".")) return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return null;
  return normalizeEndpoint(url.toString());
}
