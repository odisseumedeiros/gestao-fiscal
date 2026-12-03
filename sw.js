/*
 * Service worker — Nostos · Gestão Fiscal
 * Rede primeiro (para sempre pegar a versão nova do app) e cache como reserva offline.
 * Chamadas à API do GitHub (sincronização) nunca passam pelo cache.
 */
var CACHE = 'gestao-fiscal-v2';
var ARQUIVOS = [
  './',
  './index.html',
  './github-sync.js',
  './simples-nacional.js',
  './pwa.js',
  './manifest.webmanifest',
  './assets/nostos-navegando.svg',
  './assets/nostos-64.png',
  './assets/nostos-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/icon-maskable-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARQUIVOS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (nomes) {
      return Promise.all(nomes.filter(function (n) { return n !== CACHE; }).map(function (n) { return caches.delete(n); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // GitHub API e CDNs: direto na rede
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copia = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copia); });
      }
      return res;
    }).catch(function () {
      return caches.match(req, { ignoreSearch: true }).then(function (r) {
        return r || (req.mode === 'navigate' ? caches.match('./index.html') : undefined);
      });
    })
  );
});
