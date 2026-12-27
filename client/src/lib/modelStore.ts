/**
 * Chunked, resumable storage for browser-local model files.
 *
 * Every file is saved in Cache Storage as fixed 4 MB chunks, next to a small manifest. A download
 * that stops (network, tab close, shader crash) keeps every finished chunk, so the next run asks
 * only for the missing ranges. The bytes never touch the panel server: Cloudflare caps a body at
 * 5 MB, so a model file can never travel through an API route.
 *
 * Every chunk is checked by its exact byte length before it is stored, and the whole model is
 * verified again before the engine starts. A file that still lacks a byte is never reported done.
 */
import { bytesComplete, CHUNK_BYTES, chunkCount, chunkRange, findModel, missingChunks, modelBaseUrlFor, sourceCandidates } from "./localModels";

export const MODEL_CACHE = "sk-local-model-files-v1";
export const MANIFEST_PREFIX = "/__sk_model__/meta/";
export const CHUNK_PREFIX = "/__sk_model__/chunk/";

export type FileManifest = { path: string; total: number; chunksDone: number[] };
export type ModelManifest = { modelId: string; base: string; files: FileManifest[]; updatedAt: string };
export type ModelStatus = { modelId: string; bytes: number; total: number; files: number; complete: boolean; chunksDone: number; chunksTotal: number };

export const manifestKey = (modelId: string): string => `${MANIFEST_PREFIX}${encodeURIComponent(modelId)}`;
export const chunkKey = (modelId: string, path: string, index: number): string => `${CHUNK_PREFIX}${encodeURIComponent(modelId)}/${encodeURIComponent(path)}/${index}`;
/** The base URL the service worker must look at for this model. */
export const servedBase = (modelId: string, base?: string): string => modelBaseUrlFor(findModel(modelId), base);

/** Checks one stored file record, so a partial or old manifest can never crash a resume. */
function validFileManifest(value: unknown): value is FileManifest {
  if (!value || typeof value !== "object") return false;
  const file = value as Partial<FileManifest>;
  return typeof file.path === "string" && file.path.length > 0
    && typeof file.total === "number" && Number.isFinite(file.total) && file.total >= 0
    && Array.isArray(file.chunksDone) && file.chunksDone.every(index => Number.isInteger(index) && index >= 0);
}

/** Returns a clean manifest or null when the stored JSON is missing a required array. */
export function validManifest(value: unknown): ModelManifest | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<ModelManifest>;
  if (typeof raw.modelId !== "string" || !Array.isArray(raw.files) || !raw.files.every(validFileManifest)) return null;
  return {
    modelId: raw.modelId,
    base: typeof raw.base === "string" ? raw.base : "",
    files: raw.files.map(file => ({ path: file.path, total: file.total, chunksDone: Array.from(new Set(file.chunksDone)).sort((a, b) => a - b) })),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
  };
}

export async function readManifest(modelId: string): Promise<ModelManifest | null> {
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(MODEL_CACHE);
  const response = await cache.match(manifestKey(modelId));
  if (!response) return null;
  try { return validManifest(await response.json()); } catch { return null; }
}

async function writeManifest(manifest: ModelManifest): Promise<void> {
  const cache = await caches.open(MODEL_CACHE);
  await cache.put(manifestKey(manifest.modelId), new Response(JSON.stringify(manifest), { headers: { "content-type": "application/json" } }));
}

/** Installed bytes and completeness of one model, for the "مدیر مدل" page. */
export async function modelStatus(modelId: string): Promise<ModelStatus> {
  const manifest = await readManifest(modelId);
  if (!manifest) return { modelId, bytes: 0, total: 0, files: 0, complete: false, chunksDone: 0, chunksTotal: 0 };
  let bytes = 0;
  let total = 0;
  let chunksDone = 0;
  let chunksTotal = 0;
  for (const file of manifest.files) {
    const doneBytes = file.chunksDone.reduce((sum, index) => sum + (chunkRange(index, file.total, CHUNK_BYTES)?.length ?? 0), 0);
    bytes += doneBytes;
    total += file.total;
    chunksDone += file.chunksDone.length;
    chunksTotal += chunkCount(file.total, CHUNK_BYTES);
  }
  return { modelId, bytes, total, files: manifest.files.length, complete: total > 0 && bytes >= total, chunksDone, chunksTotal };
}

