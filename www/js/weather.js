/* Open-Meteo istemcisi
   - POST ile toplu istek (URL sınırı yok), 200 konum/istek
   - Dakikalık hız sınırlayıcı (IP başına 600 konum/dk sınırının altında kalır)
   - Bellek + IndexedDB önbelleği: 1 saat taze (Keşfet haritasında 3 saat), 24 saate kadar "eski ama kullanılabilir"
     (eski veri hemen gösterilir, arka planda yenilenir)
   - timezone=auto: her konumun saatleri kendi saat diliminde başlar, dilim adı kayda yazılır
   - 429: dakikalık sınırda bekleyip tekrar dener; günlük sınırda eski veriyle devam eder */
(function () {
  const API = 'https://api.open-meteo.com/v1/forecast';
  // 10 değişken: Open-Meteo'da 10'a kadar değişken 1 çağrı sayılır (11 olursa 2 kat)
  const VARS = ['temperature_2m', 'apparent_temperature', 'dew_point_2m', 'weather_code', 'precipitation_probability',
    'precipitation', 'snowfall', 'wind_speed_10m', 'wind_gusts_10m', 'visibility'];
  const DAYS = 7, BATCH = 200;
  const FRESH = 60 * 60 * 1000, FRESH_MAP = 3 * FRESH, USABLE = 24 * 60 * 60 * 1000, PER_MIN = 450;
  const mem = new Map(), inflight = new Map();
  const st = { limited: null, onUpdate: null };

  /* --- IndexedDB --- */
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res) => {
      try {
        const r = indexedDB.open('rota-hava', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('wx');
        r.onsuccess = () => res(r.result); r.onerror = () => res(null);
      } catch (e) { res(null); }
    });
    return dbp;
  }
  async function idbGet(ids) {
    const d = await db(); if (!d) return {};
    return new Promise((res) => {
      const out = {}; let tx;
      try { tx = d.transaction('wx', 'readonly'); } catch (e) { return res(out); }
      const s = tx.objectStore('wx');
      ids.forEach((id) => { const q = s.get(id); q.onsuccess = () => { if (q.result) out[id] = q.result; }; });
      tx.oncomplete = () => res(out); tx.onerror = () => res(out);
    });
  }
  async function idbPut(entries) {
    const d = await db(); if (!d) return;
    try { const tx = d.transaction('wx', 'readwrite'), s = tx.objectStore('wx'); entries.forEach(([id, e]) => s.put(e, id)); } catch (e) { /* kota */ }
  }
  /* Açılışta 24 saatten eski kayıtları sil (rota noktaları birikmesin) */
  async function purge() {
    const d = await db(); if (!d) return;
    try {
      const tx = d.transaction('wx', 'readwrite'), s = tx.objectStore('wx'), now = Date.now();
      const c = s.openCursor();
      c.onsuccess = () => { const cur = c.result; if (!cur) return; if (!cur.value || now - cur.value.fetched > USABLE) cur.delete(); cur.continue(); };
    } catch (e) { /* yok say */ }
  }
  setTimeout(purge, 4000);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const age = (e) => (e ? Date.now() - e.fetched : Infinity);

  /* --- Hız sınırlayıcı --- */
  const sent = []; // [zaman, konum sayısı]
  async function slot(n) {
    for (;;) {
      const now = Date.now();
      while (sent.length && now - sent[0][0] > 60000) sent.shift();
      const used = sent.reduce((a, b) => a + b[1], 0);
      if (used + n <= PER_MIN || !sent.length) { sent.push([now, n]); return; }
      await new Promise((r) => setTimeout(r, 60000 - (now - sent[0][0]) + 50));
    }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function limitError(kind) {
    const e = new Error(kind === 'daily'
      ? L('Hava servisinin bu ağ için günlük sınırı doldu. Başka bir ağda (Wi‑Fi / mobil veri) ya da daha sonra tekrar dene.')
      : L('Hava servisi şu an yoğun, biraz sonra tekrar deneyin.'));
    e.limit = kind; return e;
  }

  async function request(points) {
    if (st.limited === 'daily' && Date.now() < st.until) throw limitError('daily');
    const body = new URLSearchParams({
      latitude: points.map((p) => p.lat.toFixed(3)).join(','), longitude: points.map((p) => p.lon.toFixed(3)).join(','),
      hourly: VARS.join(','), forecast_days: String(DAYS), timeformat: 'unixtime', timezone: 'auto', wind_speed_unit: 'kmh',
    });
    for (let attempt = 0; ; attempt++) {
      await slot(points.length);
      let r;
      try { r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() }); }
      catch (e) { if (attempt < 2) { await sleep(1500 * (attempt + 1)); continue; } throw new Error(L('Hava servisine ulaşılamadı. İnternet bağlantınızı kontrol edin.')); }
      if (r.status === 429) {
        let reason = ''; try { reason = (await r.json()).reason || ''; } catch (e) { /* */ }
        if (/daily/i.test(reason)) { st.limited = 'daily'; st.until = Date.now() + 60 * 60 * 1000; throw limitError('daily'); }
        if (attempt < 3) { await sleep(2000 * 2 ** attempt); continue; }
        throw limitError('minute');
      }
      if (!r.ok) { if (attempt < 1 && r.status >= 500) { await sleep(2000); continue; } throw new Error(L('Hava servisi hatası ({s})', { s: r.status })); }
      st.limited = null; st.source = 'om';
      let j = await r.json(); if (!Array.isArray(j)) j = [j];
      const now = Date.now();
      return j.map((o) => ({ t0: o.hourly.time[0], fetched: now, tz: o.timezone || null, elev: o.elevation ?? null, v: Object.fromEntries(VARS.map((k) => [k, o.hourly[k]])) }));
    }
  }

  /* --- Yedek: MET Norway (Open-Meteo'ya ulaşılamazsa ya da günlük sınır dolarsa) ---
     Locationforecast 2.0 "complete": ilk ~60 saat saatlik, sonrası 6 saatlik; aradaki saatler doğrusal doldurulur.
     Konum başına bir istek (en fazla 4 eşzamanlı). Kimlik: uygulamanın User-Agent'ı (capacitor.config.json). */
  const MET = 'https://api.met.no/weatherapi/locationforecast/2.0/complete', MET_MAX = 120;
  /* MET simge kodu -> WMO hava kodu */
  function metCode(sym) {
    if (!sym) return null;
    const s = sym.replace(/_(day|night|polartwilight)$/, '');
    if (s === 'clearsky') return 0;
    if (s === 'fair') return 1;
    if (s === 'partlycloudy') return 2;
    if (s === 'cloudy') return 3;
    if (s === 'fog') return 45;
    if (/thunder/.test(s)) return 95;
    const heavy = /^heavy/.test(s), light = /^light/.test(s), shower = /showers/.test(s);
    if (/snow/.test(s)) return shower ? (heavy ? 86 : 85) : heavy ? 75 : light ? 71 : 73;
    if (/sleet/.test(s)) return heavy ? 67 : 66;
    if (/rain/.test(s)) return shower ? (heavy ? 82 : light ? 80 : 81) : heavy ? 65 : light ? 61 : 63;
    return 3;
  }
  function metToEntry(j, now) {
    const ts = (j && j.properties && j.properties.timeseries) || [];
    if (!ts.length) throw new Error('MET: boş yanıt');
    const pts = ts.map((x) => {
      const d = x.data.instant.details, n1 = x.data.next_1_hours, n6 = x.data.next_6_hours, nx = n1 || n6;
      const hrs = n1 ? 1 : 6, pr = nx && nx.details && nx.details.precipitation_amount != null ? nx.details.precipitation_amount / hrs : 0;
      const sym = nx && nx.summary && nx.summary.symbol_code, code = metCode(sym);
      const snowy = code != null && ((code >= 71 && code <= 77) || code === 85 || code === 86), sleet = code === 66 || code === 67;
      const ws = (d.wind_speed || 0) * 3.6, gust = d.wind_speed_of_gust != null ? d.wind_speed_of_gust * 3.6 : ws * 1.5;
      const T = d.air_temperature, app = T != null && T <= 10 && ws > 4.8 ? 13.12 + 0.6215 * T - 11.37 * ws ** 0.16 + 0.3965 * T * ws ** 0.16 : T;
      return { t: Date.parse(x.time) / 1000, v: {
        temperature_2m: T, apparent_temperature: app, dew_point_2m: d.dew_point_temperature ?? null, weather_code: code,
        precipitation_probability: nx && nx.details && nx.details.probability_of_precipitation != null ? nx.details.probability_of_precipitation : pr > 0 ? 70 : 0,
        precipitation: pr, snowfall: snowy ? pr * 0.7 : sleet ? pr * 0.3 : 0, wind_speed_10m: ws, wind_gusts_10m: gust,
        visibility: code === 45 || (d.fog_area_fraction || 0) > 50 ? 400 : 20000 } };
    });
    const t0 = Math.floor(pts[0].t / 3600) * 3600, n = DAYS * 24, v = {};
    VARS.forEach((k) => (v[k] = new Array(n).fill(null)));
    let j2 = 0;
    for (let h = 0; h < n; h++) {
      const t = t0 + h * 3600;
      while (j2 < pts.length - 1 && pts[j2 + 1].t <= t) j2++;
      const a = pts[j2], b = pts[j2 + 1];
      if (t < a.t || (!b && t > a.t + 6 * 3600)) continue;
      const w = b && b.t > a.t && t > a.t ? (t - a.t) / (b.t - a.t) : 0;
      VARS.forEach((k) => {
        const x = a.v[k], y = b ? b.v[k] : x;
        v[k][h] = k === 'weather_code' || k === 'precipitation' || k === 'snowfall' || k === 'precipitation_probability' ? x
          : x == null || y == null ? (x ?? y) : x + (y - x) * w;
      });
    }
    // sondaki boş saatleri kırp (WX.at uzunluğu temperature_2m'den alır)
    let last = n; while (last > 0 && v.temperature_2m[last - 1] == null) last--;
    VARS.forEach((k) => (v[k] = v[k].slice(0, last)));
    return { t0, fetched: now, tz: null, elev: j.geometry && j.geometry.coordinates ? j.geometry.coordinates[2] ?? null : null, src: 'met', v };
  }
  async function metRequest(points) {
    const now = Date.now(), out = new Array(points.length);
    let next = 0;
    const worker = async () => {
      while (next < points.length) {
        const k = next++, p = points[k];
        const r = await fetch(`${MET}?lat=${p.lat.toFixed(3)}&lon=${p.lon.toFixed(3)}`);
        if (!r.ok) throw new Error(`MET ${r.status}`);
        out[k] = metToEntry(await r.json(), now);
      }
    };
    await Promise.all([0, 1, 2, 3].map(worker));
    return out;
  }
  /** Önce Open-Meteo; ulaşılamaz/günlük sınır/sunucu hatasında MET Norway */
  async function requestAny(points) {
    try { return await request(points); }
    catch (err) {
      if (points.length > MET_MAX || navigator.onLine === false || err.limit === 'minute') throw err;
      try { const r = await metRequest(points); st.source = 'met'; return r; }
      catch (e2) { st.source = null; throw err; }
    }
  }

  function fetchInto(list, out, onDone) {
    const jobs = [];
    for (let i = 0; i < list.length; i += BATCH) {
      const chunk = list.slice(i, i + BATCH);
      const pr = requestAny(chunk).then((res) => {
        const put = [];
        chunk.forEach((p, k) => { mem.set(p.id, res[k]); if (out) out.set(p.id, res[k]); put.push([p.id, res[k]]); });
        idbPut(put); onDone && onDone();
      });
      chunk.forEach((p) => inflight.set(p.id, pr));
      jobs.push(pr.finally(() => chunk.forEach((p) => { if (inflight.get(p.id) === pr) inflight.delete(p.id); })));
    }
    return jobs;
  }

  /**
   * points: [{id, lat, lon}] -> Map(id -> kayıt). Eski (24 saate kadar) kayıt varsa hemen döner ve arka planda yeniler;
   * yenileme bitince st.onUpdate() çağrılır. fresh: kaydın yenilenmeden kullanılacağı süre (ms).
   */
  async function load(points, fresh = FRESH) {
    const out = new Map(), need = [], stale = [], wait = [];
    const uniq = new Map(points.map((p) => [p.id, p]));
    const missing = [...uniq.values()].filter((p) => age(mem.get(p.id)) >= fresh);
    if (missing.length) {
      const got = await idbGet(missing.map((p) => p.id));
      missing.forEach((p) => { const e = got[p.id]; if (e && age(e) < age(mem.get(p.id))) mem.set(p.id, e); });
    }
    for (const p of uniq.values()) {
      const e = mem.get(p.id), a = age(e);
      if (a < fresh) out.set(p.id, e);
      else if (inflight.has(p.id)) { if (a < USABLE) out.set(p.id, e); else wait.push(p); }
      else if (a < USABLE) { out.set(p.id, e); stale.push(p); }
      else need.push(p);
    }
    if (stale.length && navigator.onLine !== false) {
      Promise.allSettled(fetchInto(stale, null)).then((rs) => { if (rs.some((r) => r.status === 'fulfilled') && st.onUpdate) st.onUpdate(); });
    }
    const jobs = fetchInto(need, out);
    wait.forEach((p) => jobs.push(inflight.get(p.id).then(() => { out.set(p.id, mem.get(p.id)); })));
    const rs = await Promise.allSettled(jobs);
    const err = rs.find((r) => r.status === 'rejected');
    if (err) {
      // eski veri varsa (24 saati geçmiş olsa bile) göster, yoksa hata
      need.forEach((p) => { const e = mem.get(p.id); if (e && !out.has(p.id)) out.set(p.id, e); });
      if (!out.size) throw err.reason;
      out.error = err.reason;
    }
    return out;
  }

  /* Rakım (Open-Meteo Elevation API, 90 m DEM): rota noktaları için, 100 nokta/istek, bellekte saklanır */
  const ELEV = 'https://api.open-meteo.com/v1/elevation', elevMem = new Map();
  let elevP = null; // rakım değişmez: cihazda kalıcı saklanır, aynı yol için yeniden sorulmaz
  const ekey = (p) => p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  async function elevation(pts) {
    if (!elevP) elevP = idbGet(['elev']).then((o) => { if (o.elev) o.elev.m.forEach((v, k) => elevMem.set(k, v)); });
    await elevP;
    const need = [...new Set(pts.map(ekey))].filter((k) => !elevMem.has(k));
    for (let i = 0; i < need.length; i += 100) {
      const ch = need.slice(i, i + 100);
      try {
        const r = await fetch(`${ELEV}?latitude=${ch.map((k) => k.split(',')[0]).join(',')}&longitude=${ch.map((k) => k.split(',')[1]).join(',')}`);
        if (!r.ok) break;
        const j = await r.json(); if (!j || !Array.isArray(j.elevation)) break;
        ch.forEach((k, n) => { const e = j.elevation[n]; if (Number.isFinite(e)) elevMem.set(k, e); });
      } catch (e) { break; }
    }
    if (need.length) idbPut([['elev', { fetched: Infinity, m: new Map([...elevMem].slice(-8000)) }]]);
    return pts.map((p) => (elevMem.has(ekey(p)) ? elevMem.get(ekey(p)) : null));
  }

  /** t anındaki değerler (sürekli değişkenler doğrusal, hava kodu en yakın saat) */
  function at(e, t) {
    if (!e) return null;
    const f = (t - e.t0) / 3600, n = e.v.temperature_2m.length;
    if (f < 0 || f > n - 1) return null;
    const i = Math.floor(f), j = Math.min(n - 1, i + 1), w = f - i, o = {};
    for (const k of VARS) {
      const arr = e.v[k]; if (!arr) continue;
      const a = arr[i], b = arr[j];
      if (k === 'weather_code') o[k] = w < 0.5 ? a : b;
      else o[k] = a == null || b == null ? (a ?? b) : a + (b - a) * w;
    }
    return o;
  }
  /** Kaydın saat dilimi (Open-Meteo timezone=auto ile her konumun kendi dilimi gelir) */
  const tzOf = (id) => { const e = mem.get(id); return (e && e.tz) || null; };
  const lastUpdate = (ids) => { let m = 0; ids.forEach((id) => { const e = mem.get(id); if (e && e.fetched > m) m = e.fetched; }); return m; };

  window.WX = { load, at, elevation, metToEntry, metCode, mem, DAYS, st, lastUpdate, FRESH, FRESH_MAP, tzOf };
})();
