const CACHE = "ingresos-v2";
const ASSETS = [
  "./", "./index.html", "./styles.css", "./app.js",
  "./firebase-config.js", "./manifest.json",
  "./vendor/chart.umd.min.js", "./vendor/xlsx.full.min.js",
  "./icons/icon-192.png", "./icons/icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Firebase / Google: siempre red (manejan su propio offline con IndexedDB)
  if (url.hostname.includes("firebase") || url.hostname.includes("google") || url.hostname.includes("gstatic")) {
    return;
  }
  // App shell: cache primero, red de respaldo
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
