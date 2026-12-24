// Registro del service worker, independiente de Firebase: así queda activo aunque el SDK falle al cargar.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
  });
}
