/* Tarayıcı betiklerini (www/js) Node'da yükler: window = globalThis */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

globalThis.window = globalThis;
const ROOT = path.join(__dirname, '..', 'www', 'js');

function load(...names) {
  for (const n of names) vm.runInThisContext(fs.readFileSync(path.join(ROOT, n), 'utf8'), { filename: n });
}

module.exports = { load };
