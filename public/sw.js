// Subí este número cuando cambies la lista de archivos o quieras forzar limpieza de caché.
const VERSION = "v3";
const SHELL = "finanziol-shell-" + VERSION;
const RUNTIME = "finanziol-runtime-" + VERSION;

const ASSETS = [
  "./", "./index.html", "./styles.css", "./app.js",
  "./importar.html", "./importar.js",
  "./firebase-config.js", "./register-sw.js", "./stats.js", "./manifest.json",
  "./vendor/chart.umd.min.js", "./vendor/xlsx.full.min.js",
  "./icons/icon-192.png", "./icons/icon-512.png"
];

// SDK de Firebase y fuentes: sin esto la app no arranca sin conexión.
const FIREBASE = "https://www.gstatic.com/firebasejs/10.12.2/";
const WARM = ["firebase-app.js", "firebase-auth.js", "firebase-firestore.js"].map((f) => FIREBASE + f);
const isCacheableRemote = (url) =>
  url.href.startsWith(FIREBASE) ||
  url.hostname === "fonts.googleapis.com" ||
  url.hostname === "fonts.gstatic.com";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(ASSETS)));
  // Best-effort y sin bloquear la instalación: si falla, se cachea en el primer uso.
  caches.open(RUNTIME).then((rt) => Promise.allSettled(WARM.map((u) => rt.add(u)))).catch(() => {});
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== SHELL && k !== RUNTIME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Red primero (con límite de espera); si no hay red, lo guardado.
async function networkFirst(req, cacheName, timeoutMs = 4000) {
  const cache = await caches.open(cacheName);
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    const res = await fetch(req, { signal: ctl.signal, cache: "no-cache" });
    clearTimeout(timer);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === "navigate") {
      const shell = await cache.match("./index.html");
      if (shell) return shell;
    }
    throw err;
  }
}

// Sirve lo guardado al instante y actualiza en segundo plano.
async function staleWhileRevalidate(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const fresh = fetch(req).then((res) => {
    if (res.ok || res.type === "opaque") cache.put(req, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await fresh) || Response.error();
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === self.location.origin) {
    e.respondWith(networkFirst(req, SHELL));
  } else if (isCacheableRemote(url)) {
    e.respondWith(staleWhileRevalidate(req, RUNTIME));
  }
  // Resto (Firestore, Auth): lo maneja Firebase por su cuenta.
});
