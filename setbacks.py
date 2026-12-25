"""Measure clearance from the rendered road strips. Requires Shapely 2."""
import json, subprocess, sys
import shapely as sh
from shapely.affinity import translate
data=json.loads(subprocess.check_output(['node','scripts/setbacks.mjs',*sys.argv[1:]]))
roads=[sh.Polygon(points).buffer(0) for points,name in data['roads']]
tree=sh.STRtree(roads)
houses=data['houses']
def shape(parts):
    return sh.union_all([sh.Polygon(p).buffer(0) for p in parts])
buildings=[shape(h['parts']) for h in houses]
def forbidden(p,obstacles,margin):
    # Minkowski difference of each convex pair defines forbidden translations.
    pieces=[]
    for b in obstacles:
        for tri in sh.constrained_delaunay_triangles(p).geoms:
            a=sh.get_coordinates(tri)[:-1]
            coords=(sh.get_coordinates(b.convex_hull)[:,None,:]-a).reshape(-1,2)
            pieces.append(sh.multipoints(coords).convex_hull)
    return sh.union_all(pieces).buffer(margin,quad_segs=24)
offsets={}
zero=sh.Point(0,0)
before=[]
closest=1000
for i,p in enumerate(buildings):
    j=tree.nearest(p)
    gap=p.distance(roads[j])
    if not houses[i]['shop']:closest=min(closest,gap)
    if gap>=3 or houses[i]['shop']:continue
    before.append(gap)
    if '--solve' not in sys.argv:
        print(houses[i]['id'],data['roads'][j][1],gap)
        continue
    local=[roads[k] for k in tree.query(p,predicate='dwithin',distance=24)]
    blocked=forbidden(p,local,3.012)
    # Remain on the original side of the street, including on tight plots.
    a,b,c,d=[complex(*v) for v in data['roads'][j][0]]
    tangent=(c+d-a-b)/abs(c+d-a-b)
    normal=1j*tangent
    if ((complex(p.centroid.x,p.centroid.y)-(a+b)/2)/normal).real<0:
        normal=-normal
    def xy(z):return (z.real,z.imag)
    blocked=blocked.union(sh.Polygon([xy(tangent*x+normal*y) for x,y in
        [(-60,-60),(60,-60),(60,-.01),(-60,-.01)]]))
    neighbours=[b for k,b in enumerate(buildings) if k!=i and b.distance(p)<20]
    if neighbours:
        adjacent=[tri for b in neighbours for tri in sh.constrained_delaunay_triangles(b).geoms]
        blocked=blocked.union(forbidden(p,adjacent,.12))
    shift=sh.shortest_line(zero,blocked.boundary).coords[-1]
    offsets[houses[i]['id']]=[round(v,4) for v in shift]
    buildings[i]=translate(p,*shift)
print(len(houses),'buildings',len(roads),'road segments',len(before),'residential violations',before.count(0),'overlapping',closest,'minimum')
if offsets: print(json.dumps(offsets,indent=2))
if not offsets and '--source' not in sys.argv:
    assert closest>=3
    index=sh.STRtree(buildings)
    new=[i for i,h in enumerate(houses) if h['id'].startswith(('infill/', 'zandra/', 'hangklip/', 'buffels/', 'anne/', 'vivian/', 'susan/', 'jally/', 'sidney/'))]
    sides=[i for i in new if houses[i]['id'].startswith(('vivian/', 'susan/', 'jally/', 'sidney/'))]
    if sides:
        print(len(sides),'side street structures, minimum clearance',min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in sides))
    anne=[i for i in new if houses[i]['id'].startswith('anne/')]
    if anne:
        print(len(anne),'Anne structures, minimum road clearance',
              min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in anne))
    buffels=[i for i in new if houses[i]['id'].startswith('buffels/')]
    if buffels:
        print(len(buffels),'Buffels structures, minimum road clearance',
              min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in buffels))
    corridor=[i for i in new if houses[i]['id'].startswith('hangklip/')]
    if corridor:
        print(len(corridor),'Hangklip structures, minimum road clearance',
              min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in corridor))
    for i in new:
        assert list(index.query(buildings[i],predicate='intersects'))==[i],houses[i]['id']
    if new:
        print(len(new),'procedural structures with no building overlaps, minimum road clearance',
              min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in new))
    zandra=[i for i in new if houses[i]['id'].startswith('zandra/')]
    if zandra:
        print(len(zandra),'Zandra structures, minimum road clearance',
              min(buildings[i].distance(roads[tree.nearest(buildings[i])]) for i in zandra))
    original=json.loads(subprocess.check_output(['node','scripts/setbacks.mjs','--source']))
    original_shapes=[shape(h['parts']) for h in original['houses']]
    moved=[i for i,b in enumerate(buildings) if b.hausdorff_distance(original_shapes[i])>.001]
    for i in moved:
        assert original_shapes[i].distance(roads[tree.nearest(original_shapes[i])])<3
        assert all(b.disjoint(buildings[i]) for j,b in enumerate(buildings) if j!=i),houses[i]['id']
    print(len(moved),'moved, none overlap another mapped building')
