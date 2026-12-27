# python world.py <folder> <part> : builds the road of level.js in Blender and draws one part of it.
# part: 0..8 (24 m each), far0 far1 mid front (the layers behind and in front), props (things that move or break)
import sys, os, math, json, random, subprocess, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../village/art/dark'))
import bpy
from kit import mk, lathe as lathe_, lin, noise
from mathutils import Vector, Matrix, Euler
HERE = os.path.dirname(os.path.abspath(__file__)); OUT, PART = sys.argv[1:3]; L = json.loads(subprocess.check_output(['node', '-p', 'JSON.stringify(require("%s/../level.js"))' % HERE])); T = int(os.environ.get('T', 4)); SPP = int(os.environ.get('SPP', 28))
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; PX, SS, PITCH = 42, 2, math.radians(7); random.seed(11); R = random.random; U = random.uniform
mats = {}
def M(name, a, b=None, rough=.9, scale=3., bump=.4, metal=0, glow=0, stretch=(1, 1, 1), kind='noise', c=None, mortar=.02, bw=.62, rh=.3):
    if name in mats: return mats[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; N, K = n.nodes, n.links; p = N['Principled BSDF']; p.inputs['Roughness'].default_value = rough; p.inputs['Metallic'].default_value = metal; p.inputs['Specular IOR Level'].default_value = .25
    g = N.new('ShaderNodeNewGeometry'); mp = N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = stretch; K.new(g.outputs['Position'], mp.inputs['Vector']); t = N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = scale; t.inputs['Detail'].default_value = 7; t.inputs['Roughness'].default_value = .68; K.new(mp.outputs[0], t.inputs['Vector'])
    r = N.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position = .34; e[1].position = .68; e[0].color = (*lin(a), 1); e[1].color = (*lin(b or a), 1); K.new(t.outputs['Fac'], r.inputs[0]); col = r.outputs[0]; h = t.outputs['Fac']
    if kind == 'brick':
        sw = N.new('ShaderNodeSeparateXYZ'); K.new(g.outputs['Position'], sw.inputs[0]); cb = N.new('ShaderNodeCombineXYZ'); ad = N.new('ShaderNodeMath'); ad.operation = 'ADD'; K.new(sw.outputs[0], ad.inputs[0]); K.new(sw.outputs[1], ad.inputs[1]); K.new(ad.outputs[0], cb.inputs[0]); K.new(sw.outputs[2], cb.inputs[1])
        d = N.new('ShaderNodeVectorMath'); d.operation = 'ADD'; sc = N.new('ShaderNodeVectorMath'); sc.operation = 'SCALE'; sc.inputs['Scale'].default_value = .07; K.new(t.outputs['Color'], sc.inputs[0]); K.new(cb.outputs[0], d.inputs[0]); K.new(sc.outputs[0], d.inputs[1])
        w = N.new('ShaderNodeTexBrick'); w.inputs['Scale'].default_value = 1; w.inputs['Brick Width'].default_value = bw; w.inputs['Row Height'].default_value = rh; w.inputs['Mortar Size'].default_value = mortar; w.inputs['Mortar Smooth'].default_value = .4; w.inputs['Color1'].default_value = (.62, .62, .62, 1); w.inputs['Color2'].default_value = (1.25, 1.2, 1.12, 1); w.inputs['Mortar'].default_value = (.16, .16, .17, 1); K.new(d.outputs[0], w.inputs['Vector'])
        mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; K.new(col, mx.inputs[6]); K.new(w.outputs['Color'], mx.inputs[7]); col = mx.outputs[2]; iv = N.new('ShaderNodeMath'); iv.operation = 'MULTIPLY_ADD'; K.new(w.outputs['Fac'], iv.inputs[0]); iv.inputs[1].default_value = -1.4; K.new(t.outputs['Fac'], iv.inputs[2]); h = iv.outputs[0]
    if c: # moss, snow of ash: only on faces that look up
        s2 = N.new('ShaderNodeSeparateXYZ'); K.new(g.outputs['Normal'], s2.inputs[0]); ma = N.new('ShaderNodeMath'); ma.operation = 'MULTIPLY'; K.new(s2.outputs[2], ma.inputs[0]); K.new(t.outputs['Fac'], ma.inputs[1]); r2 = N.new('ShaderNodeValToRGB'); r2.color_ramp.elements[0].position = .33; r2.color_ramp.elements[1].position = .47; K.new(ma.outputs[0], r2.inputs[0]); m2 = N.new('ShaderNodeMix'); m2.data_type = 'RGBA'; K.new(r2.outputs[0], m2.inputs[0]); K.new(col, m2.inputs[6]); m2.inputs[7].default_value = (*lin(c), 1); col = m2.outputs[2]
    K.new(col, p.inputs['Base Color'])
    if glow: K.new(col, p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = glow
    if bump: bu = N.new('ShaderNodeBump'); bu.inputs['Strength'].default_value = bump; bu.inputs['Distance'].default_value = .06; K.new(h, bu.inputs['Height']); K.new(bu.outputs[0], p.inputs['Normal'])
    mats[name] = m; return m
EARTH = M('earth', '#241a14', '#4a3728', scale=1.6, bump=.9, stretch=(1, 1, 2.6)); TURF = M('turf', '#2c2a1c', '#4b4a2c', scale=2.2, bump=.8); ROAD = M('road', '#3a2e25', '#5f4d3d', scale=1.8, bump=.8); STONE = M('stone', '#3c3d42', '#74736f', scale=1.7, bump=1., c='#3d4429'); BARK = M('bark', '#1f1916', '#4d4038', scale=5, bump=1., stretch=(1, 1, .22)); LEAF = M('leaf', '#1c2418', '#46502f', scale=3); DEAD = M('dead', '#3a2417', '#7a4a26', scale=3)
WOOD = M('wood', '#2f2119', '#6b4d36', scale=4, bump=.7, stretch=(.5, 1, 3)); BEAM = M('beam', '#1c1512', '#43322a', scale=5, bump=.8); PLASTER = M('plaster', '#4d443a', '#93836d', scale=1.3, bump=.5); THATCH = M('thatch', '#2a1f17', '#75593a', scale=5, bump=1.2, stretch=(4, .6, 4)); CHAR = M('char', '#0d0a09', '#2a211d', scale=5, bump=1.2); IRON = M('iron', '#26282b', '#54575b', rough=.45, metal=.8, scale=6, bump=.3); WALL = M('wall', '#43434a', '#7d7872', kind='brick', scale=2.2, bump=.8, c='#33392a'); WALLD = M('walld', '#2a2a31', '#4b4748', kind='brick', scale=2.2, bump=.7); GLOW = M('glow', '#ff7a22', '#ffd070', glow=7, scale=4, bump=0); WINDOW = M('window', '#7a2408', '#ff9a3a', glow=1.25, scale=2.6, bump=0); BONE = M('bone', '#8d8167', '#cbbf9f', scale=8, bump=.4); ROPE = M('rope', '#5b4730', '#94794f', scale=20, bump=.6); REDC = M('redc', '#451210', '#8a2620', scale=3, bump=.5); BLUEC = M('bluec', '#1c2a44', '#3c557f', scale=3, bump=.5); GRASS = M('grass', '#2b2f1a', '#6a6a38', scale=1.3, bump=0); WATER = M('water', '#0b1117', '#1b2a33', rough=.08, scale=5, bump=.25); SNOWY = M('ember', '#ff5a1a', '#30100a', glow=1.6, scale=9, bump=.6)
lathe = lambda pr, f, seg=24: lathe_('l', pr, seg, f=f)
def embers(m):
    N, K = m.node_tree.nodes, m.node_tree.links; p = N['Principled BSDF']; g = N.new('ShaderNodeNewGeometry'); t = N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = 2.6; t.inputs['Detail'].default_value = 5; K.new(g.outputs['Position'], t.inputs['Vector']); r = N.new('ShaderNodeValToRGB'); e = r.color_ramp.elements; e[0].position = .47; e[0].color = (0, 0, 0, 1); e[1].position = .5; e[1].color = (1, .16, .02, 1); q = e.new(.53); q.color = (0, 0, 0, 1); K.new(t.outputs['Fac'], r.inputs[0]); K.new(r.outputs[0], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 2.4; return m
BURNT = embers(M('burnt', '#0d0a09', '#2c221d', scale=5, bump=1.2))
def add(o, m): o.data.materials.clear(); o.data.materials.append(m); return o
def mesh_tube(p, r, m, n=7, sub=3):
    p = [np.array(q, float) for q in p]; q = []
    if len(p) > 2 and sub > 1:
        for i in range(len(p) - 1):
            a, b, c, d = p[max(0, i - 1)], p[i], p[i + 1], p[min(len(p) - 1, i + 2)]
            for k in range(sub): t = k / sub; q.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
        q.append(p[-1])
    else: q = p
    vs, fs, up = [], [], np.array([.31, .87, .38])
    for i, c in enumerate(q):
        d = q[min(i + 1, len(q) - 1)] - q[max(i - 1, 0)]; d = d / (np.linalg.norm(d) + 1e-9); a = np.cross(d, up); a /= np.linalg.norm(a) + 1e-9; b = np.cross(d, a); rr = r(i / (len(q) - 1)) if callable(r) else r; vs += [c + (a * math.cos(k / n * 6.2832) + b * math.sin(k / n * 6.2832)) * rr for k in range(n)]
        if i: fs += [((i - 1) * n + k, (i - 1) * n + (k + 1) % n, i * n + (k + 1) % n, i * n + k) for k in range(n)]
    fs += [tuple(range(n))[::-1], tuple(range((len(q) - 1) * n, len(q) * n))]; return add(mk('t', vs, fs), m)
def box(x0, x1, y0, y1, z0, z1, m, rot=0, j=0., cut=0): # x along the road, y away from us, z up
    c = np.array([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]); h = np.array([x1 - x0, y1 - y0, z1 - z0]) / 2; vs = [Vector([(a * h[i] + (U(-j, j) if j else 0)) for i, a in enumerate(s)]) for s in [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]]; e = Euler((0, rot, 0)).to_matrix(); o = mk('b', [e @ v + Vector(c) for v in vs], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], False)
    if min(h) > .03: b = o.modifiers.new('b', 'BEVEL'); b.width = min(.025, min(h) * .3); b.segments = 1
    return add(o, m)
def plank(a, b, w, t, m): # a board from a to b
    a, b = Vector(a), Vector(b); d = (b - a); l = d.length; o = box(-l / 2, l / 2, -w / 2, w / 2, -t / 2, t / 2, m, j=.006); o.matrix_world = Matrix.Translation((a + b) / 2) @ d.to_track_quat('X', 'Z').to_matrix().to_4x4(); return o
def rock(x, y, z, r, m=STONE, sq=.7, seed=None):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1); o = bpy.context.object; s = U(0, 99) if seed is None else seed
    for v in o.data.vertices: q = v.co.copy(); f = .72 + .5 * noise.noise(q * 1.1 + Vector((s, 0, 0))) + .16 * noise.noise(q * 3.2 + Vector((0, s, 0))); q = Vector([round(c * 2.6) / 2.6 * .45 + c * .55 for c in q]); v.co = Vector((q.x * r * f * 1.15, q.y * r * f, q.z * r * f * sq))
    o.location = (x, y, z); o.rotation_euler.z = U(0, 6); return add(o, m)
protos = {}
def tree(kind, s): # one tree, standing at 0
    random.seed(s); trunk, tips = [], []
    def grow(p, d, l, r, k):
        q = [p]; n = 4
        for i in range(n): d = (d + Vector((U(-1, 1), U(-1, 1), U(-.35, .75))) * (.26 if k else .12)).normalized(); q.append(q[-1] + d * l / n)
        trunk.append((q, r, r * (.62 if k < 5 else .2)))
        if k >= (5 if kind != 'dead' else 5): tips.append((q[-1], d)); return
        for i in range(2 if k else 3): a = Vector((U(-1, 1), U(-1, 1), U(-.15, .8))).normalized(); grow((q[-1] if i < 2 else q[-2]) - d * r * .8, (d * .62 + a * .85).normalized(), l * U(.6, .8), r * .62 * U(.8, 1), k + 1)
        if k == 1 and kind != 'dead': tips.append((q[-1], d))
    H = dict(oak=2.6, dead=2.2, tall=4.6)[kind]; grow(Vector((0, 0, -.2)), Vector((U(-.1, .1), 0, 1)), H, dict(oak=.42, dead=.26, tall=.34)[kind], 0)
    for a in range(6): t = a / 6 * 6.28 + U(-.4, .4); trunk.append(([Vector((0, 0, .5)), Vector((math.cos(t) * .5, math.sin(t) * .5, .1)), Vector((math.cos(t) * U(.8, 1.3), math.sin(t) * 1., -.2))], .2, .05))
    obs = [mesh_tube(q, lambda t, a=a, b=b: a + (b - a) * t, BARK, 7, 2) for q, a, b in trunk]
    if kind != 'dead':
        vs, fs, uv = [], [], []
        for p, d in tips:
            for i in range(95): c = p + Vector((random.gauss(0, .42), random.gauss(0, .42), random.gauss(0, .30))); a = Vector((U(-1, 1), U(-1, 1), U(-1, .4))).normalized() * U(.07, .13); b = a.orthogonal().normalized() * .05; k = len(vs); vs += [c - a, c + b, c + a, c - b]; fs.append((k, k + 1, k + 2, k + 3))
        obs.append(add(mk('lv', vs, fs, False), LEAF))
    return join(obs)
def join(obs):
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in obs]; bpy.context.view_layer.objects.active = obs[0]
    for o in obs:
        if o.modifiers: bpy.context.view_layer.objects.active = o; [bpy.ops.object.modifier_apply(modifier=q.name) for q in list(o.modifiers)]
    bpy.context.view_layer.objects.active = obs[0]; bpy.ops.object.join(); return bpy.context.object
