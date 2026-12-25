/* Service worker de Basenda: shell y colecciones disponibles sin conexión. */
const CACHE = "basenda-v2";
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

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  const ok = url.origin === location.origin || url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
  if (!ok) return;

  if (url.origin === location.origin && url.pathname.includes("/wiki/")) {
    e.respondWith(
      fetch(req, { cache: "no-store" }).catch(
        () => new Response("Sin conexión", { status: 503, statusText: "Offline" })
      )
    );
    return;
  }

  if (url.origin === location.origin && (url.pathname.includes("/collections/") || url.pathname.includes("/podcast/"))) {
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

      if (hit) {
        e.waitUntil(net);
        return hit;
      }
      const res = await net;
      if (res) return res;
      if (req.mode === "navigate") {
        const home = await cache.match(new URL("./", self.registration.scope).href);
        if (home) return home;
      }
      return new Response("Sin conexión", { status: 503, statusText: "Offline" });
    })
  );
});
