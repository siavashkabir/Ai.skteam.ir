/**
 * The local models the panel offers, and the small helpers around them.
 *
 * The files never pass through the panel server: Cloudflare limits a request body to 5 MB, so the
 * browser downloads the model straight from a public source. `hf-mirror.com` is the default source,
 * because it is reachable from Iran without a VPN; the owner can set another base URL.
 */

export type LocalModelInfo = {
  id: string;
  label: string;
  /** Download size in MB, shown before the member starts. */
  downloadMb: number;
  /** Rough minimum device memory in GB. */
  ramGb: number;
  /** True for the light default. */
  recommended?: boolean;
};

export const LOCAL_MODELS: LocalModelInfo[] = [
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", label: "Qwen 2.5 · 0.5B (سبک)", downloadMb: 350, ramGb: 4, recommended: true },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 · 1B", downloadMb: 880, ramGb: 6 },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen 2.5 · 1.5B", downloadMb: 1100, ramGb: 8 },
];

export const DEFAULT_LOCAL_MODEL_ID = LOCAL_MODELS[0].id;
export const LOCAL_MODEL_SOURCE_KEY = "sk.local-model.source";
export const DEFAULT_MODEL_SOURCE = "https://hf-mirror.com";
/** Tried in order: the Iran-friendly mirror first, then the world source. */
export const MODEL_SOURCES = ["https://hf-mirror.com", "https://huggingface.co"] as const;
export const MODEL_ORG = "mlc-ai";
export const CHUNK_BYTES = 4 * 1024 * 1024;

/** The artifact list of one MLC model: a config plus the weight shards named in it. */
export function modelBaseUrl(modelId: string, base = DEFAULT_MODEL_SOURCE): string {
  return `${base.replace(/\/+$/, "")}/${MODEL_ORG}/${modelId}/resolve/main/`;
}

/** A safe base URL: only https, no credentials, no trailing slash. Falls back to the default. */
export function safeSourceBase(custom: string | null | undefined): string {
  const value = (custom ?? "").trim();
  if (!value) return DEFAULT_MODEL_SOURCE;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return DEFAULT_MODEL_SOURCE;
    return url.toString().replace(/\/+$/, "");
  } catch { return DEFAULT_MODEL_SOURCE; }
}

/** The bases to try, in order: a valid custom URL first, then the built-in list. */
export function sourceCandidates(custom?: string | null): string[] {
  const list: string[] = [];
  const value = (custom ?? "").trim();
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && !url.username && !url.password) list.push(url.toString().replace(/\/+$/, ""));
    } catch { /* an invalid custom URL is ignored, not trusted */ }
  }
  for (const base of MODEL_SOURCES) if (!list.includes(base)) list.push(base);
  return list;
}

/** True only when every byte of every file is on the device. */
export function bytesComplete(totalBytes: number, doneChunks: number[], chunkSize = CHUNK_BYTES): boolean {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return false;
  const done = doneChunks.reduce((sum, index) => sum + (chunkRange(index, totalBytes, chunkSize)?.length ?? 0), 0);
  return done >= totalBytes;
}

export function findModel(modelId: string | null | undefined): LocalModelInfo {
  return LOCAL_MODELS.find(model => model.id === modelId) ?? LOCAL_MODELS[0];
}

/** How many chunks a file of this size needs. */
export function chunkCount(totalBytes: number, chunkSize = CHUNK_BYTES): number {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return 0;
  return Math.ceil(totalBytes / chunkSize);
}

/** The inclusive byte range of one chunk; the last chunk stops at the file size. */
export function chunkRange(index: number, totalBytes: number, chunkSize = CHUNK_BYTES): { start: number; end: number; length: number } | null {
  if (index < 0 || totalBytes <= 0) return null;
  const start = index * chunkSize;
  if (start >= totalBytes) return null;
  const end = Math.min(start + chunkSize, totalBytes) - 1;
  return { start, end, length: end - start + 1 };
}

/** The chunks that still need a download, so a resumed run skips what is stored. */
export function missingChunks(totalBytes: number, doneChunks: number[], chunkSize = CHUNK_BYTES): number[] {
  const total = chunkCount(totalBytes, chunkSize);
  const done = new Set(doneChunks.filter(index => index >= 0 && index < total));
  return Array.from({ length: total }, (_, index) => index).filter(index => !done.has(index));
}

export function downloadPercent(doneBytes: number, totalBytes: number): number {
  if (totalBytes <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((doneBytes / totalBytes) * 100)));
}

export function formatMegabytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "۰ مگابایت";
  return `${(bytes / (1024 * 1024)).toFixed(0)} مگابایت`;
}

export type LocalErrorCode = "low-memory" | "no-webgpu" | "unsupported" | "offline" | "incomplete" | "source" | "shader" | "quota" | "unknown";

/** A Persian sentence for every failure the member can hit. */
export const LOCAL_ERROR_FA: Record<LocalErrorCode, string> = {
  "low-memory": "حافظهٔ دستگاه کم است. یک مدل سبک‌تر را انتخاب کن یا چند زبانهٔ مرورگر را ببند.",
  "no-webgpu": "این مرورگر WebGPU ندارد. کروم جدید را باز کن یا از مدل سرور استفاده کن.",
  unsupported: "این دستگاه مدل محلی را پشتیبانی نمی‌کند؛ از مدل سرور استفاده کن.",
  offline: "اینترنت قطع شد. فایل‌های دانلودشده ذخیره شده‌اند؛ با «ادامهٔ دانلود» از همان جا ادامه بده.",
  incomplete: "فایل مدل ناقص است. «ادامهٔ دانلود» را بزن تا بقیه بیاید؛ اگر باز نشد، «از نو» را بزن.",
  source: "منبع دانلود در دسترس نیست یا فایل مدل را نمی‌دهد. منبع دیگری در کادر «منبع دانلود» بنویس (مثل https://hf-mirror.com) یا بعداً دوباره امتحان کن.",
  shader: "کامپایل شیدر GPU شکست خورد. مدل دانلودشده پاک نشد؛ یک بار دیگر امتحان کن یا مرورگر را به‌روز کن.",
  quota: "فضای ذخیره‌سازی مرورگر پر است. یک مدل را حذف کن و دوباره امتحان کن.",
  unknown: "بارگذاری مدل محلی انجام نشد. دوباره امتحان کن یا از مدل سرور استفاده کن.",
};

/** Maps a thrown error to a code, so the panel shows a clear Persian sentence. */
export function classifyLoadError(message: string, online = true): LocalErrorCode {
  const text = message.toLowerCase();
  if (!online) return "offline";
  if (text.includes("shader")) return "shader";
  if (text.includes("out of memory") || text.includes("oom") || text.includes("memory")) return "low-memory";
  if (text.includes("quota") || text.includes("storage")) return "quota";
  if (text.includes("webgpu") || text.includes("adapter")) return "no-webgpu";
  if (text.includes("incomplete") || text.includes("unexpected end") || text.includes("size_unknown") || text.includes("invalid chunk")) return "incomplete";
  if (text.includes("model_source") || text.includes("model_no_range") || text.includes("model_range") || text.includes("http_") || text.includes("failed to fetch") || text.includes("dynamically imported") || text.includes("network")) return "source";
  return "unknown";
}
