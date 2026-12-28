import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptSecret, providerKeyAad } from "../providerSecrets";
import { isKeylessProvider } from "./keyless";

/**
 * Reads a provider key for a diagnostic call (model test or freedom probe).
 *
 * The production pool claims keys through `claim_provider_key`, which respects cooldowns, daily
 * request limits and increments `requests_today`. A test is not production traffic: using that
 * path burned the daily quota of a provider and returned NO_ACTIVE_KEY when a key was only cooling
 * down. Here the key is read directly, never consumes quota, and any active or invalid key is
 * usable. Disabled keys are never touched.
 */

export type ProviderKeyRow = {
  id?: unknown;
  ciphertext?: unknown;
  status?: unknown;
  priority?: unknown;
  created_at?: unknown;
};

export type TestKey = { id: string; apiKey: string };
export type TestKeyResult = { key: TestKey | null; error: "NO_ACTIVE_KEY" | "KEY_DECRYPT_FAILED" | null };

/** Active keys first, then invalid ones; inside a group by priority, then oldest first. */
export function orderProviderTestKeys<T extends ProviderKeyRow>(rows: T[]): T[] {
  const rank = (status: unknown) => (status === "active" ? 0 : status === "invalid" ? 1 : 2);
  return rows
    .filter(row => row.status !== "disabled")
    .sort((left, right) => {
      const byStatus = rank(left.status) - rank(right.status);
      if (byStatus !== 0) return byStatus;
      const leftPriority = Number(left.priority ?? 100);
      const rightPriority = Number(right.priority ?? 100);
      if (leftPriority !== rightPriority) return leftPriority - rightPriority;
      return String(left.created_at ?? "").localeCompare(String(right.created_at ?? ""));
    });
}

export async function readProviderTestKey(svc: SupabaseClient, providerId: string): Promise<TestKeyResult> {
  try {
    const { data, error } = await svc
      .from("ai_provider_keys")
      .select("id,ciphertext,status,priority,created_at")
      .eq("provider_connection_id", providerId)
      .neq("status", "disabled")
      .limit(20);
    if (error) return { key: null, error: "NO_ACTIVE_KEY" };
    const rows = orderProviderTestKeys((data ?? []) as ProviderKeyRow[]);
    if (rows.length === 0) {
      // A keyless provider (for example OVHcloud anonymous) needs no stored key at all.
      const { data: provider } = await svc
        .from("provider_connections")
        .select("provider_name,display_name,endpoint,metadata")
        .eq("id", providerId)
        .maybeSingle();
      if (isKeylessProvider((provider ?? null) as { provider_name?: string | null; endpoint?: string | null; metadata?: Record<string, unknown> | null } | null)) {
        return { key: { id: "", apiKey: "" }, error: null };
      }
      return { key: null, error: "NO_ACTIVE_KEY" };
    }
    for (const row of rows) {
      const id = String(row.id ?? "");
      const ciphertext = String(row.ciphertext ?? "");
      if (!id || !ciphertext) continue;
      const apiKey = await decryptSecret(ciphertext, providerKeyAad(id, providerId));
      if (apiKey) return { key: { id, apiKey }, error: null };
    }
    return { key: null, error: "KEY_DECRYPT_FAILED" };
  } catch {
    return { key: null, error: "NO_ACTIVE_KEY" };
  }
}
