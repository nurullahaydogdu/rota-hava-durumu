/* Open-Meteo istemcisi
   - POST ile toplu istek (URL sınırı yok), 200 konum/istek
   - Dakikalık hız sınırlayıcı (IP başına 600 konum/dk sınırının altında kalır)
   - Bellek + IndexedDB önbelleği: 1 saat taze, 24 saate kadar "eski ama kullanılabilir"
     (eski veri hemen gösterilir, arka planda yenilenir)
   - timezone=auto: her konumun saatleri kendi saat diliminde başlar, dilim adı kayda yazılır
   - 429: dakikalık sınırda bekleyip tekrar dener; günlük sınırda eski veriyle devam eder */
(function () {
  const API = 'https://api.open-meteo.com/v1/forecast';
  // 10 değişken: Open-Meteo'da 10'a kadar değişken 1 çağrı sayılır (11 olursa 2 kat)
  const VARS = ['temperature_2m', 'apparent_temperature', 'dew_point_2m', 'weather_code', 'precipitation_probability',
    'precipitation', 'snowfall', 'wind_speed_10m', 'wind_gusts_10m', 'visibility'];
  const DAYS = 7, BATCH = 200;
  const FRESH = 60 * 60 * 1000, USABLE = 24 * 60 * 60 * 1000, PER_MIN = 450;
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
      ? 'Ücretsiz hava servisinin bu ağ için günlük sınırı doldu. Kayıtlı veriler gösteriliyor; farklı bir ağ (Wi‑Fi / mobil veri) deneyebilirsiniz.'
      : 'Hava servisi şu an yoğun, biraz sonra tekrar deneyin.');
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
      catch (e) { if (attempt < 2) { await sleep(1500 * (attempt + 1)); continue; } throw new Error('Hava servisine ulaşılamadı. İnternet bağlantınızı kontrol edin.'); }
      if (r.status === 429) {
        let reason = ''; try { reason = (await r.json()).reason || ''; } catch (e) { /* */ }
        if (/daily/i.test(reason)) { st.limited = 'daily'; st.until = Date.now() + 60 * 60 * 1000; throw limitError('daily'); }
        if (attempt < 3) { await sleep(2000 * 2 ** attempt); continue; }
        throw limitError('minute');
      }
      if (!r.ok) { if (attempt < 1 && r.status >= 500) { await sleep(2000); continue; } throw new Error(`Hava servisi hatası (${r.status})`); }
      st.limited = null;
      let j = await r.json(); if (!Array.isArray(j)) j = [j];
      const now = Date.now();
      return j.map((o) => ({ t0: o.hourly.time[0], fetched: now, tz: o.timezone || null, elev: o.elevation ?? null, v: Object.fromEntries(VARS.map((k) => [k, o.hourly[k]])) }));
    }
  }

  function fetchInto(list, out, onDone) {
    const jobs = [];
    for (let i = 0; i < list.length; i += BATCH) {
      const chunk = list.slice(i, i + BATCH);
      const pr = request(chunk).then((res) => {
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
   * yenileme bitince st.onUpdate() çağrılır.
   */
  async function load(points) {
    const out = new Map(), need = [], stale = [], wait = [];
    const uniq = new Map(points.map((p) => [p.id, p]));
    const missing = [...uniq.values()].filter((p) => age(mem.get(p.id)) >= FRESH);
    if (missing.length) {
      const got = await idbGet(missing.map((p) => p.id));
      missing.forEach((p) => { const e = got[p.id]; if (e && age(e) < age(mem.get(p.id))) mem.set(p.id, e); });
    }
    for (const p of uniq.values()) {
      const e = mem.get(p.id), a = age(e);
      if (a < FRESH) out.set(p.id, e);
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
  const ekey = (p) => p.lat.toFixed(3) + ',' + p.lon.toFixed(3);
  async function elevation(pts) {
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

  window.WX = { load, at, elevation, mem, DAYS, st, lastUpdate, FRESH, tzOf };
})();
