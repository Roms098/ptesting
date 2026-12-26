"""The five characters: what they wear, their hair, what they carry."""
import numpy as np
from kit import *
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter
from human import *

FR = .5  # column of the torso grid at the middle of the chest


class Char:
    def __init__(s, name, body, face, skin, hair):
        s.name, s.b, s.face, s.skin = name, body, face, skin; s.parts, s.tiles = [], {}
        s.tiles['skin'] = skin_tile(skin, face.get('shadow', '#d98f86')); s.tiles['lid'] = lid = Tile(96, 64, skin, rough=.6); lid.mix(smooth(.86, .95, lid.V), face.get('line', '#2a1a20')); lid.mix(smooth(.5, 0, lid.V) * .3, face.get('shadow', '#d98f86'))
        if hair:
            for i in range(3): s.tiles[f'hair{i}'] = hair_tile(*hair, seed=3 + i * 5)
            c = Tile(96, 96, hair[1], rough=.5); c.shade(.62); c.grain((3, 30), .25); s.tiles['cap'] = c
        s.chains = {}

    def add(s, *ps):
        for p in ps: s.add(*p) if isinstance(p, (list, tuple)) else s.parts.append(p)
        return s

    def both(s, *ps):
        for p in ps: s.both(*p) if isinstance(p, (list, tuple)) else s.parts.extend([p, p.mirror()])
        return s

    def head(s, sdf=None, paint=paint_face, ears=True):
        s.add(s.b.head_part(s.face, s.skin, sdf=sdf, paint=paint)); s.tiles['head'] = s.b.headtile
        if ears: s.add(s.b.ears('skin'))
        if s.face.get('adult'): s.b.face_sh = s.face['shadow'] if s.face.get('soft') else None; s.tiles['neckskin'] = s.b.necktile = Tile(512, 512, s.skin, rough=.62)
        s.add(s.b.lids(s.face, s.skin), s.b.neck_part('skin')); return s

    def chain(s, name, pts, parent, **k):
        """Bones along a path, moved later by the spring solver."""
        pts = np.asarray(pts, float); names = []
        for i in range(len(pts) - 1): n = f'{name}{i}'; s.b.J[n] = (tuple(pts[i]), tuple(pts[i + 1]), names[-1] if names else parent); names.append(n)
        s.chains[name] = dict(bones=names, **k); return names

    def locks(s, L, body=False, bones=('head',), seed=1, group='body', jitter=1.0):
        """L: (az, el, length, width, thick, dir(az), extras) rows. dir is degrees of heading: 0 = straight down the head."""
        r = rng(seed); B = s.b; out = []
        for q in L:
            az, el, ln, w, th, turn = q[:6]; k = dict(q[6]) if len(q) > 6 else {}
            az += r.normal() * 2.0 * jitter; el += r.normal() * 1.5 * jitter; ln *= 1 + r.normal() * .06 * jitter; turn += r.normal() * 5 * jitter
            root = B.on_head(az, el, k.pop('off0', .002)); n = B.nrm(root[None])[0]; dn = np.array([0, 0, -1.]); dn = norm(dn - n * (dn @ n)) if abs(n[2]) < .97 else np.array([np.sin(np.radians(az)), -np.cos(np.radians(az)), 0]); sd = np.cross(n, dn); a = np.radians(turn); d = dn * np.cos(a) + sd * np.sin(a) + n * k.pop('rise', .15)
            tip = k.pop('tip', .04); tw = k.pop('twist', 0); root_w = k.pop('root', .55); pk = k.pop('peak', .35)
            path = march(B.head_sdf, root, d, ln, n=k.pop('n', 13), body=B.body_sdf() if body else None, **k)
            bn = bones(path) if callable(bones) else list(bones)
            out.append(lock(path, w, th, B.nrm, f'hair{r.integers(3)}', bn, tip=tip, twist=tw, root=root_w, peak=pk, group=group))
        s.add(out); return out

    def done(s):
        s.b.finish(s.parts); return dict(name=s.name, parts=s.parts, tiles=s.tiles, J=s.b.J, chains=s.chains, k=s.b.k, body=s.b, **getattr(s, 'opt', {}))


def sword(c, tile_blade, tile_grip, L=.86, w=.021, guard=.085, curve_=0.0, group='weapon', bone='grip.R', knuckle=False):
    """Built along -Y from the right hand's grip bone."""
    a = np.array(c.b.J[bone][0]); t = np.linspace(0, 1, 26); y = -.055 - L * t; wd = w * np.where(t < .86, 1 - .18 * t, (1 - .18 * t) * np.sqrt(np.clip((1 - t) / .14, 0, 1)) + .0004); th = .0046 * (1 - .45 * t); z = curve_ * t ** 2
    # diamond section with a fuller
    sec = np.array([(-1, 0), (-.55, .62), (-.2, .72), (0, .45), (.2, .72), (.55, .62), (1, 0), (.55, -.62), (.2, -.72), (0, -.45), (-.2, -.72), (-.55, -.62), (-1, 0)])
    P = np.stack([sec[None, :, 1] * th[:, None], np.broadcast_to(y[:, None], (26, 13)), sec[None, :, 0] * wd[:, None] + z[:, None]], -1) + a
    out = [grid(capped(P), tile_blade, [bone], group=group)]
    g = np.linspace(-1, 1, 15); path = np.stack([0 * g, -.052 - .010 * g ** 2, g * guard], -1) + a; out.append(grid(tube(path, .0075 + .003 * np.abs(g) ** 3, 10, (1, 0, 0)), 'metal', [bone], group=group))
    h = np.linspace(0, 1, 14); path = np.stack([0 * h, -.046 + .135 * h, 0 * h], -1) + a; out.append(grid(tube(path, .0125 + .0016 * np.sin(h * 40) ** 2 - .002 * h, 12, (1, 0, 0)), tile_grip, [bone], group=group)); out.append(ball(a + [0, .098, 0], (.0145, .017, .0145), 'metal', [bone], 8, group=group))
    if knuckle: q = np.linspace(0, 1, 16); path = np.stack([0 * q, -.05 + .145 * q, -guard * .8 * np.sin(q * np.pi) ** .6 - .004], -1) + a; out.append(grid(tube(path, .0042, 8, (1, 0, 0)), 'metal', [bone], group=group))
    return out


def flow(seed, n, length, w=.026, th=.011, el=78, lift=.010, turn=18, off=.010, a0=-180, a1=180, skip=0, **k):
    """Long locks that start at the crown and run down over the skull, all round."""
    r = rng(seed); out = []
    for i in range(n):
        az = a0 + (a1 - a0) * (i + .5 * (seed % 2)) / n
        if abs((az + 180) % 360 - 180) < skip: continue
        q = dict(grav=.8, stiff=.66, lift=lift, rise=.2, off=off, root=.85, peak=.45, n=15, off0=.008); q.update(k); out.append((az, el + r.uniform(-6, 6), length(abs((az + 180) % 360 - 180)) * r.uniform(.9, 1.1), w * r.uniform(.85, 1.15), th, r.uniform(-turn, turn), q))
    return out


def ring(b, z0, z1, off0, r1, rows=26, seg=96, a0=-180, a1=180, waves=0, amp=.012, bell=1.0, hemf=None, ry=1.0, seed=0, cy1=None, amp0=0.0):
    """Skirt or coat tail. Angle 0 is the front, + the character's left. r1 = half-width at the hem."""
    t = np.linspace(0, 1, rows)[:, None]; a = np.radians(np.linspace(a0, a1, seg + 1))[None]; q = b.t(z0); k = t ** bell; rx = lerp(q[0] + off0, r1, k); r2 = lerp(q[1] + off0, r1 * ry, k); w = np.sin(a * waves + seed + .5 * np.sin(a * 3 + seed)) if waves else 0 * a
    s = 1 + (amp0 + amp * t ** .8) * w / rx; z = z0 + (z1 - z0) * t * (1 if hemf is None else hemf(np.degrees(a))) - 0 * a
    P = np.stack([np.sin(a) * rx * s, -np.cos(a) * r2 * s + lerp(q[2], q[2] if cy1 is None else cy1, k), z * np.ones_like(a)], -1)
    if a1 - a0 >= 360: P[:, -1] = P[:, 0]
    return P


def hang(c, name, b, P, n, m=3, a0=-180, a1=180, parent='hips', closed=True, **k):
    """Bone chains down a skirt grid plus smooth weights between neighbours."""
    R, C = P.shape[:2]; cols = np.linspace(0, C - 1, n + 1)[:-1] if closed else np.linspace(0, C - 1, n); rows = np.linspace(0, R - 1, m + 1); names = []
    for i, col in enumerate(cols): names.append(c.chain(f'{name}{i}_', [P[int(r_), int(col)] for r_ in rows], parent, cloth=1, **k))
    bn = [parent] + [x for q in names for x in q]; W = np.zeros((R, C, len(bn))); x = np.arange(C) / (C - 1) * (n if closed else n - 1); lo = np.floor(x).astype(int); f = x - lo; hi = (lo + 1) % n if closed else np.minimum(lo + 1, n - 1); lo = lo % n if closed else np.minimum(lo, n - 1)
    y = np.arange(R) / (R - 1) * m
    for j in range(m + 1):
        g = np.clip(1 - np.abs(y - .5 - (j - 1)), 0, 1)
        if j == 0: g = np.clip(.5 - y, 0, 1)
        if j == m: g = np.where(y > m - .5, 1, g)
        for col in range(C):
            if j == 0: W[:, col, 0] += g
            else: W[:, col, 1 + lo[col] * m + j - 1] += g * (1 - f[col]); W[:, col, 1 + hi[col] * m + j - 1] += g * f[col]
    return bn, (W / np.maximum(W.sum(-1, keepdims=True), 1e-9)).reshape(-1, len(bn))


def tail(c, path, n, w, th, spread, bones, seed=1, tiles='hair', r0=.3, end=.12, flick=.03, nrm=None):
    """A bundle of locks along one curve: ponytail or tuft."""
    r = rng(seed); path = np.asarray(path, float); f = PchipInterpolator(np.linspace(0, 1, len(path)), path, axis=0); out = []
    for i in range(n):
        a = TAU * i / n + r.uniform(-.3, .3); q = r.uniform(.45, 1); L = r.uniform(.72, 1.0); t = np.linspace(0, L, 18); p = f(t); T, B, N = frames(p, (0, 1, .2)); g = spread * q * (r0 + (1 - r0) * np.sin(np.clip(t * 1.25, 0, 1) * np.pi) ** .8 + end * t); ph = a + r.uniform(-.8, .8) * t
        p = p + B * (np.cos(ph) * g)[:, None] + N * (np.sin(ph) * g)[:, None] + np.outer(t ** 3, r.normal(size=3) * flick); ctr = lambda x, a=a: norm(x - f(np.clip(np.linspace(0, L, len(x)), 0, 1)) + 1e-6)
        out.append(lock(p, w * r.uniform(.8, 1.2), th, ctr, f'{tiles}{r.integers(3)}', bones, root=.5, peak=.4, tip=.03))
    c.add(out)


def basics(c):
    T = c.tiles; m = T['metal'] = Tile(96, 96, '#c9a258', rough=.32, metal=.9); m.grain((8, 8), .15).edge(.15, .3)
    s = T['steel'] = Tile(96, 512, '#c3cad6', rough=.24, metal=.92); s.grain((30, 4), .10); s.mix(bump(s.U, .22, .06) + bump(s.U, .73, .06), '#8a93a6', z=-.004); s.mix(smooth(.95, 1, np.abs(s.U * 2 % 1 - .5) * 2) * .6, '#eef3fb'); s.mix(smooth(.60, .72, fbm(512, 96, (30, 5), 8, 4)) * .25, '#6a6470', rough=.5)
    g = T['grip'] = Tile(64, 128, '#3b2a26', rough=.7); g.mix((np.sin((g.V * 9 + g.U) * TAU) > .55), '#1f1514', z=-.004)
    T['sole'] = Tile(64, 64, '#1c1719', rough=.9); T['sole'].grain((6, 6), .2)
    return T


def messy(c):
    """The hero's black, tousled hair: flicked ends, long broken fringe, stray loops at the crown."""
    r = rng(12); L = flow(4, 18, lambda a: .255 if a > 110 else .20 if a > 60 else .165, w=.024, turn=24, out=.30, stiff=.70) + flow(7, 15, lambda a: .185 if a > 90 else .15, w=.022, el=68, lift=.018, turn=34, off=.015, out=.55, stiff=.72)
    L += flow(3, 9, lambda a: .125, w=.022, el=86, lift=.020, turn=40, off=.016, out=.45, stiff=.74)
    for az in np.linspace(112, 248, 9): L.append((az, -14, .095, .016, .008, r.uniform(-14, 14), dict(grav=.7, stiff=.6, out=.50, root=.8)))
    for az, el, ln, t in ((-68, 24, .125, -8), (-86, 20, .120, 0), (68, 24, .125, 8), (86, 20, .120, 0)): L.append((az, el, ln, .014, .007, t, dict(grav=.8, stiff=.6, root=.8, out=.25)))
    for az, el, ln, w, t, o in ((-58, 52, .160, .018, 12, .3), (-43, 56, .150, .020, 10, 0), (-29, 58, .142, .020, -4, 0), (-13, 60, .146, .019, 12, 0), (2, 60, .152, .018, -14, 0), (16, 58, .142, .020, 8, 0), (30, 57, .144, .020, -9, 0), (45, 55, .150, .019, 6, 0), (60, 52, .158, .018, -8, .3), (-34, 64, .166, .011, -24, 0), (9, 66, .170, .010, 22, 0), (37, 64, .158, .011, 26, 0), (-6, 64, .168, .009, -30, 0), (22, 64, .164, .008, -20, 0)):
        L.append((az, el, ln, w, .009, t, dict(grav=.75, stiff=.72, lift=.012, rise=.30, off=.008, root=.8, peak=.25, out=o)))
    for az, el, t, ln in ((-140, 60, 60, .10), (120, 56, -70, .10), (170, 62, 40, .09), (-100, 46, 60, .10), (92, 46, -50, .10), (-150, 20, 40, .09), (150, 16, -40, .09)): L.append((az, el, ln, .010, .006, t, dict(grav=.25, stiff=.86, rise=.45, out=.6, off0=.016, root=.8)))
    for az, t, k in ((-28, 120, 1), (34, -130, -1)): L.append((az, 82, .135, .0065, .005, t, dict(grav=.2, stiff=.86, rise=1.4, off0=.014, root=.8, curl=lambda t_, k=k: (k * .16 * t_, -.10 * t_, -.34 * t_))))
    c.locks(L, body=True)


def ink_hair(c, black='#15141c', grey='#2a2934', hi='#3d3c4c', n=6):
    """Comic hair: each lock is black with one big grey patch that ends in points, cut by a few tapered black strokes."""
    for i in range(n):
        t = c.tiles[f'hair{i}'] = Tile(128, 384, black, rough=.95); r = rng(40 + i); u = (t.U - .25) / .25; v = t.V; side = r.choice([-1, 1])           # u: -1..1 over the outer face
        cen = side * (.16 + .10 * np.sin(v * 5 + i)); a, b = r.uniform(.05, .12), r.uniform(.66, .84); wd = .74 * np.sin(np.pi * np.clip((v - a) / (b - a), 0, 1)) ** .55
        jag = .10 * np.abs(((u * 2.6 + r.random()) % 1) - .5) * 2; on = smooth(-.02, .02, wd - np.abs(u - cen)) * smooth(-.004, .004, v - a - jag) * smooth(-.004, .004, b - jag * 1.6 - v); t.mix(on, grey)
        if i % 3 == 0: t.mix(on * smooth(-.02, .02, wd * .42 - np.abs(u - cen - side * .22)) * smooth(-.006, .006, v - a - .10 - jag) * smooth(-.006, .006, b - .26 - jag * 2 - v), hi)
        t.r = np.clip(.35 + .5 * np.abs(((t.U * 4 + r.random()) % 1) - .5) * 2 * r.uniform(.6, 1), 0, 1)                   # breaks up the shine ring
        for _ in range(2): x0, v0, ln = r.uniform(-.6, .6), r.uniform(.0, .45), r.uniform(.25, .45); q = np.clip((v - v0) / ln, 0, 1); t.mix(smooth(-.012, .012, .085 * np.sin(np.pi * q) - np.abs(u - x0 - .18 * side * q)) * (q > 0) * (q < 1), black)
    c.tiles['cap'] = Tile(32, 32, black, rough=.95)


