/* Rota Hava Durumu — arayüz ve harita (mobil öncelikli) */
{
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => document.querySelectorAll(s);
  const T = U.time, ZD = 7.2, N = window.NATIVE;
  const STYLES = { light: window.MAPSTYLE.light, dark: window.MAPSTYLE.dark }; // sadeleştirilmiş, uygulamaya gömülü
  const FALLBACK = (dark) => ({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': dark ? '#1b1f23' : '#eef1f3' } }] });
  const DEMO = /[?&]demo\b/.test(location.search);

  /* ---------- Ayarlar ---------- */
  const SET = Object.assign({ theme: 'system', km: 20, rest: 0 }, N.store.get('settings', {}));
  const saveSet = () => N.store.set('settings', SET);
  const mqDark = matchMedia('(prefers-color-scheme: dark)');
  const isDark = () => SET.theme === 'dark' || (SET.theme === 'system' && mqDark.matches);

  /* ---------- Yerler ---------- */
  const places = new Map();
  TR_PLACES.iller.forEach(([id, ad, , lon, lat]) => places.set(id, { id, ad, il: ad, lon, lat, kind: 'il' }));
  TR_PLACES.ilceler.forEach(([id, ad, il, lon, lat]) => places.set(id, { id, ad, il, lon, lat, kind: 'ilce' }));
  const ilList = [...places.values()].filter((p) => p.kind === 'il');
  const ilceList = [...places.values()].filter((p) => p.kind === 'ilce');
  const searchIdx = [...places.values()].map((p) => ({ p, k: U.norm(p.ad), k2: U.norm(p.ad + ' ' + p.il) }));
  const ilceByName = new Map(ilceList.map((p) => [p.il + '|' + p.ad, p]));

  /* İlçe sınırları (530 KB) ilk açılışı yavaşlatmasın diye gerektiğinde yüklenir */
  let ilceP = null;
  function loadIlce() {
    if (window.TR_SHAPES && TR_SHAPES.ilceler) return Promise.resolve();
    if (!ilceP) ilceP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'data/shapes-ilce.js'; s.onload = res; s.onerror = () => { ilceP = null; rej(new Error('İlçe verisi yüklenemedi')); }; document.head.appendChild(s); });
    return ilceP;
  }
  let ilP = null;
  function loadIl() {
    if (window.TR_SHAPES && TR_SHAPES.iller) return Promise.resolve();
    if (!ilP) ilP = new Promise((res) => { const s = document.createElement('script'); s.src = 'data/shapes-il.js'; s.onload = res; document.head.appendChild(s); });
    return ilP;
  }

  /* ---------- Durum ---------- */
  const today0 = () => T.dayStart(T.now());
  const S = { mode: 'explore', t: T.floorHour(T.now()), sel: null, from: null, to: null,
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
  function banner() {
    const el = $('#banner');
    const msg = !navigator.onLine ? 'Çevrimdışı · kayıtlı veriler gösteriliyor' : loadingN > 0 ? 'Hava verisi yükleniyor…' : WX.st.limited === 'daily' ? 'Servis sınırı · kayıtlı veriler gösteriliyor' : DEMO ? 'Demo modu · yapay veri' : '';
    el.hidden = !msg; el.textContent = msg;
  }
  let lastErrAt = 0;
  function dataError(e, retry) {
    banner();
    if (navigator.onLine === false || Date.now() - lastErrAt < 20000) return;
    lastErrAt = Date.now();
    toast(e.message || 'Hava verisi alınamadı', { err: !e.limit, retry: e.limit === 'daily' ? null : retry });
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
    container: 'map', style: STYLES[curStyle], center: [35.2, 39.1], zoom: innerWidth < 600 ? 4.6 : 5.3, minZoom: 4, maxZoom: 13,
    maxBounds: [[18, 30], [52, 47]], attributionControl: false, dragRotate: false, pitchWithRotate: false,
    maxTileCacheSize: 60, fadeDuration: 0, refreshExpiredTiles: false, pixelRatio: Math.min(2, devicePixelRatio || 1),
  });
  map.touchZoomRotate.disableRotation();
  if (innerWidth >= 900) map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Hava: Open-Meteo.com · Sınırlar: OSM, Overture (ODbL)' }), 'bottom-left');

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
    if (map.getSource('il') || !window.TR_SHAPES || !TR_SHAPES.iller) return;
    const dk = isDark();
    firstSym = (map.getStyle().layers.find((l) => l.type === 'symbol') || {}).id;
    map.addSource('il', { type: 'geojson', data: TR_SHAPES.iller });
    ['wxil', 'wxilce', 'rline', 'rpts', 'ends'].forEach((s) => map.addSource(s, { type: 'geojson', data: EMPTY }));
    map.addLayer({ id: 'il-fill', type: 'fill', source: 'il', maxzoom: ZD, paint: { 'fill-color': fillColor, 'fill-opacity': dk ? 0.38 : 0.5 } }, firstSym);
    map.addLayer({ id: 'il-line', type: 'line', source: 'il', paint: { 'line-color': dk ? '#8b97a3' : '#4b5560', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.6, 9, 1.6], 'line-opacity': 0.7 } }, firstSym);
    map.addLayer({ id: 'sel-il-line', type: 'line', source: 'il', filter: ['==', ['id'], -1], paint: { 'line-color': '#1652c0', 'line-width': 3 } });
    const sym = (id, src, extra) => map.addLayer(Object.assign({ id, type: 'symbol', source: src,
      layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': false, 'icon-padding': 1, 'symbol-sort-key': ['get', 'rank'] } }, extra));
    sym('wx-il', 'wxil', { maxzoom: ZD });
    sym('wx-ilce', 'wxilce', { minzoom: ZD });
    map.addLayer({ id: 'r-case', type: 'line', source: 'rline', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dk ? '#0d0f11' : '#fff', 'line-width': 10 } });
    map.addLayer({ id: 'r-line', type: 'line', source: 'rline', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'c'], 'line-width': 6 } });
    map.addLayer({ id: 'r-dash', type: 'line', source: 'rline', filter: ['>=', ['get', 'lvl'], 3], paint: { 'line-color': '#4a0606', 'line-width': 2, 'line-dasharray': [1.5, 1.5] } });
    map.addLayer({ id: 'r-hl', type: 'circle', source: 'rpts', paint: { 'circle-radius': ['case', ['boolean', ['feature-state', 'hl'], false], 11, 5], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } });
    map.addLayer({ id: 'r-pts', type: 'symbol', source: 'rpts', layout: { 'icon-image': ['get', 'icon'], 'icon-anchor': 'bottom', 'icon-offset': [0, -8], 'icon-allow-overlap': false, 'icon-padding': 2, 'symbol-sort-key': ['get', 'rank'] } });
    map.addLayer({ id: 'ends', type: 'circle', source: 'ends', paint: { 'circle-radius': 8, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } });
    if (TR_SHAPES.ilceler) addIlceLayers();
    applyMode(); renderExplore(); refreshExplore();
    if (S.route) drawRoute();
    drawEnds();
  }
  function addIlceLayers() {
    if (!ready() || map.getSource('ilce')) return;
    const dk = isDark();
    map.addSource('ilce', { type: 'geojson', data: TR_SHAPES.ilceler });
    map.addLayer({ id: 'ilce-fill', type: 'fill', source: 'ilce', minzoom: ZD, paint: { 'fill-color': fillColor, 'fill-opacity': dk ? 0.32 : 0.42 } }, 'il-line');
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
  function visiblePlaces() {
    if (map.getZoom() < ZD) return ilList;
    const b = map.getBounds(), pad = 0.1;
    return ilceList.filter((p) => p.lon > b.getWest() - pad && p.lon < b.getEast() + pad && p.lat > b.getSouth() - pad && p.lat < b.getNorth() + pad);
  }
  let reqSeq = 0;
  async function refreshExplore() {
    if (!ready() || S.mode !== 'explore') return;
    if (map.getZoom() >= ZD - 0.6) loadIlce().then(addIlceLayers).catch(() => {});
    const list = visiblePlaces(), seq = ++reqSeq;
    renderExplore();
    try { const r = await busy(WX.load(list)); if (r.error) dataError(r.error, refreshExplore); }
    catch (e) { dataError(e, refreshExplore); }
    if (seq === reqSeq) renderExplore();
  }
  const fsCache = new Map();
  const nameZoom = () => (innerWidth < 600 ? 6.0 : 5.6);
  function renderExplore() {
    if (!ready()) return;
    const z = map.getZoom(), feats = { il: [], ilce: [] }, keep = new Set(), showIl = z >= nameZoom();
    const paint = (kind, list) => {
      if (!map.getSource(kind)) return;
      list.forEach((p) => {
        const e = WX.mem.get(p.id); if (!e) return;
        const v = WX.at(e, S.t);
        const tv = v ? Math.round(v.temperature_2m * 2) / 2 : null, fk = kind + p.id;
        if (fsCache.get(fk) !== tv) { fsCache.set(fk, tv); map.setFeatureState({ source: kind, id: +p.id.slice(1) }, { t: tv }); }
        if (!v) return;
        const w = U.wx(v.weather_code, U.isNight(p.lat, p.lon, S.t));
        const icon = `b|${w.e}|${U.deg(v.temperature_2m)}|${kind === 'il' ? (showIl ? p.ad : '') : p.ad}||`;
        keep.add(icon);
        feats[kind].push({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lon, p.lat] }, properties: { id: p.id, icon, rank: 0 } });
      });
    };
    if (z < ZD) paint('il', ilList); else paint('ilce', visiblePlaces());
    map.getSource('wxil').setData({ type: 'FeatureCollection', features: feats.il });
    map.getSource('wxilce').setData({ type: 'FeatureCollection', features: feats.ilce });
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
      b.className = 'chip'; b.textContent = d === 0 ? 'Bugün' : d === 1 ? 'Yarın' : T.dayShort(t0 + 43200);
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
    const day = d === 0 ? 'Bugün' : d === 1 ? 'Yarın' : T.dayShort(S.t);
    el.innerHTML = CLOCK + '<span>' + (now ? 'Şimdi · ' + T.hm(S.t) : day + ' ' + T.hm(S.t)) + '</span>';
    el.classList.toggle('future', !now);
    el.setAttribute('aria-label', now ? 'Gösterilen saat: şimdi' : `Gösterilen saat: ${day} ${T.hm(S.t)}. Şimdiye dönmek için dokun`);
  }
  $('#timeChip').addEventListener('click', () => { if (S.t !== T.floorHour(T.now())) { stopPlay(); setT(T.floorHour(T.now())); } else setSheet('half'); });
  let playTm = null;
  const playIcon = (on) => ($('#play').innerHTML = on ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>');
  function stopPlay() { if (playTm) { clearTimeout(playTm); playTm = null; playIcon(false); $('#play').setAttribute('aria-label', 'Oynat'); } }
  function playStep() {
    const b = S.t; setT(S.t + 3600);
    if (S.t === b) return stopPlay();
    map.once('idle', () => { if (playTm) playTm = setTimeout(playStep, 350); }); // harita çizimini bitirmeden ilerleme
    map.triggerRepaint();
  }
  $('#play').addEventListener('click', () => {
    if (playTm) return stopPlay();
    playIcon(true); $('#play').setAttribute('aria-label', 'Durdur');
    playTm = setTimeout(playStep, 0);
  });

  /* Detay */
  function selectOutline() {
    const p = S.sel;
    if (map.getLayer('sel-line')) map.setFilter('sel-line', ['==', ['id'], p && p.kind === 'ilce' ? +p.id.slice(1) : -1]);
    if (map.getLayer('sel-il-line')) map.setFilter('sel-il-line', ['==', ['id'], p && p.kind === 'il' ? +p.id.slice(1) : -1]);
  }
  async function select(p, open = true) {
    S.sel = p; selectOutline(); renderDetail();
    if (open && S.sheet === 'peek') setSheet('half');
    if (!WX.mem.has(p.id)) { try { await busy(WX.load([p])); } catch (e) { toast(e.message, { err: true, retry: () => select(p, false) }); } renderDetail(); renderExplore(); }
  }
  function clearSel() { S.sel = null; selectOutline(); $('#selLine').hidden = true; $('#detail').innerHTML = '<p class="empty">Bir il ya da ilçeye dokunun.</p>'; }
  function renderDetail(textOnly) {
    const p = S.sel, el = $('#detail'); if (!p) return;
    const e = WX.mem.get(p.id), v = WX.at(e, S.t), w = U.wx(v && v.weather_code, U.isNight(p.lat, p.lon, S.t)), rk = U.risk(v);
    const sub = p.kind === 'il' ? 'İl merkezi' : `${p.il}`;
    const sl = $('#selLine'); sl.hidden = false;
    sl.innerHTML = `<span>${w.e}</span><b>${U.esc(p.ad)}</b><span>${v ? U.deg(v.temperature_2m) : '…'}</span><span class="rk" style="color:${rk.lvl === 1 ? 'var(--r1t)' : U.RISK_COLORS[rk.lvl]}">${U.RISK_SHAPES[rk.lvl]} ${U.RISK_LABELS[rk.lvl]}</span>`;
    el.className = 'detail';
    el.innerHTML = `<h2>${U.esc(p.ad)}</h2><p class="sub">${U.esc(sub)} · ${U.esc(T.full(S.t))}</p>` + (v ? `
      <div class="now"><span class="emo">${w.e}</span><span class="t">${U.deg(v.temperature_2m)}</span>
        <span class="d">${U.esc(w.t)}<br>Hissedilen ${U.deg(v.apparent_temperature)}</span></div>
      <p class="verdict" style="border-color:${U.RISK_COLORS[rk.lvl]}"><b>${U.RISK_SHAPES[rk.lvl]} Sürüş: ${U.RISK_LABELS[rk.lvl]}</b>${rk.reasons.length ? ' · ' + rk.reasons.map((r) => U.esc(r.why)).join(', ') : ''}</p>
      <div class="kv">
        <div><b>%${Math.round(v.precipitation_probability || 0)} · ${(v.precipitation || 0).toFixed(1)} mm</b><span>Yağış olasılığı · miktar</span></div>
        <div><b>${Math.round(v.wind_speed_10m || 0)} / ${Math.round(v.wind_gusts_10m || 0)} km/s</b><span>Rüzgar / hamle</span></div>
        <div><b>${v.visibility == null ? '–' : v.visibility >= 10000 ? '10+ km' : (v.visibility / 1000).toFixed(1) + ' km'}</b><span>Görüş</span></div>
        <div><b>${(v.snowfall || 0) > 0 ? (v.snowfall).toFixed(1) + ' cm' : 'Yok'}</b><span>Kar / saat</span></div>
      </div>
      <div class="fig"><svg id="chart" role="img" aria-label="7 günlük saatlik sıcaklık ve yağış grafiği"></svg></div>
      <p class="figcap">Sıcaklık çizgisi, yağış çubukları. Dokunarak saati seç.</p>` : `<p class="empty">${e ? 'Bu saat için tahmin yok.' : 'Yükleniyor…'}</p>`) + `
      <div class="row-btns"><button class="btn" id="asFrom">Buradan çık</button><button class="btn" id="asTo">Buraya git</button></div>`;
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
      await loadIlce().catch(() => {});
      const d = ROUTE.whereIs(ev.lngLat.lng, ev.lngLat.lat);
      setEnd(S.picking, { id: 'pick', ad: d.ad, il: d.il, lon: ev.lngLat.lng, lat: ev.lngLat.lat, kind: 'pick' });
      setPicking(null); setSheet('half'); return;
    }
    const box = [[ev.point.x - 10, ev.point.y - 10], [ev.point.x + 10, ev.point.y + 10]];
    if (S.mode === 'route') {
      const f = map.queryRenderedFeatures(box, { layers: ['r-pts', 'r-hl'] })[0];
      if (f) { setHL(f.properties.i, true); if (S.sheet === 'peek') setSheet('half'); } else if (S.sheet !== 'peek') setSheet('peek');
      return;
    }
    const sym = map.queryRenderedFeatures(box, { layers: ['wx-il', 'wx-ilce'].filter((l) => map.getLayer(l)) })[0];
    const f = sym || map.queryRenderedFeatures(ev.point, { layers: ['il-fill', 'ilce-fill'].filter((l) => map.getLayer(l)) })[0];
    if (!f) { if (S.sheet !== 'peek') setSheet('peek'); return; }
    const p = places.get(f.properties.id) || places.get((f.layer.id === 'il-fill' ? 'p' : 'd') + f.id);
    if (p) select(p);
  });

  /* ---------- Konum ---------- */
  async function myLocation() {
    const btn = $('#locBtn'); btn.classList.add('busy');
    try {
      const pos = await N.locate();
      await loadIlce().catch(() => {});
      const d = ROUTE.whereIs(pos.lon, pos.lat);
      return { pos, d, place: ilceByName.get(d.il + '|' + d.ad) };
    } finally { btn.classList.remove('busy'); }
  }
  $('#locBtn').addEventListener('click', async () => {
    try {
      const { pos, d, place } = await myLocation();
      if (S.mode === 'route') { setEnd('from', { id: 'gps', ad: 'Konumum', il: `${d.ad}, ${d.il}`, lon: pos.lon, lat: pos.lat, kind: 'gps' }); setSheet('half'); return; }
      map.flyTo({ center: [pos.lon, pos.lat], zoom: Math.max(map.getZoom(), ZD + 0.6), duration: 900 });
      if (place) select(place, false);
    } catch (e) { toast(e.denied ? 'Konum izni verilmedi. Ayarlardan izin verebilirsiniz.' : 'Konum alınamadı.', { err: !e.denied }); }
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
    vis(['r-case', 'r-line', 'r-dash', 'r-hl', 'r-pts', 'ends'], !ex);
  }
  $$('.seg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));

  /* Lejant */
  function renderLegend() {
    $('#legChip').textContent = S.mode === 'explore' ? '°C' : 'Risk';
    $('#legend').innerHTML = S.mode === 'explore'
      ? '<b>Sıcaklık</b><i class="ramp"></i><span class="lr"><span>−10°</span><span>0°</span><span>10°</span><span>20°</span><span>30°+</span></span>'
      : '<b>Sürüş riski</b><div class="rk">' + U.RISK_LABELS.map((l, i) => `<i class="sw" style="background:${U.RISK_COLORS[i]}"></i><span>${U.RISK_SHAPES[i]} ${l}</span>`).join('') + '</div><p class="muted" style="margin:6px 0 0">Kesik çizgi: tehlikeli bölüm</p>';
  }
  $('#legChip').addEventListener('click', () => { const l = $('#legend'); l.hidden = !l.hidden; $('#legChip').setAttribute('aria-expanded', !l.hidden); });

  /* ---------- Rota formu ---------- */
  const labelOf = (p) => (p.kind === 'il' ? p.ad : p.kind === 'gps' ? `Konumum (${p.il})` : `${p.ad}, ${p.il}`);
  const shortOf = (p) => (p.kind === 'gps' ? 'Konumum' : p.ad);
  function setEnd(which, p) { S[which] = p; $('#' + which).value = labelOf(p); drawEnds(); }
  function drawEnds() {
    if (!ready()) return;
    const f = [];
    if (S.from) f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [S.from.lon, S.from.lat] }, properties: { c: '#14181c' } });
    if (S.to) f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [S.to.lon, S.to.lat] }, properties: { c: '#1652c0' } });
    map.getSource('ends').setData({ type: 'FeatureCollection', features: f });
  }
  function search(q) {
    const k = U.norm(q.trim()); if (!k) return [];
    const a = [], b = [];
    for (const s of searchIdx) { if (s.k.startsWith(k)) a.push(s.p); else if (s.k2.includes(k)) b.push(s.p); }
    const ord = (x, y) => (x.kind === y.kind ? x.ad.localeCompare(y.ad, 'tr') : x.kind === 'il' ? -1 : 1);
    return a.sort(ord).concat(b.sort(ord)).slice(0, 8);
  }
  const GPS_ITEM = { id: 'gps?', ad: '📍 Konumum', il: 'GPS', kind: 'gpsq' };
  const sugg = {};
  ['from', 'to'].forEach((which) => {
    const inp = $('#' + which), ul = inp.parentElement.querySelector('.sugg');
    let items = [], cur = -1;
    const render = () => { ul.innerHTML = items.map((p, i) => `<li role="option" data-i="${i}" aria-selected="${i === cur}">${U.esc(p.ad)} <small>${p.kind === 'il' ? 'İl' : U.esc(p.il)}</small></li>`).join(''); };
    const close = () => { items = []; render(); };
    sugg[which] = { close, open: () => items.length > 0 };
    const choose = async (i) => {
      const p = items[i]; close(); if (!p) return;
      if (p.kind === 'gpsq') {
        try { const { pos, d } = await myLocation(); setEnd(which, { id: 'gps', ad: 'Konumum', il: `${d.ad}, ${d.il}`, lon: pos.lon, lat: pos.lat, kind: 'gps' }); }
        catch (e) { toast(e.denied ? 'Konum izni verilmedi.' : 'Konum alınamadı.'); }
      } else setEnd(which, p);
      inp.blur();
    };
    inp.addEventListener('focus', () => { if (S.sheet !== 'full') setSheet('full'); if (!inp.value) { items = [GPS_ITEM]; cur = -1; render(); } });
    inp.addEventListener('input', () => { S[which] = null; items = search(inp.value); if (!inp.value) items = [GPS_ITEM]; cur = items.length ? 0 : -1; render(); });
    inp.addEventListener('keydown', (e) => {
      if (!items.length) return;
      if (e.key === 'ArrowDown') { cur = (cur + 1) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { cur = (cur - 1 + items.length) % items.length; render(); e.preventDefault(); }
      else if (e.key === 'Enter') { choose(Math.max(0, cur)); e.preventDefault(); }
      else if (e.key === 'Escape') close();
    });
    inp.addEventListener('blur', () => setTimeout(close, 180));
    ul.addEventListener('pointerdown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); choose(+li.dataset.i); } });
  });
  $('#swap').addEventListener('click', () => { const a = S.from, b = S.to; S.from = S.to = null; $('#from').value = $('#to').value = ''; if (b) setEnd('from', b); if (a) setEnd('to', a); if (S.route && a && b) computeRoute(); });
  function setPicking(which) {
    S.picking = which;
    $$('.pick').forEach((b) => b.classList.toggle('on', b.dataset.pick === which));
    $('#pickhint').hidden = !which;
    $('#pickhint').textContent = which === 'from' ? 'Başlangıç için haritaya dokunun' : 'Varış için haritaya dokunun';
    if (which) setSheet('peek');
  }
  $$('.pick').forEach((b) => b.addEventListener('click', () => setPicking(S.picking === b.dataset.pick ? null : b.dataset.pick)));

  /* Kalkış */
  function setDep(t, key) {
    S.dep = t; S.depKey = key || null;
    $('#dep').value = T.toLocalInput(t);
    $$('#depChips .chip').forEach((b) => b.classList.toggle('on', b.dataset.dep === key || (b.id === 'depCustom' && !key)));
    $('#depCustom').firstChild.textContent = key ? 'Özel…' : T.full(t);
    if (S.route) renderRoute();
  }
  $$('#depChips button').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.dep, now = Math.ceil(T.now() / 900) * 900;
    setDep(k === 'tom7' ? today0() + 86400 + 7 * 3600 : now + +k * 3600, k);
  }));
  $('#dep').addEventListener('change', (e) => { const t = T.fromLocalInput(e.target.value); if (t) setDep(t, null); });

  /* Son rotalar */
  function renderRecent() {
    const r = N.store.get('recent', []).filter((x) => places.has(x.a) && places.has(x.b));
    $('#recent').innerHTML = r.length ? 'Son rotalar: ' + r.map((x, i) => `<button type="button" class="chip" data-i="${i}">${U.esc(places.get(x.a).ad)} → ${U.esc(places.get(x.b).ad)}</button>`).join('') : '';
    $$('#recent .chip').forEach((b) => b.addEventListener('click', () => { const x = r[+b.dataset.i]; setEnd('from', places.get(x.a)); setEnd('to', places.get(x.b)); computeRoute(); }));
  }
  function remember() {
    if (!places.has(S.from.id) || !places.has(S.to.id)) return;
    const r = N.store.get('recent', []).filter((x) => !(x.a === S.from.id && x.b === S.to.id));
    r.unshift({ a: S.from.id, b: S.to.id }); N.store.set('recent', r.slice(0, 4)); renderRecent();
  }

  $('#routeForm').addEventListener('submit', (e) => { e.preventDefault(); computeRoute(); });
  async function computeRoute() {
    ['from', 'to'].forEach((w) => { if (!S[w]) { const r = search($('#' + w).value); if (r[0]) setEnd(w, r[0]); } });
    if (!S.from || !S.to) { toast('Başlangıç ve varış seçin.'); return; }
    const go = $('#go'); go.disabled = true; go.textContent = 'Rota hesaplanıyor…';
    try {
      await loadIlce();
      const r = await busy(ROUTE.getRoute(S.from, S.to));
      const s = ROUTE.sample(r, SET.km);
      s.pts.forEach((p, i) => { p.i = i; p.id = `r${p.lat.toFixed(2)},${p.lon.toFixed(2)}`; const d = ROUTE.whereIs(p.lon, p.lat); p.ad = d.ad; p.il = d.il; });
      s.pts[0].ad = shortOf(S.from); s.pts[s.pts.length - 1].ad = shortOf(S.to);
      go.textContent = 'Hava verisi alınıyor…';
      // Model çözünürlüğü ~7-11 km: 8 km içindeki ilçe merkezinin verisini paylaş (keşif önbelleğiyle ortak, daha az çağrı)
      const req = new Map();
      s.pts.forEach((p) => {
        const n = ROUTE.nearestIlce(p.lon, p.lat);
        if (n && n.km <= 8) { p.wid = n.id; req.set(n.id, { id: n.id, lat: n.lat, lon: n.lon }); }
        else { const la = Math.round(p.lat * 20) / 20, lo = Math.round(p.lon * 20) / 20; p.wid = `r${la.toFixed(2)},${lo.toFixed(2)}`; req.set(p.wid, { id: p.wid, lat: la, lon: lo }); }
      });
      const wx = await busy(WX.load([...req.values()]));
      if (wx.error) dataError(wx.error, computeRoute);
      S.route = { s, wx, hl: -1 };
      remember(); renderRoute(); fitRoute(); setSheet('peek');
    } catch (err) { toast(err.message || 'Bir hata oluştu', { err: true, retry: computeRoute }); }
    finally { go.disabled = false; go.textContent = 'Rotadaki havayı göster'; }
  }

  /* ---------- Rota sonucu ---------- */
  function fitRoute() {
    const R = S.route; if (!R) return;
    const xs = R.s.coords.map((c) => c[0]), ys = R.s.coords.map((c) => c[1]);
    const bottom = wide() ? 40 : peekH() + 30, left = wide() ? 440 : 30;
    map.fitBounds([[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]], { padding: { top: 90, left, right: 40, bottom }, duration: 600 });
  }
  function renderRoute() {
    const R = S.route; if (!R) return;
    const opt = { rest: SET.rest };
    R.rows = ROUTE.evaluate(R.s, R.wx, S.dep, opt);
    R.rows.forEach((r) => {
      const w = U.wx(r.v && r.v.weather_code, U.isNight(r.lat, r.lon, r.eta));
      r.w = w; r.icon = `b|${w.e}|${U.deg(r.v && r.v.temperature_2m)}|${r.ad}|${U.RISK_COLORS[r.rk.lvl]}|${T.hm(r.eta)}`;
    });
    R.sc = ROUTE.score(R.rows);
    R.scan = ROUTE.scan(R.s, R.wx, T.floorHour(T.now()) + 3600, 48, opt);
    R.groups = ROUTE.groups(R.rows);
    R.warns = ROUTE.warnings(R.rows);
    $('#routeForm').classList.add('done');
    drawRoute(); renderRoutePeek(); renderRouteBody(); applyMode();
  }
  function drawRoute() {
    const R = S.route; if (!R || !ready() || !R.rows) return;
    const rows = R.rows, co = R.s.coords, segs = [];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i], lvl = Math.max(a.rk.lvl, b.rk.lvl);
      segs.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], ...co.slice(a.gi, b.gi), [b.lon, b.lat]] }, properties: { c: b.v ? U.RISK_COLORS[lvl] : '#9aa6b1', lvl } });
    }
    map.getSource('rline').setData({ type: 'FeatureCollection', features: segs });
    const n = rows.length;
    map.getSource('rpts').setData({ type: 'FeatureCollection', features: rows.map((r, i) => ({
      type: 'Feature', id: i, geometry: { type: 'Point', coordinates: [r.lon, r.lat] },
      properties: { i, c: U.RISK_COLORS[r.rk.lvl], icon: r.icon, rank: i === 0 || i === n - 1 ? 0 : r.rk.lvl >= 2 ? 1 : 2 } })) });
  }
  function renderRoutePeek() {
    const el = $('#rtPeek'), R = S.route;
    if (!R || !R.rows) {
      el.innerHTML = `<div class="rform"><div class="fake" id="fakeTo">Nereye gidiyorsun?</div></div>`;
      $('#fakeTo').onclick = () => { setSheet('full'); $(S.from ? '#to' : '#from').focus(); };
      return;
    }
    const rows = R.rows, last = rows[rows.length - 1], w = R.warns[0];
    el.innerHTML = `<div class="rpeek">
      <div class="rhead"><span><b>${T.hm(rows[0].eta)}</b> ${U.esc(shortOf(S.from))}</span><span><b>${T.hm(last.eta)}</b> ${U.esc(shortOf(S.to))}</span></div>
      <div class="strip" aria-hidden="true">${rows.slice(1).map((r, k) => `<i style="flex:${Math.max(1, r.sec - rows[k].sec)};background:${r.v ? U.RISK_COLORS[Math.max(r.rk.lvl, rows[k].rk.lvl)] : '#9aa6b1'}"></i>`).join('')}</div>
      <div class="rsum"><span>${Math.round(R.s.total / 1000)} km · ${T.dur(last.sec)} · ${U.esc(T.weekday(rows[0].eta))}</span>${w ? `<span class="w">${U.RISK_SHAPES[w.lvl]} ${U.esc(w.why)}, ${U.esc(w.from)} ${T.hm(w.t0)}</span>` : '<span class="w">● Önemli risk yok</span>'}</div>
    </div>`;
  }
  function renderRouteBody() {
    const R = S.route, el = $('#routeOut'), rows = R.rows;
    const sc = R.scan, cur = R.sc.sc;
    let best = null; sc.forEach((x) => { if (!best || x.sc < best.sc - 1e-9) best = x; });
    const missing = rows.filter((r) => !r.v).length;
    const bestTxt = !best ? '' : cur > 0 && best.sc < cur * 0.7
      ? `<div class="bestbox"><p><b>${U.esc(T.full(best.dep))}</b> kalkışta ${best.sc < 0.05 ? 'önemli bir risk görünmüyor' : 'risk %' + Math.round((1 - best.sc / cur) * 100) + ' daha az'}.</p><button class="btn" id="applyBest">Uygula</button></div>`
      : `<div class="bestbox"><p>Seçtiğin kalkış, önümüzdeki 48 saatin en iyileri arasında.</p></div>`;
    el.innerHTML = `
      <div class="editbar"><b>${U.esc(shortOf(S.from))} → ${U.esc(shortOf(S.to))}</b><button type="button" class="chip" id="editRoute">Düzenle</button></div>
      <div class="warns">${R.warns.length ? R.warns.slice(0, 3).map((w) => `<div class="wcard" style="border-color:${U.RISK_COLORS[w.lvl]}"><b>${U.RISK_SHAPES[w.lvl]} ${U.esc(w.why)}</b><span>${U.esc(w.from === w.to ? w.from : w.from + ' → ' + w.to)} · ${T.hm(w.t0)}${w.t1 !== w.t0 ? '–' + T.hm(w.t1) : ''}</span></div>`).join('')
        : '<div class="wcard okcard"><b>● Yol boyunca önemli bir hava riski görünmüyor</b><span>Yine de yola çıkmadan önce kontrol edin.</span></div>'}</div>
      ${sc.length > 1 ? `<h3 class="sec-h">En iyi kalkış saati</h3>
      <div class="heat" id="heat">${sc.map((x, k) => { const h = T.hourOfDay(x.dep); return `<button type="button" data-dep="${x.dep}" class="${x === best ? 'star' : ''} ${Math.abs(x.dep - S.dep) < 1800 ? 'cur' : ''} ${h === 0 && k ? 'dayb' : ''}" style="background:${U.RISK_COLORS[x.worst]};opacity:${x.worst ? 0.55 + 0.45 * Math.min(1, x.sc / 4) : 0.85}" aria-label="${U.esc(T.full(x.dep))} kalkış, ${U.RISK_LABELS[x.worst]}">${h % 6 === 0 ? `<em>${h === 0 ? U.esc(T.weekday(x.dep)) : String(h).padStart(2, '0')}</em>` : ''}</button>`; }).join('')}</div>
      ${bestTxt}` : ''}
      <h3 class="sec-h">Yol çizelgesi</h3>
      <ol class="tl">${R.groups.map((g) => {
        const r = g.rep, v = r.v, c = v ? U.RISK_COLORS[g.lvl] : '#9aa6b1';
        return `<li data-i="${r.i}" style="--rc:${c}">
          <span class="tm">${T.hm(g.t0)}${g.t1 !== g.t0 ? `<small>–${T.hm(g.t1)}</small>` : ''}</span>
          <span class="rail"><i></i></span>
          <span class="nm">${U.esc(r.ad)}<small>${U.esc(r.il)} · ${Math.round(r.km)} km</small></span>
          <span class="wx">${v ? `${r.w.e} ${U.deg(v.temperature_2m)}<small>%${Math.round(v.precipitation_probability || 0)} · ${Math.round(v.wind_gusts_10m || 0)} km/s</small>` : '<small>Tahmin yok</small>'}</span>
          ${g.lvl > 0 ? `<span class="more"><b>${U.RISK_SHAPES[g.lvl]} ${U.esc(g.reasons.join(', '))}</b></span>` : v ? `<span class="more">${U.esc(r.w.t)}</span>` : ''}
        </li>`; }).join('')}</ol>
      <p class="note">Saatler tahmini varış saatidir${SET.rest ? `, her 2 saatte ${SET.rest} dk mola dahil` : ', mola hariç'}. Noktalar ~${SET.km} km aralıklı.${missing ? ` ${missing} nokta 7 günlük tahmin süresinin dışında.` : ''}</p>`;
    $('#editRoute').onclick = () => { $('#routeForm').classList.remove('done'); $('#from').focus(); };
    const ab = $('#applyBest'); if (ab) ab.onclick = () => setDep(best.dep, null);
    $$('#heat button').forEach((b) => b.addEventListener('click', () => setDep(+b.dataset.dep, null)));
    const curB = $('#heat .cur'); if (curB) curB.scrollIntoView({ block: 'nearest', inline: 'center' });
    $$('.tl li').forEach((li) => li.addEventListener('click', () => {
      const i = +li.dataset.i, r = S.route.rows[i]; setHL(i);
      map.easeTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 8), padding: { bottom: wide() ? 0 : innerHeight * 0.5, left: wide() ? 420 : 0 } });
    }));
  }
  function setHL(i, scroll) {
    const R = S.route; if (!R) return;
    if (R.hl >= 0 && ready()) map.setFeatureState({ source: 'rpts', id: R.hl }, { hl: false });
    R.hl = i; if (ready()) map.setFeatureState({ source: 'rpts', id: i }, { hl: true });
    const g = R.groups.find((x) => x.idx.includes(i));
    $$('.tl li').forEach((li) => { const on = g && +li.dataset.i === g.rep.i; li.classList.toggle('hl', on); if (on && scroll) li.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }

  /* ---------- Ayarlar, ilk açılış ---------- */
  function renderSettings() { $$('#settings [data-set]').forEach((g) => g.querySelectorAll('.chip').forEach((b) => b.classList.toggle('on', String(SET[g.dataset.set]) === b.dataset.v))); }
  $('#settingsBtn').addEventListener('click', () => { renderSettings(); $('#settings').hidden = false; });
  $('#setClose').addEventListener('click', () => ($('#settings').hidden = true));
  $('#settings').addEventListener('click', (e) => { if (e.target.id === 'settings') $('#settings').hidden = true; });
  $$('#settings [data-set] .chip').forEach((b) => b.addEventListener('click', () => {
    const k = b.parentElement.dataset.set, old = SET[k];
    SET[k] = k === 'theme' ? b.dataset.v : +b.dataset.v; saveSet(); renderSettings();
    if (k === 'theme') setTheme();
    if (k === 'rest' && S.route) renderRoute();
    if (k === 'km' && S.route && old !== SET.km) computeRoute();
  }));
  if (!N.store.get('introDone', false) && !DEMO) $('#intro').hidden = false;
  const introDone = () => { N.store.set('introDone', true); $('#intro').hidden = true; };
  $('#introSkip').addEventListener('click', introDone);
  $('#introLoc').addEventListener('click', () => { introDone(); $('#locBtn').click(); });

  /* ---------- Android geri tuşu ---------- */
  N.onBack(() => {
    if (!$('#settings').hidden) { $('#settings').hidden = true; return true; }
    if (!$('#intro').hidden) { introDone(); return true; }
    for (const w of ['from', 'to']) if (sugg[w].open()) { sugg[w].close(); document.activeElement.blur(); return true; }
    if (S.picking) { setPicking(null); setSheet('half'); return true; }
    if (!$('#legend').hidden) { $('#legend').hidden = true; return true; }
    if (!wide() && S.sheet !== 'peek') { setSheet('peek'); return true; }
    if (S.mode === 'route') { setMode('explore'); return true; }
    if (playTm) { stopPlay(); return true; }
    if (S.sel) { clearSel(); return true; }
    return false;
  });
  N.onResume(() => { const n = T.floorHour(T.now()); if (S.t < n) setT(n); buildDays(); setT(S.t); refreshExplore(); });

  /* ---------- Başlangıç ---------- */
  N.theme(isDark());
  buildDays(); setT(S.t); setDep(S.dep, '0'); renderLegend(); renderRoutePeek(); renderRecent(); banner();
  sheet.dataset.state = 'peek';
  requestAnimationFrame(() => {
    layoutSheet();
    map.fitBounds([[25.7, 35.8], [44.8, 42.1]], { padding: { top: 80, bottom: wide() ? 20 : peekH() + 10, left: wide() ? 430 : 8, right: 8 }, duration: 0 });
  });
  WX.st.onUpdate = () => { renderExplore(); if (S.route && S.route.rows) renderRoute(); banner(); };
  // Rozetler gömülü fontla çizilsin diye önce font yüklenir
  const fontsReady = (document.fonts ? Promise.race([document.fonts.load('700 15px "Hanken Grotesk"'), new Promise((r) => setTimeout(r, 1500))]) : Promise.resolve()).catch(() => {});
  window.__fontsP = fontsReady;
  Promise.all([loadIl(), fontsReady]).then(() => { if (styleReady) addLayers(); });
  window.__app = { map, S, setMode, setT, setEnd, places, computeRoute, setSheet };
}
