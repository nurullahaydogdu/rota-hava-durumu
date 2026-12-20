/* Dil: Türkçe (kaynak) ve İngilizce. Metinler kodda Türkçe yazılır ve L('…') ile çevrilir:
     L('Kalkış {t}', { t: '07:00' })  ->  İngilizcede 'Departure 07:00'
   Sözlük: www/js/i18n-en.js (anahtar = Türkçe metin). Eksik anahtar varsa Türkçe metin kullanılır
   (tests/i18n.test.js eksikleri yakalar). index.html'deki sabit metinler açılışta çevrilir.
   Dil ayarı: settings.lang = 'auto' | 'tr' | 'en' (auto: cihaz dili Türkçe ise Türkçe, değilse İngilizce). */
(function () {
  let set = {};
  try { set = JSON.parse(localStorage.getItem('yh.settings') || '{}') || {}; } catch (e) { /* */ }
  const pref = set.lang || 'auto';
  const dev = (navigator.languages && navigator.languages[0]) || navigator.language || 'tr';
  const lang = pref === 'tr' || pref === 'en' ? pref : /^tr\b/i.test(dev) ? 'tr' : 'en';
  const EN = () => window.I18N_EN || {};

  function L(s, v) {
    let out = lang === 'en' && Object.prototype.hasOwnProperty.call(EN(), s) ? EN()[s] : s;
    if (v) out = out.replace(/\{(\w+)\}/g, (m, k) => (v[k] == null ? '' : String(v[k])));
    return out;
  }

  /* index.html: metin düğümleri ve placeholder/aria-label/title/label nitelikleri birebir eşleşmeyle;
     karışık işaretlemeli öğeler data-i18n-html ile (anahtar = boşlukları sadeleştirilmiş innerHTML) */
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  function translateDom(root) {
    if (lang !== 'en') return;
    const D = EN();
    root.querySelectorAll('[data-i18n]').forEach((el) => { const k = el.getAttribute('data-i18n'); if (D[k]) el.textContent = D[k]; });
    root.querySelectorAll('[data-i18n-html]').forEach((el) => { const k = squash(el.innerHTML); if (D[k]) el.innerHTML = D[k]; });
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    nodes.forEach((n) => {
      if (n.parentElement && (/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName) || n.parentElement.hasAttribute('data-i18n'))) return;
      const k = squash(n.nodeValue); if (k && D[k]) n.nodeValue = n.nodeValue.replace(/\S[\s\S]*\S|\S/, D[k]);
    });
    root.querySelectorAll('[placeholder],[aria-label],[title],optgroup[label]').forEach((el) => {
      ['placeholder', 'aria-label', 'title', 'label'].forEach((a) => { const x = el.getAttribute(a); if (x && D[x]) el.setAttribute(a, D[x]); });
    });
    document.documentElement.lang = 'en';
    const t = document.querySelector('meta[name=description]'); if (t && D[t.content]) t.content = D[t.content];
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => translateDom(document.body));
  else translateDom(document.body);

  window.I18N = { lang, pref, en: lang === 'en', locale: lang === 'en' ? 'en-GB' : 'tr-TR', L, translateDom };
  window.L = L;
})();