def tuft(s):
    random.seed(s); vs, fs = [], []
    for i in range(26): x, y = random.gauss(0, .13), random.gauss(0, .09); a = U(0, 6.28); h = U(.10, .34); l = U(.02, .16); w = .011; dx, dy = math.cos(a), math.sin(a); k = len(vs); vs += [(x - dy * w, y + dx * w, 0), (x + dy * w, y - dx * w, 0), (x + dx * l * .4 + dy * w * .7, y + dy * l * .4 - dx * w * .7, h * .6), (x + dx * l * .4 - dy * w * .7, y + dy * l * .4 + dx * w * .7, h * .6), (x + dx * l, y + dy * l, h)]; fs += [(k, k + 1, k + 2, k + 3), (k + 3, k + 2, k + 4)]
    return add(mk('tuft', vs, fs, False), GRASS)
def inst(name, make, x, y, z, s=1., rz=None, flip=0):
    if name not in protos: st = random.getstate(); o = make(); random.setstate(st); o.location = (0, -500, -500); protos[name] = o
    p = protos[name]; o = bpy.data.objects.new(name, p.data); S.collection.objects.link(o); o.location = (x, y, z); o.scale = (s * (-1 if flip else 1), s, s); o.rotation_euler.z = U(0, 6.28) if rz is None else rz; return o
