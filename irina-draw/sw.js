// Keeps the whole app on the device so it opens without a connection.
// Raise VERSION with every release: the new files are fetched as one set.
const VERSION = "3";
const CACHE = "irina-draw-" + VERSION;
const FILES = ["./", "style.css", "app.js", "manifest.webmanifest", "icons/icon-180.png", "icons/icon-512.png"];

addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map(async (f) => {
    const r = await fetch(`${f}?v=${VERSION}`, { cache: "reload" });
    if (!r.ok) throw new Error(f);
    await c.put(f, r);
  }));
  await skipWaiting();
})()));
addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("irina-draw-") && k !== CACHE) await caches.delete(k);
  await clients.claim();
})()));
addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    return await c.match(e.request.mode === "navigate" ? "./" : e.request, { ignoreSearch: true }) || fetch(e.request);
  })());
});