# locks drawn over the cover: pixel paths, width in pixels, how far they sit off the scalp
COVER = [
    # lower layer first: his right side of the fringe
    ([(330, 250), (200, 400), (150, 560), (150, 700), (212, 868)], 62, .000), ([(330, 255), (235, 410), (215, 580), (265, 725), (335, 822), (408, 836)], 70, .003),
    ([(335, 255), (262, 400), (262, 560), (322, 690), (404, 768)], 68, .005), ([(340, 255), (300, 400), (330, 545), (388, 665), (432, 748)], 58, .004),
    ([(320, 285), (215, 325), (145, 350), (100, 412)], 28, .010), ([(350, 250), (240, 325), (155, 312), (104, 216)], 66, .014),
    # between and over the eyes
    ([(355, 255), (385, 380), (455, 520), (522, 640), (536, 716), (508, 790)], 60, .007), ([(360, 250), (420, 360), (510, 500), (575, 610), (625, 668), (700, 700)], 58, .006),
    ([(365, 248), (450, 345), (570, 480), (645, 590), (690, 650), (762, 690)], 62, .009), ([(370, 246), (480, 330), (625, 470), (735, 580), (800, 650), (826, 726)], 66, .008),
    # his left, brushed outwards
    ([(380, 245), (540, 290), (700, 445), (810, 600), (880, 725), (938, 852)], 74, .006), ([(385, 242), (570, 270), (750, 420), (862, 580), (960, 684), (1036, 772)], 76, .009), ([(390, 240), (600, 250), (785, 390), (905, 540), (1000, 626), (1082, 634)], 78, .012),
    ([(395, 236), (610, 222), (805, 325), (935, 440), (1035, 520), (1128, 498)], 76, .013), ([(400, 232), (630, 190), (830, 285), (955, 350), (1062, 312)], 66, .015), ([(405, 226), (610, 150), (790, 185), (915, 262), (1035, 330), (1076, 256)], 72, .017),
    ([(400, 222), (520, 135), (680, 108), (800, 142), (866, 92)], 56, .015), 
    # crown loop and flyaways
    ([(400, 226), (300, 218), (246, 186), (290, 128), (400, 88), (572, 104)], 62, .012), ([(398, 226), (408, 160), (500, 104), (592, 28)], 26, .010), ([(410, 200), (450, 110), (540, 40), (655, 20)], 11, .008),
]


def swept(c, seed=5, cover=None, px=(600, 1110, .000262, -.112), wh=(-.040, -.012), tiers=None, free=(), nape=True, gain=1.75):
    """The cover's hair. The front is traced; sides and back carry the same sweep round the head."""
    b = c.b; r = rng(seed); S = b.hs; O = np.array([0, .014, .036]); R = np.array([.0900, .1060, .1000]); out = []
    def add(p, w, k=None, th=.10, root=.45, peak=.42, tip=.015, up=.018):
        nf = lambda x: norm((x - b.hc - O * S - [0, 0, -up]) / R ** 2); q = lock(p, w, w * th + .0016, nf, f'hair{r.integers(6) if k is None else k}', ['head'], root=root, peak=peak, tip=tip, seg=8, pw=1.25, mat='hair', group='hair'); q.n = nf(q.v); c.add(q)
    def spline(K, n=20): K = np.asarray(K, float); s_ = np.r_[0, np.cumsum(np.linalg.norm(np.diff(K, axis=0), axis=1))]; s_ /= s_[-1]; g = np.linspace(0, 1, 80); t = np.linspace(0, 1, n); return np.stack([np.interp(t, g, np.r_[y[:1], gaussian_filter(np.r_[2 * y[0] - y[12:0:-1], y, 2 * y[-1] - y[-2:-14:-1]], 5)[12:-12][1:-1], y[-1:]]) for y in (np.interp(g, s_, K[:, i]) for i in range(K.shape[1]))], 1)
    def hull(x, z, off): k = R + off; zz = np.maximum(z - O[2], 0) / k[2]; s2 = 1 - (x / k[0]) ** 2 - zz ** 2; return O[1] - k[1] * np.sqrt(np.maximum(s2, 0)) + .05 * np.maximum(-s2, 0) + .10 * np.maximum(-.01 - z, 0) - .0
    def around(a, z, off, drift=0):                                                                                     # azimuth, height -> point on the hair volume
        k = R + off; zz = np.clip((z - O[2]) / k[2], -1, 1); rr = np.where(z > O[2], np.sqrt(np.maximum(1 - zz ** 2, 0)), 1 - .16 * np.clip((O[2] - z) / .10, 0, 1.4) ** 1.4); return np.stack([np.sin(a) * k[0] * rr, -np.cos(a) * k[1] * rr + O[1], z], -1)
    wh = np.array(wh)                                                                                      # the whorl every lock starts from
    def side(a, z1, w, off, turn, flick, n=20, z0=.1335):
        t = np.linspace(0, 1, n); a_ = np.radians(a) + np.radians(turn) * (t ** 1.3 - .75); z = z0 + (z1 - z0) * (.16 * t + .84 * t ** 1.7); P = around(a_, np.minimum(z, O[2] + .985 * (R[2] + off)), off); k = (1 - t)[:, None] ** 3; P[:, :2] = P[:, :2] * (1 - k) + wh * k
        d = np.stack([np.sin(a_), -np.cos(a_), 0 * a_], 1); s_ = np.stack([np.cos(a_), np.sin(a_), 0 * a_], 1) * np.sign(turn); e = (smooth(.55, 1, t) ** 1.6)[:, None]; add((P + (d * flick + s_ * flick * .7 + np.array([0, 0, flick * .30])) * e) * S + b.hc, w * S)
    J = lambda s_: r.normal() * s_
    if tiers: tiers(side, add, r)
    else:
        for a in np.linspace(64, 296, 12): side(a + J(3), -.054 + J(.008), .0330, .001, 16 * (1 if a < 180 else -1), .004)                   # under layer
        for a in np.linspace(68, 292, 10): side(a + J(4), -.026 + J(.010), .0340, .008, 30 * (1 if a < 190 else -1), .018 + .008 * r.random())
        for a in np.linspace(84, 276, 8): side(a + J(4), .006 + J(.012), .0330, .015, 38 * (1 if a < 200 else -1), .024 + .010 * r.random())
        for a in np.linspace(105, 262, 5): side(a + J(5), .044 + J(.010), .0300, .021, 44 * (1 if a < 200 else -1), .022 + .010 * r.random())
    for K, w, off in cover or COVER:                                                                                            # pixels -> head space
        p = spline(K); x = (p[:, 0] - px[0]) * px[2]; z = px[3] + (px[1] - p[:, 1]) * px[2]; y = hull(x, z, off); y = gaussian_filter(y, 1.2, mode='nearest'); add(np.stack([x, y, z], 1) * S + b.hc, w * px[2] * .5 * (gain if w > 40 * .000262 / px[2] else 1.3) * S, th=.10, peak=.46)
    # nape: black points that rest on the fur
    for K, w in free: p = spline(K); add(p * S + b.hc, w * S, th=.16)                                                   # locks given straight in head space
    for a in np.linspace(104, 256, 8) if nape else (): t = np.linspace(0, 1, 16); a_ = np.radians(a + 14 * np.sign(180 - a) * t ** 2); z = -.030 - (.092 + .016 * r.random()) * t; k = .80 - .10 * np.sin(np.pi * np.minimum(t * 1.2, 1)) + .16 * smooth(.6, 1, t); add(np.stack([np.sin(a_) * .080 * k, -np.cos(a_) * .092 * k + .016, z], 1) * S + b.hc, .0190 * S, 0, root=.9)


# ---------------------------------------------------------------- 1. the summoned hero
def hero():
    b = Body(1.78, wide=1.0, head=1.10)
    face = dict(ex=.0335, ez=-.012, ew=.034, eh=.0122, tilt=.19, eye=('#1f1a22', '#3d333f', '#85788a'), iris=.70, brow=.0195, browtilt=.46, browth=.0052, browc='#141016', mouth=.0140, mouthc=-.0006, lash=.0036, flick=.5, dirt=1,
                marks=[(.043, -.034, .013, -.5), (-.050, -.040, .010, .5)])
    c = Char('hero', b, face, '#f3cfb9', ('#0b0a10', '#1b1a24', '#59607e')); T = basics(c); c.head()
    b.cap  # hair
    c.add(b.cap('cap', front=.060, side=-.004, back=-.080, temple=.030))
    messy(c)

    # beige short-sleeved shirt, open collar, dirt and blood from the first fight
    S = lambda w, h: Tile(w, h, '#cdbfae', rough=.86)
    Ft = lambda V, U: folds(U, V, 5, 6, 3, 2.2) * (smooth(.75, .2, V) * .8 + .3)
    P = b.torso(.835, 1.462, 56, off=lambda z: .010 + .016 * smooth(1.18, .86, z) - .004 * smooth(1.42, 1.46, z), F=Ft, amp=.009)
    # V opening: pull the top front edge down
    col = np.abs(np.linspace(0, 1, 65) - .5); drop = .115 * smooth(.115, 0, col) ** .9
    zt = P[..., 2]; k = np.clip((zt - 1.20) / (1.462 - 1.20), 0, 1); new = np.where(zt < 1.20, zt, 1.20 + k * (1.462 - 1.20 - drop[None])); q = b.t(new); q0 = b.t(zt); P[..., 0] *= (q[..., 0] + .012) / (q0[..., 0] + .012); P[..., 1] = (P[..., 1] - q0[..., 2]) * (q[..., 1] + .012) / (q0[..., 1] + .012) + q[..., 2]; P[..., 2] = new
    t = T['shirt'] = S(768, 512); t.weave(110, .012); t.fold(folds(t.U, t.V, 5, 6, 3, 2.2) * (smooth(.75, .2, t.V) * .8 + .3), .34, '#7b6a78'); t.grain((5, 8), .06, 9)
    t.band(.475, .525, '#d6c9b8', axis='u', z=.004); t.stitch(.480, '#9d8d7d', 80, .0018, 'u'); t.stitch(.520, '#9d8d7d', 80, .0018, 'u'); t.band(-.1, .035, '#c4b5a3', z=.003); t.stitch(.042, '#9d8d7d', 110)
    for v in (.10, .25, .40, .55, .69): d = np.hypot((t.U - .5) * 1.5, t.V - v); t.mix(1 - smooth(.009, .011, d), '#6d5a4a', z=.006, rough=.4); t.mix(1 - smooth(.0015, .0025, np.hypot((np.abs(t.U - .5) - .0022) * 1.5, t.V - v)), '#2c221d')
    px = smooth(.0, .006, np.minimum.reduce([t.U - .585, .665 - t.U, t.V - .60, .765 - t.V])); ring = px * (1 - smooth(.006, .014, np.minimum.reduce([t.U - .585, .665 - t.U, t.V - .60, .765 - t.V]))); t.mix(px, '#d2c5b4', z=.003); t.mix(ring * .5, '#8f7f70')   # chest pocket
    t.blood(3, [(.40, .74, .10), (.57, .42, .09), (.44, .30, .07), (.62, .20, .05), (.86, .5, .06)]); t.mix(smooth(.60, .74, fbm(t.h, t.w, (4, 6), 21, 4)) * .30, '#8d745f')
    c.add(grid(hem(P, .005, .03, 'start'), 'shirt', b.TOR))
    col_c = []                                                                                          # collar: a band that folds over
    a = np.linspace(-.86, .86, 41) * np.pi; zc = 1.462 - .085 * smooth(.50, .98, np.abs(a) / np.pi / .88) ** 1.2
    for k, (dr, dz) in enumerate(((-.004, .000), (.001, .020), (.008, .026), (.018, .016), (.030, -.010), (.036, -.026))):
        q = b.t(np.clip(zc, 1.36, 1.47)); lap = 1 + .55 * smooth(.62, .97, np.abs(a) / np.pi / .88) * (k > 2); x = np.sin(a) * (q[:, 0] + .010 + dr); y = np.cos(a) * (q[:, 1] + .010 + dr) + q[:, 2]; col_c.append(np.stack([x, y - .004 * (k > 2), zc + dz * (lap if dz < 0 else 1)], -1))
    t = T['collar'] = S(256, 64); t.weave(60, .012); t.edge(.08, .18); t.stitch(.90, '#9d8d7d', 60, .02)
    c.add(shell(np.stack(col_c), .003, 'collar', ['chest', 'neck'], (0, .012, 1.44)))
    Fs = lambda V, U: folds(U, V, 12, 5, 2, 2.4)
    t = T['sleeve'] = S(256, 256); t.weave(60, .012); t.fold(folds(t.U, t.V, 12, 5, 2, 2.4), .34, '#7b6a78'); t.band(.80, 1.1, '#c4b5a3', z=.004); t.stitch(.82, '#9d8d7d', 60); t.blood(6, [(.3, .5, .13), (.75, .3, .10)]); t.mix(smooth(.12, 0, t.V) * .3, '#7b6a78')
    c.both(grid(hem(b.sleeve(-.045, .165, lambda x: .009 + .016 * smooth(0, .165, x), 26, F=Fs, amp=.006, droop=.012), .004, .03), 'sleeve', ['chest', 'shoulder.L', 'upperarm.L']))
    c.both(grid(b.sleeve(.05, .485, 0, 40), 'skin', b.ARM), b.hand('skin'))
    c.add(ball((0, 0, 0), .001, 'skin', ['head']) if False else [])

    # black trousers, belt under the shirt, plain shoes
    Fl = lambda V, U: folds(U, V, 31, 7, 2, 5) * (bump(V, .52, .10) + bump(V, .93, .10) * 1.2 + bump(V, .02, .10) + .15)
    t = T['trouser'] = Tile(384, 768, '#2e2b36', rough=.88); t.weave(90, .02); t.fold(Fl(t.V, t.U), .5, '#101018'); t.c += (np.clip(Fl(t.V, t.U), 0, 1) * .10)[..., None]; t.stitch(.004, '#4a4654', 120, .002, 'u'); t.stitch(.5, '#4a4654', 120, .002, 'u'); t.mix(smooth(.60, .72, fbm(768, 384, (12, 6), 5)) * smooth(.6, .9, t.V) * .35, '#5d5049')
    c.both(grid(hem(b.leg(.965, .070, lambda z: .007 + .012 * smooth(.35, .08, z), 70, F=Fl, amp=.007), .004, .03), 'trouser', ['hips', 'thigh.L', 'shin.L', 'foot.L']))
    t = T['shoe'] = Tile(256, 256, '#211f24', rough=.42); t.grain((8, 8), .10); t.mix(smooth(.60, .72, fbm(256, 256, (10, 10), 3)) * .3, '#6b5c50'); t.band(.68, .70, '#3a363e', z=.004)
    for v in (.33, .39, .45, .51): t.mix((np.abs(t.V - v) < .010) & (np.abs(t.U - .5) < .11), '#5a5560', z=.006)
    c.add(grid(b.torso(.845, .985, 14, off=.006), 'trouser', ['hips', 'thigh.L', 'thigh.R']))
    c.both(b.shoe('shoe', high=.085))
    c.add(sword(c, 'steel', 'grip', L=.80, w=.022, guard=.090)); return c.done()


