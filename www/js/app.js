/* Rota Hava Durumu — arayüz ve harita (mobil öncelikli) */
{
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const T = U.time, ZD = 7.2, N = window.NATIVE;
  const enStyle = (st) => (I18N.en ? JSON.parse(JSON.stringify(st).replace(/"name:tr"/g, '"name:en"')) : st);
  const STYLES = { light: enStyle(window.MAPSTYLE.light), dark: enStyle(window.MAPSTYLE.dark) }; // sadeleştirilmiş, uygulamaya gömülü
  const FALLBACK = (dark) => ({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': dark ? '#1b1f23' : '#eef1f3' } }] });
  const DEMO = /[?&]demo\b/.test(location.search);

  /* ---------- Ayarlar ---------- */
  const SET = Object.assign({ theme: 'system', km: 20, rest: 0, nav: 'both', traffic: 0, live: 0, ttKey: '', lang: 'auto', rain: 0, rainH: 3 }, N.store.get('settings', {}));
  if (SET.gmaps === 0 && SET.nav === 'both') SET.nav = 'none'; // 1.3 ayarı: Google Maps kullanma
  delete SET.gmaps;
  const saveSet = () => N.store.set('settings', SET);
  const mqDark = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => SET.theme === 'dark' || (SET.theme === 'system' && mqDark.matches);

  /* ---------- Ülke ve saat dilimi ---------- */
  // SET.country: 'auto' (konumdan bulunan SET.detected) ya da elle seçilen ülke kodu
  const DEVICE_TZ = COUNTRY.deviceTz();
  const curCountry = () => (SET.country && SET.country !== 'auto' ? SET.country : SET.detected || 'TR');
  function countryTz(cc) {
    const p = COUNTRY.PACKED[cc]; if (p) return p.tz;
    if ((!SET.country || SET.country === 'auto') && cc === SET.detected && DEVICE_TZ) return DEVICE_TZ; // oradayız: cihaz saati doğru
    return (SET.tzs || {})[cc] || null;
  }
  T.setZone(countryTz(curCountry()) || 'Europe/Istanbul');

  /* ---------- Yerler ---------- */
  // Türkiye her zaman yüklü; BG/GR/GE paketleri gerektiğinde eklenir (mergePack)
  const places = new Map(), ilList = [], ilceList = [], searchIdx = [], ilceByName = new Map();
  function addPlace(p) {
    places.set(p.id, p); (p.kind === 'il' ? ilList : ilceList).push(p);
    searchIdx.push({ p, k: U.norm(p.ad), k3: p.alt ? U.norm(p.alt) : null, k2: U.norm(p.ad + ' ' + p.il + (p.alt ? ' ' + p.alt : '')) });
    if (p.kind === 'ilce') ilceByName.set(p.il + '|' + p.ad, p);
  }
  TR_PLACES.iller.forEach(([id, ad, , lon, lat]) => addPlace({ id, ad, il: ad, lon, lat, kind: 'il', cc: 'TR' }));
  TR_PLACES.ilceler.forEach(([id, ad, il, lon, lat]) => addPlace({ id, ad, il, lon, lat, kind: 'ilce', cc: 'TR' }));
  ROUTE.addPoints(TR_PLACES.ilceler, 'TR');

  /* Haritadaki bölge sınırları: Türkiye + yüklenen paketler aynı kaynakta (kimlik aralıkları çakışmaz) */
  const SH = { il: { type: 'FeatureCollection', features: [] }, ilce: { type: 'FeatureCollection', features: [] } };
  const merged = new Set();
  function mergePack(P) {
    if (!P || merged.has(P.cc)) return;
    merged.add(P.cc);
    P.places.iller.forEach(([id, ad, , lon, lat, alt]) => addPlace({ id, ad, il: ad, lon, lat, kind: 'il', cc: P.cc, alt }));
    P.places.ilceler.forEach(([id, ad, il, lon, lat, alt]) => addPlace({ id, ad, il, lon, lat, kind: 'ilce', cc: P.cc, alt }));
    ROUTE.addPoints(P.places.ilceler, P.cc); ROUTE.addAreas(P.ilceler, P.cc);
    SH.il.features.push(...P.iller.features); SH.ilce.features.push(...P.ilceler.features);
    if (map.getSource('il')) map.getSource('il').setData(SH.il);
    if (map.getSource('ilce')) map.getSource('ilce').setData(SH.ilce); else addIlceLayers();
  }
  const packReady = (cc) => cc === 'TR' || merged.has(cc);
  function ensurePack(cc) {
    if (!COUNTRY.PACKED[cc] || cc === 'TR' || merged.has(cc)) return Promise.resolve();
    return COUNTRY.loadPack(cc).then((P) => { mergePack(P); renderExplore(); }).catch(() => {});
  }

  /* İlçe sınırları (530 KB) ilk açılışı yavaşlatmasın diye gerektiğinde yüklenir */
  let ilceP = null;
  function loadIlce() {
    if (window.TR_SHAPES && TR_SHAPES.ilceler) return Promise.resolve();
    if (!ilceP) ilceP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'data/shapes-ilce.js'; s.onload = res; s.onerror = () => { ilceP = null; rej(new Error(L('İlçe verisi yüklenemedi'))); }; document.head.appendChild(s); })
      .then(() => { SH.ilce.features.unshift(...TR_SHAPES.ilceler.features); ROUTE.addAreas(TR_SHAPES.ilceler, 'TR'); if (map.getSource('ilce')) map.getSource('ilce').setData(SH.ilce); });
    return ilceP;
  }
  let ilP = null;
  function loadIl() {
    if (window.TR_SHAPES && TR_SHAPES.iller) return Promise.resolve();
    if (!ilP) ilP = new Promise((res) => { const s = document.createElement('script'); s.src = 'data/shapes-il.js'; s.onload = res; document.head.appendChild(s); })
      .then(() => { SH.il.features.unshift(...TR_SHAPES.iller.features); if (map.getSource('il')) map.getSource('il').setData(SH.il); });
    return ilP;
  }

  /* ---------- Durum ---------- */
  const today0 = () => T.dayStart(T.now());
  const S = { mode: 'explore', t: T.floorHour(T.now()), sel: null, from: null, to: null, via: [],
    dep: Math.ceil(T.now() / 900) * 900, depKey: '0', route: null, picking: null, sheet: 'peek' };

  /* ---------- Bildirimler ---------- */
  let toastTm;
  function toast(msg, opt = {}) {
    const el = $('#toast'), b = el.querySelector('button');
    el.querySelector('span').textContent = msg; el.classList.toggle('err', !!opt.err);
    b.hidden = !opt.retry; b.onclick = () => { el.hidden = true; opt.retry(); };
    el.hidden = false; clearTimeout(toastTm); toastTm = setTimeout(() => (el.hidden = true), opt.retry ? 9000 : 4500);
  }
  let loadingN = 0;
  /** Haritada havası gösterilen yerler (harita hazır değilse boş) */
  const shownPlaces = () => (S.mode === 'explore' && ready() ? visiblePlaces().concat(shownPts) : []);
  function banner() {
    const el = $('#banner'), saved = shownPlaces().some((p) => WX.at(WX.mem.get(p.id), S.t)) || !!(S.mode === 'route' && S.route);
    const msg = !navigator.onLine ? (saved ? L('Çevrimdışı · kayıtlı veriler gösteriliyor') : L('Çevrimdışı · kayıtlı hava verisi yok')) : loadingN > 0 ? L('Hava verisi yükleniyor…') : WX.st.limited === 'daily' && WX.st.source !== 'met' ? (saved ? L('Servis sınırı · kayıtlı veriler gösteriliyor') : L('Hava verisi şu an alınamıyor')) : DEMO ? L('Demo modu · yapay veri') : '';
    el.hidden = !msg; el.textContent = msg;
  }
  let lastErrAt = 0;
  function dataError(e, retry) {
    banner();
    if (navigator.onLine === false || Date.now() - lastErrAt < 20000) return;
    lastErrAt = Date.now();
    toast(e.message || L('Hava verisi alınamadı'), { err: !e.limit, retry: e.limit === 'daily' ? null : retry });
  }
  async function busy(p) { loadingN++; banner(); try { return await p; } finally { loadingN--; banner(); } }
  addEventListener('online', () => { banner(); refreshExplore(); });
  addEventListener('offline', banner);

  /* ---------- Alt sayfa ---------- */
  const sheet = $('#sheet'), root = document.documentElement;
  const wide = () => innerWidth >= 900;
  function peekH() { const m = S.mode === 'explore' ? $('#exPeek') : $('#rtPeek'); return $('#grab').offsetHeight + m.offsetHeight; }
  function sab() { return parseFloat(getComputedStyle(sheet).paddingBottom) || 0; }
  function offsets() {
    const H = sheet.offsetHeight, p = peekH();
    return { full: 0, half: Math.max(0, H - Math.round(innerHeight * 0.52)), peek: Math.max(0, H - p - sab()), H };
  }
  function layoutSheet() {
    const o = offsets(), y = o[S.sheet];
    root.style.setProperty('--peek', peekH() + 'px');
    if (wide()) { sheet.style.removeProperty('--sheet-off'); root.style.setProperty('--sheet-y', '0px'); return; }
    sheet.style.setProperty('--sheet-off', y + 'px');
    root.style.setProperty('--sheet-y', -(o.peek - y) + 'px');
    $('#locBtn').style.visibility = S.sheet === 'full' ? 'hidden' : '';
  }
  function setSheet(st) { if (S.sheet === st) return layoutSheet(); S.sheet = st; sheet.dataset.state = st; layoutSheet(); }
  new ResizeObserver(() => layoutSheet()).observe($('#exPeek'));
  new ResizeObserver(() => layoutSheet()).observe($('#rtPeek'));
  addEventListener('resize', layoutSheet);
  // sürükleme
  (function drag() {
    let y0 = 0, off0 = 0, t0 = 0, active = false, moved = false, lastY = 0, lastT = 0, v = 0;
    const startOk = (e) => e.target.closest('#grab') || (e.target.closest('.peek') && !e.target.closest('button,input,label,.days,.strip,a'));
    sheet.addEventListener('pointerdown', (e) => {
      if (wide() || !startOk(e)) return;
      active = true; moved = false; y0 = lastY = e.clientY; t0 = lastT = e.timeStamp; off0 = offsets()[S.sheet];
    });
    addEventListener('pointermove', (e) => {
      if (!active) return;
      const dy = e.clientY - y0;
      if (!moved && Math.abs(dy) < 6) return;
      if (!moved) { moved = true; sheet.classList.add('drag'); }
      const o = offsets(), y = Math.min(o.peek, Math.max(0, off0 + dy));
      sheet.style.setProperty('--sheet-off', y + 'px');
      v = (e.clientY - lastY) / Math.max(1, e.timeStamp - lastT); lastY = e.clientY; lastT = e.timeStamp;
    });
    addEventListener('pointerup', (e) => {
      if (!active) return; active = false;
      sheet.classList.remove('drag');
      if (!moved) { if (e.target.closest('#grab')) setSheet(S.sheet === 'peek' ? 'half' : 'peek'); return; }
      const o = offsets(), y = Math.min(o.peek, Math.max(0, off0 + e.clientY - y0));
      let st;
      if (Math.abs(v) > 0.5) st = v > 0 ? (y > o.half ? 'peek' : 'half') : (y < o.half ? 'full' : 'half');
      else st = ['full', 'half', 'peek'].reduce((a, b) => (Math.abs(o[b] - y) < Math.abs(o[a] - y) ? b : a));
      S.sheet = null; setSheet(st);
    });
  })();

  /* ---------- Harita ---------- */
  root.dataset.theme = isDark() ? 'dark' : 'light';
  let curStyle = isDark() ? 'dark' : 'light';
  const map = new maplibregl.Map({
    container: 'map', style: STYLES[curStyle], center: [35.2, 39.1], zoom: innerWidth < 600 ? 4.6 : 5.3, minZoom: 2.5, maxZoom: 13,
    attributionControl: false, dragRotate: false, pitchWithRotate: false,
    maxTileCacheSize: 60, fadeDuration: 0, refreshExpiredTiles: false, pixelRatio: Math.min(2, devicePixelRatio || 1),
  });
  map.touchZoomRotate.disableRotation();
  if (innerWidth >= 900) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: L('Hava: Open-Meteo.com, yedek MET Norway · Sınırlar: OSM, Overture (ODbL), geoBoundaries, Natural Earth') }), 'bottom-left');
  // dar ekranda açık kalan atıf metni konum düğmesinin altına taşıyor: kısa süre sonra (i) düğmesine küçült
  if (innerWidth < 900) setTimeout(() => { const at = document.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show'); if (at) at.classList.remove('maplibregl-compact-show'); }, 5000);

  let styleOk = false, styleTm = null;
  function armStyleTimer() { styleOk = false; clearTimeout(styleTm); styleTm = setTimeout(() => { if (!styleOk) useFallback(); }, 9000); }
  armStyleTimer();
  function useFallback() { if (styleOk) return; styleOk = true; clearTimeout(styleTm); map.setStyle(FALLBACK(isDark()), { diff: false }); }
  map.on('error', (e) => { if (!styleOk && !map.isStyleLoaded()) useFallback(); else if (e && e.error) console.debug(e.error.message); });
  let styleReady = false;
  map.on('style.load', () => { styleOk = true; styleReady = true; clearTimeout(styleTm); badgeIds.clear(); fsCache.clear(); (window.__fontsP || Promise.resolve()).then(addLayers); N.ready(); });

  /* Rozet resimleri: kullanılmayanlar atılır, böylece oynatırken bellek şişmez */
  const badgeIds = new Set();
  map.on('styleimagemissing', (e) => {
    if (!e.id.startsWith('b|') || map.hasImage(e.id)) return;
    const im = U.drawBadge(e.id); map.addImage(e.id, im, { pixelRatio: im.pixelRatio }); badgeIds.add(e.id);
  });
  function pruneBadges(keep) {
    if (badgeIds.size < 250) return;
    for (const id of badgeIds) if (!keep.has(id)) { if (map.hasImage(id)) map.removeImage(id); badgeIds.delete(id); }
  }

  const tempRamp = ['interpolate', ['linear'], ['feature-state', 't'], -10, '#2c4bb3', 0, '#7fb3e6', 10, '#cfe6a0', 20, '#f6c453', 30, '#e2552b'];
  const fillColor = ['case', ['==', ['feature-state', 't'], null], 'rgba(0,0,0,0)', tempRamp];
  const EMPTY = { type: 'FeatureCollection', features: [] };
  const ready = () => !!map.getSource('il');
  let firstSym;

  function addLayers() {
    if (map.getSource('il') || !SH.il.features.length) return;
    const dk = isDark();
    firstSym = (map.getStyle().layers.find((l) => l.type === 'symbol') || {}).id;
    map.addSource('il', { type: 'geojson', data: SH.il });
    ['wxil', 'wxilce', 'wxpt', 'ralt', 'rline', 'rpts', 'ends'].forEach((s) => map.addSource(s, { type: 'geojson', data: EMPTY }));
    map.addLayer({ id: 'il-fill', type: 'fill', source: 'il', maxzoom: ZD, paint: { 'fill-color': fillColor, 'fill-opacity': dk ? 0.38 : 0.5 } }, firstSym);
    // göller/denizler hava renginin altında kalmasın: su alanlarını il/ilçe dolgusunun üstüne yeniden çiz
    if (map.getSource('openmaptiles') && map.getLayer('water')) map.addLayer({ id: 'water-over', type: 'fill', source: 'openmaptiles', 'source-layer': 'water',
      filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': map.getPaintProperty('water', 'fill-color') } }, firstSym);
    map.addLayer({ id: 'il-line', type: 'line', source: 'il', paint: { 'line-color': dk ? '#8b97a3' : '#4b5560', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 9, 1.6], 'line-opacity': 0.7 } }, firstSym);
    map.addLayer({ id: 'sel-il-line', type: 'line', source: 'il', filter: ['==', ['id'], -1], paint: { 'line-color': '#1652c0', 'line-width': 3 } });
    const sym = (id, src, extra) => map.addLayer(Object.assign({ id, type: 'symbol', source: src,
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': false, 'icon-padding': 1, 'symbol-sort-key': ['get', 'rank'] } }, extra));
    sym('wx-il', 'wxil', { maxzoom: ZD });
    sym('wx-ilce', 'wxilce', { minzoom: ZD });
    sym('wx-pt', 'wxpt', {}); // paketsiz ülkeler: haritadaki şehir/kasaba noktaları
    map.addLayer({ id: 'r-alt', type: 'line', source: 'ralt', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dk ? '#7d8893' : '#8d99a5', 'line-width': 6, 'line-opacity': 0.75 } });
    map.addLayer({ id: 'r-case', type: 'line', source: 'rline', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dk ? '#0d0f11' : '#fff', 'line-width': 10 } });
    map.addLayer({ id: 'r-line', type: 'line', source: 'rline', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 6 } });
    map.addLayer({ id: 'r-dash', type: 'line', source: 'rline', filter: ['>=', ['get', 'lvl'], 3], paint: { 'line-color': '#4a0606', 'line-width': 2, 'line-dasharray': [1.5, 1.5] } });
    map.addLayer({ id: 'r-hl', type: 'circle', source: 'rpts', paint: { 'circle-radius': ['case', ['boolean', ['feature-state', 'hl'], false], 11, 5], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'r-pts', type: 'symbol', source: 'rpts', layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-offset': [0, -8], 'icon-allow-overlap': false, 'icon-padding': 2, 'symbol-sort-key': ['get', 'rank'] } });
    map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': ['coalesce', ['get', 'r'], 8], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    if (SH.ilce.features.length) addIlceLayers();
    applyMode(); renderExplore(); refreshExplore();
    if (S.route) drawRoute();
    drawEnds();
    if (RAD.on) addRadar();
    applyFlow();
  }
  function addIlceLayers() {
    if (!ready() || map.getSource('ilce') || !SH.ilce.features.length) return;
    const dk = isDark();
    map.addSource('ilce', { type: 'geojson', data: SH.ilce });
    map.addLayer({ id: 'ilce-fill', type: 'fill', source: 'ilce', minzoom: ZD, paint: { 'fill-color': fillColor, 'fill-opacity': dk ? 0.32 : 0.42 } }, map.getLayer('water-over') ? 'water-over' : 'il-line');
    map.addLayer({ id: 'ilce-line', type: 'line', source: 'ilce', minzoom: ZD - 0.6, paint: { 'line-color': dk ? '#6b7682' : '#7b8794', 'line-width': 0.6, 'line-opacity': 0.6 } }, 'il-line');
    map.addLayer({ id: 'sel-line', type: 'line', source: 'ilce', filter: ['==', ['id'], -1], paint: { 'line-color': '#1652c0', 'line-width': 3 } }, 'wx-il');
    applyMode(); renderExplore();
    if (S.sel) selectOutline();
  }
  function setTheme() {
    const dk = isDark(); root.dataset.theme = dk ? 'dark' : 'light'; N.theme(dk);
    const want = dk ? 'dark' : 'light';
    if (want !== curStyle) { curStyle = want; armStyleTimer(); map.setStyle(STYLES[want], { diff: false }); }
  }
  mqDark.addEventListener('change', () => SET.theme === 'system' && setTheme());

  /* ---------- Keşfet ---------- */
  const inView = (p, b, pad) => p.lon > b.getWest() - pad && p.lon < b.getEast() + pad && p.lat > b.getSouth() - pad && p.lat < b.getNorth() + pad;
  function visiblePlaces() {
    const b = map.getBounds();
    if (map.getZoom() < ZD) return ilList.filter((p) => inView(p, b, 1));
    return ilceList.filter((p) => inView(p, b, 0.1));
  }

  /* Dosyasız mod: paketi olmayan ülkelerde haritadaki (OpenFreeMap place katmanı) yerleşim noktaları.
     Yakınlaştıkça kasaba ve köyler gelir; yakın noktalar elenir, görünümde en fazla PT_MAX nokta istenir. */
  const PT_MAX = 40, PT_MAX_MIX = 16, PT_GAP = 64, ptPlaces = new Map();
  const CLS = { city: 1, town: 2, village: 3 };
  const placeName = (pr) => (I18N.en ? pr['name:en'] : pr['name:tr']) || pr['name:latin'] || pr.name || '';
  function tilePlaces(classes) {
    if (!map.getSource('openmaptiles')) return [];
    let fs; try { fs = map.querySourceFeatures('openmaptiles', { sourceLayer: 'place' }); } catch (e) { return []; }
    const out = [], seen = new Set();
    for (const f of fs) {
      const pr = f.properties, c = CLS[pr.class];
      if (!c || !classes.includes(pr.class) || !f.geometry || f.geometry.type !== 'Point') continue;
      const [lon, lat] = f.geometry.coordinates, ad = placeName(pr);
      if (!ad) continue;
      const key = ad + '|' + lon.toFixed(1) + ',' + lat.toFixed(1);
      if (seen.has(key)) continue; seen.add(key);
      out.push({ ad: String(ad).slice(0, 40), lon, lat, c, cap: pr.capital === 2 ? 0 : pr.capital ? 1 : 2, rank: +pr.rank || 99 });
    }
    return out;
  }
  function filelessPlaces() {
    const z = map.getZoom(); if (z < 3.5) return [];
    const classes = z < 6.5 ? ['city'] : z < 8.5 ? ['city', 'town'] : ['city', 'town', 'village'];
    const b = map.getBounds();
    const cand = tilePlaces(classes).filter((p) => inView(p, b, 0)).sort((x, y) => x.cap - y.cap || x.c - y.c || x.rank - y.rank).slice(0, 500);
    // paketli ülkedeyken komşu ülkeler yalnız kenarda görünür: daha az nokta sorulur
    const pick = [], max = COUNTRY.PACKED[curCountry()] ? PT_MAX_MIX : PT_MAX;
    for (const p of cand) {
      if (pick.length >= max) break;
      const sp = map.project([p.lon, p.lat]);
      if (pick.some((q) => Math.abs(q.sp.x - sp.x) < PT_GAP && Math.abs(q.sp.y - sp.y) < PT_GAP * 0.7)) continue;
      const cc = COUNTRY.at(p.lon, p.lat);
      if (cc && packReady(cc)) continue; // paketli ülke: il/ilçe katmanı zaten gösteriyor
      p.sp = sp; p.cc = cc; pick.push(p);
    }
    return pick.map((p) => {
      const id = `x${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
      let q = ptPlaces.get(id);
      if (!q) { q = { id, ad: p.ad, il: COUNTRY.name(p.cc) || '', lon: +p.lon.toFixed(3), lat: +p.lat.toFixed(3), kind: 'pt', cc: p.cc }; ptPlaces.set(id, q); }
      return q;
    });
  }
  /** Paketsiz bölgede bir noktaya en yakın yerleşim adı (yüklü harita karolarından) */
  function nearestSettlement(lon, lat, maxKm = 30) {
    let best = null, bd = maxKm;
    tilePlaces(['city', 'town', 'village']).forEach((p) => { const d = U.km(lon, lat, p.lon, p.lat) * (p.c === 3 ? 1.6 : p.c === 2 ? 1.2 : 1); if (d < bd) { bd = d; best = p; } });
    return best;
  }
  let shownPts = [], ptSig = '';
  let reqSeq = 0;
  async function refreshExplore() {
    if (!ready() || S.mode !== 'explore') return;
    const bb = map.getBounds(), here = COUNTRY.packsIn(bb.getWest(), bb.getSouth(), bb.getEast(), bb.getNorth());
    here.forEach((cc) => ensurePack(cc));
    if (map.getZoom() >= ZD - 0.6 && here.includes('TR')) loadIlce().then(addIlceLayers).catch(() => {});
    shownPts = filelessPlaces(); ptSig = shownPts.map((p) => p.id).join();
    const list = visiblePlaces().concat(shownPts), seq = ++reqSeq;
    renderExplore();
    if (!list.length) return;
    try { const r = await busy(WX.load(list, WX.FRESH_MAP)); if (r.error) dataError(r.error, refreshExplore); }
    catch (e) { dataError(e, refreshExplore); }
    if (seq === reqSeq) { renderExplore(); banner(); }
  }
  // karolar geldikçe dosyasız noktalar değişir: harita durulunca kontrol et
  map.on('idle', () => {
    if (S.mode !== 'explore' || !ready()) return;
    const sig = filelessPlaces().map((p) => p.id).join();
    if (sig !== ptSig) refreshExplore();
  });
  const fsCache = new Map();
  const nameZoom = () => (innerWidth < 600 ? 6.0 : 5.6);
  function renderExplore() {
    if (!ready()) return;
    const z = map.getZoom(), feats = { il: [], ilce: [], pt: [] }, keep = new Set(), showIl = z >= nameZoom();
    const paint = (kind, list) => {
      if (kind !== 'pt' && !map.getSource(kind)) return;
      list.forEach((p) => {
        const e = WX.mem.get(p.id); if (!e) return;
        const v = WX.at(e, S.t);
        if (kind !== 'pt') {
          const tv = v ? Math.round(v.temperature_2m * 2) / 2 : null, fk = kind + p.id;
          if (fsCache.get(fk) !== tv) { fsCache.set(fk, tv); map.setFeatureState({ source: kind, id: +p.id.slice(1) }, { t: tv }); }
        }
        if (!v) return;
        const w = U.wx(v.weather_code, U.isNight(p.lat, p.lon, S.t));
        const icon = `b|${w.e}|${U.deg(v.temperature_2m)}|${(kind === 'il' && !showIl ? '' : p.ad).replace(/\|/g, '/')}||`;
        keep.add(icon);
        feats[kind].push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id, icon, rank: 0 } });
      });
    };
    if (z < ZD) paint('il', visiblePlaces()); else paint('ilce', visiblePlaces());
    paint('pt', shownPts);
    map.getSource('wxil').setData({ type: 'FeatureCollection', features: feats.il });
    map.getSource('wxilce').setData({ type: 'FeatureCollection', features: feats.ilce });
    map.getSource('wxpt').setData({ type: 'FeatureCollection', features: feats.pt });
    if (S.route) S.route.rows && S.route.rows.forEach((r) => keep.add(r.icon));
    pruneBadges(keep);
    $('#tbLabel').textContent = T.full(S.t);
    $('#nowBtn').hidden = S.t === T.floorHour(T.now());
    renderTimeChip();
    if (S.sel) updateDetail();
  }
  let moveTm;
  map.on('moveend', () => { clearTimeout(moveTm); moveTm = setTimeout(refreshExplore, 300); });
  let lastSide = null;
  map.on('zoom', () => { const side = map.getZoom() >= ZD ? 2 : map.getZoom() >= nameZoom() ? 1 : 0; if (side !== lastSide) { lastSide = side; renderExplore(); } });

  /* Zaman */
  function buildDays() {
    const el = $('#days'); el.innerHTML = '';
    for (let d = 0; d < WX.DAYS; d++) {
      const t0 = today0() + d * 86400, b = document.createElement('button');
      const name = d === 0 ? L('Bugün') : d === 1 ? L('Yarın') : T.weekday(t0 + 43200);
      const top = document.createElement('small'), num = document.createElement('b');
      top.textContent = name.length > 6 ? T.weekday(t0 + 43200) : name; // "Tomorrow" dar düğmeye sığmaz: gün adı yazılır
      num.textContent = +T.toLocalInput(t0 + 43200).slice(8, 10);
      b.className = 'chip'; b.append(top, num); b.setAttribute('aria-label', name + ' ' + num.textContent);
      b.dataset.d = d; b.addEventListener('click', () => setT(t0 + T.hourOfDay(S.t) * 3600));
      el.appendChild(b);
    }
  }
  function setT(t) {
    const t0 = today0(), max = t0 + WX.DAYS * 86400 - 3600;
    S.t = Math.max(T.floorHour(T.now()), Math.min(max, t));
    const d = Math.floor((S.t - t0) / 86400);
    $$('#days .chip').forEach((b) => b.classList.toggle('on', +b.dataset.d === d));
    $('#hour').value = T.hourOfDay(S.t);
    renderExplore();
  }
  let hourRaf = 0;
  $('#hour').addEventListener('input', (e) => { const h = +e.target.value; cancelAnimationFrame(hourRaf); hourRaf = requestAnimationFrame(() => setT(today0() + Math.floor((S.t - today0()) / 86400) * 86400 + h * 3600)); });
  $('#nowBtn').addEventListener('click', () => setT(T.floorHour(T.now())));
  /* Haritadaki saat etiketi: seçili saati gösterir, ileri saatteyken vurgulanır; dokununca şimdiye döner */
  const CLOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.1.8-1.3-4.5-2.7z"/></svg>';
  function renderTimeChip() {
    const el = $('#timeChip'), now = S.t === T.floorHour(T.now());
    el.hidden = S.mode !== 'explore';
    const d = Math.floor((T.dayStart(S.t) - today0()) / 86400);
    const day = d === 0 ? L('Bugün') : d === 1 ? L('Yarın') : T.dayShort(S.t);
    el.innerHTML = CLOCK + '<span>' + (now ? L('Şimdi') + ' · ' + T.hm(S.t) : day + ' ' + T.hm(S.t)) + '</span>';
    el.classList.toggle('future', !now);
    el.setAttribute('aria-label', now ? L('Gösterilen saat: şimdi') : L('Gösterilen saat: {d} {t}. Şimdiye dönmek için dokun', { d: day, t: T.hm(S.t) }));
  }
  $('#timeChip').addEventListener('click', () => { if (S.t !== T.floorHour(T.now())) { stopPlay(); setT(T.floorHour(T.now())); } else setSheet('half'); });
  let playTm = null;
  const playIcon = (on) => ($('#play').innerHTML = on ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>');
  function stopPlay() { if (playTm) { clearTimeout(playTm); playTm = null; playIcon(false); $('#play').setAttribute('aria-label', L('Oynat')); } }
  function playStep() {
    const b = S.t; setT(S.t + 3600);
    if (S.t === b) return stopPlay();
    map.once('idle', () => { if (playTm) playTm = setTimeout(playStep, 350); }); // harita çizimini bitirmeden ilerleme
    map.triggerRepaint();
  }
  $('#play').addEventListener('click', () => {
    if (playTm) return stopPlay();
    playIcon(true); $('#play').setAttribute('aria-label', L('Durdur'));
    playTm = setTimeout(playStep, 0);
  });

  /* Detay */
  function selectOutline() {
    const p = S.sel;
    if (map.getLayer('sel-line')) map.setFilter('sel-line', ['==', ['id'], p && p.kind === 'ilce' ? +p.id.slice(1) : -1]);
    if (map.getLayer('sel-il-line')) map.setFilter('sel-il-line', ['==', ['id'], p && p.kind === 'il' ? +p.id.slice(1) : -1]);
  }
  async function select(p, open = true) {
    S.sel = p; S.selErr = null; selectOutline(); renderDetail();
    if (open && S.sheet === 'peek') setSheet('half');
    if (!WX.mem.has(p.id)) { try { await busy(WX.load([p])); } catch (e) { if (S.sel === p) S.selErr = e; } if (S.sel === p) renderDetail(); renderExplore(); banner(); }
  }
  function clearSel() { S.sel = null; selectOutline(); $('#selLine').hidden = true; $('#detail').innerHTML = `<p class="empty">${L('Bir il ya da ilçeye dokunun.')}</p>`; }
  function renderDetail(textOnly) {
    const p = S.sel, el = $('#detail'); if (!p) return;
    const e = WX.mem.get(p.id), v = WX.at(e, S.t), w = U.wx(v && v.weather_code, U.isNight(p.lat, p.lon, S.t)), rk = U.risk(v);
    const abroad = p.cc && p.cc !== 'TR';
    const sub = p.kind === 'il' ? (abroad ? `${L('Bölge')} · ${COUNTRY.name(p.cc)}` : L('İl merkezi')) : p.kind === 'ilce' && abroad ? `${p.il}, ${COUNTRY.name(p.cc)}` : `${p.il || ''}`;
    const ptz = WX.tzOf(p.id), tzNote = ptz && !T.sameZone(S.t, ptz) ? ` (${T.hm(S.t, ptz)} ${L('{c} saati', { c: T.zoneCity(ptz) })})` : '';
    const sl = $('#selLine'); sl.hidden = false;
    sl.innerHTML = `<span>${w.e}</span><b>${U.esc(p.ad)}</b><span>${v ? U.deg(v.temperature_2m) : '…'}</span>${v ? `<span class="rk" style="color:${rk.lvl === 1 ? 'var(--r1t)' : U.RISK_COLORS[rk.lvl]}">${U.RISK_SHAPES[rk.lvl]} ${U.RISK_LABELS[rk.lvl]}</span>` : e || S.selErr ? `<span class="rk muted">${L('Veri yok')}</span>` : ''}`;
    el.className = 'detail';
    el.innerHTML = `<h2>${U.esc(p.ad)}</h2><p class="sub">${U.esc(sub)} · ${U.esc(T.full(S.t))}${U.esc(tzNote)}</p>` + (v ? `
      <div class="now"><span class="emo">${w.e}</span><span class="t">${U.deg(v.temperature_2m)}</span>
        <span class="d">${U.esc(w.t)}<br>${L('Hissedilen')} ${U.deg(v.apparent_temperature)}</span></div>
      <p class="verdict" style="border-color:${U.RISK_COLORS[rk.lvl]}"><b>${U.RISK_SHAPES[rk.lvl]} ${L('Sürüş')}: ${U.RISK_LABELS[rk.lvl]}</b>${rk.reasons.length ? ' · ' + rk.reasons.map((r) => U.esc(r.why)).join(', ') : ''}</p>
      <div class="kv">
        <div><b>${pct(v.precipitation_probability)} · ${(v.precipitation || 0).toFixed(1)} mm</b><span>${L('Yağış olasılığı · miktar')}</span></div>
        <div><b>${Math.round(v.wind_speed_10m || 0)} / ${Math.round(v.wind_gusts_10m || 0)} ${L('km/sa')}</b><span>${L('Rüzgar / hamle')}</span></div>
        <div><b>${v.visibility == null ? '–' : v.visibility >= 10000 ? '10+ km' : (v.visibility / 1000).toFixed(1) + ' km'}</b><span>${L('Görüş')}</span></div>
        <div><b>${(v.snowfall || 0) > 0 ? (v.snowfall).toFixed(1) + ' cm' : L('Yok')}</b><span>${L('Kar / saat')}</span></div>
      </div>
      <div class="fig"><svg id="chart" role="img" aria-label="${L('7 günlük saatlik sıcaklık ve yağış grafiği')}"></svg></div>
      <p class="figcap">${L('Sıcaklık çizgisi, yağış çubukları. Dokunarak saati seç.')}</p>` : S.selErr && !e ? `<div class="errbox"><b>${L('Hava verisi şu an alınamadı')}</b><p>${U.esc(S.selErr.message || '')}</p><button type="button" class="btn" id="selRetry">${L('Tekrar dene')}</button></div>` : `<p class="empty">${e ? L('Bu saat için tahmin yok.') : L('Yükleniyor…')}</p>`) + `
      <div class="row-btns"><button class="btn" id="asFrom">${L('Buradan çık')}</button><button class="btn" id="asTo">${L('Buraya git')}</button></div>`;
    const rt = $('#selRetry'); if (rt) rt.onclick = () => select(p, false);
    $('#asFrom').onclick = () => { setEnd('from', p); setMode('route'); };
    $('#asTo').onclick = () => { setEnd('to', p); setMode('route'); };
    if (v && !textOnly) drawChart(e);
    detailKey = p.id + '|' + (e ? e.fetched : 0) + '|' + !!v;
  }
  let detailKey = '';
  /* Saat değişince yalnızca metinler ve grafik imleci güncellenir */
  function updateDetail() {
    const p = S.sel; if (!p) return;
    const e = WX.mem.get(p.id), v = WX.at(e, S.t);
    if (detailKey !== p.id + '|' + (e ? e.fetched : 0) + '|' + !!v || !v) return renderDetail();
    const keepChart = $('#detail .fig'); keepChart.remove();
    renderDetail(true);
    $('#detail .fig').replaceWith(keepChart);
    moveCursor(e);
  }
  function moveCursor(e) {
    const s = $('#chart'); if (!s || !s.__x) return;
    const si = (S.t - e.t0) / 3600, c = s.querySelector('#cur');
    if (c) c.setAttribute('transform', `translate(${s.__x(si) - s.__x(0)},0)`);
  }
  let chartRO = null;
  function drawChart(e) {
    const s = $('#chart'); if (!s) return;
    const draw = () => {
      const W = s.clientWidth, H = s.clientHeight; if (!W) return;
      const tt = e.v.temperature_2m, pr = e.v.precipitation, n = tt.length, m = { l: 30, r: 6, t: 8, b: 18 };
      const lo = Math.floor(Math.min(...tt) - 1), hi = Math.ceil(Math.max(...tt) + 1), pmax = Math.max(4, ...pr);
      const x = (i) => m.l + (i / (n - 1)) * (W - m.l - m.r), y = (v) => m.t + (1 - (v - lo) / (hi - lo)) * (H - m.t - m.b);
      const yb = (v) => (v / pmax) * (H - m.t - m.b) * 0.6;
      let g = '';
      for (let d = 0; d * 24 < n + 24; d++) {
        const i = (T.dayStart(e.t0 + d * 86400 + 43200) - e.t0) / 3600; if (i < 0 || i >= n) continue;
        g += `<line x1="${x(i)}" x2="${x(i)}" y1="${m.t}" y2="${H - m.b}" stroke="currentColor" stroke-opacity=".12"/>`;
        if (W > 330 || d % 2 === 0) g += `<text x="${x(i) + 3}" y="${H - 4}" font-size="11" fill="currentColor" fill-opacity=".6">${U.esc(T.weekday(e.t0 + i * 3600))}</text>`;
      }
      [lo, Math.round((lo + hi) / 2), hi].forEach((v) => { g += `<text x="2" y="${y(v) + 4}" font-size="11" fill="currentColor" fill-opacity=".6">${v}°</text>`; });
      if (lo < 0 && hi > 0) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(0)}" y2="${y(0)}" stroke="#2c4bb3" stroke-dasharray="3 3" stroke-opacity=".7"/>`;
      const bw = Math.max(1, (W - m.l - m.r) / n - 0.5);
      pr.forEach((v, i) => { if (v > 0) g += `<rect x="${x(i) - bw / 2}" y="${H - m.b - yb(v)}" width="${bw}" height="${yb(v)}" fill="#3d7fd9" fill-opacity=".7"/>`; });
      g += `<path d="${tt.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1)).join('')}" fill="none" stroke="#e2552b" stroke-width="2"/>`;
      const si = (S.t - e.t0) / 3600;
      g += `<g id="cur"><line x1="${x(0)}" x2="${x(0)}" y1="${m.t}" y2="${H - m.b}" stroke="#1652c0" stroke-width="2"/></g>`;
      s.innerHTML = g; s.__x = x; moveCursor(e);
      s.onclick = (ev) => {
        const r = s.getBoundingClientRect(), i = Math.round(((ev.clientX - r.left - m.l) / (W - m.l - m.r)) * (n - 1));
        if (i >= 0 && i < n) setT(e.t0 + i * 3600);
      };
    };
    if (chartRO) chartRO.disconnect();
    chartRO = new ResizeObserver(draw); chartRO.observe(s);
  }

  /* Harita dokunuşları (rozetler küçük: 10 px tolerans) */
  map.on('click', async (ev) => {
    if (S.picking) {
      const key = S.picking, d = await nameAt(ev.lngLat.lng, ev.lngLat.lat);
      setEnd(key, { id: 'pick', ad: d.ad, il: d.il, lon: ev.lngLat.lng, lat: ev.lngLat.lat, kind: 'pick', cc: d.cc });
      setPicking(null); setSheet('half'); return;
    }
    const box = [[ev.point.x - 10, ev.point.y - 10], [ev.point.x + 10, ev.point.y + 10]];
    if (S.mode === 'route') {
      const f = map.queryRenderedFeatures(box, { layers: ['r-pts', 'r-hl'] })[0];
      const alt = !f && map.queryRenderedFeatures(box, { layers: ['r-alt'] })[0];
      if (alt) { pickAlt(alt.properties.i); return; }
      if (f) { setHL(f.properties.i, true); if (S.sheet === 'peek') setSheet('half'); } else if (S.sheet !== 'peek') setSheet('peek');
      return;
    }
    const sym = map.queryRenderedFeatures(box, { layers: ['wx-il', 'wx-ilce', 'wx-pt'].filter((l) => map.getLayer(l)) })[0];
    const f = sym || map.queryRenderedFeatures(ev.point, { layers: ['il-fill', 'ilce-fill'].filter((l) => map.getLayer(l)) })[0];
    if (!f) { if (S.sheet !== 'peek') setSheet('peek'); return; }
    const p = places.get(f.properties.id) || ptPlaces.get(f.properties.id) || places.get((f.layer.id === 'il-fill' ? 'p' : 'd') + f.id);
    if (p) select(p);
  });

  /* ---------- Konum ---------- */
  async function myLocation() {
    const btn = $('#locBtn'); btn.classList.add('busy');
    try {
      const pos = await N.locate();
      const d = await nameAt(pos.lon, pos.lat);
      detected(d.cc);
      return { pos, d, place: ilceByName.get(d.il + '|' + d.ad) };
    } finally { btn.classList.remove('busy'); }
  }
  /** Bir koordinatın adı: paketli ülkede ilçe/il, değilse en yakın yerleşim, o da yoksa ülke adı */
  async function nameAt(lon, lat) {
    await COUNTRY.loadWorld().catch(() => {});
    const cc = COUNTRY.at(lon, lat);
    if (cc === 'TR' || !cc) await loadIlce().catch(() => {});
    if (cc) await ensurePack(cc);
    const d = ROUTE.whereIs(lon, lat);
    if (d) return d;
    const n = nearestSettlement(lon, lat, 25);
    return { ad: n ? n.ad : cc ? COUNTRY.name(cc) : L('Seçilen nokta'), il: cc ? COUNTRY.name(cc) : '', cc };
  }
  $('#locBtn').addEventListener('click', async () => {
    try {
      const { pos, d, place } = await myLocation();
      if (S.mode === 'route') { setEnd('from', { id: 'gps', ad: L('Konumum'), il: `${d.ad}, ${d.il}`, lon: pos.lon, lat: pos.lat, kind: 'gps' }); setSheet('half'); return; }
      map.flyTo({ center: [pos.lon, pos.lat], zoom: Math.max(map.getZoom(), ZD + 0.6), duration: 900 });
      if (place) select(place, false);
    } catch (e) { toast(e.denied ? L('Konum izni verilmedi. Ayarlardan izin verebilirsiniz.') : L('Konum alınamadı.'), { err: !e.denied }); }
  });

  /* ---------- Mod ---------- */
  function setMode(m) {
    if (S.mode === m) return;
    S.mode = m; stopPlay(); setPicking(null);
    $$('.seg button').forEach((b) => b.setAttribute('aria-selected', b.dataset.mode === m));
    $('#m-explore').hidden = m !== 'explore'; $('#m-route').hidden = m !== 'route';
    applyMode(); renderLegend(); renderTimeChip();
    if (m === 'explore') { refreshExplore(); setSheet(S.sel ? 'half' : 'peek'); }
    else { renderRoutePeek(); setSheet(S.route ? 'peek' : 'half'); if (S.route) fitRoute(); }
  }
  function applyMode() {
    if (!ready()) return;
    const ex = S.mode === 'explore';
    const vis = (ids, on) => ids.forEach((id) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    vis(['il-fill', 'ilce-fill', 'wx-il', 'wx-ilce', 'sel-line', 'sel-il-line'], ex);
    vis(['r-alt', 'r-case', 'r-line', 'r-dash', 'r-hl', 'r-pts', 'ends'], !ex);
  }
  $$('.seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  /* ---------- Yağmur radarı (RainViewer, son 2 saat; ücretsiz API: en son kare, yakınlaştırma 7'ye kadar) ---------- */
  const RAD = { on: false, frame: null, host: null, tm: null };
  async function radarFrame() {
    const r = await fetch('https://api.rainviewer.com/public/weather-maps.json', { cache: 'no-store' });
    if (!r.ok) throw new Error('Radar ' + r.status);
    const j = await r.json(), past = j && j.radar && j.radar.past;
    if (!past || !past.length || !/^https:\/\/[a-z0-9.-]+$/i.test(j.host || '')) throw new Error(L('Radar verisi yok'));
    return { host: j.host, f: past[past.length - 1] };
  }
  function addRadar() {
    if (!ready() || !RAD.frame) return;
    if (map.getLayer('radar')) map.removeLayer('radar');
    if (map.getSource('radar')) map.removeSource('radar');
    // 2: Universal Blue (ücretsiz API'de kalan tek renk düzeni), 1_1: yumuşatılmış, kar ayrı renkte
    map.addSource('radar', { type: 'raster', tiles: [`${RAD.host}${RAD.frame.path}/256/{z}/{x}/{y}/2/1_1.png`], tileSize: 256, maxzoom: 7, attribution: 'Radar: RainViewer' });
    map.addLayer({ id: 'radar', type: 'raster', source: 'radar', paint: { 'raster-opacity': 0.7, 'raster-fade-duration': 0 } }, map.getLayer('r-alt') ? 'r-alt' : firstSym);
  }
  async function refreshRadar() {
    try { const x = await radarFrame(); RAD.host = x.host; RAD.frame = x.f; addRadar(); renderRadChip(); }
    catch (e) { if (RAD.on) toast(L('Radar şu an alınamadı.')); }
  }
  function renderRadChip() {
    const b = $('#radChip'); b.setAttribute('aria-pressed', RAD.on);
    b.innerHTML = RAD.on && RAD.frame ? `Radar<small>${T.hm(RAD.frame.time)}</small>` : 'Radar';
  }
  function setRadar(on) {
    RAD.on = on; clearInterval(RAD.tm); renderRadChip();
    if (on) { refreshRadar(); RAD.tm = setInterval(refreshRadar, 10 * 60 * 1000); }
    else if (ready()) { if (map.getLayer('radar')) map.removeLayer('radar'); if (map.getSource('radar')) map.removeSource('radar'); }
  }
  $('#radChip').addEventListener('click', () => setRadar(!RAD.on));

  /* ---------- Canlı trafik (TomTom, isteğe bağlı) ---------- */
  const liveOn = () => !!(SET.live && SET.ttKey);
  function applyFlow() {
    if (!ready()) return;
    if (map.getLayer('flow')) map.removeLayer('flow');
    if (map.getSource('flow')) map.removeSource('flow');
    if (!liveOn()) return;
    map.addSource('flow', { type: 'vector', tiles: [TRAFFIC.tiles(SET.ttKey)], minzoom: 7, maxzoom: 14, attribution: 'Trafik: © TomTom' });
    // traffic_level: 1 = boş yol; yalnız yavaşlayan ve kapalı yollar çizilir (risk renkleriyle karışmasın)
    map.addLayer({ id: 'flow', type: 'line', source: 'flow', 'source-layer': 'Traffic flow', minzoom: 7,
      filter: ['any', ['has', 'road_closure'], ['<', ['coalesce', ['get', 'traffic_level'], 1], 0.8]], layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['has', 'road_closure'], '#5b2a86', ['step', ['coalesce', ['get', 'traffic_level'], 1], '#a3123a', 0.35, '#e0403a', 0.6, '#f08a24']],
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 1.5, 12, 3.5, 16, 6] } }, map.getLayer('r-alt') ? 'r-alt' : firstSym);
  }
  /** Güzergah için sürüş payı: canlı trafik geldiyse ondan, yoksa Ayarlar'daki sabit pay */
  const routeOpt = (a) => ({ rest: SET.rest, traffic: liveOn() && a && a.live ? a.live.pct : SET.traffic });
  /** Trafik sürelerini arka planda alır, gelince rotayı yeniden çizer. Karşılaştırma adil olsun diye ya tüm güzergahlar ya hiçbiri. */
  async function loadLive(R) {
    if (!liveOn()) return;
    const soon = S.dep <= T.now() + 300, k = SET.ttKey + '|' + (soon ? 'now' + Math.floor(T.now() / 600) : S.dep);
    if (R.liveKey === k) return;
    R.liveKey = k; R.liveErr = null;
    const alts = R.alts || [R.s];
    let vals = null, err = null;
    try { vals = await Promise.all(alts.map((a) => TRAFFIC.route(SET.ttKey, a.coords, soon ? 0 : S.dep))); } catch (e) { err = e; }
    if (S.route !== R || R.liveKey !== k) return;
    alts.forEach((a, i) => { a.live = vals ? vals[i] : null; });
    R.liveErr = err; renderRoute();
  }
  const liveErrTxt = (e) => (e.code === 401 || e.code === 403 ? L('TomTom anahtarı kabul edilmedi. Ayarlardan kontrol et.')
    : e.code === 429 ? L('TomTom ücretsiz kullanım sınırı doldu.') : L('Canlı trafik şu an alınamadı.'));
  function liveBox() {
    const R = S.route; if (!SET.live) return '';
    if (!SET.ttKey) return `<p class="note livebox">🚦 ${L('Canlı trafik için Ayarlar\'a TomTom anahtarını gir.')}</p>`;
    if (R.liveErr) return `<p class="note livebox">🚦 ${liveErrTxt(R.liveErr)}${SET.traffic ? '' : ' ' + L('Süreler trafiksiz tahmindir.')}</p>`;
    if (!R.s.live) return `<p class="note livebox">🚦 ${L('Trafik alınıyor…')}</p>`;
    const m = Math.round(R.s.duration * R.s.live.pct / 6000), gap = R.s.pts.some((p) => TRAFFIC.NO_DATA.includes(p.cc));
    return `<p class="note livebox">🚦 ${m >= 1 ? L('Trafik süreye <b>+{d}</b> ekliyor.', { d: durTxt(m) }) : L('Trafik kaynaklı gecikme görünmüyor.')}${gap ? ' ' + L('Gürcistan için trafik verisi yok.') : ''} <span class="muted">© TomTom</span></p>`;
  }

  /* Lejant */
  function renderLegend() {
    $('#legBar').style.background = S.mode === 'explore' ? 'linear-gradient(90deg,#2c4bb3,#7fb3e6 25%,#cfe6a0 50%,#f6c453 75%,#e2552b)' : `linear-gradient(90deg,${U.RISK_COLORS.map((c, i) => `${c} ${i * 25}% ${i * 25 + 25}%`).join()})`;
    $('#legChip').setAttribute('aria-label', S.mode === 'explore' ? L('Renkler: sıcaklık') : L('Renkler: sürüş riski'));
    $('#legend').innerHTML = S.mode === 'explore'
      ? `<b>${L('Sıcaklık')}</b>` + '<i class="ramp"></i><span class="lr"><span>−10°</span><span>0°</span><span>10°</span><span>20°</span><span>30°+</span></span>'
      : `<b>${L('Sürüş riski')}</b><div class="rk">` + U.RISK_LABELS.map((l, i) => `<i class="sw" style="background:${U.RISK_COLORS[i]}"></i><span>${U.RISK_SHAPES[i]} ${l}</span>`).join('') + '</div><p class="muted" style="margin:6px 0 0">' + L('Kesik çizgi: tehlikeli bölüm') + '</p>';
  }
  $('#legChip').addEventListener('click', () => { const l = $('#legend'); l.hidden = !l.hidden; $('#legChip').setAttribute('aria-expanded', !l.hidden); });

  /* ---------- Rota formu ---------- */
  // Duraklar: S.from, S.via[0..], S.to. Anahtarlar: 'from', 'to', 'v0', 'v1', ...
  const MAX_VIA = 8;
  const labelOf = (p) => (p.kind === 'il' ? p.ad : p.kind === 'gps' ? `${L('Konumum')} (${p.il})` : p.il ? `${p.ad}, ${p.il}` : p.ad);
  const shortOf = (p) => (p.kind === 'gps' ? L('Konumum') : p.ad);
  const inputOf = (key) => $(key[0] === 'v' ? '#via-' + key.slice(1) : '#' + key);
  const getStop = (key) => (key[0] === 'v' ? S.via[+key.slice(1)] : S[key]);
  function putStop(key, p) { if (key[0] === 'v') S.via[+key.slice(1)] = p; else S[key] = p; }
  function setEnd(key, p) { putStop(key, p); const inp = inputOf(key); if (inp) inp.value = p ? labelOf(p) : ''; drawEnds(); }
  function drawEnds() {
    if (!ready()) return;
    const f = [], pt = (p, c, r) => f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { c, r } });
    S.via.forEach((p) => p && pt(p, '#7b3fe4', 6));
    if (S.from) pt(S.from, '#14181c', 8);
    if (S.to) pt(S.to, '#1652c0', 8);
    map.getSource('ends').setData({ type: 'FeatureCollection', features: f });
  }
  function search(q) {
    const k = U.norm(q.trim()); if (!k) return [];
    const a = [], b = [];
    for (const s of searchIdx) { if (s.k.startsWith(k) || (s.k3 && s.k3.startsWith(k))) a.push(s.p); else if (s.k2.includes(k)) b.push(s.p); }
    const ord = (x, y) => (x.kind === y.kind ? x.ad.localeCompare(y.ad, I18N.en ? 'en' : 'tr') : x.kind === 'il' ? -1 : 1);
    return a.sort(ord).concat(b.sort(ord)).slice(0, 8);
  }
  /* Çevrimiçi arama (paketsiz ülkeler için): Open-Meteo geocoding, yalnızca yerel sonuç azken ve gecikmeli */
  const geoCache = new Map();
  async function geoSearch(q) {
    const k = U.norm(q.trim()); if (k.length < 3 || navigator.onLine === false || DEMO) return [];
    if (geoCache.has(k)) return geoCache.get(k);
    try {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=' + (I18N.en ? 'en' : 'tr') + '&format=json&name=' + encodeURIComponent(q.trim()));
      if (!r.ok) return [];
      const j = await r.json();
      const out = (j.results || []).filter((x) => isFinite(x.latitude) && isFinite(x.longitude)).map((x) => ({
        id: 'g' + x.id, ad: String(x.name || '').slice(0, 60), il: [x.admin1, x.country].filter(Boolean).join(', ').slice(0, 80),
        lon: +(+x.longitude).toFixed(4), lat: +(+x.latitude).toFixed(4), kind: 'geo', cc: x.country_code || null }));
      geoCache.set(k, out); return out;
    } catch (e) { return []; }
  }
  const GPS_ITEM = { id: 'gps?', ad: '📍 Konumum', il: 'GPS', kind: 'gpsq' };
  const sugg = {};
  const kindLabel = (p) => (p.kind === 'il' ? (p.cc && p.cc !== 'TR' ? COUNTRY.name(p.cc) : L('İl')) : p.il || '');
  /** Bir arama kutusuna öneri listesi bağlar */
  function bindAc(inp, key) {
    const ul = inp.parentElement.querySelector('.sugg');
    let items = [], cur = -1, geoTm = 0;
    const render = () => { ul.innerHTML = items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === cur}">${U.esc(p.ad)} <small>${U.esc(kindLabel(p))}</small></li>`).join(''); };
    const close = () => { items = []; clearTimeout(geoTm); render(); };
    sugg[key] = { close, open: () => items.length > 0 };
    const choose = async (i) => {
      const p = items[i]; close(); if (!p) return;
      if (p.kind === 'gpsq') {
        try { const { pos, d } = await myLocation(); setEnd(key, { id: 'gps', ad: L('Konumum'), il: d.il ? `${d.ad}, ${d.il}` : d.ad, lon: pos.lon, lat: pos.lat, kind: 'gps', cc: d.cc }); }
        catch (e) { toast(e.denied ? L('Konum izni verilmedi.') : L('Konum alınamadı.')); }
      } else setEnd(key, p);
      inp.blur();
    };
    inp.addEventListener('focus', () => { if (S.sheet !== 'full') setSheet('full'); loadAllPacks(); if (!inp.value) { items = [GPS_ITEM]; cur = -1; render(); } });
    inp.addEventListener('input', () => {
      putStop(key, null); const q = inp.value;
      items = search(q); if (!q) items = [GPS_ITEM]; cur = items.length ? 0 : -1; render();
      clearTimeout(geoTm);
      if (q && items.length < 3) geoTm = setTimeout(async () => {
        const g = await geoSearch(q);
        if (inp.value !== q || !g.length) return;
        const have = new Set(items.map((x) => U.norm(x.ad)));
        items = items.concat(g.filter((x) => !have.has(U.norm(x.ad)) || x.cc !== 'TR')).slice(0, 8); if (cur < 0) cur = 0; render();
      }, 450);
    });
    inp.addEventListener('keydown', (e) => {
      if (!items.length) return;
      if (e.key === 'ArrowDown') { cur = (cur + 1) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { cur = (cur - 1 + items.length) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'Enter') { choose(Math.max(0, cur)); e.preventDefault(); }
      else if (e.key === 'Escape') close();
    });
    inp.addEventListener('blur', () => setTimeout(close, 180));
    ul.addEventListener('pointerdown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); choose(+li.dataset.i); } });
  }
  bindAc($('#from'), 'from'); bindAc($('#to'), 'to');
  let allPacksP = null;
  const loadAllPacks = () => allPacksP || (allPacksP = Promise.all(Object.keys(COUNTRY.PACKED).map(ensurePack)));

  /* Ara duraklar (Google Haritalar gibi): ekle, sil; tüm noktalar sürükleyerek sıralanır */
  const GRIP = $('.ends .grip').innerHTML;
  const PIN = '<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>';
  function renderVias() {
    const el = $('#vias');
    Object.keys(sugg).forEach((k) => { if (k[0] === 'v') delete sugg[k]; });
    el.innerHTML = S.via.map((p, i) => `<div class="ac via"><button type="button" class="grip" aria-label="${L('{n}. durağı sürükleyerek taşı', { n: i + 1 })}">${GRIP}</button><span class="dot v">${i + 1}</span><input id="via-${i}" placeholder="${L('{n}. durak', { n: i + 1 })}" aria-label="${L('{n}. ara durak', { n: i + 1 })}"><button type="button" class="pick" data-pick="v${i}" aria-label="${L('{n}. durağı haritadan seç', { n: i + 1 })}">${PIN}</button><button type="button" class="vbtn" data-rm="${i}" aria-label="${L('{n}. durağı kaldır', { n: i + 1 })}">✕</button><ul class="sugg" role="listbox"></ul></div>`).join('');
    S.via.forEach((p, i) => { const inp = $('#via-' + i); inp.value = p ? labelOf(p) : ''; bindAc(inp, 'v' + i); });
    el.querySelectorAll('.pick').forEach(bindPick);
    el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { S.via.splice(+b.dataset.rm, 1); renderVias(); drawEnds(); }));
    $('#addVia').hidden = S.via.length >= MAX_VIA;
    $('#addVia').textContent = S.via.length ? L('＋ Durak ekle') : L('＋ Ara durak ekle');
  }
  $('#addVia').addEventListener('click', () => { if (S.via.length >= MAX_VIA) return; S.via.push(null); renderVias(); $('#via-' + (S.via.length - 1)).focus(); });
  $('#swap').addEventListener('click', () => {
    const a = S.from, b = S.to; S.via.reverse(); S.from = S.to = null; $('#from').value = $('#to').value = '';
    if (b) setEnd('from', b); if (a) setEnd('to', a); renderVias(); drawEnds();
    if (S.route && a && b) computeRoute();
  });
  /* Sıralama: başlangıç, ara duraklar ve varış tek liste gibi sürükle-bırak (ya da tutamakta ↑/↓) ile yer değiştirir */
  const stopKeys = () => ['from', ...S.via.map((_, i) => 'v' + i), 'to'];
  const stopRows = () => [...$('.ends').querySelectorAll('.ac')];
  function moveStop(i, j) {
    const items = stopKeys().map((k) => ({ p: getStop(k), t: inputOf(k).value }));
    if (i === j || !items[i] || !items[j]) return;
    items.splice(j, 0, items.splice(i, 1)[0]);
    S.from = items[0].p; S.to = items[items.length - 1].p; S.via = items.slice(1, -1).map((x) => x.p);
    setPicking(null); renderVias();
    stopKeys().forEach((k, m) => { inputOf(k).value = items[m].t; });
    drawEnds();
  }
  $('.ends').addEventListener('pointerdown', (e) => {
    const g = e.target.closest('.grip'); if (!g || e.button > 0) return;
    const rs = stopRows(), from = rs.indexOf(g.closest('.ac')); if (from < 0) return;
    e.preventDefault(); g.setPointerCapture(e.pointerId);
    const box = rs.map((r) => r.getBoundingClientRect()), step = box[1].top - box[0].top, y0 = e.clientY, row = rs[from];
    let to = from;
    $('.ends').classList.add('sorting'); row.classList.add('dragging');
    const move = (ev) => {
      const dy = ev.clientY - y0, c = box[from].top + box[from].height / 2 + dy;
      row.style.transform = `translateY(${dy}px)`;
      to = box.filter((r, k) => k !== from && c > r.top + r.height / 2).length;
      rs.forEach((r, k) => { if (k === from) return; const s = from < to && k > from && k <= to ? -step : from > to && k >= to && k < from ? step : 0; r.style.transform = s ? `translateY(${s}px)` : ''; });
    };
    const end = (ev) => {
      g.removeEventListener('pointermove', move); g.removeEventListener('pointerup', end); g.removeEventListener('pointercancel', end);
      $('.ends').classList.remove('sorting'); row.classList.remove('dragging'); rs.forEach((r) => { r.style.transform = ''; });
      if (ev.type === 'pointerup' && to !== from) moveStop(from, to);
    };
    g.addEventListener('pointermove', move); g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  });
  $('.ends').addEventListener('keydown', (e) => {
    const g = e.target.closest('.grip'), d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0; if (!g || !d) return;
    const i = stopRows().indexOf(g.closest('.ac')), j = i + d; e.preventDefault();
    if (j < 0 || j >= stopRows().length) return;
    moveStop(i, j); stopRows()[j].querySelector('.grip').focus();
  });
  function setPicking(key) {
    S.picking = key;
    $$('.pick').forEach((b) => b.classList.toggle('on', b.dataset.pick === key));
    $('#pickhint').hidden = !key;
    $('#pickhint').textContent = key === 'from' ? L('Başlangıç için haritaya dokunun') : key === 'to' ? L('Varış için haritaya dokunun') : key ? L('{n}. durak için haritaya dokunun', { n: +key.slice(1) + 1 }) : '';
    if (key) setSheet('peek');
  }
  const bindPick = (b) => b.addEventListener('click', () => setPicking(S.picking === b.dataset.pick ? null : b.dataset.pick));
  $$('.ends > .ac .pick').forEach(bindPick);

  /* Kalkış */
  function setDep(t, key) {
    S.dep = t; S.depKey = key || null; if (S.route) S.route.pause = null;
    $('#dep').value = T.toLocalInput(t);
    syncDep();
    if (S.route) renderRoute();
  }
  /** Kalkış düğmelerini ve "Yoldayım" durumunu ekrana yansıtır ("Yoldayım" yalnız rota sonucu varken görünür) */
  function syncDep() {
    const trip = !!S.route && TRIP.on, key = trip ? 'trip' : S.depKey;
    $$('#depChips .chip').forEach((b) => b.classList.toggle('on', b.dataset.dep === key || (b.id === 'depCustom' && !key)));
    $('#depCustom').firstChild.textContent = key ? L('Özel…') : T.full(S.dep);
    $('#tripChip').hidden = !S.route;
    $('#tripHint').hidden = !S.route || trip;
    $('#tripInfo').hidden = !trip;
    $('#tripInfo').innerHTML = trip && S.route.rows ? tripInfo() : '';
  }
  /** Kullanıcı bir kalkış zamanı seçti: "Yoldayım" açıksa kapanır */
  function pickDep(t, key) { if (TRIP.on) stopTrip(); setDep(t, key); }
  $$('#depChips button').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.dep, now = Math.ceil(T.now() / 900) * 900;
    if (k === 'trip') { if (!TRIP.on) startTrip(); return; }
    pickDep(k === 'tom7' ? today0() + 86400 + 7 * 3600 : now + +k * 3600, k);
  }));
  $('#dep').addEventListener('change', (e) => { const t = T.fromLocalInput(e.target.value); if (t) pickDep(t, null); });

  /* Son rotalar (durak nesneleriyle saklanır; eski {a, b} kayıtları da okunur) */
  const slim = (p) => ({ id: p.id, ad: p.ad, il: p.il, lon: p.lon, lat: p.lat, kind: p.kind, cc: p.cc || null });
  const recentList = () => N.store.get('recent', []).map((x) => (x.stops ? x.stops : x.a && places.has(x.a) && places.has(x.b) ? [places.get(x.a), places.get(x.b)] : null))
    .filter((st) => st && st.length >= 2 && st.every((p) => p && isFinite(p.lon) && isFinite(p.lat)));
  const routeKey = (st) => st.map((p) => p.id + '@' + (+p.lat).toFixed(3) + ',' + (+p.lon).toFixed(3)).join('>');
  function renderRecent() {
    const r = recentList();
    $('#recent').innerHTML = r.length ? L('Son rotalar:') + ' ' + r.map((st, i) => `<button type="button" class="chip" data-i="${i}">${U.esc(shortOf(st[0]))} → ${st.length > 2 ? `(${L('{n} durak', { n: st.length - 2 })}) → ` : ''}${U.esc(shortOf(st[st.length - 1]))}</button>`).join('') : '';
    $$('#recent .chip').forEach((b) => b.addEventListener('click', () => {
      loadStops(r[+b.dataset.i]);
    }));
  }
  function remember(stops) {
    if (stops.some((p) => p.kind === 'gps')) return; // konum her seferinde değişir
    const st = stops.map(slim), k = routeKey(st);
    const r = recentList().filter((x) => routeKey(x) !== k).map((x) => ({ stops: x.map(slim) }));
    r.unshift({ stops: st }); N.store.set('recent', r.slice(0, 4)); renderRecent();
  }

  /* Kayıtlı rotalar: adlandırılmış, sabit liste (en fazla 12) */
  const savedList = () => N.store.get('saved', []).filter((x) => x && x.name && Array.isArray(x.stops) && x.stops.length >= 2 && x.stops.every((p) => p && isFinite(p.lon) && isFinite(p.lat)));
  const savedOf = (stops) => { const k = routeKey(stops); return savedList().find((x) => routeKey(x.stops) === k) || null; };
  function loadStops(st) { S.via = st.slice(1, -1); renderVias(); setEnd('from', st[0]); setEnd('to', st[st.length - 1]); computeRoute(); }
  function renderSaved() {
    const r = savedList();
    $('#saved').innerHTML = r.length ? L('Kayıtlı:') + ' ' + r.map((x, i) => `<button type="button" class="chip" data-i="${i}">★ ${U.esc(x.name)}</button>`).join('') : '';
    $$('#saved .chip').forEach((b) => b.addEventListener('click', () => loadStops(r[+b.dataset.i].stops)));
  }
  function saveRoute(stops, name) {
    const k = routeKey(stops), old = savedList().find((x) => routeKey(x.stops) === k), r = savedList().filter((x) => x !== old);
    if (name) r.unshift(Object.assign({}, old || {}, { name: name.slice(0, 40), stops: stops.map(slim) }));
    N.store.set('saved', r.slice(0, 12)); renderSaved();
    if (old && old.remind) scheduleReminders(true);
  }
  function saveBar() {
    const R = S.route, sv = R && savedOf(R.stops);
    return `<div class="savebar" id="saveBar">
      <div class="saveform" id="saveForm" hidden><input id="saveName" maxlength="40" placeholder="${L('Ad (ör. Ev → İş)')}" aria-label="${L('Rota adı')}" value="${sv ? U.esc(sv.name) : ''}">
      <button type="button" class="btn pri" id="saveOk">${L('Kaydet')}</button>${sv ? `<button type="button" class="btn" id="saveDel">${L('Sil')}</button>` : ''}</div>
      ${sv && N.notify.ok ? remindBar(sv) : ''}</div>`;
  }
  function bindSaveBar() {
    const R = S.route; if (!$('#saveBtn')) return;
    const def = `${shortOf(R.stops[0])} → ${shortOf(R.stops[R.stops.length - 1])}`;
    $('#saveBtn').onclick = () => { const f = $('#saveForm'); f.hidden = !f.hidden; if (!f.hidden) { const i = $('#saveName'); if (!i.value) i.value = def; i.focus(); i.select(); } };
    const ok = () => { saveRoute(R.stops, $('#saveName').value.trim() || def); renderRouteHead(); toast(L('Rota kaydedildi')); };
    $('#saveOk').onclick = ok;
    $('#saveName').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } };
    const del = $('#saveDel'); if (del) del.onclick = () => { saveRoute(R.stops, null); scheduleReminders(true); renderRouteHead(); toast(L('Kayıtlı rota silindi')); };
    bindRemindBar();
  }

  /* ---------- Hatırlatıcı: kayıtlı rota için her gün kalkıştan 30 dk önce hava bildirimi (Android) ---------- */
  // Bildirim metni önceden hesaplanır (7 günlük tahminle) ve uygulama her açıldığında güncellenir.
  const remSample = (s) => s.pts.map((p) => ({ wid: p.wid, lat: +p.lat.toFixed(4), lon: +p.lon.toFixed(4), sec: Math.round(p.sec), km: Math.round(p.km), ad: p.ad, il: p.il, elev: p.elev == null ? null : Math.round(p.elev), brg: p.brg == null ? null : Math.round(p.brg) }));
  function remindBar(sv) {
    const on = !!sv.remind, hm = on ? sv.remind.hm : T.toLocalInput(S.dep).slice(11, 16);
    return `<div class="remind"><button type="button" class="chip${on ? ' on' : ''}" id="remBtn">🔔 ${on ? U.esc(L('Her gün {t} kalkış', { t: sv.remind.hm })) : L('Hatırlatıcı')}</button>
      <div class="saveform" id="remForm" hidden><label class="muted" for="remTime">${L('Kalkış saati')}</label><input id="remTime" type="time" value="${U.esc(hm)}">
      <button type="button" class="btn pri" id="remOk">${L('Kur')}</button>${on ? `<button type="button" class="btn" id="remOff">${L('Kapat')}</button>` : ''}
      <p class="muted cnote">${L('Her gün kalkıştan 30 dk önce yol boyunca beklenen hava riskini bildirir. Bildirim metni uygulamayı her açtığında güncellenir.')}</p></div></div>`;
  }
  function setRemind(stops, remind) {
    const R0 = S.route, k = routeKey(stops), list = savedList();
    const sv = list.find((x) => routeKey(x.stops) === k); if (!sv) return;
    sv.remind = remind; sv.smp = remind && R0 && routeKey(R0.stops) === k ? remSample(R0.s) : remind ? sv.smp : null;
    N.store.set('saved', list); scheduleReminders(true);
  }
  function bindRemindBar() {
    const b = $('#remBtn'); if (!b) return;
    const R0 = S.route;
    b.onclick = () => { const f = $('#remForm'); f.hidden = !f.hidden; };
    $('#remOk').onclick = async () => {
      const hm = $('#remTime').value; if (!/^\d{2}:\d{2}$/.test(hm)) return;
      if (!(await N.notify.perm(true))) { toast(L('Bildirim izni verilmedi. Ayarlardan izin verebilirsiniz.'), { err: true }); return; }
      setRemind(R0.stops, { hm }); renderRouteHead(); toast(L('Hatırlatıcı kuruldu: her gün {t}', { t: hm }));
    };
    const off = $('#remOff'); if (off) off.onclick = () => { setRemind(R0.stops, null); renderRouteHead(); toast(L('Hatırlatıcı kapatıldı')); };
  }
  let remAt = 0, remBusy = false;
  async function scheduleReminders(force) {
    if (!N.notify.ok || remBusy || (!force && Date.now() - remAt < 3 * 3600 * 1000)) return;
    remBusy = true; remAt = Date.now();
    try {
      const list = savedList().filter((x) => x.remind && x.smp && x.smp.length > 1);
      await N.notify.cancel(N.store.get('remIds', []));
      if (!list.length) { N.store.set('remIds', []); return; }
      if (!(await N.notify.perm(false))) return;
      const pts = new Map(); list.forEach((x) => x.smp.forEach((p) => pts.set(p.wid, { id: p.wid, lat: p.lat, lon: p.lon })));
      const wx = await WX.load([...pts.values()]).catch(() => null); if (!wx) return;
      const now = T.now(), out = [], opt = { rest: SET.rest, traffic: SET.traffic };
      list.forEach((x, k) => {
        const [h, m] = x.remind.hm.split(':').map(Number), s0 = { pts: x.smp };
        for (let d = 0; d < 7; d++) {
          const dep = today0() + d * 86400 + h * 3600 + m * 60, at = dep - 1800;
          if (at < now + 60) continue;
          const rows = ROUTE.evaluate(s0, wx, dep, opt); if (rows.filter((r) => !r.v).length > rows.length / 3) break;
          const sc = ROUTE.score(rows), w = ROUTE.warnings(rows)[0], last = rows[rows.length - 1];
          const body = (w ? `${U.RISK_SHAPES[w.lvl]} ${w.why}, ${w.from} ${hmDay(w.t0, w.tz, dep)}` : noRisk(rows, true))
            + ` · ${L('varış {t}', { t: hmDay(last.eta, last.tz, dep) })}`;
          out.push({ id: 7000 + k * 10 + d, at, title: `${x.name} · ${L('{t} kalkış', { t: x.remind.hm })}${sc.worst >= 2 ? ' ' + U.RISK_SHAPES[sc.worst] : ''}`, body });
        }
      });
      await N.notify.schedule(out);
      N.store.set('remIds', out.map((n) => n.id));
    } catch (e) { console.debug('hatırlatıcı', e); }
    finally { remBusy = false; }
  }

  /* ---------- Ana ekran widget'ı (Android): son hesaplanan rotanın özeti ---------- */
  let widgetSig = '';
  function pushWidget() {
    const R0 = S.route; if (!R0 || !R0.rows || !N.isNative) return;
    const rows = R0.rows, last = rows[rows.length - 1], w = R0.warns[0];
    const d = { title: `${shortOf(R0.stops[0])} → ${shortOf(R0.stops[R0.stops.length - 1])}`,
      line: `${T.weekday(rows[0].eta)} ${T.hm(rows[0].eta, rows[0].tz)} → ${dayDiff(last.eta, last.tz, rows[0].eta, rows[0].tz) ? T.weekday(last.eta, last.tz) + ' ' : ''}${T.hm(last.eta, last.tz)} · ${Math.round(R0.s.total / 1000)} km`,
      risk: w ? `${U.RISK_SHAPES[w.lvl]} ${w.why}, ${w.from} ${T.hm(w.t0, w.tz)}` : noRisk(rows),
      color: !w && R0.sc.missing ? NA : U.RISK_COLORS[R0.sc.worst] };
    const sig = JSON.stringify(d); if (sig === widgetSig) return; widgetSig = sig;
    N.widget(Object.assign(d, { updated: L('Güncellendi {t}', { t: T.hm(T.now()) }) }));
  }

  $('#routeForm').addEventListener('submit', (e) => { e.preventDefault(); computeRoute(); });
  async function computeRoute() {
    // yazılmış ama listeden seçilmemiş kutular: ilk yerel sonucu kullan; boş ara duraklar atlanır
    ['from', 'to', ...S.via.map((_, i) => 'v' + i)].forEach((k) => { if (!getStop(k)) { const inp = inputOf(k), r = inp && inp.value.trim() ? search(inp.value) : []; if (r[0]) setEnd(k, r[0]); } });
    const unresolved = S.via.some((p, i) => !p && $('#via-' + i) && $('#via-' + i).value.trim());
    if (!S.from || !S.to) { toast(L('Başlangıç ve varış seçin.')); return; }
    if (unresolved) { toast(L('Bir ara durak bulunamadı. Listeden seçin ya da kaldırın.')); return; }
    S.via = S.via.filter(Boolean); renderVias();
    const vias = S.via.slice(), stops = [S.from, ...vias, S.to];
    routeError(null);
    const go = $('#go'); go.disabled = true; go.textContent = L('Rota hesaplanıyor…');
    try {
      await Promise.all([loadIlce().catch(() => {}), COUNTRY.loadWorld().catch(() => {})]);
      const routes = await busy(ROUTE.getRoutes(stops));
      const alts = routes.map((r) => ROUTE.sample(r, SET.km)), all = alts.flatMap((s) => s.pts);
      // geçilen paketli ülkelerin sınırlarını yükle (sınır ötesi rota)
      all.forEach((p) => { p.cc = COUNTRY.at(p.lon, p.lat); });
      await Promise.all([...new Set(all.map((p) => p.cc))].map((cc) => ensurePack(cc)));
      alts.forEach((s) => {
        s.pts.forEach((p, i) => {
          p.i = i; p.id = `r${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;
          const d = ROUTE.whereIs(p.lon, p.lat);
          if (d) { p.ad = d.ad; p.il = d.il; if (d.cc) p.cc = d.cc; }
          else { const n = nearestSettlement(p.lon, p.lat); p.ad = n ? n.ad : COUNTRY.name(p.cc) || L('Yol üzerinde'); p.il = COUNTRY.name(p.cc) || ''; p.unnamed = !n; }
          if (p.cc && p.cc !== 'TR' && d) p.il = `${d.il}, ${COUNTRY.name(p.cc)}`;
          if (p.stop != null && vias[p.stop]) { p.ad = shortOf(vias[p.stop]); p.unnamed = false; }
        });
        s.pts[0].ad = shortOf(S.from); s.pts[s.pts.length - 1].ad = shortOf(S.to);
        s.pts[0].unnamed = s.pts[s.pts.length - 1].unnamed = false;
      });
      go.textContent = L('Hava verisi alınıyor…');
      // Model çözünürlüğü ~7-11 km: 8 km içindeki ilçe merkezinin verisini paylaş (keşif önbelleğiyle ortak, daha az çağrı)
      const req = new Map();
      all.forEach((p) => {
        const n = ROUTE.nearestIlce(p.lon, p.lat);
        if (n && n.km <= 8) { p.wid = n.id; req.set(n.id, { id: n.id, lat: n.lat, lon: n.lon }); }
        else { const la = Math.round(p.lat * 20) / 20, lo = Math.round(p.lon * 20) / 20; p.wid = `r${la.toFixed(2)},${lo.toFixed(2)}`; req.set(p.wid, { id: p.wid, lat: la, lon: lo }); }
      });
      const [wx, el] = await Promise.all([busy(WX.load([...req.values()])), WX.elevation(all).catch(() => [])]);
      all.forEach((p, i) => { p.elev = el[i] == null ? null : el[i]; });
      if (wx.error) banner(); // eksik noktalar sonuçta "alınamadı" kartıyla gösterilir
      if (TRIP.on) stopTrip();
      S.route = { s: alts[0], alts, ai: 0, wx, hl: -1, stops }; $('#routeForm').classList.add('done');
      remember(stops); renderRoute(); fitRoute(); setSheet('peek');
      { const sv = savedOf(stops); if (sv && sv.remind) setRemind(stops, sv.remind); }
      // paketsiz bölgelerde adsız kalan noktalar: rota görünümünün karoları gelince en yakın yerleşimle adlandır
      if (all.some((p) => p.unnamed)) {
        const R = S.route;
        map.once('idle', () => {
          if (S.route !== R) return;
          let ch = false;
          all.forEach((p) => { if (!p.unnamed) return; const n = nearestSettlement(p.lon, p.lat, 40); if (n) { p.ad = n.ad; p.unnamed = false; ch = true; } });
          if (ch) renderRoute();
        });
      }
    } catch (err) { routeError(err); }
    finally { go.disabled = false; go.textContent = L('Rotadaki havayı göster'); }
  }

  /** Rota alınamadı: formun altında kalıcı açıklama ve yeniden deneme (kaybolan bildirim yerine) */
  function routeError(err) {
    const el = $('#routeErr'); el.hidden = !err; if (!err) return;
    el.innerHTML = `<b>${L('Rotanın havası şu an alınamadı')}</b><p>${U.esc(err.message || L('Bir hata oluştu'))}</p><button type="button" class="btn" id="routeRetry">${L('Tekrar dene')}</button>`;
    $('#routeRetry').onclick = computeRoute;
    if (S.sheet === 'peek') setSheet('half');
    el.scrollIntoView({ block: 'nearest' }); banner();
  }

  /* ---------- Rota sonucu ---------- */
  const NA = '#9aa6b1'; // tahmin yok
  /** t, kalkıştan (base) kaç takvim günü sonra (yerel saatlere göre) */
  const dayIdx = (t, tz) => Math.floor((t + T.offset(t, tz)) / 86400);
  const dayDiff = (t, tz, base, btz) => dayIdx(t, tz) - dayIdx(base, btz);
  const dayTxt = (n) => (n === 1 ? L('ertesi gün') : L('{n} gün sonra', { n }));
  /** "06:21" ya da gece yarısı geçildiyse "06:21 (ertesi gün)" */
  function hmDay(t, tz, base, btz) { const n = dayDiff(t, tz, base, btz); return T.hm(t, tz) + (n > 0 ? ` (${dayTxt(n)})` : ''); }
  /** Uyarı yoksa yazılacak durum: tahmini eksik yolda asla "risk yok" denmez. long: tam cümle */
  function noRisk(rows, long) {
    const miss = rows.filter((r) => !r.v), bad = miss.some((r) => r.nodata);
    if (!miss.length) return `● ${long ? L('Yol boyunca önemli bir hava riski görünmüyor') : L('Önemli risk yok')}`;
    if (miss.length < rows.length) return `○ ${L('Yolun bir kısmı için tahmin yok')}`;
    return `○ ${bad ? L('Hava verisi alınamadı') : L('Bu tarih için tahmin yok')}`;
  }
  /** Tahmini eksik rota için açıklama kartı */
  function missingCard(rows) {
    const miss = rows.filter((r) => !r.v); if (!miss.length) return '';
    const why = miss.some((r) => r.nodata) ? L('Hava servisine ulaşılamadı. Biraz sonra tekrar dene.') : L('Hava tahmini en fazla 7 gün ileriyi gösterir. Yola daha yakın bir günde tekrar bak.');
    return `<div class="wcard nacard"><b>${noRisk(miss.length === rows.length ? rows : [{ v: 1 }, ...miss])}</b><span>${why}</span>${miss.some((r) => r.nodata) ? `<button type="button" class="btn" id="wxRetry">${L('Tekrar dene')}</button>` : ''}</div>`;
  }
  function fitRoute() {
    const R = S.route; if (!R) return;
    const xs = R.s.coords.map((c) => c[0]), ys = R.s.coords.map((c) => c[1]);
    const bottom = wide() ? 40 : peekH() + 30, left = wide() ? 440 : 30;
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 90, left, right: 40, bottom }, duration: 600 });
  }
  function renderRoute() {
    const R = S.route; if (!R) return;
    // arka planda yenilenen hava kayıtlarını al (rota açıkken gelen güncel tahmin)
    R.wx.forEach((e, k) => { const m = WX.mem.get(k); if (m && e && m.fetched > e.fetched) R.wx.set(k, m); });
    loadLive(R);
    const opt = routeOpt(R.s);
    R.rows = ROUTE.evaluate(R.s, R.wx, S.dep, R.pause ? Object.assign({ pause: R.pause }, opt) : opt);
    R.rows.forEach((r) => {
      const w = U.wx(r.v && r.v.weather_code, U.isNight(r.lat, r.lon, r.eta));
      r.w = w; r.icon = `b|${w.e}|${U.deg(r.v && r.v.temperature_2m)}|${String(r.ad).replace(/\|/g, '/')}|${r.v ? U.RISK_COLORS[r.rk.lvl] : NA}|${T.hm(r.eta, r.tz)}`;
    });
    R.sc = ROUTE.score(R.rows);
    R.scan = ROUTE.scan(R.s, R.wx, T.floorHour(T.now()) + 3600, 48, opt);
    R.brk = R.pause ? null : ROUTE.planBreak(R.s, R.wx, S.dep, opt, R.rows);
    R.groups = ROUTE.groups(R.rows);
    R.warns = ROUTE.warnings(R.rows);
    // alternatif güzergahlar: aynı kalkışla süre ve risk özeti
    R.sums = (R.alts || [R.s]).map((a) => {
      const rows = a === R.s && !R.pause ? R.rows : ROUTE.evaluate(a, R.wx, S.dep, routeOpt(a)), x = ROUTE.score(rows), w = ROUTE.warnings(rows)[0];
      return { sc: x.sc, worst: x.worst, missing: x.missing, none: noRisk(rows), sec: rows[rows.length - 1].eta - rows[0].eta, km: a.total / 1000, w };
    });
    syncDep(); drawRoute(); renderRoutePeek(); renderRouteBody(); applyMode(); pushWidget();
  }
  function drawRoute() {
    const R = S.route; if (!R || !ready() || !R.rows) return;
    const rows = R.rows, co = R.s.coords, segs = [];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i], lvl = Math.max(a.rk.lvl, b.rk.lvl);
      segs.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], ...co.slice(a.gi, b.gi), [b.lon, b.lat]] }, properties: { c: b.v ? U.RISK_COLORS[lvl] : '#9aa6b1', lvl } });
    }
    map.getSource('rline').setData({ type: 'FeatureCollection', features: segs });
    map.getSource('ralt').setData({ type: 'FeatureCollection', features: (R.alts || []).map((a, i) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: a.coords }, properties: { i } })).filter((f) => f.properties.i !== R.ai) });
    const n = rows.length;
    map.getSource('rpts').setData({ type: 'FeatureCollection', features: rows.map((r, i) => ({
      type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { i, c: r.v ? U.RISK_COLORS[r.rk.lvl] : NA, icon: r.icon, rank: i === 0 || i === n - 1 ? 0 : r.rk.lvl >= 2 ? 1 : 2 } })) });
  }
  /* Yerel saat: nokta başka saat dilimindeyse "Sofya saati" etiketi */
  const tzName = (t, tz) => (tz && !T.sameZone(t, tz) ? L('{c} saati', { c: T.zoneCity(tz) }) : '');
  const tzTag = (t, tz) => { const n = tzName(t, tz); return n ? `<small class="tzl">${U.esc(n)}</small>` : ''; };
  const stopsTitle = (st) => `${U.esc(shortOf(st[0]))} → ${st.length > 2 ? `<span class="muted">${L('{n} durak', { n: st.length - 2 })} →</span> ` : ''}${U.esc(shortOf(st[st.length - 1]))}`;
  function renderRoutePeek() {
    const el = $('#rtPeek'), R = S.route;
    if (!R || !R.rows) {
      el.innerHTML = `<div class="rform"><div class="fake" id="fakeTo">${L('Nereye gidiyorsun?')}</div></div>`;
      $('#fakeTo').onclick = () => { setSheet('full'); $(S.from ? '#to' : '#from').focus(); };
      return;
    }
    const rows = R.rows, last = rows[rows.length - 1];
    const nd = dayDiff(last.eta, last.tz, rows[0].eta, rows[0].tz);
    const w = TRIP.on && TRIP.prog ? R.warns.find((x) => x.t1 >= T.now()) : R.warns[0];
    el.innerHTML = `<div class="rpeek">
      <div class="rhead"><span><b>${T.hm(rows[0].eta, rows[0].tz)}</b> ${U.esc(shortOf(R.stops[0]))}</span><span><b>${T.hm(last.eta, last.tz)}</b>${nd > 0 ? ` <small class="nday">${dayTxt(nd)}</small>` : ''} ${U.esc(shortOf(R.stops[R.stops.length - 1]))}${tzName(last.eta, last.tz) ? ` <small class="tzl">${U.esc(tzName(last.eta, last.tz))}</small>` : ''}</span></div>
      <div class="strip" aria-hidden="true">${rows.slice(1).map((r, k) => `<i style="flex:${Math.max(1, r.sec - rows[k].sec)};background:${r.v ? U.RISK_COLORS[Math.max(r.rk.lvl, rows[k].rk.lvl)] : '#9aa6b1'}"></i>`).join('')}</div>
      <div class="rsum"><span>${Math.round(R.s.total / 1000)} km · ${T.dur(last.eta - rows[0].eta)} · ${U.esc(T.weekday(rows[0].eta))}</span>${w ? `<span class="w">${U.RISK_SHAPES[w.lvl]} ${U.esc(w.why)}, ${U.esc(w.from)} ${T.hm(w.t0, w.tz)}</span>` : `<span class="w">${noRisk(rows)}</span>`}</div>
      ${TRIP.on ? '' : `<button type="button" class="rclose" id="peekClose" aria-label="${L('Rotayı kapat')}" title="${L('Rotayı kapat')}">✕</button>`}
    </div>`;
    const pc = $('#peekClose'); if (pc) pc.onclick = () => clearRoute(false);
  }
  /* Sonuç başlığı: Yeni rota · Düzenle · Kaydet (düzenlerken: Vazgeç) */
  function renderRouteHead() {
    const R = S.route, el = $('#routeHead');
    if (!R || !R.rows) { el.innerHTML = ''; return; }
    if (!$('#routeForm').classList.contains('done')) {
      el.innerHTML = `<div class="editbar"><span class="muted">${L('Rotayı düzenliyorsun')}</span><button type="button" class="chip" id="editCancel">${L('Vazgeç')}</button></div>`;
      $('#editCancel').onclick = showResult;
      return;
    }
    // önce cevap (uyarılar), sonra işlemler
    const act = (id, ic, name) => `<button type="button" id="${id}"><i aria-hidden="true">${ic}</i>${name}</button>`;
    const gps = R.stops.some((p) => p.kind === 'gps'), sv = !gps && savedOf(R.stops);
    el.innerHTML = `<div class="editbar"><b>${stopsTitle(R.stops)}</b></div>
      ${warnsBox()}
      <div class="rtacts">${act('newRoute', '＋', L('Yeni rota'))}${act('editRoute', '✎', L('Düzenle'))}${act('shareRoute', '↗', L('Paylaş'))}${gps ? '' : act('saveBtn', sv ? '★' : '☆', sv ? L('Kayıtlı') : L('Kaydet'))}</div>
      ${gps ? '' : saveBar()}`;
    const wr = $('#wxRetry'); if (wr) wr.onclick = computeRoute;
    $('#shareRoute').onclick = shareRoute;
    $('#newRoute').onclick = () => clearRoute(true);
    $('#editRoute').onclick = () => { $('#routeForm').classList.remove('done'); renderRouteHead(); setSheet('full'); };
    bindSaveBar();
  }
  /** En önemli iki uyarı ya da "risk yok"; tahmini eksik yolda bunu söyleyen kart */
  function warnsBox() {
    const R = S.route, d0 = R.rows[0], na = missingCard(R.rows);
    const cards = R.warns.filter((w) => !(TRIP.on && TRIP.prog) || w.t1 >= T.now()).slice(0, 2).map((w) => { const n = dayDiff(w.t0, w.tz, d0.eta, d0.tz);
      return `<div class="wcard" style="border-color:${U.RISK_COLORS[w.lvl]}"><b>${U.RISK_SHAPES[w.lvl]} ${U.esc(w.why)}</b><span>${U.esc(w.from === w.to ? w.from : w.from + ' → ' + w.to)} · ${T.hm(w.t0, w.tz)}${w.t1 !== w.t0 ? '–' + T.hm(w.t1, w.tz1) : ''}${n > 0 ? ` (${dayTxt(n)})` : ''}${tzName(w.t0, w.tz) ? ' ' + U.esc(tzName(w.t0, w.tz)) : ''}</span></div>`; }).join('');
    return `<div class="warns">${cards}${na || (cards ? '' : `<div class="wcard okcard"><b>${noRisk(R.rows, true)}</b><span>${L('Yine de yola çıkmadan önce kontrol edin.')}</span></div>`)}</div>`;
  }
  function showResult() { if (!S.route) return; $('#routeForm').classList.add('done'); renderRouteHead(); $('#rtBody').scrollTop = 0; }
  /** Rota sonucunu kapatır ve forma döner. fresh: kutuları da boşaltır (Yeni rota) */
  function clearRoute(fresh) {
    if (TRIP.on) stopTrip();
    S.route = null; clearRouteView(); routeError(null);
    if (fresh) { S.via = []; renderVias(); setEnd('from', null); setEnd('to', null); }
    $('#rtBody').scrollTop = 0; setSheet('half');
  }
  /** Rota çizgisini ve sonuç alanını temizler, formu geri getirir */
  function clearRouteView() {
    if (ready()) ['rline', 'ralt', 'rpts'].forEach((s) => map.getSource(s).setData({ type: 'FeatureCollection', features: [] }));
    $('#routeOut').innerHTML = ''; $('#routeForm').classList.remove('done');
    syncDep(); renderRouteHead(); renderRoutePeek();
  }
  function renderRouteBody() {
    const R = S.route, el = $('#routeOut'), rows = R.rows;
    const sc = TRIP.on ? [] : R.scan, cur = R.sc.sc, pb = ROUTE.pickBest(sc, R.sc), best = pb && pb.best;
    // yıldız yalnız seçiliden belirgin iyi bir saat varsa konur; yazı da aynı saati anlatır
    const star = pb && pb.why ? best : null;
    const missing = R.sc.missing;
    const bestTxt = !best ? '' : star
      ? `<div class="bestbox"><p>★ ${pb.why === 'nodata' ? L('Önümüzdeki 48 saatte en uygun kalkış <b>{t}</b>.', { t: U.esc(T.full(best.dep)) })
        : pb.why === 'level' ? L('<b>{t}</b> kalkışta yolun en kötü bölümü hafifler: “{a}” yerine “{b}”.', { t: U.esc(T.full(best.dep)), a: U.RISK_LABELS[R.sc.worst], b: U.RISK_LABELS[best.worst] })
        : best.sc < 0.05 ? L('<b>{t}</b> kalkışta önemli bir risk görünmüyor.', { t: U.esc(T.full(best.dep)) }) : L('<b>{t}</b> kalkışta risk %{p} daha az.', { t: U.esc(T.full(best.dep)), p: Math.round((1 - best.sc / cur) * 100) })}</p><button class="btn" id="applyBest">${L('Uygula')}</button></div>`
      : `<div class="bestbox"><p>${L('Önümüzdeki 48 saatte seçtiğinden belirgin daha iyi bir kalkış yok.')}</p></div>`;
    renderRouteHead();
    el.innerHTML = `
      ${liveBox()}
      ${sc.length > 1 ? `<h3 class="sec-h">${L('En iyi kalkış saati')}</h3>
      <div class="heat" id="heat">${sc.map((x, k) => { const h = T.hourOfDay(x.dep); return `<button type="button" data-dep="${x.dep}" class="${x === star ? 'star' : ''} ${Math.abs(x.dep - S.dep) < 1800 ? 'cur' : ''} ${h === 0 && k ? 'dayb' : ''}" style="background:${U.RISK_COLORS[x.worst]};opacity:${x.worst ? 0.55 + 0.45 * Math.min(1, x.sc / 4) : 0.85}" aria-label="${L('{t} kalkış, {r}', { t: U.esc(T.full(x.dep)), r: U.RISK_LABELS[x.worst] })}">${h % 6 === 0 ? `<em>${h === 0 ? U.esc(T.weekday(x.dep)) : String(h).padStart(2, '0')}</em>` : ''}</button>`; }).join('')}</div>
      ${bestTxt}` : ''}
      ${altsBox()}
      ${gmapsBox()}
      ${breakBox()}
      <h3 class="sec-h">${L('Yol çizelgesi')}</h3>
      <ol class="tl">${timeline()}</ol>
      <p class="note">${L('Saatler tahmini varış saatidir, her nokta kendi yerel saatiyle')}${R.stops.length > 2 ? L('; ara duraklarda bekleme süresi eklenmez') : ''}${SET.rest ? L(', her 2 saatte {m} dk mola dahil', { m: SET.rest }) : R.pause ? '' : L(', mola hariç')}${SET.traffic && !(liveOn() && R.s.live) ? L(', sürüşe %{p} trafik payı eklendi', { p: SET.traffic }) : ''}. ${L('Noktalar ~{k} km aralıklı.', { k: SET.km })}${missing ? ' ' + L('{n} nokta 7 günlük tahmin süresinin dışında.', { n: missing }) : ''}</p>
      ${elevBox()}`;
    const ab = $('#applyBest'); if (ab) ab.onclick = () => pickDep(best.dep, null);
    bindGmapsBox();
    $$('#alts button').forEach((b) => b.addEventListener('click', () => pickAlt(+b.dataset.a)));
    const bk = $('#brkBtn'); if (bk) bk.onclick = () => { const R2 = S.route; R2.pause = R2.pause ? null : { sec: R2.brk.sec, dur: R2.brk.min * 60, at: R2.brk.at, ad: R2.brk.ad }; renderRoute(); };
    $$('#heat button').forEach((b) => b.addEventListener('click', () => pickDep(+b.dataset.dep, null)));
    const curB = $('#heat .cur'); if (curB) curB.scrollIntoView({ block: 'nearest', inline: 'center' });
    $$('.tl li[data-i]').forEach((li) => li.addEventListener('click', (e) => {
      if (e.target.closest('.str')) { toggleStretch(+li.dataset.s); return; }
      const i = +li.dataset.i, r = S.route.rows[i]; setHL(i);
      map.easeTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 8), padding: { bottom: wide() ? 0 : innerHeight * 0.5, left: wide() ? 420 : 0 } });
    }));
  }
  /* Yol çizelgesi: havası aynı giden bölüm tek satırda, "ayrıntı" ile yerler açılır; gece yarısı geçilince gün satırı */
  function timeline() {
    const R = S.route, rows = R.rows, d0 = rows[0];
    R.str = ROUTE.stretches(R.groups, (g) => !!R.pause && g.idx.includes(R.pause.at));
    R.open = R.open || new Set();
    let day = 0;
    const dayRow = (t, tz) => { const n = dayDiff(t, tz, d0.eta, d0.tz); if (n <= day) return ''; day = n; return `<li class="dayrow">${U.esc(n === 1 ? L('Ertesi gün') : dayTxt(n))} · ${U.esc(T.day(t, tz))}</li>`; };
    const isPassed = (idx) => TRIP.on && TRIP.prog && idx[idx.length - 1] < TRIP.prog.next - 1;
    const row = (g, sub) => {
      const r = g.rep, v = r.v, c = v ? U.RISK_COLORS[g.lvl] : NA;
      const cls = [sub ? 'sub' : '', isPassed(g.idx) ? 'passed' : ''].filter(Boolean).join(' ');
      return `<li data-i="${r.i}" style="--rc:${c}"${cls ? ` class="${cls}"` : ''}>
          <span class="tm">${T.hm(g.t0, r.tz)}${g.t1 !== g.t0 ? `<small>–${T.hm(g.t1, r.tz)}</small>` : ''}${tzTag(g.t0, r.tz)}</span>
          <span class="rail${r.stop != null ? ' stop' : ''}"><i></i></span>
          <span class="nm">${U.esc(r.ad)}<small>${U.esc(r.il)} · ${Math.round(r.km)} km${r.elev != null && r.elev >= 800 ? ` · ${fmtM(r.elev)}` : ''}</small></span>
          <span class="wx">${v ? `${r.w.e} ${U.deg(v.temperature_2m)}<small>${pct(v.precipitation_probability)} · ${Math.round(v.wind_gusts_10m || 0)} ${L('km/sa')}</small>` : `<small>${L('Tahmin yok')}</small>`}</span>
          ${sub ? '' : g.lvl > 0 ? `<span class="more"><b>${U.RISK_SHAPES[g.lvl]} ${U.esc(g.reasons.join(', '))}</b></span>` : v ? `<span class="more">${U.esc(r.w.t)}</span>` : ''}
          ${R.pause && g.idx.includes(R.pause.at) ? `<span class="more brkm">☕ ${L('{d} mola', { d: durTxt(R.pause.dur / 60) })}</span>` : ''}
        </li>`;
    };
    return R.str.map((s) => {
      const a = s.gs[0], z = s.gs[s.gs.length - 1];
      const head = dayRow(a.t0, a.rep.tz);
      if (s.gs.length === 1) return head + row(a);
      const idx = s.gs.flatMap((g) => g.idx), rs = idx.map((i) => rows[i]).filter((r) => r.v), open = R.open.has(idx[0]);
      const tp = rs.map((r) => r.v.temperature_2m), lo = Math.min(...tp), hi = Math.max(...tp);
      const max = (f) => Math.max(...rs.map((r) => r.v[f] || 0));
      // bölümü en çok görülen simge ve en ağır uyarı anlatır
      const cnt = new Map(); rs.forEach((r) => cnt.set(r.w.e, (cnt.get(r.w.e) || 0) + 1));
      const e = [...cnt].sort((x, y) => y[1] - x[1])[0], one = s.gs.find((g) => g.rep.w.e === (e && e[0])) || a;
      const over = dayDiff(z.t1, z.rep.tz, a.t0, a.rep.tz);
      const zr = rows[z.idx[z.idx.length - 1]];
      const li = `<li data-i="${a.rep.i}" data-s="${idx[0]}" style="--rc:${rs.length ? U.RISK_COLORS[a.lvl] : NA}"${isPassed(idx) ? ' class="passed"' : ''}>
          <span class="tm">${T.hm(a.t0, a.rep.tz)}<small>–${T.hm(z.t1, z.rep.tz)}</small>${over > 0 ? `<small>${dayTxt(over)}</small>` : ''}${tzTag(a.t0, a.rep.tz)}</span>
          <span class="rail"><i></i></span>
          <span class="nm">${U.esc(a.rep.ad)} → ${U.esc(z.rep.ad)}<small>${Math.round(rows[idx[0]].km)}–${Math.round(zr.km)} km</small></span>
          <span class="wx">${rs.length ? `${e[0]} ${U.deg(hi)}${U.deg(lo) !== U.deg(hi) ? ' / ' + U.deg(lo) : ''}<small>${pct(max('precipitation_probability'))} · ${Math.round(max('wind_gusts_10m'))} ${L('km/sa')}</small>` : `<small>${L('Tahmin yok')}</small>`}</span>
          ${a.lvl > 0 ? `<span class="more"><b>${U.RISK_SHAPES[a.lvl]} ${U.esc(a.reasons.map((x) => x.replace(/ \(.*\)$/, '')).join(', '))}</b></span>` : rs.length ? `<span class="more">${U.esc(one.rep.w.t)}</span>` : ''}
          <button type="button" class="str" aria-expanded="${open}">${open ? L('Yerleri gizle') : L('{n} yeri göster', { n: s.gs.length })}</button>
        </li>`;
      const inner = open ? s.gs.map((g) => dayRow(g.t0, g.rep.tz) + row(g, true)).join('') : '';
      return head + li + inner;
    }).join('');
  }
  function toggleStretch(k) {
    const o = S.route.open, y = $('#rtBody').scrollTop; if (o.has(k)) o.delete(k); else o.add(k);
    renderRouteBody(); $('#rtBody').scrollTop = y;
    const b = $(`.tl li[data-s="${k}"] .str`); if (b) b.focus({ preventScroll: true });
  }
  /* Rakım profili: yükselti grafiği, en yüksek nokta (dağ geçidi) ve oradaki risk */
  const fmtM = (m) => Math.round(m).toLocaleString(I18N.locale) + ' m';
  function elevBox() {
    const R = S.route, pf = ROUTE.profile(R.rows);
    if (!pf || pf.top.elev - pf.low < 250) return '';
    const W = 340, Hh = 70, km = R.s.total / 1000 || 1, lo = Math.max(0, pf.low - 50), hi = pf.top.elev + 50;
    const X = (r) => (r.km / km) * W, Y = (e) => Hh - ((e - lo) / (hi - lo)) * (Hh - 6);
    const line = pf.pts.map((r, i) => `${i ? 'L' : 'M'}${X(r).toFixed(1)},${Y(r.elev).toFixed(1)}`).join('');
    const segs = pf.pts.slice(1).map((r, i) => { const a = pf.pts[i]; return `<path d="M${X(a).toFixed(1)},${Hh}L${X(a).toFixed(1)},${Y(a.elev).toFixed(1)}L${X(r).toFixed(1)},${Y(r.elev).toFixed(1)}L${X(r).toFixed(1)},${Hh}Z" fill="${r.v ? U.RISK_COLORS[Math.max(a.rk.lvl, r.rk.lvl)] : '#9aa6b1'}" opacity="0.35"/>`; }).join('');
    const t = pf.top, tr = t.rk.lvl >= 2 ? ` · <b>${U.RISK_SHAPES[t.rk.lvl]} ${U.esc(t.rk.reasons.map((x) => x.why).join(', '))}</b>` : '';
    return `<details class="more-d"><summary>${L('Rakım profili')}</summary><div class="elev"><svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" role="img" aria-label="${L('Yol rakım profili')}">${segs}<path d="${line}" fill="none" stroke="currentColor" stroke-width="1.6" vector-effect="non-scaling-stroke"/><circle cx="${X(t).toFixed(1)}" cy="${Y(t.elev).toFixed(1)}" r="3" fill="currentColor"/></svg>
      <p>${L('En yüksek nokta')} <b>${U.esc(t.ad)}</b> · ${fmtM(t.elev)} (${T.hm(t.eta, t.tz)})${tr}<br><span class="muted">${L('Toplam tırmanış {m}. Yüksek kesimlerde sıcaklık rakıma göre düzeltilir.', { m: fmtM(pf.up) })}</span></p></div></details>`;
  }
  /* ---------- Yoldayım (kalkış seçeneği): konumu izle, kalan yolun saatlerini ve havasını güncelle ---------- */
  const TRIP = { on: false, stop: null, last: 0, pos: null, prog: null, wake: null, wxTm: null };
  /** Kalkış satırının altındaki durum: alınan yol, kalan süre, varış */
  function tripInfo() {
    const R = S.route, pr = TRIP.prog, last = R.rows[R.rows.length - 1];
    if (!pr) return L('konum bekleniyor…');
    return `${L('Saatler konumuna göre güncelleniyor')}<b>${Math.round(pr.km)} / ${Math.round(R.s.total / 1000)} km · ${L('kalan {d}', { d: T.dur(Math.max(0, last.eta - T.now())) })} · ${L('varış {t}', { t: hmDay(last.eta, last.tz, T.now()) })}</b>`
      + (pr.off > 2 ? `<span class="offr">${L('Rotanın {k} km dışındasın; saatler en yakın noktaya göre.', { k: Math.round(pr.off) })}</span>` : '');
  }
  function onTripPos(p) {
    const R = S.route; if (!R || !TRIP.on) return;
    TRIP.pos = p;
    const now = Date.now(); if (now - TRIP.last < 20000 && TRIP.prog) return; // 20 sn'de bir yeterli
    TRIP.last = now;
    const pr = ROUTE.progress(R.s, p.lon, p.lat), k = 1 + (routeOpt(R.s).traffic || 0) / 100;
    TRIP.prog = pr;
    // kalkış = şimdi − geçen sürüş süresi: kalan noktaların varış saatleri bugünkü konuma göre
    S.dep = Math.round(T.now() - pr.sec * k); S.depKey = null; R.pause = null;
    renderRoute();
  }
  async function startTrip() {
    const R = S.route; if (!R) return;
    TRIP.on = true; TRIP.prog = null; TRIP.last = 0; R.pause = null;
    TRIP.stop = N.watch(onTripPos, (e) => {
      const denied = !!e && (e.code === 1 || /GLOC-0003$/.test(e.code));
      toast(denied ? L('Konum izni verilmedi') : (e && e.message) || L('Konum alınamadı'), { err: true });
      if (denied) stopTrip();
    });
    try { if (navigator.wakeLock) TRIP.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* desteklenmiyor */ }
    // hava verisini 30 dk'da bir tazele (yolculuk uzun sürebilir)
    TRIP.wxTm = setInterval(async () => { const R2 = S.route; if (!R2) return; const pts = [...new Map(R2.s.pts.map((p) => [p.wid, p])).values()];
      try { const m = await WX.load(pts.map((p) => ({ id: p.wid, lat: p.lat, lon: p.lon }))); m.forEach((v, k2) => R2.wx.set(k2, v)); renderRoute(); } catch (e) { /* eski veriyle devam */ } }, 30 * 60 * 1000);
    renderRoute();
  }
  /** Konum izlemeyi bitirir, kalkışı "Şimdi"ye döndürür */
  function stopTrip() {
    TRIP.on = false; TRIP.prog = null;
    if (TRIP.stop) TRIP.stop(); TRIP.stop = null; clearInterval(TRIP.wxTm);
    if (TRIP.wake) { TRIP.wake.release().catch(() => {}); TRIP.wake = null; }
    setDep(Math.ceil(T.now() / 900) * 900, '0');
  }
  document.addEventListener('visibilitychange', async () => {
    if (TRIP.on && document.visibilityState === 'visible' && navigator.wakeLock) { try { TRIP.wake = await navigator.wakeLock.request('screen'); } catch (e) { /* */ } }
  });

  /* Mola önerisi: riskli bölümden önce beklemek */
  const durTxt = (m) => (m < 60 ? L('{m} dk', { m }) : m % 60 ? L('{h} sa {m} dk', { h: Math.floor(m / 60), m: m % 60 }) : L('{h} sa', { h: m / 60 }));
  const pct = (x) => L('%{p}', { p: Math.round(x || 0) });
  function breakBox() {
    const R = S.route, p = R.pause, b = R.brk;
    if (p) return `<div class="bestbox brk"><p>☕ ${L('<b>{a}</b> civarında {d} mola planlandı; saatler buna göre.', { a: U.esc(p.ad), d: durTxt(p.dur / 60) })}</p><button class="btn" id="brkBtn">${L('Kaldır')}</button></div>`;
    if (!b) return '';
    return `<h3 class="sec-h">${L('Mola önerisi')}</h3><div class="bestbox brk"><p>☕ ${L('<b>{a}</b> civarında {d} mola verirsen risk %{p} azalır', { a: U.esc(b.ad), d: durTxt(b.min), p: Math.round(b.gain * 100) })}${b.worst < 2 ? L(', riskli bölüm geçmiş olur') : ''}.</p><button class="btn" id="brkBtn">${L('Uygula')}</button></div>`;
  }
  /* Alternatif güzergahlar (yalnız ara duraksız rotada): süre + risk karşılaştırması */
  function altsBox() {
    const R = S.route, m = R.sums;
    if (!m || m.length < 2) return '';
    const fast = m.reduce((b, x, i) => (x.sec < m[b].sec ? i : b), 0), safe = m.reduce((b, x, i) => (x.sc < m[b].sc - 1e-9 ? i : b), 0);
    return `<h3 class="sec-h">${L('Güzergahlar')}</h3><div class="alts" id="alts">${m.map((x, i) => {
      const tags = [i === fast ? L('en hızlı') : `+${T.dur(x.sec - m[fast].sec)}`, i === safe && !m.some((y) => y.missing) && m[safe].sc < m[fast].sc - 0.05 ? L('en az riskli') : ''].filter(Boolean).join(' · ');
      return `<button type="button" data-a="${i}" class="${i === R.ai ? 'on' : ''}" style="border-color:${!x.w && x.missing ? NA : U.RISK_COLORS[x.worst]}" aria-pressed="${i === R.ai}">
        <b>${String.fromCharCode(65 + i)} · ${T.dur(x.sec)}</b><span>${Math.round(x.km)} km · ${U.esc(tags)}</span>
        <span class="rk">${x.w ? `${U.RISK_SHAPES[x.worst]} ${U.esc(x.w.why)}` : x.none}</span></button>`; }).join('')}</div>`;
  }
  function pickAlt(i) {
    const R = S.route; if (!R || !R.alts || !R.alts[i] || i === R.ai) return;
    if (R.hl >= 0 && ready()) map.setFeatureState({ source: 'rpts', id: R.hl }, { hl: false });
    R.ai = i; R.s = R.alts[i]; R.open = null; R.hl = -1; R.pause = null; TRIP.last = 0; TRIP.prog = null; if (TRIP.pos) onTripPos(TRIP.pos); renderRoute(); fitRoute();
  }
  function setHL(i, scroll) {
    const R = S.route; if (!R) return;
    if (R.hl >= 0 && ready()) map.setFeatureState({ source: 'rpts', id: R.hl }, { hl: false });
    R.hl = i; if (ready()) map.setFeatureState({ source: 'rpts', id: i }, { hl: true });
    const g = R.groups.find((x) => x.idx.includes(i)), st = R.str.find((x) => x.gs.includes(g));
    // haritadan seçilen yer toplu bir bölümdeyse bölümü aç
    if (scroll && st && st.gs.length > 1 && !R.open.has(st.gs[0].idx[0])) { R.open.add(st.gs[0].idx[0]); renderRouteBody(); }
    $$('.tl li[data-i]').forEach((li) => { const on = g && !(li.dataset.s && st && R.open.has(+li.dataset.s)) && (+li.dataset.i === g.rep.i || (!!li.dataset.s && +li.dataset.s === st.gs[0].idx[0])); li.classList.toggle('hl', on); if (on && scroll) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }

  /* ---------- Google Maps ve Yandex: rotayı orada açma, oradan paylaşılan rotayı içe aktarma ---------- */
  // SET.nav: sonuçtaki düğmeler: both | google | yandex | none
  function gmapsBox() {
    if (SET.nav === 'none') return '';
    const btn = (k, name) => (SET.nav === 'both' || SET.nav === k ? `<button type="button" class="btn" data-nav="${k}">${PIN}<span>${name}</span></button>` : '');
    return `<div class="gmbox"><p>${L('Bu rotayı aç (canlı trafikle)')}</p><div class="navbtns">${btn('google', 'Google Maps')}${btn('yandex', 'Yandex')}</div></div>`;
  }
  function bindGmapsBox() { $$('.gmbox [data-nav]').forEach((b) => b.addEventListener('click', () => openInNav(b.dataset.nav))); }
  function openInNav(k) {
    const R = S.route; if (!R) return;
    if (k === 'google' && R.stops.length - 2 > 9) toast(L('Google Maps en fazla 9 ara durak gösterebilir.'));
    N.openUrl(k === 'yandex' ? GMAPS.yandexUrl(R.stops) : GMAPS.dirUrl(R.stops));
  }

  /** Rota özetini ve aynı rotayı açan bağlantıyı paylaşır */
  async function shareRoute() {
    const R = S.route; if (!R || !R.rows) return;
    // "Konumum" alıcıda anlamsız: yerin adı yazılır
    const st = R.stops.map((p) => ({ lat: p.lat, lon: p.lon, name: p.kind === 'gps' ? String(p.il || '').split(',')[0] : p.ad }));
    const a = R.rows[0], z = R.rows[R.rows.length - 1], w = R.warns[0], title = `${st[0].name} → ${st[st.length - 1].name}`;
    const text = [title, `${Math.round(R.s.total / 1000)} km · ${T.dur(z.eta - a.eta)} · ${L('{t} kalkış', { t: T.full(a.eta) })} · ${L('varış {t}', { t: hmDay(z.eta, z.tz, a.eta, a.tz) })}`,
      w ? `${U.RISK_SHAPES[w.lvl]} ${w.why}, ${w.from} ${hmDay(w.t0, w.tz, a.eta, a.tz)}` : noRisk(R.rows, true),
      GMAPS.shareUrl(st, a.eta)].join('\n');
    try { if (await N.share(title, text) === 'copied') toast(L('Rota bağlantısı kopyalandı.')); }
    catch (e) { toast(L('Rota paylaşılamadı.'), { err: true }); }
  }

  /** Google Maps ya da Yandex'ten paylaşılan ya da yapıştırılan bağlantıdaki rotayı forma aktarır ve hesaplar */
  let importing = false;
  async function importGmaps(text) {
    if (importing) return; importing = true;
    try {
      setMode('route'); $('#routeForm').classList.remove('done'); renderRouteHead();
      let url = GMAPS.findUrl(text);
      if (!url) { toast(L('Metinde Google Maps ya da Yandex bağlantısı bulunamadı.'), { err: true }); return; }
      toast(L('Rota okunuyor…'));
      if (GMAPS.isShort(url)) {
        const long = await busy(N.expandUrl(url)).catch(() => null);
        if (!long) {
          toast(N.isNative ? L('Bağlantı açılamadı. İnternet bağlantınızı kontrol edin.') : L('Kısa bağlantı tarayıcı sürümünde açılamıyor. Bağlantıyı tarayıcıda açın, adres çubuğundaki uzun adresi kopyalayıp buraya yapıştırın.'), { err: true });
          return;
        }
        url = long;
      }
      const r = GMAPS.parse(url);
      if (!r || r.stops.length < 2) { toast(L('Bu bağlantıdan rota okunamadı.'), { err: true }); return; }
      // Sürüklenen yol noktaları sığmıyorsa asıl ara duraklara yer aç
      if (r.stops.length - 2 > MAX_VIA) r.stops = r.stops.filter((s) => !s.shape);
      // Tek yer paylaşıldıysa ve adı bağlantıda yoksa, paylaşım metninin ilk satırı yerin adıdır
      const last = r.stops[r.stops.length - 1], first = String(text).split('\n')[0].trim();
      if (!r.dir && !last.name && first && !/https?:/i.test(first)) last.name = first.slice(0, 80);
      await loadAllPacks().catch(() => {});
      const out = [];
      for (let i = 0; i < r.stops.length; i++) {
        const st = r.stops[i];
        if (st.here) {
          if (i > 0) continue; // ara durakta "konumum" anlamsız
          try { const { pos, d } = await myLocation(); out.push({ id: 'gps', ad: L('Konumum'), il: d.il ? `${d.ad}, ${d.il}` : d.ad, lon: pos.lon, lat: pos.lat, kind: 'gps', cc: d.cc }); }
          catch (e) { out.push(null); }
          continue;
        }
        const p = await stopFromGmaps(st);
        if (!p) { toast(L('"{n}" haritada bulunamadı.', { n: String(st.name || '').slice(0, 40) }), { err: true }); return; }
        out.push(p);
      }
      $('#gmPaste').hidden = true;
      let via = out.slice(1, -1);
      if (via.length > MAX_VIA) { toast(L('Rotada {n} ara durak var; ilk {m} tanesi alındı.', { n: via.length, m: MAX_VIA })); via = via.slice(0, MAX_VIA); }
      S.via = via; renderVias();
      S.from = S.to = null; $('#from').value = $('#to').value = '';
      if (out[0]) setEnd('from', out[0]);
      setEnd('to', out[out.length - 1]);
      if (!S.from) { setSheet('full'); toast(L('Varış alındı. Başlangıcı seçin.')); $('#from').focus(); return; }
      $('#toast').hidden = true;
      if (r.dep > T.now()) setDep(r.dep, null);
      await computeRoute();
    } finally { importing = false; }
  }
  /** Google Maps durağı -> uygulama durağı. Koordinatı yoksa adıyla aranır. */
  async function stopFromGmaps(st) {
    const parts = String(st.name || '').split(',').map((x) => x.trim()).filter(Boolean);
    let lat = st.lat, lon = st.lon;
    if (lat == null) {
      // önce yerel il/ilçe listesi (tam ad eşleşmesi), sonra çevrimiçi yer arama
      const tryNames = [parts[0], parts[parts.length - 1], (parts[parts.length - 1] || '').split('/')[0]].filter(Boolean);
      for (const nm of tryNames) {
        const k = U.norm(nm.replace(/^\d{5}\s*/, '')), loc = search(nm).find((x) => U.norm(x.ad) === k);
        const g = loc ? null : (await geoSearch(nm.replace(/^\d{5}\s*/, '')))[0];
        const hit = loc || g;
        if (hit) { lat = hit.lat; lon = hit.lon; break; }
      }
      if (lat == null) return null;
    }
    const d = await nameAt(lon, lat);
    const ad = (parts[0] || d.ad).slice(0, 60);
    const k = U.norm(ad), il = k === U.norm(d.il || '') ? '' : k === U.norm(d.ad) ? d.il : [d.ad, d.il].filter(Boolean).join(', ');
    return { id: `gm${(+lat).toFixed(4)},${(+lon).toFixed(4)}`, ad, il, lon: +(+lon).toFixed(5), lat: +(+lat).toFixed(5), kind: 'geo', cc: d.cc || null };
  }
  // Yapıştırma (iPhone ve elle kullanım)
  $('#gmPasteBtn').addEventListener('click', async () => {
    const box = $('#gmPaste'); box.hidden = !box.hidden;
    if (box.hidden) return;
    const inp = $('#gmUrl'); inp.value = '';
    try { if (navigator.clipboard && navigator.clipboard.readText) { const t = await navigator.clipboard.readText(); if (GMAPS.findUrl(t)) { inp.value = t.trim(); importGmaps(t); return; } } } catch (e) { /* izin yok: elle yapıştırılır */ }
    inp.focus();
  });
  $('#gmGo').addEventListener('click', () => { const v = $('#gmUrl').value.trim(); if (v) importGmaps(v); else $('#gmUrl').focus(); });
  $('#gmUrl').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#gmGo').click(); } });
  // Android: Google Maps / Yandex > Paylaş > Rota Hava Durumu
  N.onShared((t) => importGmaps(t));
  // Tarayıcı/PWA paylaşım hedefi (manifest share_target): ?st=başlık&sx=metin&su=bağlantı
  (() => {
    const q = new URLSearchParams(location.search), t = ['st', 'sx', 'su'].map((k) => q.get(k)).filter(Boolean).join('\n');
    if (!t) return;
    ['st', 'sx', 'su'].forEach((k) => q.delete(k));
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    setTimeout(() => importGmaps(t), 300);
  })();

  // Uygulamanın kendi paylaşım bağlantısıyla açılış: …#rota=…
  function openShared() {
    if (!GMAPS.parseShare(location.hash)) return;
    const u = GMAPS.SITE + location.hash;
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => { $('#intro').hidden = true; importGmaps(u); }, 300);
  }
  addEventListener('hashchange', openShared); openShared();

  /* ---------- Ülke: tespit ve seçim ---------- */
  /** Saat dilimini değiştirir; zaman şeridi ve kalkış yeniden kurulur */
  function setZone(tz) {
    if (!tz || tz === T.zone()) return;
    T.setZone(tz); buildDays(); setT(T.floorHour(T.now()));
    setDep(Math.ceil(T.now() / 900) * 900, '0');
  }
  /** Seçili ülkeyi uygular: saat dilimi, paket, (fly) haritayı ülkeye götür */
  async function applyCountry(fly) {
    const cc = curCountry();
    await COUNTRY.loadWorld().catch(() => {});
    const inf = COUNTRY.info(cc);
    if (inf.bbox) { SET.cbox = inf.bbox; saveSet(); }
    ensurePack(cc);
    if (fly && inf.bbox) fitCountry(inf.bbox, 700);
    let tz = countryTz(cc);
    if (!tz && inf.lp) {
      // paketsiz ve elle seçilmiş ülke: ülkenin orta noktasının hava kaydından saat dilimini öğren
      try { const m = await WX.load([{ id: 'c' + cc, lon: inf.lp[0], lat: inf.lp[1] }]); const e = m.get('c' + cc); tz = e && e.tz; } catch (e) { /* */ }
      if (tz) { SET.tzs = Object.assign({}, SET.tzs, { [cc]: tz }); saveSet(); }
    }
    setZone(tz || T.zone());
    renderCountryNote();
  }
  function fitCountry(b, duration) {
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 80, bottom: wide() ? 20 : peekH() + 10, left: wide() ? 430 : 8, right: 8 }, duration, maxZoom: 7 });
  }
  /** Konumdan bulunan ülke; otomatik moddaysa uygulanır */
  function detected(cc) {
    if (!cc || cc === SET.detected) return;
    const first = !SET.detected, quiet = first && cc === 'TR';
    SET.detected = cc; saveSet();
    if (!SET.country || SET.country === 'auto') {
      applyCountry(!quiet);
      if (!quiet) toast(`${L('Ülke')}: ${COUNTRY.name(cc)}${COUNTRY.PACKED[cc] ? '' : ' · ' + L('şehir noktalarıyla gösteriliyor')}`);
    }
  }
  /* Açılışta izin zaten verilmişse sessizce konumdan ülkeyi kontrol et (izin istemez) */
  async function silentDetect() {
    if (DEMO || (SET.country && SET.country !== 'auto')) return;
    try { const pos = await N.locate({ ask: false }); await COUNTRY.loadWorld(); detected(COUNTRY.at(pos.lon, pos.lat)); } catch (e) { /* izin yok: kayıtlı seçim geçerli */ }
  }
  function renderCountryNote() {
    const cc = curCountry(), el = $('#countryNote'); if (!el) return;
    el.textContent = (COUNTRY.PACKED[cc] ? L('Tam harita: il/ilçe sınırlarıyla.') : L('Bu ülkede sınır dosyası yok; haritadaki şehir ve kasabaların havası rozetlerle gösterilir.')) + ' ' + L('Saatler: {c} saati.', { c: T.zoneCity(T.zone()) });
  }
  async function renderCountrySel() {
    const sel = $('#country');
    await COUNTRY.loadWorld().catch(() => {});
    const auto = `${L('Otomatik (konumdan)')}${SET.detected ? ' · ' + COUNTRY.name(SET.detected) : ''}`;
    const list = COUNTRY.list(), opt = (c) => `<option value="${U.esc(c.cc)}">${U.esc(c.ad)}</option>`;
    sel.innerHTML = `<option value="auto">${U.esc(auto)}</option><optgroup label="${L('Tam harita')}">${list.filter((c) => c.packed).map(opt).join('')}</optgroup><optgroup label="${L('Şehir noktalarıyla')}">${list.filter((c) => !c.packed).map(opt).join('')}</optgroup>`;
    sel.value = SET.country || 'auto';
    renderCountryNote();
  }
  $('#country').addEventListener('change', (e) => { SET.country = e.target.value; saveSet(); applyCountry(true).then(renderCountrySel); });

  /* ---------- Ayarlar, ilk açılış ---------- */
  function renderSettings() { $('#ttBox').hidden = !SET.live; $('#ttKey').value = SET.ttKey; $$('#settings [data-set]').forEach((g) => g.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', String(SET[g.dataset.set]) === b.dataset.v))); renderCountrySel(); renderRain(); }
  $('#settingsBtn').addEventListener('click', () => { renderSettings(); rainStatus(); $('#settings').hidden = false; });
  $('#setClose').addEventListener('click', () => ($('#settings').hidden = true));
  $('#settings').addEventListener('click', (e) => { if (e.target.id === 'settings') $('#settings').hidden = true; });
  $$('#settings [data-set] .chip').forEach((b) => b.addEventListener('click', () => {
    const k = b.parentElement.dataset.set, old = SET[k];
    SET[k] = k === 'theme' || k === 'lang' || k === 'nav' ? b.dataset.v : +b.dataset.v; saveSet(); renderSettings();
    if (k === 'lang' && old !== SET.lang) { location.reload(); return; }
    if (k === 'theme') setTheme();
    if (k === 'rain' || k === 'rainH') setRain(k === 'rain' && old !== SET.rain);
    if (k === 'live') { $('#ttState').textContent = ''; liveChanged(); }
    if ((k === 'rest' || k === 'nav' || k === 'traffic') && S.route) renderRoute();
    if (k === 'km' && S.route && old !== SET.km) computeRoute();
  }));

  /* ---------- Yağmur bildirimi (Android): kontrolü RainAlert.java arka planda yapar, burada yalnız ayarı ---------- */
  let rainInfo = null, rainBusy = false;
  function renderRain() {
    $('#rainOpt').hidden = !N.rain.ok; $('#rainBox').hidden = !SET.rain;
    const r = rainInfo, st = $('#rainState');
    $('#rainBg').hidden = !(SET.rain && r && !r.background);
    if (rainBusy) { st.textContent = L('Kontrol ediliyor…'); return; }
    if (!r || !r.checked) { st.textContent = ''; return; }
    const t = T.hm(r.checked);
    st.textContent = r.state === 'rain' ? L('Son kontrol {t}: {s} civarı yağış bekleniyor.', { t, s: T.hm(r.start) })
      : r.state === 'dry' ? L('Son kontrol {t}: önümüzdeki {n} saatte yağış görünmüyor.', { t, n: SET.rainH })
        : r.state === 'loc' ? L('Son kontrol {t}: konum alınamadı. Telefonun konumunu açıp yeniden dene.', { t })
          : L('Son kontrol {t}: hava servisine ulaşılamadı, yeniden denenecek.', { t });
  }
  async function rainStatus() { if (!N.rain.ok || !SET.rain) return; try { rainInfo = await N.rain.status(); renderRain(); } catch (e) { console.debug('yağmur bildirimi', e); } }
  /** Yerel ayarı uygular ve hemen bir kontrol yapar */
  async function rainStart() {
    rainBusy = true; renderRain();
    try { const r = await N.rain.start(SET.rainH); if (SET.rain) rainInfo = r; } catch (e) { console.debug('yağmur bildirimi', e); }
    rainBusy = false; renderRain();
  }
  async function setRain(turned) {
    if (!SET.rain) { rainInfo = null; renderRain(); await N.rain.stop().catch(() => {}); return; }
    if (turned) {
      const off = (msg) => { SET.rain = 0; saveSet(); renderSettings(); toast(msg, { err: true }); };
      if (!(await N.notify.perm(true))) { off(L('Bildirim izni verilmedi. Ayarlardan izin verebilirsiniz.')); return; }
      try { await N.locate(); } catch (e) { if (e.denied) { off(L('Konum izni verilmedi. Ayarlardan izin verebilirsiniz.')); return; } }
      if (!SET.rain) return;
    }
    await rainStart();
  }
  $('#rainBgBtn').addEventListener('click', async () => {
    try { rainInfo = await N.rain.background(); } catch (e) { console.debug('yağmur bildirimi', e); }
    renderRain();
    if (rainInfo && !rainInfo.background) toast(L('Telefonun ayarlarında uygulamanın Konum iznini “Her zaman izin ver” yapabilirsin.'));
  });
  // Uygulama açıldıkça konum tazelenir (her zaman izni yoksa arka plan kontrolü bu konumu kullanır)
  let rainAt = 0;
  function rainRefresh() { if (!N.rain.ok || !SET.rain || rainBusy || Date.now() - rainAt < 15 * 60 * 1000) return; rainAt = Date.now(); rainStart(); }
  function liveChanged() { applyFlow(); if (S.route) { S.route.liveKey = null; renderRoute(); } }
  $('#ttSave').addEventListener('click', async () => {
    const key = $('#ttKey').value.trim(), st = $('#ttState'), b = $('#ttSave');
    SET.ttKey = key; saveSet();
    if (!key) { st.textContent = L('Anahtar silindi.'); liveChanged(); return; }
    b.disabled = true; st.textContent = L('Deneniyor…');
    try { await TRAFFIC.check(key); st.textContent = L('Anahtar çalışıyor, canlı trafik açık.'); } catch (e) { st.textContent = liveErrTxt(e); }
    b.disabled = false; liveChanged();
  });
  if (!N.store.get('introDone', false) && !DEMO) $('#intro').hidden = false;
  const introDone = () => { N.store.set('introDone', true); $('#intro').hidden = true; };
  $('#introSkip').addEventListener('click', introDone);
  $('#introLoc').addEventListener('click', () => { introDone(); $('#locBtn').click(); });

  /* ---------- Android geri tuşu ---------- */
  N.onBack(() => {
    if (!$('#settings').hidden) { $('#settings').hidden = true; return true; }
    if (!$('#gmPaste').hidden) { $('#gmPaste').hidden = true; return true; }
    if (!$('#intro').hidden) { introDone(); return true; }
    for (const w of Object.keys(sugg)) if (sugg[w].open()) { sugg[w].close(); document.activeElement.blur(); return true; }
    if (S.picking) { setPicking(null); setSheet('half'); return true; }
    if (!$('#legend').hidden) { $('#legend').hidden = true; return true; }
    // rota sonucundayken geri: düzenlemedeyse sonuca dön, değilse sonucu kapatıp forma dön (yolculuk sürerken değil)
    if (S.mode === 'route' && S.route && !TRIP.on) {
      if (!$('#routeForm').classList.contains('done')) showResult(); else clearRoute(false);
      return true;
    }
    if (!wide() && S.sheet !== 'peek') { setSheet('peek'); return true; }
    if (S.mode === 'route') { setMode('explore'); return true; }
    if (playTm) { stopPlay(); return true; }
    if (S.sel) { clearSel(); return true; }
    return false;
  });
  N.onResume(() => { const n = T.floorHour(T.now()); if (S.t < n) setT(n); buildDays(); setT(S.t); refreshExplore(); scheduleReminders(false); rainRefresh(); });
  setTimeout(() => { scheduleReminders(false); rainRefresh(); }, 6000);

  /* ---------- Başlangıç ---------- */
  N.theme(isDark());
  buildDays(); setT(S.t); setDep(S.dep, '0'); renderLegend(); renderRoutePeek(); renderRecent(); renderSaved(); renderVias(); banner();
  sheet.dataset.state = 'peek';
  requestAnimationFrame(() => {
    layoutSheet();
    const cc = curCountry(), b = (COUNTRY.PACKED[cc] && COUNTRY.PACKED[cc].bbox) || SET.cbox || COUNTRY.PACKED.TR.bbox;
    fitCountry(b, 0);
  });
  COUNTRY.loadWorld().then(() => { if (curCountry() !== 'TR') applyCountry(false); silentDetect(); }).catch(() => {});
  WX.st.onUpdate = () => { renderExplore(); if (S.route && S.route.rows) renderRoute(); banner(); };
  // Rozetler gömülü fontla çizilsin diye önce font yüklenir
  const fontsReady = (document.fonts ? Promise.race([document.fonts.load('700 15px "Hanken Grotesk"'), new Promise((r) => setTimeout(r, 1500))]) : Promise.resolve()).catch(() => {});
  window.__fontsP = fontsReady;
  Promise.all([loadIl(), fontsReady]).then(() => { if (styleReady) addLayers(); });
  // Tarayıcı / iPhone sürümü: çevrimdışı açılış için service worker (Android uygulamasında dosyalar zaten cihazda)
  if (!N.isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  window.__app = { map, S, SET, setMode, setT, setEnd, places, computeRoute, setSheet, applyCountry, renderVias, ptPlaces, curCountry, detected };
}
