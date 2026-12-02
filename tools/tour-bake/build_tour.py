# Builds a realistic apartment scene in Blender from the tour spec the app sends.
# The spec is pjAnalyze()'s output (same walls, doors, windows as the live 3D tour), see web/live/pj-bake.js.
#   python build_tour.py -- <spec.json> <assets_dir> <out.blend> <meta.json>
# Coordinates: plan x right, plan y down (meters). Blender X = x, Y = -y, Z up.
import bpy, bmesh, math, os, glob, sys, json, random
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SPEC, ASSETS, OUT_BLEND, OUT_META = argv[0], argv[1], argv[2], argv[3]
S = json.load(open(SPEC))
H = 2.7
TE, TI = 0.2, 0.12
HUB = {'living', 'kitchen', 'hall'}
R = S['rooms']; SH = S['shared']; EX = S['ext']
for i, r in enumerate(R): r['i'] = i
DOOR = {int(k): v for k, v in (S.get('door') or {}).items() if v is not None and v >= 0}
STYLE = S.get('style') or 'modern'

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
COLL = {}
def coll(name):
    if name not in COLL:
        c = bpy.data.collections.new(name); scene.collection.children.link(c); COLL[name] = c
    return COLL[name]

# ---------------------------------------------------------------- materials
MATS = {}
def img(path, cs='sRGB'):
    im = bpy.data.images.load(path, check_existing=True); im.colorspace_settings.name = cs; return im

def pbr(name, color=(0.8, 0.8, 0.8), rough=0.5, metal=0.0, tex=None, transmission=0.0, emission=None, nstr=1.0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if transmission:
        b.inputs['Transmission Weight'].default_value = transmission; b.inputs['IOR'].default_value = 1.45
    if emission:
        b.inputs['Emission Color'].default_value = (*emission[0], 1); b.inputs['Emission Strength'].default_value = emission[1]
    if tex:
        d = ASSETS + '/tex/' + tex
        dif = d + '/Diffuse_light.jpg' if os.path.exists(d + '/Diffuse_light.jpg') else d + '/Diffuse.jpg'
        if os.path.exists(dif):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(dif)
            if color != (0.8, 0.8, 0.8):
                mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = 1.0
                nt.links.new(t.outputs['Color'], mix.inputs['A']); mix.inputs['B'].default_value = (*color, 1)
                nt.links.new(mix.outputs['Result'], b.inputs['Base Color'])
            else:
                nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if os.path.exists(d + '/Rough.jpg'):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(d + '/Rough.jpg', 'Non-Color'); nt.links.new(t.outputs['Color'], b.inputs['Roughness'])
        if os.path.exists(d + '/nor_gl.jpg'):
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(d + '/nor_gl.jpg', 'Non-Color')
            n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs['Strength'].default_value = nstr
            nt.links.new(t.outputs['Color'], n.inputs['Color']); nt.links.new(n.outputs['Normal'], b.inputs['Normal'])
    MATS[name] = m
    return m

# style palettes (same four styles as the live tour's picker)
PAL = {
    'modern':  dict(wall=(0.9, 0.89, 0.86), sofa=(0.78, 0.72, 0.63), cab=(0.42, 0.38, 0.34), floor='laminate_floor_02', wood=(0.95, 0.85, 0.72), accent=(0.75, 0.42, 0.26)),
    'scandi':  dict(wall=(0.93, 0.93, 0.91), sofa=(0.7, 0.72, 0.72), cab=(0.9, 0.89, 0.86), floor='laminate_floor_02', wood=(1.0, 0.92, 0.8), accent=(0.35, 0.5, 0.55)),
    'rustic':  dict(wall=(0.88, 0.84, 0.77), sofa=(0.55, 0.42, 0.3), cab=(0.35, 0.28, 0.22), floor='laminate_floor_02', wood=(0.75, 0.6, 0.45), accent=(0.55, 0.25, 0.2)),
    'luxury':  dict(wall=(0.86, 0.85, 0.83), sofa=(0.2, 0.24, 0.3), cab=(0.12, 0.12, 0.13), floor='marble_01', wood=(0.6, 0.45, 0.32), accent=(0.7, 0.55, 0.3)),
}.get(STYLE) or None
if PAL is None: PAL = dict(wall=(0.9, 0.89, 0.86), sofa=(0.78, 0.72, 0.63), cab=(0.42, 0.38, 0.34), floor='laminate_floor_02', wood=(0.95, 0.85, 0.72), accent=(0.75, 0.42, 0.26))

M = dict(
    wall=pbr('Wall_Paint', PAL['wall'], 0.85),
    ceil=pbr('Ceiling', (0.93, 0.93, 0.91), 0.9),
    floor=pbr('Floor_Main', tex=PAL['floor'], rough=0.45),
    tile=pbr('Wall_Tile', (0.95, 0.94, 0.92), tex='long_white_tiles'),
    bathtile=pbr('Bath_Floor', tex='interior_tiles'),
    patio=pbr('Balcony_Tile', tex='patio_tiles'),
    marble=pbr('Marble', tex='marble_01', rough=0.2),
    oak=pbr('Oak_Veneer', PAL['wood'], tex='oak_veneer_01', rough=0.5),
    white=pbr('Cabinet_White', (0.9, 0.89, 0.86), 0.35),
    cab=pbr('Cabinet_Main', PAL['cab'], 0.45),
    frame=pbr('Alu_Frame', (0.06, 0.06, 0.065), 0.35, 0.8),
    glass=pbr('Glass', (1, 1, 1), 0.0, transmission=1.0),
    steel=pbr('Steel', (0.75, 0.75, 0.74), 0.25, 1.0),
    black=pbr('Black_Matte', (0.02, 0.02, 0.02), 0.5),
    blackglass=pbr('Black_Glass', (0.01, 0.01, 0.012), 0.08),
    sofa=pbr('Fabric_Sofa', PAL['sofa'], 0.95, tex='fabric_pattern_05', nstr=0.6),
    linen=pbr('Fabric_Linen', (0.93, 0.92, 0.89), 0.95, tex='fabric_pattern_05', nstr=0.4),
    duvet=pbr('Fabric_Duvet', (0.76, 0.7, 0.62), 0.95, tex='fabric_pattern_05', nstr=0.5),
    accent=pbr('Fabric_Accent', PAL['accent'], 0.9, tex='fabric_pattern_05', nstr=0.6),
    rug=pbr('Rug_Jute', (0.74, 0.64, 0.5), 0.95, tex='fabric_pattern_05', nstr=1.5),
    ceramic=pbr('Ceramic_White', (0.93, 0.93, 0.91), 0.12),
    mirror=pbr('Mirror', (0.95, 0.95, 0.95), 0.02, 1.0),
    door=pbr('Door_White', (0.92, 0.91, 0.88), 0.4),
    frontdoor=pbr('Door_Front', (0.3, 0.22, 0.16), tex='oak_veneer_01', rough=0.4),
    bulb=pbr('Lamp_Glow', (1, 0.95, 0.85), 0.5, emission=((1, 0.86, 0.66), 6.0)),
    stone=pbr('Stone_Sill', (0.85, 0.83, 0.8), 0.4),
)

# ---------------------------------------------------------------- mesh helpers
GRP = None          # the furniture item being built right now (see begin/end below)
def _reg(o):
    if GRP is not None: GRP['objs'].append(o)

def tri_uv(bm, scale):
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal; a = (abs(n.x), abs(n.y), abs(n.z))
        for l in f.loops:
            co = l.vert.co
            if a[2] >= a[0] and a[2] >= a[1]: u, v = co.x, co.y
            elif a[0] >= a[1]: u, v = co.y, co.z
            else: u, v = co.x, co.z
            l[uv].uv = (u / scale, v / scale)

def wbox(name, x0, x1, Y0, Y1, z0, z1, mat, c='arch', uvs=1.0, bevel=0.0, seg=3, drop=()):
    """axis-aligned box in Blender coords; drop = face directions to delete ('top','bottom')"""
    x0, x1 = min(x0, x1), max(x0, x1); Y0, Y1 = min(Y0, Y1), max(Y0, Y1)
    if x1 - x0 < 1e-4 or Y1 - Y0 < 1e-4 or z1 - z0 < 1e-4: return None
    me = bpy.data.meshes.new(name); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x = x0 if v.co.x < 0 else x1; v.co.y = Y0 if v.co.y < 0 else Y1; v.co.z = z0 if v.co.z < 0 else z1
    bm.normal_update()
    if drop:
        kill = [f for f in bm.faces if ('top' in drop and f.normal.z > 0.9) or ('bottom' in drop and f.normal.z < -0.9)]
        bmesh.ops.delete(bm, geom=kill, context='FACES')
    tri_uv(bm, uvs); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); coll(c).objects.link(o); o.data.materials.append(mat); _reg(o)
    if bevel:
        md = o.modifiers.new('bev', 'BEVEL'); md.width = bevel; md.segments = seg; md.limit_method = 'NONE'
        for p in me.polygons: p.use_smooth = True
    return o

def pbox(name, x0, x1, y0, y1, z0, z1, mat, c='furn', **kw):
    """box in PLAN coords"""
    return wbox(name, x0, x1, -y0, -y1, z0, z1, mat, c, **kw)

def cyl(name, x, y, r, z0, z1, mat, c='furn', verts=40, uvs=1.0, r2=None):
    """vertical cylinder / cone at PLAN x,y"""
    me = bpy.data.meshes.new(name); bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=verts, radius1=r, radius2=r if r2 is None else r2, depth=z1 - z0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(x, -y, (z0 + z1) / 2)); bm.normal_update(); tri_uv(bm, uvs); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); coll(c).objects.link(o); o.data.materials.append(mat); _reg(o)
    for p in me.polygons: p.use_smooth = True
    return o

# ---------------------------------------------------------------- walls from the analysis
def wall_piece(o, cc, a0, a1, z0, z1, t, mat=None, nm='Wall', drop=('top', 'bottom')):
    if a1 - a0 < 1e-3: return
    m = mat or M['wall']
    if o == 'h': pbox(nm, a0, a1, cc - t / 2, cc + t / 2, z0, z1, m, 'arch', drop=drop)
    else:        pbox(nm, cc - t / 2, cc + t / 2, a0, a1, z0, z1, m, 'arch', drop=drop)

POSTS = {}
def post_at(o, cc, a, t):
    p = (round(a, 3), round(cc, 3)) if o == 'h' else (round(cc, 3), round(a, 3))
    for q in POSTS:          # one post per corner: two posts a few mm apart would have coplanar faces
        if abs(q[0] - p[0]) < 0.05 and abs(q[1] - p[1]) < 0.05:
            if t > POSTS[q]: POSTS[p] = t; del POSTS[q]
            return
    POSTS[p] = max(POSTS.get(p, 0), t)

