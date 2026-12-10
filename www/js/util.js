/* Ortak yardımcılar: zaman (Türkiye saati), hava kodları, risk skoru, harita rozetleri */
(function () {
  const TR_OFFSET = 3 * 3600; // Türkiye sabit UTC+3 (2016'dan beri yaz saati yok)
  const HOUR = 3600;

  const dtf = (opts) => new Intl.DateTimeFormat('tr-TR', Object.assign({ timeZone: 'Europe/Istanbul' }, opts));
  const fHM = dtf({ hour: '2-digit', minute: '2-digit' });
  const fDay = dtf({ weekday: 'short', day: 'numeric', month: 'short' });
  const fDayShort = dtf({ weekday: 'short', day: 'numeric' });
  const fWd = dtf({ weekday: 'short' });

  const time = {
    HOUR,
    now: () => Math.floor(Date.now() / 1000),
    floorHour: (t) => Math.floor(t / HOUR) * HOUR,
    /** Türkiye saatine göre o günün 00:00'ı (unix sn) */
    dayStart: (t) => Math.floor((t + TR_OFFSET) / 86400) * 86400 - TR_OFFSET,
    hourOfDay: (t) => Math.floor(((t + TR_OFFSET) % 86400) / HOUR),
    hm: (t) => fHM.format(t * 1000),
    day: (t) => fDay.format(t * 1000),
    dayShort: (t) => fDayShort.format(t * 1000),
    weekday: (t) => fWd.format(t * 1000),
    full: (t) => fDay.format(t * 1000) + ', ' + fHM.format(t * 1000),
    /** "2026-12-09T14:30" (Türkiye saati) <-> unix */
    toLocalInput: (t) => new Date((t + TR_OFFSET) * 1000).toISOString().slice(0, 16),
    fromLocalInput: (s) => Math.floor(Date.parse(s + ':00+03:00') / 1000),
    dur: (sec) => {
      const m = Math.round(sec / 60), h = Math.floor(m / 60);
      return h ? `${h} sa ${m % 60} dk` : `${m} dk`;
    },
  };

  /* Güneş yüksekliği (yaklaşık, NOAA): gece/gündüz simgesi için ek API değişkeni gerekmez */
  function sunAlt(lat, lon, t) {
    const d = t / 86400 - 10957.5, r = Math.PI / 180; // J2000'den gün
    const g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
    const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
    const dec = Math.asin(Math.sin(e) * Math.sin(L)), ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
    const gmst = (18.697374558 + 24.06570982441908 * d) % 24, ha = (gmst * 15 + lon) * r - ra;
    return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
  }
  const isNight = (lat, lon, t) => sunAlt(lat, lon, t) < -0.83;

  /* WMO hava kodları -> Türkçe etiket + simge */
  function wx(code, night) {
    if (night && code != null && code <= 2) return code === 0 ? { k: 'clear', e: '🌙', t: 'Açık' } : { k: 'part', e: '☁️', t: code === 1 ? 'Az bulutlu' : 'Parçalı bulutlu' };
    if (code == null) return { k: 'na', e: '·', t: 'Veri yok' };
    if (code === 0) return { k: 'clear', e: '☀️', t: 'Açık' };
    if (code <= 2) return { k: 'part', e: '⛅', t: code === 1 ? 'Az bulutlu' : 'Parçalı bulutlu' };
    if (code === 3) return { k: 'cloud', e: '☁️', t: 'Kapalı' };
    if (code === 45 || code === 48) return { k: 'fog', e: '🌫️', t: code === 48 ? 'Kırağılı sis' : 'Sis' };
    if (code === 56 || code === 57) return { k: 'frz', e: '🧊', t: 'Donan çisenti' };
    if (code >= 51 && code <= 55) return { k: 'drz', e: '🌦️', t: 'Çisenti' };
    if (code === 66 || code === 67) return { k: 'frz', e: '🧊', t: 'Donan yağmur' };
    if (code >= 61 && code <= 65) return { k: 'rain', e: '🌧️', t: code === 65 ? 'Kuvvetli yağmur' : 'Yağmur' };
    if (code >= 71 && code <= 77) return { k: 'snow', e: '🌨️', t: code === 75 ? 'Yoğun kar' : 'Kar' };
    if (code >= 80 && code <= 82) return { k: 'shwr', e: '🌧️', t: 'Sağanak' };
    if (code === 85 || code === 86) return { k: 'snow', e: '🌨️', t: 'Kar sağanağı' };
    if (code >= 95) return { k: 'storm', e: '⛈️', t: 'Gök gürültülü fırtına' };
    return { k: 'cloud', e: '☁️', t: 'Bulutlu' };
  }

  /* Sürüş riski: 0 yok, 1 dikkat, 2 riskli, 3 tehlikeli */
  const RISK_COLORS = ['#2f9e5f', '#e2b203', '#ef7d22', '#d42f2f'];
  const RISK_LABELS = ['Uygun', 'Dikkat', 'Riskli', 'Tehlikeli'];
  const RISK_SHAPES = ['●', '▲', '◆', '✖']; // renk körlüğü için şekil
  function risk(v) {
    const r = []; let lvl = 0;
    const add = (l, why, ic) => { r.push({ l, why, ic }); if (l > lvl) lvl = l; };
    if (!v) return { lvl: 0, reasons: r };
    const c = v.weather_code, T = v.temperature_2m, p = v.precipitation || 0;
    const snow = (v.snowfall || 0) > 0.05 || (c >= 71 && c <= 77) || c === 85 || c === 86;
    if (snow) add(3, 'Kar yağışı', '❄');
    if (!snow && T != null && T <= 1 && (p > 0.05 || [56, 57, 66, 67].includes(c))) add(3, 'Buzlanma riski', '🧊');
    else if (!snow && T != null && T <= 1 && v.dew_point_2m != null && T - v.dew_point_2m <= 1.5) add(1, 'Kırağı, gizli buzlanma olabilir', '🧊');
    else if (!snow && T != null && T <= -2) add(1, 'Don, gizli buzlanma olabilir', '🧊');
    const vis = v.visibility;
    if ((vis != null && vis < 300)) add(3, 'Çok yoğun sis', '🌫');
    else if (c === 45 || c === 48 || (vis != null && vis < 1000)) add(2, 'Sis, görüş düşük', '🌫');
    if (c >= 95) add(2, 'Gök gürültülü fırtına', '⚡');
    const g = v.wind_gusts_10m || 0;
    if (g >= 70) add(3, `Çok kuvvetli rüzgar (${Math.round(g)} km/s)`, '💨');
    else if (g >= 50) add(2, `Kuvvetli rüzgar (${Math.round(g)} km/s)`, '💨');
    else if (g >= 40) add(1, `Rüzgarlı (${Math.round(g)} km/s)`, '💨');
    if (!snow) {
      if (p >= 4) add(2, 'Kuvvetli yağış', '🌧');
      else if (p >= 0.3 || (v.precipitation_probability || 0) >= 60) add(1, 'Yağmur, kaygan yol', '🌧');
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

  window.U = { time, wx, isNight, risk, RISK_COLORS, RISK_LABELS, RISK_SHAPES, drawBadge, norm, esc, deg };
})();
