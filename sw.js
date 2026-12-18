// Network first, cache as fallback: online users always get the newest version,
// offline users get the last version they opened. Range requests (audio seeking) are not cached.
const C = "lb-v1";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || r.headers.has("range") || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    fetch(r).then(res => {
      if (res.status === 200) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); }
      return res;
    }).catch(() => caches.match(r).then(h => h || (r.mode === "navigate" ? caches.match("./") : Response.error())))
  );
});
