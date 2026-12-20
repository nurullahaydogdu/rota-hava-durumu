/* Ülkeler: konumdan ülke tespiti (kaba dünya sınırları, çevrimdışı), paketli ülkeler (TR, BG, GR, GE) ve
   paketlerin gerektiğinde yüklenmesi. Ülke adları Intl.DisplayNames ile Türkçe. */
(function () {
  /* Paketli ülkeler: il/ilçe sınırları uygulamanın içinde. TR her zaman yüklü (shapes-il.js / shapes-ilce.js). */
  const PACKED = {
    TR: { tz: 'Europe/Istanbul', bbox: [25.6, 35.8, 44.8, 42.1], file: null },
    BG: { tz: 'Europe/Sofia', bbox: [22.35, 41.23, 28.61, 44.21], file: 'data/pack-bg.js' },
    GR: { tz: 'Europe/Athens', bbox: [19.6, 34.8, 28.3, 41.75], file: 'data/pack-gr.js' },
    GE: { tz: 'Asia/Tbilisi', bbox: [40.0, 41.05, 46.74, 43.59], file: 'data/pack-ge.js' },
  };
  let dn = null;
  try { dn = new Intl.DisplayNames([window.I18N && I18N.en ? 'en' : 'tr'], { type: 'region' }); } catch (e) { /* eski WebView */ }
  const FALLBACK = window.I18N && I18N.en ? { TR: 'Türkiye', BG: 'Bulgaria', GR: 'Greece', GE: 'Georgia', DE: 'Germany' } : { TR: 'Türkiye', BG: 'Bulgaristan', GR: 'Yunanistan', GE: 'Gürcistan', DE: 'Almanya' };
  function name(cc) {
    if (!cc) return '';
    try { const n = dn && dn.of(cc); if (n && n !== cc) return n; } catch (e) { /* */ }
    return FALLBACK[cc] || cc;
  }

  const script = (src) => new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src; s.onload = res;
    s.onerror = () => { s.remove(); rej(new Error(src + ' yüklenemedi')); };
    document.head.appendChild(s);
  });

  let worldP = null;
  function loadWorld() {
    if (window.WORLD) return Promise.resolve(window.WORLD);
    if (!worldP) worldP = script('data/countries.js').then(() => window.WORLD).catch((e) => { worldP = null; throw e; });
    return worldP;
  }
  const inB = (b, x, y, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;
  /** Nokta hangi ülkede? (kaba sınırlar; denizde ya da sınır dışında en yakın ülke 30 km'ye kadar) */
  function at(lon, lat) {
    if (!window.WORLD) {
      // dünya verisi yüklenmeden: paketli ülke kutusu (TR öncelikli)
      for (const cc of Object.keys(PACKED)) if (inB(PACKED[cc].bbox, lon, lat)) return cc;
      return null;
    }
    for (const c of WORLD) if (inB(c.b, lon, lat) && U.inPolys(lon, lat, c.g)) return c.cc;
    let best = null, bd = 30;
    for (const c of WORLD) {
      if (!inB(c.b, lon, lat, 0.5)) continue;
      c.g.forEach((p) => p[0].forEach(([x, y], i) => { if (i % 2) return; const d = U.km(lon, lat, x, y); if (d < bd) { bd = d; best = c.cc; } }));
    }
    return best;
  }
  function info(cc) {
    const p = PACKED[cc], w = window.WORLD && WORLD.find((c) => c.cc === cc);
    return { cc, ad: name(cc), packed: !!p, tz: p ? p.tz : null, bbox: p ? p.bbox : w ? w.b : null, lp: w ? w.lp : null };
  }
  /** Ayarlar için ülke listesi (paketliler önce, sonra Türkçe ada göre) */
  function list() {
    const all = (window.WORLD || []).map((c) => c.cc).filter((cc) => !PACKED[cc]);
    const nm = all.map((cc) => ({ cc, ad: name(cc) })).sort((a, b) => a.ad.localeCompare(b.ad, window.I18N && I18N.en ? 'en' : 'tr'));
    return Object.keys(PACKED).map((cc) => ({ cc, ad: name(cc), packed: true })).concat(nm);
  }

  const packP = {};
  /** Paket dosyasını yükler: window.PACKS[cc] */
  function loadPack(cc) {
    const p = PACKED[cc];
    if (!p || !p.file) return Promise.resolve(null);
    if (window.PACKS && PACKS[cc]) return Promise.resolve(PACKS[cc]);
    if (!packP[cc]) packP[cc] = script(p.file).then(() => PACKS[cc]).catch((e) => { delete packP[cc]; throw e; });
    return packP[cc];
  }
  /** Görünen alanla kesişen paketli ülkeler */
  function packsIn(w, s, e, n) {
    return Object.keys(PACKED).filter((cc) => { const b = PACKED[cc].bbox; return b[0] <= e && b[2] >= w && b[1] <= n && b[3] >= s; });
  }
  const deviceTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch (e) { return null; } };

  window.COUNTRY = { PACKED, name, at, info, list, loadWorld, loadPack, packsIn, deviceTz };
})();
