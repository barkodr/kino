// Kino service worker, only there so the app can be installed and opens fast
// It caches the app shell, never api calls, images from the api or videos
const CACHE = "kino-__V__";
const SHELL = ["/", "/static/app.css?v=__V__", "/static/sizing.css?v=__V__", "/static/v/__V__/app.js", "/static/sfx-core.js?v=__V__", "/static/sounds.js?v=__V__", "/static/offline.js?v=__V__", "/static/offline-worker.js", "/static/hls.min.js", "/static/icon.svg", "/static/icon-192.png"];

// The page's code is ES modules (app.js imports js/*.js, which import each other, all under /static/v/<version>/). The entry and everything it imports,
// found by reading the import lines, is cached too, so the app still opens when the server can't be reached
async function cacheModules(cache, path, seen) {
  if (seen.has(path)) return;
  seen.add(path);
  const res = await fetch(path);
  if (!res.ok) return;
  await cache.put(path, res.clone());
  const text = await res.text();
  const found = [...text.matchAll(/\bimport\s*(?:[^'"]*?\sfrom\s*)?["'](\.[^"']+)["']/g)].map((m) => new URL(m[1], new URL(path, self.location.origin)).pathname);
  await Promise.all(found.map((p) => cacheModules(cache, p, seen)));
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then(async (c) => {
    await c.addAll(SHELL);
    try { await cacheModules(c, "/static/v/__V__/app.js", new Set()); } catch (_) { /* the app still installs, the modules are cached as they are used below */ }
  }).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  // Old versions get thrown away so a new deploy shows up straight away
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") {
    // Always tries the network first so a new version loads, the cache is only for when the vps is unreachable
    e.respondWith(fetch(e.request).catch(() => caches.match("/")));
    return;
  }
  if (url.pathname.startsWith("/static/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      // A module that was not cached at install (the version's address never changes its content) is kept when it is first used
      if (res.ok && url.pathname.startsWith("/static/v/")) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
  }
});