def frame_glass(o, cc, s0, s1, z0, z1, depth=0.06, w=0.05, mull=0, nm='Win'):
    """aluminium frame + glass pane in the wall plane (2 mm inside the opening so no face lies on a wall face)"""
    F = M['frame']
    s0, s1, z0, z1 = s0 + 0.002, s1 - 0.002, z0 + 0.002, z1 - 0.002
    if o == 'h':
        pbox(nm + '_fb', s0, s1, cc - depth / 2, cc + depth / 2, z0, z0 + w, F, 'arch')
        pbox(nm + '_ft', s0, s1, cc - depth / 2, cc + depth / 2, z1 - w, z1, F, 'arch')
        pbox(nm + '_fl', s0, s0 + w, cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, z0 + w, z1 - w, F, 'arch')
        pbox(nm + '_fr', s1 - w, s1, cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, z0 + w, z1 - w, F, 'arch')
        for k in range(1, mull + 1):
            x = s0 + (s1 - s0) * k / (mull + 1); pbox(nm + '_fm', x - w / 2, x + w / 2, cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, z0 + w, z1 - w, F, 'arch')
        pbox(nm + '_glass', s0 + w, s1 - w, cc - 0.006, cc + 0.006, z0 + w, z1 - w, M['glass'], 'glass')
    else:
        pbox(nm + '_fb', cc - depth / 2, cc + depth / 2, s0, s1, z0, z0 + w, F, 'arch')
        pbox(nm + '_ft', cc - depth / 2, cc + depth / 2, s0, s1, z1 - w, z1, F, 'arch')
        pbox(nm + '_fl', cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, s0, s0 + w, z0 + w, z1 - w, F, 'arch')
        pbox(nm + '_fr', cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, s1 - w, s1, z0 + w, z1 - w, F, 'arch')
        for k in range(1, mull + 1):
            y = s0 + (s1 - s0) * k / (mull + 1); pbox(nm + '_fm', cc - depth / 2 + 0.003, cc + depth / 2 - 0.003, y - w / 2, y + w / 2, z0 + w, z1 - w, F, 'arch')
        pbox(nm + '_glass', cc - 0.006, cc + 0.006, s0 + w, s1 - w, z0 + w, z1 - w, M['glass'], 'glass')

CLEAR = {}     # room index -> list of plan rects kept free (door swings)
def clear_rect(i, x0, x1, y0, y1):
    CLEAR.setdefault(i, []).append((min(x0, x1), max(x0, x1), min(y0, y1), max(y0, y1)))

ENTR = {}      # room index -> list of (kind, [plan points just inside the room]) used by the walk check
def approach(i, o, cc, g0, g1, depth, kind='door', t=TI):
    """keep the floor in front of an opening free and remember it as an entrance of room i"""
    d = into_dir(o, room_side(i, o, cc))
    if o == 'h':
        clear_rect(i, g0 - 0.1, g1 + 0.1, cc, cc + d[1] * (t / 2 + depth))
    else:
        clear_rect(i, cc, cc + d[0] * (t / 2 + depth), g0 - 0.1, g1 + 0.1)
    entrance(i, o, cc, g0, g1, kind)

def entrance(i, o, cc, g0, g1, kind):
    d = into_dir(o, room_side(i, o, cc)); off = TI / 2 + 0.33
    n = max(1, int((g1 - g0) / 0.5)) if kind == 'open' else 1
    pts = []
    for k in range(n):
        m = g0 + (g1 - g0) * (k + 0.5) / n
        pts.append((m, cc + d[1] * off) if o == 'h' else (cc + d[0] * off, m))
    ENTR.setdefault(i, []).append((kind, pts))

def into_dir(o, side_of_room):
    """unit plan vector pointing from the wall into the room whose side is given"""
    return {'N': (0, 1), 'S': (0, -1), 'W': (1, 0), 'E': (-1, 0)}[side_of_room]

def door_at(o, cc, g0, g1, t, room_i, side, mat, nm, swing=True):
    cw = 0.06
    for sgn in (-1, 1):
        off = sgn * (t / 2 + 0.012)   # 2 mm off the wall face (coplanar faces shadow themselves)
        if o == 'h':
            pbox(nm + '_cl', g0 - cw, g0, cc + off - 0.01, cc + off + 0.01, 0, 2.1, M['door'], 'arch')
            pbox(nm + '_cr', g1, g1 + cw, cc + off - 0.01, cc + off + 0.01, 0, 2.1, M['door'], 'arch')
            pbox(nm + '_ct', g0 - cw, g1 + cw, cc + off - 0.01, cc + off + 0.01, 2.1, 2.1 + cw, M['door'], 'arch')
        else:
            pbox(nm + '_cl', cc + off - 0.01, cc + off + 0.01, g0 - cw, g0, 0, 2.1, M['door'], 'arch')
            pbox(nm + '_cr', cc + off - 0.01, cc + off + 0.01, g1, g1 + cw, 0, 2.1, M['door'], 'arch')
            pbox(nm + '_ct', cc + off - 0.01, cc + off + 0.01, g0 - cw, g1 + cw, 2.1, 2.1 + cw, M['door'], 'arch')
    lw = g1 - g0 - 0.01
    if not swing:   # closed (front door)
        if o == 'h': pbox(nm + '_leaf', g0, g1, cc - 0.03, cc + 0.03, 0, 2.1, mat, 'arch', bevel=0.004, seg=1)
        else:        pbox(nm + '_leaf', cc - 0.03, cc + 0.03, g0, g1, 0, 2.1, mat, 'arch', bevel=0.004, seg=1)
        return
    dx, dy = into_dir(o, side)
    if o == 'h':
        y0 = cc + dy * t / 2; y1 = y0 + dy * lw
        pbox(nm + '_leaf', g0, g0 + 0.04, y0, y1, 0.01, 2.09, mat, 'arch', bevel=0.004, seg=1)
        clear_rect(room_i, g0 - 0.05, g1 + 0.15, y0, y0 + dy * (lw + 0.12))
    else:
        x0 = cc + dx * t / 2; x1 = x0 + dx * lw
        pbox(nm + '_leaf', x0, x1, g0, g0 + 0.04, 0.01, 2.09, mat, 'arch', bevel=0.004, seg=1)
        clear_rect(room_i, x0, x0 + dx * (lw + 0.12), g0 - 0.05, g1 + 0.15)

def room_side(i, o, cc):
    r = R[i]
    if o == 'h': return 'N' if abs(cc - r['y']) < abs(cc - (r['y'] + r['h'])) else 'S'
    return 'W' if abs(cc - r['x']) < abs(cc - (r['x'] + r['w'])) else 'E'

def wall_meets(o, cc, u, tol=0.06):
    """True when a solid edge (wall, door, glass, exterior) touches the plan point at u along this edge"""
    px, py = (u, cc) if o == 'h' else (cc, u)
    for e in [x for x in SH if x['t'] != 'open'] + list(EX):
        ex0, ey0, ex1, ey1 = (e['a'], e['c'], e['b'], e['c']) if e['o'] == 'h' else (e['c'], e['a'], e['c'], e['b'])
        if ex0 - tol <= px <= ex1 + tol and ey0 - tol <= py <= ey1 + tol: return True
    return False

DOORS_INFO = []   # (shared index, mid, o, cc) for the tour path
for k, s in enumerate(SH):
    o, cc, a, b, t = s['o'], s['c'], s['a'], s['b'], TI
    if s['t'] == 'open':
        # 1/12: an open edge ends in a post only where a wall meets it; a post where two openings meet stood alone
        # in the middle of the living room on the real plans
        for u in (a, b):
            if wall_meets(o, cc, u): post_at(o, cc, u, t)
    else:
        post_at(o, cc, a, t); post_at(o, cc, b, t)
    nm = 'W%d' % k
    if s['t'] == 'open':
        for q in (s['i'], s['j']): entrance(q, o, cc, a, b, 'open')
        wall_piece(o, cc, a, b, H - 0.08, H, 0.08, nm=nm, drop=('top',)); continue
    if s['t'] == 'wall':
        wall_piece(o, cc, a, b, 0, H, t, nm=nm); continue
    m = s['dm'] if (s.get('dm') is not None and s['t'] == 'door') else (a + b) / 2
    if s['t'] == 'door':
        dw = min(0.9, b - a - 0.2); g0, g1 = m - dw / 2, m + dw / 2
        wall_piece(o, cc, a, g0, 0, H, t, nm=nm); wall_piece(o, cc, g1, b, 0, H, t, nm=nm); wall_piece(o, cc, g0, g1, 2.1, H, t, nm=nm, drop=('top',))
        ri, rj = R[s['i']], R[s['j']]
        into = s['j'] if ri['k'] in HUB else s['i'] if rj['k'] in HUB else (s['i'] if ri['w'] * ri['h'] < rj['w'] * rj['h'] else s['j'])
        door_at(o, cc, g0, g1, t, into, room_side(into, o, cc), M['door'], 'D%d' % k)
        entrance(into, o, cc, g0, g1, 'door')
        approach(s['j'] if into == s['i'] else s['i'], o, cc, g0, g1, 0.8)
        DOORS_INFO.append((k, m, o, cc))
        continue
    if s['t'] == 'glass':
        g0, g1 = a + 0.25, b - 0.25
        wall_piece(o, cc, a, g0, 0, H, t, nm=nm); wall_piece(o, cc, g1, b, 0, H, t, nm=nm); wall_piece(o, cc, g0, g1, 2.45, H, t, nm=nm, drop=('top',))
        frame_glass(o, cc, g0, g1, 0, 2.45, w=0.06, mull=max(1, int((g1 - g0) / 2.0)), nm='Slide%d' % k)
        for q in (s['i'], s['j']): approach(q, o, cc, g0, g1, 0.5 if R[q]['k'] == 'balc' else 0.7, 'glass')
        DOORS_INFO.append((k, (a + b) / 2, o, cc))

# exterior edges
front = None
cands = [e for e in EX if R[e['i']]['k'] == 'hall' and e['t'] == 'wall' and e['b'] - e['a'] >= 1.0] or \
        [e for e in EX if R[e['i']]['k'] in ('living', 'kitchen') and e['t'] == 'wall' and e['b'] - e['a'] >= 1.0]
if cands: front = max(cands, key=lambda e: e['b'] - e['a'])
for k, e in enumerate(EX):
    o, cc, a, b, t = e['o'], e['c'], e['a'], e['b'], TE
    kind = R[e['i']]['k']; L = b - a; nm = 'X%d' % k
    # exterior walls sit outside the room line so rooms keep their size
    d = into_dir(o, e['s']); cc2 = cc - (d[1] if o == 'h' else d[0]) * (t / 2 - TI / 2)
    if e['t'] == 'rail':
        if o == 'h':
            pbox(nm + '_rail', a, b, cc - 0.01, cc + 0.01, 0, 1.05, M['glass'], 'glass'); pbox(nm + '_cap', a, b, cc - 0.03, cc + 0.03, 1.05, 1.08, M['frame'], 'arch')
        else:
            pbox(nm + '_rail', cc - 0.01, cc + 0.01, a, b, 0, 1.05, M['glass'], 'glass'); pbox(nm + '_cap', cc - 0.03, cc + 0.03, a, b, 1.05, 1.08, M['frame'], 'arch')
        continue
    post_at(o, cc2, a, t); post_at(o, cc2, b, t)
    if e is front:
        m = (a + b) / 2; g0, g1 = m - 0.5, m + 0.5
        wall_piece(o, cc2, a, g0, 0, H, t, nm=nm); wall_piece(o, cc2, g1, b, 0, H, t, nm=nm); wall_piece(o, cc2, g0, g1, 2.15, H, t, nm=nm, drop=('top',))
        door_at(o, cc2, g0, g1, t, e['i'], e['s'], M['frontdoor'], 'Front', swing=False)
        approach(e['i'], o, cc2, g0, g1, 1.0, 'front', t)
        continue
    if e['t'] == 'wall':
        wall_piece(o, cc2, a, b, 0, H, t, nm=nm); continue
    m = e['wm'] if e.get('wm') is not None else (a + b) / 2
    big = e['t'] == 'win'
    ww = e['ww'] or (min(L * 0.62, 2.6) if big else min(0.8, L * 0.5))
    if kind == 'mamad': ww = min(ww, 1.0)
    w0, w1 = m - ww / 2, m + ww / 2
    sill, top = (0.75, 2.3) if big else (1.5, 2.05)
    if kind == 'kitchen' and big: sill = 1.05
    wall_piece(o, cc2, a, w0, 0, H, t, nm=nm); wall_piece(o, cc2, w1, b, 0, H, t, nm=nm)
    wall_piece(o, cc2, w0, w1, 0, sill, t, nm=nm, drop=('bottom',)); wall_piece(o, cc2, w0, w1, top, H, t, nm=nm, drop=('top',))
    frame_glass(o, cc2, w0, w1, sill, top, mull=1 if ww > 1.6 else 0, nm='Win%d' % k)
    # stone sill inside
    if o == 'h': pbox(nm + '_sill', w0 - 0.04, w1 + 0.04, cc2 + d[1] * (t / 2 + 0.002), cc2 + d[1] * (t / 2 + 0.05), sill - 0.02, sill + 0.01, M['stone'], 'arch')
    else:        pbox(nm + '_sill', cc2 + d[0] * (t / 2 + 0.002), cc2 + d[0] * (t / 2 + 0.05), w0 - 0.04, w1 + 0.04, sill - 0.02, sill + 0.01, M['stone'], 'arch')

