"""Animation: posed joints -> forward kinematics -> springs for cape, coat and hair -> baked Blender actions.

Angles are degrees about the rest pose's world axes. The character faces -Y, his left is +X.
arm = (down, forward, swing, twist, elbow); leg = (forward, out, knee, ankle).
"""
import numpy as np, bpy
from mathutils import Matrix, Quaternion
FPS = 30


def rot(ax, d):
    a = np.radians(d); c, s = np.cos(a), np.sin(a); return np.array({'x': [[1, 0, 0], [0, c, -s], [0, s, c]], 'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]], 'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]]}[ax])
def eul(x=0, y=0, z=0): return rot('z', z) @ rot('y', y) @ rot('x', x)
def arc(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b
    if c < -.9999: return -np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + K + K @ K / (1 + c)
S = lambda x: x * x * (3 - 2 * x)

REST = dict(aL=(74, 6, 0, 0, 14), aR=(74, 6, 0, 0, 14), hL=(0, 0, 0), hR=(0, 0, 0), lL=(0, 3, 0, 0), lR=(0, 3, 0, 0), hips=(0, 0, 0), spine=(0, 0, 0), chest=(0, 0, 0), neck=(0, 0, 0), head=(0, 0, 0), off=(0, 0, 0), fist=(.25, .25), sword=0., blink=0., root=(0, 0, 0), clamp=1.)


def joints(p):
    """Pose dict -> rotation of every driven bone about its own head."""
    Q = {k: eul(*p[k]) for k in ('hips', 'spine', 'chest', 'neck', 'head', 'root')}
    for s, m in (('L', 1), ('R', -1)):
        d, f, sw, tw, el = p['a' + s]; Q['shoulder.' + s] = rot('y', m * (d - 74) * .12) @ rot('z', -m * f * .10); Q['upperarm.' + s] = rot('x', sw) @ rot('z', -m * f) @ rot('y', m * d) @ rot('x', tw); Q['forearm.' + s] = rot('z', -m * el)
        hx, hy, hz = p['h' + s]; Q['hand.' + s] = eul(hx, m * hy, m * hz); f_ = p['fist'][0 if s == 'L' else 1]
        for i in range(4): Q[f'f{i}a.{s}'] = rot('y', m * 78 * f_); Q[f'f{i}b.{s}'] = rot('y', m * 88 * f_)
        Q['tha.' + s] = rot('x', 0) @ rot('z', m * 22 * f_) @ rot('y', m * 34 * f_); Q['thb.' + s] = rot('z', m * 30 * f_)
        fw, out, kn, an = p['l' + s]; Q['thigh.' + s] = rot('x', -fw) @ rot('y', -m * out); Q['shin.' + s] = rot('x', kn); Q['foot.' + s] = rot('x', an)
    return Q


class Rig:
    def __init__(s, ch):
        s.J = ch['J']; s.chains = ch['chains']; s.names = []; todo = dict(s.J)
        while todo:
            for n in [n for n, (a, b, p) in todo.items() if p is None or p in s.names]: s.names.append(n); todo.pop(n)
        s.h = {n: np.array(s.J[n][0], float) for n in s.J}; s.t = {n: np.array(s.J[n][1], float) for n in s.J}; s.par = {n: s.J[n][2] for n in s.J}; s.springs = {b: k for k, c in s.chains.items() for b in c['bones']}
        s.sole = [(n, s.h[n] * [1, 1, 0] + d) for m in (1, -1) for n, d in ((f"foot.{'L' if m > 0 else 'R'}", np.array([0, .045, 0])), (f"foot.{'L' if m > 0 else 'R'}", np.array([0, -.15, 0])))]

    def fk(s, Q, off, only=None, G=None, P=None):
        G, P = G or {}, P or {}
        for n in s.names:
            if n in s.springs: continue
            p = s.par[n]
            if p is None: G[n] = Q.get(n, np.eye(3)); P[n] = s.h[n] + off
            else: G[n] = G[p] @ Q[n] if n in Q else G[p]; P[n] = P[p] + G[p] @ (s.h[n] - s.h[p])
        return G, P

    def clip(s, poses, loop, warm=1, wind=(0, 0, 0)):
        """Solve all frames; loops are run twice so that the cloth meets itself."""
        n = len(poses); fr = []
        for p in poses:
            Q = joints(p); off = np.array(p['off'], float); G, P = s.fk(Q, off); lo = min((P[b] + G[b] @ (x - s.h[b]))[2] for b, x in s.sole)
            if p['clamp']: off = off + [0, 0, -lo * p['clamp']]; G, P = s.fk(Q, off)
            fr.append((Q, G, P, off))
        X, V = {}, {}; out = []; order = list(range(n)); seq = order * (warm + 1) if loop else [0] * 30 + order; start = len(seq) - n
        for step, f in enumerate(seq):
            Q, G, P, off = fr[f]; Q = dict(Q); G = dict(G); P = dict(P); caps = [(P['thigh.' + a], P['shin.' + a], .088, .066) for a in 'LR'] + [(P['shin.' + a], P['foot.' + a], .066, .062) for a in 'LR'] + [(P['hips'] - [0, 0, .06], P['chest'], .150, .150)]
            for name, c in s.chains.items():
                st, da = c.get('stiff', .15), c.get('damp', .88); cape = name.startswith('cloak')
                for i, b in enumerate(c['bones']):
                    p = s.par[b]; P[b] = P[p] + G[p] @ (s.h[b] - s.h[p]); rest = G[p] @ (s.t[b] - s.h[b]); L = np.linalg.norm(rest); tgt = P[b] + rest
                    if b not in X: X[b] = tgt.copy(); V[b] = np.zeros(3)
                    x, v = X[b], V[b]
                    for _ in range(2):
                        ph = step * .11 + i * .8 + hash_(name); a = (tgt - x) * st * .55 + np.array([0, 0, -.0016]) + np.array(wind) * (.6 + .4 * np.sin(ph)) * (i + 1) * .35
                        v = v * da ** .5 + a * .5; x = x + v * .5
                        for A, B, r0, r1 in (caps if c.get('cloth') else ()):                                   # stay outside legs and trunk
                            ab = B - A; t = np.clip((x - A) @ ab / (ab @ ab), 0, 1); q = x - A - ab * t; d = np.linalg.norm(q); r_ = r0 + (r1 - r0) * t + (.03 if cape else .012)
                            if d < r_: x = x + q / max(d, 1e-6) * (r_ - d); v = v * .6
                        if x[2] < .035: x[2] = .035; v[:2] *= .5
                        w = x - P[b]; x = P[b] + w / np.linalg.norm(w) * L
                    X[b], V[b] = x, v; R = arc(rest, x - P[b]); G[b] = R @ G[p]; Q[b] = G[p].T @ G[b]
            if step >= start: out.append((Q, off))
        if loop:                                                                                             # hide what is left of the seam
            for k in range(6):
                w = S((k + 1) / 7); Qa, o = out[n - 6 + k]
                for b in s.springs: M = Qa[b] * (1 - w) + out[0][0][b] * w; u, _, vt = np.linalg.svd(M); Qa[b] = u @ vt
        return out


def hash_(x): return sum(map(ord, x)) % 17 * .7


# ------------------------------------------------------------------ clips
def mixp(a, b, t):
    out = {}
    for k in REST: x, y = a.get(k, REST[k]), b.get(k, REST[k]); out[k] = tuple(np.array(x) * (1 - t) + np.array(y) * t) if isinstance(REST[k], tuple) else x * (1 - t) + y * t
    return out


def keyed(keys, ease=S):
    """keys: [(frame, pose, sharpness)]; sharpness > 1 snaps into the key."""
    out = []
    for f in range(keys[-1][0] + 1):
        i = max(j for j, k in enumerate(keys) if k[0] <= f); a = keys[i]; b = keys[min(i + 1, len(keys) - 1)]; t = 0 if a is b else (f - a[0]) / (b[0] - a[0]); sh = b[2] if len(b) > 2 else 1; out.append(mixp(a[1], b[1], ease(t) if sh == 1 else 1 - (1 - t) ** sh))
    return out


def blink(P, at):
    for f in at:
        for k, v in enumerate((.6, 1, 1, .5)): P[(f + k) % len(P)]['blink'] = v
    return P


def idle():
    P = []
    for f in range(90):
        w = 2 * np.pi * f / 90; b = np.sin(w); P.append(mixp(dict(aL=(73 - b, 8, 2, 0, 16 + 2 * b), aR=(72 - b, 10, 4, 0, 20 + 2 * b), lL=(5, 5, 4, -1), lR=(-3, 5, 5, -2), hips=(0, 1.2 * np.sin(w), 6), spine=(1 + b * .8, -1 * np.sin(w), -3), chest=(-1.5 * b, 0, -3), neck=(2, 0, 1), head=(3 + b, 1.5, 3 + 3 * np.sin(w)), off=(.006 * np.sin(w), 0, 0)), {}, 0))
    return blink(P, (22, 70))


def cycle(n, stride, knee, arm, elbow, lean, bob, run=False):
    P = []
    for f in range(n):
        w = 2 * np.pi * f / n; sn, cs = np.sin(w), np.cos(w); leg = lambda q: (stride * np.sin(q) + (8 if run else 1), 2, (10 if run else 5) + knee * max(0, np.cos(q - (.25 if run else .15))) ** 1.4 + (14 if run else 7) * max(0, -np.cos(q + .5)), -10 * max(0, np.sin(q)) + (30 if run else 18) * max(0, -np.sin(q - .4)) ** 2)
        P.append(mixp(dict(lL=leg(w), lR=leg(w + np.pi), aL=(72, 4, arm * sn, 0, elbow + 14 * max(0, -sn)), aR=(72, 4, -arm * sn, 0, elbow + 14 * max(0, sn)), hips=(lean * .4, 3 * cs, -7 * sn), spine=(lean * .4, -2 * cs, 6 * sn), chest=(lean * .3, -1 * cs, 7 * sn), neck=(-lean * .4, 0, -3 * sn), head=(-lean * .45, 0, -3 * sn), off=(0, 0, bob * abs(np.cos(w + .3)) ** 1.0), fist=(.55, .55) if run else (.3, .3)), {}, 0))
    return P


GUARD = dict(aL=(52, 46, -8, 0, 62), aR=(50, 34, -6, 0, 60), hR=(0, 0, 18), lL=(24, 9, 30, -6), lR=(-20, 10, 22, 2), hips=(4, 0, -22), spine=(5, 0, 8), chest=(3, 0, 6), neck=(-2, 0, 6), head=(-3, 0, 8), fist=(.7, 1.), sword=1.)
def draw():
    reach = dict(aR=(-52, 6, 0, 170, 118), aL=(66, 22, 0, 0, 34), chest=(-3, -4, -12), spine=(0, -2, -4), head=(4, 0, -14), hR=(0, 0, 10), fist=(.4, .5), lL=(6, 5, 8, -2), lR=(-4, 6, 8, -3)); grab = {**reach, 'fist': (.4, 1.), 'aR': (-56, 6, 0, 170, 124)}
    out = {**reach, 'aR': (-70, 20, 0, 120, 40), 'fist': (.5, 1.), 'sword': 1., 'chest': (-6, -6, 4)}; swing = dict(aR=(20, 62, 0, 20, 12), aL=(48, 10, 14, 0, 40), chest=(10, 0, 16), spine=(6, 0, 8), hips=(4, 0, -6), lL=(26, 9, 32, -6), lR=(-18, 10, 20, 0), head=(-4, 0, -8), fist=(.6, 1.), sword=1.)
    return keyed([(0, idle()[0]), (11, reach), (15, grab), (16, {**grab, 'sword': 1.}), (24, out), (31, swing, 3), (37, swing), (52, GUARD), (56, GUARD)])
def guard():
    P = []
    for f in range(60): b = np.sin(2 * np.pi * f / 60); P.append(mixp({**GUARD, 'aL': (52 - 2 * b, 46, -8, 0, 62 + 2 * b), 'aR': (50 - 2 * b, 34, -6, 0, 60 + 3 * b), 'chest': (3 - 2 * b, 0, 6), 'lL': (24, 9, 30 + 2 * b, -6 - b), 'lR': (-20, 10, 22 + 2 * b, 2 - b)}, {}, 0))
    return blink(P, (34,))
def slash():
    G = GUARD; w1 = {**G, 'aR': (-46, 10, 0, 60, 70), 'aL': (40, 60, 0, 0, 40), 'chest': (-8, 0, -26), 'spine': (-4, 0, -14), 'hips': (0, 0, -30), 'head': (0, 0, 30), 'lL': (12, 8, 22, -4), 'lR': (-14, 10, 28, -4)}
    c1 = {**G, 'aR': (58, 78, 0, 10, 8), 'aL': (46, -10, 20, 0, 40), 'chest': (16, 0, 34), 'spine': (12, 0, 18), 'hips': (8, 0, 4), 'head': (-10, 0, -26), 'lL': (44, 9, 52, -8), 'lR': (-34, 10, 18, 10), 'off': (0, -.10, 0)}
    w2 = {**c1, 'aR': (64, 104, 0, -30, 40), 'chest': (12, 0, 44), 'spine': (10, 0, 22), 'head': (-8, 0, -34)}; c2 = {**G, 'aR': (4, 4, 0, -30, 6), 'aL': (60, 30, 0, 0, 60), 'chest': (2, 0, -30), 'spine': (4, 0, -18), 'hips': (6, 0, -26), 'head': (-4, 0, 34), 'lL': (40, 10, 46, -6), 'lR': (-32, 12, 20, 8), 'off': (0, -.12, 0)}
    return keyed([(0, G), (9, w1), (14, c1, 3), (18, c1), (22, w2), (27, c2, 3), (32, c2), (46, G)])
def hit():
    G = GUARD; h = {**G, 'chest': (-16, 6, 18), 'spine': (-10, 4, 8), 'head': (-14, 6, -10), 'neck': (-8, 0, 0), 'aL': (40, 20, 24, 0, 40), 'aR': (44, 10, 26, 0, 40), 'lL': (4, 8, 14, 0), 'lR': (-30, 10, 34, 0), 'off': (0, .07, 0), 'blink': .8}; return keyed([(0, G), (4, h, 3), (9, h), (24, G)])
def fall():
    G = GUARD; k = {**G, 'aL': (70, 30, 0, 0, 30), 'aR': (74, 24, 0, 0, 20), 'hR': (-38, 0, 10), 'chest': (16, 0, 8), 'spine': (14, 0, 4), 'hips': (6, 0, -10), 'head': (18, 0, 4), 'neck': (10, 0, 0), 'lL': (76, 8, 102, -8), 'lR': (-4, 8, 104, 40), 'blink': .5}
    low = {**k, 'chest': (24, 0, 8), 'spine': (22, 0, 4), 'head': (26, 0, 6), 'aR': (72, 34, 0, 0, 24), 'aL': (66, 44, 0, 0, 50), 'lR': (0, 8, 92, 48), 'lL': (90, 8, 104, -4), 'blink': 1.}
    st = {**G, 'chest': (-14, 5, 14), 'spine': (-8, 0, 0), 'head': (-12, 0, 0), 'off': (0, .05, 0), 'lR': (-28, 10, 40, 0)}; return keyed([(0, G), (5, st, 3), (22, k), (40, low), (60, low)])

CLIPS = dict(idle=(idle, 1), walk=(lambda: cycle(32, 25, 46, 20, 16, 4, .0), 1), run=(lambda: cycle(21, 44, 84, 42, 78, 18, .055, True), 1), draw=(draw, 0), guard=(guard, 1), slash=(slash, 0), hit=(hit, 0), fall=(fall, 0))


def bake(rig, ch, clips=None):
    """Write one action per clip. The drawn sword and the hilt on the back swap by scale."""
    r = Rig(ch); arm = rig.data; R0 = {b.name: np.array(b.matrix_local.to_3x3()) for b in arm.bones}; k = ch['k']; ad = rig.animation_data_create(); bpy.context.scene.render.fps = FPS; done = {}
    for pb in rig.pose.bones: pb.rotation_mode = 'QUATERNION'
    for name in clips or CLIPS:
        fn, loop = CLIPS[name]; poses = fn(); res = r.clip(poses, loop, wind={'walk': (0, .0016, 0), 'run': (0, .0052, .0012)}.get(name, (0, .0003, 0))); n = len(res) + (1 if loop else 0); act = bpy.data.actions.new(name); ad.action = act; act.use_fake_user = True
        for b in r.names:
            q = []
            for i in range(n): Q = res[i % len(res)][0].get(b, np.eye(3)); q.append(Quaternion(Matrix((R0[b].T @ Q @ R0[b]).tolist()).to_quaternion()))
            for i in range(1, n):
                if q[i].dot(q[i - 1]) < 0: q[i].negate()
            tracks = [('rotation_quaternion', np.array([x[:] for x in q]))]
            if b == 'root': tracks.append(('location', np.array([R0[b].T @ res[i % len(res)][1] for i in range(n)])))
            if b == 'lids': tracks.append(('location', np.array([R0[b].T @ (np.array([0, -.016, -.010]) * poses[i % len(poses)]['blink']) for i in range(n)])))
            if b in ('grip.R', 'hilt'): sw = np.array([poses[i % len(poses)]['sword'] > .5 for i in range(n)], float); sw = sw if b == 'grip.R' else 1 - sw; tracks.append(('scale', np.repeat(np.maximum(sw, .001)[:, None], 3, 1)))
            pb = rig.pose.bones[b]; path = pb.path_from_id(); fr = np.arange(n, dtype=float)
            for prop, a in tracks:
                if np.ptp(a, axis=0).max() < 1e-6: a = a[[0, -1]]; ff = fr[[0, -1]]
                else: ff = fr
                for c in range(a.shape[1]):
                    fc = act.fcurve_ensure_for_datablock(rig, f'{path}.{prop}', index=c, group_name=b); fc.keyframe_points.add(len(ff)); fc.keyframe_points.foreach_set('co', np.stack([ff, a[:, c]], 1).ravel()); fc.keyframe_points.foreach_set('interpolation', [0 if prop == 'scale' else 1] * len(ff)); fc.update()
        act.frame_start, act.frame_end = 0, n - 1; act.use_frame_range = True; done[name] = act
    return done
