import { beforeEach, describe, expect, it } from "vitest";
import { env } from "./env";
import { addProviderKey, keyCounts, parseKeyList } from "./providerKeys";
import { decryptSecret, providerKeyAad } from "./providerSecrets";

describe("provider key helpers", () => {
  beforeEach(() => { env.SK_PROVIDER_ENCRYPTION_KEY = "ab".repeat(32); });

  it("stores only ciphertext, bound to the new row and provider", async () => {
    let inserted: any;
    const svc: any = { from: () => ({ insert: async (row: any) => { inserted = row; return { error: null }; } }) };
    const result = await addProviderKey(svc, { providerId: "prov-1", label: "key-1", apiKey: "gsk_secret_ABCD", createdBy: "admin-1", dailyRequestLimit: 1000 });
    expect("id" in result).toBe(true);
    expect(JSON.stringify(inserted).includes("gsk_secret")).toBe(false);
    expect(inserted.key_hint).toBe("ABCD");
    expect(inserted.daily_request_limit).toBe(1000);
    expect(await decryptSecret(inserted.ciphertext, providerKeyAad(inserted.id, "prov-1"))).toBe("gsk_secret_ABCD");
    expect(await decryptSecret(inserted.ciphertext, providerKeyAad(inserted.id, "other"))).toBeNull();
  });
  it("reports a missing master key or a failed insert without leaking anything", async () => {
    env.SK_PROVIDER_ENCRYPTION_KEY = "";
    const svc: any = { from: () => ({ insert: async () => ({ error: null }) }) };
    expect(await addProviderKey(svc, { providerId: "p", label: "l", apiKey: "x".repeat(20), createdBy: "a" })).toEqual({ error: "PROVIDER_ENCRYPTION_NOT_CONFIGURED" });
    env.SK_PROVIDER_ENCRYPTION_KEY = "ab".repeat(32);
    const failing: any = { from: () => ({ insert: async () => ({ error: { message: "dup" } }) }) };
    expect(await addProviderKey(failing, { providerId: "p", label: "l", apiKey: "x".repeat(20), createdBy: "a" })).toEqual({ error: "PROVIDER_KEY_CREATE_FAILED" });
  });
  it("counts keys per provider", async () => {
    const client: any = { from: () => ({ select: () => ({ limit: async () => ({ data: [
      { provider_connection_id: "a", status: "active" }, { provider_connection_id: "a", status: "invalid" }, { provider_connection_id: "b", status: "active" },
    ] }) }) }) };
    const counts = await keyCounts(client);
    expect(counts.get("a")).toEqual({ total: 2, active: 1 });
    expect(counts.get("b")).toEqual({ total: 1, active: 1 });
  });
  it("parses a pasted list of keys", () => {
    expect(parseKeyList("gsk_aaaaaaaa\n  gsk_bbbbbbbb ,gsk_aaaaaaaa\n\nshort\nhas space inside")).toEqual(["gsk_aaaaaaaa", "gsk_bbbbbbbb"]);
    expect(parseKeyList(["sk-or-1234567890", 5, ""])).toEqual(["sk-or-1234567890"]);
    expect(parseKeyList(undefined)).toEqual([]);
  });
});