def gy(x):
    for g in L['ground']:
        if g[0][0] <= x <= g[-1][0]:
            for a, b in zip(g, g[1:]):
                if x <= b[0]: return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
def lamp(x, y, z, e, c=(1, .42, .12), r=.25): l = bpy.data.lights.new('p', 'POINT'); l.energy = e; l.color = c; l.shadow_soft_size = r; o = bpy.data.objects.new('p', l); o.location = (x, y, z); S.collection.objects.link(o)
def sun(rot, e, c, a=.06): l = bpy.data.lights.new('s', 'SUN'); l.energy = e; l.color = c; l.angle = a; o = bpy.data.objects.new('s', l); o.rotation_euler = rot; S.collection.objects.link(o)
def torch(x, y, z, on=1): mesh_tube([(x, y, z - .5), (x, y - .05, z)], .03, BEAM, 6); add(lathe([(.03, -.05), (.07, .02), (.06, .08)], lambda v: Vector((x + v.x, y - .05 + v.y, z + v.z)), 8), IRON); lamp(x, y - .5, z + .3, 60)
def ground():
    for g in L['ground']:
        x0, x1 = g[0][0], g[-1][0]; xs = np.arange(x0, x1 + .01, .22); xs[-1] = x1; ys = [-1.25, -1.1, -.7, -.3, .2, .8, 1.6, 2.6, 4, 6, 9, 13]; vs, fs = [], []; n = len(ys)
        for x in xs:
            z = gy(min(max(x, x0), x1)); e = min(x - x0, x1 - x)
            for i, y in enumerate(ys): vs.append((x + (.12 * noise.noise(Vector((y * 1.3, x0, 0))) if e < .1 else 0), y + .10 * noise.noise(Vector((x * .8, y, 3))) * (i < 2), z + (.05 * noise.noise(Vector((x * 1.4, y * 1.4, 0))) if i > 4 else .012 * noise.noise(Vector((x * 3, y * 3, 0)))) + (-.09 if i == 0 else 0) + max(0, y - 2.4) * .05))
        m = len(xs); fs = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(m - 1) for j in range(n - 1)]; o = add(mk('top', vs, fs), ROAD if x0 > 40 else TURF); o.data.materials.append(TURF)
        for f in o.data.polygons: c = f.center; f.material_index = 1 if (abs(c.y - .5) > .9 + .5 * noise.noise(Vector((c.x, 0, 0))) and c.x < 192) else 0
        zs = [0, -.25, -.6, -1.1, -1.8, -2.6, -3.6, -4.6]; vs, k = [], len(zs)
        for x in xs:
            z = gy(min(max(x, x0), x1))
            for j, d in enumerate(zs): b = noise.noise(Vector((x * .7, d * 1.1, 5))); vs.append((x + (0 if 0 < x - x0 and x < x1 else .25 * b), -1.25 + (.0 if j == 0 else .28 * b + .1 * noise.noise(Vector((x * 2.4, d * 3, 1))) - .03 * d * 0), z + d - (.09 if j == 0 else 0)))
        fs = [(i * k + j + 1, (i + 1) * k + j + 1, (i + 1) * k + j, i * k + j) for i in range(m - 1) for j in range(k - 1)]; add(mk('cut', vs, fs), EARTH)
        for x, s in ((x0, -1), (x1, 1)): z = gy(x); vs = [(x + s * .14 * noise.noise(Vector((y * 1.7, d * 1.5, x))), y, z + d) for y in np.linspace(-1.25, 5, 12) for d in zs]; fs = [(i * k + j, (i + 1) * k + j, (i + 1) * k + j + 1, i * k + j + 1) for i in range(11) for j in range(k - 1)]; add(mk('end', vs, fs), EARTH)
        x = x0
        while x < x1 - .1: # stones and roots in the cut earth
            z = gy(x); d = U(.3, 3.2); rock(x, -1.28, z - d, U(.08, .34), STONE); 
            if R() < .5: a = U(-.5, .5); mesh_tube([(x, -1.22, z - .1), (x + a * .5, -1.36, z - U(.25, .4)), (x + a, -1.36, z - U(.5, .9)), (x + a * 1.5 + U(-.1, .1), -1.3, z - U(.9, 1.3))], lambda t: .035 * (1 - t) + .006, BARK, 5)
            x += U(.35, .8)
def verge(a, b):
    x = a
    while x < b:
        z = gy(x)
        if z is not None:
            k = 1 if x < 60 else .55 if x < 128 else .3
            for y in (U(-1.25, -1.0), U(-1.2, -.95), U(1.3, 2.2), U(2, 3.4), U(3, 6)):
                if R() < .75 * k: inst('tuft%d' % (i := random.randrange(5)), lambda i=i: tuft(i), x + U(-.1, .1), y, z - .03 + max(0, y - 2.4) * .05, U(.7, 1.5) * (1 if y > 0 else .7))
            if R() < .10: rock(x, U(1.4, 3), z, U(.08, .3))
        x += .16
def ivy(x, y, z0, h, w, n=420): 
    vs, fs = [], []
    for i in range(n): t = R() ** 1.4; px = x + random.gauss(0, w * (1 - t * .6)) + .25 * math.sin(t * 7 + x); pz = z0 + t * h * U(.7, 1); a = U(0, 6.28); r0 = U(.05, .10); k = len(vs); vs += [(px + math.cos(a + q) * r0, y - U(.02, .12), pz + math.sin(a + q) * r0) for q in (0, 1.57, 3.14, 4.71)]; fs.append((k, k + 1, k + 2, k + 3))
    add(mk('ivy', vs, fs, False), LEAF)
