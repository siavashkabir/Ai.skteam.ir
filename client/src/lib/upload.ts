import { supabase } from "./supabase";
import type { Language } from "./i18n";

export type UploadStage = "requesting" | "uploading" | "recording" | "done";

export type UploadedFile = {
  id: string;
  name: string;
  mime: string;
  size: number;
};

export class UploadError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const messages: Record<Language, Record<string, string>> = {
  fa: {
    FILE_TOO_LARGE: "حجم فایل بیشتر از ۵۰ مگابایت است. فایل کوچک‌تری انتخاب کنید.",
    FILE_TYPE_NOT_ALLOWED: "این نوع فایل مجاز نیست. عکس، ویدیو، صدا، متن، PDF، ZIP یا JSON انتخاب کنید.",
    STORAGE_QUOTA_EXCEEDED: "فضای فایل‌های شما پر شده است. چند فایل قدیمی را حذف کنید.",
    SERVER_NOT_CONFIGURED: "ذخیره‌سازی فایل هنوز روی سرور تنظیم نشده است. به مدیر اطلاع دهید.",
    UPLOAD_URL_FAILED: "اجازهٔ بارگذاری گرفته نشد. دوباره تلاش کنید.",
    UPLOAD_NOT_FOUND: "فایل روی سرور پیدا نشد. دوباره بارگذاری کنید.",
    FILE_RECORD_FAILED: "فایل بارگذاری شد ولی ثبت نشد. دوباره تلاش کنید.",
    NETWORK: "ارتباط قطع شد. اینترنت را بررسی کرده و دوباره تلاش کنید.",
    GENERIC: "بارگذاری انجام نشد. دوباره تلاش کنید.",
  },
  en: {
    FILE_TOO_LARGE: "The file is larger than 50 MB. Pick a smaller file.",
    FILE_TYPE_NOT_ALLOWED: "This file type is not allowed. Use image, video, audio, text, PDF, ZIP or JSON.",
    STORAGE_QUOTA_EXCEEDED: "Your file space is full. Delete a few old files.",
    SERVER_NOT_CONFIGURED: "File storage is not configured on the server yet. Tell the admin.",
    UPLOAD_URL_FAILED: "The upload permission was refused. Try again.",
    UPLOAD_NOT_FOUND: "The file was not found on the server. Upload it again.",
    FILE_RECORD_FAILED: "The file was uploaded but not recorded. Try again.",
    NETWORK: "The connection dropped. Check the internet and try again.",
    GENERIC: "The upload failed. Try again.",
  },
  tr: {
    FILE_TOO_LARGE: "Dosya 50 MB'dan büyük. Daha küçük bir dosya seçin.",
    FILE_TYPE_NOT_ALLOWED: "Bu dosya türüne izin verilmiyor. Görüntü, video, ses, metin, PDF, ZIP veya JSON seçin.",
    STORAGE_QUOTA_EXCEEDED: "Dosya alanınız dolu. Birkaç eski dosyayı silin.",
    SERVER_NOT_CONFIGURED: "Dosya depolama sunucuda henüz yapılandırılmadı. Yöneticiye bildirin.",
    UPLOAD_URL_FAILED: "Yükleme izni alınamadı. Tekrar deneyin.",
    UPLOAD_NOT_FOUND: "Dosya sunucuda bulunamadı. Yeniden yükleyin.",
    FILE_RECORD_FAILED: "Dosya yüklendi ama kaydedilmedi. Tekrar deneyin.",
    NETWORK: "Bağlantı kesildi. İnterneti kontrol edip tekrar deneyin.",
    GENERIC: "Yükleme başarısız oldu. Tekrar deneyin.",
  },
};

/** Every upload error becomes a sentence in the panel language, never a raw code. */
export function uploadMessage(language: Language, code: string): string {
  return messages[language][code] ?? messages[language].GENERIC;
}

