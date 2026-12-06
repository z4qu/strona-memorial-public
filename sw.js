/**
 * sw.js — Service Worker Memoriału im. Bolesława Groszkowskiego
 * Odbiera powiadomienia push i wyświetla je nawet gdy app jest zamknięta.
 *
 * Strategia cache:
 *  - HTML (/, memorial-2026, każda /memorial-<rok>)
 *    → network-first (zawsze świeże)
 *  - Ikony / statyczne assety                → cache-first (rzadko się zmieniają)
 *  - Reszta (CSV, API, wersjonowane JS/CSS)  → brak przechwytu (sieć)
 */

const CACHE_NAME = 'memorial-v16.06.12.26';

// Tylko pliki rzadko się zmieniające — ikony PWA
const CACHE_FIRST_ASSETS = [
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
];

// Pliki HTML — zawsze pobierane z sieci, ale cache jako fallback
const NETWORK_FIRST_ASSETS = [
  '/',
  '/memorial-2026',
];

// Strony edycji: /memorial-<rok> (2027, 2028, …) — ta sama strona-szablon, network-first
const EDITION_PAGE_RE = /^\/memorial-\d{4}\/?$/;

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll([...NETWORK_FIRST_ASSETS, ...CACHE_FIRST_ASSETS]))
      .catch(err => console.warn('[SW] Pre-cache nieudany:', err))
  );
});

// ── Aktywacja: usuń stare cache ───────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// ── Odbieranie powiadomień push ───────────────────────────────────────
self.addEventListener('push', function (event) {
  let data = { title: '⚽ Memoriał', body: 'Sprawdź najnowsze informacje!', url: '/' };

  try {
    if (event.data) {
      const incoming = event.data.json();
      // Walidacja pól — tylko znane klucze, ograniczone długości
      data = {
        title: String(incoming.title || data.title).slice(0, 120),
        body:  String(incoming.body  || data.body).slice(0, 500),
        url:   typeof incoming.url === 'string' ? incoming.url : '/',
      };
    }
  } catch (e) {
    if (event.data) data.body = String(event.data.text()).slice(0, 500);
  }

  // Ogranicz URL powiadomienia do własnego origin
  try {
    const u = new URL(data.url, self.location.origin);
    if (u.origin !== self.location.origin) data.url = '/';
    else data.url = u.pathname + u.search + u.hash;
  } catch { data.url = '/'; }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body:    data.body,
      icon:    '/assets/icons/icon-192.png',
      badge:   '/assets/icons/icon-192.png',
      vibrate: [200, 100, 200],
      data:    { url: data.url },
      actions: [
        { action: 'open', title: '📱 Otwórz wyniki' }
      ]
    })
  );
});

// ── Kliknięcie w powiadomienie → otwórz/nawiguj stronę ───────────────
self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  // Walidacja URL — tylko własny origin
  let targetUrl = '/';
  try {
    const u = new URL(event.notification.data?.url || '/', self.location.origin);
    if (u.origin === self.location.origin) targetUrl = u.pathname + u.search + u.hash;
  } catch { targetUrl = '/'; }

  const fullUrl = self.location.origin + targetUrl;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (const client of clientList) {
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            if ('navigate' in client) {
              return client.navigate(fullUrl).then(c => c ? c.focus() : client.focus());
            }
            return client.focus();
          }
        }
        if (self.clients.openWindow) return self.clients.openWindow(fullUrl);
      })
  );
});

// ── Strategia fetch ────────────────────────────────────────────────────
self.addEventListener('fetch', function (event) {
  const req = event.request;

  // Nie przechwytuj: non-GET, external, API push, non-HTTPS
  if (req.method !== 'GET') return;
  const reqUrl = new URL(req.url);
  if (reqUrl.origin !== self.location.origin) return;
  if (reqUrl.pathname.startsWith('/push-api/')) return;
  if (reqUrl.protocol !== 'https:') return;

  const path = reqUrl.pathname;

  // ── Network-first dla HTML (zawsze świeże, fallback na cache) ────────
  if (NETWORK_FIRST_ASSETS.includes(path) || EDITION_PAGE_RE.test(path)) {
    event.respondWith(
      fetch(req).then(resp => {
        if (resp.ok && resp.type === 'basic') {
          caches.open(CACHE_NAME).then(c => c.put(req, resp.clone()));
        }
        return resp;
      }).catch(() =>
        caches.open(CACHE_NAME).then(c => c.match(req))
          .then(cached => cached || new Response('', { status: 503 }))
      )
    );
    return;
  }

  // ── Cache-first dla ikon PWA ──────────────────────────────────────────
  if (CACHE_FIRST_ASSETS.includes(path)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match(req).then(cached =>
          cached || fetch(req).then(resp => {
            if (resp.ok && resp.type === 'basic') cache.put(req, resp.clone());
            return resp;
          }).catch(() => cached || new Response('', { status: 503 }))
        )
      )
    );
    return;
  }

  // ── Reszta (CSS?v=, JS?v=, CSV, API): brak przechwytu → sieć ─────────
});