def house(x0, x1, y, top, burnt=0, seed=0, floor=0.): # the gable looks at us; its two slopes are the ones the hero walks on
    random.seed(seed); xm = (x0 + x1) / 2; z0 = gy(xm); a, b = x0 + .45, x1 - .45; D0, D1 = .75, 5.2; W = PLASTER
    add(mk('gable', [(a, D0, z0), (b, D0, z0), (b, D0, y - .1), (xm, D0, top - .25), (a, D0, y - .1), (a, D1, z0), (b, D1, z0), (b, D1, y - .1), (xm, D1, top - .25), (a, D1, y - .1)], [(0, 1, 2, 3, 4), (1, 6, 7, 2), (5, 0, 4, 9), (6, 5, 9, 8, 7)], False), W)
    box(a - .08, b + .08, D0 - .14, D0 + .1, z0 - .1, z0 + .5, WALL)
    bm = lambda p, q, w=.17: plank((p[0], D0 - .05, p[1]), (q[0], D0 - .05, q[1]), .14, w, BEAM); mid = z0 + (y - z0) * .52 if y - z0 > 3 else z0 + (y - z0) * .8
    for x in np.linspace(a, b, max(4, int((b - a) / 1.25) + 1)): bm((x, z0), (x, y - .05 + (top - y) * (1 - abs(x - xm) / (b - xm)) * .82))
    for z in (z0 + .5, mid, y - .05): bm((a, z), (b, z), .2)
    q = (y + top) / 2; h = (b - xm) * .5; bm((xm - h, q), (xm + h, q)); xs = np.linspace(a, b, max(4, int((b - a) / 1.25) + 1)); [bm((xs[i], z0 + .5), (xs[i + 1], mid), .12) if i % 2 else bm((xs[i + 1], z0 + .5), (xs[i], mid), .12) for i in (0, len(xs) - 2)]; [bm((xs[i], mid), (xs[i + 1], y - .05), .12) for i in range(0, len(xs) - 1, 2)]
    i = len(xs) // 2; dx = (xs[i - 1] + xs[i]) / 2; box(dx - .5, dx + .5, D0 - .1, D0, z0, z0 + 2.05, BEAM); [box(dx - .45 + k * .23, dx - .45 + k * .23 + .21, D0 - .16, D0 - .08, z0 + .05, z0 + 1.95, WOOD, j=.008) for k in range(4)]; [box(dx - .45, dx + .45, D0 - .19, D0 - .15, z0 + v, z0 + v + .07, IRON) for v in (.45, 1.5)]
    wins = [(xs[0] + xs[1]) / 2, (xs[-1] + xs[-2]) / 2] if y - z0 < 3.3 else [(xs[k] + xs[k + 1]) / 2 for k in range(len(xs) - 1)]
    for k, wx in enumerate(wins): z = (mid + y) / 2 - .05 if y - z0 > 3 else z0 + 1.45; box(wx - .27, wx + .27, D0 - .03, D0 - .005, z - .33, z + .33, WINDOW if burnt or R() < .6 else CHAR); [box(wx + o - .025, wx + o + .025, D0 - .07, D0, z - .35, z + .35, BEAM) for o in (-.27, 0, .27)]; [box(wx - .3, wx + .3, D0 - .07, D0, z + o - .03, z + o + .03, BEAM) for o in (-.35, 0, .35)]; box(wx + .3, wx + .56, D0 - .1, D0 - .05, z - .34, z + .34, WOOD, j=.02)
    box(xm - .22, xm + .22, D0 - .03, D0, q + .15, q + .6, WINDOW if burnt else CHAR)
    for s, e in ((x0, 1), (x1, -1)): # roof: layers of straw, the edge towards us
        d = Vector((xm - s, 0, top - y)); l = d.length; d.normalize(); n = Vector((-d.z * e, 0, abs(d.x))); vs, fs = [], []; N = 34; ys = [-.35, -.1, .5, 1.5, 3, 5.6]
        for i in range(N + 1):
            t = i / N * l; p = Vector((s, 0, y)) + d * t
            for j, yy in enumerate(ys): w = .05 * noise.noise(Vector((t * 4, yy * 2, seed))) + (.035 if (i % 4 == 0) else 0) * (j > 0); vs.append(p + Vector((0, yy + .05 * noise.noise(Vector((t * 5, seed, 0))), 0)) + n * (w * (.3 if j < 3 else 1) - .02))
            for j, yy in enumerate(ys): vs.append(p + Vector((0, yy + (.12 if j == 0 else 0), 0)) - n * (.34 + .05 * noise.noise(Vector((t * 6, yy, seed + 5)))))
        w = len(ys); r = 2 * w
        for i in range(N): fs += [(i * r + j, (i + 1) * r + j, (i + 1) * r + j + 1, i * r + j + 1) for j in range(w - 1)] + [(i * r + w + j + 1, (i + 1) * r + w + j + 1, (i + 1) * r + w + j, i * r + w + j) for j in range(w - 1)] + [(i * r + w, (i + 1) * r + w, (i + 1) * r, i * r)]
        fs += [tuple([j for j in range(w)] + [w + j for j in range(w - 1, -1, -1)]), tuple([N * r + w + j for j in range(w)] + [N * r + j for j in range(w - 1, -1, -1)])]; o = add(mk('roof', vs, fs), THATCH); o.data.materials.append(BURNT)
        if burnt:
            for f in o.data.polygons: v = noise.noise(f.center * .9 + Vector((seed, 0, 0))); f.material_index = 1 if v > .08 else 0
        for i in range(70): t = U(0, l); p = Vector((s, U(-.4, -.3), y)) + d * t - n * U(.05, .3); mesh_tube([p, p + Vector((U(-.05, .05), U(-.06, 0), -U(.08, .22)))], .009, THATCH, 3)
        plank(Vector((s, -.28, y)) - n * .42 - d * .15, Vector((xm, -.28, top)) - n * .42 + d * .1, .12, .13, BEAM)
    for s in (-1, 1): plank((xm, -.32, top - .1), (xm + s * .42, -.32, top + .42), .06, .1, BEAM)
def posts(x0, x1, z, m=WOOD, roof=0):
    zb = gy((x0 + x1) / 2)
    for x in np.arange(x0, x1 - .01, .24): box(x + .01, min(x1, x + .23), -.55, 1.15, z - .07, z, m, j=.012)
    for y in (-.42, .95):
        plank((x0 - .1, y, z - .16), (x1 + .1, y, z - .16), .12, .16, BEAM)
        for x in np.linspace(x0 + .15, x1 - .15, max(2, int((x1 - x0) / 1.6) + 1)): mesh_tube([(x, y, zb - .1), (x + U(-.03, .03), y, z - .1)], .075, BEAM, 7); plank((x, y - .03, z - .75), (x + .5 * (1 if x < (x0 + x1) / 2 else -1), y - .03, z - .18), .07, .09, BEAM)
    plank((x0 + .15, -.5, zb + .3), (x1 - .15, -.5, z - .4), .07, .1, BEAM)
