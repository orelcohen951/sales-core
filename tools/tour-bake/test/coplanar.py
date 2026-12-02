# Finds faces of different objects that lie in the same plane, face the same way and overlap.
# Cycles shadows such faces onto each other: black streaks in renders and dark seams in lightmaps.
# Faces nobody can see are ignored: undersides on the floor and backs pressed against a wall.
#   python coplanar.py -- scene.blend meta.json     (prints COPLANAR_OK, or the pairs and COPLANAR_FAIL)
import bpy, sys, collections, json
argv = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.open_mainfile(filepath=argv[0])
ROOMS = json.load(open(argv[1]))['rooms']; TI = 0.12
def hidden(ax, c, pos):
    """an underside on the floor, or a back pressed against a wall (face pointing at a wall face < 2.5 cm away)"""
    if ax == 2: return (not pos) and c < 0.012
    for q in ROOMS:
        if ax == 0: wall = q['x'] + q['w'] - TI / 2 if pos else q['x'] + TI / 2            # Blender x = plan x
        else:       wall = -(q['y'] + TI / 2) if pos else -(q['y'] + q['h'] - TI / 2)    # Blender y = -plan y
        if abs(c - wall) < 0.025: return True
    return False
planes = collections.defaultdict(list)
for o in bpy.data.objects:
    if o.type != 'MESH' or o.users_collection[0].name not in ('arch', 'furn'): continue
    mw = o.matrix_world
    for p in o.data.polygons:
        n = (mw.to_3x3() @ p.normal).normalized()
        ax = max(range(3), key=lambda k: abs(n[k]))
        if abs(n[ax]) < 0.999: continue
        vs = [mw @ o.data.vertices[v].co for v in p.vertices]
        c = round(vs[0][ax], 3)
        u, w = [k for k in range(3) if k != ax]
        r = (min(v[u] for v in vs), max(v[u] for v in vs), min(v[w] for v in vs), max(v[w] for v in vs))
        if hidden(ax, c, n[ax] > 0): continue
        planes[(ax, c, n[ax] > 0)].append((o.name, r))
def overlaps(a, b):
    return min(a[1], b[1]) - max(a[0], b[0]) > 1e-3 and min(a[3], b[3]) - max(a[2], b[2]) > 1e-3
# undersides resting on another object's top are hidden too
for key in [k for k in planes if k[0] == 2 and not k[2]]:
    tops = planes.get((2, key[1], True), [])
    planes[key] = [f for f in planes[key] if not any(t[0] != f[0] and overlaps(t[1], f[1]) for t in tops)]
bad = []
for key, fs in planes.items():
    fs.sort(key=lambda f: f[1][0])
    for i in range(len(fs)):
        a = fs[i]
        for j in range(i + 1, len(fs)):
            b = fs[j]
            if b[1][0] >= a[1][1]: break
            if a[0] == b[0]: continue
            ov = (min(a[1][1], b[1][1]) - max(a[1][0], b[1][0])) * (min(a[1][3], b[1][3]) - max(a[1][2], b[1][2]))
            if ov > 0.002 and min(a[1][3], b[1][3]) > max(a[1][2], b[1][2]):
                bad.append((round(ov, 4), key, a[0], b[0]))
bad.sort(reverse=True)
for b in bad[:40]: print('COPLANAR', b)
print('COPLANAR_COUNT', len(bad))
print('COPLANAR_OK' if not bad else 'COPLANAR_FAIL')
