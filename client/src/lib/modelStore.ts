/**
 * Chunked, resumable storage for browser-local model files.
 *
 * Every file is saved in Cache Storage as fixed 4 MB chunks, next to a small manifest. A download
 * that stops (network, tab close, shader crash) keeps every finished chunk, so the next run asks
 * only for the missing ranges. The bytes never touch the panel server: Cloudflare caps a body at
 * 5 MB, so a model file can never travel through an API route.
 */
import { bytesComplete, CHUNK_BYTES, chunkCount, chunkRange, missingChunks, modelBaseUrl, sourceCandidates } from "./localModels";

export const MODEL_CACHE = "sk-local-model-files-v1";
export const MANIFEST_PREFIX = "/__sk_model__/meta/";
export const CHUNK_PREFIX = "/__sk_model__/chunk/";

export type FileManifest = { path: string; total: number; chunksDone: number[] };
export type ModelManifest = { modelId: string; base: string; files: FileManifest[]; updatedAt: string };
export type ModelStatus = { modelId: string; bytes: number; total: number; files: number; complete: boolean; chunksDone: number; chunksTotal: number };

export const manifestKey = (modelId: string): string => `${MANIFEST_PREFIX}${encodeURIComponent(modelId)}`;
export const chunkKey = (modelId: string, path: string, index: number): string => `${CHUNK_PREFIX}${encodeURIComponent(modelId)}/${encodeURIComponent(path)}/${index}`;
/** The base URL the service worker must look at for this model. */
export const servedBase = (modelId: string, base?: string): string => modelBaseUrl(modelId, base);

export async function readManifest(modelId: string): Promise<ModelManifest | null> {
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(MODEL_CACHE);
  const response = await cache.match(manifestKey(modelId));
  if (!response) return null;
  try { return await response.json() as ModelManifest; } catch { return null; }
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

type Progress = (info: { downloaded: number; total: number; percent: number; file: string; resumed: boolean }) => void;

/** Reads the model's file list from its MLC catalog, then downloads every missing chunk. */
export async function downloadModel(modelId: string, base: string, onProgress: Progress, signal?: AbortSignal): Promise<ModelManifest> {
  if (typeof caches === "undefined") throw new Error("CACHE_STORAGE_UNAVAILABLE");
  const cache = await caches.open(MODEL_CACHE);
  const sources = sourceCandidates(base);
  // The source that answered last; every later request tries it first.
  let active = sources[0];

  /** Fetches one path, trying each source in turn. A wrong answer (HTML, bad length) moves on. */
  const fetchFromSources = async (path: string, range: { start: number; end: number } | null): Promise<{ response: Response; source: string }> => {
    const order = [active, ...sources.filter(item => item !== active)];
    let lastError = "MODEL_SOURCE_UNREACHABLE";
    for (const source of order) {
      try {
        const response = await fetch(`${modelBaseUrl(modelId, source)}${path}`, {
          headers: range ? { Range: `bytes=${range.start}-${range.end}` } : undefined,
          signal,
        });
        const type = String(response.headers.get("content-type") ?? "");
        // A mirror that answers with an HTML error page is not a model file.
        if (type.includes("text/html")) { lastError = "MODEL_SOURCE_HTML"; continue; }
        if (range) {
          if (response.status !== 206) { lastError = `MODEL_NO_RANGE`; continue; }
          const expected = range.end - range.start + 1;
          const length = Number(response.headers.get("content-length") ?? expected);
          if (Number.isFinite(length) && length > 0 && length !== expected) { lastError = "MODEL_RANGE_MISMATCH"; continue; }
        } else if (!response.ok) { lastError = `HTTP_${response.status}`; continue; }
        active = source;
        return { response, source };
      } catch {
        lastError = "MODEL_SOURCE_UNREACHABLE";
      }
    }
    throw new Error(lastError);
  };

  const previous = await readManifest(modelId);
  // Finished chunks are source-independent, so the same manifest is kept for every source.
  const manifest: ModelManifest = previous ?? { modelId, base: active, files: [], updatedAt: new Date().toISOString() };
  const resumed = Boolean(previous && previous.files.some(file => file.chunksDone.length > 0));

  if (manifest.files.length === 0) {
    const { response } = await fetchFromSources("ndarray-cache.json", null);
    const ndarray = JSON.parse(await response.text()) as { records?: Array<{ dataPath?: string }> };
    const paths = Array.from(new Set((ndarray.records ?? []).map(record => String(record.dataPath ?? "")).filter(Boolean)));
    const files = ["mlc-chat-config.json", "ndarray-cache.json", "tokenizer.json", ...paths];
    manifest.files = files.map(path => ({ path, total: 0, chunksDone: [] }));
    manifest.base = active;
    await writeManifest(manifest);
  }

  let total = 0;
  let done = 0;
  const emit = (file: string) => onProgress({ downloaded: done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0, file, resumed });

  for (const file of manifest.files) {
    // A Range probe gives the exact size; the stored bytes stay untouched.
    const probe = await fetchFromSources(file.path, { start: 0, end: 0 });
    const range = probe.response.headers.get("content-range");
    const size = range ? Number(range.split("/")[1]) : Number(probe.response.headers.get("content-length") ?? 0);
    if (!Number.isFinite(size) || size <= 0) throw new Error("MODEL_SIZE_UNKNOWN");
    file.total = size;
    total += size;
    done += file.chunksDone.reduce((sum, index) => sum + (chunkRange(index, size, CHUNK_BYTES)?.length ?? 0), 0);
    emit(file.path);
    try { await probe.response.body?.cancel(); } catch { /* already consumed */ }

    // Every missing chunk is verified by length before it is stored.
    const ranges = missingChunks(size, file.chunksDone, CHUNK_BYTES);
    for (const index of ranges) {
      const chunk = chunkRange(index, size, CHUNK_BYTES);
      if (!chunk) continue;
      const { response } = await fetchFromSources(file.path, { start: chunk.start, end: chunk.end });
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength !== chunk.length) throw new Error("MODEL_INCOMPLETE");
      await cache.put(chunkKey(modelId, file.path, index), new Response(bytes));
      file.chunksDone = [...file.chunksDone.filter(value => value !== index), index].sort((a, b) => a - b);
      manifest.updatedAt = new Date().toISOString();
      await writeManifest(manifest);
      done += bytes.byteLength;
      emit(file.path);
    }
    // A file that still lacks a byte is not done: say so, never report a finished model.
    if (!bytesComplete(size, file.chunksDone)) throw new Error("MODEL_INCOMPLETE");
  }
  manifest.base = active;
  manifest.updatedAt = new Date().toISOString();
  await writeManifest(manifest);
  emit("done");
  return manifest;
}
