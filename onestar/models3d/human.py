"""The shared body: skeleton, head with a painted face, ears, neck, hands, shoes, hair cap."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
from scipy.ndimage import map_coordinates
from kit import *

SEGS = 48


class Body:
    def __init__(s, height=1.76, wide=1.0, female=False, head=1.08, arm=1.0, leg=1.0, waist=1.0, bust=0.0, hip=1.0):
        s.k = height / 1.76; s.female, s.hs, s.ak, s.lk = female, head, arm, leg
        z = [.80, .86, .92, .98, 1.04, 1.10, 1.16, 1.24, 1.32, 1.375, 1.415, 1.445, 1.47, 1.50, 1.56]
        if female:
            rx = [.150, .158, .160, .148, .126, .114, .118, .132, .141, .139, .117, .078, .046, .043, .042]; ry = [.098, .108, .110, .100, .086, .078, .082, .096, .094, .084, .070, .056, .048, .044, .044]
        else:
            rx = [.145, .150, .152, .147, .139, .136, .143, .157, .166, .163, .138, .092, .056, .046, .045]; ry = [.096, .104, .106, .100, .094, .092, .099, .112, .114, .102, .086, .068, .054, .048, .047]
        cy = [.004, .006, .008, .004, .0, -.002, -.002, .002, .008, .014, .016, .016, .014, .010, .006]
        rx = np.array(rx) * np.interp(z, [.8, 1.0, 1.1, 1.3, 1.47], [hip, hip, waist, wide, 1]); ry = np.array(ry)
        s.t = curve(z, np.stack([rx, ry, cy, np.interp(z, [.8, 1.3, 1.45], [2.3, 2.5, 2.05])], -1)); s.bust = bust
        s.sx = .150 * wide if female else .172 * wide
        ax = s.sx; L = 1.0
        s.J = {
            'root': ((0, 0, 0), (0, -.15, 0), None), 'hips': ((0, 0, .93), (0, 0, 1.03), 'root'), 'spine': ((0, 0, 1.03), (0, 0, 1.18), 'hips'),
            'chest': ((0, 0, 1.18), (0, .005, 1.44), 'spine'), 'neck': ((0, .012, 1.44), (0, .004, 1.535), 'chest'), 'head': ((0, .004, 1.535), (0, 0, 1.78), 'neck'),
            'lids': ((0, -.03, 1.62), (0, -.03, 1.68), 'head'),
            'shoulder.L': ((.03, .006, 1.405), (ax - .012, .010, 1.395), 'chest'), 'upperarm.L': ((ax - .005, .010, 1.392), (ax + .245 * L, .012, 1.392), 'shoulder.L'),
            'forearm.L': ((ax + .245, .012, 1.392), (ax + .480, .008, 1.392), 'upperarm.L'), 'hand.L': ((ax + .480, .008, 1.392), (ax + .565, .004, 1.388), 'forearm.L'),
            'thigh.L': ((.088 * hip, .004, .905), (.090 * hip, -.006, .490), 'hips'), 'shin.L': ((.090 * hip, -.006, .490), (.088 * hip, .012, .085), 'thigh.L'),
            'foot.L': ((.088 * hip, .012, .085), (.092 * hip, -.105, .025), 'shin.L'), 'toe.L': ((.092 * hip, -.105, .025), (.093 * hip, -.180, .020), 'foot.L')}
        s.wrist = np.array([ax + .480, .008, 1.392])
        for i, (y, ln) in enumerate(((-.029, .070), (-.0095, .079), (.0100, .073), (.0285, .057))):
            b = s.wrist + [.088 - abs(i - 1.2) * .003, y, -.002]; m = b + [ln * .52, y * .08, -.006]; e = m + [ln * .46, y * .05, -.012]
            s.J[f'f{i}a.L'] = (tuple(b), tuple(m), 'hand.L'); s.J[f'f{i}b.L'] = (tuple(m), tuple(e), f'f{i}a.L')
        b = s.wrist + [.024, -.026, -.008]; m = b + [.032, -.026, -.010]; e = m + [.032, -.012, -.006]
        s.J['tha.L'] = (tuple(b), tuple(m), 'hand.L'); s.J['thb.L'] = (tuple(m), tuple(e), 'tha.L')
        s.J['grip.L'] = (tuple(s.wrist + [.078, 0, -.030]), tuple(s.wrist + [.078, -.12, -.030]), 'hand.L')
        for n in [n for n in s.J if n.endswith('.L')]:
            a, b, p = s.J[n]; s.J[n[:-1] + 'R'] = ((-a[0], *a[1:]), (-b[0], *b[1:]), p[:-1] + 'R' if p.endswith('.L') else p)
        s.hc = np.array([0, .0, 1.535 + .105 * head - .024]); s.hip = hip
        s.extra = {}

    # ---- torso surface used by skin and every garment
    def torso(s, z0, z1, rows=40, off=0.0, seg=64, F=None, amp=.004, shape=None, a0=0., a1=1.):
        """Column 0 is the middle of the back, 0.5 the middle of the chest."""
        z = np.linspace(z0, z1, rows); q = s.t(z); o = np.broadcast_to(off(z) if callable(off) else off, z.shape)
        u = np.linspace(a0, a1, seg + 1); a = u * TAU + np.pi / 2
        e = q[:, 3][:, None]; ca, sa = np.cos(a)[None], np.sin(a)[None]
        x = np.sign(ca) * np.abs(ca) ** (2 / e) * (q[:, 0] + o)[:, None]; y = np.sign(sa) * np.abs(sa) ** (2 / e) * (q[:, 1] + o)[:, None] + q[:, 2][:, None]
        P = np.stack([x, y, np.broadcast_to(z[:, None], x.shape)], -1)
        front = smooth(0, .5, -np.sin(a))[None]
        if s.bust: P[..., 1] -= s.bust * front * bump(z, 1.285, .058)[:, None] * (bump(np.abs(x), .058, .052) + .35 * bump(x, 0, .05))
        else: P[..., 1] -= .012 * front * bump(z, 1.31, .07)[:, None] * bump(np.abs(x), .07, .07)
        # shoulder blades and the small of the back
        P[..., 1] += .008 * (1 - front) * bump(z, 1.33, .07)[:, None] * bump(np.abs(x), .08, .05)
        if F is not None: vv, uu = np.meshgrid(np.linspace(0, 1, rows), u, indexing='ij'); n = grid_normals(P); n = n * np.sign((n * (P - P.mean(1, keepdims=True))).sum()); P = P + n * (F(uu, vv) * amp)[..., None]
        if shape is not None: P = shape(P)
        if a0 == 0 and a1 == 1: P[:, -1] = P[:, 0]
        return P

    def arm_r(s, x):
        """Skin radius along the arm, x measured from the shoulder joint."""
        k = s.ak * (.86 if s.female else 1.0)
        return curve([-.06, 0, .06, .14, .225, .25, .31, .40, .47, .50], np.array([.050, .051, .048, .045, .038, .038, .041, .034, .0265, .026]) * k)(x)

    def sleeve(s, x0, x1, off=.006, rows=36, seg=32, F=None, amp=.004, droop=0.0):
        """Tube along the left arm, from x0 to x1 past the shoulder joint."""
        x = np.linspace(x0, x1, rows); r = s.arm_r(x) + (off(x) if callable(off) else off); a = np.linspace(0, 1, seg + 1) * TAU
        cz = 1.392 - .016 * smooth(.06, -.06, x); vert = 1 + .10 * smooth(.08, -.05, x)
        P = np.stack([np.broadcast_to((x + s.sx - .005)[:, None], (rows, seg + 1)), .010 + np.cos(a)[None] * r[:, None], cz[:, None] + np.sin(a)[None] * (r * vert)[:, None]], -1)
        P[..., 2] -= droop * np.clip(-np.sin(a), 0, 1)[None] * smooth(0, 1, np.linspace(0, 1, rows))[:, None]
        if F is not None: vv, uu = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, seg + 1), indexing='ij'); d = np.stack([0 * uu, np.cos(TAU * uu), np.sin(TAU * uu)], -1); P = P + d * (F(uu, vv) * amp)[..., None]
        P[:, -1] = P[:, 0]; return P

    def leg_r(s, z):
        k = s.lk
        return curve([.04, .09, .16, .30, .38, .46, .50, .56, .70, .82, .92, .97], np.array([.036, .036, .040, .053, .056, .050, .051, .056, .070, .084, .090, .084]) * k)(z)

    def leg(s, z0, z1, off=.004, rows=48, seg=32, F=None, amp=.004, sq=1.0):
        """Tube down the left leg from z0 to z1."""
        z = np.linspace(z0, z1, rows); r = s.leg_r(z) + (off(z) if callable(off) else off); a = np.linspace(0, 1, seg + 1) * TAU
        cx = np.interp(z, [.085, .49, .905], [.088, .090, .088]) * s.hip - .004 * smooth(.7, .95, z); cy = curve([.04, .09, .3, .38, .49, .7, .92], [.012, .012, .014, .012, -.004, .002, .006])(z)
        P = np.stack([cx[:, None] + np.cos(a)[None] * r[:, None] * (.94 + .02 * sq), cy[:, None] + np.sin(a)[None] * r[:, None] * 1.05, np.broadcast_to(z[:, None], (rows, seg + 1))], -1)
        if F is not None: vv, uu = np.meshgrid(np.linspace(0, 1, rows), np.linspace(0, 1, seg + 1), indexing='ij'); d = np.stack([np.cos(TAU * uu), np.sin(TAU * uu), 0 * uu], -1); P = P + d * (F(uu, vv) * amp)[..., None]
        P[:, -1] = P[:, 0]; return P

    ARM = ['chest', 'shoulder.L', 'upperarm.L', 'forearm.L', 'hand.L']
    LEG = ['hips', 'thigh.L', 'shin.L', 'foot.L']
    TOR = ['hips', 'spine', 'chest', 'neck', 'shoulder.L', 'shoulder.R', 'thigh.L', 'thigh.R']

    # ---- head
    def skull(s, p):
        f = s.female
        d = ell(p, (0, .014, .040), (.079, .097, .090))
        d = smin(d, ell(p, (0, -.022, -.022), (.057 if f else .0575, .064, .072 if f else .078)), .035)
        d = smin(d, ell(p, (0, -.050, -.077 if f else -.083), (.015 if f else .017, .018, .018)), .040)
        for x in (1, -1):
            d = smin(d, ell(p, (x * .033, -.045, -.024), (.029, .033, .032)), .030)
            if not f: d = smin(d, ell(p, (x * .034, -.010, -.058), (.018, .026, .020)), .030)
            d = smax(d, -ell(p, (x * .034, -.104, -.014 if f else -.009), (.022, .016, .015)), .016)
        d = smin(d, cone(p, (0, -.080, .004), (0, -.0955, -.034), .0045, .0062 if f else .0070), .014)
        d = smin(d, ell(p, (0, -.0785, -.0585), (.012, .006, .0055)), .012)
        return smax(d, -ell(p, (0, -.0945, -.0605), (.016, .004, .0016)), .006)

    def head_sdf(s, p): return s.skull((p - s.hc) / s.hs) * s.hs

    def head_part(s, face, skin, rows=64, cols=80, sdf=None, size=1024, paint=None):
        sdf = sdf or s.skull
        u = np.linspace(0, 1, cols + 1); c = u * 2 - 1; ph = np.pi * (.42 * c + .58 * c ** 3)   # dense at the front
        v = np.linspace(0, 1, rows); th = np.pi * (1 - (.02 + .96 * v)); d = np.stack([np.sin(th)[:, None] * np.sin(ph)[None], -np.sin(th)[:, None] * np.cos(ph)[None], np.cos(th)[:, None] * np.ones_like(ph)[None]], -1)
        o = np.array([0, -.012, -.006]); lo = np.full(d.shape[:2], .01); hi = np.full(d.shape[:2], .30)
        for _ in range(34): m = (lo + hi) / 2; ins = sdf(o + d * m[..., None]) < 0; lo = np.where(ins, m, lo); hi = np.where(ins, hi, m)
        P = o + d * lo[..., None]; P[:, -1] = P[:, 0]; s.hgrid = P
        t = Tile(size, size, skin, rough=.62); gy = t.V * (rows - 1); gx = t.U * cols
        X = np.stack([map_coordinates(P[..., i], [gy, gx], order=1, mode='nearest') for i in range(3)], -1)
        paint(s, t, X, face, skin); s.headtile = t
        return grid(s.hc + P * s.hs, 'head', ['head'], center=s.hc + o * s.hs, mat='face')

    def ears(s, tile, long=0.0):
        r = np.linspace(0, 1, 9)[:, None]; a = np.linspace(0, TAU, 29)[None]; ca, sa = np.cos(a), np.sin(a)
        h = .031 * (1 + .12 * sa); w = .017 * (1 + .25 * sa)
        y = r * ca * w; z = r * sa * h
        if long: k = np.clip(sa * .75 - ca * -.35, 0, 1) ** 2 * r; z = z + k * long * .55; y = y + k * long
        x = .010 * bump(r, .82, .16) - .007 * (1 - r) ** .7 + .004 * bump(r, .45, .14) * (ca > -.5); x = np.broadcast_to(x, y.shape) + .10 * y + (.9 * long * 0 if not long else np.clip(sa, 0, 1) ** 2 * r * long * .5)
        F = np.stack([x + .006, y, z], -1); Bk = np.stack([x * .2 - .006 * (1 - r) - .001 + (np.clip(sa, 0, 1) ** 2 * r * long * .5 if long else 0), y * .98, z * .98], -1)
        P = np.concatenate([F, Bk[::-1]]); c = np.array([.0735, .008, -.016]); P = (P + c) * s.hs + s.hc
        e = grid(P, tile, ['head'], center=s.hc + c * s.hs - [.004, 0, 0])
        return [e, e.mirror()]

    def lids(s, face, skin):
        """Eyelids: rest hidden inside the head, slide out along the face for a blink."""
        out = []; z0, z1 = face['ez'] + face['eh'] * .62, face['ez'] - face['eh'] * .60; w = face['ew'] * .60
        X, Z = np.meshgrid(np.linspace(face['ex'] - w, face['ex'] + w, 15), np.linspace(z0, z1, 10)); arch = np.clip(1 - ((X - face['ex']) / w) ** 2, 0, 1)
        Z = lerp(face['ez'] + face['tilt'] * (X - face['ex']) * .5, Z, arch ** .6)
        y = np.full(X.shape, -.14)
        for _ in range(40): y += np.maximum(s.skull(np.stack([X, y, Z], -1)), 0) * .9
        P = np.stack([X, y - .0016, Z], -1)
        p = grid(s.hc + P * s.hs + [0, .016, .010], 'lid', ['lids'], center=s.hc); return [p, p.mirror()]

    def neck_part(s, tile, z0=1.36): return grid(s.torso(z0, 1.575, 20, seg=40), tile, ['chest', 'neck', 'head'])

    # ---- hand
    def hand_sdf(s, off=0.0, claw=0.0, fat=1.0):
        w = s.wrist; J = s.J; fat = fat * (.9 if s.female else 1.0)
        def f(p):
            q = p - w; c = np.array([.047, -.001, -.001]); h = np.array([.034, .026 * (.94 if s.female else 1), .004]); d = np.abs(q - c) - h
            r = np.linalg.norm(np.maximum(d, 0), axis=-1) + np.minimum(d.max(-1), 0) - .0098 * fat
            r = smin(r, cone(p, w + [-.012, 0, 0], w + [.03, 0, 0], .021 * fat, .018 * fat), .016)
            r = smin(r, ell(p, w + [.040, -.022, -.007], (.026, .014, .013)), .014)
            for i in range(4):
                a, m, _ = J[f'f{i}a.L']; m2, e, _ = J[f'f{i}b.L']; k = (1, 1.03, 1, .87)[i] * fat
                g = smin(cone(p, a, m, .0092 * k, .0080 * k), cone(p, m2, e, .0080 * k, .0058 * k), .004); r = smin(r, g, .006)
                if claw: r = smin(r, cone(p, np.array(e), np.array(e) + [claw, 0, -claw * .55], .0062 * k, .0008), .003)
            a, m, _ = J['tha.L']; m2, e, _ = J['thb.L']; g = smin(cone(p, a, m, .0125 * fat, .0095 * fat), cone(p, m2, e, .0095 * fat, .0065 * fat), .004); r = smin(r, g, .012)
            if claw: r = smin(r, cone(p, np.array(e), np.array(e) + [claw * .8, -claw * .3, -claw * .4], .0066, .0008), .003)
            return r - off
        return f

    def hand(s, tile, off=0.0, claw=0.0, fat=1.0, step=.0052):
        w = s.wrist; f = s.hand_sdf(off, claw, fat); x1 = .19 + claw
        clip = lambda p: np.maximum(f(p), (w[0] - .012) - p[..., 0])
        bones = ['hand.L'] + [f'f{i}{c}.L' for i in range(4) for c in 'ab'] + ['tha.L', 'thb.L']
        uv = lambda v: np.stack([(v[:, 0] - w[0] + .02) / (x1 + .02), np.clip((v[:, 1] - w[1] + .085) / .135, 0, 1)], -1)
        return mc(clip, w + [-.018, -.085, -.050 - claw], w + [x1, .050, .030], step, tile, bones, uv)

    # ---- footwear
    def shoe(s, tile, sole='sole', rows=30, high=.095, long=1.0, wide=1.0, heel=.0, toe=2.4, off=0.0):
        t = np.linspace(0, 1, rows); y = lerp(.062, -.178 * long, t); x0 = np.interp(t, [0, .5, 1], [.088, .090, .095]) * s.hip
        end = np.sqrt(np.clip(1 - (np.abs(t - .5) * 2) ** 7, 0, 1)); w = curve([0, .15, .45, .72, .9, 1], [.026, .034, .034, .044, .040, .030])(t) * wide * end + off
        top = curve([0, .12, .3, .45, .6, .8, 1], [high * .92, high, high, .080, .058, .044, .034])(t) + off; bot = .014 + heel * smooth(.62, .30, t)
        hgt = np.maximum((top - bot) * (.35 + .65 * end), .004); a = np.linspace(0, 1, 33) * TAU - np.pi / 2; ca, sa = np.cos(a)[None], np.sin(a)[None]
        X = x0[:, None] + np.sign(ca) * np.abs(ca) ** (2 / toe) * w[:, None]; up = (np.sign(sa) * np.abs(sa) ** (2 / toe) + 1) / 2
        P = np.stack([X * 1.0 - 0, np.broadcast_to(y[:, None], X.shape), bot[:, None] + up * hgt[:, None]], -1); narrow = 1 - .42 * smooth(.35, 1, up) * smooth(.95, .5, t)[:, None]
        P[..., 0] = x0[:, None] + (P[..., 0] - x0[:, None]) * narrow; P[:, -1] = P[:, 0]
        S = [grid(capped(P), tile, ['foot.L', 'toe.L', 'shin.L'])]
        q = np.linspace(0, 1, rows + 6); yy = lerp(.066, -.184 * long, q); e2 = np.sqrt(np.clip(1 - (np.abs(q - .5) * 2) ** 7, 0, 1)); ww = curve([0, .15, .45, .72, .9, 1], [.029, .037, .035, .047, .043, .032])(q) * wide * np.maximum(e2, .15) + off
        xx = np.interp(q, [0, .5, 1], [.088, .090, .095]) * s.hip; lift = heel * smooth(.62, .34, q); low = lift * smooth(.30, .42, q)
        ring = lambda z, k: np.stack([xx + 0 * z, yy, z], -1)
        r0, r1 = low, .018 + lift; Q = []
        for k, z in ((0, r0), (.94, r0), (1, r0 + .003), (1, r1 - .002), (.95, r1), (0, r1)):
            left = np.stack([xx - ww * k, yy, z], -1); right = np.stack([xx + ww * k, yy, z], -1); Q.append(np.concatenate([left, right[::-1], left[:1]]))
        S.append(grid(np.stack(Q), sole, ['foot.L', 'toe.L'], center=(xx.mean(), yy.mean(), .010)))
        return S

    # ---- hair base
    def cap(s, tile, off=.004, front=.052, side=-.012, back=-.085, temple=.02):
        """Hair-coloured shell under the locks. Heights are the hairline in head units."""
        P = s.hgrid; n = grid_normals(P, True); n = n * np.sign((n * P).sum()); ph = np.arctan2(P[..., 0], -P[..., 1]); a = np.abs(ph) / np.pi
        line = np.interp(a, [0, .18, .30, .42, .55, 1], [front, front * .9, temple, side, lerp(side, back, .5), back]); d = P[..., 2] - line
        o = off * smooth(-.004, .012, d) - .004 * smooth(.004, -.006, d); Q = P + n * (o / s.hs)[..., None]
        keep = d.max(1) > -.01; i0 = np.argmax(keep); return grid(s.hc + Q[i0:] * s.hs, tile, ['head'], center=s.hc)

    def nrm(s, p): return grad(s.head_sdf, p)

    def on_head(s, az, el, off=.004):
        """Point on the skull; az 0 = front, +90 = the character's left, el in degrees."""
        a, e = np.radians(az), np.radians(el); d = np.array([np.cos(e) * np.sin(a), -np.cos(e) * np.cos(a), np.sin(e)]); o = s.hc + np.array([0, .008, .025]) * s.hs; lo, hi = .02, .3
        for _ in range(30):
            m = (lo + hi) / 2
            if s.head_sdf((o + d * m)[None])[0] < off: lo = m
            else: hi = m
        return o + d * lo

    def body_sdf(s, off=.012):
        def f(p):
            z = p[..., 2]; q = s.t(z); d = (np.sqrt((p[..., 0] / (q[..., 0] + off)) ** 2 + ((p[..., 1] - q[..., 2]) / (q[..., 1] + off)) ** 2) - 1) * np.minimum(q[..., 0], q[..., 1])
            d = smin(d, cone(p, (s.sx, .01, 1.392), (s.sx + .2, .01, 1.392), .056 + off, .05 + off), .03); return smin(d, cone(p, (-s.sx, .01, 1.392), (-s.sx - .2, .01, 1.392), .056 + off, .05 + off), .03)
        return f

    def finish(s, parts):
        for p in parts: p.v = p.v * s.k
        s.J = {n: (np.array(a) * s.k, np.array(b) * s.k, p) for n, (a, b, p) in s.J.items()}
        return parts


