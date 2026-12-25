import type { SupabaseClient } from "@supabase/supabase-js";
import { createActionRecord, type AccountRow, type ActionRow, SOCIAL_BUCKET } from "./service";
import { parseTehranSchedule } from "./time";

/** The allowed upload types for scheduled feed posts and stories. */
export const UPLOAD_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/** One file may not exceed this size; the quota of the user is checked too. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const DEFAULT_MEDIA_QUOTA_MB = 100;
/** Files without a schedule are removed after this many days. */
export const UPLOAD_TTL_DAYS = 30;
/** An upload that no row references is an orphan after this many hours. */
export const ORPHAN_AGE_HOURS = 24;

export const MEDIA_WARNING_FA =
  "فایل آپلودشده فقط تا لحظهٔ انتشار روی سرور نگه داشته می‌شود و بعد از انتشار خودکار پاک می‌شود. آپلود و زمان‌بندی هیچ توکنی مصرف نمی‌کند. مسئولیت محتوا و حق نشر با خودت است.";

export const MEDIA_ERRORS = {
  TYPE: "فقط عکس JPG/PNG/WebP یا ویدیو MP4/MOV قبول می‌شود.",
  EMPTY: "فایل خالی است.",
  TOO_LARGE: "حجم فایل بیشتر از ۲۵ مگابایت است.",
  QUOTA: "حجم آپلود از سهمیهٔ حجمی تو بیشتر است. برای حجم بیشتر، حجم اضافه را از پنل مدیر بگیر.",
  UPLOAD_FAILED: "ذخیرهٔ فایل انجام نشد؛ دوباره تلاش کن.",
  NOT_FOUND: "فایل آپلودشده پیدا نشد.",
  USED: "این فایل قبلاً برای یک کار استفاده شده است.",
  SCHEDULE: "زمان معتبر نیست؛ تاریخ و ساعت را به وقت تهران وارد کن.",
  ACTION_FAILED: "زمان‌بندی انتشار ذخیره نشد.",
};

export type MediaQuota = { quotaMb: number; usedBytes: number; remainingBytes: number };

type UploadRow = {
  id: string; owner_id: string; action_id?: string | null; storage_path: string; mime_type: string;
  size_bytes: number; status: string; expires_at?: string | null; created_at?: string | null; updated_at?: string | null;
};

/** Reads the per-user volume quota; a missing column or row falls back to the default. */
export async function loadMediaQuota(svc: SupabaseClient, ownerId: string): Promise<MediaQuota> {
  let quotaMb = DEFAULT_MEDIA_QUOTA_MB;
  try {
    const { data, error } = await svc.from("instagram_entitlements")
      .select("media_quota_mb").eq("owner_id", ownerId).maybeSingle();
    if (!error) {
      const value = Number((data as { media_quota_mb?: unknown } | null)?.media_quota_mb);
      if (Number.isFinite(value) && value >= 0) quotaMb = Math.floor(value);
    }
  } catch { /* old database: default quota */ }
  let usedBytes = 0;
  try {
    const { data, error } = await svc.from("instagram_media_uploads")
      .select("size_bytes,status").eq("owner_id", ownerId).in("status", ["stored", "attached"]).limit(2000);
    if (!error) {
      usedBytes = (data ?? []).reduce((sum: number, row: unknown) => sum + Math.max(0, Number((row as { size_bytes?: unknown }).size_bytes) || 0), 0);
    }
  } catch { usedBytes = 0; }
  const quotaBytes = quotaMb * 1024 * 1024;
  return { quotaMb, usedBytes, remainingBytes: Math.max(0, quotaBytes - usedBytes) };
}

export type StoreUploadInput = { ownerId: string; bytes: Uint8Array; mimeType: string; fileName?: string; now?: () => number };

