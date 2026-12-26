// Offline cache: the app works without internet after the first visit.
// Bump VERSION whenever a file changes so phones pick up the new copy.
const VERSION = "tinh-phi-v11";
const FILES = ["./", "index.html", "qr.js", "etc.js", "giay-to.html", "giay-to-rules.js", "giay-to-files.js", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png"];
// Miotan's own program files (no customer data). Its data copy, "miotan-data", is written and deleted by Miotan itself.
const MIOTAN = ["", "index.html", "calc.js", "rules.js", "files.js", "book.js", "etc.js", "qr.js", "onedrive.js", "cloud.js", "icon.png"];
// Sổ chi: program files only. Its figures are in OneDrive and in the page's own storage, never here.
const SOCHI = ["", "index.html", "calc.js", "store.js", "lock.js", "app.js", "onedrive.js", "icon.png", "light.js", "light.css", "gsap.min.js", "Flip.min.js"], KEEP = [VERSION, "tinh-phi-ics", "miotan-data"];

self.addEventListener("install", e => e.waitUntil(caches.open(VERSION).then(c => c.addAll([...FILES, ...MIOTAN.map(f => "miotan/" + f), ...SOCHI.map(f => "sochi/" + f)])).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => !KEEP.includes(k)).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  // Never keep OneDrive files or sign-in addresses: other sites go straight to the network.
  if (url.origin !== location.origin) return;
  // Miotan and Sổ chi: newest version first, the kept one after 6 seconds or without internet. The address is used without its query, which can hold a sign-in code.
  const mio = url.pathname.split("/miotan/")[1], sochi = url.pathname.split("/sochi/")[1];
  if (mio !== undefined || sochi !== undefined) {
    if (mio !== undefined ? !MIOTAN.includes(mio) : !SOCHI.includes(sochi)) return; const at = url.origin + url.pathname;
    e.respondWith((async () => {
      const c = await caches.open(VERSION), old = await c.match(at), net = fetch(at, { cache: "no-cache" }).then(r => { if (r.ok) c.put(at, r.clone()); return r; });
      if (!old) return net; net.catch(() => {});
      return Promise.race([net.then(r => r.ok ? r : old, () => old), new Promise(r => setTimeout(() => r(old), 6000))]).then(r => r === old ? old.clone() : r);
    })());
    return;
  }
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
