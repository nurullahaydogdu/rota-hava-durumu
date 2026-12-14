#!/usr/bin/env python3
"""BG / GR / GE sınır paketlerini geoBoundaries (gbOpen) verisinden üretir.

Kullanım:  python3 tools/build-packs.py <geojson klasörü> <çıktı klasörü (www/data)>
Girdi dosyaları: <ISO3>-ADM<n>.geojson (geoBoundaries *_simplified.geojson indirmeleri).
Gerekenler: shapely, npx mapshaper (sadeleştirme ve birleştirme için).
"""
import json, os, subprocess, sys, tempfile
from shapely.geometry import shape, Point

SRC, OUT = sys.argv[1], sys.argv[2]

# alt = paketteki "ilçe" düzeyi, ust = "il" düzeyi. Kimlik aralıkları Türkiye ile çakışmaz.
COUNTRIES = {
    'BG': dict(iso3='BGR', ust='ADM1', alt='ADM2', il0=2000, ilce0=12000, tz='Europe/Sofia', ad='Bulgaristan'),
    'GR': dict(iso3='GRC', ust='ADM2', alt='ADM3', il0=3000, ilce0=13000, tz='Europe/Athens', ad='Yunanistan'),
    'GE': dict(iso3='GEO', ust='ADM1', alt='ADM2', il0=4000, ilce0=14000, tz='Asia/Tbilisi', ad='Gürcistan'),
}
# Üst bölge: Türkçe ad ve merkez şehir (hava noktası). Yoksa aynı adlı alt birim ya da iç nokta kullanılır.
UST = {
    'GR': {
        'Anatolikis Makedonias kai Thr*': ('Doğu Makedonya ve Trakya', 25.40, 41.12),
        'Kentrikis Makedonias': ('Orta Makedonya', 22.94, 40.64),
        'Dytikis Makedonias': ('Batı Makedonya', 21.79, 40.30),
        'Ipeiroy': ('Epir', 20.85, 39.66),
        'Thessalias': ('Tesalya', 22.42, 39.64),
        'Stereas Elladas': ('Orta Yunanistan', 22.43, 38.90),
        'Ionion Nison': ('İyon Adaları', 19.92, 39.62),
        'Dytikis Elladas': ('Batı Yunanistan', 21.73, 38.25),
        'Peloponnisoy': ('Mora', 22.37, 37.51),
        'Attikis': ('Attika', 23.73, 37.98),
        'Voreioy Aigaioy': ('Kuzey Ege', 26.55, 39.10),
        'Notioy Aigaioy': ('Güney Ege', 24.94, 37.44),
        'Kritis': ('Girit', 25.13, 35.34),
        'Agion Oros': ('Aynaroz', 24.24, 40.26),
    },
    'GE': {
        'Abkhazia': ('Abhazya', 41.02, 43.00),
        'Kakheti': ('Kaheti', 45.47, 41.92),
        'Kvemo Kartli': ('Kvemo Kartli', 45.00, 41.55),
        'Tbilisi': ('Tiflis', 44.79, 41.72),
        'Mtskheta-Mtianeti': ('Mtskheta-Mtianeti', 44.72, 41.85),
        'Samtskhe–Javakheti': ('Samtshe-Cavaheti', 42.98, 41.64),
        'Adjara': ('Acara', 41.64, 41.64),
        'Guria': ('Guria', 42.00, 41.92),
        'Shida Kartli': ('Şida Kartli', 44.11, 41.98),
        'Imereti': ('İmereti', 42.70, 42.27),
        'Racha-Lechkhumi and Kvemo Svaneti': ('Raça-Leçhumi ve Kvemo Svaneti', 43.15, 42.52),
        'Samegrelo-Zemo Svaneti': ('Samegrelo-Zemo Svaneti', 41.87, 42.51),
    },
    'BG': {'Sofia City': ('Sofya', 23.32, 42.70), 'Sofia': ('Sofya ili', None, None)},
}
# Aramada Türkçe karşılıklarıyla da bulunsun
ALIAS = {
    'Sofia City': 'Sofya', 'Sofya': 'Stolichna', 'Plovdiv': 'Filibe', 'Kardzhali': 'Kırcaali', 'Haskovo': 'Hasköy', 'Shumen': 'Şumnu',
    'Razgrad': 'Hezargrad', 'Ruse': 'Rusçuk', 'Burgas': 'Burgaz', 'Stara Zagora': 'Eski Zağra', 'Yambol': 'Yanbolu',
    'Sliven': 'İslimiye', 'Veliko Tarnovo': 'Tırnova', 'Pleven': 'Plevne', 'Lovech': 'Lofça', 'Pazardzhik': 'Pazarcık',
    'Kyustendil': 'Köstendil', 'Vratsa': 'İvraca', 'Varna': 'Varna',
    'Thessaloniki': 'Selanik', 'Alexandroupolis': 'Dedeağaç', 'Komotini': 'Gümülcine', 'Xanthi': 'İskeçe',
    'Kavala': 'Kavala', 'Ioannina': 'Yanya', 'Larissa': 'Yenişehir', 'Athens': 'Atina', 'Drama': 'Drama', 'Serres': 'Serez', 'Irakleio': 'Kandiye', 'Chania': 'Hanya',
    'Rodos': 'Rodos', 'Lesvos': 'Midilli', 'Didymoteichou': 'Dimetoka', 'Orestiadas': 'Kumçiftliği',
    'Tbilisi': 'Tiflis', 'Batumi': 'Batum', 'Akhaltsikhe': 'Ahıska', 'Sokhumi': 'Sohum',
}


