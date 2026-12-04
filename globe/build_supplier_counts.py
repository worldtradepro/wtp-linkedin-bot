"""Builds globe/supplier_counts.json for the WHO MAKES IT? episodes: COUNTS ONLY (no company names leave this script),
from the Supplier Finder data file (same file as worldtradepro.com/suppliers/). Run locally where the file is:
    python -I globe/build_supplier_counts.py <suppliers.csv> <snippet_51 dump with country centroids> globe/supplier_counts.json
Units: China -> province (the place field holds the province); other countries -> the country, or its main city when one
city holds at least half of that country's companies (and 30+) and we know where the city is."""
import csv, json, re, sys, collections

CSV, SNIP, OUT = sys.argv[1:4]
COLS = 'id name alt country place grp cat kind award big srcn shown'.split()
CATS = {  # Supplier Finder category -> words used on screen (plural, lower case)
    'Pipes, fittings and flanges': 'pipe fittings', 'Valves and actuators': 'industrial valves', 'Pumps and compressors': 'pumps and compressors',
    'Transformers and reactors': 'power transformers', 'Cables and wires': 'power cables', 'Switchgear': 'switchgear',
    'Heat exchangers': 'heat exchangers', 'Pressure vessels and reactors': 'pressure vessels', 'Generators, motors and engines': 'generators and motors',
    'Boilers and turbines': 'boilers and turbines', 'Solar modules, inverters and parts': 'solar modules and inverters',
    'Energy storage and batteries': 'battery storage systems', 'Explosion-proof (Ex) equipment': 'explosion-proof equipment',
    'Instruments and automation': 'instruments and automation', 'Castings, forgings and fasteners': 'castings and forgings',
    'OCTG and line pipe': 'line pipe and OCTG', 'Mining and mineral processing equipment': 'mining equipment',
    'Port, lifting and conveying equipment': 'cranes and conveyors', 'Tanks and storage': 'storage tanks',
    'Chemical process equipment': 'chemical process equipment', 'Safety and fire protection': 'fire protection equipment',
    'Steel and metal materials': 'steel products', 'Hydrogen and CCUS': 'hydrogen equipment', 'Drilling, wellhead and downhole': 'drilling and wellhead equipment',
    'Wind': 'wind turbine parts', 'Marine equipment': 'marine equipment', 'Metallurgical and rolling equipment': 'steel mill equipment',
}
PROV = {'anhui': (31.8, 117.2), 'beijing': (39.9, 116.4), 'chongqing': (29.6, 106.5), 'fujian': (26.1, 119.3), 'gansu': (36.1, 103.8),
        'guangdong': (23.2, 113.3), 'guangxi': (22.8, 108.3), 'guizhou': (26.6, 106.7), 'hainan': (20.0, 110.3), 'hebei': (38.3, 115.9),
        'heilongjiang': (45.8, 126.6), 'henan': (34.7, 113.6), 'hubei': (30.6, 114.3), 'hunan': (28.2, 112.9), 'inner mongolia': (40.8, 111.7),
        'jiangsu': (32.9, 119.6), 'jiangxi': (28.7, 115.9), 'jilin': (43.9, 125.3), 'liaoning': (41.3, 122.6), 'ningxia': (38.5, 106.3),
        'qinghai': (36.6, 101.8), 'shaanxi': (34.3, 108.9), 'shandong': (36.4, 118.3), 'shanghai': (31.2, 121.5), 'shanxi': (37.9, 112.6),
        'sichuan': (30.6, 104.1), 'tianjin': (39.1, 117.2), 'tibet': (29.7, 91.1), 'xinjiang': (43.8, 87.6), 'yunnan': (25.0, 102.7),
        'zhejiang': (29.2, 120.3), 'hong kong': (22.3, 114.2)}
