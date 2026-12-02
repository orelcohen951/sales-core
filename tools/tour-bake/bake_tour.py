# Bakes lightmaps for a scene made by build_tour.py and exports a GLB + float lightmaps (.npy).
#   python bake_tour.py -- <scene.blend> <outdir> [arch_res=2048] [furn_res=2048] [samples=96] [furn_samples=48]
# Output: apartment.glb (TEXCOORD_1 = lightmap UV), lm_arch.npy, lm_ceil.npy, lm_furn.npy (linear irradiance).
# lm2png.py turns the .npy files into denoised PNG/WebP lightmaps (value / SCALE, sRGB encoded).
import bpy, sys, os, math, time
import numpy as np
argv = sys.argv[sys.argv.index('--') + 1:]
BLEND, OUT = argv[0], argv[1]
AR = int(argv[2]) if len(argv) > 2 else 2048
FR = int(argv[3]) if len(argv) > 3 else 2048
SAMPLES = int(argv[4]) if len(argv) > 4 else 96
FS = int(argv[5]) if len(argv) > 5 else max(16, SAMPLES // 2)
TRI_CAP = int(os.environ.get('TOUR_TRI_CAP', '6000'))     # per imported furniture mesh (mobile budget)
os.makedirs(OUT, exist_ok=True)
t0 = time.time()
bpy.ops.wm.open_mainfile(filepath=BLEND)
sc = bpy.context.scene; vl = bpy.context.view_layer

def objs(cname):
    c = bpy.data.collections.get(cname)
    return [o for o in c.all_objects if o.type == 'MESH'] if c else []

def decimate(cname):
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs(cname):
        e = o.evaluated_get(dg); m = e.to_mesh(); n = sum(len(p.vertices) - 2 for p in m.polygons); e.to_mesh_clear()
        if n > TRI_CAP:
            d = o.modifiers.new('dec', 'DECIMATE'); d.ratio = max(TRI_CAP / n, 0.03)

def realize(cname):
    """apply parents, transforms and modifiers so each mesh is standalone world geometry"""
    ms = objs(cname)
    if not ms: return []
    if cname == 'furn': decimate(cname)
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    vl.objects.active = ms[0]
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in ms:
        if o.data.uv_layers: o.data.uv_layers[0].name = 'UVMap'
        else: o.data.uv_layers.new(name='UVMap')
        while len(o.data.uv_layers) > 1: o.data.uv_layers.remove(o.data.uv_layers[1])
    return ms

SOLID = ('W', 'X', 'Post', 'Slab', 'Floor_', 'Ceil_')

def cull_buried(ms):
    """Delete faces that face into another solid box (the end of a wall box where the next box starts).
    They are never seen, but they share an edge with the visible wall face at the same depth, and the GPU
    draws them along that edge as a dark dotted line (their lightmap is black: they sit inside the wall)."""
    import bmesh
    from mathutils import Vector
    boxes = []
    for o in ms:
        if not o.name.startswith(SOLID) or not o.data.vertices: continue
        cs = [v.co for v in o.data.vertices]
        boxes.append((o, Vector([min(c[i] for c in cs) for i in range(3)]), Vector([max(c[i] for c in cs) for i in range(3)])))
    E = 0.0002; n = 0
    for o in ms:
        bm = bmesh.new(); bm.from_mesh(o.data); kill = []
        for f in bm.faces:
            if max(abs(f.normal.x), abs(f.normal.y), abs(f.normal.z)) < 0.999: continue
            # sample points just in front of the face: its centre, and its corners moved 1 mm inward on each axis
            c = f.calc_center_median()
            pull = lambda v: Vector([v.co[i] + max(-0.001, min(0.001, c[i] - v.co[i])) for i in range(3)])
            pts = [c] + [pull(v) for v in f.verts]
            inside = lambda q: any(b is not o and all(lo[i] + E < q[i] < hi[i] - E for i in range(3)) for b, lo, hi in boxes)
            if all(inside(q + f.normal * 0.004) for q in pts): kill.append(f)
        if kill:
            bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.to_mesh(o.data); o.data.update(); n += len(kill)
        bm.free()
    print('cull_buried', n, 'faces')

def join(cname, name):
    ms = realize(cname)
    if not ms: return None
    if cname in ('arch', 'ceil'): cull_buried(ms)
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms: o.select_set(True)
    vl.objects.active = ms[0]; bpy.ops.object.join()
    o = vl.objects.active; o.name = name; o.data.name = name
    return o

# ceilings go to their own object so the dollhouse view can hide them
cc = bpy.data.collections.new('ceil'); sc.collection.children.link(cc)
for o in list(bpy.data.collections['arch'].objects):
    if o.name.startswith(('Ceil_', 'Slab_ceil', 'Spot')):
        bpy.data.collections['arch'].objects.unlink(o); cc.objects.link(o)
ceil = join('ceil', 'Ceiling'); arch = join('arch', 'Arch'); furn = join('furn', 'Furn')

def weld_t(o, tol=0.0004):
    """Walls are many boxes. Where one box's corner lies on the middle of another box's edge (a T-junction), the GPU
    leaves a hairline crack, which shows as a dotted line down the wall. Split every edge at the corners that lie
    on it, then weld coincident corners, so neighbouring faces share their edges exactly."""
    import bmesh
    from collections import defaultdict
    if o is None: return
    bm = bmesh.new(); bm.from_mesh(o.data)
    C = 0.05; key = lambda c: (int(math.floor(c.x / C)), int(math.floor(c.y / C)), int(math.floor(c.z / C)))
    grid = defaultdict(list)
    for v in bm.verts: grid[key(v.co)].append(v)
    nsplit = 0
    for e in list(bm.edges):
        a, b = e.verts[0].co.copy(), e.verts[1].co.copy(); d = b - a; L2 = d.length_squared
        if L2 < 1e-8: continue
        lo = [min(a[i], b[i]) - tol for i in range(3)]; hi = [max(a[i], b[i]) + tol for i in range(3)]
        k0 = key(type(a)(lo)); k1 = key(type(a)(hi)); hits = []
        for i in range(k0[0], k1[0] + 1):
            for j in range(k0[1], k1[1] + 1):
                for k in range(k0[2], k1[2] + 1):
                    for v in grid.get((i, j, k), ()):
                        if v in e.verts: continue
                        t = (v.co - a).dot(d) / L2
                        if 1e-4 < t < 1 - 1e-4 and ((a + d * t) - v.co).length < tol: hits.append((t, v))
        if not hits: continue
        hits.sort(key=lambda h: h[0]); cur = e; start = e.verts[0]; far = e.verts[1]; done = 0.0
        for t, v in hits:
            if t - done < 1e-4: continue
            f = (t - done) / (1 - done)
            ne, nv = bmesh.utils.edge_split(cur, start, f)
            nv.co = v.co.copy(); grid[key(nv.co)].append(nv); nsplit += 1
            nxt = [x for x in nv.link_edges if x.other_vert(nv) is far]
            if not nxt: break
            cur = nxt[0]
            start = nv; done = t
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=tol)
    seen = {}
    for f in bm.faces: seen.setdefault(frozenset(v.index for v in f.verts), []).append(f)
    buried = [f for fs in seen.values() if len(fs) > 1 for f in fs]
    if buried: bmesh.ops.delete(bm, geom=buried, context='FACES')
    bm.to_mesh(o.data); bm.free(); o.data.update()
    print('weld_t', o.name, 'splits', nsplit, 'duplicate faces removed', len(buried))
