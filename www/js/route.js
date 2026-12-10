/* Rota: OSRM (FOSSGIS) güzergahı, örnekleme, ilçe adı (nokta-çokgen), zaman farkında hava, risk özetleri */
(function () {
  const Q = '?overview=full&geometries=polyline6&annotations=duration,distance&steps=false&alternatives=false&generate_hints=false';
  const SERVERS = [
    (a, b) => `https://router.project-osrm.org/route/v1/driving/${a.lon.toFixed(5)},${a.lat.toFixed(5)};${b.lon.toFixed(5)},${b.lat.toFixed(5)}`,
    (a, b) => `https://routing.openstreetmap.de/routed-car/route/v1/driving/${a.lon.toFixed(5)},${a.lat.toFixed(5)};${b.lon.toFixed(5)},${b.lat.toFixed(5)}`,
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

  async function getRoute(a, b) {
    let last;
    for (const s of SERVERS) {
      const wait = 1100 - (Date.now() - lastReq); if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      lastReq = Date.now();
      try {
        const r = await fetch(s(a, b) + Q);
        if (r.status === 400) { const j = await r.json().catch(() => ({})); if (j.code === 'NoRoute' || j.code === 'NoSegment') throw Object.assign(new Error('Bu iki nokta arasında karayolu rotası bulunamadı.'), { final: true }); }
        if (!r.ok) throw new Error(`Rota servisi ${r.status}`);
        const j = await r.json();
        if (j.code !== 'Ok' || !j.routes || !j.routes.length) throw Object.assign(new Error('Rota bulunamadı.'), { final: true });
        const rt = j.routes[0];
        if (typeof rt.geometry === 'string') rt.geometry = { type: 'LineString', coordinates: decode(rt.geometry) };
        return rt;
      } catch (e) { last = e; if (e.final) throw e; }
    }
    throw new Error('Rota hesaplanamadı. ' + (navigator.onLine === false ? 'İnternet bağlantısı yok.' : 'Rota servisi yanıt vermiyor, biraz sonra tekrar deneyin.'));
  }

  function hav(a, b) {
    const R = 6371000, r = Math.PI / 180, dLa = (b[1] - a[1]) * r, dLo = (b[0] - a[0]) * r;
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  /* Rota üzerinde kümülatif mesafe/süre; her km'de bir nokta */
  function sample(route, km = 20) {
    const co = route.geometry.coordinates, an = route.legs[0] && route.legs[0].annotation;
    const n = co.length, D = new Float64Array(n), T = new Float64Array(n);
    const okAn = an && an.distance && an.distance.length === n - 1;
    for (let i = 1; i < n; i++) {
      D[i] = D[i - 1] + (okAn ? an.distance[i - 1] : hav(co[i - 1], co[i]));
      T[i] = T[i - 1] + (okAn && an.duration ? an.duration[i - 1] : 0);
    }
    if (!okAn || !an.duration) for (let i = 1; i < n; i++) T[i] = (D[i] / D[n - 1]) * route.duration;
    const total = D[n - 1], step = km * 1000, marks = [];
    for (let d = 0; d < total - step * 0.4; d += step) marks.push(d);
    marks.push(total);
    const pts = []; let i = 1;
    for (const d of marks) {
      while (i < n - 1 && D[i] < d) i++;
      const s = D[i] - D[i - 1], w = s > 0 ? Math.min(1, Math.max(0, (d - D[i - 1]) / s)) : 0;
      pts.push({ lon: co[i - 1][0] + (co[i][0] - co[i - 1][0]) * w, lat: co[i - 1][1] + (co[i][1] - co[i - 1][1]) * w,
        km: d / 1000, sec: T[i - 1] + (T[i] - T[i - 1]) * w, gi: i });
    }
    return { pts, coords: co, total, duration: T[n - 1] };
  }

  /* Nokta hangi ilçede? */
  let idx = null;
  function buildIndex() {
    idx = window.TR_SHAPES.ilceler.features.map((f) => {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
      polys.forEach((p) => p[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }));
      return { b: [x0, y0, x1, y1], polys, ad: f.properties.ad, il: f.properties.il };
    });
  }
  function inRing(x, y, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  function nearestIlce(lon, lat) {
    let best = null, bd = Infinity; const k = Math.cos(lat * Math.PI / 180);
    window.TR_PLACES.ilceler.forEach((p) => { const dd = ((p[3] - lon) * k) ** 2 + (p[4] - lat) ** 2; if (dd < bd) { bd = dd; best = p; } });
    return best ? { id: best[0], ad: best[1], il: best[2], lon: best[3], lat: best[4], km: Math.sqrt(bd) * 111 } : null;
  }
  function whereIs(lon, lat) {
    if (window.TR_SHAPES && TR_SHAPES.ilceler) {
      if (!idx) buildIndex();
      for (const d of idx) {
        if (lon < d.b[0] || lon > d.b[2] || lat < d.b[1] || lat > d.b[3]) continue;
        for (const p of d.polys) if (inRing(lon, lat, p[0]) && !p.slice(1).some((h) => inRing(lon, lat, h))) return d;
      }
    }
    const n = nearestIlce(lon, lat);
    return n ? { ad: n.ad, il: n.il } : { ad: '?', il: '' };
  }

  /** Kalkış anına göre her noktanın varış saati, hava ve riski. opt.rest: her 2 saatte mola dakikası */
  function evaluate(s, wxMap, dep, opt = {}) {
    const rest = (opt.rest || 0) * 60;
    return s.pts.map((p) => {
      const eta = dep + p.sec + (rest ? Math.floor(p.sec / 7200) * rest : 0);
      const v = WX.at(wxMap.get(p.wid || p.id), eta), rk = U.risk(v);
      return Object.assign({}, p, { eta, v, rk });
    });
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
  /** Aynı ilçede art arda gelen noktaları tek satırda topla */
  function groups(rows) {
    const out = [];
    rows.forEach((r, i) => {
      const g = out[out.length - 1], first = i === 0, last = i === rows.length - 1;
      if (g && !first && !last && !g.end && g.key === r.il + '|' + r.ad) {
        g.idx.push(i); g.t1 = r.eta; if (r.rk.lvl > g.lvl) { g.lvl = r.rk.lvl; g.rep = r; }
        r.rk.reasons.forEach((x) => { if (!g.reasons.includes(x.why)) g.reasons.push(x.why); });
      } else {
        out.push({ key: r.il + '|' + r.ad, idx: [i], rep: r, t0: r.eta, t1: r.eta, lvl: r.rk.lvl, reasons: r.rk.reasons.map((x) => x.why), end: first || last });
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
        if (b) { b.last = i; b.to = r.ad; b.t1 = r.eta; if (x.l > b.lvl) { b.lvl = x.l; b.why = x.why.replace(/ \(.*\)$/, ''); } b.n++; }
        else bands.push({ k: kind(x), lvl: x.l, why: x.why.replace(/ \(.*\)$/, ''), from: r.ad, to: r.ad, t0: r.eta, t1: r.eta, last: i, n: 1 });
      });
    });
    return bands.sort((a, b) => b.lvl - a.lvl || b.n - a.n || a.t0 - b.t0);
  }

  window.ROUTE = { getRoute, sample, whereIs, nearestIlce, evaluate, score, scan, groups, warnings, decode };
})();