def barrel(x, y, z, s=1.): add(lathe([(.0, 0), (.24 * s, 0), (.30 * s, .2 * s), (.32 * s, .42 * s), (.30 * s, .64 * s), (.24 * s, .84 * s), (.22 * s, .84 * s), (.21 * s, .79 * s), (0, .79 * s)], lambda v: Vector((x + v.x, y + v.y, z + v.z)), 16), WOOD); [add(lathe([(.305 * s, h * s), (.325 * s, (h + .03) * s), (.305 * s, (h + .06) * s)], lambda v: Vector((x + v.x, y + v.y, z + v.z)), 16), IRON) for h in (.14, .62)]
def crate(x, y, z, s=.7, r=0): 
    o = [box(x - s / 2, x + s / 2, y, y + s, z, z + s, WOOD)] + [box(x - s / 2 - .02, x + s / 2 + .02, y - .03, y + .03, z + k * s - (.0 if k else -.0), z + k * s + .09, BEAM) for k in (0, .87)] + [box(x + k * s - .05, x + k * s + .05, y - .035, y + .02, z, z + s, BEAM) for k in (-.44, .44)]; plank((x - s * .4, y - .03, z + .1), (x + s * .4, y - .03, z + s - .1), .03, .08, BEAM)
def fence(x0, x1, y=1.5):
    x = x0
    while x < x1: z = gy(x); mesh_tube([(x, y, z - .1), (x + U(-.08, .08), y, z + U(.8, 1.1))], .05, BEAM, 6); x2 = x + 1.3; [plank((x, y - .06, z + h + U(-.05, .05)), (min(x2, x1), y - .06, (gy(min(x2, x1)) or z) + h + U(-.08, .08)), .035, .1, WOOD) for h in (.4, .75) if R() < .85]; x = x2
def stakes(x, z, d=1, n=5, y=.9): [mesh_tube([(x + i * .22, y + (i % 2) * .15, z - .1), (x + i * .22 - d * .55, y - .25 + (i % 2) * .15, z + 1.05)], lambda t: .055 * (1 - t ** 5) + .003, BEAM, 6) for i in range(n)]
def skullpole(x, y=1.2): z = gy(x); mesh_tube([(x, y, z - .1), (x + .05, y, z + 2.0)], .045, BEAM, 6); o = rock(x + .05, y - .02, z + 2.1, .15, BONE, .95, 3); [box(x + .05 + k - .025, x + .05 + k + .025, y - .22, y - .1, z + 2.09, z + 2.14, CHAR) for k in (-.05, .05)]; mesh_tube([(x - .3, y - .03, z + 1.62), (x + .4, y - .03, z + 1.7)], .025, BEAM, 5); [mesh_tube([(x - .2 + i * .22, y - .05, z + 1.64), (x - .2 + i * .22 + U(-.03, .03), y - .06, z + 1.2 + U(-.1, .1))], .012, ROPE, 4) for i in range(3)]
def cloth(x0, x1, z0, z1, y, m, wav=.08, tear=1, s=0):
    vs, fs, n, k = [], [], 9, 16
    for j in range(k + 1):
        for i in range(n + 1): u, v = i / n, j / k; cut = tear * v ** 6 * .3 * (1 + noise.noise(Vector((i * 1.7, s, 0)))); vs.append((x0 + (x1 - x0) * u + .02 * math.sin(v * 7), y + wav * math.sin(u * 7 + v * 3 + s) * (.3 + v), z1 + (z0 - z1) * max(0, v - cut)))
    fs = [(j * (n + 1) + i, (j + 1) * (n + 1) + i, (j + 1) * (n + 1) + i + 1, j * (n + 1) + i + 1) for j in range(k) for i in range(n)]; return add(mk('cl', vs, fs), m)
def crest(x, z, y, s, m): [box(x - s * .07, x + s * .07, y - .01, y + .01, z - s * .6, z + s * .5, m), box(x - s * .38, x + s * .38, y - .012, y + .01, z + s * .05, z + s * .19, m)]
def merlons(x0, x1, z, y0=-.55, y1=.0, m=WALL, st=1.15): [box(x, min(x + .68, x1), y0, y1, z, z + .75, m, j=.015) for x in np.arange(x0, x1 - .3, st)]
def tower(x, r, z0, z1, y=3.2):
    add(lathe([(r * 1.12, z0), (r * 1.05, z0 + .8), (r, z0 + 1.4), (r, z1 - 1.1), (r * 1.16, z1 - .6), (r * 1.16, z1), (r * .9, z1), (r * .9, z1 - .2), (0, z1 - .2)], lambda v: Vector((x + v.x, y + v.y, v.z)), 28), WALL)
    for i in range(9): a = i / 9 * 6.283; o = box(-.28, .28, -.14, .14, 0, .62, WALL, j=.01); o.matrix_world = Matrix.Translation((x + math.cos(a) * r * 1.03, y + math.sin(a) * r * 1.03, z1)) @ Matrix.Rotation(a + 1.57, 4, 'Z')
    for z in np.arange(z0 + 3, z1 - 1.5, 2.6): box(x - .09, x + .09, y - r - .03, y - r + .1, z - .45, z + .45, WINDOW if R() < .7 else CHAR)
def shrine(x):
    z = gy(x); [box(x - w, x + w, .55 - w * .3, 1.35 + w * .3, z + a, z + b, STONE, j=.02) for w, a, b in ((.75, -.1, .16), (.55, .16, .34))]; add(lathe([(.20, .34), (.16, .5), (.13, 1.3), (.2, 1.42), (.24, 1.5), (0, 1.5)], lambda v: Vector((x + v.x, .95 + v.y, z + v.z)), 8), STONE); [mesh_tube([(x + math.cos(a) * .2, .95 + math.sin(a) * .2, z + 1.5), (x + math.cos(a) * .21, .95 + math.sin(a) * .21, z + 1.95)], .025, IRON, 5) for a in (.78, 2.35, 3.93, 5.5)]; add(lathe([(.30, 1.95), (.2, 2.1), (.04, 2.3), (.03, 2.5), (0, 2.5)], lambda v: Vector((x + v.x, .95 + v.y, z + v.z)), 4), IRON); [mesh_tube([(x + a, .5, z + .34), (x + a, .5, z + .34 + h)], .03, BONE, 6) for a, h in ((-.4, .16), (-.3, .1), (.36, .13), (.45, .08))]
