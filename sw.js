/* NinetyPlus service worker: installable PWA shell.
   APIs are always network-first (never served stale); only the static shell
   (HTML/CSS/JS/images/fonts on this origin) gets a light runtime cache. */
const CACHE = "ninetyplus-shell-v3";
const SHELL = ["./", "./index.html", "./css/theme.css", "./manifest.json", "./icons/icon.svg", "./icons/icon-180.png", "./icons/icon-192.png", "./icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => {})
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // APIs: network only, never cached (live scores must never go stale).
  const isApi =
    url.hostname.includes("espn.com") ||
    url.hostname.includes("espncdn.com") ||
    url.hostname.includes("thesportsdb.com") ||
    url.hostname.includes("wikipedia.org") ||
    url.hostname.includes("wikimedia.org") ||
    url.hostname.includes("wikidata.org");
  if (isApi) return;

  // Navigations: network-first, cached shell as offline fallback.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put("./index.html", copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Static shell assets on this origin: cache-first, then network + store.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) =>
        cached || fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        }).catch(() => cached)
      )
    );
  }
});