export const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** The sentence on the files page reads the same constant the check uses, so they always agree. */
export function fileLimitText(language: Language): string {
  const mb = Math.round(MAX_FILE_BYTES / (1024 * 1024));
  if (language === "en") return `Files are kept in your private, secure account space. The limit is ${mb} MB per file.`;
  if (language === "tr") return `Dosyalar özel ve güvenli hesap alanınızda saklanır. Dosya başına sınır ${mb} MB'tır.`;
  return `فایل‌ها در فضای خصوصی و امن حساب شما ذخیره می‌شوند. سقف هر فایل ${mb} مگابایت است.`;
}
/** A profile picture must stay small: phones take large photos. */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const ALLOWED = (type: string) => {
  const value = type.toLowerCase();
  return (
    ["image/", "video/", "audio/", "text/"].some(prefix => value.startsWith(prefix)) ||
    ["application/pdf", "application/zip", "application/json"].includes(value)
  );
};

/** Cheap client-side pre-check, so an obvious mistake shows at once (the server checks again). */
export function precheck(file: File): string | null {
  if (file.size <= 0) return "GENERIC";
  if (file.size > MAX_FILE_BYTES) return "FILE_TOO_LARGE";
  if (file.type && !ALLOWED(file.type)) return "FILE_TYPE_NOT_ALLOWED";
  return null;
}

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = supabase ? await supabase.auth.getSession() : { data: { session: null } };
  const token = data.session?.access_token;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/**
 * One upload in three visible steps: ask for a one-time URL, send the bytes straight to the private
 * bucket, then let the server verify and record the file. Errors carry a code the UI translates.
 */
export async function uploadFile(
  file: File,
  options: {
    conversationId?: string;
    workspaceId?: string;
    onStage?: (stage: UploadStage, percent: number) => void;
  } = {},
): Promise<UploadedFile> {
  const blocked = precheck(file);
  if (blocked) throw new UploadError(blocked);
  if (!supabase) throw new UploadError("SERVER_NOT_CONFIGURED");

  const type = file.type || "application/octet-stream";
  options.onStage?.("requesting", 5);
  const issued = await fetch("/api/v1/files/upload-url", {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({ name: file.name, type, size: file.size }),
  });
  if (!issued.ok) {
    const payload = (await issued.json().catch(() => ({}))) as { error?: string };
    throw new UploadError(payload.error ?? "UPLOAD_URL_FAILED");
  }
  const ticket = (await issued.json()) as { path: string; token: string; signedUrl?: string };

  options.onStage?.("uploading", 20);
  // The bytes go straight to the private bucket with the one-time URL. A plain PUT works with
  // every storage-js version and reports the real status when it fails.
  if (!ticket.signedUrl) throw new UploadError("UPLOAD_URL_FAILED");
  let uploaded: Response;
  try {
    uploaded = await fetch(ticket.signedUrl, {
      method: "PUT",
      headers: { "content-type": type, "x-upsert": "false" },
      body: file,
    });
  } catch {
    throw new UploadError("NETWORK");
  }
  if (!uploaded.ok) throw new UploadError(uploaded.status === 413 ? "FILE_TOO_LARGE" : "UPLOAD_URL_FAILED");
  options.onStage?.("uploading", 80);

  options.onStage?.("recording", 90);
  const recorded = await fetch("/api/v1/files", {
    method: "POST",
    headers: await authHeaders(),
    body: JSON.stringify({
      path: ticket.path,
      name: file.name,
      type,
      size: file.size,
      conversationId: options.conversationId,
      workspaceId: options.workspaceId,
    }),
  });
  if (!recorded.ok) {
    const payload = (await recorded.json().catch(() => ({}))) as { error?: string };
    throw new UploadError(payload.error ?? "FILE_RECORD_FAILED");
  }
  const payload = (await recorded.json()) as { file: { id: string; original_name: string; mime_type: string; size_bytes: number } };
  options.onStage?.("done", 100);
  return {
    id: payload.file.id,
    name: payload.file.original_name,
    mime: payload.file.mime_type,
    size: Number(payload.file.size_bytes),
  };
}

/** Short-lived signed URL for a private file (download or preview). */
export async function fileDownloadUrl(fileId: string): Promise<string | null> {
  const response = await fetch(`/api/v1/files/${fileId}/download-url`, { headers: await authHeaders() });
  if (!response.ok) return null;
  const payload = (await response.json()) as { url?: string };
  return payload.url ?? null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
