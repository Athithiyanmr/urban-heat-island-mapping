"""Small city files for the atlas, made from the Earth Engine exports.

Reads data/cells/<corporation>_<season>.geojson and writes data/city/<corporation>_<season>.json.
Air temperature is added from data/air/air_<season>.csv (gee/air_temp.js) where that file exists.
tools/build_summary.py runs this first, so there is no need to run it alone. Needs only Python 3.

Each file holds the years, the cell ids and one list of whole numbers per value. A list goes through
the cells of the first year, then the second, and so on. Each number is the change from the same cell's
last known value (from 0 at the start), times SCALE. null means no value.
Left out, because js/app.js works them out again (unpack): cell outlines, which follow from the MODIS row
and column in the cell id, and the day-night differences. The exported z and class are also left out,
because js/heat.js has its own. A cell whose outline or differences do not follow stops the build.
"""
import csv, json, math, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEASONS = ['summer', 'annual', 'winter', 'sw_monsoon', 'ne_monsoon']
# Night mean, NDVI and built-up decide the hotspot class, so they keep two more digits
SCALE = {'d_mean': 1000, 'd_median': 1000, 'd_max': 1000, 'n_mean': 100000, 'n_median': 1000, 'n_max': 1000,
         'ndvi': 1000000, 'ndbi': 10000, 'ndwi': 10000, 'built': 100000, 'a_max': 1000, 'a_min': 1000}
AIR = ('a_max', 'a_min')
_air = {}


def add_air(features, slug, season):
    """Give each cell its air temperature, matched on corporation, cell and year."""
    if season not in _air:
        _air[season], file = {}, os.path.join(ROOT, 'data', 'air', 'air_%s.csv' % season)
        if os.path.exists(file):
            with open(file, encoding='utf-8', newline='') as f:
                for r in csv.DictReader(f):
                    _air[season][r['slug'], r['cell_id'], int(float(r['year']))] = [float(r[k]) for k in AIR]
    for f in features:
        p = f['properties']
        p.update(zip(AIR, _air[season].get((slug, p['cell_id'], int(p['year'])), ())))


def outline(cell_id):
    col, row = map(int, cell_id.split(','))
    def corner(c, r):
        lat = 90 - r / 120
        return (c / 120 - 180) / math.cos(math.radians(lat)), lat
    return [corner(col, row), corner(col, row + 1), corner(col + 1, row + 1), corner(col + 1, row), corner(col, row)]


def check(feature, name):
    p, g = feature['properties'], feature['geometry']
    ring = g['coordinates'][0]
    same = g['type'] == 'Polygon' and len(g['coordinates']) == 1 and len(ring) == 5 and all(
        abs(a - b) < 1e-7 for u, v in zip(ring, outline(p['cell_id'])) for a, b in zip(u, v))
    if not same:
        raise SystemExit('%s: the outline of cell %s does not match its id' % (name, p['cell_id']))
    for k in ('mean', 'median', 'max'):
        if abs(p['df_' + k] - (p['d_' + k] - p['n_' + k])) > 1e-6:
            raise SystemExit('%s: df_%s of cell %s is not day minus night' % (name, k, p['cell_id']))


def pack(features, name):
    for f in features:
        check(f, name)
    rows = [f['properties'] for f in features]
    years, cells = sorted({p['year'] for p in rows}), list(dict.fromkeys(p['cell_id'] for p in rows))
    at = {(p['year'], p['cell_id']): p for p in rows}
    values = {}
    for key, scale in SCALE.items():
        if key in AIR and not any(key in p for p in rows):
            continue
        last, out = dict.fromkeys(cells, 0), []
        for y in years:
            for c in cells:
                v = at.get((y, c), {}).get(key)
                if v is None:
                    out.append(None)
                else:
                    v = round(v * scale)
                    out.append(v - last[c])
                    last[c] = v
        values[key] = out
    return {'years': years, 'cells': cells, 'scale': {k: SCALE[k] for k in values}, 'values': values}


def main():
    source, target = os.path.join(ROOT, 'data', 'cells'), os.path.join(ROOT, 'data', 'city')
    os.makedirs(target, exist_ok=True)
    count = before = after = 0
    for file in sorted(os.listdir(source)):
        name, ext = os.path.splitext(file)
        if ext != '.geojson' or not name.endswith(tuple('_' + s for s in SEASONS)):
            continue
        with open(os.path.join(source, file), encoding='utf-8') as f:
            features = json.load(f)['features']
        if not features:
            print('empty export, skipped:', file)
            continue
        season = next(s for s in SEASONS if name.endswith('_' + s))
        add_air(features, name[:-len(season) - 1], season)
        out = os.path.join(target, name + '.json')
        with open(out, 'w', encoding='utf-8') as f:
            json.dump(pack(features, file), f, separators=(',', ':'))
        count += 1
        before += os.path.getsize(os.path.join(source, file))
        after += os.path.getsize(out)
    print('%d city files, %.1f MB from %.1f MB' % (count, after / 1e6, before / 1e6))


if __name__ == '__main__':
    main()
