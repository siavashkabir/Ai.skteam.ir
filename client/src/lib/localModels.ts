/**
 * The local models the panel offers, and the small helpers around them.
 *
 * Model files are downloaded by the browser. The default source is the panel's own public proxy
 * (`/api/local-model`), because `hf-mirror.com` now redirects to `huggingface.co`, which is not
 * reachable from Iran. The proxy streams the public HuggingFace files with Range support; a custom
 * https base is still accepted for an owner who has another mirror.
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
  /** HuggingFace org for a built-in model; defaults to mlc-ai. */
  repo?: string;
  /** Fixed base URL for a model added from GitHub (already ends with a slash). */
  sourceBase?: string;
  /** WebAssembly model library URL for a custom MLC model. */
  modelLib?: string;
  /** True for a model the owner added from GitHub search. */
  custom?: boolean;
};

export const LOCAL_MODELS: LocalModelInfo[] = [
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", label: "Qwen 2.5 · 0.5B (سبک)", downloadMb: 350, ramGb: 4, recommended: true },
  { id: "Qwen2.5-0.5B-Instruct-q4f32_1-MLC", label: "Qwen 2.5 · 0.5B (سازگار q4f32)", downloadMb: 350, ramGb: 4 },
  { id: "SmolLM2-360M-Instruct-q4f32_1-MLC", label: "SmolLM2 · 360M (سازگار و کم‌حجم)", downloadMb: 220, ramGb: 3 },
  { id: "SmolLM2-360M-Instruct-q4f16_1-MLC", label: "SmolLM2 · 360M (کم‌حجم)", downloadMb: 220, ramGb: 3 },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", label: "Llama 3.2 · 1B", downloadMb: 880, ramGb: 6 },
  { id: "Llama-3.2-1B-Instruct-q4f32_1-MLC", label: "Llama 3.2 · 1B (سازگار q4f32)", downloadMb: 880, ramGb: 6 },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", label: "Qwen 2.5 · 1.5B", downloadMb: 1100, ramGb: 8 },
  { id: "Qwen2.5-1.5B-Instruct-q4f32_1-MLC", label: "Qwen 2.5 · 1.5B (سازگار q4f32)", downloadMb: 1100, ramGb: 8 },
];

/** The next built-in model to try when the GPU driver rejects a shader pipeline. */
const MODEL_FALLBACKS: Record<string, string> = {
  "Qwen2.5-0.5B-Instruct-q4f16_1-MLC": "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  "Qwen2.5-0.5B-Instruct-q4f32_1-MLC": "SmolLM2-360M-Instruct-q4f32_1-MLC",
  "SmolLM2-360M-Instruct-q4f16_1-MLC": "SmolLM2-360M-Instruct-q4f32_1-MLC",
  "SmolLM2-360M-Instruct-q4f32_1-MLC": "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  "Llama-3.2-1B-Instruct-q4f16_1-MLC": "Llama-3.2-1B-Instruct-q4f32_1-MLC",
  "Llama-3.2-1B-Instruct-q4f32_1-MLC": "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f16_1-MLC": "Qwen2.5-1.5B-Instruct-q4f32_1-MLC",
  "Qwen2.5-1.5B-Instruct-q4f32_1-MLC": "Qwen2.5-0.5B-Instruct-q4f32_1-MLC",
};

/** A compatible built-in model for a shader failure, or null when there is none. */
export function compatibleFallbackId(modelId: string): string | null {
  const next = MODEL_FALLBACKS[modelId];
  if (!next || next === modelId) return null;
  return LOCAL_MODELS.some(model => model.id === next) ? next : null;
}

/** Context sizes the UI offers; a smaller context needs less GPU memory. */
export const LOCAL_CONTEXT_SIZES = [4096, 2048, 1024] as const;
export const DEFAULT_CONTEXT_SIZE = 4096;
export const LOCAL_CONTEXT_KEY = "sk.local-model.context";

/** Keeps only an offered context size, so a bad saved value falls back to 4096. */
export function safeContextSize(value: number | string | null | undefined): number {
  const size = Number(value);
  return (LOCAL_CONTEXT_SIZES as readonly number[]).includes(size) ? size : DEFAULT_CONTEXT_SIZE;
}

