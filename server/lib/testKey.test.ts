import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it } from "vitest";
import { env } from "../env";
import { encryptSecret, providerKeyAad } from "../providerSecrets";
import { orderProviderTestKeys, readProviderTestKey } from "./testKey";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function fakeSvc(rows: Array<Record<string, unknown>>, error: unknown = null): SupabaseClient {
  const chain = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    limit: async () => ({ data: rows, error }),
  };
  return { from: () => chain } as unknown as SupabaseClient;
}

describe("diagnostic provider key reader", () => {
  beforeEach(() => { env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY; });

  it("puts active keys before invalid ones, ordered by priority, and drops disabled keys", () => {
    const rows = [
      { id: "disabled", status: "disabled", priority: 1 },
      { id: "invalid-low", status: "invalid", priority: 5 },
      { id: "active-second", status: "active", priority: 20 },
      { id: "active-first", status: "active", priority: 10 },
    ];
    expect(orderProviderTestKeys(rows).map(row => row.id)).toEqual(["active-first", "active-second", "invalid-low"]);
  });

  it("decrypts the chosen key directly, so a cooling key still gives a real test", async () => {
    const keyId = "11111111-1111-1111-1111-111111111111";
    const providerId = "22222222-2222-2222-2222-222222222222";
    const ciphertext = await encryptSecret("sk-openrouter-test", providerKeyAad(keyId, providerId));
    const result = await readProviderTestKey(fakeSvc([{ id: keyId, ciphertext, status: "active", priority: 1 }]), providerId);
    expect(result).toEqual({ key: { id: keyId, apiKey: "sk-openrouter-test" }, error: null });
  });

  it("reports NO_ACTIVE_KEY when the provider has no usable key", async () => {
    expect(await readProviderTestKey(fakeSvc([{ id: "k", ciphertext: "x", status: "disabled" }]), "p")).toEqual({ key: null, error: "NO_ACTIVE_KEY" });
    expect(await readProviderTestKey(fakeSvc([]), "p")).toEqual({ key: null, error: "NO_ACTIVE_KEY" });
    expect(await readProviderTestKey(fakeSvc([], new Error("db down")), "p")).toEqual({ key: null, error: "NO_ACTIVE_KEY" });
  });

  it("reports KEY_DECRYPT_FAILED when no stored value can be read", async () => {
    expect(await readProviderTestKey(fakeSvc([{ id: "k", ciphertext: "nonsense", status: "active" }]), "p")).toEqual({ key: null, error: "KEY_DECRYPT_FAILED" });
  });
});