def scene(a, b): # everything between a and b metres
    near = lambda x, m=4: a - m < x < b + m
    ground()
    random.seed(1); verge(max(a - 1, -3), b + 1); random.seed(5)
    trees = [(x, U(3.4, 11), random.choice(['oak', 'tall', 'dead', 'tall', 'oak']), U(.8, 1.35), random.randrange(3)) for x in np.arange(-6, 62, 1.15)] + [(x, U(8, 14), random.choice(['dead', 'dead', 'tall']), U(.7, 1.1), random.randrange(3)) for x in np.arange(63, 134, 3.4)] + [(x, U(9, 13), 'dead', U(.8, 1.1), random.randrange(3)) for x in np.arange(136, 158, 2.6)]
    for x, y, k, s, i in trees:
        if near(x, 6) and gy(x + .9) is not None and gy(x - .9) is not None: inst(f'{k}{i}', lambda k=k, i=i: tree(k, i + 3), x, y, (gy(min(max(x, -3), 216)) or 0) - .05 + max(0, y - 2.4) * .05, s)
    for p in L['plats']:
        x0, y0, x1, y1, k = p
        if not near((x0 + x1) / 2, 6): continue
        random.seed(int(x0 * 10))
        if k == 'trunk': mesh_tube([(x0 - .5, .3, y0 - .42), (x0 + .4, .28, y0 - .4), ((x0 + x1) / 2, .3, (y0 + y1) / 2 - .4), (x1 + .5, .4, y1 - .38)], lambda t: .44 - .07 * t + .02 * math.sin(t * 30), BARK, 14); [mesh_tube([(x0 - .3, .3, y0 - .4), (x0 - .9 + U(-.2, .2), .3 + math.cos(q) * .5, y0 - .4 + math.sin(q) * .5), (x0 - 1.1, .3 + math.cos(q) * .9, y0 - .4 + math.sin(q) * U(.7, 1.))], lambda t: .11 * (1 - t) + .01, BARK, 6) for q in np.arange(0, 6.2, .7)]; mesh_tube([(x1 - 1, .3, y1 - .1), (x1 - .5, .2, y1 + .5), (x1 - .1, .1, y1 + 1.2)], lambda t: .1 * (1 - t) + .01, BARK, 6)
        elif k == 'rock': [rock((x0 + x1) / 2 + d, .35, gy(x0) + h, r, STONE, sq, sd) for d, h, r, sq, sd in ((0, .45, 1.0, .9, 4), (-.75, .2, .55, .8, 9), (.8, .15, .5, .8, 2))]; box(x0, x1, -.55, 1.1, y0 - .5, y0, STONE, j=.06)
        elif k == 'stand': inst('stand', lambda: tree('oak', 21), 38.6, 1.9, gy(38.6), 1.45, .4); posts(x0, x1, y0); [mesh_tube([(x0 + .35 + d, -.6, gy(x0)), (x0 + .35 + d, -.6, y0 + .1)], .03, WOOD, 5) for d in (0, .42)]; [mesh_tube([(x0 + .33, -.62, z), (x0 + .8, -.62, z)], .024, WOOD, 5) for z in np.arange(gy(x0) + .3, y0, .34)]; [mesh_tube([(x, 1.0, y0), (x, 1.0, y0 + .95)], .04, WOOD, 5) for x in np.linspace(x0 + .1, x1 - .1, 5)]; mesh_tube([(x0, 1., y0 + .9), (x1, 1., y0 + .88)], .035, WOOD, 5); skullpole(35.9)
        elif k == 'hay': add(lathe([(.0, 0), (1.15, 0), (1.2, .5), (1.05, 1.0), (.75, 1.42), (.3, y0 - .02), (0, y0)], lambda v: Vector(((x0 + x1) / 2 + v.x * 1.05, .3 + v.y * .8, v.z)), 26), THATCH); [mesh_tube([(q := (x0 + x1) / 2 + math.cos(t) * r, .3 - abs(math.sin(t)) * r * .8, h), (q + U(-.1, .1), .25 - abs(math.sin(t)) * r * .9, h - U(.1, .3))], .008, THATCH, 3) for t, r, h in [(U(0, 6.28), U(1., 1.2), U(.15, 1.)) for _ in range(150)]]
        elif k == 'crates': crate(x0 + .42, -.2, 0, .75); crate(x0 + 1.2, -.15, 0, .74); crate(x0 + .8, -.2, .75, .75); barrel(x1 + .35, .1, 0)
        elif k == 'bridge':
            for x in np.arange(x0, x1 - .05, .27): box(x + .012, x + .255, -1.0, 1.1, y0 - .09, y0, WOOD, j=.015)
            for y in (-.85, .95): plank((x0 - .1, y, y0 - .2), (x1 + (.35 if x1 < 152 else 0), y, y0 - .2 - (.0 if x1 >= 152 else .03)), .16, .2, BEAM)
            for x in ((x0 + x1) / 2 - .9, (x0 + x1) / 2 + .9): [mesh_tube([(x, y, -5), (x, y, y0 - .1)], .13, BEAM, 8) for y in (-.85, .95)]; plank((x, -.98, y0 - 2.4), (x + .9, -.98, y0 - .3), .08, .14, BEAM)
            for x in np.arange(x0 + .1, x1, 1.25): mesh_tube([(x, 1.0, y0), (x + U(-.05, .05), 1.0, y0 + .95)], .05, BEAM, 6)
            mesh_tube([(x0, 1.0, y0 + .85), ((x0 + x1) / 2, 1.0, y0 + .74), (x1, 1.0, y0 + .84)], .024, ROPE, 5)
        elif k == 'scaffold': posts(x0, x1, y0)
    for (i, (x0, x1, y, t, bt)) in enumerate([(69.7, 78.3, 3.1, 5.6, 1), (80.7, 88.5, 3.6, 5.9, 1), (96.4, 106.6, 3.9, 6.8, 1)]):
        if near((x0 + x1) / 2, 8): house(x0, x1, y, t, bt, 7 + i * 5)
    random.seed(21)
    for x, y, h in ((65.5, 7, 3), (91.8, 6.4, 3.4), (111, 7, 3.2), (118.6, 6.5, 2.8), (125, 7.5, 3.4)): # burnt frames behind
        if near(x, 5): z = gy(x); [mesh_tube([(x + d, y + e, z - .2), (x + d + U(-.2, .2), y + e, z + h * U(.6, 1.2))], .11, CHAR, 7) for d in (-2, -.7, .7, 2) for e in (0, 2.4)]; [plank((x - 2.2, y - .1, z + h * f), (x + 2.2, y - .1, z + h * f + U(-.4, .4)), .12, .16, CHAR) for f in (.5, .85)]; plank((x - 2, y, z + h * .8), (x, y, z + h * 1.5), .12, .16, CHAR); plank((x + 2, y, z + h * .7), (x, y, z + h * 1.5), .12, .16, CHAR); lamp(x, y + .5, z + 1.2, 120); [box(x + U(-2, 2), x + U(-2, 2) + .5, y - .6, y, z, z + U(.1, .3), CHAR, U(-.4, .4), .05) for _ in range(6)]
    for s in L['shrines']:
        if near(s['x']): shrine(s['x']); lamp(s['x'], .3, s['y'] + 1.75, 26, (.45, .7, 1))
    for f in ((19, 23.5), (47.5, 52), (59, 61.6), (113.5, 116), (120, 127)):
        if near(sum(f) / 2, 6): fence(*f)
    for x in (8.6, 27.5, 48.4, 57.4, 130.6): near(x) and skullpole(x)
    for x, d in ((55.8, 1), (59.9, 1), (124.6, 1), (133, 1), (157.4, 1), (175.6, 1), (188, -1)): near(x) and stakes(x, gy(x), d)
    for x, y in ((67.2, 1.8), (79.8, 1.9), (90.0, 1.4), (107.4, 1.5), (112.9, 1.7), (113.5, 1.3), (155.6, 1.6), (174.2, 1.5), (174.9, 1.8), (191, 1.7), (197.5, 2)): near(x) and barrel(x, y, gy(x))
    for x, y, r in ((5, 2, .5), (11, 2.6, .7), (25, 2.2, .8), (44.5, 2, .7), (62, 2.6, .5), (135, 1.9, .7), (137.6, -.9, .3), (153, 2.4, .6)): near(x) and rock(x, y, gy(x) + r * .2, r)
    if near(48, 6): # a dead lord's gallows at the crossroads
        z = gy(49.8); mesh_tube([(49.8, 2.2, z - .2), (49.8, 2.2, z + 3.6)], .1, BEAM, 7); plank((49.6, 2.2, z + 3.5), (51.8, 2.2, z + 3.5), .14, .17, BEAM); plank((49.8, 2.2, z + 2.7), (50.6, 2.2, z + 3.45), .1, .12, BEAM); mesh_tube([(51.4, 2.2, z + 3.4), (51.4, 2.2, z + 2.6)], .018, ROPE, 4); [mesh_tube([(51.4 + math.cos(t) * .28, 2.2 + math.sin(t) * .28, z + 1.0), (51.4 + math.cos(t) * .32, 2.2 + math.sin(t) * .32, z + 1.9), (51.4 + math.cos(t) * .05, 2.2 + math.sin(t) * .05, z + 2.6)], .02, IRON, 4) for t in np.arange(0, 6.2, .7)]; [add(lathe([(r, h), (r + .03, h + .03), (r, h + .06)], lambda v: Vector((51.4 + v.x, 2.2 + v.y, z + v.z)), 14), IRON) for r, h in ((.29, 1.0), (.32, 1.7))]; rock(51.4, 2.2, z + 1.5, .13, BONE, 1, 3); [mesh_tube([(51.3 + i * .07, 2.15, z + 1.1), (51.32 + i * .06, 2.15, z + 1.4)], .02, BONE, 4) for i in range(3)]
    if near(93, 6): # the market well
        z = 0; add(lathe([(.75, 0), (.75, .8), (.58, .8), (.58, .2), (0, .2)], lambda v: Vector((93 + v.x, 2.9 + v.y, v.z)), 18), WALL); [mesh_tube([(93 + s * .68, 2.9, .6), (93 + s * .68, 2.9, 2.2)], .06, BEAM, 6) for s in (-1, 1)]; [plank((93, 2.9 + o, 2.75), (93 + s, 2.9 + o, 2.1), .5, .06, THATCH) for s in (-1, 1) for o in (-.25, .25)]; mesh_tube([(92.3, 2.9, 1.9), (93.7, 2.9, 1.9)], .05, WOOD, 6)
    if near(145, 10): add(mk('w', [(131, -3, -2.6), (160, -3, -2.6), (160, 16, -2.6), (131, 16, -2.6)], [(0, 1, 2, 3)]), WATER); [rock(x, U(-.5, 3), -2.6, U(.3, .7)) for x in np.arange(140, 152, 1.3)]
    if near(31, 5): add(mk('w', [(29, -3, -2.2), (33, -3, -2.2), (33, 9, -2.2), (29, 9, -2.2)], [(0, 1, 2, 3)]), WATER)
    if near(172, 40): # the red keep
        Z = 1.2
        for x0, x1, y, h, m in ((153, 166, 5.5, 6.4, WALLD), (172, 192, 5.2, 6.2, WALLD)): box(x0, x1, y, y + .8, Z - .3, Z + h, m); merlons(x0, x1, Z + h, y - .05, y + .5, WALLD)
        box(166, 172, .55, 3.6, Z - .2, 7.4, WALL); box(166, 172, -.62, .55, 4.62, 7.4, WALL); [box(x, x + .5, -.85, -.55, 4.3, 4.75, WALL, j=.02) for x in np.arange(166.1, 171.6, .9)]; box(165.8, 172.2, -.95, -.5, 6.95, 7.38, WALL); merlons(166, 172, 7.4, 1.3, 1.9)
        for x in (166.15, 171.85): box(x - .42, x + .42, .2, 1.4, Z - .1, 7.38, WALL)
        a0 = [(166.75 + .0, .5), (171.25, .5)]; box(166.9, 171.1, .3, .56, Z, 4.5, CHAR); box(168.35, 168.85, .15, .5, Z, 4.6, WALLD)
        tower(164.0, 1.7, Z - .2, 10.6, 5.2); tower(174.4, 1.9, Z - .2, 11.4, 4.6)
        for x in (167.3, 170.7): cloth(x - .42, x + .42, 4.75, 6.9, -1.0, REDC, .05, 1, x); crest(x, 5.95, -1.12, .55, M('gold', '#6b5426', '#a98a45', metal=.4, rough=.5))
        torch(164.6, .5, 3.4); torch(173.4, .6, 3.6); torch(166.4, -.7, 3.7); torch(171.6, -.7, 3.7)
        wx, wz = 169.4, 7.4; mesh_tube([(wx - .45, 1.05, wz), (wx - .45, 1.05, wz + .95)], .06, BEAM, 6); mesh_tube([(wx + .45, 1.05, wz), (wx + .45, 1.05, wz + .95)], .06, BEAM, 6); mesh_tube([(wx - .6, 1.05, wz + .75), (wx + .6, 1.05, wz + .75)], .11, WOOD, 9); [mesh_tube([(wx, 1.0 + math.cos(q) * .02, wz + .75), (wx + math.cos(q) * .62, .85, wz + .75 + math.sin(q) * .62)], .028, WOOD, 5) for q in np.arange(.3, 6.2, 1.047)]
        for x in (154.6, 159.2, 178.6, 183.2, 187.8): y = 5.2 if x > 170 else 5.5; box(x - .42, x + .42, y - .7, y, Z - .3, Z + 3.4, WALLD); add(mk('sl', [(x - .42, y - .7, Z + 3.4), (x + .42, y - .7, Z + 3.4), (x + .42, y, Z + 4.4), (x - .42, y, Z + 4.4), (x - .42, y, Z + 3.4), (x + .42, y, Z + 3.4)], [(0, 1, 2, 3), (0, 3, 4), (1, 5, 2)], False), WALLD)
        for x, y, h, w in ((156.8, 5.4, 4.5, .7), (161.5, 5.4, 3, .5), (180.7, 5.1, 5, .8), (189.4, 5.1, 3.6, .6), (172.9, 2.6, 4, .4), (166.1, .15, 3, .25)): ivy(x, y, Z, h, w)
        for x in (180.9, 185.6): cloth(x - .5, x + .5, Z + 2.6, Z + 5.4, 5.05, REDC, .06, 1, x); crest(x, Z + 4.2, 4.9, .7, mats['gold'])
        for x in (177, 184): z = Z; [mesh_tube([(x + s * 1.2, 2.6, z), (x + s * .1, 2.6, z + 2.1)], .05, WOOD, 6) for s in (-1, 1)]; add(mk('tent', [(x - 1.5, 2.3, z), (x, 2.3, z + 2.2), (x + 1.5, 2.3, z), (x - 1.5, 4.4, z), (x, 4.4, z + 2.2), (x + 1.5, 4.4, z)], [(0, 1, 4, 3), (1, 2, 5, 4), (3, 4, 5)], False), REDC)
        z = 2; box(192.5, 215, 3.6, 4.2, z - .3, z + 7.2, WALLD); box(194, 216, -1.2, 3.7, z - .14, z - .02, WALLD) # the hall of the captain
        for x in np.arange(195, 215, 3.3): add(lathe([(.5, z), (.5, z + .3), (.36, z + .5), (.33, z + 5.2), (.5, z + 5.6), (.62, z + 6.0), (0, z + 6)], lambda v: Vector((x + v.x, 2.7 + v.y, v.z)), 12), WALL); mesh_tube([(x, 2.7, z + 5.8), (x + .7, 2.7, z + 6.9), (x + 1.65, 2.7, z + 7.35), (x + 2.6, 2.7, z + 6.9), (x + 3.3, 2.7, z + 5.8)], .22, WALL, 8)
        for i, x in enumerate(np.arange(196.65, 214, 3.3)): cloth(x - .55, x + .55, z + 2.4, z + 5.9, 3.35, REDC, .06, 1, i * 3); crest(x, z + 4.5, 3.2, .8, mats['gold'])
        [torch(x, 2.2, 3.2) for x in (196, 203, 210.4)]; [box(211.4 + i * .5, 214.6, .8, 3.4, z + i * .24, z + (i + 1) * .24, STONE) for i in range(3)]; box(212.7, 213.9, 1.7, 2.7, z + .7, z + 1.35, BEAM); box(212.7, 213.9, 2.6, 2.8, z + .7, z + 3.2, BEAM); [mesh_tube([(x, 2.7, z + 3.1), (x + s * .1, 2.7, z + 3.7)], lambda t: .06 * (1 - t) + .005, IRON, 5) for x, s in ((212.8, -1), (213.8, 1), (213.3, 0))]
    for x, z, s in L['fires']:
        if near(x, 6): lamp(x, -.6, z + .5, 75 * s, r=.35); lamp(x, 1.6, z + 1.2, 50 * s, r=.4)