export const DEFAULT_LOCAL_MODEL_ID = LOCAL_MODELS[0].id;
export const LOCAL_MODEL_SOURCE_KEY = "sk.local-model.source";
export const CUSTOM_MODELS_KEY = "sk.local-model.custom";
export const DEFAULT_MODEL_SOURCE = "https://ai.skteam.ir/api/local-model";
/** Tried in order: the panel proxy first, then the old mirror and the world source. */
export const MODEL_SOURCES = [DEFAULT_MODEL_SOURCE, "https://hf-mirror.com", "https://huggingface.co"] as const;
export const MODEL_ORG = "mlc-ai";
export const CHUNK_BYTES = 4 * 1024 * 1024;

/** The artifact list of one MLC model: a config plus the weight shards named in it. */
export function modelBaseUrl(modelId: string, base = DEFAULT_MODEL_SOURCE, repo = MODEL_ORG): string {
  return `${base.replace(/\/+$/, "")}/${repo}/${modelId}/resolve/main/`;
}

/** The base URL for one model: a fixed GitHub source wins, otherwise the chosen mirror. */
export function modelBaseUrlFor(model: LocalModelInfo, base = DEFAULT_MODEL_SOURCE): string {
  if (model.sourceBase) return `${model.sourceBase.replace(/\/+$/, "")}/`;
  return modelBaseUrl(model.id, base, model.repo ?? MODEL_ORG);
}

/** Models the owner added from GitHub search, stored in this browser only. */
export function readCustomModels(): LocalModelInfo[] {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(CUSTOM_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((row): row is LocalModelInfo => Boolean(row && typeof row === "object" && typeof (row as LocalModelInfo).id === "string" && typeof (row as LocalModelInfo).label === "string"));
  } catch { return []; }
}

export function saveCustomModel(model: LocalModelInfo): void {
  const rows = readCustomModels().filter(row => row.id !== model.id);
  rows.push({ ...model, custom: true });
  try { localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(rows)); } catch { /* private mode */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("sk-local-models-changed"));
}

export function removeCustomModel(modelId: string): void {
  const rows = readCustomModels().filter(row => row.id !== modelId);
  try { localStorage.setItem(CUSTOM_MODELS_KEY, JSON.stringify(rows)); } catch { /* private mode */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event("sk-local-models-changed"));
}

/** Built-in models first, then the custom ones added from GitHub. */
export function allLocalModels(): LocalModelInfo[] {
  const custom = readCustomModels().filter(row => !LOCAL_MODELS.some(model => model.id === row.id));
  return [...LOCAL_MODELS, ...custom];
}

/** A safe base URL: only https, no credentials, no trailing slash. Falls back to the default. */
export function safeSourceBase(custom: string | null | undefined): string {
  const value = (custom ?? "").trim();
  if (!value) return DEFAULT_MODEL_SOURCE;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return DEFAULT_MODEL_SOURCE;
    // A saved proxy URL with a model path or query is cut back to the proxy root.
    if (url.origin === new URL(DEFAULT_MODEL_SOURCE).origin && url.pathname.startsWith("/api/local-model")) return DEFAULT_MODEL_SOURCE;
    return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
  } catch { return DEFAULT_MODEL_SOURCE; }
}