CITIES = {('turkey', 'istanbul'): (41.02, 28.95), ('turkey', 'i̇stanbul'): (41.02, 28.95), ('united kingdom', 'london'): (51.5, -0.12),
          ('united states', 'houston'): (29.76, -95.37), ('south korea', 'busan'): (35.1, 129.0), ('japan', 'osaka'): (34.7, 135.5),
          ('japan', 'tokyo'): (35.7, 139.7), ('india', 'mumbai'): (19.08, 72.88), ('india', 'pune'): (18.52, 73.86),
          ('italy', 'milan'): (45.46, 9.19), ('germany', 'hamburg'): (53.55, 9.99), ('netherlands', 'rotterdam'): (51.92, 4.48),
          ('united arab emirates', 'dubai'): (25.2, 55.27), ('singapore', 'singapore'): (1.35, 103.82), ('malaysia', 'kuala lumpur'): (3.14, 101.69)}
cen = {m[0]: (float(m[1]), float(m[2])) for m in re.findall(r"'([^']+)'=>\[(-?[\d.]+),(-?[\d.]+)\]", open(SNIP, encoding='utf-8', errors='replace').read())}
rows = [dict(zip(COLS, x)) for x in csv.reader(open(CSV, encoding='utf-8'))]
out = {'_note': 'Counts only, from the World Trade Pro Supplier Finder list (our list, not the whole market). No names.', 'categories': {}}
for cat, label in CATS.items():
    rs = [r for r in rows if r['cat'] == cat and r['country']]
    if not rs: continue
    by_c = collections.defaultdict(list)
    for r in rs: by_c[r['country']].append(r)
    units = []
    for c, lst in by_c.items():
        tot = {'n': len(lst), 'makers': sum(r['kind'] == 'Manufacturer' for r in lst), 'big': sum(r['big'] == '1' for r in lst)}
        if c == 'China':
            g = collections.defaultdict(list)
            for r in lst: g[r['place'].strip().lower()].append(r)
            for p, l2 in g.items():
                if p in PROV:
                    units.append({'country': c, 'label': p.title() + ' province' if p not in ('beijing', 'shanghai', 'tianjin', 'chongqing', 'hong kong') else p.title(),
                                  'lat': PROV[p][0], 'lng': PROV[p][1], 'n': len(l2), 'makers': sum(r['kind'] == 'Manufacturer' for r in l2),
                                  'big': sum(r['big'] == '1' for r in l2), 'countryTotal': tot, 'kind': 'province'})
            continue
        cities = collections.Counter(r['place'].strip().lower().replace('i̇', 'i') for r in lst if r['place'].strip())
        top = cities.most_common(1)
        topcity = None
        if top:
            name, k = top[0]
            if (c.lower(), name) in CITIES and k >= 30 and k >= 0.5 * len(lst):
                topcity = name
        if topcity:
            l2 = [r for r in lst if r['place'].strip().lower().replace('i̇', 'i') == topcity]
            la, lo = CITIES[(c.lower(), topcity)]
            units.append({'country': c, 'label': topcity.title(), 'lat': la, 'lng': lo, 'n': len(l2), 'makers': sum(r['kind'] == 'Manufacturer' for r in l2),
                          'big': sum(r['big'] == '1' for r in l2), 'countryTotal': tot, 'kind': 'city'})
        elif c in cen:
            tc = top[0] if top and top[0][1] >= 8 else None
            units.append({'country': c, 'label': c, 'lat': cen[c][0], 'lng': cen[c][1], **tot, 'countryTotal': tot, 'kind': 'country',
                          'topCity': tc[0].title() if tc and not re.search(r'[^\x00-\x7f]', tc[0]) and tc[0] != tc[0].upper() else None})
    # dots: one per unit with known position, plus provinces/cities
    countries = sorted(((c, len(l)) for c, l in by_c.items()), key=lambda x: -x[1])
    out['categories'][cat] = {'label': label, 'total': len(rs), 'countries': len(by_c), 'makers': sum(r['kind'] == 'Manufacturer' for r in rs),
                              'countryRank': countries[:10], 'units': sorted(units, key=lambda u: -u['n'])}
json.dump(out, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
for cat, v in out['categories'].items():
    print(f"{v['total']:6d} {cat} | top: " + ', '.join(f"{u['label']} {u['n']}" for u in v['units'][:5]))
