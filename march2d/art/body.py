# A clothed, boned person in Blender, posed from the side and drawn as small pictures.
import sys, os, math, json, random, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../village/art/dark'))
import bpy, bmesh
from kit import mk, tube as tube_, lathe, box as box_, V, setV, Nrm, outw, lin, noise
from human import Human
from mathutils import Vector, Matrix
from mathutils.kdtree import KDTree
B = lambda v: (lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1))(np.asarray(v, float)); un = lambda v: np.asarray(v, float) / max(1e-9, np.linalg.norm(v)); smooth01 = lambda t: t * t * (3 - 2 * t)
MATS = dict(cloth=(1, 0, .05), leather=(.62, 0, .3), steel=(.36, .85, .5), mail=(.5, .7, .5), skin=(.55, 0, .35), hair=(.6, 0, .3), metal=(.4, .8, .5), wood=(.85, 0, .1), bone=(.6, 0, .3), glow=(1, 0, 0), rust=(.7, .45, .3))
class Person:
    def __init__(s, targets, seed=4):
        random.seed(seed); s.rs = np.random.default_rng(seed); s.h = h = Human(targets); s.names = h.names; s.parts = []; s.ix = {b: i for i, b in enumerate(h.names)}
        ids = sorted({v for f in h.F['body'] for v, _ in f}); re = {v: i for i, v in enumerate(ids)}; s.P = B(h.rest[ids]); s.W = h.W[ids]; s.faces = [tuple(re[v] for v, _ in f) for f in h.F['body']]
        g = lambda *r: s.W[:, sorted({s.ix[b] for x in r for b in h.sub(x)})].sum(1); s.g = g
        s.Hd, s.Ha, s.Ar, s.La, s.Ft, s.Lg, s.Ul, s.Nk = g('head'), g('wrist.L', 'wrist.R'), g('upperarm01.L', 'upperarm01.R'), g('lowerarm01.L', 'lowerarm01.R'), g('foot.L', 'foot.R'), g('lowerleg01.L', 'lowerleg01.R'), g('upperleg01.L', 'upperleg01.R'), g('neck01')
        s.kd = KDTree(len(s.P)); [s.kd.insert(p, i) for i, p in enumerate(s.P)]; s.kd.balance(); s.top = s.P[:, 2].max(); s.grow('head', 1.12); s.grow('wrist.L', 1.18); s.grow('wrist.R', 1.18); s.body = mk('body', s.P, s.faces); s.body.hide_render = True; s.cloths = []; s.scale = 1
        s.hipz = B(h.H['upperleg01.L'])[2]
    def at(s, b): return B(s.h.H[b])
    def end(s, b): return B(s.h.E[b])
    def grow(s, b, k): w = s.g(b)[:, None]; c = s.at(b); s.P = s.P + (s.P - c) * w * (k - 1)
    def mat(s, name):
        m = bpy.data.materials.get(name)
        if not m:
            r, me, sp = MATS[name]; m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree; b = n.nodes['Principled BSDF']; a = n.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; n.links.new(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = r; b.inputs['Metallic'].default_value = me; b.inputs['Specular IOR Level'].default_value = sp
            if name == 'glow': n.links.new(a.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 6
        return m
    def put(s, o, c, mat, bind='near', var=.06):
        n = len(o.data.vertices); a = np.ones((n, 4), 'f'); a[:, :3] = lin(c) if isinstance(c, str) else c; p = V(o)
        if var: a[:, :3] *= np.array([1 + var * 3 * noise.noise(Vector(q) * 11) for q in p])[:, None]
        at = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.clip(a, 0, 1).ravel()); o.data.materials.clear(); o.data.materials.append(s.mat(mat)); o.data.polygons.foreach_set('use_smooth', [mat not in ('steel',) or len(o.data.polygons) > 60] * len(o.data.polygons))
        if bind == 'near': i = np.array([s.kd.find(q)[1] for q in p]); W = s.W[i]
        else: W = np.zeros((n, len(s.names))); W[:, s.ix[bind]] = 1
        t = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, t, 1); w /= np.maximum(w.sum(1, keepdims=True), 1e-9); s.parts.append((o, p.copy(), t, w)); return o
    def shell(s, mask, off, c, mat, wr=0, sm=0, t=.007, var=.08):
        P = s.P.copy(); o = mk('sh', P, s.faces); n = Nrm(o)
        if sm:
            ed = np.array([e.vertices[:] for e in o.data.edges]); dg = np.bincount(ed.ravel(), minlength=len(P))[:, None]
            for _ in range(sm): S = np.zeros_like(P); np.add.at(S, ed[:, 0], P[ed[:, 1]]); np.add.at(S, ed[:, 1], P[ed[:, 0]]); P += (S / np.maximum(dg, 1) - P) * .5
            setV(o, P); n = Nrm(o)
        P = P + n * off
        if wr: P += n * np.array([wr * (1 - abs(noise.noise(Vector((q[0] * 9, q[1] * 9, q[2] * 21)))) * 2.6) for q in P])[:, None]
        setV(o, P); bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not mask[v.index]], context='VERTS'); bm.to_mesh(o.data); bm.free(); m = o.modifiers.new('t', 'SOLIDIFY'); m.thickness = t; m.offset = 1; dg = bpy.context.evaluated_depsgraph_get(); dg.update(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.data = me; return s.put(o, c, mat, var=var)
    def tube(s, pts, r, c, mat, bind='near', seg=8, sub=3): return s.put(tube_('t', pts, r, seg, sub), c, mat, bind)
    def lathe(s, pr, c, mat, bind, M=None, seg=24): return s.put(lathe('l', pr, seg, (0, 0, 0), M), c, mat, bind)
    def box(s, size, loc, rot, c, mat, bind='near'): return s.put(box_('b', size, tuple(loc), rot, bev=.006), c, mat, bind)
    def hand(s, k): a, b = s.at('finger2-2.' + k), s.at('finger5-2.' + k); return (a + b) / 2 * .4 + s.at('finger3-1.' + k) * .6
    def frame(s, k): # the axis a fist closes round, and the palm
        a = un(s.at('finger2-1.' + k) - s.at('finger5-1.' + k)); f = un(s.at('finger3-1.' + k) - s.at('wrist.' + k)); return a, f
    def cup(s, c, ax, k, bind, col='#6e7072', n=3, mat='steel'):
        ax = un(ax); t1 = un(np.cross(ax, [.2, .3, .93])); t2 = np.cross(ax, t1); M = lambda v: Vector(c + (t1 * v.x + t2 * v.y + ax * v.z) * k); s.lathe([(0, .10), (.05, .095), (.085, .072), (.105, .035), (.112, 0), (.118, -.006), (.110, -.010)], col, mat, bind, M)
        for i in range(1, n): s.lathe([(.112 + .006 * i, .004 - .04 * i), (.120 + .006 * i, -.03 - .04 * i), (.127 + .006 * i, -.036 - .04 * i), (.118 + .006 * i, -.04 - .04 * i)], col, mat, bind, M)
    def blade(s, L, wd, k='R', c='#aeb7bd', hil='#7a5a2e', guard=.10, mat='steel', grip='#2b1a10', two=0): # held upright in the fist: its line is the axis of the fist
        g = s.hand(k); a, f = s.frame(k); b = 'wrist.' + k; w = f; fl = np.cross(a, w); s.blade_axis = a; s.tube([g - a * (.12 + two), g, g + a * .07], .0155, grip, 'leather', b); s.tube([g - a * (.16 + two), g - a * (.135 + two), g - a * (.11 + two)], lambda t: .012 + .018 * math.sin(t * 3.1), hil, 'metal', b); s.tube([g + a * .085 - w * guard, g + a * .075, g + a * .085 + w * guard], .012, hil, 'metal', b); vs = []; n = 22
        for t in np.linspace(0, 1, n): q = wd * (1 - .3 * t) * (1 if t < .86 else max(0, (1 - t) / .14) ** .7); m = g + a * (.08 + L * t); vs += [m + w * q, m + fl * .006, m - w * q, m - fl * .006]
        s.put(outw(mk('bl', vs, [(i * 4 + j, i * 4 + (j + 1) % 4, i * 4 + 4 + (j + 1) % 4, i * 4 + 4 + j) for i in range(n - 1) for j in range(4)], False)), c, mat, b, 0); s.tip = (g + a * (.08 + L), b); s.root = (g + a * .1, b)
    def hair(s, c, cut=.05, n=500, L=(.05, .11), back=.4, r=.008):
        hc = s.at('head'); ey = B(s.h.rest[sorted({v for f in s.h.F['helper-l-eye'] for v, _ in f})]).mean(0); d = s.P - hc; k = 1.12; ez = (ey[2] - hc[2]) * k; m = (s.Hd > .6) & (d[:, 2] > ez + np.where(d[:, 1] < -.02, cut, np.where(d[:, 1] < .03, .0, -.075))); s.shell(m, .012, c, 'hair', .012); z = np.where(m)[0]; N = Nrm(s.body); vs, fs = [], []
        for i in s.rs.permutation(np.repeat(z, 3))[:n]:
            p = s.P[i] + N[i] * .008; l = s.rs.uniform(*L); d_ = N[i] * .5; q = [p]
            for _ in range(3): d_ = un(d_ * .6 + np.array([0, back, -.8]) * .7 + s.rs.normal(size=3) * .12); q.append(q[-1] + d_ * l / 3)
            x = un(np.cross(d_, N[i] + [.01, 0, 0])) * r; o = len(vs); vs += [q[0] - x, q[0] + x, q[1] - x * .9, q[1] + x * .9, q[2] - x * .6, q[2] + x * .6, q[3]]; fs += [(o, o + 1, o + 3, o + 2), (o + 2, o + 3, o + 5, o + 4), (o + 4, o + 5, o + 6)]
        s.put(mk('loc', vs, fs), c, 'hair', 'head', .25)
    def face(s, tint, beard=None, eyes='#d8d2c4'):
        C = np.tile(lin(tint), (len(s.P), 1)); hc = s.at('head'); E = [(B(s.h.rest[sorted({v for f in s.h.F[g] for v, _ in f})]).mean(0) - hc) * 1.12 + hc for g in ('helper-l-eye', 'helper-r-eye')]; s.eyes = E
        for e in E: C *= 1 - .6 * np.exp(-((s.P - e) ** 2).sum(1) / .032 ** 2)[:, None]
        if beard: mo = hc + np.array([0, -.13, .01]); C = C * (1 - (w := .85 * np.exp(-((s.P - mo) ** 2).sum(1) / .062 ** 2)[:, None])) + lin(beard) * w
        o = mk('skin', s.P, s.faces); keep = (s.Hd > .2) | (s.Ha > .15) | (s.Nk > .15) | s.bare if hasattr(s, 'bare') else (s.Hd > .2) | (s.Ha > .15) | (s.Nk > .15); bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not keep[v.index]], context='VERTS'); bm.to_mesh(o.data); bm.free(); s.put(o, C[keep], 'skin')
        for e in E: bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=.0145); m = bpy.data.meshes.new('e'); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new('e', m); bpy.context.collection.objects.link(o); setV(o, V(o) + e + [0, -.004, 0]); s.put(o, eyes, 'glow' if eyes[1:3] == 'ff' else 'skin', 'head', 0)
    # ---- cloth that hangs: a net of points pulled by its threads, pushed out of the body
    def cloth(s, kind, c, L, tear=.12, n=16, m=12, wide=.0, mat='cloth', r=.19, arc=2.3):
        if kind == 'cape': ne = s.at('neck02'); a = np.linspace(-arc, arc, n) + math.pi / 2; pin = np.stack([ne[0] + np.cos(a) * .155, ne[1] + .025 + np.sin(a) * .10, np.full(n, ne[2] - .035) - .05 * np.abs(np.cos(a))], -1); bind = ['spine01'] * n; ring = False
        else: ne = s.at('spine05'); a = np.linspace(0, 2 * math.pi, n + 1)[:-1]; pin = np.stack([ne[0] + np.cos(a) * r, ne[1] + np.sin(a) * r * .82, np.full(n, ne[2] + .02)], -1); bind = ['spine05'] * n; ring = True
        out = np.stack([np.cos(a), np.sin(a), 0 * a], -1); G = np.stack([pin + np.array([0, 0, -1]) * L * j / (m - 1) + out * (wide + .12) * L * j / (m - 1) for j in range(m)]); F = [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for j in range(m - 1) for i in range(n if ring else n - 1)]
        if tear: F = [f for f in F if f[0] // n < m - 1 - (m * tear) * (.4 + 1.6 * abs(noise.noise(Vector((f[0] % n * .47, 3.3, L)))) * 1.6)]
        o = mk('cl', G.reshape(-1, 3), F); s.put(o, c, mat, 'spine01', .1); s.parts.pop(); for_ = [o.modifiers.new('u', 'SUBSURF'), o.modifiers.new('t', 'SOLIDIFY')]; for_[0].levels = for_[0].render_levels = 1; for_[1].thickness = .012; s.cloths.append(dict(o=o, pin=pin, bind=bind, G=G.copy(), Q=G.copy(), n=n, m=m, L=L / (m - 1), ring=ring, wx=np.linalg.norm(np.roll(G, -1, 1) - G, axis=2)))
    # ---- pose
    def fk(s):
        h = s.h; h.A, h.P = {}, {}
        def go(b, p):
            h.P[b] = h.H[b] + s.off if p is None else h.P[p] + h.A[p] @ (h.H[b] - h.H[p]); h.A[b] = h.R[b] @ (np.eye(3) * 1.)
            for c in h.kids.get(b, []): go(c, b)
        for r in h.kids[None]: go(r, None)
    def aim(s, b, j, to):
        h = s.h; d = un(h.R[b] @ (h.H[j] - h.H[b])); t = un(to); ax = np.cross(d, t); n = np.linalg.norm(ax)
        if n > 1e-6: h.rot(b, ax, math.degrees(math.atan2(n, d @ t)))
    def pose(s, q):
        h = s.h; h.R = {b: np.eye(3) for b in h.B}; s.off = np.array([0, q['hip'][1], q['hip'][0]]); X, Y, Z = [1, 0, 0], [0, 1, 0], [0, 0, 1]
        if q['pitch']: h.rot(h.kids[None][0], X, q['pitch']); c = h.H['spine05'] - h.H[h.kids[None][0]]; r = h.R[h.kids[None][0]]; s.off = s.off + c - r @ c
        for b in ('spine04', 'spine03', 'spine02', 'spine01'): h.rot(b, X, q['lean'] / 4); h.rot(b, Y, q['tw'] / 4)
        h.rot('neck01', X, q['hd'] * .4); h.rot('head', X, q['hd'] * .6); h.rot('head', Y, q.get('hy', 0) - q['tw'] * .7)
        s.fk()
        for k, sg in (('L', 1), ('R', -1)):
            f = q['f' + k]; hip = h.P['upperleg01.' + k]; l1 = np.linalg.norm(h.H['lowerleg01.' + k] - h.H['upperleg01.' + k]); l2 = np.linalg.norm(h.H['foot.' + k] - h.H['lowerleg01.' + k]); ank = h.H['foot.' + k][1]; t = np.array([sg * (.09 + q.get('wide', 0)), ank + f[1], f[0]]) + (s.off * [0, 0, 1] if q.get('rel') else 0); d = t - hip; L = min(np.linalg.norm(d), (l1 + l2) * .995); d = un(d); a = math.acos(max(-1, min(1, (l1 * l1 + L * L - l2 * l2) / (2 * l1 * L)))); fw = un(np.array([sg * .12, 0, 1.]) @ h.R[h.kids[None][0]].T if q['pitch'] else np.array([sg * .12, 0, 1.])); pr = un(fw - d * (fw @ d)); kn = d * math.cos(a) + pr * math.sin(a); s.aim('upperleg01.' + k, 'lowerleg01.' + k, kn); s.aim('lowerleg01.' + k, 'foot.' + k, d * L - kn * l1); now = h.R['foot.' + k] @ np.array([0, 0, 1.]); s.aimv('foot.' + k, now, [sg * .12, -math.sin(math.radians(f[2])), math.cos(math.radians(f[2]))])
            u, l = q['a' + k]; u = np.array([u[0] * sg, u[1], u[2]]); l = np.array([l[0] * sg, l[1], l[2]]); tw = math.radians(q['tw'] * .8); Ry = np.array([[math.cos(tw), 0, math.sin(tw)], [0, 1, 0], [-math.sin(tw), 0, math.cos(tw)]]); s.aim('upperarm01.' + k, 'lowerarm01.' + k, Ry @ u); s.aim('lowerarm01.' + k, 'wrist.' + k, Ry @ l)
            C = (62, 78, 46) if k in s.fist else (20, 34, 20); ax = h.R['wrist.' + k] @ (h.H['finger5-1.' + k] - h.H['finger2-1.' + k]) * sg
            for i in (2, 3, 4, 5):
                for j, a in zip((1, 2, 3), C): h.rot(f'finger{i}-{j}.{k}', ax, a)
            if k in q.get('grip', {}): s.aimv('wrist.' + k, h.R['wrist.' + k] @ s.axis[k], q['grip'][k])
        if q.get('jaw'): h.rot('jaw', X, q['jaw'])
        s.fk(); s.A = np.stack([B(np.stack([h.A[b] @ e for e in np.eye(3)])).T @ B(np.eye(3)) for b in s.names]); s.T = np.stack([B(h.P[b]) for b in s.names]); s.H0 = np.stack([s.at(b) for b in s.names])
    def aimv(s, b, now, to):
        n = un(now); t = un(to); ax = np.cross(n, t); l = np.linalg.norm(ax)
        if l > 1e-6: s.h.rot(b, ax, math.degrees(math.atan2(l, n @ t)))
    def move(s, p, b): i = s.ix[b]; return s.A[i] @ (np.asarray(p) - s.H0[i]) + s.T[i]
    def step(s, wind, gust=0, sub=6): # wind in metres a second along the walk, + is from the front
        cap = [('upperleg01.' + k, 'lowerleg01.' + k, .098) for k in 'LR'] + [('lowerleg01.' + k, 'foot.' + k, .07) for k in 'LR'] + [('spine05', 'spine03', .165), ('spine03', 'spine01', .175), ('spine01', 'neck02', .12)] + [('upperarm01.' + k, 'lowerarm01.' + k, .065) for k in 'LR']; J = [(s.T[s.ix[a]], s.T[s.ix[b]], r) for a, b, r in cap]
        for c in s.cloths:
            G, Q = c['G'], c['Q']; pin = np.stack([s.move(p, b) for p, b in zip(c['pin'], c['bind'])]); dt = 1 / 14 / sub; w = np.linspace(0, 1, c['m'])[:, None, None]
            for u in range(sub):
                a = np.array([0, wind * 4.2 + gust * math.sin(u + s.rs.random() * 6), -9.8]); N = G + (G - Q) * .93 + a * dt * dt * (.25 + w); Q[:] = G; G[:] = N; G[0] = pin
                for _ in range(9):
                    d = G[1:] - G[:-1]; l = np.linalg.norm(d, axis=2, keepdims=True); e = d * (1 - c['L'] / np.maximum(l, 1e-6)); k = np.full((c['m'] - 1, 1, 1), .5); G[1:] -= e * k; G[:-1] += e * k; G[0] = pin
                    d = np.roll(G, -1, 1) - G; l = np.linalg.norm(d, axis=2, keepdims=True); lim = c['wx'][..., None]; e = d * np.where(l > lim, 1 - lim / np.maximum(l, 1e-6), 0) * .45
                    if not c['ring']: e[:, -1] = 0
                    G += e; G -= np.roll(e, 1, 1); G[0] = pin
                for A_, B_, r in J:
                    ab = B_ - A_; t = np.clip(((G - A_) @ ab) / (ab @ ab), 0, 1); p = A_ + t[..., None] * ab; d = G - p; l = np.linalg.norm(d, axis=2, keepdims=True); G[1:] += (np.where(l < r + .022, (r + .022 - l) / np.maximum(l, 1e-6), 0) * d)[1:]
                G[..., 2] = np.maximum(G[..., 2], .02)
    def show(s):
        for o, p, t, w in s.parts: d = p[:, None] - s.H0[t]; setV(o, ((np.einsum('nkij,nkj->nki', s.A[t], d) + s.T[t]) * w[..., None]).sum(1) * s.scale)
        for c in s.cloths: setV(c['o'], c['G'].reshape(-1, 3) * s.scale)
def stage(px, w, h, foot, yaw=24, spp=20):
    sc = bpy.context.scene; r = sc.render; r.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = spp; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 2; sc.cycles.filter_width = .8; r.film_transparent = True; r.resolution_x, r.resolution_y = w, h; sc.view_settings.view_transform = 'Standard'; r.image_settings.file_format = 'PNG'; r.image_settings.color_mode = 'RGBA'; r.use_persistent_data = True; r.threads_mode = 'FIXED'; r.threads = int(os.environ.get('T', 2))
    y, t = math.radians(yaw), math.radians(5); d = Vector((math.cos(y) * math.cos(t), math.sin(y) * math.cos(t), -math.sin(t))); cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = max(w, h) / px; q = d.to_track_quat('-Z', 'Y'); cam.rotation_euler = q.to_euler(); up = q @ Vector((0, 1, 0)); cam.location = -d * 20 + up * ((h / 2 - foot) / px); cam.data.clip_end = 60; sc.collection.objects.link(cam); sc.camera = cam
    ri = q @ Vector((1, 0, 0))
    def sun(v, e, c, a=.05): o = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); o.data.energy = e; o.data.color = c; o.data.angle = a; o.rotation_euler = (ri * v[0] + up * v[1] - d * v[2]).to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(o)
    sun((-.75, .75, .7), 3.0, (.80, .88, 1)); sun((.9, .35, -.6), 4.2, (1, .60, .30)); sun((-.6, .6, -.9), 3.2, (.55, .70, 1)); wo = bpy.data.worlds.new('w'); sc.world = wo; wo.use_nodes = True; wo.node_tree.nodes['Background'].inputs[0].default_value = (.30, .36, .50, 1); wo.node_tree.nodes['Background'].inputs[1].default_value = .75; return ri, up
