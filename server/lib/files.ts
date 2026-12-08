/** Pure helpers for member file uploads (limits mirror the storage bucket from migration 0004). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const USER_QUOTA_BYTES = 300 * 1024 * 1024;
const ALLOWED_PREFIXES = ["image/", "video/", "audio/", "text/"];
const ALLOWED_TYPES = new Set(["application/pdf", "application/zip", "application/json"]);

export function isAllowedMime(type: string): boolean {
  const lower = type.trim().toLowerCase();
  return ALLOWED_TYPES.has(lower) || ALLOWED_PREFIXES.some(prefix => lower.startsWith(prefix));
}

/** Storage keys must be plain ASCII; the member's real file name is kept in the database. */
export function safeObjectName(name: string): string {
  const base = name.normalize("NFKD").replace(/[^\x20-\x7E]/g, "").split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^[._]+/, "").slice(0, 80);
  return cleaned || "file";
}

export function displayName(name: string): string {
  return name.replace(/[\u0000-\u001f\u007f]/g, "").split(/[\\/]/).pop()!.trim().slice(0, 200) || "file";
}

export type UploadCheck = { ok: true } | { ok: false; status: number; code: string };

export function checkUpload(input: { size: unknown; type: unknown; usedBytes: number }): UploadCheck {
  const size = Number(input.size);
  if (!Number.isFinite(size) || size <= 0) return { ok: false, status: 400, code: "INVALID_FILE_SIZE" };
  if (size > MAX_FILE_BYTES) return { ok: false, status: 413, code: "FILE_TOO_LARGE" };
  if (typeof input.type !== "string" || !isAllowedMime(input.type)) return { ok: false, status: 415, code: "FILE_TYPE_NOT_ALLOWED" };
  if (input.usedBytes + size > USER_QUOTA_BYTES) return { ok: false, status: 413, code: "STORAGE_QUOTA_EXCEEDED" };
  return { ok: true };
}

/** `<userId>/<fileId>-<name>`: the id inside the path ties the stored object to its database row. */
export function objectPath(userId: string, fileId: string, name: string): string {
  return `${userId}/${fileId}-${safeObjectName(name)}`;
}

export function parseObjectPath(userId: string, path: unknown): { fileId: string; fileName: string } | null {
  if (typeof path !== "string") return null;
  const match = new RegExp(`^${userId}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})-([a-zA-Z0-9._-]{1,80})$`, "i").exec(path);
  return match ? { fileId: match[1], fileName: `${match[1]}-${match[2]}` } : null;
}
