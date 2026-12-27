/* Rota: OSRM (FOSSGIS) güzergahı (ara duraklı), örnekleme, ilçe adı (nokta-çokgen), zaman farkında hava, risk özetleri */
(function () {
  const Q = (alt) => `?overview=full&geometries=polyline6&annotations=duration,distance&steps=false&alternatives=${alt ? 3 : 'false'}&generate_hints=false`;
  const coord = (p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`;
  /* stops: [başlangıç, ...ara duraklar, varış] (OSRM birden çok koordinatı sırayla dolaşır) */
  const SERVERS = [
    (st) => `https://router.project-osrm.org/route/v1/driving/${st.map(coord).join(';')}`,
    (st) => `https://routing.openstreetmap.de/routed-car/route/v1/driving/${st.map(coord).join(';')}`,
  ];
  let lastReq = 0; // kullanım koşulu: en fazla 1 istek/sn

  function decode(str, prec = 6) {
    const f = 10 ** prec, out = []; let i = 0, lat = 0, lon = 0;
    while (i < str.length) {
      for (const k of [0, 1]) {
        let s = 0, r = 0, b;
        do { b = str.charCodeAt(i++) - 63; r |= (b & 31) << s; s += 5; } while (b >= 32);
        const d = r & 1 ? ~(r >> 1) : r >> 1;
        if (k === 0) lat += d; else lon += d;
      }
      out.push([lon / f, lat / f]);
    }
    return out;
  }

  /* Rota ve (yalnız iki nokta varsa; OSRM ara duraklı alternatif üretmez) en fazla 2 alternatif. Dizi döner, ilki en hızlısı. */
  async function getRoutes(stops) {
    let last; const alt = stops.length === 2;
    for (const s of SERVERS) {
      const wait = 1100 - (Date.now() - lastReq); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastReq = Date.now();
      try {
        const r = await fetch(s(stops) + Q(alt));
        if (r.status === 400) { const j = await r.json().catch(() => ({})); if (j.code === 'NoRoute' || j.code === 'NoSegment') throw Object.assign(new Error(stops.length > 2 ? L('Duraklardan biri karayoluyla bağlanamıyor.') : L('Bu iki nokta arasında karayolu rotası bulunamadı.')), { final: true }); }
        if (!r.ok) throw new Error(L('Rota servisi {s}', { s: r.status }));
        const j = await r.json();
        if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw Object.assign(new Error(L('Rota bulunamadı.')), { final: true });
        const out = j.routes.slice(0, 3);
        out.forEach((rt) => { if (typeof rt.geometry === 'string') rt.geometry = { type: 'LineString', coordinates: decode(rt.geometry) }; });
        // ana rotadan %40'tan fazla uzun alternatifler anlamsız
        return out.filter((rt, i) => !i || rt.duration <= out[0].duration * 1.4);
      } catch (e) { last = e; if (e.final) throw e; }
    }
    throw new Error(L('Rota hesaplanamadı.') + ' ' + (navigator.onLine === false ? L('İnternet bağlantısı yok.') : L('Rota servisi yanıt vermiyor, biraz sonra tekrar deneyin.')));
  }

  /** a→b yönü (derece, kuzeyden saat yönünde) */
  function bearing(a, b) {
    const r = Math.PI / 180, la1 = a[1] * r, la2 = b[1] * r, dl = (b[0] - a[0]) * r;
    const y = Math.sin(dl) * Math.cos(la2), x = Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dl);
    return ((Math.atan2(y, x) / r) % 360 + 360) % 360;
  }
  const getRoute = async (stops) => (await getRoutes(stops))[0];

  function hav(a, b) {
    const R = 6371000, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  /* Rota üzerinde kümülatif mesafe/süre; her km'de bir nokta. Ara durakların tam yerine de birer nokta konur (stop: sıra no). */
  function sample(route, km = 20) {
    const co = route.geometry.coordinates, legs = route.legs || [];
    const dist = [], dur = []; let annOk = legs.length > 0;
    legs.forEach((l) => { const an = l.annotation; if (!an || !an.distance) annOk = false; else { dist.push(...an.distance); dur.push(...(an.duration || [])); } });
    const n = co.length, D = new Float64Array(n), T = new Float64Array(n);
    const okAn = annOk && dist.length === n - 1, okDur = okAn && dur.length === n - 1;
    for (let i = 1; i < n; i++) {
      D[i] = D[i - 1] + (okAn ? dist[i - 1] : hav(co[i - 1], co[i]));
      T[i] = T[i - 1] + (okDur ? dur[i - 1] : 0);
    }
    if (!okDur) for (let i = 1; i < n; i++) T[i] = (D[i] / D[n - 1]) * route.duration;
    const total = D[n - 1], step = km * 1000;
    // ara durakların rota üzerindeki mesafesi
    const stopD = []; let acc = 0, ai = 0;
    const legSum = legs.reduce((x, l) => x + (l.distance || 0), 0) || 1;
    for (let k = 0; k < legs.length - 1; k++) {
      if (okAn) { ai += legs[k].annotation.distance.length; stopD.push(D[Math.min(n - 1, ai)]); }
      else { acc += legs[k].distance || 0; stopD.push((acc / legSum) * total); }
    }
    let marks = [];
    for (let d = 0; d < total - step * 0.4; d += step) marks.push({ d });
    marks = marks.filter((m) => m.d === 0 || !stopD.some((x) => Math.abs(x - m.d) < step * 0.35));
    stopD.forEach((d, k) => marks.push({ d, stop: k }));
    marks.sort((x, y) => x.d - y.d);
    marks.push({ d: total });
    const pts = []; let i = 1;
    for (const m of marks) {
      const d = m.d;
      while (i < n - 1 && D[i] < d) i++;
      while (i > 1 && D[i - 1] > d) i--;
      const s = D[i] - D[i - 1], w = s > 0 ? Math.min(1, Math.max(0, (d - D[i - 1]) / s)) : 0;
      const p = { lon: co[i - 1][0] + (co[i][0] - co[i - 1][0]) * w, lat: co[i - 1][1] + (co[i][1] - co[i - 1][1]) * w,
        km: d / 1000, sec: T[i - 1] + (T[i] - T[i - 1]) * w, gi: i };
      if (m.stop != null) p.stop = m.stop;
      // yol yönü (göz kamaşması için): noktanın ~1 km öncesi ve sonrası
      let a = i - 1, b = i;
      while (a > 0 && d - D[a] < 1000) a--;
      while (b < n - 1 && D[b] - d < 1000) b++;
      if (D[b] - D[a] > 200) p.brg = bearing(co[a], co[b]);
      pts.push(p);
    }
    return { pts, coords: co, total, duration: T[n - 1] };
  }

  /* Nokta hangi ilçede? Bölge çokgenleri ve merkez noktaları ülke paketleri yüklendikçe eklenir. */
  const areas = [], points = [];
  function addAreas(fc, cc) {
    fc.features.forEach((f) => {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      polys.forEach((p) => p[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }));
      areas.push({ b: [x0, y0, x1, y1], polys, ad: f.properties.ad, il: f.properties.il, id: f.properties.id, cc });
    });
  }
  /** rows: [id, ad, il, lon, lat] */
  function addPoints(rows, cc) { rows.forEach((p) => points.push({ id: p[0], ad: p[1], il: p[2], lon: p[3], lat: p[4], cc })); }
  function nearestIlce(lon, lat, cc) {
    let best = null, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    for (const p of points) {
      if (cc && p.cc !== cc) continue;
      const dd = ((p.lon - lon) * k) ** 2 + (p.lat - lat) ** 2; if (dd < bd) { bd = dd; best = p; }
    }
    return best ? Object.assign({}, best, { km: Math.sqrt(bd) * 111 }) : null;
  }
  /** {ad, il, cc} ya da null (paketsiz ülke: çağıran en yakın yerleşimi kendisi bulur) */
  function whereIs(lon, lat) {
    for (const d of areas) {
      if (lon < d.b[0] || lon > d.b[2] || lat < d.b[1] || lat > d.b[3]) continue;
      if (U.inPolys(lon, lat, d.polys)) return { ad: d.ad, il: d.il, cc: d.cc };
    }
    const cc = window.COUNTRY ? COUNTRY.at(lon, lat) : 'TR';
    const n = cc ? nearestIlce(lon, lat, cc) : nearestIlce(lon, lat);
    if (n && n.km <= (cc ? 25 : 12)) return { ad: n.ad, il: n.il, cc: n.cc };
    return null;
  }

  /** Kalkış anına göre her noktanın varış saati, hava ve riski.
   *  opt.rest: her 2 saatte mola dakikası · opt.traffic: sürüş süresine % pay · opt.pause: {sec, dur} o noktada tek seferlik mola */
  function evaluate(s, wxMap, dep, opt = {}) {
    const rest = (opt.rest || 0) * 60, k = 1 + (opt.traffic || 0) / 100, ps = opt.pause;
    return s.pts.map((p) => {
      const eta = dep + Math.round(p.sec * k) + (rest ? Math.floor(p.sec / 7200) * rest : 0) + (ps && p.sec > ps.sec + 1 ? ps.dur : 0);
      const e = wxMap.get(p.wid || p.id), v = WX.at(e, eta);
      if (v) elevAdjust(v, p.elev, e && e.elev);
      if (v && U.glare(p.lat, p.lon, eta, p.brg, v.weather_code)) v.glare = true;
      const rk = U.risk(v);
      return Object.assign({}, p, { eta, v, rk, nodata: !e, tz: (e && e.tz) || p.tz || null });
    });
  }
  /* Rakım düzeltmesi: hava, ilçe merkezinin (model hücresinin) rakımı için gelir. Yol 150 m'den fazla yüksekse
     sıcaklık 6,5 °C/km azaltılır; yağış varken sıcaklık 0,5 °C'nin altına inerse kar sayılır (dağ geçitleri). */
  const LAPSE = 0.0065;
  function elevAdjust(v, el, base) {
    if (el == null || base == null) return;
    const dz = el - base;
    if (Math.abs(dz) < 150) return;
    const dT = -LAPSE * dz;
    ['temperature_2m', 'apparent_temperature', 'dew_point_2m'].forEach((k) => { if (v[k] != null) v[k] += dT; });
    if (dz > 0 && v.temperature_2m <= 0.5 && (v.precipitation || 0) > 0.1 && !(v.snowfall > 0.05)) {
      v.snowfall = v.precipitation * 0.7;
      if (v.weather_code >= 51 && v.weather_code <= 67) v.weather_code = v.precipitation > 2.5 ? 75 : 73;
      if (v.weather_code >= 80 && v.weather_code <= 82) v.weather_code = 85;
    }
    v.elevAdj = Math.round(dz);
  }
  /** Yol profili: en yüksek nokta ve toplam tırmanış (rakım verisi yoksa null) */
  function profile(rows) {
    const e = rows.filter((r) => r.elev != null);
    if (e.length < Math.max(3, rows.length / 2)) return null;
    let top = e[0], up = 0;
    e.forEach((r, i) => { if (r.elev > top.elev) top = r; if (i && r.elev > e[i - 1].elev) up += r.elev - e[i - 1].elev; });
    const low = Math.min(...e.map((r) => r.elev));
    return { top, low, up, pts: e };
  }
  /** Yolculuk modu: konumun rota üzerindeki yeri. {sec: rotada geçen sürüş süresi, km, off: rotaya uzaklık (km), next: sıradaki nokta} */
  function progress(s, lon, lat) {
    const co = s.coords, k = Math.cos(lat * Math.PI / 180);
    let bi = 0, bd = Infinity;
    for (let i = 0; i < co.length; i++) { const dx = (co[i][0] - lon) * k, dy = co[i][1] - lat, d = dx * dx + dy * dy; if (d < bd) { bd = d; bi = i; } }
    const pts = s.pts; let j = 1;
    while (j < pts.length - 1 && pts[j].gi <= bi) j++;
    const a = pts[j - 1], b = pts[j], span = Math.max(1, b.gi - a.gi), w = Math.min(1, Math.max(0, (bi - a.gi) / span));
    return { sec: a.sec + (b.sec - a.sec) * w, km: a.km + (b.km - a.km) * w, off: Math.sqrt(bd) * 111.2, next: j, ci: bi };
  }
  /** Yolculuk risk puanı: Σ seviye² × süre(saat) */
  function score(rows) {
    let sc = 0, worst = 0, missing = 0;
    rows.forEach((r, i) => {
      if (!r.v) missing++;
      const dt = i ? (r.eta - rows[i - 1].eta) / 3600 : 0;
      sc += r.rk.lvl * r.rk.lvl * dt; worst = Math.max(worst, r.rk.lvl);
    });
    return { sc, worst, missing };
  }
  function scan(s, wxMap, from, hours, opt) {
    const out = [];
    for (let h = 0; h < hours; h++) {
      const dep = from + h * 3600, rows = evaluate(s, wxMap, dep, opt), r = score(rows);
      if (r.missing > rows.length / 3) break;
      out.push(Object.assign({ dep }, r));
    }
    return out;
  }
  /** Mola planlayıcı: ilk riskli bölümden hemen önceki yerleşimde 30 dk–3 sa beklemek riski belirgin azaltıyor mu? */
  function planBreak(s, wxMap, dep, opt, rows) {
    const cur = score(rows).sc, fi = rows.findIndex((r) => r.rk.lvl >= 2);
    if (cur < 0.2 || fi < 2) return null;
    let at = fi - 1;
    while (at > 1 && rows[at].unnamed) at--;
    if (rows[at].sec < 1200) return null; // yolun başında: kalkışı ertelemek daha doğru (en iyi kalkış saati)
    let best = null;
    for (const m of [30, 60, 90, 120, 180]) {
      const r2 = evaluate(s, wxMap, dep, Object.assign({}, opt, { pause: { sec: rows[at].sec, dur: m * 60 } })), x = score(r2);
      if (x.missing > r2.length / 3) break;
      if (!best || x.sc < best.sc - 0.05) best = { min: m, sc: x.sc, worst: x.worst };
    }
    if (!best || best.sc > cur * 0.7) return null;
    return { at, sec: rows[at].sec, ad: rows[at].ad, min: best.min, gain: 1 - best.sc / cur, worst: best.worst };
  }
  /** En iyi kalkışı seçer. cur: seçili kalkışın puanı ({sc, worst, missing}).
   *  Önce en kötü bölümün seviyesi, sonra toplam puan: yıldız hiçbir zaman seçiliden daha riskli bir saate konmaz.
   *  why: 'less' (risk belirgin az) · 'level' (en kötü bölüm hafifler) · 'nodata' (seçili saatte tahmin eksik) · null (seçili zaten iyi) */
  function pickBest(scanned, cur) {
    if (!scanned.length) return null;
    const least = Math.min(...scanned.map((x) => x.missing));
    let best = null;
    scanned.forEach((x) => { if (x.missing === least && (!best || x.worst < best.worst || (x.worst === best.worst && x.sc < best.sc - 1e-9))) best = x; });
    const why = cur.missing > least ? 'nodata' : best.worst <= cur.worst && cur.sc > 0 && best.sc < cur.sc * 0.7 ? 'less' : best.worst < cur.worst ? 'level' : null;
    return { best, why };
  }
  /* Satırın uyarıları: aynı türden (simge) yalnız en ağırı kalır ("Don…" ile "Kırağı…" yan yana yazılmaz) */
  function addReasons(g, r) {
    r.rk.reasons.forEach((x) => { const k = g.rs.findIndex((y) => y.ic === x.ic); if (k < 0) g.rs.push(x); else if (x.l > g.rs[k].l) g.rs[k] = x; });
    g.rs.sort((a, b) => b.l - a.l); g.reasons = g.rs.map((x) => x.why);
  }
  /** Art arda gelen ve havası aynı olan (aynı risk, aynı uyarı türleri, aynı yağış türü) satırları tek bölümde topla.
   *  Başlangıç, varış, ara durak ve mola (solo) satırları ayrı kalır; 3 satırdan kısa bölümler toplanmaz. */
  function stretches(gs, solo = () => false) {
    const dry = (r) => (!r.v ? 'yok' : ['clear', 'part', 'cloud'].includes(r.w && r.w.k) ? 'kuru' : (r.w && r.w.k) || '');
    const key = (g) => g.lvl + '|' + g.rs.map((x) => x.ic + x.l).sort().join() + '|' + dry(g.rep);
    const out = [];
    gs.forEach((g) => {
      const alone = g.end || solo(g), s = out[out.length - 1], k = key(g);
      if (s && !alone && !s.alone && s.key === k) s.gs.push(g); else out.push({ key: k, alone, gs: [g] });
    });
    return out.flatMap((s) => (s.gs.length >= 3 ? [s] : s.gs.map((g) => ({ key: s.key, alone: s.alone, gs: [g] }))));
  }
  /** Aynı ilçede art arda gelen noktaları tek satırda topla */
  function groups(rows) {
    const out = [];
    rows.forEach((r, i) => {
      const g = out[out.length - 1], first = i === 0, last = i === rows.length - 1;
      if (g && !first && !last && r.stop == null && !g.end && g.key === r.il + '|' + r.ad) {
        g.idx.push(i); g.t1 = r.eta; if (r.rk.lvl > g.lvl) { g.lvl = r.rk.lvl; g.rep = r; }
        addReasons(g, r);
      } else {
        const ng = { key: r.il + '|' + r.ad, idx: [i], rep: r, t0: r.eta, t1: r.eta, lvl: r.rk.lvl, rs: [], reasons: [], end: first || last || r.stop != null };
        addReasons(ng, r); out.push(ng);
      }
    });
    return out;
  }
  /** Ardışık aynı tür uyarıları bantlara topla, önem sırasına diz */
  function warnings(rows) {
    const bands = [];
    const kind = (x) => x.ic;
    rows.forEach((r, i) => {
      r.rk.reasons.forEach((x) => {
        const b = bands.find((q) => q.k === kind(x) && q.last === i - 1);
        if (b) { b.last = i; b.to = r.ad; b.t1 = r.eta; b.tz1 = r.tz; if (x.l > b.lvl) { b.lvl = x.l; b.why = x.why.replace(/ \(.*\)$/, ''); } b.n++; }
        else bands.push({ k: kind(x), lvl: x.l, why: x.why.replace(/ \(.*\)$/, ''), from: r.ad, to: r.ad, t0: r.eta, t1: r.eta, tz: r.tz, tz1: r.tz, last: i, n: 1 });
      });
    });
    return bands.sort((a, b) => b.lvl - a.lvl || b.n - a.n || a.t0 - b.t0);
  }

  window.ROUTE = { getRoute, getRoutes, sample, whereIs, nearestIlce, addAreas, addPoints, evaluate, score, scan, planBreak, progress, elevAdjust, profile, pickBest, groups, stretches, warnings, decode, bearing };
})();