# ---------------------------------------------------------------- 2. the guide fairy
def fairy():
    b = Body(1.50, female=True, head=1.24, bust=.020, waist=.97, arm=.88, leg=.90)
    face = dict(ex=.0345, ez=-.0215, ew=.0400, eh=.0235, tilt=.10, eye=('#5a0f1c', '#b3202f', '#ff7a6a'), iris=.62, irisw=.88, brow=.0290, browtilt=.12, browth=.0034, browc='#1b161f', mouth=.0095, mouthc=.0008, lash=.0044, flick=1.1, blush='#ef9a94', lip='#e08a8a')
    c = Char('fairy', b, face, '#f8ddd2', ('#08070c', '#18161f', '#5b5f80')); T = basics(c); c.head(); T['silver'] = Tile(64, 64, '#c9cbd6', rough=.3, metal=.85)
    c.add(b.cap('cap', front=.062, side=.000, back=-.085, temple=.034))
    L = flow(4, 19, lambda a: .200 if a > 60 else .15, w=.026, turn=6, stiff=.6, skip=48)
    for az in np.linspace(-46, 46, 9): L.append((az, 60, .150 - .010 * np.cos(np.radians(az * 2)), .0175, .008, az * -.08, dict(grav=.85, stiff=.66, lift=.011, rise=.25, off=.008, root=.8, peak=.3, tip=.10)))
    for az, ln, w in ((-60, .235, .016), (60, .235, .016), (-70, .260, .013), (70, .260, .013), (-52, .20, .010), (52, .20, .010)): L.append((az, 52, ln, w, .008, 0, dict(grav=.9, stiff=.62, lift=.008, rise=.2, off=.010, root=.8)))
    for az, t in ((-10, -30), (16, 34), (-4, 20)): L.append((az, 72, .165, .008, .006, t, dict(grav=.7, stiff=.7, lift=.018, rise=.3, off=.013)))
    c.locks(L, body=True)
    # looped ribbon "ears" and the two long plaits
    T['ribbon'] = t = Tile(128, 128, '#1c1822', rough=.5); t.fold(folds(t.U, t.V, 4, 5, 2, 3), .4, '#0a0810'); t.edge(.06, .4); t.mix(bump(t.V, .93, .025), '#6f6a80')
    rt = b.on_head(52, 50, .012); u = np.linspace(-1, 1, 13)[None]; v = np.linspace(0, 1, 14)[:, None]; wd = .036 * np.sin(np.pi * np.clip(v * .93 + .07, 0, 1)) ** .75 * (1 - .35 * v)
    for k, (lean, sz) in enumerate(((.42, 1.0), (.95, .66))):
        ax = np.array([np.sin(lean), .10, np.cos(lean)]); sd = np.array([np.cos(lean) * .75, .55, -np.sin(lean) * .75]); fr = norm(np.cross(ax, sd)); L_ = .125 * sz; P = rt + ax * (v * L_)[..., None] + sd * (u * wd * sz)[..., None] + fr * ((u ** 2 - 1) * -.014 * sz * np.sin(np.pi * v))[..., None]; c.both(shell(P, .004, 'ribbon', ['head'], rt + ax * .06 - fr * .3))
    c.both(ball(rt, (.017, .015, .016), 'ribbon', ['head'], 8), ball(rt + [.004, -.016, .002], (.007, .005, .007), 'silver', ['head'], 6))
    s0 = b.on_head(104, -6, .010); pts = np.array([s0, s0 + [.030, .006, -.045], s0 + [.058, .006, -.13], s0 + [.074, .000, -.24], s0 + [.080, -.004, -.36], s0 + [.078, -.004, -.48], s0 + [.074, .000, -.60], s0 + [.070, .002, -.70]])
    bn = c.chain('plait.L', pts, 'head', stiff=.10, damp=.90); c.b.J.update({n.replace('.L', '.R'): ((-a[0], *a[1:]), (-e[0], *e[1:]), p.replace('.L', '.R')) for n, (a, e, p) in list(c.b.J.items()) if n.startswith('plait.L')}); c.chains['plait.R'] = dict(c.chains['plait.L'], bones=[n.replace('.L', '.R') for n in bn])
    c.both(braid(pts, .0165, 'hair1', bn, 9.5, taper=lambda t: 1.05 - .35 * t))
    e = pts[-1]; c.both(grid(tube([e + [0, 0, .012], e, e + [0, 0, -.012]], .0165, 12), 'ribbon', bn[-1:]))
    for i in range(7): a = TAU * i / 7; q = np.linspace(0, 1, 8)[:, None]; p = e + np.array([np.cos(a), np.sin(a), 0]) * .012 * np.sin(q * 2.4) + np.array([0, 0, -.095]) * q; c.both(lock(p, .009, .005, lambda x, a=a: np.broadcast_to([np.cos(a), np.sin(a), 0.], x.shape), 'hair1', bn[-1:]))

    # corset dress
    t = T['bodice'] = Tile(768, 384, '#24202c', rough=.58); t.weave(120, .015); t.mix(smooth(.50, .75, fbm(384, 768, (6, 12), 4, 4)) * .35, '#3a3346'); t.fold(folds(t.U, t.V, 9, 5, 3, 2) * .6, .45, '#0b0910')
    for u in (.36, .42, .58, .64, .20, .80): t.band(u - .0028, u + .0028, '#8f8aa3', axis='u', z=.004, soft=.0012); t.stitch(u + .008, '#5b566e', 60, .0012, 'u')
    t.mix(smooth(.040, .036, np.abs(t.U - .5)), '#15121b', z=-.003)
    for v in np.arange(.10, .88, .085): d = np.abs(np.abs(t.U - .5) - .034); t.mix(1 - smooth(.004, .006, np.hypot(d * 2, t.V - v)), '#d5d6e2', z=.006, metal=.8, rough=.3); t.mix((np.abs(t.V - v - (t.U - .5) * 1.1) < .008) & (np.abs(t.U - .5) < .033), '#cfcddb', z=.005); t.mix((np.abs(t.V - v + (t.U - .5) * 1.1) < .008) & (np.abs(t.U - .5) < .033), '#b9b6c9', z=.004)
    t.band(.945, 1.1, '#e9e6ee', z=.004)
    P = b.torso(1.015, 1.345, 40, off=lambda z: .006 + .004 * smooth(1.10, 1.02, z)); col = np.abs(np.linspace(0, 1, 65) - .5); dip = .014 * bump(col, 0, .035) - .010 * bump(col, .085, .05) + .03 * smooth(.22, .42, col); k = smooth(1.18, 1.345, P[..., 2]); P[..., 2] -= k * dip[None]
    c.add(grid(P, 'bodice', b.TOR[:6]))
    lace = T['lace'] = Tile(512, 64, '#efecf3', rough=.85); lace.fold(np.sin(lace.U * TAU * 40) * .8, .35, '#8a84a4', .002); lace.mix(((np.hypot(((lace.U * 40) % 1 - .5) * .6, lace.V - .70)) < .10), '#9a94b0'); lace.mix(smooth(.12, 0, lace.V) * .5, '#8a84a4')
    top = P[-1]; q = np.linspace(0, 1, 6)[:, None, None]; nn = norm((top - top.mean(0)) * [1, 1, 0]); wv = np.sin(np.linspace(0, 1, 65) * TAU * 22)[None, :, None]; c.add(grid(top[None] + nn[None] * (.002 + .010 * q + .004 * wv * q) + np.array([0, 0, 1]) * (.020 * np.sin(q * 1.9)), 'lace', ['chest', 'spine']))
    # halter straps, choker
    for sgn in (1,):
        p0 = top[int(.5 * 64 + 9)]; Q = []
        for i in np.linspace(0, 1, 16): z = lerp(p0[2] - .01, 1.462, i); qq = b.t(z); x = lerp(p0[0], qq[0] * .96, i ** .8); Q.append([x, -np.sqrt(max(1 - (x / (qq[0] + .004)) ** 2, 0)) * (qq[1] + .004) + qq[2] - .012 * (1 - i) - b.bust * .4 * (1 - i) ** 2, z])
        c.both(grid(tube(Q, .010, 10, (0, -1, .3), .3), 'ribbon', ['chest', 'neck']))
    c.add(grid(hem(hem(b.torso(1.462, 1.505, 8, off=.0035, seg=40), .002, .004), .002, .004, 'start'), 'ribbon', ['chest', 'neck']), ball((0, float(b.t(1.482)[2] - b.t(1.482)[1]) - .006, 1.482), (.009, .005, .011), 'gem', ['neck'], 8)); T['gem'] = Tile(32, 32, '#c0182c', rough=.12)
    # skirt: three frilled tiers with pale lace edges, moving on bone chains
    t = T['skirt'] = Tile(1024, 256, '#26222f', rough=.72); t.fold(np.sin(t.U * TAU * 26 + 1.2 * np.sin(t.U * TAU * 3)) * (.3 + .7 * t.V), .55, '#09070d', .003); t.mix(smooth(.52, .72, fbm(256, 1024, (4, 30), 8, 4)) * .25, '#40384f'); t.band(.90, .915, '#a9a3bf', z=.002); t.band(.94, 1.1, '#e9e6ee', z=.003)
    Ps = []
    for i, (z1, r1, off, sd) in enumerate(((.735, .262, .016, 0), (.695, .280, .010, 0), (.660, .278, .002, 0))):
        P = ring(b, 1.045 - .012 * i, z1, off, r1, 22, 156, waves=26, amp=.016, bell=.72, seed=sd, hemf=lambda a: 1 + .02 * np.cos(np.radians(a * 5))); Ps.append(P)
        if i == 0: bn, W = hang(c, 'skirt', b, P, 8, 3, stiff=.22, damp=.86)
        c.add(grid(P, 'skirt' if i < 2 else 'petti', bn, weights=(bn, W)))
    t = T['petti'] = Tile(1024, 256, '#e4e0ea', rough=.85); t.fold(np.sin(t.U * TAU * 26), .5, '#847da0', .003); t.stitch(.93, '#8a84a4', 200, .008)
    P = ring(b, 1.075, 1.010, .010, .185, 8, 120, waves=20, amp=.007); c.add(grid(P, 'skirt', ['hips', 'spine']))
    # back bow
    u = np.linspace(-1, 1, 13)[None]; v = np.linspace(0, 1, 14)[:, None]
    for sx in (1,):
        o = np.array([.0, b.t(1.05)[1] + .018, 1.05]); ax = np.array([.92, .18, .30]); sd = np.array([-.25, .25, .92]); fr = norm(np.cross(ax, sd)); wd = .050 * np.sin(np.pi * np.clip(v * .85 + .10, 0, 1)) ** .6; P = o + ax * (v * .115)[..., None] + sd * (u * wd)[..., None] - fr * ((1 - u ** 2) * .022 * np.sin(np.pi * v))[..., None]; c.both(shell(P, .004, 'ribbon', ['hips'], o + ax * .05 + fr * .3))
        P = o + np.array([.45, .30, -.85]) * (v * .24)[..., None] + np.array([.8, .1, .5]) * (u * (.014 + .020 * v))[..., None]; c.both(grid(P, 'ribbon', ['hips'], center=o - [0, .3, 0]))
    c.add(ball(np.array([0, b.t(1.05)[1] + .022, 1.05]), (.018, .014, .018), 'ribbon', ['hips'], 8))
    # opera gloves with lace, stockings, heels
    t = T['glove'] = Tile(384, 192, '#211d29', rough=.45); t.c = np.swapaxes(t.c, 0, 0); t.fold(folds(t.U, t.V, 14, 5, 2, 4), .45, '#0a080e'); t.mix(bump(t.U, .3, .06) * .35, '#6f688a'); t.band(-.1, .05, '#8f8aa3', z=.003)
    c.both(grid(b.sleeve(-.02, .20, 0, 20), 'skin', b.ARM[1:3]), grid(b.sleeve(.125, .485, .004, 46, F=lambda V, U: folds(U, V, 14, 5, 2, 4), amp=.0025), 'glove', b.ARM[2:]), b.hand('gloveh', .0016)); T['gloveh'] = Tile(64, 64, '#26222f', rough=.45)
    R = b.sleeve(.120, .150, .005, 6, 64); ax_ = R.mean(1, keepdims=True); q = np.linspace(0, 1, 6)[:, None, None]; w_ = np.sin(np.linspace(0, 1, 65) * TAU * 14)[None, :, None]; c.both(grid(np.concatenate([R[:1] + (R[:1] - ax_[:1]) * (q * .34 + .06 * w_ * q) + np.array([-1, 0, 0]) * q * .026]), 'lace', b.ARM[1:3], center=ax_[0, 0]))
    c.both(grid(b.leg(.96, .55, .0, 26), 'skin', b.LEG[:2]))
    t = T['stocking'] = Tile(256, 512, '#1d1a24', rough=.42); t.mix(bump(t.U, .72, .10) * .45, '#5a5470'); t.mix(bump(t.U, .25, .08) * .25, '#5a5470'); t.band(-.1, .045, '#0f0d14', z=.004); t.stitch(.052, '#8f8aa3', 60); t.fold(folds(t.U, t.V, 3, 4, 1, 4) * (bump(t.V, .33, .06) + bump(t.V, .97, .05)), .4, '#08070c')
    c.both(grid(b.leg(.70, .060, .0035, 56), 'stocking', b.LEG)); R = b.leg(.712, .69, .0035, 4, 64); q = np.linspace(0, 1, 5)[:, None, None]; c.both(grid(R[:1] + (R[:1] - R[:1].mean(1, keepdims=True)) * (q * .10 + .03 * w_ * q) + np.array([0, 0, 1]) * q * .022, 'lace', ['thigh.L'], center=R[0].mean(0)))
    t = T['shoe'] = Tile(192, 192, '#17141c', rough=.18); t.mix(bump(t.U, .5, .07) * smooth(.6, .9, t.V) * .7, '#8f8aa3'); c.both(b.shoe('shoe', high=.080, heel=.034, toe=2.0, wide=.88))
    a0 = np.linspace(0, 1, 20); q = b.leg(.105, .10, .010, 3, 24)[1]; c.both(grid(tube(q, .0045, 8, (0, 0, 1), cap=False), 'ribbon', ['shin.L', 'foot.L']))
    # two pairs of clear, veined wings
    t = T['wing'] = Tile(512, 512, '#aab4d2', rough=.25); wing_paint(t)
    for nm, L_, wdt, up, bk in (('wingA.L', .66, .135, .62, .30), ('wingB.L', .50, .110, -.12, .34)):
        o = np.array([.035, b.t(1.27)[1] + .010, 1.27 if 'A' in nm else 1.235]); ax = norm(np.array([.80, bk, up])); sd = norm(np.array([-up * .9, .10, .85])); v = np.linspace(0, 1, 26)[:, None]; u = np.linspace(-1, 1, 13)[None]; wd = wdt * np.sin(np.pi * np.clip(v, 0, 1) ** 1.35 * .985 + .012) ** .72 + .004; lead = -.25 * wdt * np.sin(v * 2.6); P = o + ax * (v * L_)[..., None] + sd * (u * wd - lead)[..., None] + norm(np.cross(ax, sd)) * (.010 * np.sin(v * 9 + u * 3) + .03 * v ** 2)[..., None]
        c.b.J[nm] = (tuple(o), tuple(o + ax * L_ * .5), 'chest'); c.b.J[nm.replace('.L', '.R')] = ((-o[0], *o[1:]), tuple((o + ax * L_ * .5) * [-1, 1, 1]), 'chest')
        c.both(grid(P, 'wing', [nm], mat='wing', group='wing', center=o - [0, 1, 0])); lead_ = P[:, -1]; c.both(grid(tube(lead_, .0032 * (1.1 - v[:, 0]), 6, (0, 1, 0)), 'ribbon', [nm]))
    c.opt = dict(wing=.46); return c.done()


def wing_paint(t):
    """Dragonfly veins: ribs from the root plus cells between them."""
    r = rng(2); P = r.random((190, 2)) * [1.0, 1.0]; from scipy.spatial import cKDTree
    d, _ = cKDTree(P * [1, 2.6]).query(np.stack([t.U.ravel(), t.V.ravel() * 2.6], 1), k=2); cell = (d[:, 1] - d[:, 0]).reshape(t.U.shape); t.mix(1 - smooth(.006, .016, cell), '#2e2c42', z=.002)
    x = (t.U - .5) * 2
    for q in (-.7, -.35, 0, .35, .72): t.mix(1 - smooth(.010, .020, np.abs(x - q * np.sin(np.clip(t.V, .02, 1) * 1.9))), '#262338', z=.004)
    t.mix(smooth(.93, .99, np.abs(x)), '#262338'); t.c = t.c * .8 + .2 * np.stack([.85 + .15 * np.sin(t.V * 9), .85 + .1 * np.sin(t.V * 7 + 2), np.ones_like(t.U)], -1); t.e = t.c * .10


