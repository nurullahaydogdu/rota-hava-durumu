/* Service worker (yalnız tarayıcı / iPhone sürümü; Android uygulamasında kayıt edilmez)
   - Uygulama dosyaları: önbellekten anında açılır, arka planda yenilenir (stale-while-revalidate)
   - Harita karoları ve yazı tipleri (OpenFreeMap): önbellek öncelikli, en fazla ~1500 karo
   - Hava ve rota servisleri önbelleğe alınmaz (hava verisi uygulamada IndexedDB'de tutulur)
   VERSION, tools/set-version.js ile package.json'dan güncellenir. */
const VERSION = '1.5.2';
const APP = 'rhd-app-' + VERSION, TILES = 'rhd-tiles', MAX_TILES = 1500;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css', 'css/fonts.css', 'vendor/maplibre-gl.css', 'vendor/maplibre-gl.js',
  'data/places.js', 'data/style-light.js', 'data/style-dark.js', 'data/shapes-il.js', 'data/countries.js',
  'js/i18n-en.js', 'js/i18n.js', 'js/util.js', 'js/country.js', 'js/demo.js', 'js/native.js', 'js/weather.js', 'js/route.js', 'js/traffic.js', 'js/gmaps.js', 'js/app.js',
  'fonts/hanken-grotesk-latin-400-normal.woff2', 'fonts/hanken-grotesk-latin-500-normal.woff2', 'fonts/hanken-grotesk-latin-700-normal.woff2',
  'fonts/hanken-grotesk-latin-ext-400-normal.woff2', 'fonts/hanken-grotesk-latin-ext-500-normal.woff2', 'fonts/hanken-grotesk-latin-ext-700-normal.woff2',
  'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('rhd-app-') && k !== APP).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILES), ks = await c.keys();
  if (ks.length > MAX_TILES) await Promise.all(ks.slice(0, ks.length - MAX_TILES).map((k) => c.delete(k)));
}
let trimTm = null;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    // uygulama dosyaları: önbellekten ver, arka planda yenile; yeni dosyalar (ilçe/ülke paketleri) de önbelleğe girer
    const key = url.pathname.endsWith('/') ? new Request(url.origin + url.pathname) : req;
    e.respondWith(caches.open(APP).then(async (c) => {
      const hit = await c.match(key, { ignoreSearch: true });
      const net = fetch(req).then((r) => { if (r.ok) c.put(key, r.clone()); return r; }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      const r = await net;
      return r || (req.mode === 'navigate' ? c.match('index.html') : Response.error());
    }));
    return;
  }
  if (url.hostname === 'tiles.openfreemap.org') {
    // karolar ve glifler değişmez (sürümlü yol): önbellek öncelikli; TileJSON gibi diğerleri ağ öncelikli
    const fixed = /\.(pbf|png|webp|jpg)$/.test(url.pathname);
    e.respondWith(caches.open(TILES).then(async (c) => {
      if (!fixed) return fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(async () => (await c.match(req)) || Response.error());
      const hit = await c.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok) { c.put(req, r.clone()); clearTimeout(trimTm); trimTm = setTimeout(trimTiles, 5000); }
      return r;
    }));
  }
});