weld_t(arch); weld_t(ceil)

for o in list(bpy.data.objects):
    if o.type == 'EMPTY': bpy.data.objects.remove(o)
tris = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons) if o else 0
print('tris arch', tris(arch), 'ceil', tris(ceil), 'furn', tris(furn))

def lm_uv(o, margin):
    lm = o.data.uv_layers.new(name='LM')
    o.data.uv_layers.active = lm; o.data.uv_layers['UVMap'].active_render = True
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); vl.objects.active = o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=margin, area_weight=1.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=margin)
    bpy.ops.object.mode_set(mode='OBJECT')
for o, mg in ((arch, 0.004), (ceil, 0.004), (furn, 0.006)):
    if o: lm_uv(o, mg)
print('uv done', round(time.time() - t0))

for o in objs('glass'): o.hide_render = True      # glass would block the light during the bake
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'
sc.render.bake.use_pass_direct = True; sc.render.bake.use_pass_indirect = True; sc.render.bake.use_pass_color = False
# no bake margin: lm2png.py needs the exact island mask (it fixes the island rims, then extends the islands itself)
sc.render.bake.margin = int(os.environ.get('TOUR_BAKE_MARGIN', '0')); sc.render.bake.margin_type = 'EXTEND'

def bake(o, res, nm, spp):
    if not o: return
    sc.cycles.samples = spp
    im = bpy.data.images.new(nm, res, res, float_buffer=True, alpha=False)
    mats = set(s.material for s in o.material_slots if s.material)
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get('__LM__') or nt.nodes.new('ShaderNodeTexImage'); n.name = '__LM__'
        n.image = im; nt.nodes.active = n
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); vl.objects.active = o
    bpy.ops.object.bake(type='DIFFUSE')
    px = np.array(im.pixels[:], dtype=np.float32).reshape(res, res, 4)
    np.save(OUT + '/' + nm + '.npy', px[..., :3])
    print('baked', nm, round(time.time() - t0), 'max', float(px[..., :3].max()), 'mean', float(px[..., :3].mean()))
    for m in mats:
        n = m.node_tree.nodes.get('__LM__')
        if n: m.node_tree.nodes.remove(n)
bake(arch, AR, 'lm_arch', SAMPLES)
bake(ceil, max(AR // 2, 256), 'lm_ceil', max(16, SAMPLES * 2 // 3))
bake(furn, FR, 'lm_furn', FS)

for o in objs('glass'): o.hide_render = False
join('glass', 'Glass')
for im in bpy.data.images:
    if im.name.startswith('lm_') or im.size[0] == 0: continue
    w, h = im.size; k = 1024 / max(w, h)
    if k < 1: im.scale(max(1, int(w * k)), max(1, int(h * k)))
bpy.ops.export_scene.gltf(filepath=OUT + '/apartment.glb', export_format='GLB', use_selection=False,
                          export_texcoords=True, export_normals=True, export_materials='EXPORT',
                          export_image_format='WEBP', export_image_quality=82, export_cameras=False, export_lights=False,
                          export_apply=True, export_yup=True)
print('EXPORT_OK', round(time.time() - t0))
