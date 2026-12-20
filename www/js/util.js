/* Ortak yardımcılar: zaman (ülkenin saat dilimi), hava kodları, risk skoru, harita rozetleri */
(function () {
  const HOUR = 3600, LOC = (window.I18N && I18N.locale) || 'tr-TR', EN = LOC !== 'tr-TR';
  /* Saat dilimi: varsayılan Türkiye; ülke değişince T.setZone ile değişir. Yaz saati dahil
     ofsetler Intl ile hesaplanır (sabit UTC+3 yok). Fonksiyonlar isteğe bağlı tz alır (rota noktalarının yerel saati). */
  let ZONE = 'Europe/Istanbul';
  const okTz = (tz) => { try { new Intl.DateTimeFormat('tr-TR', { timeZone: tz }); return true; } catch (e) { return false; } };
  const KINDS = {
    hm: { hour: '2-digit', minute: '2-digit' },
    day: { weekday: 'short', day: 'numeric', month: 'short' },
    dayShort: { weekday: 'short', day: 'numeric' },
    wd: { weekday: 'short' },
    parts: { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' },
  };
  const fmts = new Map();
  function fmt(tz, kind) {
    const z = tz || ZONE, k = z + '|' + kind;
    let f = fmts.get(k);
    if (!f) {
      try { f = new Intl.DateTimeFormat(LOC, Object.assign({ timeZone: z }, KINDS[kind])); }
      catch (e) { f = new Intl.DateTimeFormat(LOC, Object.assign({ timeZone: 'Europe/Istanbul' }, KINDS[kind])); }
      fmts.set(k, f);
    }
    return f;
  }
  const offs = new Map();
  /** tz'nin t anındaki UTC ofseti (sn) */
  function offset(t, tz) {
    const z = tz || ZONE, k = z + '|' + Math.floor(t / 1800);
    let o = offs.get(k);
    if (o == null) {
      const m = Math.floor(t / 60) * 60, p = {};
      fmt(z, 'parts').formatToParts(m * 1000).forEach((x) => { p[x.type] = +x.value; });
      o = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute) / 1000 - m;
      if (offs.size > 4000) offs.clear();
      offs.set(k, o);
    }
    return o;
  }
  /* Saat dilimi -> Türkçe şehir adı ("Sofya saati") */
  const ZCITY = { 'Europe/Istanbul': 'Türkiye', 'Europe/Sofia': 'Sofya', 'Europe/Athens': 'Atina', 'Asia/Tbilisi': 'Tiflis',
    'Europe/Bucharest': 'Bükreş', 'Europe/Belgrade': 'Belgrad', 'Europe/Skopje': 'Üsküp', 'Europe/Tirane': 'Tiran', 'Europe/Sarajevo': 'Saraybosna',
    'Europe/Podgorica': 'Podgorica', 'Europe/Zagreb': 'Zagreb', 'Europe/Ljubljana': 'Ljubljana', 'Europe/Budapest': 'Budapeşte', 'Europe/Vienna': 'Viyana',
    'Europe/Berlin': 'Berlin', 'Europe/Prague': 'Prag', 'Europe/Warsaw': 'Varşova', 'Europe/Paris': 'Paris', 'Europe/Rome': 'Roma', 'Europe/Madrid': 'Madrid',
    'Europe/London': 'Londra', 'Europe/Amsterdam': 'Amsterdam', 'Europe/Brussels': 'Brüksel', 'Europe/Zurich': 'Zürih', 'Europe/Kyiv': 'Kiev', 'Europe/Kiev': 'Kiev',
    'Europe/Chisinau': 'Kişinev', 'Europe/Moscow': 'Moskova', 'Asia/Yerevan': 'Erivan', 'Asia/Baku': 'Bakü', 'Asia/Tehran': 'Tahran', 'Asia/Baghdad': 'Bağdat',
    'Asia/Damascus': 'Şam', 'Asia/Beirut': 'Beyrut', 'Asia/Nicosia': 'Lefkoşa', 'Asia/Famagusta': 'Lefkoşa', 'Europe/Nicosia': 'Lefkoşa', 'Europe/Copenhagen': 'Kopenhag',
    'Europe/Stockholm': 'Stockholm', 'Europe/Oslo': 'Oslo', 'Europe/Helsinki': 'Helsinki', 'Europe/Lisbon': 'Lizbon', 'Europe/Minsk': 'Minsk', 'Europe/Riga': 'Riga',
    'Europe/Vilnius': 'Vilnius', 'Europe/Tallinn': 'Tallinn', 'Europe/Bratislava': 'Bratislava' };
  const zoneCity = (tz) => (EN ? null : ZCITY[tz]) || String(tz || '').split('/').pop().replace(/_/g, ' ');

  const time = {
    HOUR,
    now: () => Math.floor(Date.now() / 1000),
    setZone: (tz) => { if (tz && okTz(tz)) ZONE = tz; return ZONE; },
    zone: () => ZONE,
    zoneCity,
    offset,
    /** Aynı saat ofseti mi? (sınır ötesi noktalarda "Sofya saati" etiketi için) */
    sameZone: (t, tz) => !tz || tz === ZONE || offset(t, tz) === offset(t, ZONE),
    floorHour: (t, tz) => { const o = offset(t, tz); return Math.floor((t + o) / HOUR) * HOUR - o; },
    /** Seçili saat dilimine göre o günün 00:00'ı (unix sn) */
    dayStart: (t, tz) => { const o = offset(t, tz), d = Math.floor((t + o) / 86400) * 86400; return d - offset(d - o, tz); },
    hourOfDay: (t, tz) => Math.floor((((t + offset(t, tz)) % 86400) + 86400) % 86400 / HOUR),
    hm: (t, tz) => fmt(tz, 'hm').format(t * 1000),
    day: (t, tz) => fmt(tz, 'day').format(t * 1000),
    dayShort: (t, tz) => fmt(tz, 'dayShort').format(t * 1000),
    weekday: (t, tz) => fmt(tz, 'wd').format(t * 1000),
    full: (t, tz) => fmt(tz, 'day').format(t * 1000) + ', ' + fmt(tz, 'hm').format(t * 1000),
    /** "2026-12-09T14:30" (seçili saat dilimi) <-> unix */
    toLocalInput: (t) => new Date((t + offset(t)) * 1000).toISOString().slice(0, 16),
    fromLocalInput: (s) => {
      const u = Date.parse(s + ':00Z') / 1000; if (!isFinite(u)) return null;
      return u - offset(u - offset(u));
    },
    dur: (sec) => {
      const m = Math.round(sec / 60), h = Math.floor(m / 60);
      return h ? L('{h} sa {m} dk', { h, m: m % 60 }) : L('{m} dk', { m });
    },
  };

  /* Güneş yüksekliği (yaklaşık, NOAA): gece/gündüz simgesi için ek API değişkeni gerekmez */
  /** Güneşin yüksekliği ve azimutu (derece; azimut kuzeyden saat yönünde) */
  function sun(lat, lon, t) {
    const d = t / 86400 - 10957.5, r = Math.PI / 180; // J2000'den gün
    const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
    const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = (gmst * 15 + lon) * r - ra, la = lat * r;
    const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
    const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
    return { alt: alt / r, az: ((az / r) % 360 + 360) % 360 };
  }
  const sunAlt = (lat, lon, t) => sun(lat, lon, t).alt;
  const isNight = (lat, lon, t) => sunAlt(lat, lon, t) < -0.83;
  /** Güneş karşıdan mı? Alçak güneş (0–20°), yol yönüyle ±30° içinde ve gökyüzü açık/az bulutlu */
  function glare(lat, lon, t, brg, code) {
    if (brg == null || code == null || code > 2) return false;
    const s = sun(lat, lon, t);
    if (s.alt < 0.5 || s.alt > 20) return false;
    const dd = Math.abs(((s.az - brg) % 360 + 540) % 360 - 180);
    return dd <= 30;
  }

  /* WMO hava kodları -> Türkçe etiket + simge */
  function wx(code, night) {
    if (night && code != null && code <= 2) return code === 0 ? { k: 'clear', e: '🌙', t: L('Açık') } : { k: 'part', e: '☁️', t: code === 1 ? L('Az bulutlu') : L('Parçalı bulutlu') };
    if (code == null) return { k: 'na', e: '·', t: L('Veri yok') };
    if (code === 0) return { k: 'clear', e: '☀️', t: L('Açık') };
    if (code <= 2) return { k: 'part', e: '⛅', t: code === 1 ? L('Az bulutlu') : L('Parçalı bulutlu') };
    if (code === 3) return { k: 'cloud', e: '☁️', t: L('Kapalı') };
    if (code === 45 || code === 48) return { k: 'fog', e: '🌫️', t: code === 48 ? L('Kırağılı sis') : L('Sis') };
    if (code === 56 || code === 57) return { k: 'frz', e: '🧊', t: L('Donan çisenti') };
    if (code >= 51 && code <= 55) return { k: 'drz', e: '🌦️', t: L('Çisenti') };
    if (code === 66 || code === 67) return { k: 'frz', e: '🧊', t: L('Donan yağmur') };
    if (code >= 61 && code <= 65) return { k: 'rain', e: '🌧️', t: code === 65 ? L('Kuvvetli yağmur') : L('Yağmur') };
    if (code >= 71 && code <= 77) return { k: 'snow', e: '🌨️', t: code === 75 ? L('Yoğun kar') : L('Kar') };
    if (code >= 80 && code <= 82) return { k: 'shwr', e: '🌧️', t: L('Sağanak') };
    if (code === 85 || code === 86) return { k: 'snow', e: '🌨️', t: L('Kar sağanağı') };
    if (code >= 95) return { k: 'storm', e: '⛈️', t: L('Gök gürültülü fırtına') };
    return { k: 'cloud', e: '☁️', t: L('Bulutlu') };
  }

  /* Sürüş riski: 0 yok, 1 dikkat, 2 riskli, 3 tehlikeli */
  const RISK_COLORS = ['#2f9e5f', '#e2b203', '#ef7d22', '#d42f2f'];
  const RISK_LABELS = [L('Uygun'), L('Dikkat'), L('Riskli'), L('Tehlikeli')];
  const RISK_SHAPES = ['●', '▲', '◆', '✖']; // renk körlüğü için şekil
  function risk(v) {
    const r = []; let lvl = 0;
    const add = (l, why, ic) => { r.push({ l, why, ic }); if (l > lvl) lvl = l; };
    if (!v) return { lvl: 0, reasons: r };
    if (v.glare) add(1, L('Güneş karşıdan, göz kamaşması'), '☀');
    const c = v.weather_code, T = v.temperature_2m, p = v.precipitation || 0;
    const snow = (v.snowfall || 0) > 0.05 || (c >= 71 && c <= 77) || c === 85 || c === 86;
    if (snow) add(3, L('Kar yağışı'), '❄');
    if (!snow && T != null && T <= 1 && (p > 0.05 || [56, 57, 66, 67].includes(c))) add(3, L('Buzlanma riski'), '🧊');
    else if (!snow && T != null && T <= 1 && v.dew_point_2m != null && T - v.dew_point_2m <= 1.5) add(1, L('Kırağı, gizli buzlanma olabilir'), '🧊');
    else if (!snow && T != null && T <= -2) add(1, L('Don, gizli buzlanma olabilir'), '🧊');
    const vis = v.visibility;
    if ((vis != null && vis < 300)) add(3, L('Çok yoğun sis'), '🌫');
    else if (c === 45 || c === 48 || (vis != null && vis < 1000)) add(2, L('Sis, görüş düşük'), '🌫');
    if (c >= 95) add(2, L('Gök gürültülü fırtına'), '⚡');
    const g = v.wind_gusts_10m || 0;
    if (g >= 70) add(3, L('Çok kuvvetli rüzgar ({g} km/sa)', { g: Math.round(g) }), '💨');
    else if (g >= 50) add(2, L('Kuvvetli rüzgar ({g} km/sa)', { g: Math.round(g) }), '💨');
    else if (g >= 40) add(1, L('Rüzgarlı ({g} km/sa)', { g: Math.round(g) }), '💨');
    if (!snow) {
      if (p >= 4) add(2, L('Kuvvetli yağış'), '🌧');
      else if (p >= 0.3 || (v.precipitation_probability || 0) >= 60) add(1, L('Yağmur, kaygan yol'), '🌧');
    }
    return { lvl, reasons: r };
  }

  /* Haritada metin fontuna (glyph) ihtiyaç duymamak için etiketleri canvas'ta resim olarak çiziyoruz */
  const PR = Math.min(2, Math.max(1, Math.round(window.devicePixelRatio || 1)));
  const FONT = '"Hanken Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  function roundRect(x, X, Y, W, H, R) {
    x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R);
    x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath();
  }
  /** id formatı: b|emoji|sıcaklık|ad|kenar rengi|üst satır  */
  function drawBadge(id) {
    const [, emo, temp, name, edge, top] = id.split('|');
    const c = document.createElement('canvas'), x = c.getContext('2d');
    const big = `700 15px ${FONT}`, small = `500 11px ${FONT}`, emoF = `16px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    x.font = big; const tw = x.measureText(temp).width;
    x.font = emoF; const ew = x.measureText(emo).width;
    x.font = small; const nw = name ? x.measureText(name).width : 0, topw = top ? x.measureText(top).width : 0;
    const W = Math.ceil(Math.max(ew + tw + 22, nw + 16, topw + 16)), H = 28 + (name ? 13 : 0) + (top ? 14 : 0);
    c.width = (W + 4) * PR; c.height = (H + 4) * PR; x.scale(PR, PR);
    x.shadowColor = 'rgba(0,0,0,.22)'; x.shadowBlur = 4; x.shadowOffsetY = 1;
    roundRect(x, 2, 2, W, H, 9); x.fillStyle = '#fff'; x.fill();
    x.shadowColor = 'transparent';
    if (edge) { x.lineWidth = 3; x.strokeStyle = edge; x.stroke(); if (edge === '#e2b203') { x.lineWidth = 1; x.strokeStyle = 'rgba(90,70,0,.55)'; x.stroke(); } }
    let y = 2;
    x.textBaseline = 'middle'; x.textAlign = 'center';
    if (top) { x.font = `700 11px ${FONT}`; x.fillStyle = '#14181c'; x.fillText(top, 2 + W / 2, y + 10); y += 14; }
    x.textAlign = 'left';
    const rowW = ew + 4 + tw, sx = 2 + (W - rowW) / 2;
    x.font = emoF; x.fillText(emo, sx, y + 15);
    x.font = big; x.fillStyle = '#14181c'; x.fillText(temp, sx + ew + 4, y + 15);
    if (name) { x.font = small; x.fillStyle = '#4b5560'; x.textAlign = 'center'; x.fillText(name, 2 + W / 2, y + 32); }
    return { width: c.width, height: c.height, data: x.getImageData(0, 0, c.width, c.height).data, pixelRatio: PR };
  }

  const norm = (s) => s.toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u')
    .replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/â/g, 'a').replace(/î/g, 'i').replace(/û/g, 'u');
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const deg = (t) => (t == null ? '–' : Math.round(t) + '°');
  /** Nokta halka içinde mi (ışın atma) */
  function inRing(x, y, ring) {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  const inPolys = (x, y, polys) => polys.some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));
  /** İki nokta arası km (yaklaşık) */
  const km = (lon1, lat1, lon2, lat2) => { const k = Math.cos(((lat1 + lat2) / 2) * Math.PI / 180); return Math.hypot((lon2 - lon1) * k, lat2 - lat1) * 111.2; };

  window.U = { time, wx, isNight, sun, glare, risk, RISK_COLORS, RISK_LABELS, RISK_SHAPES, drawBadge, norm, esc, deg, inRing, inPolys, km };
})();
