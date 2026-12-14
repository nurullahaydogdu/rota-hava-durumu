#!/usr/bin/env python3
"""Ülke tespiti için kaba dünya sınırları (Natural Earth 1:110m, kamu malı) -> www/data/countries.js
Kullanım: python3 tools/build-countries.py ne_110m_admin_0_countries.geojson www/data/countries.js"""
import json, sys
src, out = sys.argv[1], sys.argv[2]
d = json.load(open(src))
rows = []
for f in d['features']:
    p = f['properties']
    cc = p.get('ISO_A2_EH') or p.get('ISO_A2')
    if not cc or cc == '-99':
        continue
    g = f['geometry']
    polys = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    out_p = []
    xs, ys = [], []
    for poly in polys:
        rings = []
        for ring in poly:
            r = [[round(x, 2), round(y, 2)] for x, y in ring]
            rr = [r[0]] + [pt for i, pt in enumerate(r[1:], 1) if pt != r[i - 1]]
            if len(rr) >= 4:
                rings.append(rr)
                xs += [q[0] for q in rr]; ys += [q[1] for q in rr]
        if rings:
            out_p.append(rings)
    rows.append({'cc': cc, 'b': [min(xs), min(ys), max(xs), max(ys)], 'lp': [round(p.get('LABEL_X', 0), 2), round(p.get('LABEL_Y', 0), 2)], 'g': out_p})
with open(out, 'w', encoding='utf-8') as fh:
    fh.write('/* Ülke sınırları (kaba): Natural Earth 1:110m, kamu malı (naturalearthdata.com). Yalnızca ülke tespiti için. */\n')
    fh.write('window.WORLD=' + json.dumps(rows, separators=(',', ':')) + ';\n')
print(len(rows), 'ülke')
