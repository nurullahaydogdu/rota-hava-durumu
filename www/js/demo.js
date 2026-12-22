/* Demo modu (?demo): Open-Meteo ve OSRM yanıtlarını gerçek formatta, yapay veriyle üretir.
   İnternet yokken arayüzü denemek ve otomatik test için. Gerçek kullanımda devreye girmez. */
(function () {
  if (!/[?&]demo\b/.test(location.search)) return;
  const realFetch = window.fetch.bind(window);
  const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const H = 3600;

  function weatherAt(lat, lon, t) {
    const hod = ((t / H + 3) % 24 + 24) % 24, day = (t - Date.UTC(2026, 0, 1) / 1000) / 86400;
    const elev = Math.max(0, (lon - 29) * 0.35) + (lat > 39 && lat < 41 ? 1.5 : 0);
    let temp = 17 - (lat - 36) * 2.0 - elev * 2.4 + 5 * Math.sin(((hod - 9) / 24) * 2 * Math.PI) - 8;
    // doğuya doğru ilerleyen bir cephe
    const frontLon = 26 + ((day * 4) % 24), dist = Math.abs(lon - frontLon);
    const rainy = dist < 2.2 ? (2.2 - dist) / 2.2 : 0;
    const precip = Math.max(0, rainy * 3.2 * (0.6 + 0.4 * Math.sin(lat * 3 + t / 20000)) - 0.2);
    const snow = temp < 0.5 && precip > 0 ? precip * 0.7 : 0;
    const fog = hod >= 4 && hod <= 9 && Math.sin(lat * 7 + lon * 5) > 0.82 && precip === 0;
    const cloud = rainy > 0.1 ? 3 : Math.sin(lat * 2 + lon + day) > 0.3 ? 2 : Math.sin(lon * 3 + day) > 0.5 ? 1 : 0;
    const code = fog ? 45 : snow > 0 ? (snow > 1.5 ? 75 : 73) : precip > 2.5 ? 65 : precip > 0.6 ? 63 : precip > 0 ? 61 : cloud;
    const gust = 18 + rainy * 45 + Math.max(0, Math.sin(lat * 4 + lon * 2 + day * 2)) * 20;
    return {
      temperature_2m: +temp.toFixed(1), apparent_temperature: +(temp - gust / 12).toFixed(1), weather_code: code,
      precipitation_probability: Math.round(Math.min(100, rainy * 120)), precipitation: +precip.toFixed(1), snowfall: +snow.toFixed(2),
      wind_speed_10m: +(gust * 0.55).toFixed(1), wind_gusts_10m: +gust.toFixed(1), visibility: fog ? 400 : precip > 2 ? 4000 : 24000, dew_point_2m: +(temp - (fog ? 0.5 : 3 + rainy * -2)).toFixed(1),
    };
  }
  /* Yapay rakım: doğuya doğru yükselir, 40. paralel civarında bir sıradağ */
  const demoElev = (lat, lon) => Math.round(Math.max(0, (lon - 27) * 120) + Math.max(0, 900 - Math.abs(lat - 40.3) * 1500) * (0.6 + 0.4 * Math.sin(lon * 3)));
  function meteo(q) {
    const _ = 0, la = q.get('latitude').split(',').map(Number), lo = q.get('longitude').split(',').map(Number);
    const vars = q.get('hourly').split(','), days = +q.get('forecast_days') || 7;
    const DEMO_TZ = { DE: 'Europe/Berlin', RO: 'Europe/Bucharest', RS: 'Europe/Belgrade', MK: 'Europe/Skopje', AM: 'Asia/Yerevan', AZ: 'Asia/Baku' };
    const out = la.map((lat, k) => {
      // timezone=auto taklidi: noktanın ülkesinin saat dilimi, gün yerel gece yarısında başlar
      const cc = window.COUNTRY ? COUNTRY.at(lo[k], lat) : 'TR';
      const tz = (window.COUNTRY && COUNTRY.PACKED[cc] && COUNTRY.PACKED[cc].tz) || DEMO_TZ[cc] || 'Europe/Istanbul';
      const t0 = U.time.dayStart(Date.now() / 1000, tz);
      const time = [], hourly = { time }; vars.forEach((v) => (hourly[v] = []));
      for (let i = 0; i < days * 24; i++) {
        const t = t0 + i * H, w = weatherAt(lat, lo[k], t); time.push(t); vars.forEach((v) => hourly[v].push(w[v]));
      }
      return { latitude: lat, longitude: lo[k], elevation: demoElev(lat, lo[k]), timezone: tz, utc_offset_seconds: U.time.offset(t0, tz), hourly };
    });
    return out.length === 1 ? out[0] : out;
  }
  /* MET Norway locationforecast taklidi (saatlik 60 sa, sonra 6 saatlik) */
  const SYM = { 0: 'clearsky_day', 1: 'fair_day', 2: 'partlycloudy_day', 3: 'cloudy', 45: 'fog', 61: 'lightrain', 63: 'rain', 65: 'heavyrain', 73: 'snow', 75: 'heavysnow' };
  function metno(lat, lon) {
    const t0 = Math.floor(Date.now() / 1000 / H) * H, ts = [];
    for (let h = 0; h < 216; h += h < 60 ? 1 : 6) {
      const w = weatherAt(lat, lon, t0 + h * H), nx = { summary: { symbol_code: SYM[w.weather_code] || 'cloudy' }, details: { precipitation_amount: w.precipitation * (h < 60 ? 1 : 6), probability_of_precipitation: w.precipitation_probability } };
      ts.push({ time: new Date((t0 + h * H) * 1000).toISOString(), data: { instant: { details: { air_temperature: w.temperature_2m, dew_point_temperature: w.dew_point_2m, wind_speed: w.wind_speed_10m / 3.6, wind_speed_of_gust: w.wind_gusts_10m / 3.6 } }, [h < 60 ? 'next_1_hours' : 'next_6_hours']: nx } });
    }
    return { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat, demoElev(lat, lon)] }, properties: { timeseries: ts } };
  }
  /* Ara duraklı OSRM yanıtı: her ayak (leg) için kavisli bir çizgi */
  function osrm(url, bendK = 1, slow = 1) {
    const m = url.pathname.match(/driving\/(.+)$/);
    const pts = m[1].split(';').map((x) => x.split(',').map(Number));
    const co = [], legs = [];
    for (let L = 0; L < pts.length - 1; L++) {
      const a = pts[L], b = pts[L + 1], N = 120, seg = [];
      for (let i = 0; i <= N; i++) {
        const f = i / N, bend = (Math.sin(f * Math.PI) * 0.3 + Math.sin(f * Math.PI * 5) * 0.05) * bendK;
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        seg.push([+(a[0] + dx * f - (dy / len) * bend).toFixed(5), +(a[1] + dy * f + (dx / len) * bend).toFixed(5)]);
      }
      const start = co.length ? 1 : 0, from = co.length ? co[co.length - 1] : null;
      const dist = [], dur = [];
      seg.slice(start).forEach((q, i) => {
        const p = i === 0 && from ? from : seg[start + i - 1]; if (!p) return;
        const R = 6371000, r = Math.PI / 180;
        const h = Math.sin(((q[1] - p[1]) * r) / 2) ** 2 + Math.cos(p[1] * r) * Math.cos(q[1] * r) * Math.sin(((q[0] - p[0]) * r) / 2) ** 2;
        const d = 2 * R * Math.asin(Math.sqrt(h)) * 1.08; dist.push(d); dur.push(d / (82 / slow / 3.6));
      });
      co.push(...seg.slice(start));
      const D = dist.reduce((x, y) => x + y, 0), T = dur.reduce((x, y) => x + y, 0);
      legs.push({ distance: D, duration: T, annotation: { distance: dist, duration: dur } });
    }
    const D = legs.reduce((x, l) => x + l.distance, 0), T = legs.reduce((x, l) => x + l.duration, 0);
    return { code: 'Ok', routes: [{ distance: D, duration: T, geometry: { type: 'LineString', coordinates: co }, legs }] };
  }
  /* alternatives=3 ve iki nokta: farklı kavisli iki alternatif daha */
  function osrmAll(url) {
    const r = osrm(url);
    if (/alternatives=\d/.test(url.search) && url.pathname.split(';').length === 2) r.routes.push(osrm(url, -1.6, 1.05).routes[0], osrm(url, 3, 1.15).routes[0]);
    return r;
  }
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.hostname === 'api.rainviewer.com') { const t = Math.floor(Date.now() / 600000) * 600; return json({ version: '2.0', generated: t, host: 'https://tilecache.rainviewer.com', radar: { past: [{ time: t, path: '/v2/radar/' + t }] } }); }
    if (url.hostname === 'api.met.no') { await new Promise((r) => setTimeout(r, 60)); return json(metno(+url.searchParams.get('lat'), +url.searchParams.get('lon'))); }
    // ?demo&om=down: Open-Meteo erişilemiyor (MET Norway yedeğini denemek için)
    if (url.hostname === 'api.open-meteo.com' && /[?&]om=down\b/.test(location.search) && url.pathname !== '/v1/elevation') throw new TypeError('Failed to fetch');
    if (url.hostname === 'api.open-meteo.com' && url.pathname !== '/v1/elevation') {
      await new Promise((r) => setTimeout(r, 150));
      const q = init && init.body ? new URLSearchParams(String(init.body)) : url.searchParams;
      return json(meteo(q));
    }
    if (url.pathname === '/v1/elevation') {
      const la = url.searchParams.get('latitude').split(',').map(Number), lo = url.searchParams.get('longitude').split(',').map(Number);
      return json({ elevation: la.map((x, i) => demoElev(x, lo[i])) });
    }
    if (url.hostname === 'api.tomtom.com') { await new Promise((r) => setTimeout(r, 300)); return json({ routes: [{ summary: { travelTimeInSeconds: 11800, noTrafficTravelTimeInSeconds: 10000 } }] }); }
    if (/route\/v1\/driving/.test(url.pathname)) { await new Promise((r) => setTimeout(r, 200)); return json(osrmAll(url)); }
    return realFetch(input, init);
  };
  console.info('Demo modu: hava ve rota verisi yapay.');
})();
