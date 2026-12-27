/* Risk, zaman ve rota hesapları: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
require('./load').load('i18n-en.js', 'i18n.js', 'util.js', 'weather.js', 'route.js');

const H = 3600;
const T0 = Date.UTC(2026, 11, 21, 0, 0, 0) / 1000; // 21 Aralık 2026 03:00 TR

/** Sabit hava, isteğe bağlı olarak [h0, h1) saatleri arasında kar */
function series({ temp = 8, snowFrom = -1, snowTo = -1, gust = 15 } = {}) {
  const n = 7 * 24, v = {};
  const put = (k, f) => (v[k] = Array.from({ length: n }, (_, h) => f(h)));
  const snow = (h) => h >= snowFrom && h < snowTo;
  put('temperature_2m', (h) => (snow(h) ? -1 : temp));
  put('apparent_temperature', (h) => (snow(h) ? -4 : temp));
  put('dew_point_2m', (h) => (snow(h) ? -2 : temp - 5));
  put('weather_code', (h) => (snow(h) ? 73 : 1));
  put('precipitation_probability', (h) => (snow(h) ? 90 : 0));
  put('precipitation', (h) => (snow(h) ? 1.5 : 0));
  put('snowfall', (h) => (snow(h) ? 1 : 0));
  put('wind_speed_10m', () => gust * 0.6);
  put('wind_gusts_10m', () => gust);
  put('visibility', () => 20000);
  return { t0: T0, fetched: Date.now(), tz: 'Europe/Istanbul', v };
}

/** Düz bir rota: her 30 dakikada bir nokta, toplam 4 saat */
function flatRoute(n = 9) {
  return { pts: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, wid: 'p' + i, ad: 'Yer ' + i, il: 'İl', lat: 39, lon: 30 + i * 0.4, sec: i * 1800, km: i * 40 })), total: (n - 1) * 40000 };
}

test('risk: kar tehlikeli, açık hava uygun', () => {
  assert.equal(U.risk({ weather_code: 73, snowfall: 1, temperature_2m: -1 }).lvl, 3);
  assert.equal(U.risk({ weather_code: 1, temperature_2m: 12, wind_gusts_10m: 10, visibility: 20000 }).lvl, 0);
  assert.equal(U.risk({ weather_code: 1, temperature_2m: 12, wind_gusts_10m: 55 }).lvl, 2);
  assert.equal(U.risk({ weather_code: 45, temperature_2m: 5, visibility: 200 }).lvl, 3);
});

test('zaman: İstanbul ofseti +3 saat ve saat biçimi', () => {
  assert.equal(U.time.offset(T0, 'Europe/Istanbul'), 3 * H);
  assert.equal(U.time.hm(T0 + 30 * 60, 'Europe/Istanbul'), '03:30');
  assert.equal(U.time.offset(T0, 'Europe/Sofia'), 2 * H);
});

test('WX.at: saatler arası doğrusal ara değer', () => {
  const e = series({ temp: 0 });
  e.v.temperature_2m[1] = 10;
  assert.equal(WX.at(e, T0 + 1800).temperature_2m, 5);
  assert.equal(WX.at(e, T0 - 10), null);
});

test('evaluate: trafik payı ve tek seferlik mola varış saatini kaydırır', () => {
  const s = flatRoute(), wx = new Map(s.pts.map((p) => [p.id, series()]));
  const dep = T0 + 10 * H;
  const base = ROUTE.evaluate(s, wx, dep);
  assert.equal(base[8].eta - dep, 4 * H);
  const tr = ROUTE.evaluate(s, wx, dep, { traffic: 20 });
  assert.equal(tr[8].eta - dep, 4.8 * H);
  const ps = ROUTE.evaluate(s, wx, dep, { pause: { sec: 2 * H, dur: H } });
  assert.equal(ps[4].eta - dep, 2 * H, 'mola noktasına varış değişmez');
  assert.equal(ps[5].eta - dep, 3.5 * H);
});

test('planBreak: yol ortasında geçici kar varsa öncesinde mola önerir', () => {
  const s = flatRoute(), dep = T0 + 10 * H;
  // 12:00-14:00 arası (yolun 2.-4. saatleri) yolun ikinci yarısında kar
  const wx = new Map(s.pts.map((p, i) => [p.id, i >= 4 ? series({ snowFrom: 12, snowTo: 14 }) : series()]));
  const rows = ROUTE.evaluate(s, wx, dep);
  const b = ROUTE.planBreak(s, wx, dep, {}, rows);
  assert.ok(b, 'öneri olmalı');
  assert.ok(b.at >= 1 && b.at <= 4);
  assert.ok(b.gain >= 0.3);
  assert.ok(b.min >= 30 && b.min <= 180);
});