/** Stores one uploaded file in the private bucket. It consumes zero model tokens. */
export async function storeUploadedMedia(
  svc: SupabaseClient,
  input: StoreUploadInput,
): Promise<{ ok: true; upload: UploadRow; quota: MediaQuota } | { ok: false; code: string; status: number; message: string }> {
  const mimeType = input.mimeType.split(";")[0].trim().toLowerCase();
  const extension = UPLOAD_MIME[mimeType];
  if (!extension) return { ok: false, code: "MEDIA_TYPE_INVALID", status: 400, message: MEDIA_ERRORS.TYPE };
  if (input.bytes.byteLength === 0) return { ok: false, code: "MEDIA_EMPTY", status: 400, message: MEDIA_ERRORS.EMPTY };
  if (input.bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, code: "MEDIA_TOO_LARGE", status: 413, message: MEDIA_ERRORS.TOO_LARGE };
  const quota = await loadMediaQuota(svc, input.ownerId);
  if (input.bytes.byteLength > quota.remainingBytes) {
    return { ok: false, code: "MEDIA_QUOTA_EXCEEDED", status: 402, message: MEDIA_ERRORS.QUOTA };
  }
  const now = input.now ?? Date.now;
  const id = crypto.randomUUID();
  const path = `${input.ownerId}/instagram/uploads/${id}.${extension}`;
  const upload = await svc.storage.from(SOCIAL_BUCKET).upload(path, input.bytes, { contentType: mimeType, upsert: false });
  if (upload.error) return { ok: false, code: "MEDIA_UPLOAD_FAILED", status: 502, message: MEDIA_ERRORS.UPLOAD_FAILED };
  const nowIso = new Date(now()).toISOString();
  const expiresAt = new Date(now() + UPLOAD_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const row = {
    id, owner_id: input.ownerId, action_id: null, storage_path: path, mime_type: mimeType,
    size_bytes: input.bytes.byteLength, status: "stored", expires_at: expiresAt, created_at: nowIso, updated_at: nowIso,
  };
  const saved = await svc.from("instagram_media_uploads").insert(row).select("*").single();
  if (saved.error || !saved.data) {
    await svc.storage.from(SOCIAL_BUCKET).remove([path]).catch(() => null);
    return { ok: false, code: "MEDIA_UPLOAD_FAILED", status: 502, message: MEDIA_ERRORS.UPLOAD_FAILED };
  }
  const after = {
    quotaMb: quota.quotaMb,
    usedBytes: quota.usedBytes + input.bytes.byteLength,
    remainingBytes: Math.max(0, quota.remainingBytes - input.bytes.byteLength),
  };
  return { ok: true, upload: saved.data as UploadRow, quota: after };
}

export type ScheduleUploadInput = {
  ownerId: string; account: AccountRow; uploadId: string; destination: string;
  title?: string | null; caption?: string | null; scheduledAt?: string | null; now?: () => number;
};

/** Turns one uploaded file into a scheduled feed post or story. Zero model tokens are used. */
export async function scheduleUploadedAction(
  svc: SupabaseClient,
  input: ScheduleUploadInput,
): Promise<{ ok: true; action: ActionRow } | { ok: false; code: string; status: number; message: string }> {
  const destination = input.destination === "story" ? "story" : input.destination === "feed" || input.destination === "post" ? "post" : "";
  if (!destination) return { ok: false, code: "INVALID_DESTINATION", status: 400, message: "مقصد باید فید یا استوری باشد." };
  const when = parseTehranSchedule(input.scheduledAt ?? "");
  if (!when) return { ok: false, code: "INVALID_SCHEDULE", status: 400, message: MEDIA_ERRORS.SCHEDULE };
  const { data, error } = await svc.from("instagram_media_uploads")
    .select("*").eq("id", input.uploadId).eq("owner_id", input.ownerId).maybeSingle();
  const upload = (error || !data) ? null : (data as UploadRow);
  if (!upload) return { ok: false, code: "UPLOAD_NOT_FOUND", status: 404, message: MEDIA_ERRORS.NOT_FOUND };
  if (upload.status !== "stored") return { ok: false, code: "UPLOAD_ALREADY_USED", status: 409, message: MEDIA_ERRORS.USED };
  const nowMs = (input.now ?? Date.now)();
  const created = await createActionRecord(svc, {
    ownerId: input.ownerId, account: input.account, actionType: destination,
    title: destination === "post" ? (input.title?.trim() || null) : null,
    caption: input.caption ?? null,
    mediaPath: upload.storage_path, mediaType: upload.mime_type,
    scheduledAt: when.toISOString(), timezone: "Asia/Tehran", now: nowMs,
  });
  if (!created.ok) return { ok: false, code: created.code, status: 422, message: created.message ?? MEDIA_ERRORS.ACTION_FAILED };
  // The file is kept until the scheduled moment plus a short grace period for retries.
  const expiresAt = new Date(Math.max(nowMs + UPLOAD_TTL_DAYS * 24 * 60 * 60 * 1000, when.getTime() + 7 * 24 * 60 * 60 * 1000)).toISOString();
  const linked = await svc.from("instagram_media_uploads")
    .update({ status: "attached", action_id: created.action.id, expires_at: expiresAt, updated_at: new Date(nowMs).toISOString() })
    .eq("id", upload.id).eq("owner_id", input.ownerId);
  if (linked.error) {
    // Roll back the action so a file is never both reused and scheduled.
    await svc.from("instagram_actions").delete().eq("id", created.action.id).eq("owner_id", input.ownerId);
    return { ok: false, code: "UPLOAD_LINK_FAILED", status: 502, message: MEDIA_ERRORS.ACTION_FAILED };
  }
  return { ok: true, action: created.action };
}

async function removeStoredFile(svc: SupabaseClient, path: string): Promise<boolean> {
  try {
    const result = await svc.storage.from(SOCIAL_BUCKET).remove([path]);
    return !result.error;
  } catch { return false; }
}

/**
 * Cleanup job: deletes expired uploads, files of deleted or published actions and orphan files
 * that no active upload row references. Best effort; never throws to the cron caller.
 */
export async function cleanupMediaUploads(
  svc: SupabaseClient,
  options: { now?: () => number } = {},
): Promise<{ expired: number; orphans: number; deleted: number; error?: string }> {
  const nowMs = (options.now ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  let expired = 0; let orphans = 0; let deleted = 0;
  let uploads: UploadRow[] = [];
  try {
    const { data, error } = await svc.from("instagram_media_uploads")
      .select("*").in("status", ["stored", "attached"]).order("created_at", { ascending: true }).limit(200);
    if (error) return { expired: 0, orphans: 0, deleted: 0, error: error.message };
    uploads = (data ?? []) as UploadRow[];
  } catch (error) {
    return { expired: 0, orphans: 0, deleted: 0, error: error instanceof Error ? error.message : "read failed" };
  }
  const actionIds = [...new Set(uploads.map(row => row.action_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const actionById = new Map<string, { id: string; status?: string | null; scheduled_at?: string | null }>();
  if (actionIds.length > 0) {
    try {
      const { data } = await svc.from("instagram_actions").select("id,status,scheduled_at").in("id", actionIds);
      for (const row of (data ?? []) as Array<{ id: string; status?: string | null; scheduled_at?: string | null }>) actionById.set(String(row.id), row);
    } catch { /* treat actions as missing */ }
  }
  for (const row of uploads) {
    const expiresAt = row.expires_at ? Date.parse(row.expires_at) : NaN;
    const isExpired = Number.isFinite(expiresAt) && expiresAt <= nowMs;
    const action = row.action_id ? actionById.get(row.action_id) : undefined;
    const isOrphan = row.status === "attached" && !action;
    const isPublished = action?.status === "published";
    const stillScheduled = action && ["scheduled", "queued"].includes(String(action.status)) && action.scheduled_at && Date.parse(action.scheduled_at) > nowMs;
    if (isPublished) {
      if (await removeStoredFile(svc, row.storage_path)) {
        await svc.from("instagram_media_uploads").update({ status: "deleted", updated_at: nowIso }).eq("id", row.id).eq("owner_id", row.owner_id);
        deleted += 1;
      }
      continue;
    }
    if (isOrphan) {
      if (await removeStoredFile(svc, row.storage_path)) {
        await svc.from("instagram_media_uploads").update({ status: "expired", updated_at: nowIso }).eq("id", row.id).eq("owner_id", row.owner_id);
        orphans += 1;
      }
      continue;
    }
    if (isExpired && !stillScheduled) {
      if (await removeStoredFile(svc, row.storage_path)) {
        await svc.from("instagram_media_uploads").update({ status: "expired", updated_at: nowIso }).eq("id", row.id).eq("owner_id", row.owner_id);
        expired += 1;
      }
    }
  }
  // Orphan files: objects under the uploads folder that no active row references.
  const owners = [...new Set(uploads.map(row => row.owner_id))].slice(0, 20);
  for (const ownerId of owners) {
    try {
      const listing = await svc.storage.from(SOCIAL_BUCKET).list(`${ownerId}/instagram/uploads`, { limit: 200 });
      if (listing.error || !Array.isArray(listing.data)) continue;
      const active = new Set(uploads.filter(row => row.owner_id === ownerId && ["stored", "attached"].includes(row.status)).map(row => row.storage_path));
      for (const item of listing.data as Array<{ name?: string; created_at?: string | null }>) {
        const name = typeof item.name === "string" ? item.name : "";
        if (!name) continue;
        const path = `${ownerId}/instagram/uploads/${name}`;
        if (active.has(path)) continue;
        const created = item.created_at ? Date.parse(item.created_at) : NaN;
        if (Number.isFinite(created) && nowMs - created < ORPHAN_AGE_HOURS * 60 * 60 * 1000) continue;
        if (await removeStoredFile(svc, path)) orphans += 1;
      }
    } catch { /* listing is best effort */ }
  }
  return { expired, orphans, deleted };
}