# ---------------------------------------------------------------- the painted face
def face_image(F, skin, W=1700):
    """Paint eyes, brows, nose and mouth on a flat picture covering x -.095...095, z -.125...065 (head units)."""
    sc = W / .19; H = int(.19 * sc); im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = lambda x, z: ((x + .095) * sc, (.065 - z) * sc)
    col = lambda c, a=255: tuple(int(v * 255) for v in (hexc(c) if isinstance(c, str) else c)) + (a,)
    def poly(pts, c, a=255, blur=0, clip=None):
        l = Image.new('L', (W, H), 0); ImageDraw.Draw(l).polygon([px(*p) for p in pts], fill=a)
        if blur: l = l.filter(ImageFilter.GaussianBlur(blur * sc))
        if clip is not None: l = ImageChops.multiply(l, clip)
        im.paste(Image.new('RGBA', (W, H), col(c)), (0, 0), l) if False else im.alpha_composite(Image.merge('RGBA', [Image.new('L', (W, H), v) for v in col(c)[:3]] + [l]))
        return l
    def bez(ps, n=40):
        t = np.linspace(0, 1, n)[:, None]; ps = np.array(ps, float)
        if len(ps) == 3: return (1 - t) ** 2 * ps[0] + 2 * t * (1 - t) * ps[1] + t * t * ps[2]
        return (1 - t) ** 3 * ps[0] + 3 * t * (1 - t) ** 2 * ps[1] + 3 * t * t * (1 - t) * ps[2] + t ** 3 * ps[3]
    def stroke(ps, w, c, a=255, blur=0, prof=lambda t: np.sin(np.pi * np.clip(t, .02, .98)) ** .7, clip=None):
        q = bez(ps); d = np.gradient(q, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9); n = np.stack([-d[:, 1], d[:, 0]], 1); r = (w * prof(np.linspace(0, 1, len(q))))[:, None] / 2
        return poly(np.concatenate([q + n * r, (q - n * r)[::-1]]), c, a, blur, clip)
    def oval(cx, cz, rx, rz, c, a=255, blur=0, clip=None):
        t = np.linspace(0, TAU, 60); return poly(np.stack([cx + rx * np.cos(t), cz + rz * np.sin(t)], 1), c, a, blur, clip)

    sh = F.get('shadow', '#d98f86'); ex, ez, ew, eh, tilt = (F[k] for k in ('ex', 'ez', 'ew', 'eh', 'tilt')); line = F.get('line', '#2a1a20')
    for s_ in (1, -1):
        X = lambda x: s_ * x
        inn = (X(ex - ew / 2), ez - tilt * ew * .5 - eh * .10); out = (X(ex + ew / 2), ez + tilt * ew * .5 + eh * .06)
        top = bez([inn, (X(ex - ew * .30), ez + eh * .86), (X(ex + ew * .28), ez + eh * .92 + tilt * ew * .35), out]); bot = bez([out, (X(ex + ew * .30), ez - eh * .62), (X(ex - ew * .22), ez - eh * .66), inn])
        shape = np.concatenate([top, bot])
        oval(X(ex), ez + eh * .2, ew * .75, eh * 1.0, sh, 70, .006)                      # soft socket shade
        m = poly(shape, F.get('white', '#fbf6f6'))
        poly(np.concatenate([top, (top - [0, eh * .26])[::-1]]), '#9a93ad', 150, .0008, m)
        ir = eh * F.get('iris', .56); ix = X(ex - ew * .015) ; iz = ez + eh * .06; irx = ir * F.get('irisw', .86); c1, c2, c3 = F['eye']
        oval(ix, iz, irx, ir, c1, 255, 0, m); oval(ix, iz - ir * .15, irx * .86, ir * .80, c2, 255, .0010, m); oval(ix, iz - ir * .50, irx * .60, ir * .40, c3, 235, .0012, m)
        if F.get('slit'): oval(ix, iz, irx * .22, ir * .62, '#12080c', 255, .0002, m)
        else: oval(ix, iz + ir * .04, irx * .42, ir * .46, '#140b12', 255, .0004, m)
        for k in range(14):
            a = TAU * k / 14; stroke([(ix + irx * .48 * np.cos(a), iz + ir * .5 * np.sin(a)), (ix + irx * .66 * np.cos(a), iz + ir * .68 * np.sin(a)), (ix + irx * .86 * np.cos(a), iz + ir * .88 * np.sin(a))], .0007, c3, 90, 0, clip=m)
        poly(np.concatenate([top, (top - [0, eh * .20])[::-1]]), '#1a0f18', 120, .0010, m)
        oval(ix - .30 * irx, iz + ir * .42, irx * .27, ir * .23, '#ffffff', 255, .0002, m); oval(ix + .36 * irx, iz - ir * .42, irx * .14, ir * .13, '#ffffff', 220, .0002, m)
        lw = F.get('lash', .0036); q = bez([inn, (X(ex - ew * .30), ez + eh * .90), (X(ex + ew * .28), ez + eh * .98 + tilt * ew * .35), (out[0] + s_ * ew * .05, out[1] + eh * .04)], 50); th = lw * (.35 + .9 * np.linspace(0, 1, 50) ** .8) * np.where(np.linspace(0, 1, 50) > .93, np.linspace(1, .2, 50) * 0 + .7, 1)
        poly(np.concatenate([q + np.stack([0 * th, th * .75], 1), (q - np.stack([0 * th, th * .25], 1))[::-1]]), line)
        if F.get('flick', 0):
            for k, (u, l) in enumerate(((.99, 1), (.90, .8), (.80, .55))):
                p = q[int(u * 49)]; stroke([p, p + [s_ * ew * .10 * l, eh * .10 * l], p + [s_ * ew * .20 * l * F['flick'], eh * .34 * l * F['flick']]], lw * .8, line, prof=lambda t: 1 - t * .95)
        stroke([(X(ex + ew * .46), ez + tilt * ew * .4 - eh * .10), (X(ex + ew * .30), ez - eh * .58), (X(ex - ew * .02), ez - eh * .64)], .0014, F.get('lower', '#7d4a4c'), 230)
        stroke([(X(ex - ew * .30), ez + eh * .92), (X(ex + ew * .05), ez + eh * 1.20 + tilt * ew * .2), (X(ex + ew * .48), ez + eh * .72 + tilt * ew * .5)], .0012, '#a9605c', 190)
        bz = ez + F['brow']; bt = F.get('browtilt', .2); bw = F.get('browth', .0040)
        stroke([(X(ex - ew * .62), bz - bt * ew * .55), (X(ex + ew * .05), bz + eh * .22), (X(ex + ew * .72), bz + bt * ew * .10)], bw, F['browc'], 255, .0002, prof=lambda t: np.minimum(1, t * 6 + .45) * (1 - t ** 2.2 * .92))
        if F.get('blush'): oval(X(ex + .006), ez - eh * .5 - .017, .016, .008, F['blush'], 90, .006)
    nz = -.0375
    stroke([(.0010, nz + .001), (.0052, nz - .0025), (.0068, nz + .003)], .0018, '#a8554f', 210, .0003); oval(-.0045, nz - .0015, .0016, .0009, '#a8554f', 150, .0004); oval(0, nz - .006, .009, .0035, sh, 95, .0025); stroke([(.0075, nz + .006), (.0060, nz + .018), (.0062, nz + .034)], .0045, sh, 70, .0018); oval(-.0012, nz + .005, .0022, .0040, '#fff6ee', 130, .0012)
    mz, mw = -.0600, F.get('mouth', .0135); mc_ = F.get('mouthc', 0.0)
    stroke([(-mw, mz + mc_), (0, mz - mc_ * 1.2 - .0006), (mw, mz + mc_ * 1.1)], .0021, '#7a3238', 255, .0002, prof=lambda t: .55 + .45 * np.sin(np.pi * t) + .35 * (np.abs(t - .5) > .44)); oval(0, mz - .0048, mw * .55, .0026, F.get('lip', '#d98a84'), 130, .0014); oval(0, mz + .0030, mw * .5, .0016, F.get('lip', '#d98a84'), 80, .0012); oval(0, mz - .0095, mw * .5, .0020, sh, 100, .0016)
    for x, z, l, a in F.get('marks', []): stroke([(x, z), (x + l * np.cos(a) * .5, z + l * np.sin(a) * .5 + .001), (x + l * np.cos(a), z + l * np.sin(a))], .0018, '#a3262a', 235, .0002)
    return np.asarray(im, float)[::-1] / 255, .19