# corner posts close the gaps where walls meet
for (px, py), t in POSTS.items():
    # 3 mm smaller than the walls on every side: a post face lying exactly on a wall face shadows itself
    # in Cycles (black floor-to-ceiling streaks at the corners, also in the baked lightmaps)
    t = max(t, TI) - 0.006
    pbox('Post', px - t / 2, px + t / 2, py - t / 2, py + t / 2, 0, H, M['wall'], 'arch', drop=('top', 'bottom'))

# ---------------------------------------------------------------- floors, ceilings, slabs
FM = dict(balc='patio', bath='bathtile')
minX = min(r['x'] for r in R); maxX = max(r['x'] + r['w'] for r in R); minY = min(r['y'] for r in R); maxY = max(r['y'] + r['h'] for r in R)
for r in R:
    mt = M[FM.get(r['k'], 'floor')]
    pbox('Floor_%d' % r['i'], r['x'], r['x'] + r['w'], r['y'], r['y'] + r['h'], -0.03, 0.0, mt, 'arch', uvs=2.0 if mt is M['floor'] else 1.2, drop=('bottom',))
    if r['k'] != 'balc':
        pbox('Ceil_%d' % r['i'], r['x'], r['x'] + r['w'], r['y'], r['y'] + r['h'], H, H + 0.05, M['ceil'], 'arch', drop=('top',))
# floor slab under the rooms only (1/12): one box over the whole bounding box showed as a dark square in the dollhouse
# wherever the plan is not a full rectangle (e.g. Rayk 3D)
for r in R:
    pbox('Slab_floor_%d' % r['i'], r['x'] - 0.15, r['x'] + r['w'] + 0.15, r['y'] - 0.15, r['y'] + r['h'] + 0.15, -0.28, -0.03, M['ceil'], 'arch', drop=('top',))
pbox('Slab_ceil', minX - 0.15, maxX + 0.15, minY - 0.05, maxY + 0.15, H + 0.05, H + 0.3, M['ceil'], 'arch', drop=('bottom',))

# ---------------------------------------------------------------- furniture helpers (port of the live tour's rules)
def opening(i, side):
    n = 0
    for s in SH:
        if s['t'] == 'wall': continue
        if (s['i'] == i and s['si'] == side) or (s['j'] == i and s['sj'] == side):
            n += (s['b'] - s['a']) * 2 if s['t'] == 'open' else (3 if s['t'] == 'glass' else 1.2)
    for e in EX:
        if e['i'] == i and e['s'] == side and e['t'] != 'wall': n += 2 if e['t'] == 'rail' else 0.35
        if front is e and e['i'] == i and e['s'] == side: n += 1.2
    return n

def sides(r):
    out = [dict(s=s, len=(r['w'] if s in 'NS' else r['h']), op=opening(r['i'], s)) for s in 'NSWE']
    return sorted(out, key=lambda x: (x['op'], -x['len']))
OPP = {'N': 'S', 'S': 'N', 'W': 'E', 'E': 'W'}

def frame_of(r, side, t=None):
    """origin (plan) at the wall face for this side, u axis along the wall, v into the room"""
    t = (TI / 2 + 0.01) if t is None else t
    x0, x1, y0, y1 = r['x'], r['x'] + r['w'], r['y'], r['y'] + r['h']
    if side == 'N': return (x0, y0 + t), (1, 0), (0, 1), r['w']
    if side == 'S': return (x1, y1 - t), (-1, 0), (0, -1), r['w']
    if side == 'W': return (x0 + t, y1), (0, -1), (1, 0), r['h']
    return (x1 - t, y0), (0, 1), (-1, 0), r['h']

class Local:
    """place primitives in a wall-local frame: u along the wall (0..L), v away from the wall"""
    def __init__(self, r, side, prefix):
        self.r, self.side, self.p = r, side, prefix
        self.o, self.U, self.V, self.L = frame_of(r, side)
    def pt(self, u, v):
        return (self.o[0] + self.U[0] * u + self.V[0] * v, self.o[1] + self.U[1] * u + self.V[1] * v)
    def box(self, nm, u0, u1, v0, v1, z0, z1, mat, **kw):
        a = self.pt(u0, v0); b = self.pt(u1, v1)
        return pbox(self.p + nm, a[0], b[0], a[1], b[1], z0, z1, mat, 'furn', **kw)
    def cyl(self, nm, u, v, r, z0, z1, mat, **kw):
        x, y = self.pt(u, v); return cyl(self.p + nm, x, y, r, z0, z1, mat, **kw)
    def facing(self):   # plan direction furniture faces (into the room)
        return self.V
    def rect(self, u0, u1, v0, v1):
        a = self.pt(u0, v0); b = self.pt(u1, v1)
        return (min(a[0], b[0]), max(a[0], b[0]), min(a[1], b[1]), max(a[1], b[1]))

# ---------------------------------------------------------------- occupancy: every furniture item gets its real footprint
# Each item (sofa, bed, dining set...) is built between begin() and end(). end() measures the item's real
# plan footprint from its mesh vertices and rejects (deletes) it when it hits another item, a door swing,
# the space in front of an opening, or leaves its room. After all rooms are furnished, walk_check() makes
# sure every entrance of every room is reachable with a 50 cm walkway, removing optional items if needed.
import numpy as np
from shapely.geometry import MultiPoint, Point, box as sbox
from shapely.ops import unary_union
TRACE = bool(os.environ.get('TOUR_TRACE'))
ITEMS = []          # committed items: dict(room, tag, prio, poly, z0, z1, objs)
LOG = []            # what was skipped / removed and why (goes to meta.json)
WALK = 0.25         # half of the walkway width kept free between furniture

def interior(i, inset=None):
    r = R[i]; t = TI / 2 - 0.02 if inset is None else inset
    return sbox(r['x'] + t, r['y'] + t, r['x'] + r['w'] - t, r['y'] + r['h'] - t)

def begin(room, tag, prio=1):
    """prio 0 = essential (bed, sofa, kitchen run, vanity, toilet), 1 = normal, 2 = decoration"""
    global GRP
    GRP = dict(room=room, tag=tag, prio=prio, objs=[])

def footprint(objs):
    bpy.context.view_layer.update()
    hulls = []; z0, z1 = 9.0, -9.0
    for o in objs:
        if o.type != 'MESH' or not len(o.data.vertices): continue
        n = len(o.data.vertices); co = np.empty(n * 3); o.data.vertices.foreach_get('co', co)
        mw = np.array(o.matrix_world); w = co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3]
        z0 = min(z0, float(w[:, 2].min())); z1 = max(z1, float(w[:, 2].max()))
        hulls.append(MultiPoint(np.c_[w[:, 0], -w[:, 1]]).convex_hull.buffer(0.004))
    if not hulls: return None, 0.0, 0.0
    return unary_union(hulls), z0, z1

def conflict(i, poly, z0, z1, skip=None):
    """why this footprint is not allowed in room i (None = fine)"""
    if poly.difference(interior(i)).area > 0.01: return 'outside room'
    if z0 < 2.1 and z1 > 0.03:      # flat rugs may run under a door swing
        for (a0, a1, b0, b1) in CLEAR.get(i, []):
            if poly.intersection(sbox(a0, b0, a1, b1)).area > 0.004: return 'blocks a door or opening'
    for it in ITEMS:
        if it is skip: continue
        if min(z1, it['z1']) - max(z0, it['z0']) < 0.03: continue          # stacked (vase on table, rug under sofa)
        if poly.intersection(it['poly']).area > 0.004: return 'overlaps ' + it['tag']
    return None

def _kill(objs):
    for o in objs:
        try: bpy.data.objects.remove(o, do_unlink=True)
        except ReferenceError: pass

def end():
    """commit the item being built, or delete it when it collides; returns True when kept"""
    global GRP
    g = GRP; GRP = None
    if g is None or not g['objs']: return False
    poly, z0, z1 = footprint(g['objs'])
    if poly is None: _kill(g['objs']); return False
    why = conflict(g['room'], poly, z0, z1)
    if why:
        _kill(g['objs']); LOG.append(dict(room=R[g['room']]['n'], item=g['tag'], skipped=why)); return False
    ITEMS.append(dict(room=g['room'], tag=g['tag'], prio=g['prio'], poly=poly, z0=z0, z1=z1, objs=g['objs']))
    return True

def free(i, rect, pad=0.0, walk=0.0):
    """quick pre-check of a plan rect before building: door swings (pad) and placed items (walk)"""
    x0, x1, y0, y1 = rect
    q = sbox(x0, y0, x1, y1)
    if q.difference(interior(i)).area > 0.01: return False
    for (a0, a1, b0, b1) in CLEAR.get(i, []):
        if x0 < a1 + pad and x1 > a0 - pad and y0 < b1 + pad and y1 > b0 - pad: return False
    qq = q.buffer(walk) if walk else q
    for it in ITEMS:
        if it['room'] != i: continue          # other rooms are behind a wall
        if it['z0'] < 1.0 and it['z1'] > 0.05 and qq.intersection(it['poly']).area > 0.002: return False
    return True

