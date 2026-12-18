// Lernbegleiter service worker.
// App shell is pre-cached; lesson data is cached when it loads (network first, so online users always get the newest version).
// Audio is only cached when the learner saves it in Einstellungen › Offline (mobile data!); then it is served from the cache.
const V = "6f1ab2cc51";
const SHELL = "lb-shell-" + V, EXT = "lb-ext";
const PRE = ["./", "index.html", "books.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/logo-192.png", "icons/favicon.png", "vendor/qrcode.js"];
self.addEventListener("install", e => e.waitUntil(caches.open(SHELL).then(c => c.addAll(PRE)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("lb-shell-") && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function audio(r) {
  const u = r.url.split("?")[0];
  const hit = await caches.match(u);
  if (!hit) { try { return await fetch(r); } catch (e) { return new Response("", { status: 503 }); } }
  const range = r.headers.get("range");
  if (!range) return hit;
  const buf = await hit.arrayBuffer(), m = /bytes=(\d+)-(\d*)/.exec(range) || [0, 0, ""];
  const s = +m[1], end = m[2] ? Math.min(+m[2], buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(s, end + 1), { status: 206, headers: { "Content-Type": "audio/mpeg", "Content-Range": `bytes ${s}-${end}/${buf.byteLength}`, "Content-Length": String(end - s + 1), "Accept-Ranges": "bytes" } });
}
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET") return;
  const url = new URL(r.url);
  if (url.origin !== location.origin) {
    // fonts and pdf.js: cache first
    if (/fonts\.(googleapis|gstatic)\.com$|cdnjs\.cloudflare\.com$/.test(url.hostname))
      e.respondWith(caches.match(r).then(h => h || fetch(r).then(res => { if (res.ok || res.type === "opaque") { const cp = res.clone(); caches.open(EXT).then(c => c.put(r, cp)); } return res; })));
    return;
  }
  if (url.pathname.endsWith(".mp3")) { e.respondWith(audio(r)); return; }
  if (r.headers.has("range")) return;
  e.respondWith(fetch(r).then(res => {
    if (res.status === 200) { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r).then(h => h || caches.match(r, { ignoreSearch: true })).then(h => h || (r.mode === "navigate" ? caches.match("./") : Response.error()))));
});