/** The bases to try, in order: a valid custom URL first, then the built-in list. */
export function sourceCandidates(custom?: string | null): string[] {
  const list: string[] = [];
  const value = (custom ?? "").trim();
  // An invalid custom URL becomes the default proxy, so it is never trusted or duplicated.
  if (value) list.push(safeSourceBase(value));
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
  const models = allLocalModels();
  return models.find(model => model.id === modelId) ?? LOCAL_MODELS[0];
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

export type LocalErrorCode = "low-memory" | "no-webgpu" | "unsupported" | "offline" | "incomplete" | "source" | "size" | "not-found" | "denied" | "model-lib" | "shader" | "quota" | "unknown";

/** A Persian sentence for every failure the member can hit. */
export const LOCAL_ERROR_FA: Record<LocalErrorCode, string> = {
  "low-memory": "حافظهٔ دستگاه کم است. یک مدل سبک‌تر را انتخاب کن یا چند زبانهٔ مرورگر را ببند.",
  "no-webgpu": "این مرورگر WebGPU ندارد. کروم جدید را باز کن یا از مدل سرور استفاده کن.",
  unsupported: "این دستگاه مدل محلی را پشتیبانی نمی‌کند؛ از مدل سرور استفاده کن.",
  offline: "اینترنت قطع شد. فایل‌های دانلودشده ذخیره شده‌اند؛ با «ادامهٔ دانلود» از همان جا ادامه بده.",
  incomplete: "فایل مدل ناقص است. «ادامهٔ دانلود» را بزن تا بقیه بیاید؛ اگر باز نشد، «از نو» را بزن.",
  source: "منبع دانلود در دسترس نیست یا فایل مدل را نمی‌دهد. منبع دیگری در کادر «منبع دانلود» بنویس یا بعداً دوباره امتحان کن.",
  size: "اندازهٔ فایل مدل از منبع معلوم نشد. اتصال را بررسی کن، منبع دانلود دیگری بزن یا چند لحظه بعد دوباره امتحان کن.",
  "not-found": "فایل مدل در منبع پیدا نشد (۴۰۴). نام مدل یا آدرس منبع را بررسی کن.",
  denied: "منبع دانلود این فایل را نداد (۴۰۳) یا آدرس آن مجاز نیست.",
  "model-lib": "کتابخانهٔ اجرای این مدل (فایل wasm) در مخزن نبود و مدل آماده‌ای با همین نام پیدا نشد؛ مخزن دیگری را امتحان کن.",
  shader: "ساخت پایپ‌لاین شیدرهای GPU روی این درایور شکست خورد (خطای Vulkan/WebGPU). مدل دانلودشده پاک نشد؛ «نسخهٔ سازگار q4f32» یا مدل کم‌حجم‌تر را امتحان کن، کانتکست را کمتر کن یا از مدل سرور استفاده کن.",
  quota: "فضای ذخیره‌سازی مرورگر پر است. یک مدل را حذف کن و دوباره امتحان کن.",
  unknown: "بارگذاری مدل محلی انجام نشد. دوباره امتحان کن یا از مدل سرور استفاده کن.",
};

/** Detects a GPU shader/pipeline failure, including the Vulkan error Chrome reports on Android. */
export function isShaderPipelineError(message: string): boolean {
  return /shader|createcomputepipelines|compute\s*pipeline|vk_error|vulkan|initializespecialization|gpu\s*device.*lost|device\s*lost|devicelost/i.test(message);
}

/** Maps a thrown error to a code, so the panel shows a clear Persian sentence. */
export function classifyLoadError(message: string, online = true): LocalErrorCode {
  const text = message.toLowerCase();
  if (!online) return "offline";
  if (text.includes("model_lib_missing")) return "model-lib";
  if (isShaderPipelineError(message)) return "shader";
  if (text.includes("out of memory") || text.includes("oom") || text.includes("memory")) return "low-memory";
  if (text.includes("quota") || text.includes("storage")) return "quota";
  if (text.includes("webgpu") || text.includes("adapter")) return "no-webgpu";
  if (text.includes("incomplete") || text.includes("unexpected end") || text.includes("invalid chunk") || text.includes("model_download_aborted") || text.includes("manifest")) return "incomplete";
  if (text.includes("model_file_not_found") || text.includes("http_404")) return "not-found";
  if (text.includes("model_source_denied") || text.includes("model_path_not_allowed") || text.includes("model_path_required") || text.includes("http_401") || text.includes("http_403")) return "denied";
  if (text.includes("model_size")) return "size";
  if (text.includes("model_source") || text.includes("model_no_range") || text.includes("model_range") || text.includes("http_") || text.includes("failed to fetch") || text.includes("dynamically imported") || text.includes("network")) return "source";
  return "unknown";
}
