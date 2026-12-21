"""Distance from every 1 km cell centre to the nearest water body, coast and major road.

Writes data/context.json, which the atlas reads for the hotspot score.
Source: OpenStreetMap through the Overpass API ((c) OpenStreetMap contributors, ODbL).
Needs Python 3 and numpy. Run again only when the corporations or cells change:

    python3 tools/build_context.py [cache_folder]
"""
import glob, json, math, os, sys, time, urllib.parse, urllib.request
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '.osm_cache')
SERVER = 'https://overpass-api.de/api/interpreter'
MARGIN = 0.1        # degrees searched beyond the cells (about 11 km)
MIN_WATER = 10000   # m2; smaller ponds cannot matter at 1 km
ROADS = 'motorway|trunk|primary|secondary'


def fetch(name, query):
    path = os.path.join(CACHE, name + '.json')
    if os.path.exists(path):
        return json.load(open(path))
    body = urllib.parse.urlencode({'data': query}).encode()
    for attempt in range(25):
        try:
            req = urllib.request.Request(SERVER, body, {'User-Agent': 'lst-atlas-build/1.0'})
            data = json.load(urllib.request.urlopen(req, timeout=200))
            if data.get('remark'):      # Overpass reports timeouts here, with partial results
                raise RuntimeError(data['remark'])
            json.dump(data, open(path, 'w'))
            time.sleep(3)
            return data
        except Exception as e:
            print('  retry', name, e, flush=True)
            time.sleep(min(60, 10 * (attempt + 1)))
    raise SystemExit('Could not download ' + name)


def lines(element):
    if element['type'] == 'way':
        return [element.get('geometry') or []]
    return [m.get('geometry') or [] for m in element.get('members', []) if m['type'] == 'way']


def segments(element, project):
    out = []
    for line in lines(element):
        p = [project(q['lon'], q['lat']) for q in line if q]
        out += [a + b for a, b in zip(p, p[1:])]
    return np.array(out, float).reshape(-1, 4)


def area(s):
    # Absolute shoelace sum; only used to drop small ponds, so ring direction is ignored
    return abs(np.sum(s[:, 0] * s[:, 3] - s[:, 2] * s[:, 1])) / 2


def distance(x, y, s):
    dx, dy = s[:, 2] - s[:, 0], s[:, 3] - s[:, 1]
    t = np.clip(((x - s[:, 0]) * dx + (y - s[:, 1]) * dy) / np.maximum(dx * dx + dy * dy, 1e-9), 0, 1)
    return float(np.min(np.hypot(s[:, 0] + t * dx - x, s[:, 1] + t * dy - y)))


def inside(x, y, s):
    # Even-odd rule over all edges, so holes (islands) count as outside
    c = (s[:, 1] > y) != (s[:, 3] > y)
    s = s[c]
    return bool(np.sum(x < (s[:, 2] - s[:, 0]) * (y - s[:, 1]) / (s[:, 3] - s[:, 1]) + s[:, 0]) % 2)


def main():
    os.makedirs(CACHE, exist_ok=True)
    result = {}
    for path in sorted(glob.glob(os.path.join(ROOT, 'data/cells/*_annual.geojson'))):
        slug = os.path.basename(path)[:-len('_annual.geojson')]
        cells = {}
        for f in json.load(open(path))['features']:
            if f['properties']['cell_id'] not in cells:
                g = f['geometry']
                ring = g['coordinates'][0] if g['type'] == 'Polygon' else g['coordinates'][0][0]
                r = np.array(ring[:-1])
                cells[f['properties']['cell_id']] = (r[:, 0].mean(), r[:, 1].mean())
        lon, lat = zip(*cells.values())
        box = '%.4f,%.4f,%.4f,%.4f' % (min(lat) - MARGIN, min(lon) - MARGIN, max(lat) + MARGIN, max(lon) + MARGIN)
        lat0, lon0 = sum(lat) / len(lat), sum(lon) / len(lon)
        k = 111320 * math.cos(math.radians(lat0))
        project = lambda a, b: ((a - lon0) * k, (b - lat0) * 110600)

        head = '[out:json][timeout:180];'
        water = fetch(slug + '_water', head + '(way["natural"="water"](%s);relation["natural"="water"](%s);'
                      'way["landuse"="reservoir"](%s);way["natural"="coastline"](%s););out geom;' % ((box,) * 4))
        roads = fetch(slug + '_roads', head + 'way["highway"~"^(%s)$"](%s);out geom;' % (ROADS, box))

        bodies, coast = [], []
        for e in water['elements']:
            s = segments(e, project)
            if not len(s):
                continue
            if e.get('tags', {}).get('natural') == 'coastline':
                coast.append(s)
            elif area(s) >= MIN_WATER:
                bodies.append(s)
        road = np.vstack([s for s in (segments(e, project) for e in roads['elements']) if len(s)])
        shore = np.vstack(bodies + coast)

        out = {}
        for cid, (a, b) in cells.items():
            x, y = project(a, b)
            w = 0 if any(inside(x, y, s) for s in bodies) else distance(x, y, shore)
            out[cid] = [round(w), round(distance(x, y, road))]
        result[slug] = out
        v = np.array(list(out.values()))
        print('%-14s %4d cells, %4d water bodies, coast %s, water median %5d m, road median %5d m' % (
            slug, len(out), len(bodies), 'yes' if coast else 'no', np.median(v[:, 0]), np.median(v[:, 1])), flush=True)

    text = {'source': 'OpenStreetMap contributors (ODbL)', 'built': time.strftime('%Y-%m-%d'),
            'fields': ['metres to water body or coast', 'metres to major road'], 'cells': result}
    with open(os.path.join(ROOT, 'data/context.json'), 'w') as f:
        json.dump(text, f, separators=(',', ':'))


main()