/**
 * Reads every stored chunk back and checks its exact byte length against the manifest.
 * This is the byte-level check before the model starts: an evicted or short chunk fails here.
 */
export async function verifyStoredModel(modelId: string): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  const manifest = await readManifest(modelId);
  // Missing or broken arrays mean the stored model is not valid; never throw a raw TypeError.
  if (!manifest || !Array.isArray(manifest.files) || manifest.files.length === 0) return false;
  try {
    const cache = await caches.open(MODEL_CACHE);
    for (const file of manifest.files) {
      if (!file || !Array.isArray(file.chunksDone)) return false;
      if (!Number.isFinite(file.total) || file.total <= 0) return false;
      if (!bytesComplete(file.total, file.chunksDone, CHUNK_BYTES)) return false;
      const expectedChunks = chunkCount(file.total, CHUNK_BYTES);
      if (file.chunksDone.length !== expectedChunks) return false;
      for (let index = 0; index < expectedChunks; index += 1) {
        const range = chunkRange(index, file.total, CHUNK_BYTES);
        if (!range) return false;
        const response = await cache.match(chunkKey(modelId, file.path, index));
        if (!response) return false;
        const buffer = await response.arrayBuffer();
        if (buffer.byteLength !== range.length) return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function deleteModel(modelId: string): Promise<void> {
  if (typeof caches === "undefined") return;
  const cache = await caches.open(MODEL_CACHE);
  const manifest = await readManifest(modelId);
  const keys = await cache.keys();
  for (const key of keys) {
    if (key.url.includes(encodeURIComponent(modelId)) || key.url.endsWith(manifestKey(modelId))) {
      await cache.delete(key);
    }
  }
  if (manifest) await cache.delete(manifestKey(modelId));
}

export async function listInstalledModels(modelIds: string[]): Promise<ModelStatus[]> {
  return Promise.all(modelIds.map(id => modelStatus(id)));
}

/** True when some chunks are stored but the model is not complete yet: a resume can continue it. */
export function isResumableStatus(status: ModelStatus | null | undefined): boolean {
  return Boolean(status && status.bytes > 0 && !status.complete && status.files > 0);
}

/** Finds the first partially downloaded model, so a returning tab can resume without asking. */
export async function firstResumableModel(modelIds: string[]): Promise<string | null> {
  for (const id of modelIds) {
    const status = await modelStatus(id).catch(() => null);
    if (isResumableStatus(status)) return id;
  }
  return null;
}

type Progress = (info: { downloaded: number; total: number; percent: number; file: string; resumed: boolean }) => void;

/** Reads the model's file list from its MLC catalog, then downloads every missing chunk. */
export async function downloadModel(modelId: string, base: string, onProgress: Progress, signal?: AbortSignal): Promise<ModelManifest> {
  if (typeof caches === "undefined") throw new Error("CACHE_STORAGE_UNAVAILABLE");
  const cache = await caches.open(MODEL_CACHE);
  const model = findModel(modelId);
  // A model added from GitHub has one fixed source; a built-in model tries the proxy, then mirrors.
  const sources = model.sourceBase ? [model.sourceBase.replace(/\/+$/, "")] : sourceCandidates(base);
  // The source that answered last; every later request tries it first.
  let active = sources[0];

  /** Reads the machine error code from a JSON error answer, without hiding the HTTP status. */
  const errorCode = async (response: Response): Promise<string> => {
    try {
      const text = await response.text();
      const data = JSON.parse(text) as { error?: unknown };
      if (data && typeof data.error === "string" && data.error.trim()) return data.error.trim().toUpperCase();
    } catch { /* not a JSON error body */ }
    return `HTTP_${response.status}`;
  };

  /** Fetches one path, trying each source in turn. A wrong answer (HTML, bad length) moves on. */
  const fetchFromSources = async (path: string, range: { start: number; end: number } | null): Promise<{ response: Response; source: string }> => {
    const order = [active, ...sources.filter(item => item !== active)];
    let lastError = "MODEL_SOURCE_UNREACHABLE";
    // A real answer from the server (404 missing file, 403 denied) beats a later network failure.
    let definite = "";
    for (const source of order) {
      if (signal?.aborted) throw new Error("MODEL_DOWNLOAD_ABORTED");
      try {
        const response = await fetch(`${modelBaseUrlFor(model, source)}${path}`, {
          headers: range ? { Range: `bytes=${range.start}-${range.end}` } : undefined,
          signal,
        });
        const type = String(response.headers.get("content-type") ?? "");
        // A mirror that answers with an HTML error page is not a model file.
        if (type.includes("text/html")) { lastError = "MODEL_SOURCE_HTML"; try { await response.body?.cancel(); } catch { /* ignore */ } continue; }
        if (range) {
          if (response.status !== 206 && response.status !== 200) {
            const code = await errorCode(response);
            lastError = code;
            if (!code.startsWith("HTTP_") || response.status === 404 || response.status === 403) definite ||= code;
            continue;
          }
          if (response.status === 206) {
            const expected = range.end - range.start + 1;
            const length = Number(response.headers.get("content-length") ?? expected);
            if (Number.isFinite(length) && length > 0 && length !== expected) { lastError = "MODEL_RANGE_MISMATCH"; try { await response.body?.cancel(); } catch { /* ignore */ } continue; }
          }
        } else if (!response.ok) {
          const code = await errorCode(response);
          lastError = code;
          if (!code.startsWith("HTTP_") || response.status === 404 || response.status === 403) definite ||= code;
          continue;
        }
        active = source;
        return { response, source };
      } catch {
        if (signal?.aborted) throw new Error("MODEL_DOWNLOAD_ABORTED");
        lastError = "MODEL_SOURCE_UNREACHABLE";
      }
    }
    throw new Error(definite || lastError);
  };

  const previous = await readManifest(modelId);
  // A corrupt manifest or orphan chunks from an old run are removed before a clean start.
  if (!previous) await deleteModel(modelId).catch(() => {});
  // Finished chunks are source-independent, so the same manifest is kept for every source.
  const manifest: ModelManifest = previous ?? { modelId, base: active, files: [], updatedAt: new Date().toISOString() };
  const resumed = Boolean(previous && previous.files.some(file => file.chunksDone.length > 0));

  // File sizes from the ndarray list are a reliable fallback when a source hides the length.
  const catalogSizes = new Map<string, number>();
  if (manifest.files.length === 0) {
    const { response } = await fetchFromSources("ndarray-cache.json", null);
    let ndarray: { records?: Array<{ dataPath?: string; nbytes?: number }> };
    try { ndarray = JSON.parse(await response.text()) as typeof ndarray; } catch { throw new Error("MODEL_SOURCE_INVALID"); }
    const paths = new Set<string>();
    for (const record of ndarray.records ?? []) {
      const path = String(record.dataPath ?? "");
      if (!path) continue;
      paths.add(path);
      const nbytes = Number(record.nbytes ?? 0);
      if (Number.isFinite(nbytes) && nbytes > 0) catalogSizes.set(path, nbytes);
    }
    if (paths.size === 0) throw new Error("MODEL_SOURCE_INVALID");
    const files = ["mlc-chat-config.json", "ndarray-cache.json", "tokenizer.json", ...paths];
    manifest.files = files.map(path => ({ path, total: 0, chunksDone: [] }));
    manifest.base = active;
    await writeManifest(manifest);
  }

  /** Total file length from Content-Range, X-Linked-Size or a full 200 Content-Length. */
  const headerSize = (headers: Headers, status: number): number => {
    const match = /\/(\d+)\s*$/.exec(headers.get("content-range") ?? "");
    const fromRange = Number(match?.[1] ?? 0);
    if (Number.isFinite(fromRange) && fromRange > 0) return fromRange;
    const linked = Number(headers.get("x-linked-size") ?? 0);
    if (Number.isFinite(linked) && linked > 0) return linked;
    if (status === 200) {
      const length = Number(headers.get("content-length") ?? 0);
      if (Number.isFinite(length) && length > 0) return length;
    }
    return 0;
  };

  let total = 0;
  let done = 0;
  const emit = (file: string) => onProgress({ downloaded: done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0, file, resumed });

  // First pass: resolve every size and keep only chunks that are really stored with the right length.
  for (const file of manifest.files) {
    // A Range probe gives the exact size; the stored bytes stay untouched.
    const probe = await fetchFromSources(file.path, { start: 0, end: 0 });
    let size = headerSize(probe.response.headers, probe.response.status);
    try { await probe.response.body?.cancel(); } catch { /* already consumed */ }
    // Some sources hide the length: use the ndarray catalog, then measure a full small file.
    if (size <= 0) size = catalogSizes.get(file.path) ?? 0;
    if (size <= 0) {
      const full = await fetchFromSources(file.path, null);
      const bytes = await full.response.arrayBuffer().catch(() => null);
      if (bytes && bytes.byteLength > 0) size = bytes.byteLength;
    }
    if (!Number.isFinite(size) || size <= 0) throw new Error("MODEL_SIZE_UNKNOWN");
    file.total = size;
    // Drop indices that no longer fit the probed size (a bad earlier manifest must not fake completeness).
    const maxChunk = chunkCount(size, CHUNK_BYTES);
    const kept: number[] = [];
    for (const index of file.chunksDone) {
      if (index < 0 || index >= maxChunk) continue;
      const range = chunkRange(index, size, CHUNK_BYTES);
      if (!range) continue;
      // An evicted or short chunk is not a finished chunk: remove it and download it again.
      const stored = await cache.match(chunkKey(modelId, file.path, index)).catch(() => null);
      const saved = stored ? await stored.arrayBuffer().catch(() => null) : null;
      if (!saved || saved.byteLength !== range.length) {
        await cache.delete(chunkKey(modelId, file.path, index)).catch(() => {});
        continue;
      }
      kept.push(index);
    }
    file.chunksDone = kept.sort((a, b) => a - b);
    total += size;
    done += file.chunksDone.reduce((sum, index) => sum + (chunkRange(index, size, CHUNK_BYTES)?.length ?? 0), 0);
  }
  manifest.updatedAt = new Date().toISOString();
  await writeManifest(manifest);
  emit(manifest.files[0]?.path ?? "prepare");

  // Second pass: download every missing chunk; each chunk is verified by exact byte length.
  for (const file of manifest.files) {
    const size = file.total;
    const ranges = missingChunks(size, file.chunksDone, CHUNK_BYTES);
    if (ranges.length === 0 && !bytesComplete(size, file.chunksDone)) throw new Error("MODEL_INCOMPLETE");
    for (const index of ranges) {
      const chunk = chunkRange(index, size, CHUNK_BYTES);
      if (!chunk) continue;
      const { response } = await fetchFromSources(file.path, { start: chunk.start, end: chunk.end });
      let bytes: ArrayBuffer;
      try {
        bytes = await response.arrayBuffer();
      } catch {
        if (signal?.aborted) throw new Error("MODEL_DOWNLOAD_ABORTED");
        throw new Error("MODEL_SOURCE_UNREACHABLE");
      }
      // A 206 must start at the asked byte and cover the asked range; never store a shifted slice.
      if (response.status === 206) {
        const header = response.headers.get("content-range") ?? "";
        const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(header);
        if (match && (Number(match[1]) !== chunk.start || Number(match[2]) !== chunk.end)) throw new Error("MODEL_RANGE_MISMATCH");
      }
      // A mirror that ignores Range answers 200 with the whole file: cut the wanted slice out of it.
      const piece = response.status === 200 ? bytes.slice(chunk.start, chunk.end + 1) : bytes;
      if (piece.byteLength !== chunk.length) throw new Error("MODEL_INCOMPLETE");
      await cache.put(chunkKey(modelId, file.path, index), new Response(piece));
      file.chunksDone = [...file.chunksDone.filter(value => value !== index), index].sort((a, b) => a - b);
      manifest.updatedAt = new Date().toISOString();
      await writeManifest(manifest);
      done += piece.byteLength;
      emit(file.path);
    }
    // A file that still lacks a byte is not done: say so, never report a finished model.
    if (!bytesComplete(size, file.chunksDone)) throw new Error("MODEL_INCOMPLETE");
  }
  manifest.base = active;
  manifest.updatedAt = new Date().toISOString();
  await writeManifest(manifest);
  // Final byte-level check of every stored chunk before the model is reported complete.
  if (!(await verifyStoredModel(modelId))) throw new Error("MODEL_INCOMPLETE");
  emit("done");
  return manifest;
}
