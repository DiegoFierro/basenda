/* Service worker de Basenda: shell y colecciones disponibles sin conexión. */
const CACHE = "basenda-v6";
const SHELL_ASSETS = [
  "./",
  "./manifest.webmanifest",
  "./icon.svg",
  "./logo-basenda.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// La primera visita carga los archivos antes de que el service worker actúe: la página pide guardarlos.
self.addEventListener("message", (e) => {
  const urls = e.data && e.data.cache;
  if (Array.isArray(urls)) {
    e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.add(u).catch(() => null)))));
  }
});

const offlineResp = () => new Response("Sin conexión", { status: 503, statusText: "Offline" });

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === location.origin;
  const isFont = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!sameOrigin && !isFont) return;

  // Descargas explícitas (?u=...): siempre directas a la red sin pasar por caché.
  if (sameOrigin && url.pathname.includes("/collections/") && url.searchParams.has("u")) return;

  // Cursos y diccionarios: primero la red (con límite de espera) para reflejar cambios; copia local para offline.
  if (sameOrigin && url.pathname.includes("/collections/")) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const saved = await cache.match(req);
      const net = fetch(req, { cache: "no-cache" }).then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      });
      if (!saved) return net.catch(offlineResp);
      const slow = new Promise((ok) => setTimeout(ok, 6000, saved));
      return Promise.race([net.catch(() => saved), slow]);
    })());
    return;
  }

  // Archivos con huella digital (immutable) y fuentes externas: caché directa sin revalidación innecesaria.
  const isImmutable = (sameOrigin && (url.pathname.includes("/ts/") || url.pathname.includes("/css/"))) || url.hostname === "fonts.gstatic.com";
  if (isImmutable) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return offlineResp();
      }
    })());
    return;
  }

  // Resto de recursos (shell, navegación, iconos, hojas de fuentes): SWR o red-primero en navegación.
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    const net = fetch(req)
      .then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);

    if (hit && req.mode !== "navigate") {
      e.waitUntil(net);
      return hit;
    }
    const res = (await net) || hit;
    if (res) return res;
    if (req.mode === "navigate") {
      const home = await cache.match(new URL("./", self.registration.scope).href);
      if (home) return home;
    }
    return offlineResp();
  })());
});
