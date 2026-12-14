/**
 * Web Push without a library.
 *
 * Two small pieces: a VAPID token (ES256 JWT) and one aes128gcm message (RFC 8291). Both use only
 * WebCrypto, so this runs in the Worker. The private key never leaves the server.
 */

const encoder = new TextEncoder();

export function base64UrlToBytes(value: string): Uint8Array {
  const clean = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Workers types narrow importKey to a few overloads; WebCrypto accepts these raw forms too. */
const importRaw = (data: Uint8Array, algorithm: unknown, usages: string[]): Promise<CryptoKey> =>
  (crypto.subtle.importKey as unknown as (format: string, keyData: BufferSource, alg: unknown, extractable: boolean, use: string[]) => Promise<CryptoKey>)(
    "raw", data as unknown as BufferSource, algorithm, false, usages,
  );

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};

/** The visible JWT header and claims of a VAPID token. Pure, so it can be tested. */
export function vapidJwtParts(input: { audience: string; subject: string; nowSeconds: number; ttlSeconds?: number }): { header: Record<string, string>; claims: Record<string, number | string> } {
  return {
    header: { typ: "JWT", alg: "ES256" },
    claims: {
      aud: input.audience,
      exp: input.nowSeconds + (input.ttlSeconds ?? 12 * 3600),
      sub: input.subject,
    },
  };
}

/** Signs one VAPID token. `privateKey` is the raw 32-byte P-256 scalar, base64url. */
export async function vapidToken(input: { audience: string; subject: string; publicKey: string; privateKey: string; nowSeconds?: number }): Promise<string> {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const { header, claims } = vapidJwtParts({ audience: input.audience, subject: input.subject, nowSeconds: now });
  const unsigned = `${bytesToBase64Url(encoder.encode(JSON.stringify(header)))}.${bytesToBase64Url(encoder.encode(JSON.stringify(claims)))}`;
  // The public key carries the x and y of the same pair; the private key carries d.
  const pub = base64UrlToBytes(input.publicKey);
  const jwk: JsonWebKey = {
    kty: "EC", crv: "P-256", ext: true,
    x: bytesToBase64Url(pub.slice(1, 33)),
    y: bytesToBase64Url(pub.slice(33, 65)),
    d: bytesToBase64Url(base64UrlToBytes(input.privateKey)),
  };
  // Workers types only list the raw overload; WebCrypto does accept a JsonWebKey here.
  const key = await crypto.subtle.importKey("jwk", jwk as unknown as BufferSource, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned)));
  return `${unsigned}.${bytesToBase64Url(signature)}`;
}

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await importRaw(ikm, "HKDF", ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return new Uint8Array(bits);
}

export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string };
export type EncryptedPush = { body: Uint8Array; headers: { authorization: string; "content-encoding": string; "content-type": string; ttl: string; urgency: string } };

/** One encrypted push message for one subscription. */
export async function encryptPush(input: {
  subscription: PushSubscriptionInput;
  payload: unknown;
  vapid: { publicKey: string; privateKey: string; subject: string };
  ttlSeconds?: number;
}): Promise<EncryptedPush> {
  const audience = new URL(input.subscription.endpoint).origin;
  const authorization = `vapid t=${await vapidToken({ audience, subject: input.vapid.subject, publicKey: input.vapid.publicKey, privateKey: input.vapid.privateKey })}, k=${input.vapid.publicKey}`;

  const uaPublic = base64UrlToBytes(input.subscription.p256dh);
  const authSecret = base64UrlToBytes(input.subscription.auth);
  const ephemeral = await (crypto.subtle.generateKey as unknown as (algorithm: unknown, extractable: boolean, usages: string[]) => Promise<CryptoKeyPair>)(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"],
  );
  const asPublic = new Uint8Array(await (crypto.subtle.exportKey as unknown as (format: string, key: CryptoKey) => Promise<ArrayBuffer>)("raw", ephemeral.publicKey));
  const uaKey = await importRaw(uaPublic, { name: "ECDH", namedCurve: "P-256" }, []);
  const ecdh = { name: "ECDH", public: uaKey } as unknown as Parameters<SubtleCrypto["deriveBits"]>[0];
  const shared = new Uint8Array(await crypto.subtle.deriveBits(ecdh, ephemeral.privateKey, 256));

  const keyInfo = concat(encoder.encode("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12);

  const plaintext = concat(encoder.encode(JSON.stringify(input.payload)), new Uint8Array([0x02]));
  const aesKey = await importRaw(cek, "AES-GCM", ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext));

  // Header: salt (16) | record size (4, big endian) | key id length (1) | key id (65).
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = 65;
  header.set(asPublic, 21);
  return {
    body: concat(header, ciphertext),
    headers: {
      authorization,
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: String(input.ttlSeconds ?? 3600),
      urgency: "normal",
    },
  };
}
