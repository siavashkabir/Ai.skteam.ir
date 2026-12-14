import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "sk-private-files";
const MAX_TEXT_BYTES = 200 * 1024;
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

/** The ids of the image files in this turn, so the panel can pick a vision model first. */
export async function imageAttachmentIds(svc: SupabaseClient, ownerId: string, fileIds: unknown): Promise<string[]> {
  const ids = Array.isArray(fileIds)
    ? [...new Set(fileIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 5)
    : [];
  if (!ids.length) return [];
  const { data } = await svc.from("files").select("id,mime_type").in("id", ids).eq("owner_id", ownerId);
  return (data ?? []).filter(row => String((row as { mime_type?: string }).mime_type ?? "").toLowerCase().startsWith("image/")).map(row => String((row as { id: string }).id));
}

/**
 * Turns the member's uploaded files into text the model can read.
 *
 * Text-like files are downloaded from the private bucket and inlined (capped at 200 KB each).
 * Binary files (image, video, audio, PDF) are named in the prompt with their type and size so the
 * model knows they are attached; the file itself stays in the member's private storage.
 */
export async function attachmentContext(
  svc: SupabaseClient,
  ownerId: string,
  fileIds: unknown,
): Promise<string> {
  const ids = Array.isArray(fileIds)
    ? [...new Set(fileIds.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 5)
    : [];
  if (!ids.length) return "";

  const { data: rows } = await svc
    .from("files")
    .select("id,original_name,mime_type,size_bytes,object_key")
    .in("id", ids)
    .eq("owner_id", ownerId);

  const parts: string[] = [];
  for (const row of rows ?? []) {
    const name = String(row.original_name ?? "file");
    const mime = String(row.mime_type ?? "application/octet-stream");
    const size = Number(row.size_bytes ?? 0);
    const header = `[${name} · ${mime} · ${prettySize(size)}]`;
    if (mime.toLowerCase().startsWith("image/")) {
      parts.push(`${header}\n(عکس پیوست شد. اگر این مدل عکس را نمی‌خواند، صریح بگو که نمی‌توانی عکس را ببینی.)`);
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
  if (!parts.length) return "";
  return ["فایل‌های پیوست‌شده توسط کاربر:", ...parts].join("\n\n");
}