# ---------------------------------------------------------------- 3. the four-star knight
def knight():
    b = Body(1.76, female=True, head=1.07, bust=.022, arm=1.0, leg=.96, wide=1.06)
    face = dict(ex=.0335, ez=-.0165, ew=.0375, eh=.0150, tilt=.20, eye=('#5a1a14', '#a8402c', '#f0a070'), iris=.66, brow=.0205, browtilt=.34, browth=.0036, browc='#8a5430', mouth=.0115, mouthc=.0003, lash=.0040, flick=.9, line='#3a1f1c', lip='#d9807a')
    c = Char('knight', b, face, '#f8dccb', ('#a8622f', '#dc9a55', '#ffe0a0')); T = basics(c); c.head()
    c.add(b.cap('cap', front=.066, side=.004, back=-.070, temple=.036))
    # swept back to a high tail, loose locks round the face
    tie = b.hc + np.array([0, .108, .075]) * b.hs; L = []
    for i in range(23):
        a = TAU * i / 23; rt = np.array([np.cos(a), np.sin(a)])                                         # hairline points running to the tie
        az = np.degrees(a) - 180; el = 34 if abs(az) < 45 else (26 if abs(az) < 75 else (4 if abs(az) < 115 else -22)); p = b.on_head(az, el, .004); q = tie + rng(i).normal(size=3) * .006; t = np.linspace(0, 1, 14)[:, None]; P = p * (1 - t) + q * t
        for _ in range(3): d = b.head_sdf(P)[:, None]; g = b.nrm(P); P = P + g * np.maximum(.009 + .010 * np.sin(t * np.pi) * (1.3 if abs(az) < 70 else .7) - d, 0)
        L.append(lock(P, .0215, .010, b.nrm, f'hair{i % 3}', ['head'], root=.75, peak=.5, tip=.45))
    c.add(L); c.locks([(-34, 52, .235, .018, .009, -16, dict(grav=.80, stiff=.80, lift=.016, rise=.5, off=.012, root=.7)), (-46, 48, .29, .015, .008, -4, dict(grav=.85, stiff=.78, lift=.012, rise=.4, off=.012, root=.7)), (30, 54, .19, .014, .008, 26, dict(grav=.75, stiff=.82, lift=.018, rise=.5, off=.012)), (48, 48, .26, .015, .008, 6, dict(grav=.85, stiff=.78, lift=.012, rise=.4, off=.012, root=.7)), (-20, 58, .17, .010, .006, -34, dict(grav=.6, stiff=.85, lift=.02, rise=.55, off=.012)), (62, 40, .20, .010, .006, 4, dict(grav=.8, stiff=.7)), (-62, 40, .22, .010, .006, -4, dict(grav=.8, stiff=.7))], body=True)
    pts = tie + np.array([(0, 0, 0), (0, .055, .030), (.0, .120, .005), (.004, .165, -.080), (.006, .175, -.190), (.004, .165, -.300), (0, .150, -.400), (0, .145, -.480)]); bn = c.chain('tail', pts, 'head', stiff=.10, damp=.90)
    tail(c, pts, 20, .021, .010, .044, bn, 3); c.add(grid(tube([tie + [0, -.002, -.004], tie + [0, .012, .006], tie + [0, .024, .014]], .021, 14, (0, 0, 1)), 'blue', ['head']))
    # paint sets
    pl = T['plate'] = Tile(384, 384, '#d9dee8', rough=.26, metal=.72); pl.grain((10, 10), .05); pl.mix(smooth(.60, .74, fbm(384, 384, (22, 22), 7, 4)) * .22, '#8b8fa3', rough=.5); pl.mix(bump(pl.U, .5, .012), '#f7f9ff', z=.006); pl.mix(smooth(.0, .16, pl.V) * 0 + smooth(.16, 0, pl.V) * .35, '#8088a4'); pl.edge(.04, .22)
    for q in (.10, .90): pl.mix(1 - smooth(.012, .016, np.hypot(pl.U - .5 - (q - .5) * .8, pl.V - .1)), '#caa45e', z=.008)
    g = T['gold'] = Tile(64, 64, '#cda255', rough=.28, metal=.95); g.grain((6, 6), .15)
    B = T['breast'] = Tile(768, 384, '#dde2ec', rough=.24, metal=.70); B.grain((8, 14), .04); B.mix(smooth(.62, .75, fbm(384, 768, (18, 36), 9, 4)) * .2, '#8b8fa3', rough=.5); B.mix(bump(B.U, .5, .004), '#ffffff', z=.008)
    for sg in (1, -1):                                                                                # engraved scrolls and panel lines
        x = (B.U - .5) * sg; B.mix(1 - smooth(.0016, .0034, np.abs(x - .045 - .055 * np.sin(np.clip(B.V, 0, 1) * 3.0))), '#8f7a4a', z=-.008); B.mix((1 - smooth(.0016, .0034, np.abs(x - .125 - .02 * np.cos(B.V * 5)))), '#767e98', z=-.010)
        for v0, q in ((.66, 1), (.52, .8), (.38, .65)): rr = np.hypot((x - .060) * 2, B.V - v0); an = np.arctan2(B.V - v0, x - .060); B.mix((1 - smooth(.006, .012, np.abs(rr - .010 - .010 * an * q))) * (rr < .06), '#a98c50', z=-.006)
    B.edge(.03, .2)
    bl = T['blue'] = Tile(512, 512, '#2c4f9e', rough=.80); bl.fold(folds(bl.U, bl.V, 6, 5, 4, 1.2), .45, '#141f55', .004); bl.weave(140, .015); bl.mix(smooth(.45, 1.0, bl.V) * .35, '#16296b'); bl.band(.955, 1.1, '#cda255', metal=.5, rough=.4, z=.004); bl.band(.915, .925, '#cda255', z=.002)
    for i in range(12): cx = (i + .5) / 12; d = np.hypot((bl.U - cx) * 1.0, (bl.V - .84) * 1.0); d2 = np.abs((bl.U - cx)) + np.abs(bl.V - .84) * .55; bl.mix(1 - smooth(.018, .021, d2), '#d8b266', z=.002); bl.mix(1 - smooth(.009, .012, d2), '#2c4f9e')
    li = T['lining'] = Tile(256, 256, '#e8e6ee', rough=.9); li.fold(folds(li.U, li.V, 6, 5, 4, 1.2), .4, '#8d8cb0')
    un = T['under'] = Tile(256, 256, '#2a2c3a', rough=.85); un.mix(((np.sin(un.U * TAU * 40) * np.sin(un.V * TAU * 40)) > .3) * .4, '#525874', z=.003)
    cl = T['cloth'] = Tile(256, 512, '#e6e3ea', rough=.85); cl.fold(folds(cl.U, cl.V, 22, 7, 2, 5), .4, '#8583a6'); cl.weave(80, .015)
    # under-layer
    c.add(grid(b.torso(.88, 1.475, 40, off=.004), 'under', b.TOR)); c.both(grid(b.sleeve(-.05, .485, .004, 46), 'under', b.ARM), grid(b.leg(.965, .06, .004, 60, F=lambda V, U: folds(U, V, 22, 7, 2, 5) * .8, amp=.004), 'cloth', b.LEG))
    # breastplate and backplate, waist, gorget
    P = b.torso(1.075, 1.405, 36, off=lambda z: .016 + .006 * bump(z, 1.29, .07) + .004 * smooth(1.10, 1.07, z)); col = np.abs(np.linspace(0, 1, 65) - .5); arm = bump(col, .25, .085); k = smooth(1.22, 1.405, P[..., 2]); P[..., 2] -= k * (.075 * arm + .012 * smooth(.08, 0, col))[None] ; P[..., 1] -= (.012 * bump(col, 0, .02))[None] * bump(P[..., 2], 1.20, .14); P[..., 2] -= (.032 * bump(col, 0, .05))[None] * smooth(1.13, 1.075, P[..., 2])
    c.add(shell(P, .005, 'breast', ['chest', 'spine'], (0, 0, 1.24)), rim(P, .0042, 'gold', ['chest', 'spine'], sides='bt'))
    G = b.torso(1.395, 1.495, 16, off=lambda z: .012 + .030 * smooth(1.45, 1.395, z) + .008 * smooth(1.47, 1.495, z), seg=48); c.add(shell(G, .004, 'plate', ['chest', 'neck'], (0, .01, 1.44)), rim(G, .0036, 'gold', ['chest', 'neck'], sides='bt'))
    c.add(ball((0, G[4, 24, 1] - .004, G[4, 24, 2]), (.013, .008, .015), 'gem', ['chest'], 8), grid(tube(np.array([[np.cos(a) * .015, G[4, 24, 1] - .004, G[4, 24, 2] + np.sin(a) * .017] for a in np.linspace(0, TAU, 20)]), .0032, 8, (0, 1, 0), cap=False), 'gold', ['chest'])); T['gem'] = Tile(32, 32, '#2f66d8', rough=.1)
    for i in range(4):                                                                                  # waist lames, overlapping
        z1 = 1.092 - i * .034; P = ring(b, z1, z1 - .044, .014 + .004 * i, float(b.t(z1 - .044)[0]) + .024 + .006 * i, 6, 72, ry=.74, cy1=.004); P[..., 2] -= .012 * bump(np.linspace(-1, 1, 73), 0, .12)[None]; c.add(shell(P, .003, 'plate', ['hips', 'spine'], (0, 0, z1)), rim(P, .0026, 'gold', ['hips', 'spine'], sides='t'))
    P = ring(b, 1.000, .968, .036, .205, 5, 72, ry=.76); c.add(shell(P, .004, 'belt', ['hips'], (0, 0, .98))); t = T['belt'] = Tile(512, 48, '#4a2f22', rough=.6); t.stitch(.15, '#c79a63', 120, .03); t.stitch(.85, '#c79a63', 120, .03); t.grain((3, 40), .2)
    y = P[2, 36, 1] - .006; c.add(grid(tube(np.array([[np.sign(np.cos(a)) * abs(np.cos(a)) ** .5 * .026, y, .984 + np.sign(np.sin(a)) * abs(np.sin(a)) ** .5 * .022] for a in np.linspace(0, TAU, 28)]), .0045, 8, (0, 1, 0), cap=False), 'gold', ['hips']))
    # hip plates
    for a0, a1, dz, tl in ((18, 62, .185, .10), (66, 112, .165, .08)):
        for j in range(2): P = ring(b, .985 - j * .085, .985 - j * .085 - dz * .62, .036 + j * .016, .205 + .020 * j, 12, 14, a0, a1, ry=.80, hemf=lambda d, a0=a0, a1=a1: 1 + .22 * (1 - ((d - (a0 + a1) / 2) / ((a1 - a0) / 2)) ** 2)); c.both(shell(P, .004, 'plate', ['hips', 'thigh.L'], (0, 0, .9), weights=None), rim(P, .0032, 'gold', ['hips', 'thigh.L']))
    # pauldrons: a dome and two lames
    o = np.array([b.sx + .012, .010, 1.392]); th = np.linspace(.0, 1.42, 14)[:, None]; ph = np.linspace(0, TAU, 33)[None]; ax = norm(np.array([.55, 0, .84])); e1 = np.array([0, 1., 0]); e2 = np.cross(ax, e1); R = .088
    P = o + R * (np.cos(th)[..., None] * ax * .92 + (np.sin(th) * np.cos(ph))[..., None] * e1 + (np.sin(th) * np.sin(ph))[..., None] * e2 * (1.05)); P[:, -1] = P[:, 0]; W = ['shoulder.L', 'upperarm.L']; c.both(grid(P, 'plate', W, center=o - ax * .05), grid(P - (P - o) * .05, 'plate', W, center=o + ax * 9), rim(P, .0040, 'gold', W, sides='t'))
    for i, (x0, rr) in enumerate(((.060, .083), (.098, .074))): x = np.linspace(x0, x0 + .046, 6)[:, None]; an = np.linspace(-.30, np.pi + .30, 25)[None]; r_ = rr - .006 * np.linspace(0, 1, 6)[:, None]; P = np.stack([b.sx + x * np.ones_like(an) + .008 * np.sin(an) , .010 + np.cos(an) * r_, 1.386 + np.sin(an) * r_], -1); c.both(shell(P, .0035, 'plate', ['upperarm.L', 'shoulder.L'][:1], (b.sx + x0 + .02, .01, 1.386)), rim(P, .0030, 'gold', ['upperarm.L'], sides='t'))
    d = np.array([b.sx + .035, -.078, 1.375]); c.both(grid(capped(tube([d, d + [0, -.008, 0], d + [0, -.012, 0]], [.024, .024, .018], 20, cap=False)), 'gold', W), ball(d + [0, -.013, 0], (.009, .006, .009), 'gem', W, 8))
    # arm plates and gauntlets
    P = b.sleeve(.120, .205, .010, 10); c.both(shell(P, .003, 'plate', ['upperarm.L'], P.mean((0, 1))), rim(P, .0026, 'gold', ['upperarm.L'], sides='bt'))
    P = b.sleeve(.275, .460, lambda x: .010 + .012 * smooth(.34, .275, x), 18); c.both(shell(P, .003, 'plate', ['forearm.L'], P.mean((0, 1))), rim(P, .0032, 'gold', ['forearm.L'], sides='bt'))
    e = np.array([b.sx + .245, .030, 1.392]); c.both(ball(e, (.040, .034, .046), 'plate', ['upperarm.L', 'forearm.L'], 12)); t_ = np.linspace(0, TAU, 25); c.both(grid(tube(np.stack([e[0] + .030 * np.cos(t_), e[1] + .028 + 0 * t_, e[2] + .034 * np.sin(t_)], 1), .003, 6, (0, 1, 0), cap=False), 'gold', ['upperarm.L', 'forearm.L']))
    c.both(b.hand('gaunt', .0032)); T['gaunt'] = t = Tile(256, 128, '#cfd5e2', rough=.3, metal=.75)
    for u in np.arange(.42, .98, .052): t.mix(1 - smooth(.004, .007, np.abs(t.U - u)), '#5b6078', z=-.008)
    P = b.sleeve(.455, .500, lambda x: .012 + .010 * smooth(.47, .5, x) * 0 + .008 * smooth(.48, .455, x), 6); c.both(shell(P, .003, 'plate', ['hand.L', 'forearm.L'], P.mean((0, 1))), rim(P, .0026, 'gold', ['hand.L', 'forearm.L'], sides='t'))
    kn = b.wrist + [.050, 0, .016]; v = np.linspace(-1, 1, 7)[:, None]; u = np.linspace(-1, 1, 11)[None]; c.both(shell(kn + np.stack([v * .036 * np.ones_like(u), u * .036 * np.ones_like(v), .006 - .010 * u ** 2 - .003 * v ** 2], -1), .003, 'plate', ['hand.L'], kn - [0, 0, .2]))
    # leg plates
    P = b.leg(.80, .575, .010, 16)[:, 13:36]; P = np.concatenate([b.leg(.80, .575, .012, 16)[:, 14:33], b.leg(.80, .575, .012, 16)[:, 1:4]], 1); c.both(shell(P, .0035, 'plate', ['thigh.L'], P.mean((0, 1)) + [0, .05, 0]), rim(P, .0030, 'gold', ['thigh.L']))
    P = b.leg(.435, .115, lambda z: .010 + .010 * bump(z, .435, .03) + .006 * smooth(.16, .115, z), 28); P[..., 1] -= .010 * bump(np.linspace(0, 1, 33), .75, .035)[None]; c.both(shell(P, .0035, 'plate', ['shin.L'], P.mean((0, 1))), rim(P, .0034, 'gold', ['shin.L'], sides='bt'))
    kz = np.array([.090, -.030, .492]); c.both(ball(kz, (.054, .040, .056), 'plate', ['thigh.L', 'shin.L'], 12)); v = np.linspace(0, 1, 8)[:, None]; u = np.linspace(-1, 1, 11)[None]; F = kz + np.stack([.046 + .034 * v * np.cos(u * 1.1), .008 + .036 * np.sin(u * 1.2) * (.5 + v * .7), .040 * u * (.6 + .5 * v) * 0 + .046 * np.sin(u * 1.3) * (.6 + .4 * v)], -1); c.both(shell(kz + np.stack([.050 + .010 * (1 - u ** 2) * v, .020 + .036 * (v - .3) + 0 * u, .048 * u * (1 - .35 * (v - .3) ** 2)], -1), .003, 'plate', ['shin.L'], kz - [.2, 0, 0]))
    P = np.stack([np.stack([kz[0] + np.sin(a) * .050 * (1 - .75 * q), kz[1] - .040 * np.cos(a) - .004, kz[2] + .02 + .058 * q - .0 * a], -1) for q in np.linspace(0, 1, 6) for a in [np.linspace(-1.2, 1.2, 13)]]); c.both(shell(P, .003, 'plate', ['shin.L', 'thigh.L'], kz), rim(P, .003, 'gold', ['shin.L', 'thigh.L']))
    c.both(b.shoe('sabaton', high=.10, long=1.10, toe=2.0, off=.004, heel=.020)); T['sabaton'] = t = Tile(256, 256, '#cfd5e2', rough=.28, metal=.75)
    for v0 in np.arange(.36, .95, .075): t.mix(1 - smooth(.004, .009, np.abs(t.V - v0 - .03 * np.abs(t.U - .5))), '#565b74', z=-.010); t.mix(1 - smooth(.002, .004, np.abs(t.V - v0 - .012 - .03 * np.abs(t.U - .5))), '#ffffff')
    # long split blue skirt, white inside
    P = ring(b, .992, .135, .026, .275, 34, 120, 32, 328, waves=13, amp=.026, bell=.85, seed=1, ry=1.0, cy1=.07, hemf=lambda d: 1 - .20 * np.abs(np.cos(np.radians(d / 2))) ** 3); bn, W = hang(c, 'cape', b, P, 7, 4, closed=False, stiff=.14, damp=.88); c.add(grid(P, 'blue', bn, weights=(bn, W), center=(0, 0, .5))); n = grid_normals(P); n *= np.sign((n * (P - [0, 0, .5])).sum()); I = grid(P - n * .004, 'lining', bn, weights=(bn, W), center=(0, 0, .5)); I.f = [f[::-1] for f in I.f]; c.add(I)
    # sabre and scabbard
    T['blade'] = t = Tile(96, 512, '#d7deea', rough=.16, metal=.95); t.mix(bump(t.U, .25, .08), '#97a2ba', z=-.004)
    T['metal'] = T['gold']; c.add(sword(c, 'blade', 'grip', L=.88, w=.0165, guard=.055, curve_=.05, knuckle=True))
    q = np.linspace(0, 1, 18)[:, None]; pth = np.array([.215, -.10, .985]) + np.array([.055, .52, -.62]) * q + np.array([0, 0, -.05]) * (q * (1 - q)) * 2; bnh = ['hips']; c.add(grid(tube(pth, .0175 * (1 - .25 * q[:, 0]), 12, (1, 0, 0), .55), 'belt', bnh))
    for a, e_ in ((0, 1), (6, 7), (16, 17)): c.add(grid(tube(pth[a:e_ + 1], .0205 * (1 - .25 * q[a, 0]), 12, (1, 0, 0), .6), 'gold', bnh))
    c.opt = dict(atlas=2048); return c.done()


