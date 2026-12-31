/* Service worker de Basenda: shell y colecciones disponibles sin conexión. */
const CACHE = "basenda-v5";
const SHELL_ASSETS = [
  "./",
  "./manifest.webmanifest",
  "./icon.svg",
  "./logo-basenda.svg"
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
  if (Array.isArray(urls)) e.waitUntil(caches.open(CACHE).then((c) => Promise.all(urls.map((u) => c.add(u).catch(() => null)))));
});

// Cursos y diccionarios: primero la red, para que actualizar traiga datos nuevos; la copia queda para ir sin conexión.
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || !u.pathname.includes("/collections/")) return;
  if (u.searchParams.has("u")) { e.stopImmediatePropagation(); return; } // descarga explícita: directa a la red
  e.stopImmediatePropagation();
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request);
    const net = fetch(e.request, { cache: "no-cache" }).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; });
    if (!saved) return net;
    const slow = new Promise((ok) => setTimeout(ok, 6000, saved));
    return Promise.race([net.catch(() => saved), slow]);
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const ok = url.origin === location.origin || url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!ok) return;

    if (url.origin === location.origin && url.pathname.includes("/collections/")) {
    const isChunk = url.pathname.includes("/chunk-");
    e.respondWith(
      caches.open(CACHE).then(async (cache) => {
        if (isChunk) {
          const hit = await cache.match(req);
          const net = fetch(req)
            .then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            })
            .catch(() => null);
          if (hit) {
            e.waitUntil(net);
            return hit;
          }
          return (await net) || new Response("Sin conexión", { status: 503, statusText: "Offline" });
        }
        try {
          const res = await fetch(req);
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        } catch {
          const hit = await cache.match(req);
          return hit || new Response("Sin conexión", { status: 503, statusText: "Offline" });
        }
      })
    );
    return;
  }

  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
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
      return new Response("Sin conexión", { status: 503, statusText: "Offline" });
    })
  );
});
