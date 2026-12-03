/* Fulton Grace Focus installable app. Registered only on fultongrace.upsprint.io.
   Network-first page loads with a small offline page; nothing else is cached,
   so API calls, sign-in and new releases are never served stale. */
const OFFLINE = "fulton-grace-offline-v1";
const OFFLINE_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Fulton Grace Focus</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#FAFAFA;
font:16px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#16181d;text-align:center;padding:16px}
button{margin-top:16px;border:0;border-radius:99px;background:#043B87;color:#fff;font-weight:600;padding:11px 20px;font-size:15px}</style>
</head><body><div><img src="/brands/fulton-grace-icon.png" width="96" height="96" alt="">
<h1 style="font-size:22px;margin:8px 0">You're offline</h1>
<p style="color:#5d6370;margin:0">Fulton Grace Focus needs an internet connection.</p>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(OFFLINE).then((cache) => cache.add("/brands/fulton-grace-icon.png")).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fulton-grace-") && k !== OFFLINE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method === "GET" && req.url === new URL("/brands/fulton-grace-icon.png", self.location).href) {
    event.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }
  if (req.mode !== "navigate") return; // Everything else goes straight to the network.
  event.respondWith(
    fetch(req).catch(() => new Response(OFFLINE_HTML, { headers: { "Content-Type": "text/html; charset=utf-8" } }))
  );
});
