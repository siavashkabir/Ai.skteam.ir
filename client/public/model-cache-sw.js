/**
 * Serves the chunked model files that `modelStore.ts` saved in Cache Storage.
 *
 * WebLLM asks for `…/mlc-ai/<model>/resolve/main/<file>` with a Range header. This worker rebuilds
 * the file from the 4 MB chunks and answers 206 with the exact bytes, so a resumed download is used
 * and a second load never fetches the whole model again.
 */
const CACHE = "sk-local-model-files-v1";
const CHUNK_SIZE = 4 * 1024 * 1024;
const MANIFEST_PREFIX = "/__sk_model__/meta/";
const CHUNK_PREFIX = "/__sk_model__/chunk/";

const chunkKey = (modelId, path, index) => `${CHUNK_PREFIX}${encodeURIComponent(modelId)}/${encodeURIComponent(path)}/${index}`;

// Take control of the open page at once, so the first model load already reads from the cache.
self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", event => { event.waitUntil(self.clients.claim()); });

async function readManifest(cache, modelId) {
  const response = await cache.match(`${MANIFEST_PREFIX}${encodeURIComponent(modelId)}`);
  if (!response) return null;
  try { return await response.json(); } catch { return null; }
}

async function fileBytes(cache, modelId, file, start, end) {
  const first = Math.floor(start / CHUNK_SIZE);
  const last = Math.floor(end / CHUNK_SIZE);
  const parts = [];
  for (let index = first; index <= last; index += 1) {
    const response = await cache.match(chunkKey(modelId, file.path, index));
    if (!response) return null;
    const buffer = await response.arrayBuffer();
    const from = index === first ? start - index * CHUNK_SIZE : 0;
    const to = index === last ? end - index * CHUNK_SIZE + 1 : buffer.byteLength;
    parts.push(buffer.slice(from, to));
  }
  const size = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const joined = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { joined.set(new Uint8Array(part), offset); offset += part.byteLength; }
  return joined;
}

self.addEventListener("fetch", event => {
  const url = event.request.url;
  const match = /\/mlc-ai\/([^/]+)\/resolve\/main\/(.+)$/.exec(url);
  if (!match) return;
  const modelId = decodeURIComponent(match[1]);
  const path = decodeURIComponent(match[2]);
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const manifest = await readManifest(cache, modelId);
    const file = manifest && manifest.files.find(item => item.path === path);
    if (!file) return fetch(event.request);
    const total = file.total;
    const header = event.request.headers.get("range");
    const start = header ? Number((/bytes=(\d+)-/.exec(header) || [])[1] || 0) : 0;
    const askedEnd = header ? Number((/bytes=\d+-(\d+)/.exec(header) || [])[1] || total - 1) : total - 1;
    const end = Math.min(Number.isFinite(askedEnd) ? askedEnd : total - 1, total - 1);
    const bytes = await fileBytes(cache, modelId, file, start, end);
    if (!bytes) return fetch(event.request);
    const headers = { "content-type": "application/octet-stream", "accept-ranges": "bytes", "content-length": String(bytes.byteLength) };
    if (header) headers["content-range"] = `bytes ${start}-${end}/${total}`;
    return new Response(bytes, { status: header ? 206 : 200, headers });
  })());
});