def camera(cx, cz, w, h, ss=SS, px=PX, pitch=PITCH):
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; o = bpy.data.objects.new('c', c); S.collection.objects.link(o); S.camera = o; S.render.resolution_x, S.render.resolution_y = w * ss, h * ss; c.ortho_scale = max(w, h) / px; c.clip_end = 300; q = Euler((math.pi / 2 - pitch, 0, 0)); o.rotation_euler = q; o.location = Vector((cx, 0, cz)) + q.to_matrix() @ Vector((0, 0, 80))
    S.render.engine = 'CYCLES'; S.cycles.samples = SPP; S.cycles.use_denoising = True; S.cycles.max_bounces = 3; S.cycles.device = 'CPU'; S.render.threads_mode = 'FIXED'; S.render.threads = T; S.render.film_transparent = True; S.view_settings.view_transform = 'Standard'; S.render.image_settings.color_mode = 'RGBA'; S.cycles.sample_clamp_indirect = 2; S.cycles.caustics_reflective = S.cycles.caustics_refractive = False
def light(k=1.):
    sun((.75, -.55, 0), 3.1 * k, (.62, .74, 1.0)); sun((-.95, .75, 0), 1.5 * k, (1., .50, .26), .2); w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.20, .24, .36, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .8 * k
def shot(name): S.render.filepath = f'{OUT}/{name}.png'; bpy.ops.render.render(write_still=True)
os.makedirs(OUT, exist_ok=True); COS = math.cos(PITCH)
if PART.isdigit(): i = int(PART); a = i * 24; light(); scene(a, a + 24); camera(a + 12, 5 , 24 * PX, 16 * PX); shot(f'land{i}') # picture covers y from -3 to 13

