/* Google Maps bağlantısı okuma: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
require('./load').load('gmaps.js');

// Google Maps'ten alınmış gerçek adresler (Aralık 2026)
const HEAD = 'https://www.google.com/maps/dir/Istanbul,+%C4%B0stanbul/Bolu,+Bolu+Merkez%2FBolu/Ankara/@40.4425069,28.26206,7z/data=';
const IST = '!1m5!1m1!1s0x14caa7040068086b:0xe1ccfe98bc01b0d0!2m2!1d28.9783589!2d41.0082376';
const BOLU = '!1m1!1s0x409d3f16dc8406d1:0x83cc363ab54b82e9!2m2!1d31.608209!2d40.732541';
const ANK = '!1m5!1m1!1s0x14d347d520732db1:0xbdc57b0c0842b8d!2m2!1d32.8597419!2d39.9333635';
const at = (u) => GMAPS.parse(u).stops.map((s) => (s.here ? 'here' : [s.lat, s.lon]));

test('ara duraklı rota: adlar ve koordinatlar', () => {
  const r = GMAPS.parse(`${HEAD}!3m1!4b1!4m19!4m18${IST}!1m5${BOLU}${ANK}?entry=ttu`);
  assert.deepEqual(r.stops.map((s) => s.name), ['Istanbul, İstanbul', 'Bolu, Bolu Merkez/Bolu', 'Ankara']);
  assert.deepEqual(r.stops.map((s) => s.lat), [41.0082376, 40.732541, 39.9333635]);
});

test('haritada sürüklenmiş rota: koordinatlar kalır, sürüklenen nokta sıraya girer', () => {
  const r = GMAPS.parse(`${HEAD}!4m25!4m24${IST}!1m10${BOLU}!3m4!1m2!1d31.1856712!2d40.3044333!3s0x14cd3e9664c4fcc5:0x9ec637153c34dffd${ANK}!3e0?entry=ttu`);
  assert.deepEqual(r.stops.map((s) => [s.lat, s.lon]), [[41.0082376, 28.9783589], [40.732541, 31.608209], [40.3044333, 31.1856712], [39.9333635, 32.8597419]]);
  assert.deepEqual(r.stops.map((s) => !!s.shape), [false, false, true, false]);
});

test('telefon uygulamasından paylaşılan rota: koordinat !8m2 alanında', () => {
  const r = GMAPS.parse('https://www.google.com/maps/dir/40.9210529,29.3187153/Finia+Pa%C5%9Fapark+Sitesi/data=!4m12!4m11!1m1!4e1!1m5!1m4!1s0x14cadbe061e10ccf:0xbcfbb862978f1afc!8m2!3d40.903906899999996!4d29.2679746!2m1!11b1!3e0?utm_source=mstt_0&g_st=ac');
  assert.deepEqual(r.stops.map((s) => [s.lat, s.lon]), [[40.9210529, 29.3187153], [40.903906899999996, 29.2679746]]);
  assert.equal(r.stops[1].name, 'Finia Paşapark Sitesi');
});

test('koordinatla ya da boş başlayan rota', () => {
  assert.deepEqual(at(`https://www.google.com/maps/dir/41.5,28.5/Ankara/data=!4m9!4m8!1m0${ANK}!3e0`), [[41.5, 28.5], [39.9333635, 32.8597419]]);
  assert.deepEqual(at(`https://www.google.com/maps/dir/41.5,28.5/Ankara/data=!4m12!4m11!1m3!2m2!1d28.5!2d41.5${ANK}!3e0`), [[41.5, 28.5], [39.9333635, 32.8597419]]);
  assert.deepEqual(at(`https://www.google.com/maps/dir//Ankara/data=!4m9!4m8!1m0${ANK}!3e0`), ['here', [39.9333635, 32.8597419]]);
});

test('data alanı yoksa duraklar adla kalır; resmi biçim okunur', () => {
  assert.deepEqual(GMAPS.parse('https://www.google.com/maps/dir/Bolu/Ankara/').stops, [{ name: 'Bolu' }, { name: 'Ankara' }]);
  assert.deepEqual(at('https://www.google.com/maps/dir/?api=1&origin=41,29&destination=39.9,32.8&waypoints=40.7,31.6'), [[41, 29], [40.7, 31.6], [39.9, 32.8]]);
});

/* ---- Yandex Haritalar ---- */
const YLONG = 'https://yandex.com.tr/maps/11508/istanbul/?ll=30.903751%2C40.473540&mode=routes&rtext=41.008238%2C28.978359~40.732541%2C31.608209~39.933363%2C32.859742&rtt=auto&ruri=~~&z=7.5&utm_source=share';

