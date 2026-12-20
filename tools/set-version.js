#!/usr/bin/env node
/* Sürüm numarası tek yerden: package.json "version".
   Kullanım: npm version patch|minor|major (bu betik "version" adımında kendiliğinden çalışır)
   ya da elle: node tools/set-version.js
   Güncellenenler: android/app/build.gradle (versionName + versionCode), capacitor.config.json (User-Agent),
   www/sw.js (önbellek sürümü), README.md (başlık ve APK adı).
   versionCode = büyük*10000 + küçük*100 + yama (ör. 1.3.0 -> 10300); eskisinden küçükse eskisi+1 kullanılır. */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const wr = (f, s) => fs.writeFileSync(path.join(root, f), s);
const v = JSON.parse(rd('package.json')).version;
const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
if (!m) { console.error('Geçersiz sürüm: ' + v); process.exit(1); }

function edit(file, pairs) {
  let s = rd(file); const before = s;
  for (const [re, to] of pairs) {
    if (!re.test(s)) { console.error(`${file}: kalıp bulunamadı ${re}`); process.exit(1); }
    s = s.replace(re, to);
  }
  if (s !== before) { wr(file, s); console.log('güncellendi: ' + file); }
}

const g = rd('android/app/build.gradle');
const oldCode = +(/versionCode\s+(\d+)/.exec(g) || [0, 0])[1];
let code = +m[1] * 10000 + +m[2] * 100 + +m[3];
const oldName = (/versionName\s+"([^"]+)"/.exec(g) || [])[1];
if (oldName === v) code = oldCode; // aynı sürüm: kod değişmez
else if (code <= oldCode) code = oldCode + 1;

edit('android/app/build.gradle', [[/versionCode\s+\d+/, `versionCode ${code}`], [/versionName\s+"[^"]+"/, `versionName "${v}"`]]);
edit('capacitor.config.json', [[/RotaHavaDurumu\/[\d.]+/, `RotaHavaDurumu/${v}`]]);
edit('www/sw.js', [[/const VERSION = '[^']+'/, `const VERSION = '${v}'`]]);
edit('README.md', [[/\(v[\d.]+\)/, `(v${v})`], [/RotaHavaDurumu-[\d.]+\.apk/g, `RotaHavaDurumu-${v}.apk`]]);
console.log(`Sürüm ${v} (versionCode ${code})`);
