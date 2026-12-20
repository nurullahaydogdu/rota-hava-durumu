/* Çevrilecek metinleri toplar: JS'teki L('…') çağrıları ve index.html'deki sabit metinler */
const fs = require('fs');
const path = require('path');

const WWW = path.join(__dirname, '..', 'www');
const squash = (s) => s.replace(/\s+/g, ' ').trim();
const unesc = (s) => s.replace(/\\(.)/g, '$1');

function jsKeys() {
  const keys = new Set();
  for (const f of fs.readdirSync(path.join(WWW, 'js'))) {
    if (!f.endsWith('.js') || f.startsWith('i18n')) continue;
    const src = fs.readFileSync(path.join(WWW, 'js', f), 'utf8');
    const re = /\bL\((?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g;
    let m; while ((m = re.exec(src))) keys.add(unesc(m[1] != null ? m[1] : m[2]));
  }
  return keys;
}

/* Türkçe karakter ya da yaygın Türkçe sözcük içeren sabit metinler (sayılar, simgeler, özel adlar hariç) */
// çevrilmeyen sabitler (özel adlar, birimler)
const IGNORE = new Set(['English', 'Radar', 'Rota Hava Durumu', '°C', 'Dil / Language', 'https://maps.app.goo.gl/…', '10 km', '20 km', '40 km']);
const TURKISH = { test: (k) => /[A-Za-zçğıöşüÇĞİÖŞÜ]{2,}/.test(k) && !IGNORE.has(k) };
function htmlKeys() {
  const html = fs.readFileSync(path.join(WWW, 'index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
  const keys = new Set();
  // data-i18n-html öğeleri: iç HTML bütün olarak
  const htmlRe = /<(\w+)([^>]*\bdata-i18n-html\b[^>]*)>([\s\S]*?)<\/\1>/g;
  let m; const masked = html.replace(htmlRe, (all, tag, attrs, inner) => { keys.add(squash(inner)); return ''; });
  const masked2 = masked.replace(/<(\w+)[^>]*\bdata-i18n="([^"]+)"[^>]*>[^<]*<\/\1>/g, (all, tag, k) => { keys.add(k); return ''; });
  const body = masked2.slice(masked2.indexOf('<body'));
  const textRe = />([^<>]+)</g;
  while ((m = textRe.exec(body))) { const k = squash(m[1]); if (k && TURKISH.test(k)) keys.add(k); }
  const attrRe = /\b(?:placeholder|aria-label|title|label)="([^"]+)"/g;
  while ((m = attrRe.exec(body))) { const k = m[1]; if (TURKISH.test(k)) keys.add(k); }
  const d = /<meta name="description" content="([^"]+)"/.exec(html); if (d) keys.add(d[1]);
  return keys;
}

module.exports = { jsKeys, htmlKeys };
if (require.main === module) {
  const en = (() => { globalThis.window = globalThis; require(path.join(WWW, 'js', 'i18n-en.js')); return globalThis.I18N_EN || {}; })();
  const all = [...jsKeys(), ...htmlKeys()];
  const miss = all.filter((k) => !(k in en));
  console.log(JSON.stringify(miss, null, 1));
}
