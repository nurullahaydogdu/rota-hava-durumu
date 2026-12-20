/* Tarayıcı betiklerini (www/js) Node'da yükler: window = globalThis, dil Türkçe */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

globalThis.window = globalThis;
if (!globalThis.localStorage) {
  const mem = { 'yh.settings': JSON.stringify({ lang: 'tr' }) };
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
}
if (!globalThis.document) globalThis.document = { readyState: 'complete', body: null };
const ROOT = path.join(__dirname, '..', 'www', 'js');

function load(...names) {
  for (const n of names) vm.runInThisContext(fs.readFileSync(path.join(ROOT, n), 'utf8'), { filename: n });
}

module.exports = { load };
