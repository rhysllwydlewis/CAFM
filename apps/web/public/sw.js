/* Service worker for the technician app (/m). It keeps the app shell so the app opens without signal.
   Job data is never cached here: it lives in the app's own IndexedDB store and is cleared on sign out. */
const SHELL = 'fmstead-mobile-shell-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== SHELL).map((key) => caches.delete(key))))
      // A page kept by an earlier version of this worker that should not have been.
      .then(() => caches.open(SHELL))
      .then((cache) =>
        cache
          .keys()
          .then((requests) =>
            Promise.all(
              requests.filter((request) => isRecordPage(new URL(request.url))).map((request) => cache.delete(request)),
            ),
          ),
      )
      .then(() => self.clients.claim()),
  );
});

const isShellAsset = (url) =>
  url.pathname.startsWith('/_next/static/') || url.pathname === '/icons.svg' || url.pathname === '/favicon.svg';
const isApp = (url) => url.pathname === '/m' || url.pathname.startsWith('/m/');
// These pages carry an organisation's records in their own text, and signing out cannot reach this cache, so they are
// never kept: they need a connection to open.
const isRecordPage = (url) =>
  ['/m/rounds', '/m/permits'].some((base) => url.pathname === base || url.pathname.startsWith(base + '/'));

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (isRecordPage(url)) return;

  const wantsPage = request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html');
  if (wantsPage && isApp(url) && !url.searchParams.has('_rsc')) {
    // Network first, so a signed-out person is sent to sign in. The last good page is the offline fallback.
    // Pages are kept by path, so /m/job serves every job: the job itself is read from the phone's own store.
    const key = url.origin + url.pathname;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && !response.redirected) {
            const copy = response.clone();
            caches.open(SHELL).then((cache) => cache.put(key, copy));
          }
          return response;
        })
        .catch(() => caches.match(key).then((hit) => hit || caches.match(url.origin + '/m'))),
    );
    return;
  }

  if (isShellAsset(url)) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
  }
});
