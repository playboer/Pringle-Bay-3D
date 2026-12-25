"""Plan illustrative residential sites using the supplied DEM and road network.

Run from the project root with Pillow and Shapely 2. The OSM extract does
not contain cadastral boundaries, so this estimates capacity by frontage.
"""
import json
import math
import random
import subprocess
import sys
from collections import defaultdict
from pathlib import Path

import shapely as sh
from PIL import Image

terrain = Path('public/terrain')
meta = json.loads((terrain / 'terrain_meta.json').read_text())
dem = Image.open(terrain / 'pringle_bay_heightmap.png')
features = json.loads((terrain / 'pringle_bay_osm.geojson').read_text())['features']
model = json.loads(subprocess.check_output(['node', 'scripts/setbacks.mjs', '--mapped']))
rng = random.Random(7149)


def project(pair):
    lon, lat = pair
    return (((lon - meta['minLon']) / (meta['maxLon'] - meta['minLon']) - .5) * meta['widthMeters'],
            (.5 - (lat - meta['minLat']) / (meta['maxLat'] - meta['minLat'])) * meta['depthMeters'])


def elevation(x, z):
    u = (x / meta['widthMeters'] + .5) * (dem.width - 1)
    v = (z / meta['depthMeters'] + .5) * (dem.height - 1)
    i, j = math.floor(u), math.floor(v)
    a, b = u - i, v - j
    # Same diagonal as the Three.js ground mesh.
    if a + b > 1:
        i, j, a, b, step = i + 1, j + 1, 1 - a, 1 - b, -1
    else:
        step = 1
    code = (dem.getpixel((i, j)) * (1 - a - b) + dem.getpixel((i + step, j)) * a +
            dem.getpixel((i, j + step)) * b)
    return meta['minElevationMeters'] + code / 65535 * (meta['maxElevationMeters'] - meta['minElevationMeters'])


# Keep the coastal point and residential basin. Stop at the southern pass,
# the northern reserve and the eastern ends of the streets. Reserve the
# commercial centre for the hand-modelled stores and parking areas.
village = sh.Polygon([(-1780, -80), (-500, -260), (0, -930), (1090, -825),
                      (1190, -375), (1790, -268), (1790, 95), (800, 575),
                      (240, 680), (-960, 583), (-1160, 750), (-1480, 520)])
ox, oz = model['origin']['x'], model['origin']['z']
centre = sh.box(ox - 180, oz - 122, ox + 126, oz + 132)
zone = village.difference(centre)
roads = sh.STRtree([sh.Polygon(p).buffer(0) for p, _ in model['roads']])
obstacles = []
occupied = []
for house in model['houses']:
    footprint = sh.Polygon(house['parts'][0]).buffer(0)
    obstacles.extend(sh.Polygon(p).buffer(0) for p in house['parts'])
    if not house['shop'] and zone.contains(footprint.centroid) and footprint.area >= 55:
        occupied.append(footprint.centroid)

streets = []
for feature in features:
    props = feature['properties']
    if feature['geometry']['type'] != 'LineString':
        continue
    line = sh.LineString(list(map(project, feature['geometry']['coordinates'])))
    if props.get('waterway'):
        obstacles.append(line.buffer(22))
    if props.get('highway') in ('residential', 'living_street', 'unclassified') and props.get('name'):
        streets.append(line)
blocked = sh.STRtree(obstacles)

# Reject houses with inadequate front or side clearance, including corner
# lots. Use the full rectangular envelope even for stepped plans.
def candidate(street, distance, side):
    p = street.interpolate(distance)
    a = street.interpolate(max(distance - 6, 0))
    b = street.interpolate(distance + 6)
    bearing = math.atan2(b.y - a.y, b.x - a.x) + (math.pi if side < 0 else 0)
    offset = rng.uniform(16, 23)
    x, z = p.x - offset * math.sin(bearing), p.y + offset * math.cos(bearing)
    if not (-1770 < x < 1780 and -910 < z < 745 and 5 < elevation(x, z) < 88):
        return
    angle = bearing + rng.uniform(-.15, .15)
    width, depth = rng.uniform(11, 18), rng.uniform(8, 13)

    def corner(u, v):
        return [round(x + u * math.cos(angle) - v * math.sin(angle), 2),
                round(z + u * math.sin(angle) + v * math.cos(angle), 2)]

    w, d = width / 2, depth / 2
    ring = [corner(-w, -d), corner(w, -d), corner(w, d), corner(-w, d)]
    envelope = sh.Polygon(ring)
    if not zone.contains(envelope) or len(roads.query(envelope, predicate='dwithin', distance=5)):
        return
    access = sh.LineString([p, (x, z)]).buffer(3)
    if (len(blocked.query(envelope, predicate='dwithin', distance=8)) or
            len(blocked.query(access, predicate='intersects'))):
        return
    heights = [elevation(*corner(i * w, j * d)) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    if min(heights) < 4 or max(heights) - min(heights) > 2.05:
        return
    if width > 13 and rng.random() < .49:
        u, v = w * rng.uniform(-.27, .35), d * rng.uniform(-.12, .42)
        ring[2:3] = [corner(w, v), corner(u, v), corner(u, d)]
    return envelope.centroid, ring, envelope, access


sites = []
for street in streets:
    for side in (-1, 1):
        count = max(1, round(street.length / 26))
        for i in range(count):
            distance = (i + rng.uniform(.43, .57)) * street.length / count
            site = candidate(street, distance, side)
            if site:
                sites.append(site)

# Deduplicate adjoining streets and cul-de-sacs before choosing which lots
# remain open. Spacing and access are checked even for the vacant sites.
rng.shuffle(sites)
centres = sh.STRtree(occupied + [s[0] for s in sites])
accepted = set(range(len(occupied)))
districts = defaultdict(list)
existing = defaultdict(int)


def district(p):
    return math.floor(p.x / 350), math.floor(p.y / 350)


for point in occupied:
    existing[district(point)] += 1
for index, (point, ring, envelope, access) in enumerate(sites, len(occupied)):
    near = accepted.intersection(centres.query(point, predicate='dwithin', distance=47))
    if any(point.distance(centres.geometries[j]) < 22 for j in near):
        continue
    if any(envelope.distance(sites[k][2]) < 5 or access.intersects(sites[k][2]) or
           envelope.intersects(sites[k][3]) or access.intersects(sites[k][3])
           for k in (j - len(occupied) for j in near if j >= len(occupied))):
        continue
    accepted.add(index)
    districts[district(point)].append(ring)

# Fill sparsely mapped neighbourhoods first, retaining gaps throughout.
ranked = []
for key, rings in districts.items():
    n = existing[key]
    for i, ring in enumerate(rings):
        ranked.append(((n + i + .5) / (n + len(rings)), rng.random(), ring))
ranked.sort()
total = len(occupied) + len(ranked)
needed = max(0, round(.60 * total) - len(occupied))
plan = dict(mappedHomes=len(occupied), openPlots=len(ranked) - needed,
            homes=[r for _, _, r in ranked[:needed]])
print(len(occupied), 'mapped homes +', needed, 'new homes,', plan['openPlots'], 'open sites,',
      total, 'total,', round(100 * (len(occupied) + needed) / total, 2), '% built')
target = Path('src/village/residential.json')
if '--check' in sys.argv:
    assert json.loads(target.read_text()) == plan
else:
    target.write_text(json.dumps(plan, separators=(',', ':')).replace(']],[[', ']],\n[[') + '\n')