def paint_face(b, t, X, F, skin):
    img, span = face_image(F, skin); H, W = img.shape[:2]; k = 1
    gx = (X[..., 0] + .095) / span * W; gz = (X[..., 2] + .125) / span * H; a = [map_coordinates(img[..., i], [gz, gx], order=1, mode='constant') for i in range(4)]
    front = smooth(-.005, -.03, X[..., 1]); sh = hexc(F.get('shadow', '#d98f86'))
    under = smooth(-.085, -.108, X[..., 2]); t.mix(under * .55, sh); t.mix(smooth(.03, .075, X[..., 2]) * .35, sh)                               # under the chin, under the fringe
    t.mix(smooth(.045, .075, np.abs(X[..., 0])) * front * .28, sh)
    t.mix(bump(X[..., 2], -.008, .02) * bump(np.abs(X[..., 0]), .034, .02) * front * .15, '#fff3ea')
    m = a[3] * front; rgb = np.stack(a[:3], -1) / np.maximum(a[3], 1e-3)[..., None]; t.c = t.c * (1 - m[..., None]) + np.clip(rgb, 0, 1) * m[..., None]
    t.r = np.where(m > .5, .42, t.r)
    if F.get('dirt'): n = fbm(t.h, t.w, (10, 14), 4, 5); t.mix(smooth(.58, .76, n) * .28 * front * smooth(.02, .04, np.abs(X[..., 0])), '#8a5b48')


