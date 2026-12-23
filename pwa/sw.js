const PWA_VERSION = "3.18.0";
const CACHE_NAME = "lifeledger-mobile-" + PWA_VERSION;
const SHELL_ASSETS = [
  "/m/",
  "/m/index.html",
  "/m/manifest.webmanifest",
  "/m/apple-touch-icon.png",
  "/m/styles.css?v=" + PWA_VERSION,
  "/m/sync_crypto.js?v=" + PWA_VERSION,
  "/m/vault_crypto.js?v=" + PWA_VERSION,
  "/m/pwa_store.js?v=" + PWA_VERSION,
  "/m/starter.js?v=" + PWA_VERSION,
  "/m/importers.js?v=" + PWA_VERSION,
  "/m/analytics.js?v=" + PWA_VERSION,
  "/m/app.js?v=" + PWA_VERSION,
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("lifeledger-mobile-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // Never cache sync API payloads — always hit network for live encrypted sync
  if (url.pathname.startsWith("/sync/")) return;
  if (!url.pathname.startsWith("/m/")) return;

  // Network-first for HTML/manifest so updates land fast; fallback to cache offline
  if (url.pathname === "/m/" || url.pathname === "/m/index.html" || url.pathname.endsWith(".webmanifest")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("/m/")))
    );
    return;
  }

  // Cache-first for versioned static assets
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    })
  );
});
