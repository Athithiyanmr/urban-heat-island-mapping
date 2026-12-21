"""Small files that make the atlas load fast.

Writes data/city/ (see build_cells.py), data/summary.json (one average per corporation, season and year, and
the seasons that have a rural reference file) and data/corporations_light.json (the boundaries, rounded to 1 m).
It also writes data/districts_light.json (district outlines with fewer points), which the atlas does not load
now. It is kept for a later district level.
Run again after adding or replacing a file in data/cells/, data/rural/ or data/air/, or after changing
refYear, refBuilt or refMin in js/heat.js. Needs Python 3 and shapely 2:

    python3 tools/build_summary.py

The rules are the same as in js/heat.js and js/lod1.js. The atlas needs data/city/. It works without the others, only slower.
"""
import csv, json, os, re
import shapely
import build_cells
from shapely.geometry import shape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEASONS = ['summer', 'annual', 'winter', 'sw_monsoon', 'ne_monsoon']
KEYS = ['d_mean', 'n_mean', 'suhi_d', 'suhi_n', 'ndvi', 'built', 'built_chg', 'cells', 'a_max', 'a_min']


def path(*parts):
    return os.path.join(ROOT, *parts)


def load(*parts):
    with open(path(*parts), encoding='utf-8') as f:
        return json.load(f)


def save(data, *parts):
    with open(path(*parts), 'w', encoding='utf-8') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print(parts[-1], round(os.path.getsize(path(*parts)) / 1000), 'KB')


def number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def mean(rows, key):
    v = [r[key] for r in rows if number(r.get(key))]
    return sum(v) / len(v) if v else None


def setting(name):
    with open(path('js', 'heat.js'), encoding='utf-8') as f:
        return float(re.search(name + r':\s*([\d.]+)', f.read()).group(1))


REF = {k: setting(k) for k in ('refYear', 'refBuilt', 'refMin')}


def rural(season):
    out, file = {}, path('data', 'rural', 'rural_%s.csv' % season)
    if os.path.exists(file):
        with open(file, encoding='utf-8') as f:
            for r in csv.DictReader(f):
                if r['day'] and r['night'] and float(r['cells'] or 0) >= REF['refMin']:
                    out.setdefault(r['slug'], {})[int(r['year'])] = (float(r['day']), float(r['night']))
    return out


def summarise(features, edge, ring):
    inside, rows = {}, []
    for f in features:
        p = f['properties']
        if p['cell_id'] not in inside:      # keep the cells that overlap the boundary
            inside[p['cell_id']] = shape(f['geometry']).intersection(edge).area > 0
        if inside[p['cell_id']]:
            rows.append(p)
    first = {}
    for p in sorted(rows, key=lambda r: r['year']):
        if number(p.get('built')):
            p['built_chg'] = p['built'] - first.setdefault(p['cell_id'], p['built'])
    low = {p['cell_id'] for p in rows if p['year'] == REF['refYear'] and number(p.get('built'))
           and p['built'] < REF['refBuilt'] and not (number(p.get('ndwi')) and p['ndwi'] > 0)}
    years = {}
    for p in rows:
        years.setdefault(p['year'], []).append(p)
    # From 2021 the air temperature source leaves out more of the coast, so averages use only the cells
    # that have a value in every year it covers (same rule as steadyAir in js/app.js)
    air_years = {p['year'] for p in rows if number(p.get('a_max'))}
    count = {}
    for p in rows:
        if number(p.get('a_max')):
            count[p['cell_id']] = count.get(p['cell_id'], 0) + 1
    steady = {c for c, n in count.items() if n == len(air_years)}
    use_ring = any(y in ring for y in years)
    kind = 'ring' if use_ring else 'inside' if len(low) >= REF['refMin'] else 'none'
    out = {}
    for y, all_ in sorted(years.items()):
        base = (None, None)
        if use_ring:
            base = ring.get(y, base)
        elif kind == 'inside':
            ref = [p for p in all_ if p['cell_id'] in low]
            base = (mean(ref, 'd_mean'), mean(ref, 'n_mean'))
        city = [p for p in all_ if kind != 'inside' or p['cell_id'] not in low]
        day, night = mean(city, 'd_mean'), mean(city, 'n_mean')
        vals = [mean(all_, 'd_mean'), mean(all_, 'n_mean'),
                None if base[0] is None or day is None else day - base[0],
                None if base[1] is None or night is None else night - base[1],
                mean(all_, 'ndvi'), mean(all_, 'built'), mean(all_, 'built_chg'), len(all_),
                *(mean([p for p in all_ if p['cell_id'] in steady], k) for k in ('a_max', 'a_min'))]
        out[y] = [None if v is None else round(v, 3) for v in vals]
    return {'ref': kind, 'years': out}


def rounded(c):
    """Coordinates to 5 decimals, about 1 m, without repeated points."""
    if isinstance(c[0], (int, float)):
        return [round(c[0], 5), round(c[1], 5)]
    out = [rounded(x) for x in c]
    if isinstance(out[0][0], (int, float)):
        out = [p for i, p in enumerate(out) if i == 0 or p != out[i - 1]]
    return out


def light_corporations():
    save({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'Corporatio': f['properties']['Corporatio']},
         'geometry': {'type': f['geometry']['type'], 'coordinates': rounded(f['geometry']['coordinates'])}}
        for f in load('data', 'corporations.geojson')['features'] if f['geometry']]}, 'data', 'corporations_light.json')


def main():
    build_cells.main()
    light_corporations()
    edges = {}
    for f in load('data', 'corporations.geojson')['features']:
        if f['geometry']:
            slug = re.sub('[^a-z0-9]+', '_', f['properties']['Corporatio'].lower())
            edges[slug] = shapely.make_valid(shape(f['geometry']))
    out = {'keys': KEYS, 'settings': REF, 'rural': [s for s in SEASONS if rural(s)], 'seasons': {}}
    for season in SEASONS:
        rings, done = rural(season), {}
        for slug, edge in edges.items():
            if os.path.exists(path('data', 'cells', '%s_%s.geojson' % (slug, season))):
                features = load('data', 'cells', '%s_%s.geojson' % (slug, season))['features']
                if features:
                    build_cells.add_air(features, slug, season)
                    done[slug] = summarise(features, edge, rings.get(slug, {}))
            else:
                print('no file yet:', slug, season)
        out['seasons'][season] = done
    save(out, 'data', 'summary.json')

    features = load('data', 'districts.geojson')['features']
    # 0.001 degrees is about 100 m, too small to see at the zoom levels where districts are drawn
    light = [shapely.make_valid(shape(f['geometry']).simplify(0.001)) for f in features]
    light = shapely.set_precision(light, 0.0001)
    save({'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'dist_name': re.sub('^The(?=[A-Z])', 'The ', f['properties']['dist_name'])},
         'geometry': json.loads(shapely.to_geojson(g))} for f, g in zip(features, light)]}, 'data', 'districts_light.json')


if __name__ == '__main__':
    main()