def wall_blocked(lf, i, zmax):
    """u-intervals along this wall where nothing may stand: door gaps, sliders, open edges, low windows"""
    out = []
    def span(o, cc, a, b, m=0.0):
        pa = (a, cc) if o == 'h' else (cc, a); pb = (b, cc) if o == 'h' else (cc, b)
        ua = (pa[0] - lf.o[0]) * lf.U[0] + (pa[1] - lf.o[1]) * lf.U[1]
        ub = (pb[0] - lf.o[0]) * lf.U[0] + (pb[1] - lf.o[1]) * lf.U[1]
        out.append((min(ua, ub) - m, max(ua, ub) + m))
    for s in SH:
        if s['t'] == 'wall': continue
        if not ((s['i'] == i and s['si'] == lf.side) or (s['j'] == i and s['sj'] == lf.side)): continue
        if s['t'] == 'door':
            m = s['dm'] if s.get('dm') is not None else (s['a'] + s['b']) / 2; dw = min(0.9, s['b'] - s['a'] - 0.2)
            span(s['o'], s['c'], m - dw / 2, m + dw / 2, 0.12)
        else:
            span(s['o'], s['c'], s['a'], s['b'], 0.05)
    for e in EX:
        if e['i'] != i or e['s'] != lf.side: continue
        if e is front:
            m = (e['a'] + e['b']) / 2; span(e['o'], e['c'], m - 0.5, m + 0.5, 0.15); continue
        if e['t'] == 'rail': span(e['o'], e['c'], e['a'], e['b']); continue
        if e['t'] in ('win', 'swin'):
            big = e['t'] == 'win'; L = e['b'] - e['a']
            ww = e['ww'] or (min(L * 0.62, 2.6) if big else min(0.8, L * 0.5))
            if R[i]['k'] == 'mamad': ww = min(ww, 1.0)
            sill = (1.05 if R[i]['k'] == 'kitchen' else 0.75) if big else 1.5
            if zmax > sill - 0.05:
                m = e['wm'] if e.get('wm') is not None else (e['a'] + e['b']) / 2
                span(e['o'], e['c'], m - ww / 2, m + ww / 2, 0.05)
    return out

def free_runs(lf, i, depth, zmax, walk=0.0):
    """stretches of this wall (u0, u1) clear of openings, door swings and placed items, longest first"""
    bl = wall_blocked(lf, i, zmax); runs = []; step = 0.05; cur = None
    n = int((lf.L - 0.1) / step)
    for k in range(n):
        u = 0.05 + k * step
        ok = not any(u < b and u + step > a for a, b in bl) and free(i, lf.rect(u, u + step, 0, depth), walk=walk)
        if ok and cur is None: cur = u
        if not ok and cur is not None: runs.append((cur, u)); cur = None
    if cur is not None: runs.append((cur, 0.05 + n * step))
    return sorted(runs, key=lambda x: x[0] - x[1])

def fit_u(lf, i, width, depth, prefer, zmax=1.0, walk=0.0):
    """start u along the wall, closest to `prefer`, where a width x depth footprint fits"""
    best = None
    for r0, r1 in free_runs(lf, i, depth, zmax, walk):
        if r1 - r0 < width - 1e-6: continue
        u0 = max(r0, min(r1 - width, prefer))
        if best is None or abs(u0 - prefer) < abs(best - prefer): best = u0
    if best is None and TRACE:
        print('FIT_NONE', R[i]['n'], lf.side, 'w', width, 'd', depth, 'L', round(lf.L, 2), 'blocked', [(round(a, 2), round(b, 2)) for a, b in wall_blocked(lf, i, zmax)])
    return best

FACE_YAW = lambda d: math.degrees(math.atan2(d[0], d[1]))   # plan dir -> yaw for Poly Haven assets (front = -Y Blender)
def place(asset, x, y, plan_dir, z=0.0, s=1.0, name=None, extra_yaw=0.0):
    files = glob.glob(ASSETS + '/ph/%s/*.gltf' % asset)
    if not files: return None
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=files[0])
    new = [o for o in bpy.data.objects if o not in before]
    e = bpy.data.objects.new(name or asset, None); coll('furn').objects.link(e)
    for o in new:
        for cc_ in o.users_collection: cc_.objects.unlink(o)
        coll('furn').objects.link(o)
        if o.parent is None: o.parent = e
        _reg(o)
    _reg(e)
    # Blender dir of plan dir (dx,dy) is (dx,-dy); yaw so that local -Y maps onto it
    bx, by = plan_dir[0], -plan_dir[1]
    e.location = (x, -y, z); e.rotation_euler = (0, 0, math.atan2(bx, -by) + math.radians(extra_yaw)); e.scale = (s, s, s)
    return e

def item(room, tag, prio, build):
    """build an item and keep it only if it fits"""
    begin(room, tag, prio)
    try: build()
    except Exception as ex:
        LOG.append(dict(room=R[room]['n'], item=tag, skipped='error ' + repr(ex)))
    return end()

def first_fit(room, tag, prio, cands, build):
    """try candidate spots in order until one fits; build(c) makes the item at candidate c"""
    for c in cands:
        if item(room, tag, prio, lambda: build(c)): return c
    return None

def rb(lf, nm, u0, u1, v0, v1, z0, z1, mat, bev=0.04, seg=4):
    return lf.box(nm, u0, u1, v0, v1, z0, z1, mat, bevel=bev, seg=seg)

def face(ax, ay, tx, ty):
    d = (tx - ax, ty - ay); n = math.hypot(*d) or 1; return (d[0] / n, d[1] / n)

# ---------------------------------------------------------------- furniture per room
def sofa(lf, u0, L=2.6, v0=0.0):
    D = 0.95
    # parts are inset a few mm from each other: touching coplanar faces would shade black in Cycles
    rb(lf, 'sofa_base', u0 + 0.01, u0 + L - 0.01, v0 + 0.006, v0 + D - 0.006, 0.085, 0.42, M['sofa'], 0.05)
    rb(lf, 'sofa_back', u0 + 0.02, u0 + L - 0.02, v0 + 0.004, v0 + 0.22, 0.42, 0.82, M['sofa'], 0.08, 5)
    n = 3 if L > 2.2 else 2; inner = L - 0.4; w = inner / n
    for j in range(n):
        a = u0 + 0.2 + j * w
        rb(lf, 'sofa_seat', a + 0.01, a + w - 0.01, v0 + 0.2, v0 + D - 0.01, 0.42, 0.55, M['sofa'], 0.06, 5)
        rb(lf, 'sofa_pil', a + 0.06, a + w - 0.06, v0 + 0.2, v0 + 0.38, 0.55, 0.95, M['sofa'], 0.09, 5)
    for a in (u0, u0 + L - 0.2):
        rb(lf, 'sofa_arm', a, a + 0.2, v0, v0 + D, 0.08, 0.66, M['sofa'], 0.09, 5)
    rb(lf, 'sofa_cush1', u0 + 0.35, u0 + 0.8, v0 + 0.32, v0 + 0.46, 0.555, 0.93, M['accent'], 0.07, 5)
    rb(lf, 'sofa_cush2', u0 + L - 0.8, u0 + L - 0.35, v0 + 0.32, v0 + 0.46, 0.555, 0.93, M['accent'], 0.07, 5)

def plant_at(x, y, s=1.0, which='potted_plant_01'):
    return place(which, x, y, (0, 1), s=s)

def try_plants(i, spots, s=1.15, which='potted_plant_01', n=1):
    got = 0
    for (x, y) in spots:
        if got >= n: break
        if free(i, (x - 0.3, x + 0.3, y - 0.3, y + 0.3), walk=0.05) and item(i, 'plant', 2, lambda: plant_at(x, y, s, which)): got += 1

def kitchen_dir(r, lf):
    """+1 when the kitchen opening is toward the high-u end of this wall, -1 low end, 0 none"""
    for s in SH:
        if s['t'] == 'open' and r['i'] in (s['i'], s['j']):
            other = R[s['j'] if s['i'] == r['i'] else s['i']]
            if other['k'] == 'kitchen':
                mx, my = (s['c'], (s['a'] + s['b']) / 2) if s['o'] == 'v' else ((s['a'] + s['b']) / 2, s['c'])
                du = (mx - lf.o[0]) * lf.U[0] + (my - lf.o[1]) * lf.U[1]
                return 1.0 if du > lf.L / 2 else -1.0
    return 0.0

def frame_at(r, o, U, V, L, prefix, side='?'):
    """a Local frame with a free origin (used for a sofa standing in the room, facing the TV)"""
    f = Local.__new__(Local); f.r, f.side, f.p = r, side, prefix; f.o, f.U, f.V, f.L = o, U, V, L
    return f

def living(r):
    i = r['i']; sd = sides(r)
    lf = None
    # 1) TV wall first: a solid 2 m stretch, with the sofa 3 m away (against the far wall, or standing in the room)
    for t in sd:
        lt = Local(r, t['s'], 'L%d_tv_' % i)
        depth = (r['h'] if t['s'] in 'NS' else r['w']); L = lt.L
        if depth < 3.6: continue
        lounge = min(L, 4.4) if L > 5.2 else L
        kd = kitchen_dir(r, lt)
        lu0 = 0.0 if kd >= 0 else L - lounge
        tvu = fit_u(lt, i, 2.0, 0.5, lu0 + lounge / 2 - 1.0, zmax=1.9)
        if tvu is None: continue
        tc = tvu + 1.0
        SL = 2.6 if L >= 4.0 else 2.2
        if depth <= 4.4:
            # against the opposite wall, centred on the TV
            ls = Local(r, OPP[t['s']], 'L%d_' % i)
            wx, wy = lt.pt(tc, 0); sc = (wx - ls.o[0]) * ls.U[0] + (wy - ls.o[1]) * ls.U[1]
            su = None
            for SL_ in (SL, 2.2, 1.8):
                su = fit_u(ls, i, SL_, 1.0, sc - SL_ / 2, zmax=0.7)
                if su is not None and abs(su + SL_ / 2 - sc) < 0.6: SL = SL_; break
                su = None
            if su is None: continue
            lf = ls; vs = depth - 0.95 - TI / 2 - 0.01 - 0.0
        else:
            # standing in the room: sofa front 2.9 m from the TV wall, back toward the rest of the room
            vs = 2.9
            o = lt.pt(tc + SL / 2, vs + 0.95)
            ls = frame_at(r, o, (-lt.U[0], -lt.U[1]), (-lt.V[0], -lt.V[1]), SL, 'L%d_' % i)
            su = 0.0
            if not free(i, ls.rect(0, SL, 0, 0.95), pad=0.1): continue
            lf = ls
        def mk_tv():
            place('modern_wooden_cabinet', *lt.pt(tc, 0.24), lt.facing(), s=0.85)
            lt.box('tv', tc - 0.75, tc + 0.75, 0.0, 0.04, 1.0, 1.84, M['blackglass'], bevel=0.005, seg=1)
        def mk_sofa():
            sofa(lf, su, SL)
            if lf.side in 'NSWE' and opening(i, lf.side) == 0:
                cu = su + SL / 2
                lf.box('art_frame', cu - 0.6, cu + 0.6, 0.0, 0.03, 1.2, 1.95, M['black'])
                lf.box('art_canvas', cu - 0.56, cu + 0.56, 0.03, 0.035, 1.24, 1.91, M['accent'])
        if not item(i, 'sofa', 0, mk_sofa): lf = None; continue
        if not item(i, 'tv unit', 1, mk_tv): pass
        break
    # 2) no TV wall: sofa on the quietest wall
    if lf is None:
        for s1 in sd:
            ls = Local(r, s1['s'], 'L%d_' % i)
            depth = (r['h'] if s1['s'] in 'NS' else r['w'])
            if depth < 3.0: continue
            for SL in (2.6, 2.2, 1.8, 1.6):
                su = fit_u(ls, i, SL, 1.0, ls.L / 2 - SL / 2, zmax=0.7)
                if su is not None: break
            if su is None: continue
            lf = ls
            if item(i, 'sofa', 0, lambda: sofa(lf, su, SL)): break
            lf = None
    if lf is not None:
        cu = su + SL / 2
        # coffee table 45 cm in front of the sofa, rug under both
        tx, ty = lf.pt(cu, 0.95 + 0.42)
        item(i, 'rug', 2, lambda: lf.box('rug', cu - 1.3, cu + 1.3, 0.6, 0.95 + 1.5, 0.0, 0.012, M['rug'], uvs=0.8))
        def mk_ct():
            place('coffee_table_round_01', tx, ty, lf.facing(), s=0.68)
            place('ceramic_vase_01', tx, ty, lf.facing(), z=0.33, s=0.7)
        if not item(i, 'coffee table', 1, mk_ct): tx = None
        if tx is not None:
            cands = [lf.pt(au, av) for au in (su + SL + 0.5, su - 0.5) for av in (1.45, 1.65)]
            cands = [c for c in cands if free(i, (c[0] - 0.4, c[0] + 0.4, c[1] - 0.4, c[1] + 0.4), walk=0.1)]
            first_fit(i, 'armchair', 2, cands, lambda c: place('modern_arm_chair_01', c[0], c[1], face(c[0], c[1], tx, ty), s=0.95))
        try_plants(i, [lf.pt(su - 0.35, 0.3), lf.pt(su + SL + 0.35, 0.3)])
    dining_zone(r)

