import type { SupabaseClient } from "@supabase/supabase-js";
import { CURRENT_KEY_VERSION, encryptSecret, providerKeyAad } from "./providerSecrets";

export type NewKey = { providerId: string; label: string; apiKey: string; createdBy: string; priority?: number; dailyRequestLimit?: number | null };

/** Encrypts the key (AES-256-GCM, bound to its row) and stores it in the pool. The plaintext is never stored or logged. */
export async function addProviderKey(svc: SupabaseClient, input: NewKey): Promise<{ id: string } | { error: string }> {
  const id = crypto.randomUUID();
  const ciphertext = await encryptSecret(input.apiKey, providerKeyAad(id, input.providerId));
  if (!ciphertext) return { error: "PROVIDER_ENCRYPTION_NOT_CONFIGURED" };
  const { error } = await svc.from("ai_provider_keys").insert({
    id, provider_connection_id: input.providerId, label: input.label, key_hint: input.apiKey.slice(-4), ciphertext, key_version: CURRENT_KEY_VERSION,
    priority: input.priority ?? 100, daily_request_limit: input.dailyRequestLimit ?? null, created_by: input.createdBy,
  });
  return error ? { error: "PROVIDER_KEY_CREATE_FAILED" } : { id };
}

export type KeyCounts = Map<string, { total: number; active: number }>;

/** Number of keys per provider (admin client; RLS + column grants apply). */
export async function keyCounts(client: SupabaseClient): Promise<KeyCounts> {
  const { data } = await client.from("ai_provider_keys").select("provider_connection_id,status").limit(2000);
  const counts: KeyCounts = new Map();
  for (const row of data ?? []) {
    const entry = counts.get(row.provider_connection_id as string) ?? { total: 0, active: 0 };
    entry.total += 1;
    if (row.status === "active") entry.active += 1;
    counts.set(row.provider_connection_id as string, entry);
  }
  return counts;
}

/** Keys come as one per line / comma separated; blanks and duplicates are dropped. */
export function parseKeyList(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : typeof input === "string" ? input.split(/[\n,]+/) : [];
  // Short special tokens ("no-key", "none", ...) are valid placeholders for keyless providers.
  const special = new Set(["anonymous", "none", "no-key", "no_key", "noauth", "no-auth", "keyless"]);
  const keys = raw.filter((value): value is string => typeof value === "string").map(value => value.trim())
    .filter(value => (value.length >= 8 || special.has(value.toLowerCase())) && value.length <= 400 && !/\s/.test(value));
  return [...new Set(keys)];
}
