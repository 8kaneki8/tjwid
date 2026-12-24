const SHELL_CACHE = "tajweed-shell-v13";
const QURAN_CACHE = "tajweed-quran-data-v1";
const TAFSIR_CACHE = "tajweed-tafsir-v1";
const SHELL_FILES = ["./", "./index.html", "./styles.css", "./app.js", "./manifest.webmanifest", "./icon.svg", "./wird.html", "./wird-session.js", "./wird-recitation.js", "./smart-recitation.js", "./tafsir.js", "./consensus-core.js", "./asr-engines-worker.js", "./data/quran-simple.txt"];
// Cached individually so a missing optional file never breaks installation.
const OPTIONAL_FILES = ["./recitation-core.js"];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(SHELL_CACHE).then(async cache => {
    await cache.addAll(SHELL_FILES);
    await Promise.all(OPTIONAL_FILES.map(file => cache.add(file).catch(() => {})));
  }).then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith("tajweed-") && ![SHELL_CACHE, QURAN_CACHE, TAFSIR_CACHE].includes(key)).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === "navigate") {
      const fallback = url.pathname.endsWith("/wird.html") ? "./wird.html" : "./index.html";
      event.respondWith(fetch(request).then(response => {
        const copy = response.clone();
        caches.open(SHELL_CACHE).then(cache => cache.put(fallback, copy));
        return response;
      }).catch(() => caches.match(fallback).then(cached => cached || caches.match("./index.html"))));
      return;
    }
    event.respondWith(caches.match(request, { ignoreSearch: true }).then(cached => {
      const network = fetch(request).then(response => {
        if (response.ok) caches.open(SHELL_CACHE).then(cache => cache.put(request, response.clone()));
        return response;
      });
      return cached || network;
    }));
    return;
  }

  if (url.hostname === "cdn.jsdelivr.net" && url.pathname.includes("/spa5k/tafsir_api/")) {
    // Tafsir texts: cache-first (immutable per ayah), fetched only on demand.
    event.respondWith(caches.open(TAFSIR_CACHE).then(async cache => {
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type !== "opaque") await cache.put(request, response.clone());
      return response;
    }));
    return;
  }

  if (url.hostname === "api.quran.com") {
    event.respondWith(caches.open(QURAN_CACHE).then(async cache => {
      const cached = await cache.match(request);
      try {
        const response = await fetch(request);
        if (response.ok && response.type !== "opaque") await cache.put(request, response.clone());
        return response;
      } catch (error) {
        if (cached) return cached;
        throw error;
      }
    }));
  }
});