def dining_set(x, y, p, n, axis):
    """round table with 4 chairs (n=4) or a small table with 2 chairs on one axis (n=2)"""
    rt = 0.6 if n == 4 else 0.45
    cyl(p + 'dtop', x, y, rt, 0.72, 0.755, M['oak'])
    cyl(p + 'dped', x, y, 0.16, 0.0, 0.72, M['oak'])
    cyl(p + 'dfoot', x, y, 0.3, 0.0, 0.03, M['oak'])
    angs = [45 + 90 * a for a in range(4)] if n == 4 else ([0, 180] if axis == 'x' else [90, 270])
    for a in angs:
        ang = math.radians(a); cx, cy = x + math.cos(ang) * (rt + 0.14), y + math.sin(ang) * (rt + 0.14)
        place('dining_chair_02', cx, cy, face(cx, cy, x, y))
    for k, dy in enumerate((-0.25, 0.25)):
        cyl(p + 'pw%d' % k, x, y + dy, 0.003, 1.75, H, M['black'], verts=8)
        cyl(p + 'pend%d' % k, x, y + dy, 0.17, 1.48, 1.78, M['black'], r2=0.02)
        cyl(p + 'pbulb%d' % k, x, y + dy, 0.05, 1.47, 1.49, M['bulb'], verts=24)
    place('potted_plant_02', x, y, (0, 1), z=0.755, s=0.42)

def dining_zone(r):
    """dining table where it leaves a 60 cm walkway to everything else; tried on a grid, far from the sofa first"""
    i = r['i']; sofa_it = next((it for it in ITEMS if it['room'] == i and it['tag'] == 'sofa'), None)
    sc = sofa_it['poly'].centroid if sofa_it else Point(r['x'] + r['w'] / 2, r['y'] + r['h'] / 2)
    for n, hx, hy, axis in ((4, 1.05, 1.05, 'x'), (2, 1.0, 0.62, 'x'), (2, 0.62, 1.0, 'y')):
        cands = []
        x = r['x'] + hx + 0.2
        while x <= r['x'] + r['w'] - hx - 0.2 + 1e-6:
            y = r['y'] + hy + 0.2
            while y <= r['y'] + r['h'] - hy - 0.2 + 1e-6:
                if free(i, (x - hx, x + hx, y - hy, y + hy), pad=0.15, walk=0.6): cands.append((x, y))
                y += 0.2
            x += 0.2
        cands.sort(key=lambda c: -Point(c).distance(sc))
        if first_fit(i, 'dining table', 1, cands[:6], lambda c: dining_set(c[0], c[1], 'L%d' % i, n, axis)): return
    # small dining nooks on real plans (1/12): open to the living room, so the walkway runs through the open side;
    # the final walkway audit still removes the table if it blocks a path. Not in a big room that already has a sofa.
    if sofa_it and r['w'] * r['h'] > 9: return
    for n, hx, hy, axis in ((4, 1.05, 1.05, 'x'), (2, 1.0, 0.62, 'x'), (2, 0.62, 1.0, 'y')):
        cands = []
        x = r['x'] + hx + 0.03
        while x <= r['x'] + r['w'] - hx - 0.03 + 1e-6:
            y = r['y'] + hy + 0.03
            while y <= r['y'] + r['h'] - hy - 0.03 + 1e-6:
                if free(i, (x - hx, x + hx, y - hy, y + hy), pad=0.05, walk=0.15): cands.append((x, y))
                y += 0.1
            x += 0.1
        cands.sort(key=lambda c: (abs(c[0] - (r['x'] + r['w'] / 2)) + abs(c[1] - (r['y'] + r['h'] / 2))))
        if first_fit(i, 'dining table', 1, cands[:8], lambda c: dining_set(c[0], c[1], 'L%d' % i, n, axis)): return

def solid_len(r, x):
    lf = Local(r, x['s'], '')
    runs = free_runs(lf, r['i'], 0.62, 0.95)
    return (runs[0][1] - runs[0][0]) if runs else 0.0

def kitchen(r):
    i = r['i']; sd = sides(r)
    c = sorted(sd, key=lambda x: -solid_len(r, x))
    s1 = c[0]
    lf = Local(r, s1['s'], 'K%d_' % i)
    runs = free_runs(lf, i, 0.62, 0.95)
    if not runs: return
    u0, u1 = runs[0]; u0 += 0.02; L = u1 - u0 - 0.02
    if L < 1.2: return
    depth = (r['h'] if s1['s'] in 'NS' else r['w'])
    KZ = 0.9
    # a window above the counter rules out wall cabinets on that stretch
    up_bl = wall_blocked(lf, i, 2.35)
    def mk_run():
        tall = L > 2.8
        Lb = L - 0.66 if tall else L          # counter run, ends 1 cm before the tall unit
        lf.box('base', u0, u0 + Lb, 0.004, 0.6, 0.1, KZ - 0.03, M['cab'], bevel=0.003, seg=1)
        lf.box('plinth', u0 + 0.01, u0 + Lb - 0.01, 0.05, 0.55, 0.0, 0.1, M['black'])
        lf.box('top', u0, u0 + Lb, 0.004, 0.62, KZ - 0.03, KZ, M['marble'], uvs=1.5, bevel=0.003, seg=1)
        n = max(2, int(Lb / 0.6))
        for j in range(n):
            a = u0 + j * Lb / n
            lf.box('front', a + 0.002, a + Lb / n - 0.002, 0.6, 0.62, 0.12, KZ - 0.05, M['cab'], bevel=0.002, seg=1)
        lf.box('splash', u0, u0 + Lb, 0.0, 0.01, KZ, 1.5, M['marble'], uvs=1.5)
        lf.box('cooktop', u0 + 0.5, u0 + 1.1, 0.1, 0.55, KZ, KZ + 0.008, M['blackglass'])
        lf.box('hood', u0 + 0.5, u0 + 1.1, 0.0, 0.45, 1.45, 1.55, M['steel'])
        sm = u0 + Lb * 0.6
        lf.box('sink', sm - 0.35, sm + 0.35, 0.15, 0.5, KZ - 0.002, KZ + 0.002, M['steel'])
        lf.cyl('tap', sm, 0.08, 0.015, KZ, KZ + 0.32, M['steel'], verts=16)
        ue = u0 + L - (0.7 if tall else 0.0)
        if L > 2.6 and not any(u0 < b and ue > a for a, b in up_bl):
            lf.box('upper', u0, ue, 0.0, 0.35, 1.55, 2.35, M['white'], bevel=0.003, seg=1)
        if tall:
            lf.box('tall', u0 + L - 0.65, u0 + L, 0.0, 0.65, 0.0, 2.35, M['white'], bevel=0.003, seg=1)
        x, y = lf.pt(u0 + 0.25, 0.3); place('potted_plant_04', x, y, lf.facing(), z=KZ, s=1.3)
    if not item(i, 'kitchen counter', 0, mk_run): return
    # island when there is a 1 m aisle in front of the counter and a walkway behind it
    if depth >= 3.2 and L >= 2.8:
        iw = min(2.4, L - 0.6); iu = u0 + (L - iw) / 2
        stools = depth >= 3.6
        def mk_island():
            lf.box('island', iu, iu + iw, 1.65, 2.45, 0.0, KZ - 0.03, M['oak'], bevel=0.004, seg=1)
            lf.box('island_top', iu - 0.05, iu + iw + 0.05, 1.6, 2.65 if stools else 2.5, KZ - 0.03, KZ, M['marble'], uvs=1.5, bevel=0.004, seg=1)
            for j in range(3):
                px, py = lf.pt(iu + iw * (j + 0.5) / 3, 2.05)
                cyl('Kpw%d' % j, px, py, 0.003, 1.95, H, M['black'], verts=8)
                cyl('Kp%d' % j, px, py, 0.08, 1.75, 1.95, M['black'])
                cyl('Kpb%d' % j, px, py, 0.05, 1.74, 1.75, M['bulb'], verts=24)
        if free(i, lf.rect(iu - 0.05, iu + iw + 0.05, 1.6, 2.65), pad=0.2, walk=0.5) and item(i, 'island', 1, mk_island) and stools:
            for j in range(3):
                x, y = lf.pt(iu + iw * (j + 0.5) / 3, 2.95)
                if free(i, (x - 0.22, x + 0.22, y - 0.22, y + 0.22)):
                    item(i, 'stool', 2, lambda: place('bar_chair_round_01', x, y, (-lf.V[0], -lf.V[1]), s=1.12))

