// Offline cache: the app works without internet after the first visit.
// Bump VERSION whenever a file changes so phones pick up the new copy.
const VERSION = "tinh-phi-v8";
const FILES = ["./", "index.html", "qr.js", "etc.js", "giay-to.html", "giay-to-rules.js", "giay-to-files.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];

self.addEventListener("install", e => e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== "tinh-phi-ics").map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  // Never keep OneDrive data or sign-in addresses: other sites and Miotan go straight to the network.
  if (url.origin !== location.origin || url.pathname.includes("/miotan/")) return;
  // Calendar event made by giay-to.html: served from this phone's storage, never fetched from the internet.
  if (url.pathname.endsWith("/event.ics")) {
    e.respondWith(caches.open("tinh-phi-ics").then(c => c.match("event.ics", { ignoreSearch: true }))
      .then(r => r || new Response("Không có sự kiện.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } })));
    return;
  }
  // Network first (so updates show up), cache when offline.
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