test('planBreak: risk yoksa öneri yok', () => {
  const s = flatRoute(), wx = new Map(s.pts.map((p) => [p.id, series()]));
  const rows = ROUTE.evaluate(s, wx, T0 + 10 * H);
  assert.equal(ROUTE.planBreak(s, wx, T0 + 10 * H, {}, rows), null);
});

test('decode: polyline6', () => {
  // (38.5, -120.2), (40.7, -120.95) → precision 6
  const enc = '_izlhA~rlgdF_{geC~ywl@';
  const out = ROUTE.decode(enc);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0][0] - -120.2) < 1e-6 && Math.abs(out[0][1] - 38.5) < 1e-6);
});

test('güneş: öğle vakti güneyde ve yüksek, gün batımında batıda alçak', () => {
  // 21 Haziran 2026 ~12:10 TR (09:10 UTC), Ankara
  const noon = U.sun(39.93, 32.85, Date.UTC(2026, 5, 21, 9, 50) / 1000);
  assert.ok(noon.alt > 65 && Math.abs(noon.az - 180) < 20, JSON.stringify(noon));
  // 21 Aralık 2026 ~16:30 TR (13:30 UTC): güneş batıda-güneybatıda, alçak
  const ev = U.sun(39.93, 32.85, Date.UTC(2026, 11, 21, 13, 30) / 1000);
  assert.ok(ev.alt > 0 && ev.alt < 10 && ev.az > 215 && ev.az < 245, JSON.stringify(ev));
});

test('göz kamaşması: batıya giderken akşam güneşi, doğuya giderken yok', () => {
  const t = Date.UTC(2026, 11, 21, 13, 30) / 1000;
  assert.equal(U.glare(39.93, 32.85, t, 230, 0), true);
  assert.equal(U.glare(39.93, 32.85, t, 50, 0), false);
  assert.equal(U.glare(39.93, 32.85, t, 230, 3), false, 'kapalı havada yok');
  assert.equal(U.risk({ weather_code: 0, temperature_2m: 10, glare: true }).lvl, 1);
});

test('bearing: doğu 90, kuzey 0', () => {
  assert.ok(Math.abs(ROUTE.bearing([30, 39], [31, 39]) - 89.7) < 1);
  assert.ok(ROUTE.bearing([30, 39], [30, 40]) < 0.01);
});

test('rakım düzeltmesi: 1000 m yukarıda 6,5 °C soğuk, yağmur kara döner', () => {
  const v = { temperature_2m: 5, apparent_temperature: 3, dew_point_2m: 4, precipitation: 1.2, snowfall: 0, weather_code: 63 };
  ROUTE.elevAdjust(v, 1500, 500);
  assert.ok(Math.abs(v.temperature_2m - -1.5) < 1e-9);
  assert.ok(v.snowfall > 0 && v.weather_code === 73);
  assert.equal(U.risk(v).lvl, 3);
  const w = { temperature_2m: 5 }; ROUTE.elevAdjust(w, 600, 500);
  assert.equal(w.temperature_2m, 5, '150 m altı fark yok sayılır');
});

test('MET Norway yanıtı Open-Meteo kaydına çevrilir', () => {
  const t = Date.UTC(2026, 11, 21, 10) / 1000, iso = (h) => new Date((t + h * 3600) * 1000).toISOString();
  const item = (h, sym, pr, T, hrs = 1) => ({ time: iso(h), data: { instant: { details: { air_temperature: T, wind_speed: 5, wind_speed_of_gust: 12, dew_point_temperature: T - 2 } },
    [hrs === 1 ? 'next_1_hours' : 'next_6_hours']: { summary: { symbol_code: sym }, details: { precipitation_amount: pr, probability_of_precipitation: 80 } } } });
  const j = { geometry: { coordinates: [32.8, 39.9, 938] }, properties: { timeseries: [item(0, 'heavysnow', 2, -2), item(1, 'cloudy', 0, 0), item(2, 'fog', 0, 1, 6), item(8, 'clearsky_day', 0, 7, 6)] } };
  const e = WX.metToEntry(j, Date.now());
  assert.equal(e.t0, t); assert.equal(e.elev, 938); assert.equal(e.src, 'met');
  assert.equal(e.v.weather_code[0], 75);
  assert.ok(e.v.snowfall[0] > 1);
  assert.ok(Math.abs(e.v.wind_gusts_10m[0] - 43.2) < 1e-9);
  assert.equal(e.v.weather_code[2], 45);
  assert.ok(Math.abs(e.v.temperature_2m[5] - 4) < 1e-9, 'aradaki saat doğrusal');
  assert.equal(e.v.temperature_2m.length, 15, 'son 6 saatlik dilimden sonrası kırpılır');
  assert.equal(U.risk(WX.at(e, t)).lvl, 3);
  assert.equal(WX.metCode('lightrainshowers_day'), 80);
});