# Görünen ad düzeltmeleri (alt birim)
RENAME = {'Stolichna': 'Sofya', 'Kavalas': 'Kavala', 'Komotinis': 'Komotini', 'Xanthis': 'Xanthi', 'Dramas': 'Drama', 'Serron': 'Serres'}
# Sınır dosyasında ayrı birim olarak bulunmayan büyük şehirler: yalnızca nokta (arama ve hava için)
EXTRA = {'GE': [('Batumi', 41.636, 41.642), ('Kutaisi', 42.699, 42.267), ('Rustavi', 45.000, 41.548), ('Poti', 41.671, 42.146)]}


def mapshaper(*args):
    subprocess.run(['npx', '--yes', 'mapshaper', *args, '-quiet'], check=True, cwd=os.path.dirname(os.path.abspath(__file__)))


def rnd(g, p=3):
    if isinstance(g[0], (int, float)):
        return [round(g[0], p), round(g[1], p)]
    return [rnd(x, p) for x in g]


def build(cc, c):
    tmp = tempfile.mkdtemp()
    alt_in = os.path.join(SRC, f"{c['iso3']}-{c['alt']}.geojson")
    ust_raw = json.load(open(os.path.join(SRC, f"{c['iso3']}-{c['ust']}.geojson")))
    ust_shapes = [(f['properties']['shapeName'], shape(f['geometry']).buffer(0)) for f in ust_raw['features']]
    # 1) alt birimleri sadeleştir (komşu sınırlar ortak kalır)
    alt_s = os.path.join(tmp, 'alt.geojson')
    mapshaper('-i', os.path.abspath(alt_in), '-simplify', '12%', 'keep-shapes', '-clean', '-o', alt_s, 'precision=0.001')
    alt = json.load(open(alt_s))
    # 2) her alt birimi iç noktasına göre üst bölgeye bağla
    feats = []
    for f in alt['features']:
        g = shape(f['geometry']).buffer(0)
        pt = g.representative_point()
        parent = next((n for n, s in ust_shapes if s.contains(pt)), None)
        if parent is None:
            parent = min(ust_shapes, key=lambda x: x[1].distance(pt))[0]
        feats.append((f, g, pt, parent))
    feats.sort(key=lambda x: (x[3], x[0]['properties']['shapeName']))
    ustmap = UST.get(cc, {})
    ust_names = sorted({x[3] for x in feats})
    il_id = {n: c['il0'] + i + 1 for i, n in enumerate(ust_names)}
    il_ad = {n: (ustmap.get(n, (n,))[0]) for n in ust_names}
    # 3) üst bölgeleri alt birimlerden birleştir (sınırlar birebir örtüşsün)
    tagged = {'type': 'FeatureCollection', 'features': [dict(f, properties={'p': x3}) for f, _, _, x3 in feats]}
    tin, tout = os.path.join(tmp, 't.geojson'), os.path.join(tmp, 'u.geojson')
    json.dump(tagged, open(tin, 'w'))
    mapshaper('-i', tin, '-dissolve2', 'p', '-clean', '-o', tout, 'precision=0.001')
    ust = json.load(open(tout))
    iller_f, ilceler_f, iller_p, ilceler_p = [], [], [], []
    for f in ust['features']:
        n = f['properties']['p']; i = il_id[n]
        iller_f.append({'type': 'Feature', 'id': i, 'properties': {'id': f'p{i}', 'ad': il_ad[n]}, 'geometry': {'type': f['geometry']['type'], 'coordinates': rnd(f['geometry']['coordinates'])}})
    for k, (f, g, pt, parent) in enumerate(feats):
        i = c['ilce0'] + k + 1; ad = RENAME.get(f['properties']['shapeName'], f['properties']['shapeName'])
        ilceler_f.append({'type': 'Feature', 'id': i, 'properties': {'id': f'd{i}', 'ad': ad, 'il': il_ad[parent]}, 'geometry': {'type': f['geometry']['type'], 'coordinates': rnd(f['geometry']['coordinates'])}})
        row = [f'd{i}', ad, il_ad[parent], round(pt.x, 3), round(pt.y, 3)]
        if ALIAS.get(ad) and ALIAS[ad] != ad: row.append(ALIAS[ad])
        ilceler_p.append(row)
    for k2, (ad, lon, lat) in enumerate(EXTRA.get(cc, [])):
        pt = Point(lon, lat)
        parent = next((n for n, s in ust_shapes if s.contains(pt)), None) or min(ust_shapes, key=lambda x: x[1].distance(pt))[0]
        i = c['ilce0'] + 900 + k2
        row = [f'd{i}', ad, il_ad[parent], lon, lat]
        if ALIAS.get(ad): row.append(ALIAS[ad])
        ilceler_p.append(row)
    for n in ust_names:
        i = il_id[n]; m = ustmap.get(n)
        if m and m[1] is not None: lon, lat = m[1], m[2]
        else:
            same = next((r for r in ilceler_p if r[2] == il_ad[n] and r[1] == n), None)
            if same: lon, lat = same[3], same[4]
            else:
                p = next(s for nn, s in ust_shapes if nn == n).representative_point(); lon, lat = round(p.x, 3), round(p.y, 3)
        row = [f'p{i}', il_ad[n], None, lon, lat]
        if ALIAS.get(n) and ALIAS[n] != il_ad[n]: row.append(ALIAS[n])
        iller_p.append(row)
    allc = [x for f in iller_f for x in json.dumps(f['geometry']['coordinates'])]
    xs, ys = [], []
    for f in iller_f:
        def walk(a):
            if isinstance(a[0], (int, float)): xs.append(a[0]); ys.append(a[1])
            else: [walk(b) for b in a]
        walk(f['geometry']['coordinates'])
    pack = {'cc': cc, 'ad': c['ad'], 'tz': c['tz'], 'bbox': [min(xs), min(ys), max(xs), max(ys)],
            'iller': {'type': 'FeatureCollection', 'features': iller_f}, 'ilceler': {'type': 'FeatureCollection', 'features': ilceler_f},
            'places': {'iller': iller_p, 'ilceler': ilceler_p}}
    head = '/* Veri: geoBoundaries (gbOpen), sadeleştirilmiş türev. Lisans ayrıntıları: data/LICENSE-DATA.txt. Üretim: tools/build-packs.py */\n'
    path = os.path.join(OUT, f'pack-{cc.lower()}.js')
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write(head + 'window.PACKS=window.PACKS||{};PACKS.' + cc + '=' + json.dumps(pack, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print(cc, len(iller_f), 'üst', len(ilceler_f), 'alt', os.path.getsize(path) // 1024, 'KB')


for cc, c in COUNTRIES.items():
    build(cc, c)