# ---------------------------------------------------------------- 4. the archer
def archer():
    b = Body(1.68, female=True, head=1.12, bust=.016, arm=.98, leg=.98)
    face = dict(ex=.0340, ez=-.0185, ew=.0385, eh=.0195, tilt=.10, eye=('#5a3412', '#c27a2c', '#ffd98a'), iris=.64, brow=.0235, browtilt=.10, browth=.0036, browc='#8c2a28', mouth=.0110, mouthc=.0012, lash=.0038, flick=.7, blush='#ec9a88', line='#35181a')
    c = Char('archer', b, face, '#f6d3bf', ('#6a1519', '#b4303a', '#ff8d80')); T = basics(c); c.head()
    c.add(b.cap('cap', front=.060, side=-.004, back=-.085, temple=.032))
    L = flow(4, 17, lambda a: .235 if a > 60 else .16, w=.027, turn=8, stiff=.6, skip=50, off=.012) + flow(9, 11, lambda a: .165, w=.024, el=70, lift=.014, turn=16, off=.015, skip=54)
    for az in np.linspace(-48, 48, 10): L.append((az, 60, .152, .0175, .008, rng(int(az + 99)).uniform(-6, 6), dict(grav=.85, stiff=.66, lift=.013, rise=.28, off=.009, root=.8, peak=.3, tip=.09)))
    for az, ln, w in ((-62, .245, .017), (62, .245, .017), (-73, .27, .014), (73, .25, .014)): L.append((az, 52, ln, w, .009, 0, dict(grav=.9, stiff=.62, lift=.010, rise=.2, off=.012, root=.8)))
    c.locks(L, body=True)
    s0 = b.on_head(150, -28, .008); y = -float(b.t(1.3)[1]); pts = np.array([s0, s0 + [.050, -.010, -.050], [.105, -.045, 1.425], [.110, y - .012, 1.350], [.106, y - .034, 1.255], [.108, y - .034, 1.165], [.112, y - .030, 1.080], [.114, y - .030, 1.010]]); bn = c.chain('plait', pts, 'head', stiff=.12, damp=.88); c.add(braid(pts, .0180, 'hair1', bn, 8, up=(1, -1, 0), taper=lambda t: 1.05 - .3 * t)); e = pts[-1]
    T['tie'] = Tile(32, 32, '#3a2a24', rough=.8); c.add(grid(tube([e + [0, 0, .010], e, e + [0, 0, -.010]], .0165, 12), 'tie', bn[-1:]))
    for i in range(8): a = TAU * i / 8; q = np.linspace(0, 1, 9)[:, None]; p = e + np.array([np.cos(a), np.sin(a), 0]) * .013 * np.sin(q * 2.4) + np.array([0, 0, -.110]) * q; c.add(lock(p, .010, .006, lambda x, a=a: np.broadcast_to([np.cos(a), np.sin(a), 0.], x.shape), 'hair1', bn[-1:]))
    # linen tunic with dark facings
    base = '#d6bfa6'; Ft = lambda V, U: folds(U, V, 15, 6, 3, 2.4) * .8; t = T['tunic'] = Tile(768, 384, base, rough=.88); t.weave(110, .015); t.fold(Ft(t.V, t.U), .36, '#8a6a70'); t.grain((5, 8), .06); t.mix(smooth(.62, .76, fbm(384, 768, (4, 8), 5, 4)) * .25, '#94735c')
    P = b.torso(1.02, 1.462, 46, off=lambda z: .009 + .004 * smooth(1.10, 1.02, z), F=Ft, amp=.005); col = np.abs(np.linspace(0, 1, 65) - .5); drop = .125 * np.clip(1 - col / .115, 0, 1) ** .85; zt = P[..., 2]; k = np.clip((zt - 1.20) / .262, 0, 1); new = np.where(zt < 1.2, zt, 1.20 + k * (.262 - drop[None])); q = b.t(new); q0 = b.t(zt); P[..., 0] *= (q[..., 0] + .012) / (q0[..., 0] + .012); P[..., 1] = (P[..., 1] - q0[..., 2]) * (q[..., 1] + .012) / (q0[..., 1] + .012) + q[..., 2]; P[..., 2] = new
    t.band(.955, 1.1, '#5c4033', z=.004); t.stitch(.935, '#8a6a50', 100, .005); c.add(grid(hem(P, .004, .01), 'tunic', b.TOR))
    c.add(grid(tube(np.concatenate([P[-1], P[-1, :1]])[:-1], .0048, 8, (0, -.3, 1), cap=False), 'leather', ['chest', 'neck', 'shoulder.L', 'shoulder.R']))
    Fs = lambda V, U: folds(U, V, 12, 5, 2, 2.4); t = T['sleeve'] = Tile(256, 256, base, rough=.88); t.weave(60, .015); t.fold(Fs(t.V, t.U), .36, '#8a6a70'); t.band(.86, 1.1, '#5c4033', z=.004); t.stitch(.83, '#8a6a50', 60)
    c.both(grid(hem(b.sleeve(-.040, .125, lambda x: .009 + .016 * smooth(0, .125, x), 22, F=Fs, amp=.005, droop=.010), .004, .025), 'sleeve', b.ARM[:3]), grid(b.sleeve(.03, .485, 0, 40), 'skin', b.ARM), b.hand('skin'))
    # flared tunic hem and wrapped sash
    t = T['hemt'] = Tile(1024, 256, base, rough=.88); t.weave(150, .015); t.fold(np.sin(t.U * TAU * 11 + np.sin(t.U * TAU * 2)) * (.3 + .7 * t.V), .42, '#8a6a70', .003); t.band(.93, 1.1, '#5c4033', z=.004); t.stitch(.90, '#8a6a50', 160, .006); t.mix(smooth(.60, .75, fbm(256, 1024, (4, 14), 8, 4)) * .25, '#94735c')
    P = ring(b, 1.045, .800, .012, .215, 20, 120, waves=11, amp=.013, bell=.8, ry=.86, hemf=lambda d: 1 - .22 * bump(((d + 180) % 360) - 180, 28, 16)); bn, W = hang(c, 'skirt', b, P, 8, 2, stiff=.26, damp=.85); c.add(grid(hem(P, .004, .02), 'hemt', bn, weights=(bn, np.concatenate([W, np.repeat(W[-P.shape[1]:], 4, 0).reshape(-1, W.shape[1])])))) 
    t = T['sash'] = Tile(512, 96, '#a9826c', rough=.85); t.fold(np.sin((t.V * 3.2 + .35 * np.sin(t.U * TAU * 2)) * TAU), .45, '#5d3f3f', .005); t.weave(90, .02)
    P = ring(b, 1.090, 1.010, .013, float(b.t(1.01)[0]) + .018, 10, 80, ry=.72, waves=0); P += (P - P.mean(1, keepdims=True)) * (.05 * np.sin(np.linspace(0, 1, 10) * np.pi) + .025 * np.sin(np.linspace(0, 1, 10) * TAU * 3))[:, None, None]; c.add(grid(hem(hem(P, .004, .01), .004, .01, 'start'), 'sash', ['hips', 'spine']))
    kn = np.array([-.088, -.093, 1.045]); c.add(ball(kn, (.024, .017, .022), 'sash', ['hips'], 9)); v = np.linspace(0, 1, 14)[:, None]; u = np.linspace(-1, 1, 9)[None]
    for i, (dx, ln, w_) in enumerate(((-.05, .25, .026), (.03, .20, .022))): pts = [kn + np.array([dx * q, -.030 * np.sin(q * 1.6) - .02 * q, -ln * q]) for q in np.linspace(0, 1, 4)]; b2 = c.chain(f'sash{i}_', pts, 'hips', stiff=.2, damp=.86); P = kn + np.stack([dx * v + u * w_ * (.5 + .6 * v) + 0 * u, -.030 * np.sin(v * 1.6) - .02 * v - .006 * np.cos(u * 4), -ln * v * (1 + .04 * u)], -1); c.add(shell(P, .003, 'sash', b2, kn + [0, .3, 0]))
    # trousers, boots, bracer, baldric, quiver
    Fl = lambda V, U: folds(U, V, 31, 7, 2, 5) * (bump(V, .55, .10) + bump(V, .95, .08) + .2); t = T['trouser'] = Tile(256, 512, '#4a342c', rough=.86); t.weave(80, .02); t.fold(Fl(t.V, t.U), .5, '#1f1418'); t.c += (np.clip(Fl(t.V, t.U), 0, 1) * .08)[..., None]; c.both(grid(b.leg(.965, .30, .006, 48, F=Fl, amp=.005), 'trouser', b.LEG)); c.add(grid(b.torso(.85, .985, 12, off=.005), 'trouser', ['hips', 'thigh.L', 'thigh.R']))
    lt = T['leather'] = Tile(256, 256, '#5a3826', rough=.55); lt.grain((10, 10), .22, 4, .004); lt.edge(.05, .3); lt.stitch(.06, '#c08f5f', 40, .008); lt.stitch(.94, '#c08f5f', 40, .008)
    t = T['boot'] = Tile(256, 384, '#6b432c', rough=.5); t.grain((12, 8), .2, 6, .004); t.fold(folds(t.U, t.V, 8, 6, 2, 3) * smooth(.4, .9, t.V), .5, '#2a1712'); t.band(-.1, .10, '#4a2c1e', z=.006); t.stitch(.12, '#c08f5f', 50)
    for v0 in np.arange(.2, .92, .085): x = t.U - .75; t.mix((np.abs(np.abs(x) - (t.V - v0) * .9) < .009) & (np.abs(x) < .055), '#d9b483', z=.006); t.mix(1 - smooth(.008, .011, np.hypot((np.abs(x) - .055), (t.V - v0) * 1.5)), '#c9a258', metal=.8, z=.008)
    c.both(grid(hem(b.leg(.395, .060, lambda z: .012 + .010 * smooth(.35, .40, z), 40, F=lambda V, U: folds(U, V, 8, 6, 2, 3) * smooth(.4, .9, V), amp=.004), .004, .02, 'start'), 'boot', b.LEG[2:]), b.shoe('bootf', high=.098, off=.003, heel=.016)); T['bootf'] = t = Tile(192, 192, '#6b432c', rough=.45); t.grain((8, 8), .2, 6, .004); t.band(.66, .68, '#3a2016', z=-.006); t.stitch(.70, '#c08f5f', 40)
    P = b.sleeve(.290, .440, .006, 14); c.add(shell(P, .003, 'leather', ['forearm.L'], P.mean((0, 1)))); [c.add(grid(tube(b.sleeve(x, x + .001, .011, 2)[0], .0036, 6, (1, 0, 0), cap=False), 'tie', ['forearm.L'])) for x in (.315, .365, .415)]
    a = np.linspace(0, 1, 60) * TAU; zz = 1.235 - .205 * np.sin(a + .0); qq = b.t(zz); sg = np.cos(a)                          # strap: right shoulder to left hip
    X = -np.sin(a) * (qq[:, 0] + .017); Y = -sg * (qq[:, 1] + .019) + qq[:, 2] - (b.bust + .006) * np.clip(sg, 0, 1) * bump(zz, 1.285, .06); path = np.stack([-X * -1, Y, 1.235 + .200 * np.sin(a)], 1); path[:, 0] = -np.sin(a) * (qq[:, 0] + .017); path[-1] = path[0]; o = norm(np.stack([path[:, 0], path[:, 1] - .004, 0 * a], 1)); tn = norm(np.gradient(path, axis=0)); tn[0] = tn[-1] = norm(path[1] - path[-2]); sd = norm(np.cross(tn, o)); P = np.stack([path + sd * w_ + o * (.002 if abs(w_) < .015 else 0) for w_ in (-.0165, -.012, 0, .012, .0165)]); c.add(shell(P, .003, 'strap', ['chest', 'spine', 'hips'], (0, 0, 1.235))); t = T['strap'] = Tile(512, 48, '#3b2720', rough=.55); t.stitch(.15, '#a57a52', 90, .03); t.stitch(.85, '#a57a52', 90, .03); t.grain((3, 40), .2)
    j = 5; m = path[j] + o[j] * .006; f_ = np.linspace(0, TAU, 24); c.add(grid(tube(m + np.outer(np.sign(np.cos(f_)) * np.abs(np.cos(f_)) ** .5 * .022, sd[j]) + np.outer(np.sign(np.sin(f_)) * np.abs(np.sin(f_)) ** .5 * .017, tn[j]), .0034, 8, o[j], cap=False), 'metal', ['chest']))
    qb = np.array([.070, .155, 1.10]); qd = norm(np.array([-.40, .05, .92])); t = np.linspace(0, 1, 16); P = tube(qb + np.outer(t * .43, qd), .044 + .012 * t, 20, (0, 1, 0)); P = P[:-2]; P = hem(P, .006, .10); c.add(grid(P, 'leather', ['chest'])); [c.add(grid(tube(qb + qd * z + 0 * np.zeros((1, 3)) + np.array([[0, 0, 0]]) if False else tube(np.stack([qb + qd * (z - .010), qb + qd * z, qb + qd * (z + .010)]), .048 + .012 * z / .43, 20, (0, 1, 0), cap=False)[0:3].reshape(3, 21, 3)[1], .0045, 6, qd, cap=False), 'tie', ['chest'])) for z in (.03, .22, .42)]
    T['shaft'] = Tile(16, 64, '#b99466', rough=.7); f = T['fletch'] = Tile(64, 32, '#c9402f', rough=.8); f.stitch(.5, '#7a1c18', 12, .05); f.mix(smooth(.65, .7, f.U), '#f1e6d8'); r = rng(8)
    for i in range(7):
        s_ = qb + qd * .25 + np.array([r.uniform(-.026, .026), r.uniform(-.022, .022), 0]); d = norm(qd + r.normal(size=3) * .03); e_ = s_ + d * (.32 + r.uniform(-.02, .03)); c.add(grid(tube(np.linspace(s_, e_, 4), .0034, 6), 'shaft', ['chest']))
        for k in range(3): a_ = TAU * k / 3 + i; e1 = norm(np.cross(d, [0, 1, .1])); e2 = np.cross(d, e1); w_ = e1 * np.cos(a_) + e2 * np.sin(a_); c.add(grid(np.stack([e_ - d * .075, e_ - d * .058, e_ - d * .012, e_]) [None].repeat(2, 0) + np.stack([w_ * .002] * 4 + [w_ * .005, w_ * .016, w_ * .017, w_ * .004]).reshape(2, 4, 3), 'fletch', ['chest'], center=(9, 9, 9)))
    # recurve bow in the left hand, arrow on the right
    g = np.array(b.J['grip.L'][0]); t = np.linspace(-1, 1, 45); y_ = t * .62; x_ = -.035 - .020 * np.cos(t * np.pi) + .13 * np.abs(t) ** 2.0 * -1 + .19 * smooth(.72, 1, np.abs(t)) * .55; bow = np.stack([x_ * -1 * 0 + 0 * t, y_, 0 * t], 1); bow[:, 0] = -(.13 * t ** 2 - .10 * smooth(.74, 1.0, np.abs(t))); T['bow'] = q = Tile(64, 512, '#6d3f22', rough=.35); q.grain((40, 3), .3); q.band(.44, .56, '#2c1c17', z=.004); [q.band(v0, v0 + .012, '#d2ab5e', metal=.8, z=.004) for v0 in (.42, .565, .20, .79, .06, .93)]
    c.add(grid(tube(g + bow, .0125 * (1 - .60 * np.abs(t) ** 1.5) + .002 * bump(t, 0, .1), 10, (0, 0, 1), 1.25), 'bow', ['grip.L'], group='weapon')); T['string'] = Tile(16, 16, '#efe6d6', rough=.8)
    b.J['string'] = (tuple(g + bow[0] * [1, 0, 0]), tuple(g + bow[0] * [1, 0, 0] + [-.10, 0, 0]), 'grip.L'); y2 = np.linspace(bow[1, 1], bow[-2, 1], 21); pt = g + np.stack([np.full(21, bow[1, 0]), y2, 0 * y2], 1); wt = np.clip(1 - np.abs(np.linspace(-1, 1, 21)), 0, 1); P = tube(pt, .0014, 5, (0, 0, 1), cap=False); c.add(grid(P, 'string', ['grip.L', 'string'], weights=(['grip.L', 'string'], np.stack([1 - np.repeat(wt, 6), np.repeat(wt, 6)], 1)), group='weapon'))
    b.J['arrow'] = (tuple(pt[10]), tuple(pt[10] + [.10, 0, 0]), 'string'); d = np.array([1., 0, 0]); s_ = pt[10]; c.add(grid(tube(np.linspace(s_, s_ + d * .74, 5), .0036, 7, (0, 0, 1)), 'shaft', ['arrow'], group='arrow'), grid(tube(s_ + np.outer([.735, .742, .77, .80], d), [.004, .011, .007, .0006], 4, (0, 0, 1), .4), 'steel', ['arrow'], group='arrow'))
    for k in range(3): a_ = TAU * k / 3; w_ = np.array([0, np.cos(a_), np.sin(a_)]); c.add(grid((s_ + np.outer([.015, .03, .08, .10], d))[None].repeat(2, 0) + np.stack([w_ * .002] * 4 + [w_ * .010, w_ * .018, w_ * .012, w_ * .003]).reshape(2, 4, 3), 'fletch', ['arrow'], center=(9, 9, 9), group='arrow'))
    return c.done()


