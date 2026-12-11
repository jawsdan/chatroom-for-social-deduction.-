// Lets the site be installed as an app. Always tries the network first so updates show up
// right away; the saved copy is only used if the connection drops while loading the page.
const CACHE = 'calling-card-v1';
self.addEventListener('install', () => self.skipWaiting());
// Old saved copies (from when the game was called Village Chat) are thrown away.
self.addEventListener('activate', (e) =>
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/socket.io') || url.pathname.endsWith('.mp4') || e.request.headers.has('range')) return; // films go straight to the network
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && !url.pathname.startsWith('/video/')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