def bedroom(r, master):
    i = r['i']; sd = sides(r)
    mn = min(r['w'], r['h'])
    widths = ((1.6, 1.4) if mn > 3 else (1.4, 1.2)) if master else ((1.2, 0.9) if mn > 3.2 else (0.9,))
    s1 = None
    # widest bed first; for each width try walls without a low window behind the headboard, then under a window
    # real plans (1/12): when no wall takes the bed with room for nightstands on both sides, try less side room
    # before giving up (a bedroom without a bed is worse than one without nightstands)
    for mg2, mg1 in ((1.3, 0.65), (0.6, 0.35), (0.08, 0.08)):
      for bw_ in widths:
        for zmax, hb in ((1.2, 1.2), (0.7, 0.7)):
            for side in sd:
                lf = Local(r, side['s'], 'B%d_' % i)
                if (r['h'] if side['s'] in 'NS' else r['w']) < 2.2 + 0.45: continue
                span_w = bw_ + (mg2 if bw_ > 1.0 else mg1)
                bu = fit_u(lf, i, span_w, 2.25, lf.L / 2 - span_w / 2, zmax=zmax)
                if bu is None: continue
                c = bu + span_w / 2 if bw_ > 1.0 else bu + mg1 + bw_ / 2
                a, b = c - bw_ / 2, c + bw_ / 2
                def mk_bed():
                    rb(lf, 'bedframe', a - 0.05, b + 0.05, 0.1, 2.2, 0.08, 0.32, M['oak'], 0.01, 2)
                    rb(lf, 'mattress', a, b, 0.14, 2.16, 0.32, 0.55, M['linen'], 0.05, 4)
                    rb(lf, 'duvet', a - 0.04, b + 0.04, 0.8, 2.22, 0.5, 0.6, M['duvet'], 0.05, 4)
                    rb(lf, 'throw', a - 0.06, b + 0.06, 1.75, 2.05, 0.6, 0.63, M['accent'], 0.02, 2)
                    rb(lf, 'head', a - 0.12, b + 0.12, 0.0, 0.1, 0.08, hb, M['sofa'], 0.04, 4)
                    npil = 2 if bw_ > 1.2 else 1
                    for k in range(npil):
                        pa = a + 0.08 + k * (bw_ - 0.16) / npil
                        rb(lf, 'pillow', pa, pa + (bw_ - 0.16) / npil - 0.04, 0.16, 0.55, 0.55, 0.71, M['linen'], 0.07, 5)
                if item(i, 'bed', 0, mk_bed):
                    s1 = side; break
            if s1: break
        if s1: break
      if s1: break
    if not s1: return
    for u in ((a - 0.39,) if bw_ <= 1.0 else (a - 0.39, b + 0.39)):
        x, y = lf.pt(u, 0.27)
        if free(i, (x - 0.24, x + 0.24, y - 0.24, y + 0.24)):
            def mk_ns():
                place('painted_wooden_nightstand', x, y, lf.facing(), s=0.92)
                cyl(lf.p + 'lamp', x, y, 0.09, 0.58, 0.82, M['ceramic'], verts=32)
            item(i, 'nightstand', 2, mk_ns)
    item(i, 'rug', 2, lambda: lf.box('rug', max(0.1, a - 0.6), min(lf.L - 0.1, b + 0.6), 1.2, min(2.8, (r['h'] if s1['s'] in 'NS' else r['w']) - 0.3), 0.0, 0.01, M['rug'], uvs=0.8))
    # wardrobe on another wall, leaving 60 cm to the bed
    for s2 in [x for x in sd if x['s'] != s1['s']]:
        if s2['len'] < 1.6: continue
        lw = Local(r, s2['s'], 'B%d_w_' % i)
        got = False
        for ww in (2.4, 2.0, 1.6, 1.2):
            if ww > s2['len'] - 0.3: continue
            wu = fit_u(lw, i, ww, 0.62, s2['len'] - ww - 0.1, zmax=2.6, walk=0.6)
            if wu is None: continue
            def mk_wr():
                lw.box('wardrobe', wu, wu + ww, 0.0, 0.6, 0.0, 2.55, M['white'], bevel=0.003, seg=1)
                n = max(2, int(ww / 0.6))
                for j in range(n):
                    q = wu + j * ww / n
                    lw.box('wfront', q + 0.003, q + ww / n - 0.003, 0.6, 0.615, 0.02, 2.53, M['white'])
            if item(i, 'wardrobe', 1, mk_wr): got = True; break
        if got: break
    if not master:
        for s3 in [x for x in sd if x['s'] != s1['s']]:
            lo = Local(r, s3['s'], 'B%d_d_' % i)
            du = fit_u(lo, i, 1.1, 1.15, 0.2, zmax=0.74, walk=0.5)
            if du is None: continue
            def mk_desk():
                lo.box('desk', du, du + 1.1, 0.0, 0.55, 0.72, 0.75, M['white'])
                lo.box('desk_l', du, du + 0.03, 0.0, 0.55, 0.0, 0.72, M['white']); lo.box('desk_r', du + 1.07, du + 1.1, 0.0, 0.55, 0.0, 0.72, M['white'])
                x, y = lo.pt(du + 0.55, 0.8); place('dining_chair_02', x, y, (-lo.V[0], -lo.V[1]))
            if item(i, 'desk', 1, mk_desk): break

def closet(r):
    """walk-in closet (חדר / פינת ארונות on real plans, 1/12): wardrobes on up to two solid walls"""
    i = r['i']; n_ok = 0
    for s2 in sides(r):
        if s2['len'] < 1.0 or n_ok >= 2: continue
        lw = Local(r, s2['s'], 'C%d_%s_' % (i, s2['s']))
        for ww in (2.4, 2.0, 1.6, 1.2, 0.9):
            if ww > s2['len'] - 0.1: continue
            wu = None
            for wd, wk in ((0.62, 0.45), (0.5, 0.2)):
                wu = fit_u(lw, i, ww, wd, (s2['len'] - ww) / 2, zmax=2.6, walk=wk)
                if wu is not None: break
            if wu is None: continue
            def mk_wr():
                d_ = wd - 0.02
                lw.box('wardrobe', wu, wu + ww, 0.0, d_, 0.0, 2.55, M['white'], bevel=0.003, seg=1)
                n = max(2, int(ww / 0.6))
                for j in range(n):
                    q = wu + j * ww / n
                    lw.box('wfront', q + 0.003, q + ww / n - 0.003, d_, d_ + 0.015, 0.02, 2.53, M['white'])
            if item(i, 'wardrobe', 1, mk_wr): n_ok += 1; break

def mamad(r):
    i = r['i']; sd = sides(r)
    for s1 in sd:
        lf = Local(r, s1['s'], 'M%d_' % i)
        du = fit_u(lf, i, 1.5, 1.2, lf.L / 2 - 0.75, zmax=0.74)
        if du is None: continue
        def mk_desk():
            lf.box('desk', du, du + 1.5, 0.0, 0.62, 0.72, 0.75, M['oak'], bevel=0.003, seg=1)
            for q in (du + 0.05, du + 1.45):
                lf.box('leg', q - 0.02, q + 0.02, 0.05, 0.6, 0.0, 0.72, M['black'])
            x, y = lf.pt(du + 0.75, 0.9); place('dining_chair_02', x, y, (-lf.V[0], -lf.V[1]))
            lf.box('screen', du + 0.45, du + 1.05, 0.08, 0.1, 0.9, 1.25, M['blackglass'])
        if item(i, 'desk', 1, mk_desk): break
    for s2 in sd:
        ls = Local(r, s2['s'], 'M%d_s_' % i)
        su = fit_u(ls, i, 1.4, 0.35, 0.2, zmax=2.0, walk=0.5)
        if su is None: continue
        def mk_shelf():
            ls.box('shelf', su, su + 1.4, 0.0, 0.32, 0.0, 1.9, M['oak'], bevel=0.003, seg=1)
            x, y = ls.pt(su + 0.3, 0.17); place('book_encyclopedia_set_01', x, y, ls.facing(), z=1.0)
        if item(i, 'shelf', 2, mk_shelf): break
    cands = []
    for s1 in sd:
        lf = Local(r, s1['s'], '')
        for u in (lf.L - 0.55, 0.55):
            cands.append(lf.pt(u, 0.55))
    cands = [c for c in cands if free(i, (c[0] - 0.45, c[0] + 0.45, c[1] - 0.45, c[1] + 0.45), walk=0.4)]
    cx, cy = r['x'] + r['w'] / 2, r['y'] + r['h'] / 2
    first_fit(i, 'lounge chair', 2, cands, lambda c: place('mid_century_lounge_chair', c[0], c[1], face(c[0], c[1], cx, cy), s=0.9))

def bath(r):
    i = r['i']; sd = sides(r)
    st = {}
    def put_vanity():
        for s1 in sd:
            lf = Local(r, s1['s'], 'T%d_' % i)
            vu = fit_u(lf, i, 0.9, 0.5, 0.15, zmax=0.9, walk=0.05)
            if vu is None: continue
            def mk_v():
                lf.box('vanity', vu, vu + 0.9, 0.0, 0.46, 0.45, 0.85, M['oak'], bevel=0.004, seg=1)
                lf.box('basin', vu + 0.05, vu + 0.85, 0.02, 0.44, 0.85, 0.88, M['ceramic'], bevel=0.01, seg=2)
                lf.box('mirror', vu + 0.1, vu + 0.8, 0.0, 0.01, 1.1, 1.85, M['mirror'])
                lf.cyl('tap', vu + 0.45, 0.06, 0.012, 0.88, 1.05, M['steel'], verts=16)
            if item(i, 'vanity', 0, mk_v): st['v'] = s1; return True
        return False
    def put_wc():
        vt = st.get('v')
        for s1 in ([vt] if vt else []) + [x for x in sd if x is not vt]:
            lf = Local(r, s1['s'], 'T%d_wc_' % i)
            tu = fit_u(lf, i, 0.42, 0.65, lf.L - 0.6, zmax=0.9, walk=0.15)
            if tu is None: continue
            def mk_wc():
                lf.box('wc_tank', tu, tu + 0.42, 0.0, 0.18, 0.35, 0.85, M['ceramic'], bevel=0.03, seg=3)
                lf.box('wc', tu + 0.03, tu + 0.39, 0.0, 0.6, 0.0, 0.42, M['ceramic'], bevel=0.06, seg=4)
            if item(i, 'toilet', 0, mk_wc): return True
        return False
    def put_shower():
        # corner shower, as far from the entrance as possible; 95 cm, or 80 cm in a tight room
        ent = [p for _, pts in ENTR.get(i, []) for p in pts] or [(r['x'], r['y'])]
        for sz in (0.95, 0.85, 0.8):
            cands = []
            for s1 in sd:
                lo = Local(r, s1['s'], 'T%d_sh_' % i)
                for su in (0.05, lo.L - sz - 0.05):
                    if su < 0.05: continue
                    cx, cy = lo.pt(su + sz / 2, sz / 2)
                    cands.append((-min(math.hypot(cx - p[0], cy - p[1]) for p in ent), lo, su))
            cands.sort(key=lambda c: c[0])
            for _, lo, su in cands:
                if not free(i, lo.rect(su, su + sz, 0, sz + 0.02), walk=0.1): continue
                if any(su < b and su + sz > a for a, b in wall_blocked(lo, i, 1.4)): continue
                side_u = su + sz if su < 0.1 else su
                def mk_sh():
                    lo.box('sh_floor', su, su + sz, 0.0, sz, 0.0, 0.01, M['tile'])
                    g1 = lo.box('sh_glass', su, su + sz, sz, sz + 0.01, 0.0, 2.0, M['glass'])
                    g2 = lo.box('sh_glass2', side_u - 0.005, side_u + 0.005, 0.0, sz, 0.0, 2.0, M['glass'])
                    for g in (g1, g2): COLL['furn'].objects.unlink(g); coll('glass').objects.link(g)
                    lo.cyl('sh_head', su + sz / 2, 0.1, 0.1, 2.05, 2.07, M['steel'], verts=24)
                if item(i, 'shower', 1, mk_sh): return True
        return False
    big = r['w'] * r['h'] >= 3.5
    orders = [(put_shower, put_vanity, put_wc), (put_shower, put_wc, put_vanity), (put_vanity, put_wc, put_shower)] if big else [(put_vanity, put_wc)]
    for n, order in enumerate(orders):
        mark = len(ITEMS)
        got = [f() for f in order]
        if all(got) or n == len(orders) - 1: break
        for it in ITEMS[mark:]: _kill(it['objs'])      # roll back and try the next order
        del ITEMS[mark:]; st.clear()
    # wall tiles on closed sides (part of the wall, not an item)
    for x in sd:
        if x['op'] > 0: continue
        lt = Local(r, x['s'], 'T%d_wt_' % i)
        lt.box('tile', 0.0, lt.L, -0.005, 0.005, 0.0, H, M['tile'], uvs=1.2)