# ---------------------------------------------------------------- 5. the goblin
def goblin_skull(p):
    d = ell(p, (0, .020, .030), (.092, .098, .076)); d = smin(d, ell(p, (0, -.050, -.040), (.078, .080, .062)), .04)
    d = smin(d, ell(p, (0, -.085, -.085), (.066, .058, .032)), .030)                                                       # heavy lower jaw
    for x in (1, -1):
        d = smin(d, cone(p, (x * .010, -.128, .012), (x * .072, -.095, .034), .017, .015), .018); d = smin(d, ell(p, (x * .058, -.070, -.040), (.030, .036, .030)), .025)
        d = smax(d, -ell(p, (x * .040, -.128, -.004), (.024, .026, .015)), .012); d = smin(d, ell(p, (x * .013, -.136, -.026), (.012, .014, .010)), .010); d = smax(d, -ell(p, (x * .010, -.152, -.030), (.005, .008, .004)), .004)
    d = smin(d, cone(p, (0, -.118, .012), (0, -.140, -.020), .012, .014), .015)
    return smax(d, -ell(p, (0, -.142, -.068), (.060, .056, .0165)), .010)                                                  # gaping mouth


def goblin_paint(b, t, X, F, skin):
    n = fbm(t.h, t.w, (9, 12), 3, 5); m = fbm(t.h, t.w, (40, 50), 9, 3); x, y, z = X[..., 0], X[..., 1], X[..., 2]; fr = smooth(-.02, -.06, y)
    t.mix(smooth(.45, .65, n) * .6, '#5b6a2c'); t.mix(smooth(.52, .36, n) * .6, '#2f3a1c'); t.mix(smooth(.60, .70, m) * .5, '#8c9a4c', z=.006); t.z += (m - .5) * .012
    ax = np.abs(x); mouth = smooth(1.12, .92, np.sqrt((x / .062) ** 2 + ((z + .068) / .0195) ** 2)) * fr; t.mix(smooth(1.5, 1.05, np.sqrt((x / .062) ** 2 + ((z + .068) / .0215) ** 2)) * fr, '#7a2a26'); t.mix(mouth, '#2a0709', rough=.3)
    eye = smooth(1.7, .8, np.hypot((ax - .040) / .024, (z + .004) / .017)) * fr; t.mix(eye * .85, '#141508'); t.mix(bump(z, .012, .004) * smooth(.012, .03, ax) * smooth(.09, .07, ax) * fr * .8, '#1c220f', z=-.006)
    for q in (-.018, -.034): t.mix(bump(z, q - .25 * (ax - .02) + 0 * x, .0022) * smooth(.018, .03, ax) * smooth(.07, .055, ax) * fr * .7, '#232c12', z=-.008)
    t.mix(bump(z, .045 + .006 * np.sin(x * 90), .0025) * fr * smooth(.07, .04, ax) * .7, '#232c12', z=-.008); t.mix(smooth(-.085, -.115, z) * .5, '#232c12')


