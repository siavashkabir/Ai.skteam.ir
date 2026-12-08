import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { env } from "./env";
import { decryptProviderSecret, encryptProviderSecret, safeEqual } from "./providerSecrets";

const HEX_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

// The exact format the previous Node implementation wrote.
function legacyEncrypt(value: string, key: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}:${encrypted.toString("base64url")}`;
}
function legacyDecrypt(value: string, key: Buffer) {
  const parts = value.split(":");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
  decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8");
}

describe("provider secrets (Web Crypto)", () => {
  beforeEach(() => { env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY; });

  it("round-trips a secret", async () => {
    const sealed = await encryptProviderSecret("sk-test-123");
    expect(sealed?.startsWith("v1:")).toBe(true);
    expect(await decryptProviderSecret(sealed!)).toBe("sk-test-123");
  });
  it("reads values written by the old Node implementation", async () => {
    expect(await decryptProviderSecret(legacyEncrypt("legacy-key-ünïcode", Buffer.from(HEX_KEY, "hex")))).toBe("legacy-key-ünïcode");
  });
  it("writes values the old Node implementation can read", async () => {
    const sealed = await encryptProviderSecret("new-key");
    expect(legacyDecrypt(sealed!, Buffer.from(HEX_KEY, "hex"))).toBe("new-key");
  });
  it("accepts a base64 key and derives a key from any other passphrase like before", async () => {
    const raw = Buffer.from(HEX_KEY, "hex");
    env.SK_PROVIDER_ENCRYPTION_KEY = raw.toString("base64");
    expect(await decryptProviderSecret(legacyEncrypt("b64", raw))).toBe("b64");
    const { createHash } = await import("node:crypto");
    env.SK_PROVIDER_ENCRYPTION_KEY = "just a passphrase";
    expect(await decryptProviderSecret(legacyEncrypt("pass", createHash("sha256").update("just a passphrase").digest()))).toBe("pass");
  });
  it("returns null for tampering, wrong key, bad format or a missing key", async () => {
    const sealed = (await encryptProviderSecret("secret"))!;
    const parts = sealed.split(":");
    parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith("AA") ? "BB" : "AA");
    expect(await decryptProviderSecret(parts.join(":"))).toBeNull();
    expect(await decryptProviderSecret("v2:a:b:c")).toBeNull();
    expect(await decryptProviderSecret("garbage")).toBeNull();
    env.SK_PROVIDER_ENCRYPTION_KEY = "f".repeat(64);
    expect(await decryptProviderSecret(sealed)).toBeNull();
    env.SK_PROVIDER_ENCRYPTION_KEY = "";
    expect(await decryptProviderSecret(sealed)).toBeNull();
    expect(await encryptProviderSecret("x")).toBeNull();
  });
  it("compares strings without leaking length", async () => {
    expect(await safeEqual("abc", "abc")).toBe(true);
    expect(await safeEqual("abc", "abd")).toBe(false);
    expect(await safeEqual("abc", "abcd")).toBe(false);
    expect(await safeEqual("", "")).toBe(true);
  });
});

import { decryptSecret, encryptSecret, providerKeyAad, vaultAad } from "./providerSecrets";

describe("secrets v2 (AAD + key versions)", () => {
  beforeEach(() => { env.SK_PROVIDER_ENCRYPTION_KEY = HEX_KEY; (env as any).SK_ENCRYPTION_KEY_V2 = "b".repeat(64); });
  const aad = providerKeyAad("key-1", "prov-1");

  it("round-trips and tags the key version", async () => {
    const sealed = await encryptSecret("gsk_live_abc", aad);
    expect(sealed?.startsWith("v2:1:")).toBe(true);
    expect(await decryptSecret(sealed!, aad)).toBe("gsk_live_abc");
  });
  it("refuses to decrypt for another row, provider or owner (AAD mismatch)", async () => {
    const sealed = (await encryptSecret("secret", aad))!;
    expect(await decryptSecret(sealed, providerKeyAad("key-2", "prov-1"))).toBeNull();
    expect(await decryptSecret(sealed, providerKeyAad("key-1", "prov-2"))).toBeNull();
    const vault = (await encryptSecret("ghp_token", vaultAad("s1", "owner-a", "github")))!;
    expect(await decryptSecret(vault, vaultAad("s1", "owner-b", "github"))).toBeNull();
    expect(await decryptSecret(vault, vaultAad("s1", "owner-a", "cloudflare"))).toBeNull();
    expect(await decryptSecret(vault, vaultAad("s1", "owner-a", "github"))).toBe("ghp_token");
  });
  it("supports key rotation: each ciphertext uses the key of its own version", async () => {
    const old = (await encryptSecret("old", aad, 1))!;
    const next = (await encryptSecret("new", aad, 2))!;
    expect(next.startsWith("v2:2:")).toBe(true);
    expect(await decryptSecret(old, aad)).toBe("old");
    expect(await decryptSecret(next, aad)).toBe("new");
    delete (env as any).SK_ENCRYPTION_KEY_V2;
    expect(await decryptSecret(next, aad)).toBeNull();
    expect(await encryptSecret("x", aad, 2)).toBeNull();
  });
  it("still reads legacy v1 values regardless of the AAD given", async () => {
    const legacy = (await encryptProviderSecret("legacy"))!;
    expect(await decryptSecret(legacy, aad)).toBe("legacy");
  });
  it("rejects malformed values and tampering", async () => {
    const sealed = (await encryptSecret("secret", aad))!;
    const parts = sealed.split(":");
    parts[4] = parts[4].slice(0, -2) + (parts[4].endsWith("AA") ? "BB" : "AA");
    expect(await decryptSecret(parts.join(":"), aad)).toBeNull();
    expect(await decryptSecret("v2:x:a:b:c", aad)).toBeNull();
    expect(await decryptSecret("v2:1:a:b", aad)).toBeNull();
    expect(await decryptSecret("nonsense", aad)).toBeNull();
  });
});
