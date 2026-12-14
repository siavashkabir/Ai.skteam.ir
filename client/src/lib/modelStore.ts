/**
 * Chunked, resumable storage for browser-local model files.
 *
 * Every file is saved in Cache Storage as fixed 4 MB chunks, next to a small manifest. A download
 * that stops (network, tab close, shader crash) keeps every finished chunk, so the next run asks
 * only for the missing ranges. The bytes never touch the panel server: Cloudflare caps a body at
 * 5 MB, so a model file can never travel through an API route.
 */
import { CHUNK_BYTES, chunkCount, chunkRange, missingChunks, modelBaseUrl } from "./localModels";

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
  const root = modelBaseUrl(modelId, base);
  const textFile = async (name: string): Promise<string> => {
    const response = await fetch(`${root}${name}`, { signal });
    if (!response.ok) throw new Error(`HTTP_${response.status}`);
    return response.text();
  };

  const previous = await readManifest(modelId);
  const manifest: ModelManifest = previous && previous.base === base ? previous : { modelId, base, files: [], updatedAt: new Date().toISOString() };
  const resumed = Boolean(previous && previous.base === base && previous.files.some(file => file.chunksDone.length > 0));

  if (manifest.files.length === 0) {
    const ndarray = JSON.parse(await textFile("ndarray-cache.json")) as { records?: Array<{ dataPath?: string }> };
    const paths = Array.from(new Set((ndarray.records ?? []).map(record => String(record.dataPath ?? "")).filter(Boolean)));
    const files = ["mlc-chat-config.json", "ndarray-cache.json", "tokenizer.json", ...paths];
    manifest.files = files.map(path => ({ path, total: 0, chunksDone: [] }));
    await writeManifest(manifest);
  }

  let total = 0;
  let done = 0;
  const emit = (file: string) => onProgress({ downloaded: done, total, percent: total > 0 ? Math.round((done / total) * 100) : 0, file, resumed });

  for (const file of manifest.files) {
    // A Range probe gives the exact size; the old bytes stay untouched when the size is known.
    const probe = await fetch(`${root}${file.path}`, { headers: { Range: "bytes=0-0" }, signal });
    const range = probe.headers.get("content-range");
    const size = range ? Number(range.split("/")[1]) : Number(probe.headers.get("content-length") ?? 0);
    if (!Number.isFinite(size) || size <= 0) throw new Error("MODEL_SIZE_UNKNOWN");
    file.total = size;
    total += size;
    done += file.chunksDone.reduce((sum, index) => sum + (chunkRange(index, size, CHUNK_BYTES)?.length ?? 0), 0);
    emit(file.path);
    // A server without Range support cannot resume: one plain response is stored as chunk 0.
    const ranges = probe.status === 206 ? missingChunks(size, file.chunksDone, CHUNK_BYTES) : (file.chunksDone.length === 0 ? [0] : []);
    for (const index of ranges) {
      const chunk = chunkRange(index, size, CHUNK_BYTES);
      if (!chunk) continue;
      const response = probe.status === 206
        ? await fetch(`${root}${file.path}`, { headers: { Range: `bytes=${chunk.start}-${chunk.end}` }, signal })
        : await fetch(`${root}${file.path}`, { signal });
      if (!response.ok) throw new Error(`HTTP_${response.status}`);
      await cache.put(chunkKey(modelId, file.path, index), new Response(await response.arrayBuffer()));
      file.chunksDone = [...file.chunksDone.filter(value => value !== index), index].sort((a, b) => a - b);
      manifest.updatedAt = new Date().toISOString();
      await writeManifest(manifest);
      done += chunk.length;
      emit(file.path);
    }
    // The probe response is not stored, so free its body.
    try { await probe.body?.cancel(); } catch { /* already consumed */ }
  }
  manifest.updatedAt = new Date().toISOString();
  await writeManifest(manifest);
  emit("done");
  return manifest;
}
