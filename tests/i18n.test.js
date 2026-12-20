/* İngilizce sözlük: her metnin karşılığı var mı, {yer tutucular} aynı mı? */
const test = require('node:test');
const assert = require('node:assert/strict');
const { jsKeys, htmlKeys } = require('./i18n-keys');
require('./load').load('i18n-en.js');

const EN = globalThis.I18N_EN;
const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join();

test('her çevrilecek metnin İngilizcesi var', () => {
  const miss = [...jsKeys(), ...htmlKeys()].filter((k) => !(k in EN));
  assert.deepEqual(miss, []);
});

test('yer tutucular ve HTML etiketleri korunur', () => {
  for (const [tr, en] of Object.entries(EN)) {
    assert.equal(holes(en), holes(tr), tr);
    assert.equal((en.match(/<\/?\w+/g) || []).sort().join(), (tr.match(/<\/?\w+/g) || []).sort().join(), tr);
  }
});
