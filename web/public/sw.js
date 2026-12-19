/**
 * Service worker del dashboard Losco (PWA mínima):
 * - La API (/api/) SIEMPRE va a red: los datos son vivos.
 * - Los estáticos del shell (manifest, íconos, bundle del SPA) van
 *   cache-first, para abrir sin red y recargar rápido.
 * Sin precacheo de rutas de HTML: el shell se cachea al primer uso.
 */
const CACHE = "losco-shell-v1";
const API = "/api/";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(API)) return; // datos vivos: siempre red

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ??
        fetch(req)
          .then((res) => {
            if (res.ok && url.pathname.startsWith(self.registration.scope)) {
              const copia = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copia));
            }
            return res;
          })
          .catch(() => caches.match("./index.html")),
    ),
  );
});
