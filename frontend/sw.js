const CACHE_NAME = "mediscan-ia-v2";
const ASSETS = [
  "./",
  "./index.html",
  "./usager.html",
  "./pro.html",
  "./admin.html",
  "./manifest.json",
  "./css/style.css",
  "./js/config.js",
  "./js/auth.js",
  "./js/usager.js",
  "./js/pro.js",
  "./js/admin.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});