/* Google Haritalar ve Yandex Haritalar köprüsü: rotayı orada açan bağlantı ve oradan paylaşılan bağlantıyı okuma.
   İkisinden de trafik verisi okunmaz; trafik, kullanıcı rotayı orada açtığında görülür. */
(function () {
  const LL = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*\+?(-?\d{1,3}(?:\.\d+)?)\s*$/;
  const LL3 = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,2}(?:\.\d+)?)/; // boylam,enlem (Yandex ll)
  const okLL = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  const SHORT = /^(maps\.app\.goo\.gl|goo\.gl|g\.co)$/i;
  const HERE = /^(konumum|mevcut konum|konumunuz|my location|your location|current location)$/i;

  const YHOST = /^(www\.|maps\.)?yandex\.(com\.tr|[a-z]{2,3})$/i;
  const YPATH = /^\/(maps|harita|navi)(\/|$)/i;
  const isYandex = (u) => { try { const x = new URL(u); return YHOST.test(x.hostname) && (YPATH.test(x.pathname) || /^maps\./i.test(x.hostname)); } catch (e) { return false; } };

  /* Uygulamanın kendi paylaşım bağlantısı: site#rota=enlem,boylam,ad~…&k=kalkış (epoch sn).
     Duraklar # sonrasında durur, yani bağlantı açılırken sunucuya gönderilmez. */
  const SITE = 'https://nurullahaydogdu.github.io/rota-hava-durumu/';
  const isOwn = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/index\.html$/, '') === SITE && /^#rota=/.test(x.hash); } catch (e) { return false; } };
  /** stops: [{lat, lon, name}] */
  function shareUrl(stops, dep) {
    const nm = (s) => encodeURIComponent(String(s || '').replace(/[~,'()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40));
    return `${SITE}#rota=${stops.map((p) => `${(+p.lat).toFixed(5)},${(+p.lon).toFixed(5)},${nm(p.name)}`).join('~')}${dep ? '&k=' + Math.round(dep) : ''}`;
  }
  /** "#rota=…" -> { stops, dir, dep } ya da null */
  function parseShare(hash) {
    const m = /^#rota=([^&]+)(?:&k=(\d{9,11}))?/.exec(hash || ''); if (!m) return null;
    const stops = m[1].split(/~|%7E/i).map((s) => {
      const a = s.replace(/%2C/gi, ',').split(','), lat = parseFloat(a[0]), lon = parseFloat(a[1]);
      return okLL(lat, lon) ? { lat, lon, name: dec(a[2] || '').slice(0, 40) || null } : null;
    });
    return stops.length >= 2 && stops.every(Boolean) ? { stops, dir: true, dep: m[2] ? +m[2] : null } : null;
  }

  /** Metnin içindeki ilk Google Maps ya da Yandex Haritalar bağlantısı (paylaşım metni "Yer adı\nhttps://maps.app.goo.gl/..." gibi gelir) */
  function findUrl(text) {
    const all = String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || [];
    const ok = all.map((u) => u.replace(/[).,;]+$/, '')).filter((u) => {
      try { const h = new URL(u).hostname; return isOwn(u) || isYandex(u) || SHORT.test(h) || /(^|\.)google\.[a-z.]+$/i.test(h) || /^maps\.google\./i.test(h); } catch (e) { return false; }
    });
    return ok[0] || null;
  }
  const isShort = (u) => { try { const x = new URL(u); if (isYandex(u)) return /\/-\//.test(x.pathname); return SHORT.test(x.hostname) && !/^\/maps\/dir/.test(x.pathname); } catch (e) { return false; } };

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

  /** Yandex Haritalar: ?rtext=enlem,boylam~enlem,boylam (boş ilk nokta: anlık konum); yerlerde ll=boylam,enlem */
  function parseYandex(x) {
    const q = x.searchParams, rt = q.get('rtext');
    if (rt != null) {
      const seg = rt.split('~');
      const stops = seg.map((s, i) => (!s.trim() ? (i === 0 ? { here: true } : null) : stopOf(s))).filter(Boolean);
      if (stops.length === 1 && !stops[0].here) stops.unshift({ here: true });
      return stops.length >= 2 ? { stops, dir: true } : null;
    }
    const lonLat = (v) => { const m = String(v || '').split('~')[0].match(LL3); return m && okLL(+m[2], +m[1]) ? { lat: +m[2], lon: +m[1] } : null; };
    const pt = lonLat(q.get('whatshere[point]')) || lonLat(q.get('poi[point]')) || lonLat(q.get('pt'));
    const pm = x.pathname.match(/\/search\/([^/]+)/), t = (pm && dec(pm[1])) || q.get('text');
    const s = t ? stopOf(t) : null;
    if (s && s.lat != null) return { stops: [{ here: true }, s], dir: false };
    const at = pt || lonLat(q.get('ll')); // ll: harita merkezi (en zayıf ipucu)
    if (!at && !s) return null;
    return { stops: [{ here: true }, Object.assign({ name: s ? s.name : null }, at || {})], dir: false };
  }

  /** Yol tarifi "data" alanı: her durak için bir !1mN grubu (N = gruptaki alan sayısı).
      Grupta durağın koordinatı (bilgisayar: !2m2!1dLON!2dLAT, telefon: !8m2!3dLAT!4dLON) ve durağın ardından haritada sürüklenerek
      eklenen noktalar (!3m4!1m2!1dLON!2dLAT!3s..) bulunur. Dönen: [{ pt, shape: [{lat, lon, shape}] }] */
  function dirGroups(data) {
    const t = data.split('!').filter(Boolean), out = [];
    let i = t.findIndex((x, k) => /^4m\d+$/.test(x) && /^4m\d+$/.test(t[k + 1] || ''));
    if (i < 0) return out;
    const at = (k) => {
      const lon = /^1d(-?[\d.]+)$/.exec(t[k] || ''), lat = /^2d(-?[\d.]+)$/.exec(t[k + 1] || '');
      return lon && lat && okLL(+lat[1], +lon[1]) ? { lat: +lat[1], lon: +lon[1] } : null;
    };
    const at8 = (k) => { // telefon uygulaması: !8m2!3dLAT!4dLON
      const lat = /^3d(-?[\d.]+)$/.exec(t[k] || ''), lon = /^4d(-?[\d.]+)$/.exec(t[k + 1] || '');
      return lat && lon && okLL(+lat[1], +lon[1]) ? { lat: +lat[1], lon: +lon[1] } : null;
    };
    for (i += 2; i < t.length;) {
      const m = /^1m(\d+)$/.exec(t[i]); if (!m) break;
      const end = i + 1 + +m[1], g = { pt: null, shape: [] };
      for (let k = i + 1; k < end; k++) {
        if (t[k] === '2m2' && !g.pt) g.pt = at(k + 1);
        else if (t[k] === '8m2' && !g.pt) g.pt = at8(k + 1);
        else if (/^3m\d+$/.test(t[k]) && t[k + 1] === '1m2') { const p = at(k + 2); if (p) g.shape.push({ ...p, name: null, shape: true }); }
      }
      out.push(g); i = end;
    }
    return out;
  }

  /** Google Maps ya da Yandex adresinden duraklar. Dönen: { stops: [{lat?, lon?, name?, here?, shape?}], dir: bool } ya da null */
  function parse(u) {
    let x; try { x = new URL(unwrap(u)); } catch (e) { return null; }
    if (isOwn(x.href)) return parseShare(x.hash);
    if (isYandex(x.href)) return parseYandex(x);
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
      const groups = dirGroups(dec(data));
      if (groups.length === stops.length) {
        for (let i = groups.length - 1; i >= 0; i--) {
          const g = groups[i];
          if (g.pt && stops[i].name && stops[i].lat == null) Object.assign(stops[i], g.pt);
          stops.splice(i + 1, 0, ...g.shape); // sürüklenen noktalar bu duraktan sonra gelir
        }
      }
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

  /** Rotayı Yandex Haritalar'da açan bağlantı (https://yandex.com/dev/yandex-apps-launch-maps/) */
  function yandexUrl(stops) {
    return 'https://yandex.com.tr/maps/?rtext=' + stops.map((p) => `${(+p.lat).toFixed(6)},${(+p.lon).toFixed(6)}`).join('~') + '&rtt=auto';
  }

  window.GMAPS = { findUrl, isShort, isYandex, unwrap, parse, dirUrl, yandexUrl, shareUrl, parseShare, SITE };
})();