def hall(r):
    i = r['i']; sd = sides(r)
    for s1 in sd:
        lf = Local(r, s1['s'], 'H%d_' % i)
        cu = fit_u(lf, i, 1.3, 0.45, lf.L / 2 - 0.65, zmax=0.8, walk=0.6)
        if cu is None: continue
        def mk_c():
            lf.box('console', cu, cu + 1.3, 0.0, 0.42, 0.75, 0.79, M['oak'], bevel=0.004, seg=1)
            for q in (cu + 0.05, cu + 1.25):
                lf.box('leg', q - 0.02, q + 0.02, 0.03, 0.4, 0.0, 0.75, M['black'])
            lf.box('mirror', cu + 0.25, cu + 1.05, 0.0, 0.01, 1.1, 2.0, M['mirror'])
            x, y = lf.pt(cu + 1.0, 0.2); place('ceramic_vase_01', x, y, lf.facing(), z=0.79, s=0.8)
        if item(i, 'console', 1, mk_c): break

def balcony(r):
    i = r['i']
    if r['w'] >= 2.4 and r['h'] >= 1.6:
        horiz = r['w'] > r['h']
        cands = []
        for f in (0.3, 0.7, 0.5):
            for g in (0.42, 0.36, 0.5):
                cands.append((r['x'] + r['w'] * f, r['y'] + r['h'] * g) if horiz else (r['x'] + r['w'] * g, r['y'] + r['h'] * f))
        first_fit(i, 'outdoor set', 1, cands, lambda c: place('outdoor_table_chair_set_01', c[0], c[1], (1, 0) if horiz else (0, 1)))
    corners = [(r['x'] + 0.5, r['y'] + 0.5), (r['x'] + r['w'] - 0.5, r['y'] + 0.5), (r['x'] + 0.5, r['y'] + r['h'] - 0.5), (r['x'] + r['w'] - 0.5, r['y'] + r['h'] - 0.5)]
    try_plants(i, corners, 1.1, 'potted_plant_02', n=2 if r['w'] * r['h'] > 6 else 1)

# essential rooms first so the big pieces get the best walls
ORDER = {'kitchen': 0, 'living': 1, 'master': 2, 'bed': 3, 'bath': 4, 'mamad': 5, 'hall': 6, 'balc': 7}
for r in sorted(R, key=lambda r: ORDER.get(r['k'], 9)):
    k = r['k']
    try:
        nm = r.get('n') or ''
        if k == 'living' and 'אוכל' in nm and not any(w in nm for w in ('סלון', 'דיור')): dining_zone(r)   # dining nook (1/12)
        elif k == 'living' and any(it['tag'] == 'sofa' and R[it['room']]['k'] == 'living' and any(
                {sh['i'], sh['j']} == {it['room'], r['i']} and sh['t'] == 'open' for sh in SH) for it in ITEMS):
            dining_zone(r)      # second piece of an L-shaped living room whose other piece has the sofa (1/12)
        elif k == 'living': living(r)
        elif k == 'kitchen':
            kitchen(r)
            if 'אוכל' in nm: dining_zone(r)
        elif k == 'master':
            if 'ארונות' in (r.get('n') or ''): closet(r)
            else: bedroom(r, True)
        elif k == 'bed': bedroom(r, False)
        elif k == 'mamad':
            # "ממ״ד / חדר שינה" on real plans (1/12): furnish as a bedroom; a study only when no bed fits
            if 'שינה' in (r.get('n') or ''):
                bedroom(r, False)
                if not any(it['room'] == r['i'] and it['tag'] == 'bed' for it in ITEMS): mamad(r)
            else: mamad(r)
        elif k == 'bath': bath(r)
        elif k == 'hall': hall(r)
        elif k == 'balc': balcony(r)
    except Exception as ex:   # one odd room must not stop the whole tour
        import traceback; traceback.print_exc()
        LOG.append(dict(room=r.get('n'), item=k, skipped='room error ' + repr(ex)))
    GRP = None

# ---------------------------------------------------------------- walk check: every entrance reachable, 50 cm walkways
def walk_region(i, walk=None):
    walk = WALK if walk is None else walk
    obst = [it['poly'] for it in ITEMS if it['z0'] < 1.2 and it['z1'] > 0.06 and it['poly'].intersects(interior(i))]
    fr = interior(i, TI / 2).buffer(-walk)
    if obst: fr = fr.difference(unary_union(obst).buffer(walk))
    return fr

def walk_ok(i):
    fr = walk_region(i)
    parts = list(getattr(fr, 'geoms', [fr]))
    need = []
    for kind, pts in ENTR.get(i, []):
        hit = set()
        for p in pts:
            pp = Point(p)
            for k, g in enumerate(parts):
                if g.distance(pp) < 0.12: hit.add(k)
        need.append((kind, hit))
    if not need: return True, None
    # one component must touch every door / slider / front door and at least one point of each open edge
    for k in range(len(parts)):
        if all(k in h for _, h in need): return True, parts[k]
    return False, None

def remove_item(it):
    _kill(it['objs']); ITEMS.remove(it)

for r in R:
    i = r['i']
    for _ in range(12):
        ok, _p = walk_ok(i)
        if ok: break
        # remove the optional item whose removal reconnects the room, least important first
        cand = sorted([it for it in ITEMS if it['room'] == i and it['prio'] > 0 and it['z0'] < 1.2],
                      key=lambda it: (-it['prio'], -it['poly'].area))
        fixed = None
        for it in cand:
            ITEMS.remove(it); good = walk_ok(i)[0]; ITEMS.append(it)
            if good: fixed = it; break
        it = fixed or (cand[0] if cand else None)
        if it is None: break
        LOG.append(dict(room=r['n'], item=it['tag'], skipped='removed to keep a walkway')); remove_item(it)

def report():
    """final audit written to meta.json: overlaps, items outside rooms, blocked doors, unreachable entrances"""
    bad = []
    for a in range(len(ITEMS)):
        A = ITEMS[a]
        why = conflict(A['room'], A['poly'], A['z0'], A['z1'], skip=A)
        if why: bad.append('%s/%s: %s' % (R[A['room']]['n'], A['tag'], why))
    for r in R:
        if not walk_ok(r['i'])[0]: bad.append('%s: entrance not reachable' % r['n'])
    return bad

# recessed ceiling spots (visual) + soft fill lights so deep rooms are not grey
for r in R:
    if r['k'] == 'balc': continue
    nx = 2 if r['w'] > 3 else 1; ny = 2 if r['h'] > 3 else 1
    for i in range(nx):
        for j in range(ny):
            cx = r['x'] + r['w'] * (i + 0.5) / nx; cy = r['y'] + r['h'] * (j + 0.5) / ny
            cyl('Spot', cx, cy, 0.045, H - 0.005, H, M['ceramic'], 'arch', verts=20)
    ld = bpy.data.lights.new('Fill_%d' % r['i'], 'AREA'); ld.shape = 'RECTANGLE'
    ld.size = max(0.5, r['w'] - 0.6); ld.size_y = max(0.5, r['h'] - 0.6)
    ld.energy = 12.0 * r['w'] * r['h'] * (1.4 if r['k'] in ('bath', 'hall', 'mamad', 'bed', 'master') else 1.0)
    ld.color = (1.0, 0.95, 0.88); ld.use_shadow = True
    lo = bpy.data.objects.new('Fill_%d' % r['i'], ld); scene.collection.objects.link(lo)
    lo.location = (r['x'] + r['w'] / 2, -(r['y'] + r['h'] / 2), H - 0.02)
    lo.visible_camera = False; lo.visible_glossy = False

# ---------------------------------------------------------------- sky + sun
w = bpy.data.worlds.new('Sky'); scene.world = w; w.use_nodes = True
nt = w.node_tree; env = nt.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(glob.glob(ASSETS + '/hdri/kloofendal_48d_partly_cloudy_puresky/*.hdr')[0])
nt.links.new(env.outputs['Color'], nt.nodes['Background'].inputs['Color']); nt.nodes['Background'].inputs['Strength'].default_value = 1.0
sun = bpy.data.lights.new('Sun', 'SUN'); sun.energy = 6.0; sun.angle = math.radians(1.5); sun.color = (1.0, 0.93, 0.84)
so = bpy.data.objects.new('Sun', sun); scene.collection.objects.link(so)
# sun from the side with the most glass (balcony / big windows), 32 degrees high, a bit oblique
gl = {'N': 0, 'S': 0, 'W': 0, 'E': 0}
for e in EX:
    if e['t'] in ('win', 'rail'): gl[e['s']] += e['b'] - e['a']
for s in SH:
    if s['t'] == 'glass':
        bal = s['i'] if R[s['i']]['k'] == 'balc' else s['j']
        side = room_side(bal, s['o'], s['c'])
        gl[OPP[side] if True else side] += 3   # light comes in through the glass toward the living room
best = max(gl, key=gl.get)
# direction light travels (plan): from outside of side `best` into the apartment
trav = {'N': (0.35, 1), 'S': (-0.35, -1), 'W': (1, 0.35), 'E': (-1, -0.35)}[best]
d = Vector((trav[0], -trav[1], 0)).normalized(); d.z = -math.tan(math.radians(32)); d.normalize()
so.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8; scene.cycles.diffuse_bounces = 6; scene.cycles.glossy_bounces = 3
scene.cycles.transmission_bounces = 6; scene.cycles.transparent_max_bounces = 8
scene.view_settings.view_transform = 'AgX'; scene.view_settings.look = 'AgX - Medium High Contrast'; scene.view_settings.exposure = 1.0

# ---------------------------------------------------------------- tour path for the viewer
def center(r): return (r['x'] + r['w'] / 2, r['y'] + r['h'] / 2)
def door_mid(i):
    k = DOOR.get(i)
    if k is None: return None
    s = SH[k]; m = s['dm'] if s.get('dm') is not None else (s['a'] + s['b']) / 2
    return (m, s['c']) if s['o'] == 'h' else (s['c'], m)
hub = next((r for r in R if r['k'] == 'living'), R[0])
start = None
if front:
    m = (front['a'] + front['b']) / 2; d = into_dir(front['o'], front['s'])
    p = (m, front['c']) if front['o'] == 'h' else (front['c'], m)
    start = (p[0] + d[0] * 0.9, p[1] + d[1] * 0.9)
else:
    start = center(next((r for r in R if r['k'] == 'hall'), hub))
path = [[start[0], start[1], *center(hub)]]
hc = center(hub)
path.append([hc[0], hc[1], *(center(next((r for r in R if r['k'] == 'balc'), hub)))])
kit = next((r for r in R if r['k'] == 'kitchen'), None)
if kit: kc = center(kit); path.append([(hc[0] + kc[0]) / 2, (hc[1] + kc[1]) / 2, kc[0], kc[1]])
for r in R:
    if r['k'] in HUB or r['k'] == 'balc': continue
    dm = door_mid(r['i'])
    if not dm: continue
    c = center(r)
    v = (c[0] - dm[0], c[1] - dm[1]); n = math.hypot(*v) or 1; v = (v[0] / n, v[1] / n)
    path.append([dm[0] - v[0] * 0.8, dm[1] - v[1] * 0.8, dm[0], dm[1]])
    path.append([dm[0] + v[0] * 0.6, dm[1] + v[1] * 0.6, c[0] + v[0], c[1] + v[1]])
    path.append([dm[0] - v[0] * 0.8, dm[1] - v[1] * 0.8, hc[0], hc[1]])
path.append([hc[0], hc[1], *center(next((r for r in R if r['k'] == 'balc'), hub))])
# keep camera stops out of furniture: move each stop to the nearest walkable spot of its room
from shapely.ops import nearest_points
def room_at(x, y):
    for r in R:
        if r['x'] <= x <= r['x'] + r['w'] and r['y'] <= y <= r['y'] + r['h']: return r['i']
    return None