test('progress: rota üzerindeki konumdan geçen süre ve rotaya uzaklık', () => {
  const co = Array.from({ length: 101 }, (_, i) => [30 + i * 0.01, 39]);
  const pts = [0, 50, 100].map((gi, k) => ({ gi, sec: k * 1800, km: k * 43, lon: co[gi][0], lat: 39 }));
  const s = { coords: co, pts };
  const p = ROUTE.progress(s, 30.25, 39.001);
  assert.ok(Math.abs(p.sec - 900) < 1, String(p.sec));
  assert.ok(p.off < 0.2);
  assert.equal(p.next, 1);
  const q = ROUTE.progress(s, 30.8, 39.1);
  assert.ok(q.sec > 2800 && q.off > 10);
});

test('pickBest: yıldız seçiliden riskli saate konmaz, eksik tahminli saat kazanamaz', () => {
  const x = (dep, sc, worst, missing = 0) => ({ dep, sc, worst, missing });
  const cur = x(0, 4, 2);
  assert.deepEqual([ROUTE.pickBest([cur, x(1, 3.5, 1)], cur)].map((p) => [p.best.dep, p.why])[0], [1, 'level'], 'puan yakın ama en kötü bölüm hafifliyor');
  assert.equal(ROUTE.pickBest([cur, x(1, 1, 3)], cur).why, null, 'toplamı düşük ama tehlikeli bölümlü saat önerilmez');
  assert.equal(ROUTE.pickBest([cur, x(1, 1, 2)], cur).why, 'less');
  assert.equal(ROUTE.pickBest([cur, x(1, 3.8, 2)], cur).why, null);
  assert.equal(ROUTE.pickBest([cur, x(1, 0, 0, 5)], cur).best.dep, 0, 'tahmini eksik saat');
  assert.equal(ROUTE.pickBest([x(1, 2, 1)], x(9, 0, 0, 20)).why, 'nodata');
  assert.equal(ROUTE.pickBest([], cur), null);
});

test('evaluate: tahmin dışı saat ile hiç gelmeyen veri ayrılır', () => {
  const s = flatRoute(), wx = new Map(s.pts.slice(1).map((p) => [p.id, series()]));
  const rows = ROUTE.evaluate(s, wx, T0 + 30 * 24 * H);
  assert.equal(ROUTE.score(rows).missing, rows.length);
  assert.deepEqual([rows[0].nodata, rows[1].nodata], [true, false]);
});

test('stretches: aynı havalı yerler toplanır, uçlar ve duraklar ayrı kalır', () => {
  const s = flatRoute(12), wx = new Map(s.pts.map((p) => [p.id, series({ temp: -5 })]));
  s.pts[6].stop = 0;
  const gs = ROUTE.groups(ROUTE.evaluate(s, wx, T0 + 10 * H));
  assert.deepEqual(ROUTE.stretches(gs).map((x) => x.gs.length), [1, 5, 1, 4, 1]);
  assert.deepEqual(ROUTE.stretches(gs, (g) => g.idx.includes(2)).map((x) => x.gs.length), [1, 1, 1, 3, 1, 4, 1]);
  assert.equal(ROUTE.stretches(gs).flatMap((x) => x.gs).length, gs.length, 'hiçbir yer kaybolmaz');
  wx.set('p3', series({ temp: -5, gust: 80 }));
  assert.deepEqual(ROUTE.stretches(ROUTE.groups(ROUTE.evaluate(s, wx, T0 + 10 * H))).map((x) => x.gs.length), [1, 1, 1, 1, 1, 1, 1, 4, 1]);
});
