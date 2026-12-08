import { env } from "./env";

// Web Crypto implementation of the same `v1:iv:tag:ciphertext` AES-256-GCM format the Node version
// wrote, so keys already stored in the database keep working.
const encoder = new TextEncoder();

function base64ToBytes(input: string): Uint8Array<ArrayBuffer> {
  const normalized = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array<ArrayBuffer>): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Version 1 uses SK_PROVIDER_ENCRYPTION_KEY; later versions use SK_ENCRYPTION_KEY_V<n> (key rotation). */
function keyEnvName(version: number): string {
  return version === 1 ? "SK_PROVIDER_ENCRYPTION_KEY" : `SK_ENCRYPTION_KEY_V${version}`;
}

async function importKeyFor(version: number): Promise<CryptoKey | null> {
  const value = (env as unknown as Record<string, string | undefined>)[keyEnvName(version)]?.trim() ?? "";
  if (!value) return null;
  let raw: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  if (/^[0-9a-f]{64}$/i.test(value)) raw = hexToBytes(value);
  else { try { raw = base64ToBytes(value); } catch { raw = new Uint8Array(0); } }
  if (raw.length !== 32) raw = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

const importKey = () => importKeyFor(1);

export async function encryptProviderSecret(value: string): Promise<string | null> {
  const key = await importKey();
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, encoder.encode(value)));
  const cipherText = sealed.subarray(0, sealed.length - 16);
  const tag = sealed.subarray(sealed.length - 16);
  return `v1:${bytesToBase64Url(iv)}:${bytesToBase64Url(tag)}:${bytesToBase64Url(cipherText)}`;
}

export async function decryptProviderSecret(value: string): Promise<string | null> {
  const parts = value.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const key = await importKey();
  if (!key) return null;
  try {
    const iv = base64ToBytes(parts[1]);
    const tag = base64ToBytes(parts[2]);
    const cipherText = base64ToBytes(parts[3]);
    const joined = new Uint8Array(cipherText.length + tag.length);
    joined.set(cipherText);
    joined.set(tag, cipherText.length);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, tagLength: 128 }, key, joined);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** Constant-time string comparison (compares SHA-256 digests so lengths do not leak). */
export async function safeEqual(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([crypto.subtle.digest("SHA-256", encoder.encode(a)), crypto.subtle.digest("SHA-256", encoder.encode(b))]);
  const x = new Uint8Array(left);
  const y = new Uint8Array(right);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// ---- Version 2: bound to its database row (AAD) and to a master-key version -------------------------
export const CURRENT_KEY_VERSION = 1;

/** AAD for a row of `ai_provider_keys`; a ciphertext cannot be moved to another key row or provider. */
export const providerKeyAad = (keyId: string, providerId: string) => `sk|ai_provider_keys|${keyId}|${providerId}`;
/** AAD for a row of `vault_secrets`. */
export const vaultAad = (secretId: string, ownerId: string, kind: string) => `sk|vault|${secretId}|${ownerId}|${kind}`;

/** `v2:<keyVersion>:<iv>:<tag>:<data>`. Returns null when no master key is configured. */
export async function encryptSecret(value: string, aad: string, version = CURRENT_KEY_VERSION): Promise<string | null> {
  const key = await importKeyFor(version);
  if (!key) return null;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, tagLength: 128, additionalData: encoder.encode(aad) }, key, encoder.encode(value)));
  return `v2:${version}:${bytesToBase64Url(iv)}:${bytesToBase64Url(sealed.subarray(sealed.length - 16))}:${bytesToBase64Url(sealed.subarray(0, sealed.length - 16))}`;
}

/** Reads both formats: legacy `v1` (no AAD) and `v2` (AAD must match, or decryption fails). */
export async function decryptSecret(value: string, aad: string): Promise<string | null> {
  const parts = value.split(":");
  if (parts[0] === "v1" && parts.length === 4) return decryptProviderSecret(value);
  if (parts[0] !== "v2" || parts.length !== 5) return null;
  const version = Number(parts[1]);
  if (!Number.isInteger(version) || version < 1) return null;
  const key = await importKeyFor(version);
  if (!key) return null;
  try {
    const cipherText = base64ToBytes(parts[4]);
    const tag = base64ToBytes(parts[3]);
    const joined = new Uint8Array(cipherText.length + tag.length);
    joined.set(cipherText);
    joined.set(tag, cipherText.length);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(parts[2]), tagLength: 128, additionalData: encoder.encode(aad) }, key, joined);
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