def ridge(x0, x1, y, h, s, m, base=-6):
    xs = np.arange(x0, x1, .5); z = [h * (.5 + .5 * noise.noise(Vector((math.cos(x / (x1 - x0) * 6.283) * 3, math.sin(x / (x1 - x0) * 6.283) * 3, s))) + .16 * noise.noise(Vector((math.cos(x / (x1 - x0) * 6.283) * 11, math.sin(x / (x1 - x0) * 6.283) * 11, s)))) for x in xs]; vs = []
    for x, q in zip(xs, z): vs += [(x, y, base), (x, y, q), (x, y + 6, q + .6)]
    add(mk('r', vs, [(i * 3 + j, i * 3 + 3 + j, i * 3 + 4 + j, i * 3 + 1 + j) for i in range(len(xs) - 1) for j in (0, 1)]), m); return lambda x: float(np.interp(x, xs, z))
if PART == 'far0': # hills and the keep far away (36 m wide, joins up with itself)
    light(1.); f = ridge(0, 36.5, 30, 4.6, 3, TURF); [tower(x, r, f(x) - 1, f(x) + h, 31) for x, r, h in ((22, .9, 4.6), (24.2, 1.2, 6.6), (27, .8, 4))]; box(21, 27.6, 31, 32, 0, f(24) + 2.6, WALLD); merlons(21, 27.6, f(24) + 2.6, 30.9, 31.4, WALLD, .9); [inst(f'dead{i % 3}', lambda i=i: tree('dead', i % 3 + 3), x, 29.5, f(x) - .1, U(.25, .5)) for i, x in enumerate(np.arange(.8, 35.6, .8)) if not 20 < x < 28.5]; camera(18, 5, 36 * PX, 16 * PX, 1); shot('far0')
if PART == 'far1': # the edge of the wood, nearer
    light(1.); f = ridge(0, 36.5, 20, 1.6, 9, TURF); [inst(f'{k}{i % 3}', lambda i=i, k=k: tree(k, i % 3 + 3), x + U(-.3, .3), U(16, 19), f(x) - .3, U(.6, 1.1)) for i, x in enumerate(np.arange(2.6, 33.6, 1.5)) for k in (random.choice(['tall', 'dead', 'tall']),)]; camera(18, 5, 36 * PX, 16 * PX, 1); shot('far1')
