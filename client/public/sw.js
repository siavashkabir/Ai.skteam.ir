/*
 * SK Team app-shell service worker.
 *
 * Keeps the panel shell and its static assets available offline, shows the Persian offline page
 * when a cold navigation cannot reach the network, and shares the same registration with the
 * existing push worker and local-model cache worker (so they never replace each other).
 */
const SHELL_CACHE = "sk-team-shell-v1";
const SHELL_URL = "/";
// Cloudflare Assets serves offline.html at the clean URL /offline (the .html URL redirects).
const OFFLINE_URL = "/offline";
const PRECACHE = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/apple-touch-icon.png",
  "/skteam-ring.png",
  "/favicon.ico",
];

// The push notification handlers and the local model chunk handlers stay in their own files and
// are loaded into this same worker, so one registration controls the whole origin.
try { importScripts("/push-sw.js"); } catch { /* push handlers are optional */ }
try { importScripts("/model-cache-sw.js"); } catch { /* local model cache is optional */ }

async function cacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.allSettled(PRECACHE.map(url => cache.add(new Request(url, { cache: "reload" }))));
  try {
    const response = await fetch(SHELL_URL, { cache: "reload" });
    if (response && response.ok) {
      const html = await response.clone().text();
      await cache.put(SHELL_URL, response);
      const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
      await Promise.allSettled(assets.map(url => cache.add(url)));
    }
  } catch { /* offline at install time: the first online visit fills the shell */ }
}

self.addEventListener("install", event => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("sk-team-shell-") && key !== SHELL_CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function isModelRequest(url) {
  return /\/mlc-ai\/[^/]+\/resolve\/main\//.test(url) || url.includes("/api/local-model/gh/");
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/") || url.pathname.startsWith("/__sk_model__/")) return;
  if (isModelRequest(request.url)) return;

  if (request.mode === "navigate") {
    // A direct visit to the offline page itself must always get the offline page when offline.
    if (url.pathname === OFFLINE_URL) {
      event.respondWith((async () => {
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok) {
            const cache = await caches.open(SHELL_CACHE);
            void cache.put(OFFLINE_URL, fresh.clone());
          }
          return fresh;
        } catch {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match(OFFLINE_URL)) || new Response("<!doctype html><html lang=\"fa\" dir=\"rtl\"><meta charset=\"utf-8\"><title>آفلاین</title><body style=\"background:#0a0c10;color:#fff;font-family:Tahoma;padding:32px;text-align:center\"><h1>اتصال اینترنت قطع است</h1><p>اینترنت گوشی را وصل کن و دوباره تلاش کن.</p></body></html>", { headers: { "content-type": "text/html; charset=utf-8" } });
        }
      })());
      return;
    }
    // Network first for pages so a deploy shows up right away, cached shell when offline.
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          const cache = await caches.open(SHELL_CACHE);
          void cache.put(SHELL_URL, fresh.clone());
        }
        return fresh;
      } catch {
        const cache = await caches.open(SHELL_CACHE);
        return (await cache.match(SHELL_URL)) || (await cache.match(OFFLINE_URL)) || Response.error();
      }
    })());
    return;
  }

  // Static same-origin assets: cache first, then network and store a copy for offline use.
  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok && fresh.type === "basic") {
        void cache.put(request, fresh.clone());
      }
      return fresh;
    } catch {
      return cached || Response.error();
    }
  })());
});
