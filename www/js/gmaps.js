/* Google Haritalar köprüsü: rotayı Google Maps'te açma bağlantısı ve paylaşılan Google Maps bağlantısını okuma.
   Google'ın trafik verisi okunmaz; trafik, kullanıcı rotayı Google Maps'te açtığında orada görülür. */
(function () {
  const LL = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*\+?(-?\d{1,3}(?:\.\d+)?)\s*$/;
  const okLL = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const SHORT = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/i;
  const HERE = /^(konumum|mevcut konum|konumunuz|my location|your location|current location)$/i;

  /** Metnin içindeki ilk Google Maps bağlantısı (paylaşım metni "Yer adı\nhttps://maps.app.goo.gl/..." gibi gelir) */
  function findUrl(text) {
    const all = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
    const ok = all.map((u) => u.replace(/[).,;]+$/, '')).filter((u) => {
      try { const h = new URL(u).hostname; return SHORT.test(h) || /(^|\.)google\.[a-z.]+$/i.test(h) || /^maps\.google\./i.test(h); } catch (e) { return false; }
    });
    return ok[0] || null;
  }
  const isShort = (u) => { try { const x = new URL(u); return SHORT.test(x.hostname) && !/^\/maps\/dir/.test(x.pathname); } catch (e) { return false; } };

  /** Onay sayfası (consent.google.com?continue=...) gibi ara adımlardan asıl adrese in */
  function unwrap(u) {
    for (let k = 0; k < 3; k++) {
      let x; try { x = new URL(u); } catch (e) { return u; }
      const c = x.searchParams.get('continue') || x.searchParams.get('link') || (/^\/url$/.test(x.pathname) && (x.searchParams.get('q') || x.searchParams.get('url')));
      if (c && /^https?:/i.test(c) && c !== u) u = c; else return u;
    }
    return u;
  }

  const dec = (s) => { try { return decodeURIComponent(String(s).replace(/\+/g, ' ')); } catch (e) { return String(s); } };
  /** "41.0,28.9" ya da yer adı -> durak */
  function stopOf(s) {
    s = dec(s).trim(); if (!s) return null;
    const m = s.match(LL);
    if (m && okLL(+m[1], +m[2])) return { lat: +m[1], lon: +m[2], name: null };
    if (HERE.test(s)) return { here: true };
    return { name: s };
  }

  /** Google Maps adresinden duraklar. Dönen: { stops: [{lat?, lon?, name?, here?}], dir: bool } ya da null */
  function parse(u) {
    let x; try { x = new URL(unwrap(u)); } catch (e) { return null; }
    const host = x.hostname, path = x.pathname, q = x.searchParams;
    if (!/(^|\.)google\.[a-z.]+$/i.test(host) && !/^maps\.google\./i.test(host)) return null;

    // 1) Resmi biçim: /maps/dir/?api=1&origin=..&destination=..&waypoints=a|b
    if (/\/maps\/dir\/?$/.test(path) && (q.get('destination') || q.get('daddr'))) {
      const o = q.get('origin') || q.get('saddr'), d = q.get('destination') || q.get('daddr');
      const w = (q.get('waypoints') || '').split('|').filter(Boolean);
      const stops = [o ? stopOf(o) : { here: true }, ...w.map(stopOf), stopOf(d)].filter(Boolean);
      return { stops, dir: true };
    }
    // Eski biçim: maps.google.com/maps?saddr=..&daddr=a+to:b
    if (q.get('daddr')) {
      const parts = q.get('daddr').split(/\s*\+?to:\s*/i);
      const stops = [q.get('saddr') ? stopOf(q.get('saddr')) : { here: true }, ...parts.map(stopOf)].filter(Boolean);
      return { stops, dir: true };
    }

    // 2) Uygulamadan paylaşılan biçim: /maps/dir/A/B/C/@lat,lon,z/data=!4m..!1m5!1m1!1s..!2m2!1dLON!2dLAT..
    const dm = path.match(/\/maps\/dir\/(.+)$/);
    if (dm) {
      const segs = []; let data = '';
      dm[1].split('/').forEach((s, i) => {
        if (i === 0 && !s) { segs.push('Konumum'); return; } // boş başlangıç: anlık konum
        if (s.startsWith('@')) return;
        if (s.startsWith('data=')) { data = s.slice(5); return; }
        if (s.startsWith('am=') || !s) return;
        segs.push(s);
      });
      const stops = segs.map(stopOf).filter(Boolean);
      // data içindeki koordinatlar sırayla, koordinatı olmayan (adla gelen) duraklara aittir
      const co = []; const re = /!1d(-?\d+(?:\.\d+)?)!2d(-?\d+(?:\.\d+)?)/g; let m;
      while ((m = re.exec(data || dec(x.href)))) co.push({ lon: +m[1], lat: +m[2] });
      const named = stops.filter((s) => s.name && s.lat == null);
      if (co.length === named.length) named.forEach((s, i) => { if (okLL(co[i].lat, co[i].lon)) Object.assign(s, co[i]); });
      if (stops.length === 1) stops.unshift({ here: true }); // yalnızca varış: başlangıç konumdur
      return stops.length >= 2 ? { stops, dir: true } : null;
    }

    // 3) Tek yer: /maps/place/Ad/@lat,lon  ya da  ?q=lat,lon  ya da  /maps/search/lat,lon
    let name = null, pt = null;
    const pm = path.match(/\/maps\/(?:place|search)\/([^/]+)/);
    if (pm) { const s = stopOf(pm[1]); if (s && s.lat != null) pt = s; else if (s && s.name) name = s.name; }
    const qq = q.get('q') || q.get('query') || q.get('ll') || q.get('center');
    if (!pt && qq) { const s = stopOf(qq); if (s && s.lat != null) pt = s; else if (s && s.name && !name) name = s.name; }
    const d3 = [...dec(x.href).matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)].pop(); // yerin kendi koordinatı
    if (!pt && d3 && okLL(+d3[1], +d3[2])) pt = { lat: +d3[1], lon: +d3[2] };
    const at = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/); // harita merkezi (en zayıf ipucu)
    if (!pt && at && okLL(+at[1], +at[2])) pt = { lat: +at[1], lon: +at[2] };
    if (!pt && !name) return null;
    return { stops: [{ here: true }, Object.assign({ name }, pt || {})], dir: false };
  }

  /** Rotayı Google Maps'te açan resmi bağlantı (https://developers.google.com/maps/documentation/urls).
      stops: [{lat, lon, kind}] — başlangıç 'gps' ise origin boş bırakılır, Google Maps anlık konumu kullanır. */
  function dirUrl(stops) {
    const c = (p) => `${(+p.lat).toFixed(6)},${(+p.lon).toFixed(6)}`;
    const a = stops[0], b = stops[stops.length - 1], via = stops.slice(1, -1);
    const q = new URLSearchParams({ api: '1' });
    if (a && a.kind !== 'gps') q.set('origin', c(a));
    q.set('destination', c(b));
    if (via.length) q.set('waypoints', via.map(c).join('|'));
    q.set('travelmode', 'driving');
    return 'https://www.google.com/maps/dir/?' + q.toString().replace(/%2C/g, ',').replace(/%7C/g, '|');
  }

  window.GMAPS = { findUrl, isShort, unwrap, parse, dirUrl };
})();
