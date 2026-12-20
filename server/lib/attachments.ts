import type { SupabaseClient } from "@supabase/supabase-js";
import type { ModelImage } from "./chatContext";

const BUCKET = "sk-private-files";
const MAX_TEXT_BYTES = 200 * 1024;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES = 5;
const TEXT_TYPES = ["text/", "application/json", "application/xml", "application/javascript"];

function isTextLike(mime: string): boolean {
  const value = mime.toLowerCase();
  return TEXT_TYPES.some(prefix => value.startsWith(prefix)) || value.endsWith("+json") || value.endsWith("+xml");
}

function prettySize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** The ids of the image files in this turn, so the panel can pick a vision model first. */
export async function imageAttachmentIds(svc: SupabaseClient, ownerId: string, fileIds: unknown): Promise<string[]> {
  const ids = Array.isArray(fileIds)
    ? [...new Set(fileIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 5)
    : [];
  if (!ids.length) return [];
  const { data } = await svc.from("files").select("id,mime_type").in("id", ids).eq("owner_id", ownerId);
  return (data ?? []).filter(row => String((row as { mime_type?: string }).mime_type ?? "").toLowerCase().startsWith("image/")).map(row => String((row as { id: string }).id));
}

export type AttachmentBundle = { context: string; images: ModelImage[] };

/**
 * Turns the member's uploaded files into what the model receives:
 * - images are downloaded from the private bucket and sent as real image content parts (base64),
 * - text-like files are inlined (capped at 200 KB each),
 * - other binary files are named in the prompt only.
 */
export async function attachmentBundle(
  svc: SupabaseClient,
  ownerId: string,
  fileIds: unknown,
): Promise<AttachmentBundle> {
  const ids = Array.isArray(fileIds)
    ? [...new Set(fileIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 5)
    : [];
  if (!ids.length) return { context: "", images: [] };

  const { data: rows } = await svc
    .from("files")
    .select("id,original_name,mime_type,size_bytes,object_key")
    .in("id", ids)
    .eq("owner_id", ownerId);

  const parts: string[] = [];
  const images: ModelImage[] = [];
  for (const row of rows ?? []) {
    const name = String(row.original_name ?? "file");
    const mime = String(row.mime_type ?? "application/octet-stream");
    const size = Number(row.size_bytes ?? 0);
    const header = `[${name} · ${mime} · ${prettySize(size)}]`;
    if (mime.toLowerCase().startsWith("image/")) {
      if (images.length >= MAX_IMAGES) {
        parts.push(`${header}\n(حداکثر ${MAX_IMAGES} عکس در یک پیام ارسال می‌شود؛ این عکس ارسال نشد.)`);
        continue;
      }
      if (size > MAX_IMAGE_BYTES) {
        parts.push(`${header}\n(حجم این عکس برای ارسال به مدل زیاد است؛ حداکثر ${prettySize(MAX_IMAGE_BYTES)}.)`);
        continue;
      }
      const { data: blob, error } = await svc.storage.from(BUCKET).download(String(row.object_key));
      if (error || !blob) {
        parts.push(`${header}\n(خواندن فایل عکس انجام نشد.)`);
        continue;
      }
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
        parts.push(`${header}\n(حجم این عکس برای ارسال به مدل مناسب نیست.)`);
        continue;
      }
      images.push({ mimeType: mime.toLowerCase().split(";")[0], base64: bytesToBase64(bytes), name });
      parts.push(`${header}\n(این عکس همراه همین پیام به‌صورت واقعی برای مدل ارسال شد؛ پاسخ را از روی خود تصویر بده.)`);
      continue;
    }
    if (!isTextLike(mime) || size > MAX_TEXT_BYTES) {
      parts.push(`${header}\n(فایل پیوست شد؛ محتوای دودویی برای مدل ارسال نشد.)`);
      continue;
    }
    const { data: blob, error } = await svc.storage.from(BUCKET).download(String(row.object_key));
    if (error || !blob) {
      parts.push(`${header}\n(خواندن فایل انجام نشد.)`);
      continue;
    }
    const content = (await blob.text()).slice(0, MAX_TEXT_BYTES);
    parts.push(`${header}\n${content}`);
  }
  if (!parts.length) return { context: "", images };
  return {
    context: ["فایل‌های پیوست‌شده توسط کاربر:", ...parts].join("\n\n"),
    images,
  };
}

/** Text-only view of the attachments, kept for callers that only need prompt context. */
export async function attachmentContext(
  svc: SupabaseClient,
  ownerId: string,
  fileIds: unknown,
): Promise<string> {
  return (await attachmentBundle(svc, ownerId, fileIds)).context;
}