def goblin():
    b = Body(1.42, wide=1.30, head=1.42, arm=1.62, leg=1.30, waist=1.22, hip=1.25)
    face = dict(ex=.040, ez=-.004, ew=.040, eh=.016, tilt=0, shadow='#2f3a1c', line='#141508'); sk = '#4f5f2b'; c = Char('goblin', b, face, sk, ('#0d0a08', '#2a2019', '#7a5f45')); T = basics(c)
    b.hc = np.array([0, -.060, 1.545]); b.J['neck'] = ((0, .012, 1.42), (0, -.030, 1.50), 'chest'); b.J['head'] = ((0, -.030, 1.50), (0, -.05, 1.74), 'neck')
    def sk_tile(w, h, seed, tex=.012):
        t = Tile(w, h, sk, rough=.58); n = fbm(h, w, (6, 6), seed, 5); m = fbm(h, w, (34, 34), seed + 3, 3); t.mix(smooth(.45, .65, n) * .6, '#66763a'); t.mix(smooth(.52, .34, n) * .6, '#313d1d'); t.mix(smooth(.62, .72, m) * .5, '#8c9a4c', z=.006); t.z += (m - .5) * tex; return t
    T['skin'] = sk_tile(384, 384, 5); b.skull = goblin_skull; c.add(b.head_part(face, sk, sdf=goblin_skull, paint=goblin_paint, rows=80, cols=96)); T['head'] = b.headtile
    H = lambda x, y, z: b.hc + np.array([x, y, z]) * b.hs; HB = ['head']
    T['eye'] = t = Tile(96, 96, '#c0180f', rough=.12); t.mix(bump(t.V, .5, .3) * .7, '#ff5a2a'); t.e = np.stack([.95 + 0 * t.U, .16 + .25 * bump(t.V, .5, .2), .06 + 0 * t.U], -1)
    c.both(ball(H(.040, -.1035, -.004), np.array([.0165, .0140, .0120]) * b.hs, 'eye', HB, 10)); T['pupil'] = Tile(16, 16, '#1a0403', rough=.1); c.both(ball(H(.0385, -.1165, -.004), np.array([.0022, .0030, .0075]) * b.hs, 'pupil', HB, 6))
    bn = T['bone'] = Tile(64, 128, '#e6d9b8', rough=.4); bn.mix(smooth(.35, 0, bn.V) * .7, '#8a6a3c'); bn.grain((14, 4), .15)
    for x in (-.045, -.032, -.019, -.006, .007, .020, .033, .046):                                                         # teeth, uneven
        q = rng(int(x * 1e4) + 999); yy = -.128 - .018 * np.cos(x * 24); l = q.uniform(.011, .018)
        c.add(grid(tube([H(x, yy, -.0545), H(x, yy - .002, -.060), H(x + .001, yy - .002, -.0545 - l)], [.0056, .0050, .0004], 7, (0, 1, 0)), 'bone', HB)); c.add(grid(tube([H(x + .006, yy + .004, -.084), H(x + .006, yy + .001, -.078), H(x + .006, yy, -.084 + l * .9)], [.0054, .0046, .0004], 7, (0, 1, 0)), 'bone', HB))
    q = np.linspace(0, 1, 14)[:, None]; tk = H(0, 0, 0) + (np.array([.047, -.122, -.088]) + np.array([.030, -.036, .010]) * np.sin(q * 1.6) + np.array([.004, .008, .066]) * q ** 1.5) * b.hs; c.both(grid(tube(tk, .0125 * b.hs * (1 - q[:, 0] ** 1.4 * .95), 10, (0, 1, 0)), 'bone', HB))
    T['tongue'] = t = Tile(64, 128, '#b3202e', rough=.22); t.mix(bump(t.U, .25, .05), '#6e0f1a', z=-.008); t.grain((20, 10), .15, 3, .01); tp = H(0, 0, 0) + np.array([(0, -.085, -.080), (0, -.125, -.074), (.006, -.150, -.082), (.014, -.158, -.110), (.018, -.152, -.140)]) * b.hs; bnt = c.chain('tongue', tp[1:], 'head', stiff=.35, damp=.8); f = PchipInterpolator(np.linspace(0, 1, 5), tp, axis=0); u = np.linspace(0, 1, 18); c.add(grid(tube(f(u), .0185 * b.hs * (1 - u ** 3 * .75), 12, (0, -1, .5), .34), 'tongue', ['head'] + bnt))
    es = T['ears'] = sk_tile(128, 128, 8); es.mix(bump(es.V, .25, .14) * .6, '#7a3d2c'); b_sk = b.ears('ears', long=.075)
    for e_, sg in zip(b_sk, (1, -1)): e_.v = e_.v + np.array([sg * .020, .012, .030]); c.add(e_)
    # body: slabs of muscle
    def mus(V, U): f = np.abs(U - .5); z = V; return 1.0 * bump(f, .085, .055) * bump(z, .80, .085) - .9 * bump(f, 0, .012) * smooth(.25, .5, z) - .8 * bump(z, .705, .014) * smooth(.17, .05, f) - .5 * (bump(z, .60, .010) + bump(z, .50, .010) + bump(z, .40, .010)) * smooth(.085, .05, f) + .7 * bump(f, .32, .06) * bump(z, .72, .12) - .7 * bump(f, .5, .015) * smooth(.2, .4, z)
    t = T['torso'] = sk_tile(768, 640, 11); F = mus(t.V, t.U); t.fold(gaussian_filter(F, 3), .55, '#1d2812', .010); t.mix(smooth(.10, 0, np.abs(t.U - .5)) * bump(t.V, .45, .30) * .35, '#8f9a5c')
    for u_, v_, l_ in ((.42, .74, .05), (.60, .52, .06), (.56, .81, .035)): x = (t.U - u_); y_ = (t.V - v_); d = np.abs(x * .8 - y_ * .5); t.mix((1 - smooth(.002, .005, d)) * (np.hypot(x, y_) < l_), '#a5805a', z=.008)          # scars
    c.add(grid(b.torso(.86, 1.53, 60, off=lambda z: .010 + .022 * bump(z, 1.02, .08), F=mus, amp=.014), 'torso', b.TOR))
    ma = lambda x: .012 * bump(x, .135, .05) + .010 * bump(x, .33, .06) + .010 * bump(x, .0, .06) - .004 * bump(x, .245, .03); t = T['arm'] = sk_tile(384, 512, 21); t.fold(np.cos(t.U * TAU * 2 + t.V * 5) * bump(t.V, .4, .3), .45, '#1d2812', .008); t.mix(bump(t.V, .52, .02) * .5, '#232c12'); vn = np.abs(t.U - .28 - .03 * np.sin(t.V * 22)); t.mix((1 - smooth(.004, .009, vn)) * smooth(.45, .6, t.V) * .6, '#6f8042', z=.010)
    c.both(grid(b.sleeve(-.06, .49, ma, 46), 'arm', b.ARM), b.hand('handg', .002, claw=.034, fat=1.45, step=.0072)); t = T['handg'] = sk_tile(192, 128, 31); t.mix(smooth(.80, .86, t.U), '#d9c79a', rough=.35); t.mix(bump(t.U, .79, .02), '#1c220f')
    t = T['leg'] = sk_tile(384, 512, 41); t.fold(np.cos(t.U * TAU * 2) * bump(t.V, .3, .2), .4, '#1d2812', .006); c.both(grid(b.leg(.97, .060, lambda z: .004 + .012 * bump(z, .72, .10) + .010 * bump(z, .33, .07), 56), 'leg', b.LEG))
    fx = .088 * b.hip                                                                                      # broad clawed feet
    def foot(p):
        d = cone(p, (fx, .030, .045), (fx + .004, -.095, .034), .044, .040); d = smin(d, cone(p, (fx, .012, .11), (fx, .015, .05), .050, .048), .03)
        for i, (x, l) in enumerate(((-.036, .066), (.002, .076), (.040, .062))): a = np.array([fx + x * .8, -.095, .030]); e = np.array([fx + x * 1.35, -.095 - l, .024]); d = smin(d, cone(p, a, e, .026, .0195), .012); d = smin(d, cone(p, e + [0, -.004, .004], e + [x * .15, -.052, -.014], .0125, .0010), .003)
        return smax(d, .002 - p[..., 2], .006)
    c.both(mc(foot, (fx - .09, -.245, -.006), (fx + .10, .09, .16), .0092, 'footg', ['foot.L', 'toe.L', 'shin.L'], lambda v: np.stack([(-v[:, 1] + .09) / .34, (v[:, 0] - fx + .09) / .19], -1))); t = T['footg'] = sk_tile(192, 128, 51); t.mix(smooth(.79, .82, t.U), '#d9c79a', rough=.35); t.mix(bump(t.U, .785, .015), '#1c220f')
    # mane down the skull, neck and back, ruff on the shoulders and forearms
    L = []; r = rng(6)
    for az in np.linspace(-180, 180, 17)[:-1]: L.append((az, 62 if abs(az) > 40 else 50, .21 if abs(az) > 60 else .10, .026, .013, r.uniform(-25, 25), dict(grav=.55, stiff=.82, lift=.030, rise=.8, root=.8)))
    for az in np.linspace(-165, 165, 12): L.append((180 + az * .75, 18, .20, .028, .014, r.uniform(-20, 20), dict(grav=.6, stiff=.80, lift=.02, rise=.8, root=.8)))
    c.locks(L, body=True)
    bs = b.body_sdf(.016); nb = lambda p: grad(bs, p)
    def fur(p, d, ln, w, th, bones, g=.5): path = march(bs, p, d, ln, n=9, grav=g, stiff=.84, off=.010); c.add(lock(path, w, th, nb, f'hair{r.integers(3)}', bones, root=.8, peak=.3))
    for z in np.linspace(1.50, 1.06, 9):
        q = b.t(z); m = 5 if z > 1.30 else 3
        for x in np.linspace(-1, 1, m) * q[0] * (.72 if z > 1.3 else .30): fur((x + r.normal() * .008, q[2] + q[1] * np.sqrt(max(1 - (x / q[0]) ** 2, .1)) + .004, z), (x * 1.5 + r.normal() * .2, .8, -.3), r.uniform(.13, .19), .030, .014, ['chest', 'spine', 'hips'])
    for sg in (1, -1):
        for i in range(13): a = -.5 + 4.1 * i / 12; x = b.sx + r.uniform(-.045, .035); rr = float(b.arm_r(x - b.sx)) + .012; p = np.array([sg * x, .010 + np.cos(a) * rr, 1.386 + np.sin(a) * rr]); fur(p, (sg * .55, np.cos(a) * .8, np.sin(a) * .6 + .1), r.uniform(.10, .15), .026, .013, [f'shoulder.{"L" if sg > 0 else "R"}', f'upperarm.{"L" if sg > 0 else "R"}'])
        for i in range(16):
            a = TAU * i / 16 * 1.0; x = b.sx + (.30 if i % 2 else .37); rr = float(b.arm_r(x - b.sx)) + .012; p = np.array([sg * x, .010 + np.cos(a) * rr, 1.392 + np.sin(a) * rr]); q = np.linspace(0, 1, 7)[:, None]; dr = np.array([0, np.cos(a), np.sin(a)]); path = p + np.array([sg, 0, 0]) * q * .10 + dr * (.030 * np.sin(q * 2.0)) + np.array([0, 0, -.02]) * q ** 2; c.add(lock(path, .020, .010, lambda x_, dr=dr: np.broadcast_to(dr, x_.shape), f'hair{i % 3}', [f'forearm.{"L" if sg > 0 else "R"}'], root=.8, peak=.3))
    # tail with a tuft
    pts = np.array([(0, .115, .97), (0, .20, .93), (0, .29, .84), (.01, .36, .72), (.02, .42, .60), (.02, .49, .52), (.01, .56, .50)]); bn_ = c.chain('tail', pts, 'hips', stiff=.18, damp=.88); f = PchipInterpolator(np.linspace(0, 1, 7), pts, axis=0); u = np.linspace(0, 1, 26); c.add(grid(tube(f(u), .024 * (1 - .62 * u), 12, (1, 0, 0)), 'skin', ['hips'] + bn_)); e = pts[-1]; dd = norm(pts[-1] - pts[-2]); tail(c, [e - dd * .03, e + dd * .05, e + dd * .10 + [0, 0, .02], e + dd * .16 + [0, 0, .06]], 11, .018, .010, .028, bn_[-1:], 5)
    # hide loincloth, rope belt, skull trophy, wrist wraps, bone necklace
    hd = T['hide'] = Tile(512, 256, '#5b4130', rough=.92); hd.grain((8, 16), .35, 4, .010); hd.fold(folds(hd.U, hd.V, 8, 5, 4, 2), .5, '#20140f'); hd.mix(smooth(.86, 1, hd.V + .1 * (fbm(256, 512, (4, 40), 2, 3) - .5)), '#271a14'); hd.stitch(.10, '#b79a6c', 40, .012); hd.wear(.3, 5, '#8a6a4c')
    rag = lambda s_: (lambda d: 1 + .16 * np.sin(np.radians(d) * 9 + s_) + .10 * np.sin(np.radians(d) * 23 + s_ * 2)); P = ring(b, .985, .70, .034, .27, 18, 96, waves=9, amp=.014, ry=.90, bell=.7, hemf=rag(1)); bn_, W = hang(c, 'hide', b, P, 8, 2, stiff=.24, damp=.86); c.add(grid(P, 'hide', bn_, weights=(bn_, W)))
    v = np.linspace(0, 1, 18)[:, None]; u = np.linspace(-1, 1, 15)[None]; q = b.t(.985); P = np.stack([u * (.075 - .02 * v), -(q[1] + .048) - .05 * v - .014 * np.sin(u * 5) * v + .012 * u ** 2, .995 - .36 * v * (1 + .10 * np.sin(u * 9))], -1); pts = [P[int(i), 7] for i in np.linspace(0, 17, 4)]; bf = c.chain('flap', pts, 'hips', stiff=.2, damp=.86); c.add(shell(P, .005, 'hide', bf, (0, .3, .8)))
    T['rope'] = t = Tile(256, 32, '#a58a5c', rough=.95); t.mix((np.sin((t.U * 60 + t.V) * TAU) > .2) * .6, '#5d4a2c', z=-.008); a = np.linspace(0, TAU, 65)
    for dz in (0, .022): R_ = np.stack([np.sin(a) * (q[0] + .046), -np.cos(a) * (q[1] + .046) + q[2], .985 + dz + .006 * np.sin(a * 3)], 1); p = tube(R_, .012, 9, (0, 0, 1), cap=False); g_ = grid(p, 'rope', ['hips']); g_.uv = g_.uv[:, ::-1]; c.add(g_)
    so = np.array([.075, -(q[1] + .075), .965])
    def trophy(p): d = ell(p, so, (.036, .034, .036)); d = smin(d, ell(p, so + [0, -.012, -.032], (.022, .020, .018)), .012); [None]; d = smax(d, -ell(p, so + [.014, -.032, -.002], (.010, .012, .010)), .004); d = smax(d, -ell(p, so + [-.014, -.032, -.002], (.010, .012, .010)), .004); return smax(d, -ell(p, so + [0, -.036, -.018], (.005, .010, .007)), .003)
    c.add(mc(trophy, so - .06, so + .06, .0040, 'bone', ['hips'], lambda v: np.stack([(v[:, 0] - so[0]) / .12 + .5, (v[:, 2] - so[2]) / .16 + .72], -1)))
    a = np.linspace(-1.9, 1.9, 15); zc = 1.435 - .085 * np.cos(a * .8) ** 2 * (np.abs(a) < 1.9)
    for i, (a_, z_) in enumerate(zip(a, zc)): q_ = b.t(z_); p = np.array([np.sin(a_) * (q_[0] + .022), -np.cos(a_) * (q_[1] + .026) + q_[2] - .012 * np.cos(a_), z_]); o_ = norm(np.array([np.sin(a_), -np.cos(a_), -.15])); c.add(ball(p, .0095, 'rope', ['chest'], 6)); (i % 2 == 0) and c.add(grid(tube([p, p + o_ * .010 + [0, 0, -.022], p + o_ * .006 + [0, 0, -.055]], [.0085, .0070, .0006], 8, (0, 1, 0)), 'bone', ['chest']))
    w_ = T['wrap'] = Tile(256, 96, '#8d7a5e', rough=.95); w_.mix((np.sin((w_.V * 6 + w_.U * 1.0) * TAU) > .75), '#40301f', z=-.010); w_.grain((8, 14), .3); c.both(grid(hem(hem(b.sleeve(.42, .49, .012, 8, F=lambda V, U: np.sin((V * 6 + U) * TAU), amp=.0025), .004, .006), .004, .006, 'start'), 'wrap', ['forearm.L', 'hand.L']), grid(hem(hem(b.leg(.21, .115, .016, 10, F=lambda V, U: np.sin((V * 6 + U) * TAU), amp=.003), .004, .006), .004, .006, 'start'), 'wrap', ['shin.L']))
    # notched cleaver
    g = np.array(b.J['grip.R'][0]) + [0, 0, -.014]; T['iron'] = t = Tile(256, 512, '#6b6a70', rough=.55, metal=.75); t.grain((20, 10), .35, 4, .010); t.mix(smooth(.52, .66, fbm(512, 256, (9, 6), 3, 5)) * .8, '#6a3a22', rough=.85, metal=.1); t.mix(smooth(.80, .98, np.abs(t.U - .5) * 2) * .6, '#c9ccd4', rough=.3); t.blood(4, [(.3, .8, .14), (.7, .55, .10)], '#4a0d0e')
    q = np.linspace(0, 1, 30); wd = .036 + .030 * smooth(.1, .9, q); ed = .010 * (np.abs(np.sin(q * 19)) ** 6) + .006 * (np.abs(np.sin(q * 31 + 1)) ** 9); y_ = -.075 - .50 * q; P = []
    for i in range(30): zt, zb = .030 + (.012 if q[i] > .85 else 0) * 1, -(wd[i] * 1.5) + ed[i]; zt = zt if q[i] < .96 else .012; P.append([(.0065, y_[i], zt), (.0065, y_[i], lerp(zt, zb, .7)), (.0004, y_[i], zb), (-.0065, y_[i], lerp(zt, zb, .7)), (-.0065, y_[i], zt), (.0065, y_[i], zt)])
    c.add(grid(capped(np.array(P) + g), 'iron', ['grip.R'], group='weapon')); h = np.linspace(0, 1, 14); c.add(grid(tube(np.stack([0 * h, -.085 + .23 * h, 0 * h], 1) + g, .0165 + .002 * np.sin(h * 30) ** 2, 10, (1, 0, 0)), 'wrap', ['grip.R'], group='weapon'), ball(g + [0, .15, 0], .022, 'iron', ['grip.R'], 7, group='weapon'))
    c.opt = dict(ao=('#26301a', .85)); return c.done()


