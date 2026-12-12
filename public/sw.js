/* هنگام هر تغییر UI نسخه را یکی بالا ببرید تا کش HTML قدیمی همهٔ کاربران پاک شود. */
const CACHE = "garaj-site-v6";
const HTML_CACHE = "garaj-html-v6";
const STATIC = [
  "/manifest.json",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
  "/favicon-48.png",
  "/favicon-96.png",
];

async function cacheOk(response) {
  const clone = response.clone();
  if (clone.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(clone.request, clone);
  }
  return response;
}

async function cacheHtml(request, response) {
  const clone = response.clone();
  if (clone.ok) {
    const cache = await caches.open(HTML_CACHE);
    await cache.put(request, clone);
  }
  return response;
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      Promise.all(STATIC.map((url) => c.add(url).catch(() => {}))),
    ),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE && k !== HTML_CACHE).map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);

  // فقط GET و فقط همین origin؛ پنل مدیریت و API هرگز کش نمی‌شوند (حریم خصوصی + داده‌ی تازه)
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/admin") || url.pathname.startsWith("/api/")) return;

  // HTML: همیشه از شبکه و با دور زدن کش HTTP مرورگر؛ کش فقط برای حالت آفلاین
  if (req.headers.get("accept")?.includes("text/html")) {
    e.respondWith(
      fetch(req, { cache: "reload" })
        .then((r) => cacheHtml(req, r))
        .catch(async () => {
          const cached = await caches.match(req, { cacheName: HTML_CACHE });
          if (cached) return cached;
          return (await caches.match(req)) ?? Response.error();
        }),
    );
    return;
  }

  // assets: cache-first, falling back to network
  if (url.pathname.startsWith("/_next/static/") || /^\/icon-\d+\.png$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((cached) => cached ?? fetch(req).then(cacheOk)),
    );
    return;
  }

  // بقیه (مثل عکس‌های آپلودی): شبکه، و در صورت قطعی نسخه‌ی کش‌شده
  e.respondWith(
    fetch(req).catch(async () => (await caches.match(req)) ?? Response.error()),
  );
});

self.addEventListener("message", (e) => {
  if (e.data?.type === "SKIP_WAITING") self.skipWaiting();
});
