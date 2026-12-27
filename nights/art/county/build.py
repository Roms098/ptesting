# bpy script: the county of Ashwick as a small 3D model, looked at from above and rendered at pixel size.
# python build.py <folder> [samples] : writes county.png, water.png, sails*.png, wheel*.png, county.json
import bpy, sys, json, math, numpy as np
from mathutils import noise, Vector, Matrix
out = sys.argv[1]; SPP = int(sys.argv[2]) if len(sys.argv) > 2 else 48
W, H, PX = 48, 84, 12; TILT = math.radians(52); rng = np.random.default_rng(7); R = lambda a, b: a + (b - a) * rng.random()
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
lin = lambda h: [(c / 12.92 if c < .04045 else ((c + .055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))]
def curve(P, n=14):
    P = [np.array(p, float) for p in P]; P = [2 * P[0] - P[1]] + P + [2 * P[-1] - P[-2]]; q = []
    for i in range(1, len(P) - 2):
        for t in np.arange(n) / n: a, b, c, d = P[i - 1:i + 3]; q.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(q + [P[-2]])
RIVER = curve([(-5, 25), (-8, 19), (-4, 12.5), (1.5, 8), (2.5, 1), (7, -5), (7.5, -12), (10, -18), (11, -23)]); STREAM = curve([(24, -8), (19, -11), (16, -17), (13, -22)]); LAKE = (11, -28, 10.5, 7.5); ISLE = (14, -28.5, 2.6)
SITE = dict(town=(-8, -3), sickle=(-13, -25), mill=(9.6, -8.2), wood=(13, 10), camp=(17.5, 17), keep=(5.5, 27), chapel=(14, -28.5), tower=(-20, -13), stones=(19, -3), windmill=(-4.5, -17.5))
ROAD = dict(a=curve([(-13, -22.5), (-12, -18), (-9, -13), (-8, -8)]), b=curve([(-4, -3.2), (-1, -2), (2.4, -1), (6, 1), (10, 5), (13, 8.5)]), c=curve([(13, 8.5), (16, 12), (17, 15)]), d=curve([(13, 8.5), (10, 13), (8, 18), (6.4, 23)]),
            e=curve([(6, 1), (9, -3), (10.8, -6.6)]), f=curve([(-9, -13), (-14, -14), (-18.4, -14)]), g=curve([(-9, -13), (-5, -16), (0, -20), (2.4, -25)]), h=curve([(10, 5), (15, 1.5), (18, -1.6)]))
# ---- the land
S = .16; xs = np.arange(-W / 2 - 3, W / 2 + 3, S); ys = np.arange(-H / 2 - 4, H / 2 + 8, S); X, Y = np.meshgrid(xs, ys)
def fbm(f, o=5, z=0., ridge=False):
    g = np.zeros(X.shape); a = 1; t = 0
    for k in range(o):
        n = np.fromiter((noise.noise((x * f, y * f, z + k * 7.3)) for x, y in zip(X.ravel(), Y.ravel())), float, X.size).reshape(X.shape); g += a * ((1 - np.abs(n) * 2) ** 2 if ridge else n); t += a; a *= .5; f *= 2.05
    return g / t
near = lambda P: np.min([np.hypot(X - p[0], Y - p[1]) for p in P], axis=0)
sm = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
soft, big, peak = fbm(.35, 5), fbm(.09, 3, 5.), fbm(.13, 6, 11., True)
dr = np.minimum(near(RIVER) - .75 - .25 * sm(0, -15, Y), near(STREAM) - .35); lake = (np.hypot((X - LAKE[0]) / LAKE[2], (Y - LAKE[1]) / LAKE[3]) - 1 + soft * .35) * 7; dw = np.minimum(dr + soft * .5, lake)
isle = np.hypot(X - ISLE[0], Y - ISLE[1]) - ISLE[2] + soft; dw = np.where(isle < 2, np.maximum(dw, -isle * .9), dw)
road = np.min([near(p) for p in ROAD.values()], axis=0) + soft * .35
mount = np.maximum(sm(19, 30, Y + big * 9), sm(-15, -23, X + big * 6 + np.abs(Y - 9) * .22) * .8); mount = np.maximum(mount, sm(18.5, 25, X + big * 6 - np.abs(Y - 27) * .42) * .7); mount *= sm(.6, 4, dw) * sm(.4, 3.4, road) * (1 - .75 * sm(8, 3, np.hypot((X - 0) / 1.2, Y - 27)))
flat = np.ones(X.shape)
for k, r in dict(town=5.4, sickle=5, mill=2, camp=3, keep=3.6, chapel=1.6, tower=1.6, stones=2.2, windmill=1.6).items(): flat *= sm(r * .75, r * 1.35, np.hypot(X - SITE[k][0], Y - SITE[k][1]))
Z = .35 + (soft * .9 + big * 1.6) * (.25 + .75 * flat) * sm(0, 5, dw) + mount * flat * (2.2 + 8.5 * peak ** 1.35 + soft * 1.2); kz = np.hypot(X - SITE['keep'][0], Y - SITE['keep'][1]); Z += 2.6 * (1 - sm(3, 6.5, kz)); Z = np.where(np.hypot(X - SITE['town'][0], Y - SITE['town'][1]) < 6, .5 * Z + .25, Z)
mount *= 1; Z = np.maximum(Z, .16 + soft * .1 + .06); Z = np.where(dw < 1.1, -.55 + (Z + .55) * sm(-.55, 1.1, dw), Z); WATER = -.12
def zat(x, y): i = min(max((y - ys[0]) / S, 0), len(ys) - 1.01); j = min(max((x - xs[0]) / S, 0), len(xs) - 1.01); a, b = int(i), int(j); u, v = i - a, j - b; return float((Z[a, b] * (1 - v) + Z[a, b + 1] * v) * (1 - u) + (Z[a + 1, b] * (1 - v) + Z[a + 1, b + 1] * v) * u)
def grid(name, z, col, rough=.95):
    n, m = z.shape; v = np.stack([X, Y, z], -1).reshape(-1, 3); a = np.arange(n * m).reshape(n, m); f = np.stack([a[:-1, :-1], a[:-1, 1:], a[1:, 1:], a[1:, :-1]], -1).reshape(-1, 4); return mesh(name, v, f, col, rough, True)
MAT = {}
def mat(name, rough=.95, glow=0, spec=.1):
    if name in MAT: return MAT[name]
    M = bpy.data.materials.new(name); M.use_nodes = True; N = M.node_tree; b = N.nodes['Principled BSDF']; a = N.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; N.links.new(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = rough; b.inputs['Specular IOR Level'].default_value = spec
    if glow: N.links.new(a.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = glow
    MAT[name] = M; return M
def mesh(name, v, f, col, rough=.95, smooth=False, glow=0, m='land'):
    me = bpy.data.meshes.new(name); me.from_pydata(np.asarray(v).tolist(), [], [list(map(int, q)) for q in f]); at = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); c = np.ones((len(v), 4), 'f'); c[:, :3] = np.asarray(col).reshape(-1, 3); at.data.foreach_set('color', c.ravel()); me.materials.append(mat(m, rough, glow)); me.update(); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    return o
gy, gx = np.gradient(Z, S); slope = np.hypot(gx, gy); L = lambda h: np.array(lin(h)); mix = lambda a, b, t: a + (b - a) * t[..., None]
fine = fbm(1.6, 3, 21.); patch = fbm(.22, 4, 31.)
C = mix(L('4f5a2c'), L('6d6a34'), sm(-.25, .3, patch)); C = mix(C, L('343f24'), sm(.05, .4, soft)); C = mix(C, L('5d4a30'), sm(.12, .34, fine + patch * .6) * .7)
woodd = np.hypot((X - 14) / 1.25, Y - 11.5); C = mix(C, L('2f2c28'), sm(10.5, 6, woodd + soft * 4) * .95); C = mix(C, L('3a332f'), sm(6.5, 3.5, np.hypot(X - SITE['keep'][0], Y - SITE['keep'][1]) + soft * 3))
rock = sm(.55, 1.05, slope + fine * .5) * sm(.8, 2, Z); C = mix(C, mix(L('57535a'), L('3b3840'), sm(-.3, .3, fine)), rock); C = mix(C, L('b9bcc4'), sm(7.2, 8.4, Z + fine * 1.5 + soft) * sm(2.6, 1.2, slope))
C = mix(C, L('6f6146'), sm(1., .2, dw + fine * .5) * sm(2, .8, slope)); C = mix(C, L('75624a'), sm(.62, .3, road + fine * .3)); C = mix(C, L('5a4a38'), sm(.2, .05, road) * .5)
FIELD = [(-17.4, -21.5, 3.4, 2.2, .12, 0), (-18.4, -25.2, 3.6, 2.4, .05, 1), (-17.2, -29, 3.2, 2.2, -.1, 2), (-12.4, -30.6, 3.6, 2, -.06, 0), (-7.4, -27.4, 2.8, 3, .1, 1), (-7.6, -22.6, 2.6, 2.4, .2, 2), (-15.4, -5.6, 2.6, 3, .1, 1), (-14.8, -.6, 2.4, 2.4, -.12, 0), (-1.2, -10.8, 3, 2.2, .3, 2), (13.4, -9.6, 2.4, 2, .2, 1)]
for x, y, w, h, a, k in FIELD:
    u = (X - x) * math.cos(a) + (Y - y) * math.sin(a); v = -(X - x) * math.sin(a) + (Y - y) * math.cos(a); ins = (np.abs(u) < w / 1.0 * .5 * 1.15) & (np.abs(v) < h * .5 * 1.15); s = np.sin(u * (9 if k else 7)); c = [('6b4d33', '4a3424'), ('a98a45', '7d6431'), ('5f6b32', '46502a')][k]; C[ins] = mix(L(c[0]), L(c[1]), sm(-.2, .4, s))[ins]
C *= (1 + fine * .35)[..., None]; land = grid('land', Z, C.clip(0, 1))
g = np.ones(X.shape) * WATER; wc = mix(L('2f5358'), L('16323c'), sm(-.2, -2.6, dw)); water = grid('water', g + fine * .015, wc); water.data.materials.clear(); water.data.materials.append(mat('water', .25, 0, .5))
# ---- small shapes, all put into one mesh
V, F, K, GV, GF, GK = [], [], [], [], [], []
def add(v, f, c, glow=False):
    A, B, D = (GV, GF, GK) if glow else (V, F, K); n = len(A); A += [tuple(p) for p in v]; B += [[i + n for i in q] for q in f]; c = np.array(L(c) if isinstance(c, str) else c); D += [tuple(c)] * len(v)
def quadface(p, c, glow=False): add(p, [[0, 1, 2, 3]], c, glow)
def turnp(p, x, y, z, a): return (x + p[0] * math.cos(a) - p[1] * math.sin(a), y + p[0] * math.sin(a) + p[1] * math.cos(a), z + p[2])
def box(x, y, z, w, d, h, a=0, c='6d6458', top=None, glow=False):
    q = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]; v = [turnp((*p, 0), x, y, z, a) for p in q] + [turnp((*p, h), x, y, z, a) for p in q]; add(v, [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], c, glow); add(v[4:], [[0, 1, 2, 3]], top or c, glow)
def gable(x, y, z, w, d, h, a, c, over=.14):
    w += over; d += over; v = [turnp(p, x, y, z, a) for p in [(-w / 2, -d / 2, 0), (w / 2, -d / 2, 0), (w / 2, d / 2, 0), (-w / 2, d / 2, 0), (-w / 2, 0, h), (w / 2, 0, h)]]; c = L(c); k = 5
    for i in range(k): # rows of shingle
        t, u = i / k, (i + 1) / k; s = c * R(.8, 1.2)
        for A, B, P, Q in ((0, 1, 4, 5), (2, 3, 5, 4)): l = lambda a, b, t: tuple(np.array(v[a]) * (1 - t) + np.array(v[b]) * t); add([l(A, P, t), l(B, Q, t), l(B, Q, u), l(A, P, u)], [[0, 1, 2, 3]], s)
    add([v[0], v[4], v[3]], [[0, 1, 2]], '5c4a38'); add([v[1], v[2], v[5]], [[0, 1, 2]], '5c4a38')
def cone(x, y, z, r, h, c, n=8, top=0, a0=0):
    v = [(x + math.sin(a0 + i / n * 6.283) * r, y + math.cos(a0 + i / n * 6.283) * r, z) for i in range(n)] + [(x + math.sin(a0 + i / n * 6.283) * top, y + math.cos(a0 + i / n * 6.283) * top, z + h) for i in range(n)]; add(v, [[(i + 1) % n, i, i + n, (i + 1) % n + n] for i in range(n)] + [list(range(2 * n - 1, n - 1, -1))], c)
def house(x, y, a, w=1.1, d=.75, h=.5, wall=None, roof=None, lit=.6):
    w, d, h = w * 1.28, d * 1.28, h * 1.2
    z = zat(x, y) - .08; wall = wall or ['8b7d66', '7a6a55', '94866c'][rng.integers(3)]; box(x, y, z, w, d, h + .08, a, wall); gable(x, y, z + h + .08, w, d, h * 1.1, a, roof or ['7a4a30', '8a6a42', '5b5560', '6b4530'][rng.integers(4)])
    for s in (-1, 1): # posts and a window on the long sides
        for u in (-.48, 0, .48): p = turnp((u * w, s * (d / 2 + .01), 0), x, y, z, a); box(p[0], p[1], z, .07, .05, h + .08, a, '3b2a1e')
        if rng.random() < lit: p = turnp((.24 * w * s, s * (d / 2 + .02), .24), x, y, z, a); box(p[0], p[1], p[2], .15, .04, .17, a, 'ffb347', None, True)
    p = turnp((w * .3, .1, 0), x, y, z, a); box(p[0], p[1], z + h, .16, .16, h * 1.25, a, '5b5450'); return [p[0], p[1], z + h * 2.3]
def tower(x, y, r, h, c='6e6a68', roof=None, z=None, sq=False):
    z = zat(x, y) - .2 if z is None else z; n = 4 if sq else 10; a0 = .785 if sq else 0; cone(x, y, z, r * 1.08, h, c, n, r, a0); cone(x, y, z + h, r * 1.2, .22, '7b7674', n, r * 1.2, a0)
    if roof: cone(x, y, z + h + .22, r * 1.3, r * 2.3, roof, n, 0, a0)
    else:
        for i in range(8): a = i / 8 * 6.283; box(x + math.sin(a) * r * 1.1, y + math.cos(a) * r * 1.1, z + h + .2, r * .4, r * .4, .22, -a, '7b7674')
    quadface([(x - .06, y - r * 1.12, z + h * .62), (x + .06, y - r * 1.12, z + h * .62), (x + .06, y - r * 1.12, z + h * .78), (x - .06, y - r * 1.12, z + h * .78)], 'ffb347', True); return z + h
def wall(P, h=.95, t=.3, c='69655f'):
    for (x, y), (u, v) in zip(P, P[1:]):
        n = max(1, round(math.hypot(u - x, v - y) / .5)); a = math.atan2(v - y, u - x)
        for i in range(n):
            k = (i + .5) / n; X_, Y_ = x + (u - x) * k, y + (v - y) * k; l = math.hypot(u - x, v - y) / n; z = min(zat(X_, Y_), 9) - .3; box(X_, Y_, z, l * 1.04, t, h + .3, a, L(c) * R(.88, 1.1)); box(X_, Y_, z + h + .3, l * .5, t * .9, .16, a, '7b7674')
def flag(x, y, z, c, h=1.): box(x, y, z, .05, .05, h, 0, '2b221b'); quadface([(x, y, z + h), (x + .62, y - .05, z + h - .08), (x + .55, y - .02, z + h - .4), (x, y, z + h - .42)], c); 
smoke, fires = [], []
# Ashwick, a walled town
tx, ty = SITE['town']; ring = [(tx + math.sin(a) * 4.3 * (1 + .05 * math.sin(a * 3)), ty + math.cos(a) * 3.9) for a in np.linspace(0, 6.283, 13)]; gate = (3, 6)
for i in range(12):
    A, B = ring[i], ring[i + 1]; wall([A, B]) if i not in () else None
for i, p in enumerate(ring[:-1]): tower(*p, .36 if i not in gate else .46, 1.45 if i not in gate else 1.8, roof='4a3b36' if i % 2 else None)
for r, n in ((3.15, 11), (1.75, 5)):
    for i in range(n):
        a = i / n * 6.283 + r; x, y = tx + math.sin(a) * r + R(-.15, .15), ty + math.cos(a) * r * .9
        if abs(x - tx) < .5 and y < ty - .4: continue
        s = house(x, y, -a + R(-.2, .2) + (math.pi / 2 if rng.random() < .3 else 0), R(.85, 1.15), R(.6, .75), R(.42, .62)); smoke += [s] if rng.random() < .3 else []
z = zat(tx, ty); box(tx + .1, ty + .25, z, 1.5, .8, 1., 0, '8a8172'); gable(tx + .1, ty + .25, z + 1., 1.5, .8, .75, 0, '5b5560'); box(tx - .8, ty + .25, z, .6, .6, 1.9, 0, '7d7568'); cone(tx - .8, ty + .25, z + 1.9, .5, 1.3, '3d3431', 4, 0, .785); quadface([(tx - .1, ty - .17, z + .3), (tx + .25, ty - .17, z + .3), (tx + .25, ty - .17, z + .75), (tx - .1, ty - .17, z + .75)], 'ffb347', True); flag(*ring[3], 2.3, '3b5d9a'); flag(*ring[6], 2.3, '3b5d9a')
# Sickle village
sx, sy = SITE['sickle']
for x, y, a in [(-2.4, 1.2, .2), (-.6, 2, .1), (1.4, 1.5, -.3), (2.6, -.2, 1.4), (-2.9, -.8, 1.7), (-1.4, -1.6, .1), (.7, -2.1, -.1), (2.3, -2.2, .4), (-.6, .2, 1.5)]: s = house(sx + x, sy + y, a, R(.95, 1.25), R(.65, .8), .46, roof=['9a7c48', '7a4a30', '8a6a42'][rng.integers(3)]); smoke += [s] if x > .5 else []
cone(sx + .9, sy + .1, zat(sx + .9, sy + .1), .22, .2, '77716c', 8, .22)
# mill on the river with a wheel, and a windmill
mx, my = SITE['mill']; s = house(mx - .2, my, .12, 1.5, 1., .8, '9a8a70', '7a4a30', 1); smoke.append(s); house(mx + 1.6, my + .7, .4)
wx, wy = SITE['windmill']; wz = zat(wx, wy) - .1; cone(wx, wy, wz, .85, 2.4, 'a3967e', 9, .55); cone(wx, wy, wz + 2.4, .7, .75, '6b4530', 9)
# bridges
def bridge(x, y, a, l, w=.75): 
    for i in range(int(l / .22)): p = turnp(((i + .5) * .22 - l / 2, 0, 0), x, y, .12 + .2 * math.sin((i + .5) * .22 / l * math.pi), a); box(*p, .2, w, .1, a, L('6b5038') * R(.8, 1.2))
    for s in (-1, 1): p = turnp((0, s * w / 2, 0), x, y, .42, a); box(*p, l * .9, .06, .08, a, '4a3626')
bridge(2.45, -1, .3, 3); 
for i in range(9): box(2.4 + i * .28, -25 - i * .12, -.02, .24, .6, .1, -.4, L('5d4632') * R(.8, 1.2)) # jetty
# the keep of the Red Captain
kx, ky = SITE['keep']; ring = [(kx + math.sin(a) * 2.7, ky + math.cos(a) * 2.3) for a in np.linspace(.3, 6.583, 9)]; wall(ring, 1.3, .34, '625a5e')
for p in ring[:-1]: tower(*p, .48, 2.1, '645c60', '5a2c2c')
z = zat(kx, ky); box(kx, ky + .3, z - .2, 1.7, 1.4, 2.7, 0, '6a6266'); tower(kx - .8, ky + .9, .5, 4., '6a6266', '5a2c2c', z); tower(kx + .85, ky - .2, .42, 3.4, '6a6266', None, z); flag(kx + .85, ky - .2, z + 3.6, 'b3272b', 1.3); flag(*ring[4], zat(*ring[4]) + 2.6, 'b3272b'); fires += [[kx - .2, ky - 1.2, z + .1], [kx + 1.2, ky - 1.5, z]]
for u in (-.4, .1, .5): box(kx + u, ky - .42, z + 1.5, .16, .05, .3, 0, 'ff7a2a', None, True)
# orc camp
cx, cy = SITE['camp']
for a in np.linspace(0, 6.283, 34)[:-1]:
    if 3.0 < a < 3.6: continue
    x, y = cx + math.sin(a) * 2.5, cy + math.cos(a) * 2.1; cone(x, y, zat(x, y) - .1, .13, R(.7, 1.05), '3f2e22', 5, .02)
for x, y in [(-1.2, .7), (.2, 1.2), (1.3, .3), (-1.3, -.7)]: cone(cx + x, cy + y, zat(cx + x, cy + y), .62, .95, ['6a5240', '5a4034', '73604a'][rng.integers(3)], 7, .06)
fires.append([cx + .2, cy - .4, zat(cx, cy)]); box(cx + 1.4, cy - 1, zat(cx + 1.4, cy - 1), .1, .1, 1.5, 0, '2b221b'); cone(cx + 1.4, cy - 1, zat(cx + 1.4, cy - 1) + 1.4, .16, .2, 'c9c0a8', 6, .12)
# chapel on the island, watch tower, old stones, graves
ix, iy = SITE['chapel']; z = zat(ix, iy); box(ix, iy, z - .1, 1.5, .95, 1.05, .1, '8d8880'); gable(ix, iy, z + .95, 1.5, .95, .8, .1, '5b5560'); box(ix - .95, iy, z - .1, .62, .62, 2.1, .1, '8d8880'); cone(ix - .95, iy, z + 2., .52, 1.2, '5b5560', 4, 0, .885); box(ix + .2, iy - .49, z + .3, .16, .04, .4, .1, 'ffb347', None, True)
ux, uy = SITE['tower']; tower(ux, uy, .6, 2.6); flag(ux, uy, zat(ux, uy) + 2.6, '3b5d9a', 1.1); house(ux + 1.4, uy - .5, .3)
qx, qy = SITE['stones']
for i in range(9): a = i / 9 * 6.283; box(qx + math.sin(a) * 1.5, qy + math.cos(a) * 1.3, zat(qx, qy) - .1, .3, .2, R(.5, 1.2), -a + R(-.2, .2), L('77757a') * R(.8, 1.1))
for i in range(12): x, y = tx - 7 + (i % 4) * .5, ty + 4.4 + (i // 4) * .55; box(x, y, zat(x, y), .16, .08, .32, 0, '7d7b78')
# ---- woods
def clear(x, y, r=.75): i, j = int((y - ys[0]) / S), int((x - xs[0]) / S); return road[i, j] > r and dw[i, j] > .5 and all(math.hypot(x - SITE[k][0], y - SITE[k][1]) > q for k, q in dict(town=5.2, sickle=4, mill=2.3, camp=3, keep=4.6, chapel=1.2, tower=2.2, stones=2.3, windmill=1.3).items()) and all(abs((x - f[0]) * math.cos(f[4]) + (y - f[1]) * math.sin(f[4])) > f[2] * .62 or abs(-(x - f[0]) * math.sin(f[4]) + (y - f[1]) * math.cos(f[4])) > f[3] * .62 for f in FIELD), slope[i, j], Z[i, j]
ico = bpy.data.meshes.new('i'); import bmesh; bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1); IV = np.array([v.co[:] for v in bm.verts]); IF = [[v.index for v in f.verts] for f in bm.faces]
def leafy(x, y, z, s, c):
    cone(x, y, z - .1, .09 * s, .7 * s, '3a2b20', 5, .06 * s)
    for i in range(7): a, r = i * 2.4, .1 if i == 0 else .34; q = IV * s * R(.24, .36) * (1 + (rng.random((len(IV), 1)) - .5) * .35); add(q + [x + math.sin(a) * r * s, y + math.cos(a) * r * s, z + s * (1.18 if i == 0 else R(.65, 1.))], IF, L(c) * R(.72, 1.3))
def pine(x, y, z, s, c):
    cone(x, y, z - .1, .06 * s, .4 * s, '32261d', 5, .05)
    for i in range(4): cone(x + R(-.02, .02), y, z + s * (.2 + i * .3), s * (.42 - i * .09), s * .5, L(c) * R(.75, 1.2), 7, .02, R(0, 1))
def dead(x, y, z, s, c='2a2321'):
    cone(x, y, z - .1, .09 * s, 1.15 * s, c, 5, .025)
    for i in range(5): a = R(0, 6.28); h = R(.4, .95) * s; l = R(.3, .55) * s; p = np.array([x, y, z + h]); q = p + [math.sin(a) * l, math.cos(a) * l, l * R(.5, 1)]; w = .035; add([p + [w, 0, 0], p - [w, 0, 0], p + [0, 0, w * 1.5], q], [[0, 1, 3], [1, 2, 3], [2, 0, 3]], c)
trees = 0
def plant(n, at, kind, size, col, maxs=.8, gap=.75):
    global trees; P = []
    for _ in range(n):
        x, y = at()
        if abs(x) > W / 2 + 1 or abs(y) > H / 2 + 2: continue
        k = clear(x, y)
        if not k[0] or k[1] > maxs or k[2] > 5.5 or any(abs(x - a) < gap and abs(y - b) < gap and math.hypot(x - a, y - b) < gap for a, b in P): continue
        P.append((x, y)); kind(x, y, zat(x, y), R(*size), col[rng.integers(len(col))]); trees += 1
G = lambda x, y, r, q=.8: lambda: (rng.normal(x, r), rng.normal(y, r * q))
plant(900, lambda: (14 + 9 * math.sqrt(R(0, 1)) * math.sin(q := R(0, 6.28)) , 11 + 6.6 * math.sqrt(R(0, 1)) * math.cos(q)), dead, (1.1, 1.9), ['2a2321', '352b27', '231d1d'], gap=.62); plant(160, G(14, 11, 5), pine, (1.1, 1.7), ['252b22', '2d2f24'])
plant(700, lambda: (R(-24, 24), R(14, 27)), pine, (1.1, 1.8), ['2c3d2a', '34452c', '273628'], 1.3, .62); plant(600, lambda: (R(-24, -12), R(-2, 24)), pine, (1.1, 1.8), ['2c3d2a', '34452c', '273628'], 1.3, .62)
for x, y, r in [(-19, -34, 3), (-5, -35, 3.5), (3, -13, 1.9), (-19, -8.5, 1.7), (20, -18, 3), (-2, 5, 1.8), (-8, 8, 2.6), (12, -2, 1.7), (22, -34, 2.5), (-22, -20, 1.6), (1, -31, 1.8), (-13, 4, 1.6)]: plant(130, G(x, y, r), leafy, (.95, 1.45), ['4d5a2b', '5d5f2c', '3d4b28', '7a5a2a', '6b4526'], gap=.68)
plant(260, lambda: (R(-24, 24), R(-41, 14)), leafy, (.7, 1.2), ['4d5a2b', '5d5f2c', '3d4b28', '7a5a2a'], gap=1.6)
for _ in range(2600): # tufts, stones and bushes
    x, y = R(-24, 24), R(-41, 30); k = clear(x, y, .5)
    if k[0] and k[2] < 7: s = R(.07, .16); q = IV[:] * [s, s, s * .8] + [x, y, k[2] + .03]; add(q, IF, L(['5b6230', '3c4826', '6e6b3a', '6d6a68', '58504a'][rng.integers(5)]) * R(.8, 1.15))
for _ in range(420): # reeds by the water
    i, j = rng.integers(len(ys)), rng.integers(len(xs)) 
R_ = np.argwhere((dw > .0) & (dw < .32) & (Y < 16)); 
for i, j in R_[rng.permutation(len(R_))[:700]]: x, y = xs[j] + R(-.1, .1), ys[i]; [box(x + R(-.12, .12), y + R(-.05, .05), Z[i, j] - .1, .035, .035, R(.3, .55), 0, ['5a6233', '6f6a3a', '454d2b'][k]) for k in range(3)]
mesh('things', V, F, K, m='things'); mesh('glow', GV, GF, GK, m='glow', glow=5)
# sails and wheel, own objects so that they can turn
def spin(name, loc, parts, face):
    global V, F, K; V, F, K = [], [], []; parts(); o = mesh(name, V, F, K, m='things'); o.location = loc; o.rotation_mode = 'XYZ'; o.rotation_euler = (0, 0, face); return o
def sails():
    for i in range(4):
        a = i * math.pi / 2; M = Matrix.Rotation(a, 3, 'Y')
        for (x0, x1, z0, z1, c) in [(-.05, .05, 0, 2.1, '3b2a1e'), (.04, .5, .5, 2.05, 'cfc3a4')]: add([M @ Vector(p) for p in [(x0, -.02, z0), (x1, -.02, z0), (x1, -.02, z1), (x0, -.02, z1)]], [[0, 1, 2, 3]], c)
def wheel():
    for i in range(8):
        a = i * math.pi / 4; M = Matrix.Rotation(a, 3, 'Y'); add([M @ Vector(p) for p in [(-.04, -.12, 0), (.04, -.12, 0), (.04, -.12, .72), (-.04, -.12, .72)]], [[0, 1, 2, 3]], '3b2a1e'); add([M @ Vector(p) for p in [(-.2, -.2, .7), (.2, -.2, .7), (.2, .2, .7), (-.2, .2, .7)]], [[0, 1, 2, 3]], '6b5038')
        b = [M @ Vector(p) for p in [(-.29, -.15, .62), (.29, -.15, .62), (.31, -.15, .74), (-.31, -.15, .74)]]; add(b, [[0, 1, 2, 3]], '4a3626')
SA = spin('sails', (wx - .1, wy - .85, wz + 2.5), sails, -.25); WH = spin('wheel', (mx - 1.35, my - .75, .35), wheel, -.1)
# ---- light and camera
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4.6; sun.data.color = (1, .78, .55); sun.data.angle = .02; sun.rotation_euler = Vector((-.85, -.1, .85)).to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(sun)
wo = bpy.data.worlds.new('w'); sc.world = wo; wo.use_nodes = True; wo.node_tree.nodes['Background'].inputs[0].default_value = (.32, .42, .66, 1); wo.node_tree.nodes['Background'].inputs[1].default_value = .8
rw, rh = W * PX, int(H * math.sin(TILT) * PX) // 2 * 2; cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(rw, rh) / PX; cam.data.clip_end = 500; back = Vector((0, -math.cos(TILT), math.sin(TILT))); cam.location = back * 120; cam.rotation_euler = back.to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(cam); sc.camera = cam
def px(x, y, z=None): z = zat(x, y) if z is None else z; return [round(rw / 2 + x * PX, 1), round(rh / 2 - (y * math.sin(TILT) + z * math.cos(TILT)) * PX, 1)]
r = sc.render; r.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = SPP; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3; sc.cycles.filter_width = .7; sc.cycles.seed = 3; r.resolution_x, r.resolution_y = rw, rh; r.image_settings.file_format = 'PNG'; sc.view_settings.view_transform = 'Standard'; sc.view_settings.exposure = .1
def shot(name): r.filepath = f'{out}/{name}.png'; bpy.ops.render.render(write_still=True)
shot('county'); r.use_border = True; r.use_crop_to_border = True; crop = {}
for o, n, s in ((SA, 'sails', 2.4), (WH, 'wheel', 1.1)):
    x, y = px(*o.location); x0, x1, y0, y1 = [int(q) for q in (x - s * PX, x + s * PX, y - s * PX, y + s * PX)]; crop[n] = [x0, y0, x1 - x0, y1 - y0]; r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = x0 / rw, x1 / rw, 1 - y1 / rh, 1 - y0 / rh; z = o.rotation_euler[2]; k = 8
    for i in range(k): o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Matrix.Rotation(z, 3, 'Z').to_quaternion() @ Matrix.Rotation((math.pi / 2 if n == 'sails' else math.pi / 4) * i / k, 3, 'Y').to_quaternion(); shot(f'{n}{i}')
r.use_border = False # where the water can be seen
for m in MAT.values():
    N = m.node_tree; e = N.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (1, 1, 1, 1) if m.name == 'water' else (0, 0, 0, 1); N.links.new(e.outputs[0], N.nodes['Material Output'].inputs[0])
sc.cycles.samples = 1; shot('water')
line = lambda P: [px(*p) for p in P]
json.dump(dict(w=rw, h=rh, site={k: px(*v) for k, v in SITE.items()}, road={k: line(v) for k, v in ROAD.items()}, river=[px(*p, WATER) for p in RIVER], lake=[px(LAKE[0] - 4, LAKE[1] + 1, WATER), LAKE[2] * PX, LAKE[3] * PX * math.sin(TILT)], smoke=[px(*s) for s in smoke], fire=[px(*s) for s in fires], crop=crop), open(f'{out}/county.json', 'w')); print('trees', trees, 'faces', len(F), rw, rh)