# ---------------------------------------------------------------- 6. the hero later on: fur-collared cloak
def cloak():
    b = Body(1.82, wide=1.0, head=1.10, waist=.88, hip=.90, leg=.90, arm=.93); b.webtoon = True
    face = dict(anime=1, adult=1, ex=.0332, ez=-.0165, ew=.0415, eh=.0185, tilt=.20, soft=1, lid=.86, low=.82, peak=-.05, tired=1, wing=.04, arch=.22, line='#1f1319', eye=('#7a1028', '#cf2b40', '#ff9a78'), iris=.78, irisw=.235, irisz=.14, brow=.0126, browtilt=.40, browth=.0046, browc='#141016', lash=.0046, mouth=.0112, mouthc=-.0009, mz=-.0625, crease='#a8655e', shadow='#efb4a2')
    c = Char('cloak', b, face, '#ffeadf', ('#0a090f', '#1b1a24', '#6a7090')); T = basics(c); c.head(); ink_hair(c); c.add(b.cap('cap', off=.010, front=.058, side=-.004, back=-.080, temple=.028)); swept(c)
    for i in range(3):                                                                                                  # fur: white flames with one soft grey shadow shape
        t = T[f'fur{i}'] = Tile(96, 256, '#f4f1f6', rough=.95); u = (t.U - .25) / .25; s0 = (-1, 1, 1)[i]; t.mix(smooth(-.05, .05, .62 - .75 * t.V - np.abs(u + s0 * (.55 - .5 * t.V)) * .75) * (.95, .8, .55)[i], '#c3bccb'); t.mix(smooth(-.03, .03, .30 - .62 * t.V - np.abs(u + s0 * (.62 - .3 * t.V)) * .6) * (.9, .6, .0)[i], '#978fa3'); t.mix(smooth(.10, .0, t.V) * .5, '#b1aaba')
    # high-necked black shirt, sleeves rolled to the elbow
    bk = '#24232b'; t = T['shirt'] = Tile(512, 512, bk, rough=.75); Ft = lambda V, U: folds(U, V, 5, 6, 3, 2.4) * .8; t.weave(100, .015); t.fold(Ft(t.V, t.U), .5, '#0b0a12'); t.c += (np.clip(Ft(t.V, t.U), 0, 1) * .05)[..., None]; t.stitch(.5, '#4e4c5c', 90, .002, 'u')
    
    def notch(P, off, d, w, z0):                                                                                        # pull the front edge down into a V without sinking into the body
        col = np.abs(np.linspace(0, 1, P.shape[1]) - .5); z = P[..., 2]; zt = z.max(); k = np.clip((z - z0) / (zt - z0), 0, 1); new = z - k * (d * np.clip(1 - col / w, 0, 1))[None]; q, q0 = b.t(new), b.t(z)
        P[..., 0] *= (q[..., 0] + off) / (q0[..., 0] + off); P[..., 1] = (P[..., 1] - q0[..., 2]) * (q[..., 1] + off) / (q0[..., 1] + off) + q[..., 2]; P[..., 2] = new; return P
    c.add(grid(notch(b.torso(.88, 1.445, 46, off=.008, F=Ft, amp=.005), .008, .028, .075, 1.33), 'shirt', b.TOR + ['head'])); t = T['neckc'] = Tile(256, 64, '#1c1b22', rough=.6); [t.mix(smooth(.05, .035, np.abs((t.U - u0) + .06 * (t.V - .5))) * smooth(.1, .2, t.V) * smooth(.9, .8, t.V), '#6a6878') for u0 in (.40, .62, .27, .76)]; t.edge(.08, .3); t.stitch(.85, '#5a586a', 60, .02); t.mix(smooth(.012, .008, np.abs(t.U - .5)), '#0a0910', z=-.006); [t.mix(1 - smooth(.006, .008, np.hypot((t.U - .5) * 1.0, (t.V - v) * .25)), '#8d8fa0', metal=.8, z=.006) for v in (.3, .7)]
    c.add(grid(hem(notch(b.torso(1.418, 1.492, 10, off=lambda z: .012 + .008 * smooth(1.44, 1.492, z), seg=64), .016, .066, .075, 1.400), .003, .012), 'neckc', b.TOR + ['head']))
    t = T['sleeve'] = Tile(256, 256, bk, rough=.75); Fs = lambda V, U: folds(U, V, 12, 5, 2, 4); t.fold(Fs(t.V, t.U), .5, '#0b0a12'); t.c += (np.clip(Fs(t.V, t.U), 0, 1) * .06)[..., None]; c.both(grid(b.sleeve(-.045, .275, .008, 30, F=Fs, amp=.005), 'sleeve', b.ARM))
    for x0, o_ in ((.245, .013), (.262, .010)): c.both(grid(hem(hem(b.sleeve(x0, x0 + .030, lambda x, o_=o_: o_ + .004 * np.sin((x - x0) / .030 * np.pi), 7, F=Fs, amp=.003), .004, .006), .004, .006, 'start'), 'sleeve', ['forearm.L', 'upperarm.L']))
    c.both(grid(b.sleeve(.20, .485, 0, 32), 'skin', b.ARM[2:])); c.both(b.hand('skin'))
    # fingerless gloves: the palm shell stops at the first knuckle
    f = b.hand_sdf(.0024); w = b.wrist; gl = lambda p: np.maximum(np.maximum(f(p), w[0] - .030 - p[..., 0]), p[..., 0] - (w[0] + .098)); T['glove'] = t = Tile(128, 96, '#1a191f', rough=.42); t.edge(.08, .4); t.stitch(.3, '#565468', 24, .01, 'u')
    c.both(mc(gl, w + [-.036, -.075, -.050], w + [.108, .050, .032], .0050, 'glove', ['hand.L', 'forearm.L'] + [f'f{i}a.L' for i in range(4)] + ['tha.L'], lambda v: np.stack([(v[:, 0] - w[0] + .035) / .14, (v[:, 1] - w[1] + .08) / .13], -1)))
    P = b.sleeve(.420, .470, .005, 6); c.both(shell(P, .003, 'leather', ['forearm.L', 'hand.L'], P.mean((0, 1)))); lt = T['leather'] = Tile(256, 128, '#2b2426', rough=.45); lt.grain((8, 14), .2, 4, .004); lt.edge(.06, .3); lt.stitch(.12, '#6f5f58', 40, .012); lt.stitch(.88, '#6f5f58', 40, .012)
    # crossed vest with steel edging and a segmented waist guard
    t = T['vest'] = Tile(768, 512, '#302f39', rough=.55); t.grain((8, 12), .10); t.fold(folds(t.U, t.V, 9, 5, 2, 2) * .5, .4, '#0b0a12'); x = (t.U - .5); dg = np.abs(x - .13 * (t.V - .45)); [t.mix(1 - smooth(.0022, .004, np.abs(np.abs(x) - q0 - q1 * (t.V - .5) ** 2)), '#0c0b11', z=-.006) for q0, q1 in ((.060, .20), (.150, -.10))]; [t.mix(1 - smooth(.0012, .0026, np.abs(np.abs(x) - q0 - q1 * (t.V - .5) ** 2 - .005)), '#c39a52', z=.003) for q0, q1 in ((.060, .20), (.150, -.10))]; t.mix(1 - smooth(.002, .0035, np.abs(x)), '#0c0b11', z=-.005); [t.mix((np.abs(t.V - v) < .010) * (np.abs(x) < .045), '#15141b', z=.007) for v in (.25, .45, .65)]; [t.mix(1 - smooth(.55, .8, np.hypot((x - s0 * .030) * 90, (t.V - v) * 62)), '#d9b56a', metal=.7, z=.006) for v in (.25, .45, .65) for s0 in (1, -1)]
    P = b.torso(1.02, 1.405, 36, off=.018); col = np.abs(np.linspace(0, 1, 65) - .5); k = smooth(1.20, 1.405, P[..., 2]); P[..., 2] -= k * (.095 * bump(col, .25, .085) + .150 * np.clip(1 - col / .080, 0, 1))[None]; c.add(shell(P, .004, 'vest', ['chest', 'spine', 'hips'], (0, 0, 1.2)), rim(P, .0024, 'leather', ['chest', 'spine'], sides='t')); T['steelm'] = Tile(32, 32, '#c9a45c', rough=.3, metal=.85)
    g = T['guard'] = Tile(512, 96, '#25242c', rough=.6, metal=0.); g.edge(.05, .35); [g.mix(1 - smooth(.002, .004, np.abs(g.U - u)), '#0f0e15', z=-.008) for u in np.arange(.05, 1, .10)]; g.mix(bump(g.V, .85, .035) * .6, '#6b6878')
    for i in range(3): z1 = 1.105 - i * .040; P = ring(b, z1, z1 - .052, .020 + .002 * i, float(b.t(z1 - .05)[0]) + .022 + .003 * i, 6, 72, ry=.74); c.add(shell(P, .003, 'guard', ['spine', 'hips'], (0, 0, z1)))
    P = ring(b, .985, .940, .026, .196, 5, 72, ry=.74); c.add(shell(P, .005, 'leather', ['hips'], (0, 0, .96))); y = P[2, 36, 1] - .007; c.add(grid(tube(np.array([[np.sign(np.cos(a)) * abs(np.cos(a)) ** .5 * .028, y, .962 + np.sign(np.sin(a)) * abs(np.sin(a)) ** .5 * .024] for a in np.linspace(0, TAU, 28)]), .0045, 8, (0, 1, 0), cap=False), 'steelm', ['hips']))
    P = ring(b, .960, .895, .034, .206, 5, 72, ry=.76); a_ = np.linspace(-1, 1, 73); P[..., 2] -= .030 * np.sin(a_ * np.pi)[None]; c.add(shell(P[1:3], .005, 'leather', ['hips'], (0, 0, .92))); pc = np.array([-.155, -.110, .880]); T['pouch'] = q = Tile(96, 96, '#3a2c28', rough=.55); q.grain((8, 8), .25); q.band(.60, .64, '#1a1212', z=-.008); q.stitch(.68, '#8a7060', 14, .01)
    for o in ((0, 0, 0), (-.045, .070, .008)): e = pc + o; v = np.linspace(-1, 1, 9); c.add(grid(capped(rings(np.stack([0 * v + e[0], 0 * v + e[1], e[2] + v * .034], 1), np.outer(1 - .12 * v ** 4, [.030, .014, 0]), np.outer(1 - .12 * v ** 4, [-.010, .019, 0]), 24, 4)), 'pouch', ['hips', 'thigh.R']))
    # coat skirts under the belt, trousers, tall boots with shin guards
    t = T['coat'] = Tile(768, 256, '#28272f', rough=.72); t.fold(np.sin(t.U * TAU * 9 + np.sin(t.U * 12)) * (.3 + .7 * t.V), .5, '#0b0a12', .003); t.band(.945, .962, '#c39a52', z=.004); P = ring(b,   .975, .62, .020, .228, 22, 108, 20, 340, waves=7, amp=.020, ry=.92, bell=.85, cy1=.02); bn, W = hang(c, 'coat', b, P, 7, 3, closed=False, stiff=.18, damp=.87); c.add(grid(P, 'coat', bn, weights=(bn, W), center=(0, 0, .8)))
    Fl = lambda V, U: folds(U, V, 31, 7, 2, 5) * (bump(V, .55, .10) + bump(V, .95, .08) + .2); t = T['trouser'] = Tile(256, 512, '#26252e', rough=.86); t.fold(Fl(t.V, t.U), .5, '#0e0d15'); t.c += (np.clip(Fl(t.V, t.U), 0, 1) * .08)[..., None]; c.both(grid(b.leg(.965, .34, .006, 48, F=Fl, amp=.006), 'trouser', b.LEG)); c.add(grid(b.torso(.85, .985, 12, off=.006), 'trouser', ['hips', 'thigh.L', 'thigh.R']))
    t = T['boot'] = Tile(256, 384, '#25222b', rough=.42); t.grain((12, 8), .2, 6, .004); t.fold(folds(t.U, t.V, 8, 6, 2, 3) * smooth(.4, .9, t.V), .5, '#0b080b'); t.band(-.1, .09, '#1a1518', z=.006); [t.band(v0, v0 + .045, '#4a3c3a', z=.008) for v0 in ()]; [t.band(v0, v0 + .035, '#15121a', z=.008) for v0 in (.24, .52, .80)]; [t.band(v0 + .036, v0 + .042, '#b8924e', z=.004) for v0 in (.24, .52, .80)]; [t.mix(1 - smooth(.012, .016, np.hypot(t.U - .97, (t.V - v0 - .022) * 1.5)), '#b9bfce', metal=.8, z=.008) for v0 in (.24, .52, .80)]
    c.both(grid(hem(b.leg(.455, .060, lambda z: .004 + .016 * smooth(.40, .455, z), 44, F=lambda V, U: folds(U, V, 8, 6, 2, 3) * smooth(.4, .9, V), amp=.004), .004, .02, 'start'), 'boot', b.LEG[1:]), b.shoe('bootf', high=.10, off=.004, heel=.018)); T['bootf'] = t = Tile(192, 192, '#25222b', rough=.4); t.grain((8, 8), .2, 6, .004); t.band(.64, .66, '#0f0b0d', z=-.006); t.mix(smooth(.80, .84, t.V) * .8, '#6f7488', metal=.7, rough=.3)
    pass
    # the cloak: a mantle over the shoulders and a long fall down the back
    gr = T['cloak'] = Tile(768, 768, '#1d5749', rough=.82); gr.fold(np.sin(gr.U * TAU * 6.5 + 1.1 * np.sin(gr.U * 9 + gr.V * 2)) * (.35 + .65 * gr.V), .55, '#081a1a', .004); gr.weave(150, .015); gr.mix(smooth(.55, 1, gr.V) * .45, '#0f2726'); gr.band(.955, 1.1, '#2f7d69', z=.004); gr.band(.948, .957, '#d3ab62', z=.005); gr.band(-.1, .018, '#3c7f6d', axis='u', z=.004); gr.band(.982, 1.1, '#3c7f6d', axis='u', z=.004); gr.mix(smooth(.60, .74, fbm(768, 768, (6, 9), 5, 4)) * smooth(.5, 1, gr.V) * .4, '#46564c')
    P = ring(b, 1.350, .135, .030, .345, 40, 96, 84, 276, waves=9, amp=.034, amp0=.004, bell=.8, seed=1, ry=.95, cy1=.09, hemf=lambda d: 1 - .05 * np.abs(np.cos(np.radians(d * 4)))); bn, W = hang(c, 'cloak', b, P, 6, 5, closed=False, parent='chest', stiff=.10, damp=.90); c.add(grid(P, 'cloak', bn, weights=(bn, W), center=(0, -.3, .8))); n = grid_normals(P); n *= np.sign((n * (P - [0, -.3, .8])).sum()); I = grid(P - n * .009, 'inner', bn, weights=(bn, W), center=(0, -.3, .8)); I.f = [q_[::-1] for q_ in I.f]; c.add(I); T['inner'] = t = Tile(256, 256, '#14201f', rough=.9); t.fold(np.sin(t.U * TAU * 6.5), .4, '#060a0c')
    a = np.radians(np.linspace(24, 336, 97))[None]; t_ = np.linspace(0, 1, 16)[:, None]; sd = np.abs(np.sin(a)) ** 1.5; rx = lerp(.080, .285, t_ ** .85); ry = lerp(.075, .150, t_ ** .7); z = 1.478 - (.010 * t_ + (.085 * sd + .215 * (1 - sd)) * t_ ** 1.9) + .006 * np.sin(a * 11) * t_; P = np.stack([np.sin(a) * rx, -np.cos(a) * ry * (1 + .04 * np.sin(a * 11) * t_) + .014 - .02 * t_ * np.clip(np.cos(a), 0, 1), z], -1)
    sb = ['chest', 'shoulder.L', 'shoulder.R', 'upperarm.L', 'upperarm.R']; rx2 = lerp(.080, .400, t_ ** .9); ry2 = lerp(.075, .190, t_ ** .6); z2 = 1.470 - (.012 * t_ + (.085 * sd + .300 * (1 - sd)) * t_ ** 1.7) + .010 * np.sin(a * 13) * t_ ** 2; P2 = np.stack([np.sin(a) * rx2, -np.cos(a) * ry2 * (1 + .06 * np.sin(a * 13) * t_) + .014, z2], -1); c.add(shell(P2, .004, 'mantle', sb, (0, .01, 1.20))); c.add(shell(P, .005, 'mantle', sb, (0, .01, 1.25))); T['mantle'] = t = Tile(512, 192, '#1d5749', rough=.82); t.fold(np.sin(t.U * TAU * 9.5) * t.V, .45, '#081a1a'); t.band(.93, 1.1, '#2f7d69', z=.004); t.band(.915, .935, '#d3ab62', z=.005)
    # fur: four overlapping rows of pale tufts from the collar bones round the back
    r = rng(9); nf = lambda x: norm((x - np.array([0, .012, 1.335])) / np.array([.30, .19, .20]) ** 2)
    for row, (rt_, ln, wd) in enumerate(((.98, .088, .0225), (.84, .100, .0240), (.70, .104, .0245), (.56, .104, .0245), (.42, .100, .0235), (.28, .092, .0220), (.14, .082, .0200), (.02, .074, .0180))):
        m = 27 - row
        for i in range(m):
            u_ = np.clip((i + .5 * (row % 2) + r.uniform(-.25, .25)) / (m - 1), 0, 1); j = u_ * 96; j0 = int(min(j, 95)); k0 = int(rt_ * 15); p = P[k0, j0] * (1 - (j - j0)) + P[k0, j0 + 1] * (j - j0); aa = np.radians(24 + 312 * u_); o_ = np.array([np.sin(aa), -np.cos(aa), 0]); up_ = np.array([0, 0, 1.]); fr = max(np.cos(aa), 0); ed = smooth(0, .07, min(u_, 1 - u_)); L_ = ln * 1.38 * r.uniform(.85, 1.3) * (.62 + .38 * ed); q = np.linspace(0, 1, 13)[:, None]
            tg = np.array([np.cos(aa), np.sin(aa), 0]); bend = .55 * np.sin(aa * 5 + row * 1.9) + r.normal() * .25 + .35 * np.sign(np.sin(aa)); inn = 1 - rt_                 # neighbours lean together, tips curl up and round
            path = p + up_ * .010 + (o_ * (.62 - .22 * fr + .10 * inn) + tg * bend * q * .75) * L_ * q + up_ * L_ * (.34 * np.sin(q * 2.2) * (.7 + .8 * inn) - (.62 + .45 * fr) * q ** 1.3 + .60 * q ** 4)
            z_ = lock(path, wd * 1.95 * r.uniform(.8, 1.2) * (.65 + .35 * ed), 0.0130, nf, f'fur{r.integers(3)}', sb, root=.80, peak=.26, tip=.01, seg=8, pw=1.0, mat='hair', group='fur'); z_.n = nf(z_.v); c.add(z_)
    gc = np.array([.112, -.178, 1.318]); T['gem'] = t = Tile(64, 64, '#1fae93', rough=.15); t.mix(smooth(.55, 0, np.hypot(t.U - .4, t.V - .6)), '#c8fff0'); t.e += smooth(.7, 0, np.hypot(t.U - .5, t.V - .5))[..., None] * np.array([.05, .45, .36]); T['gold'] = Tile(32, 32, '#d3ab62', rough=.3, metal=.8)          # clasp with a green stone on the cloak
    q = np.linspace(0, TAU, 33); c.add(ball(gc, (.0215, .0085, .0215), 'gem', ['chest'], 12), grid(tube(gc + np.stack([np.cos(q) * .0245, 0 * q, np.sin(q) * .0245], 1), .0050, 8, (0, 1, 0), cap=False), 'gold', ['chest'])); c.add([grid(capped(rings(gc + np.outer(np.linspace(0, 1, 6), [np.cos(k) * .022, 0, np.sin(k) * .022]) + [np.cos(k) * .025, 0, np.sin(k) * .025], np.outer(np.linspace(1, .05, 6), [-np.sin(k) * .008, 0, np.cos(k) * .008]), np.outer(np.linspace(1, .05, 6), [0, .005, 0]), 8, 2)), 'gold', ['chest']) for k in np.arange(4) * np.pi / 2])
    # long sword in a dark scabbard across the back; the drawn one goes in the hand
    T['metal'] = m = Tile(96, 96, '#3d3f4c', rough=.3, metal=.85); m.grain((8, 8), .15); T['blade'] = t = Tile(96, 512, '#8f98ad', rough=.18, metal=.95); t.mix(bump(t.U, .25, .10) + bump(t.U, .75, .10), '#3b4157', z=-.004); t.e += (bump(t.U, .25, .035) + bump(t.U, .75, .035))[..., None] * np.array([.10, .55, .50]) * .8
    d = norm(np.array([.46, .20, -.86])); s_ = np.array([-.215, .200, 1.560]); q = np.linspace(0, 1, 14); c.add(grid(tube(s_ + np.outer(.02 + q * .84, d), .0235 * (1 - .25 * q), 12, (0, 1, 0), .5), 'leather', ['chest'])); c.add([grid(tube(s_ + np.outer([v0, v0 + .02, v0 + .04], d), .0265, 12, (0, 1, 0), .55), 'metal', ['chest']) for v0 in (.02, .30, .80)])
    b.J['hilt'] = (tuple(s_), tuple(s_ - d * .20), 'chest'); hl = dict(group='sheathed'); e1 = np.cross(d, [0, 1., 0]); c.add(grid(tube(s_ + np.outer(-np.linspace(.0, .20, 10), d), .0125, 10, (0, 1, 0)), 'grip', ['hilt'], **hl), grid(tube(s_ + np.outer(np.linspace(-.075, .075, 9), e1), .0085, 8, (0, 1, 0)), 'metal', ['hilt'], **hl), ball(s_ - d * .215, .017, 'metal', ['hilt'], 8, **hl))
    c.add(sword(c, 'blade', 'grip', L=.95, w=.024, guard=.085)); c.opt = dict(drawn=1); return c.done()


CAST = dict(cloak=cloak, hero=hero, fairy=fairy, knight=knight, archer=archer, goblin=goblin)