def walkable(x, y):
    i = room_at(x, y)
    if i is None: return (x, y)
    fr = walk_region(i)
    if fr.is_empty or fr.contains(Point(x, y)): return (x, y)
    q = nearest_points(fr, Point(x, y))[0]; return (q.x, q.y)
for p in path: p[0], p[1] = walkable(p[0], p[1])
start = walkable(*start)

# ---------------------------------------------------------------- tour route: shortest walkable way between the stops
import heapq, shapely
from shapely.geometry import LineString
def floor_free(walk):
    obst = unary_union([it['poly'] for it in ITEMS if it['z0'] < 1.2 and it['z1'] > 0.06] or [Point(-99, -99).buffer(0.01)])
    parts = [walk_region(r['i'], walk) for r in R]
    bridges = []
    for s in SH:
        if s['t'] == 'wall': continue
        if s['t'] == 'door':
            m = s['dm'] if s.get('dm') is not None else (s['a'] + s['b']) / 2; dw = min(0.9, s['b'] - s['a'] - 0.2); g0, g1 = m - dw / 2 + 0.12, m + dw / 2 - 0.12
        elif s['t'] == 'glass': g0, g1 = s['a'] + 0.45, s['b'] - 0.45
        else: g0, g1 = s['a'] + 0.3, s['b'] - 0.3
        if g1 <= g0: continue
        d = TI / 2 + walk + 0.35
        bridges.append(sbox(g0, s['c'] - d, g1, s['c'] + d) if s['o'] == 'h' else sbox(s['c'] - d, g0, s['c'] + d, g1))
    free_ = unary_union(parts)
    if bridges: free_ = free_.union(unary_union(bridges).difference(obst.buffer(0.18)))
    return free_
G = 0.1
gx0, gy0 = minX, minY
nx, ny = int((maxX - minX) / G) + 1, int((maxY - minY) / G) + 1
xs = gx0 + np.arange(nx) * G; ys = gy0 + np.arange(ny) * G
XX, YY = np.meshgrid(xs, ys, indexing='ij')
def snap(x, y):
    i, j = int(round((x - gx0) / G)), int(round((y - gy0) / G))
    best = None
    for r_ in range(0, 9):
        for a in range(max(0, i - r_), min(nx, i + r_ + 1)):
            for b in range(max(0, j - r_), min(ny, j + r_ + 1)):
                if OK[a, b]:
                    d = (a - i) ** 2 + (b - j) ** 2
                    if best is None or d < best[0]: best = (d, a, b)
        if best: return best[1], best[2]
    return None
def astar(s0, s1):
    if s0 is None or s1 is None: return None
    D8 = [(1, 0, 1), (-1, 0, 1), (0, 1, 1), (0, -1, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)]
    h = lambda a: math.hypot(a[0] - s1[0], a[1] - s1[1])
    openq = [(h(s0), 0.0, s0)]; came = {s0: None}; cost = {s0: 0.0}
    while openq:
        _, c, cur = heapq.heappop(openq)
        if cur == s1: break
        if c > cost[cur] + 1e-9: continue
        for dx, dy, w in D8:
            n = (cur[0] + dx, cur[1] + dy)
            if not (0 <= n[0] < nx and 0 <= n[1] < ny) or not OK[n]: continue
            if dx and dy and not (OK[cur[0] + dx, cur[1]] and OK[cur[0], cur[1] + dy]): continue
            nc = c + w
            if nc < cost.get(n, 1e18):
                cost[n] = nc; came[n] = cur; heapq.heappush(openq, (nc + h(n), nc, n))
    if s1 not in came: return None
    out = []; k = s1
    while k is not None: out.append((gx0 + k[0] * G, gy0 + k[1] * G)); k = came[k]
    return out[::-1]
def pull(pts, FREE_T):
    """string pulling: keep only the corners needed to stay on the walkable floor"""
    out = [pts[0]]; k = 0
    while k < len(pts) - 1:
        j = len(pts) - 1
        while j > k + 1 and not FREE_T.contains(LineString([pts[k], pts[j]])): j -= 1
        out.append(pts[j]); k = j
    return out
# the camera keeps 40 cm from furniture where the plan allows it, else the 25 cm walkway
GRIDS = []
for wk in (0.4, WALK):
    F_ = floor_free(wk); GRIDS.append((shapely.contains_xy(F_, XX, YY), F_.buffer(0.03)))
route = []; ROUTE_FAIL = []
stops = [[start[0], start[1], hc[0], hc[1]]] + path[1:]
for a_, b_ in zip(stops, stops[1:]):
    leg = None
    for OK, FT in GRIDS:
        leg = astar(snap(a_[0], a_[1]), snap(b_[0], b_[1]))
        if leg: break
    if not leg: ROUTE_FAIL.append([round(v, 2) for v in a_[:2] + b_[:2]]); continue
    leg = pull(leg, FT)
    L_ = LineString(leg) if len(leg) > 1 else None
    n = max(2, int((L_.length if L_ else 0) / 0.3) + 1)
    for q in range(n):
        if not L_: break
        d = L_.length * q / (n - 1); p_ = L_.interpolate(d); ahead = L_.interpolate(min(L_.length, d + 1.8))
        # look along the way, then turn toward the stop's view near the end of the leg
        w = max(0.0, min(1.0, (d - (L_.length - 1.6)) / 1.6)) if L_.length > 0.1 else 1.0
        lx = ahead.x * (1 - w) + b_[2] * w; ly = ahead.y * (1 - w) + b_[3] * w
        if math.hypot(lx - p_.x, ly - p_.y) < 0.5: lx, ly = b_[2], b_[3]
        if route and math.hypot(route[-1][0] - p_.x, route[-1][1] - p_.y) < 0.05: continue
        route.append([p_.x, p_.y, lx, ly])
if len(route) >= 2: path = route
if os.environ.get('TOUR_SELFTEST'):
    # proves the audit has teeth: force a dining chair into the sofa (the bug from the pilot) and a plant into a door swing
    so_ = next(it for it in ITEMS if it['tag'] == 'sofa'); c_ = so_['poly'].centroid
    begin(so_['room'], 'selftest chair', 2); place('dining_chair_02', c_.x, c_.y, (0, 1)); g_ = GRP; GRP = None
    pf, z0_, z1_ = footprint(g_['objs']); ITEMS.append(dict(room=g_['room'], tag='selftest chair', prio=2, poly=pf, z0=z0_, z1=z1_, objs=g_['objs']))
    k_, rects_ = next((int(k), v) for k, v in CLEAR.items() if v)
    a0, a1, b0, b1 = rects_[0]
    begin(k_, 'selftest plant', 2); plant_at((a0 + a1) / 2, (b0 + b1) / 2); g_ = GRP; GRP = None
    pf, z0_, z1_ = footprint(g_['objs']); ITEMS.append(dict(room=k_, tag='selftest plant', prio=2, poly=pf, z0=z0_, z1=z1_, objs=g_['objs']))
# ---------------------------------------------------------------- photo stops for the auto tour
# One viewpoint per room, like a real-estate photo: stand near the corner farthest from the room's middle
# (on the walkable floor, 40 cm from furniture) and look across the room. The viewer fades between stops,
# so the camera never travels through a wall or a door jamb.
def photo_stop(r, avoid=None):
    i = r['i']; cx, cy = r['x'] + r['w'] / 2, r['y'] + r['h'] / 2
    if r['w'] * r['h'] < 6 and r['k'] != 'balc':
        # small rooms (bathrooms): photographed from the doorway, looking in
        ds = [pts for kind, pts in ENTR.get(i, []) if kind in ('door', 'front')]
        if ds:
            px, py = ds[0][0]; vx, vy = cx - px, cy - py; n = math.hypot(vx, vy) or 1
            # the open leaf stands at the hinge end of the gap (low end of the edge): stand toward the other end
            ex, ey = 0.0, 0.0
            for s_ in SH:
                if s_['t'] == 'door' and i in (s_['i'], s_['j']):
                    ex, ey = ((1.0, 0.0) if s_['o'] == 'h' else (0.0, 1.0)); break
            px, py = px + ex * 0.22, py + ey * 0.22
            return [px - vx / n * 0.3, py - vy / n * 0.3, cx + vx / n * 0.6 + ex * 0.4, cy + vy / n * 0.6 + ey * 0.4]
    for wk in (0.4, WALK, 0.15):
        fr = walk_region(i, wk)
        if fr.is_empty: continue
        pts = [(x, y) for x in np.arange(r['x'] + 0.2, r['x'] + r['w'] - 0.1, 0.15) for y in np.arange(r['y'] + 0.2, r['y'] + r['h'] - 0.1, 0.15)
               if fr.contains(Point(x, y))]
        if avoid: pts = [p for p in pts if math.hypot(p[0] - avoid[0], p[1] - avoid[1]) > max(r['w'], r['h']) * 0.6] or pts
        if not pts: continue
        x, y = max(pts, key=lambda p: math.hypot(p[0] - cx, p[1] - cy))
        return [x, y, 2 * cx - x, 2 * cy - y]
    return None
STOPS = []; first_kinds = ('hall', 'living', 'kitchen', 'balc')
for r in sorted(R, key=lambda r: (first_kinds.index(r['k']) if r['k'] in first_kinds else 9, r['i'])):
    st_ = photo_stop(r)
    if st_: STOPS.append(dict(room=r['n'], p=[round(v, 3) for v in st_], pan=round(min(0.32, 0.075 * math.sqrt(r['w'] * r['h'])), 3)))
    if r['k'] == 'living' and st_ and r['w'] * r['h'] > 20:
        st2 = photo_stop(r, avoid=st_)
        if st2: STOPS.append(dict(room=r['n'], p=[round(v, 3) for v in st2], pan=0.32))
    elif not st_: ROUTE_FAIL.append(['no viewpoint', r['n']])
CHECK = report() + ['tour route blocked between %s' % f for f in ROUTE_FAIL]
meta = dict(v=1, check=CHECK, skipped=LOG, bounds=[minX, minY, maxX, maxY], rooms=[dict(n=r['n'], k=r['k'], x=r['x'], y=r['y'], w=r['w'], h=r['h']) for r in R],
            tour=[[round(v, 3) for v in p] for p in path], stops=STOPS, start=[round(start[0], 3), round(start[1], 3)], look=[round(hc[0], 3), round(hc[1], 3)])
if os.environ.get('TOUR_DEBUG'):
    def ring(g): return [list(map(lambda v: round(v, 3), c)) for c in (g.exterior.coords if g.geom_type == 'Polygon' else g.convex_hull.exterior.coords)]
    meta['debug'] = dict(items=[dict(room=it['room'], tag=it['tag'], z=[round(it['z0'], 2), round(it['z1'], 2)], poly=ring(it['poly'])) for it in ITEMS],
                         clear=CLEAR, entr={k: v for k, v in ENTR.items()},
                         walk={r['i']: [ring(g) for g in getattr(walk_region(r['i']), 'geoms', [walk_region(r['i'])]) if not g.is_empty] for r in R})
json.dump(meta, open(OUT_META, 'w'), ensure_ascii=False)
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
print('SKIPPED', json.dumps(LOG, ensure_ascii=False))
print('CHECK', json.dumps(CHECK, ensure_ascii=False))
print('BUILD_OK', len(bpy.data.objects), 'items', len(ITEMS))
