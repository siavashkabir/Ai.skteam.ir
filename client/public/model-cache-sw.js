/**
 * Serves the chunked model files that `modelStore.ts` saved in Cache Storage.
 *
 * WebLLM asks for `…/mlc-ai/<model>/resolve/main/<file>` (built-in models) or for the custom
 * GitHub URL of a model added from search, with a Range header. This worker rebuilds the file
 * from the 4 MB chunks and answers 206 with the exact bytes, so a resumed download is used and a
 * second load never fetches the whole model again.
 */
const CACHE = "sk-local-model-files-v1";
const CHUNK_SIZE = 4 * 1024 * 1024;
const MANIFEST_PREFIX = "/__sk_model__/meta/";
const CHUNK_PREFIX = "/__sk_model__/chunk/";

const chunkKey = (modelId, path, index) => `${CHUNK_PREFIX}${encodeURIComponent(modelId)}/${encodeURIComponent(path)}/${index}`;

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", event => { event.waitUntil(self.clients.claim()); });

async function readManifest(cache, modelId) {
  const response = await cache.match(`${MANIFEST_PREFIX}${encodeURIComponent(modelId)}`);
  if (!response) return null;
  try { return await response.json(); } catch { return null; }
}

/** Finds the manifest whose fixed source base matches the request URL (custom GitHub models). */
async function manifestForUrl(cache, url) {
  const keys = await cache.keys();
  for (const key of keys) {
    if (!key.url.includes(MANIFEST_PREFIX)) continue;
    const response = await cache.match(key);
    if (!response) continue;
    let manifest;
    try { manifest = await response.json(); } catch { continue; }
    if (manifest?.base && url.startsWith(manifest.base)) return manifest;
  }
  return null;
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

async function serve(cache, modelId, path, request) {
  const manifest = await readManifest(cache, modelId);
  // A broken or old manifest without a files array must fall through to the network.
  const files = Array.isArray(manifest?.files) ? manifest.files : [];
  const file = files.find(item => item && item.path === path);
  if (!file) return null;
  const total = file.total;
  // A file whose size is not known yet (a manifest from a stopped run) must go to the network.
  if (!Number.isFinite(total) || total <= 0) return null;
  const header = request.headers.get("range");
  const start = header ? Number((/bytes=(\d+)-/.exec(header) || [])[1] || 0) : 0;
  const askedEnd = header ? Number((/bytes=\d+-(\d+)/.exec(header) || [])[1] || total - 1) : total - 1;
  const end = Math.min(Number.isFinite(askedEnd) ? askedEnd : total - 1, total - 1);
  const bytes = await fileBytes(cache, modelId, file, start, end);
  if (!bytes) return null;
  const headers = { "content-type": "application/octet-stream", "accept-ranges": "bytes", "content-length": String(bytes.byteLength) };
  if (header) headers["content-range"] = `bytes ${start}-${end}/${total}`;
  return new Response(bytes, { status: header ? 206 : 200, headers });
}

self.addEventListener("fetch", event => {
  const url = event.request.url;
  const builtin = /\/mlc-ai\/([^/]+)\/resolve\/main\/(.+)$/.exec(url);
  if (!builtin && !url.includes("/api/local-model/gh/")) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Custom GitHub model: the manifest stores its exact proxy base.
    if (!builtin) {
      const manifest = await manifestForUrl(cache, url);
      if (manifest) {
        const path = decodeURIComponent(url.slice(manifest.base.length).split("?")[0]);
        const response = await serve(cache, manifest.modelId, path, event.request);
        if (response) return response;
      }
      return fetch(event.request);
    }
    const modelId = decodeURIComponent(builtin[1]);
    const path = decodeURIComponent(builtin[2].split("?")[0]);
    const response = await serve(cache, modelId, path, event.request);
    return response || fetch(event.request);
  })());
});
