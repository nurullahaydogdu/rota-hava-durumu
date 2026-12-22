/* Canlı trafik (TomTom): isteğe bağlı, kullanıcının kendi ücretsiz API anahtarıyla.
   - Rota: OSRM güzergahı supportingPoints ile TomTom'a verilir, aynı yolun trafikli/trafiksiz süre oranı alınır
   - Harita: vektör akış karoları (yalnız yavaşlayan ve kapalı yollar çizilir)
   Anahtar yalnızca cihazda saklanır ve yalnızca api.tomtom.com'a gönderilir. */
(function () {
  const API = 'https://api.tomtom.com';
  const NO_DATA = ['GE']; // TomTom trafik kapsamında olmayan paketli ülkeler
  const MAX_PTS = 2000;

  /** Güzergahı en fazla max noktaya indirir; ilk ve son nokta korunur */
  function thin(co, max = MAX_PTS) {
    if (co.length <= max) return co.slice();
    const st = (co.length - 1) / (max - 1);
    return Array.from({ length: max }, (_, i) => co[Math.round(i * st)]);
  }
  /** TomTom özetinden sürüş süresine eklenecek yüzde ve saniye; süre yoksa null */
  function parse(j) {
    const s = j && j.routes && j.routes[0] && j.routes[0].summary;
    if (!s || !(s.travelTimeInSeconds > 0) || !(s.noTrafficTravelTimeInSeconds > 0)) return null;
    return { pct: Math.min(300, Math.max(0, (s.travelTimeInSeconds / s.noTrafficTravelTimeInSeconds - 1) * 100)) };
  }
  const fail = (code) => Object.assign(new Error('TomTom ' + code), { code });
  /** coords: [[lon, lat], …] · dep: kalkış (epoch sn); geçmiş ya da çok yakınsa şimdiki trafik kullanılır */
  async function route(key, coords, dep, now = Date.now() / 1000) {
    const pts = thin(coords), at = (p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
    const q = new URLSearchParams({ key, traffic: 'true', travelMode: 'car', computeTravelTimeFor: 'all' });
    if (dep > now + 300) q.set('departAt', new Date(dep * 1000).toISOString().replace(/\.\d+Z$/, 'Z'));
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`${API}/routing/1/calculateRoute/${at(pts[0])}:${at(pts[pts.length - 1])}/json?${q}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
        body: JSON.stringify({ supportingPoints: pts.map((p) => ({ latitude: +p[1].toFixed(5), longitude: +p[0].toFixed(5) })) }),
      });
      if (!r.ok) throw fail(r.status);
      const x = parse(await r.json());
      if (!x) throw fail(0);
      return x;
    } finally { clearTimeout(tm); }
  }
  const check = (key) => route(key, [[32.8541, 39.9208], [32.8597, 39.9334]], 0);
  const tiles = (key) => `${API}/traffic/map/4/tile/flow/relative/{z}/{x}/{y}.pbf?key=${encodeURIComponent(key)}&roadTypes=%5B0,1,2,3,4%5D`;

  window.TRAFFIC = { NO_DATA, thin, parse, route, check, tiles };
})();