test('Yandex rotası: rtext enlem,boylam sırasıyla okunur', () => {
  const r = GMAPS.parse(YLONG);
  assert.equal(r.dir, true);
  assert.deepEqual(r.stops.map((s) => [s.lat, s.lon]), [[41.008238, 28.978359], [40.732541, 31.608209], [39.933363, 32.859742]]);
  assert.deepEqual(at('https://yandex.com.tr/maps/11508/istanbul/?rtext=~39.933363%2C32.859742&rtt=auto'), ['here', [39.933363, 32.859742]]);
});

test('Yandex: paylaşım metninde bağlantı, kısa bağlantı ve tek yer', () => {
  const s = 'Rota https://yandex.com.tr/maps/-/CXhunF-H';
  assert.equal(GMAPS.findUrl(s), 'https://yandex.com.tr/maps/-/CXhunF-H');
  assert.equal(GMAPS.isShort(GMAPS.findUrl(s)), true);
  assert.equal(GMAPS.isShort(YLONG), false);
  assert.equal(GMAPS.findUrl('https://yandex.com.tr/search/?text=hava https://notyandex.com/maps/'), null);
  const p = GMAPS.parse('https://yandex.com.tr/maps/11503/ankara/search/An%C4%B1tkabir%20Ankara/?ll=32.757663%2C39.930380&sll=32.757663%2C39.930256&z=10');
  assert.equal(p.dir, false);
  assert.equal(p.stops[1].name, 'Anıtkabir Ankara');
  assert.equal(GMAPS.parse('https://yandex.com.tr/maps/?whatshere%5Bpoint%5D=32.8369%2C39.9251&ll=30%2C40').stops[1].lat, 39.9251);
});

test('dışa aktarılan bağlantılar geri okunabilir', () => {
  const st = [{ lat: 41, lon: 29 }, { lat: 40.7, lon: 31.6 }, { lat: 39.9, lon: 32.8 }], want = st.map((s) => [s.lat, s.lon]);
  assert.deepEqual(at(GMAPS.dirUrl(st)), want);
  assert.deepEqual(at(GMAPS.yandexUrl(st)), want);
});

test('kendi paylaşım bağlantısı: duraklar, adlar ve kalkış geri okunur', () => {
  const st = [{ lat: 41.00824, lon: 28.97836, name: 'Fatih' }, { lat: 40.73254, lon: 31.60821, name: "Bolu ~ (Merkez), O'su" }, { lat: 39.93336, lon: 32.85974, name: 'Çankaya' }];
  const u = GMAPS.shareUrl(st, 1800000000);
  assert.equal(GMAPS.findUrl(`Fatih → Çankaya\n436 km\n${u}`), u);
  const r = GMAPS.parse(u);
  assert.deepEqual(r.stops.map((s) => [s.lat, s.lon]), st.map((s) => [s.lat, s.lon]));
  assert.deepEqual(r.stops.map((s) => s.name), ['Fatih', 'Bolu Merkez O su', 'Çankaya']);
  assert.equal(r.dep, 1800000000);
  assert.equal(GMAPS.parseShare('#rota=999,1,a~2,3,b'), null);
  assert.equal(GMAPS.findUrl('https://nurullahaydogdu.github.io/baska/#rota=1,2,a~3,4,b'), null);
});
