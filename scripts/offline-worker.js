const CACHE_PREFIX = "pdfkit-static-";
const CACHE = CACHE_PREFIX + "__PDFKIT_BUILD__-__PDFKIT_CACHE_REVISION__";
const BUILD_ASSETS = ["__PDFKIT_PRECACHE_URLS__"];

const cacheablePath = (path) =>
  path === "/" ||
  ["/start/", "/privacy/", "/about/"].includes(path) ||
  /^\/(?:_next\/static|engines|brand|fonts|samples)\//.test(path);

function assetUrl(input) {
  const url = new URL(input, self.location.origin);
  if (url.origin !== self.location.origin || !cacheablePath(url.pathname))
    return null;
  if (!url.pathname.startsWith("/_next/")) url.search = "";
  return url.href;
}

self.addEventListener("install", (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(BUILD_ASSETS);
      await self.skipWaiting();
    })(),
  ),
);
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(CACHE_PREFIX) && key !== CACHE)
          await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (
    event.data?.type !== "cacheLoadedAssets" ||
    !Array.isArray(event.data.urls)
  )
    return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const urls = [
        ...new Set(event.data.urls.slice(0, 180).map(assetUrl).filter(Boolean)),
      ];
      await Promise.allSettled(
        urls.map(async (url) => {
          if (!(await cache.match(url)))
            await cache.add(new Request(url, { credentials: "same-origin" }));
        }),
      );
      event.ports[0]?.postMessage("ready");
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.headers.has("range"))
    return;
  const url = assetUrl(event.request.url);
  if (!url) return;
  if (
    event.request.headers.has("RSC") ||
    new URL(event.request.url).searchParams.has("_rsc")
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (event.request.mode !== "navigate") {
        const cached = await cache.match(url);
        if (cached) return cached;
      }
      try {
        const response = await fetch(event.request);
        if (response.ok && response.type === "basic")
          await cache.put(url, response.clone()).catch(() => {});
        return response;
      } catch (error) {
        const cached = await cache.match(url);
        if (cached) return cached;
        throw error;
      }
    })(),
  );
});