def skin_tile(c, sh='#d98f86', w=128, h=128, tip=True):
    t = Tile(w, h, c, rough=.62); t.grain((6, 6), .03)
    if tip: t.mix(smooth(.78, 1, t.U) * .30, sh); t.mix(smooth(.12, 0, t.U) * .25, sh)
    return t


def hair_tile(dark, mid, light, w=160, h=512, seed=3, shine=.40):
    """Root to tip: dark root, a bright broken band, streaks."""
    t = Tile(w, h, mid, rough=.42); st = fbm(h, w, (2, 26), seed, 3); st2 = fbm(h, w, (3, 60), seed + 9, 2)
    t.mix(smooth(.30, .0, t.V) * .85, dark); t.mix(smooth(.55, 1, t.V) * .45, dark); t.mix(smooth(.50, .36, st) * .75, dark); t.mix(smooth(.52, .68, st2) * .45, light)
    ridge = bump(t.U, .25, .16); wob = .30 + .03 * np.sin(t.U * TAU * 3 + seed); t.mix(bump(t.V, wob + .02 * st, .055) * (.35 + .65 * ridge) * smooth(.40, .56, st + st2 * .2) * 1.0, light)
    t.mix(ridge * .25, light); t.mix(bump(t.U, .75, .25) * .55, dark); t.z += (st - .5) * .010 + (st2 - .5) * .006; t.r += (st - .5) * .3
    return t
