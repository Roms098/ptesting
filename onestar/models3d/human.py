"""The shared body: skeleton, head with a painted face, ears, neck, hands, shoes, hair cap."""
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops
from scipy.ndimage import map_coordinates, gaussian_filter1d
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
        s.extra = {}; s.face_sh = None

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
        if getattr(s, 'anime', False):                                                          # round crown, full cheeks, small pointed chin, dot of a nose
            cz = getattr(s, 'chin', -.082); d = ell(p, (0, .012, .040), (.080, .094, .086)); d = smin(d, ell(p, (0, -.022, -.016), (.0635, .066, .056)), .034)
            d = smin(d, ell(p, (0, -.050, cz), (.010 if f else .013, .018, .012)), .058); d = smin(d, cone(p, (0, -.078, -.018), (0, -.0915, -.0385), .003, .0036), .012); return d
        if getattr(s, 'webtoon', False):                                                        # long V-shaped face: high cheekbones, straight jaw line, fine straight nose
            d = ell(p, (0, .014, .038), (.0775, .096, .088)); d = smin(d, ell(p, (0, -.024, -.018), (.0600, .0640, .056)), .034); d = smin(d, cone(p, (0, -.034, -.036), (0, -.0600, -.0860), .043, .0125), .020); d = smin(d, ell(p, (0, -.050, -.056), (.032, .0340, .022)), .024)
            for x in (1, -1): d = smin(d, cone(p, (x * .0335, -.024, -.034), (x * .0055, -.0590, -.0865), .0225, .0115), .014)          # one straight line from cheek to chin
            for x in (1, -1): d = smin(d, ell(p, (x * .032, -.010, -.040), (.013, .024, .018)), .028); d = smax(d, -ell(p, (x * .034, -.107, -.014), (.024, .0165, .016)), .016)
            d = smin(d, cone(p, (0, -.0800, .004), (0, -.0925, -.0375), .0024, .0030), .013); d = smin(d, ell(p, (0, -.0805, -.0600), (.008, .0030, .0035)), .010); return d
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

    def jaw(s, P):
        """Bend the lower face onto drawn outlines: a straight jaw from the front, a straight lip-to-chin line from the side."""
        x, y, z = P[..., 0], P[..., 1], P[..., 2]; zb = z.min(); g = np.linspace(zb, -.030, 60); near = lambda f, c: np.array([f(c[np.abs(z - v) < .0022]) for v in g])
        W = gaussian_filter1d(near(lambda a: np.abs(a).max(), x), 1.5, mode='nearest'); F = gaussian_filter1d(near(lambda a: a.min(), y), 1.5, mode='nearest'); t = np.clip((-.036 - g) / (-.036 - zb), 0, 1); w0 = np.interp(-.036, g, W)
        T = w0 * (1 - .80 * t + .09 * np.sin(np.pi * t)) * np.sqrt(np.clip(1 - t ** 9, 0, 1)); f0 = np.interp(-.062, g, F); u = np.clip((-.062 - g) / .030, 0, 1); G = np.where(g < -.062, f0 + .0105 * u, F); kx = np.where(t > 0, T / np.maximum(W, 1e-4), 1); kx = np.where(t > .95, np.minimum(kx, np.interp(.95, t[::-1], kx[::-1])), kx)
        ky = np.clip((G + .020) / np.minimum(F + .020, -1e-3), .5, 1.4); ky[g < zb + .010] = np.interp(zb + .010, g, ky); kx = gaussian_filter1d(kx, 2.5, mode='nearest'); Q = P.copy(); Q[..., 2] = np.where(z < -.036, -.036 + (z + .036) * 1.00, z); Q[..., 0] = x * np.interp(z, g, kx); Q[..., 1] = np.where(y < -.020, -.020 + (y + .020) * np.interp(z, g, ky), y); return Q

    def head_part(s, face, skin, rows=64, cols=80, sdf=None, size=1024, paint=None):
        if face.get('soft'): size = 2048                                                             # fine ink lines need the pixels
        sdf = sdf or s.skull
        u = np.linspace(0, 1, cols + 1); c = u * 2 - 1; ph = np.pi * (.42 * c + .58 * c ** 3)   # dense at the front
        v = np.linspace(0, 1, rows); th = np.pi * (1 - (.02 + .96 * v)); d = np.stack([np.sin(th)[:, None] * np.sin(ph)[None], -np.sin(th)[:, None] * np.cos(ph)[None], np.cos(th)[:, None] * np.ones_like(ph)[None]], -1)
        o = np.array([0, -.012, -.006]); lo = np.full(d.shape[:2], .01); hi = np.full(d.shape[:2], .30)
        for _ in range(34): m = (lo + hi) / 2; ins = sdf(o + d * m[..., None]) < 0; lo = np.where(ins, m, lo); hi = np.where(ins, hi, m)
        P = o + d * lo[..., None]
        if getattr(s, 'webtoon', False) and sdf == s.skull: P = s.jaw(P)
        P[:, -1] = P[:, 0]; s.hgrid = P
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
        out = []; up = .62 if not face.get('anime') else .56; z0, z1 = face['ez'] + face['eh'] * up, face['ez'] - face['eh'] * (up - .04); w = face['ew'] * .60
        X, Z = np.meshgrid(np.linspace(face['ex'] - w, face['ex'] + w, 15), np.linspace(z0, z1, 10)); arch = np.clip(1 - ((X - face['ex']) / w) ** 2, 0, 1)
        Z = lerp(face['ez'] + face['tilt'] * (X - face['ex']) * .5, Z, arch ** .6)
        y = np.full(X.shape, -.14)
        for _ in range(40): y += np.maximum(s.skull(np.stack([X, y, Z], -1)), 0) * .9
        P = np.stack([X, y - .0016, Z], -1)
        p = grid(s.hc + P * s.hs + [0, .016, .010], 'lid', ['lids'], center=s.hc); m = p.mirror()
        for k in (p, m): k.n = np.broadcast_to(norm(np.array([-.45, -.75, .62])), k.v.shape).copy()                  # always lit, like the face
        return [p, m]

    def neck_part(s, tile, z0=1.36):
        P = s.torso(z0, 1.575, 20, seg=40)
        if getattr(s, 'anime', False): c = P.mean(1, keepdims=True); k = 1 - .16 * smooth(1.43, 1.49, P[..., 2:3]); P = np.concatenate([(c + (P - c) * k)[..., :2], P[..., 2:]], -1)
        if s.__dict__.get('necktile'):
            t = s.necktile; z = z0 + (1.575 - z0) * t.V; x = np.abs(t.U - .5); t.mix(smooth(-.0006, .0006, z - 1.472 - .50 * np.minimum(x, .16)), s.face_sh or '#0d0b12'); tile = 'neckskin'
            return grid(P, tile, s.TOR + ['head'])                                                    # same bones as the shirt, so the skin never slides out over it
        return grid(P, tile, ['chest', 'neck', 'head'])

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

    def on_heads(s, az, el, off):
        a, e, off = (np.asarray(x, float) for x in (np.radians(az), np.radians(el), off)); d = np.stack([np.cos(e) * np.sin(a), -np.cos(e) * np.cos(a), np.sin(e)], -1); o = s.hc + np.array([0, .008, .025]) * s.hs; lo, hi = np.full(a.shape, .02), np.full(a.shape, .34)
        for _ in range(28): m = (lo + hi) / 2; q = s.head_sdf(o + d * m[..., None]) < off; lo = np.where(q, m, lo); hi = np.where(q, hi, m)
        return o + d * lo[..., None]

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


def drawn_face(F, im, poly, oval, bez, band):
    """Hand-drawn adult face. Each character sets its own lid shape, gaze, brow and mouth, so no two share a face.
    lid / low: how far the upper and lower lid open. gaze: iris shift. smirk: how far one mouth corner lifts. raise_: one brow higher."""
    ex, ez, ew, eh, tilt = (F[k] for k in ('ex', 'ez', 'ew', 'eh', 'tilt')); w = ew / 2; line = F.get('line', '#2a1a20'); c1, c2, c3 = (hexc(c) for c in F['eye']); lw = F.get('lash', .0050); sh = F.get('shadow', '#efb4a2'); warm = F.get('crease', '#a8655e')
    lid, low = F.get('lid', 1.), F.get('low', .9); pk = F.get('peak', -.15); deep = c1 * .42; one = np.ones(1)
    for s in (1, -1):
        A = lambda x, z: np.array([s * (ex + x * w), ez + z * eh / 2 + tilt * x * w * .5])
        inn, out = A(-1, -.42), A(1, .30); top = bez(inn, A(-.86, lid * .95), A(pk + .35, lid * 1.42), out); bot = bez(out, A(.86, -low * .95), A(-.25, -low * 1.32), inn)
        m = poly(np.concatenate([top, bot]), F.get('white', '#fbf3f2')); ix, iz = A(F.get('gaze', -.04) * s - .05, F.get('irisz', .10)); rx, ry = ew * F.get('irisw', .25), eh * F.get('iris', .72)
        d = lambda x, z, ra, rb, c, **k: oval(ix + x * rx, iz + z * ry, rx * ra, ry * rb, c, **k); from_ = lambda l: ImageChops.multiply(l, m)
        rim_ = from_(d(0, 0, 1, 1, deep, clip=m)); g = from_(d(0, 0, .88, .90, c1, clip=m))
        d(0, -.40, .92, .80, c2, clip=g); d(0, -.62, .66, .50, c2 * .45 + c3 * .55, clip=g); d(0, -.80, .50, .26, c3, clip=g)                               # three flat steps, brightest at the bottom
        for q in np.radians((205, 232, 308, 335)): u = np.array([np.cos(q) * rx, np.sin(q) * ry]); n = np.array([-u[1], u[0]]) * .055; o = np.array([ix, iz]); poly(np.array([o + u * .42 - n * .4, o + u * .86 - n, o + u * .86 + n, o + u * .42 + n * .4]), c1, a=170, clip=g)
        P = lambda k: np.array([[ix + a * rx * k, iz + b * ry * k] for a, b in ((0, .46), (.24, .30), (.33, .04), (.25, -.22), (0, -.44), (-.25, -.22), (-.33, .04), (-.24, .30))]); poly(P(1.20), c3 * .55 + c2 * .45, clip=g); poly(P(1.), deep * .55, clip=m)      # faceted pupil with a lit edge
        sd = np.concatenate([top, (top - [0, eh * F.get('shade', .20)])[::-1]]); poly(sd, '#c3a7b8', a=215, clip=m); poly(sd, deep, a=200, clip=rim_)      # hard shadow the lid throws on the eye
        poly(np.array([[ix - rx * .62, iz + ry * .52], [ix - rx * .16, iz + ry * .62], [ix - rx * .22, iz + ry * .16], [ix - rx * .58, iz + ry * .10]]), '#ffffff', clip=m); d(.46, -.34, .13, .11, '#ffffff', a=235, clip=m)
        # upper lash: hairline at the nose, heavy over the outer half, two points at the end
        e = out; wing = np.array([s * ew * .13, eh * F.get('wing', .10)]); q = np.concatenate([top, bez(e, e + wing * .35, e + wing * .7, e + wing, n=12)[1:]]); th = lambda t: (.16 + 1.0 * smooth(.08, .62, t)) * np.clip((1 - t) / .20, 0, 1) ** .8
        band(q, lambda t: lw * th(t), lambda t: lw * .30 * th(t), line); k = top[46]; poly(np.array([k + [0, lw * .5], e + [s * ew * .085, eh * .02 - ew * .055], e + [0, -lw * .15]]), line)
        band(top[6:30], lambda t: lw * .30 * np.sin(np.pi * t), lambda t: 0 * t, warm, a=150)
        n = int(len(bot) * .46); band(bot[:n], lambda t: .0002 + 0 * t, lambda t: .0011 * (1 - t) ** .7, F.get('lower', '#8a4a4c')); band(bot[-9:], lambda t: .0004 * t, lambda t: .0004 * t, warm, a=220)
        cr = top + [0, eh * F.get('fold', .20)]; band(cr[20:56], lambda t: .0006 * np.sin(np.pi * t), lambda t: .0005 * np.sin(np.pi * t), warm)
        if F.get('tired'): band(bez(A(-.72, -low - .42), A(-.2, -low - .72), A(.2, -low - .72), A(.52, -low - .45), n=40), lambda t: .0005 * np.sin(np.pi * t), lambda t: .0004 * np.sin(np.pi * t), sh)
        bz, bt, bw = F['brow'] + (F.get('raise_', 0) if s > 0 else 0), F.get('browtilt', .1), F.get('browth', .0030) / 2; B = lambda x, z: (s * (ex + x * w), ez + bz + z * w); br = bez(B(-1.04, -bt), B(-.35, .10 - bt * .25), B(.40, F.get('arch', .30)), B(1.18, -.02 + bt * .3)); f = lambda t: bw * np.minimum(1, t * 14 + .25) * (1 - smooth(.35, 1, t) * .96)
        band(br, f, f, F['browc']); a_, b_ = br[5], br[13]; poly(np.array([a_ + [0, -bw * .7], b_ + [0, -bw * .8], a_ + [s * -.0022, bw * .75], a_ + [0, bw * .8]]), F['browc'])                     # slanted inner end
    # nose: a wedge of shadow under a lit tip
    x0, z0 = .0004, F.get('nz', -.0375); poly([(x0 - .0004, z0 + .0125), (x0 + .0044, z0 + .0012), (x0 + .0030, z0 - .0024), (x0 - .0022, z0 - .0018), (x0 + .0002, z0 + .0006)], sh); poly([(x0 - .0016, z0 + .0098), (x0 - .0006, z0 + .0098), (x0 - .0008, z0 + .0036), (x0 - .0022, z0 + .0036)], '#ffffff', a=225)
    band(bez((x0 - .0022, z0 - .0019), (x0 - .0008, z0 - .0027), (x0 + .0012, z0 - .0028), (x0 + .0026, z0 - .0022), n=30), lambda t: .0004 * np.sin(np.pi * t), lambda t: .0004 * np.sin(np.pi * t), warm)
    # mouth: an ink line that thickens at the corners, a little to one side
    mz, mw, mc, up = F.get('mz', -.0620), F.get('mouth', .0100), F.get('mouthc', 0.), F.get('smirk', 0.); q = bez((-mw, mz + mc), (-mw * .35, mz - mc - .0003), (mw * .35, mz - mc * .6 - .0002), (mw * (1 + up * 30), mz + mc + up)); f = lambda t: .00038 + .00022 * np.abs(2 * t - 1) ** 3 + .00025 * np.exp(-((t - .5) / .12) ** 2); band(q, f, f, F.get('lipline', '#7c3a3c'))
    band(bez((-mw * .42, mz - .0050), (-mw * .1, mz - .0060), (mw * .15, mz - .0060), (mw * .46, mz - .0048), n=30), lambda t: .0006 * np.sin(np.pi * t), lambda t: .0006 * np.sin(np.pi * t), sh)
    return np.asarray(im, float)[::-1] / 255


def anime_face(F, skin, W=1900):
    """Large drawn eyes, thick lids, a dot of a nose and a short mouth. ew, eh = full width and height of the eye."""
    sc = W / .19; H = W; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); rgb = lambda c: tuple(int(v * 255) for v in (hexc(c) if isinstance(c, str) else c))
    def lay(l, c): im.alpha_composite(Image.merge('RGBA', [Image.new('L', (W, H), v) for v in rgb(c)] + [l])); return l
    def poly(P, c, a=255, blur=0, clip=None):
        l = Image.new('L', (W, H), 0); ImageDraw.Draw(l).polygon([((x + .095) * sc, (.065 - z) * sc) for x, z in P], fill=a)
        if blur: l = l.filter(ImageFilter.GaussianBlur(blur * sc))
        return lay(ImageChops.multiply(l, clip) if clip is not None else l, c)
    T = np.linspace(0, TAU, 72); oval = lambda x, z, ra, rb, c, **k: poly(np.stack([x + ra * np.cos(T), z + rb * np.sin(T)], 1), c, **k)
    def bez(*p, n=60): t = np.linspace(0, 1, n)[:, None]; p = np.array(p, float); return (1 - t) ** 3 * p[0] + 3 * t * (1 - t) ** 2 * p[1] + 3 * t * t * (1 - t) * p[2] + t ** 3 * p[3]
    def band(q, up, dn, c, **k): t = np.linspace(0, 1, len(q)); d = np.gradient(q, axis=0); n = np.stack([-d[:, 1], d[:, 0]], 1); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); n *= np.sign(n[:, 1:].sum() or 1); return poly(np.concatenate([q + n * up(t)[:, None], (q - n * dn(t)[:, None])[::-1]]), c, **k)
    if F.get('soft'): return drawn_face(F, im, poly, oval, bez, band), .19
    ex, ez, ew, eh, tilt = (F[k] for k in ('ex', 'ez', 'ew', 'eh', 'tilt')); w = ew / 2; line = F.get('line', '#2a1a20'); c1, c2, c3 = F['eye']; sharp = F.get('sharp', 0.); sh = F.get('shadow', '#e3a598'); lw = F.get('lash', .0040)
    for s in (1, -1):
        A = lambda x, z: (s * (ex + x * w), ez + z * eh / 2 + tilt * x * w * .5)
        inn, out = A(-1, -.10 - .1 * sharp), A(1, .16 + .1 * sharp); top = bez(inn, A(-.78, 1.10 - .25 * sharp), A(.35, 1.42 - .28 * sharp), out); bot = bez(out, A(.80, -1.02 + .2 * sharp), A(-.45, -1.30 + .15 * sharp), inn)
        m = poly(np.concatenate([top, bot]), F.get('white', '#fffdfd')); poly(np.concatenate([top, (top - [0, eh * .24])[::-1]]), '#a9a3c8', a=170, blur=.0008, clip=m)
        ix, iz = A(-.06, .02); rx, ry = ew * F.get('irisw', .345), eh * F.get('iris', .53); dark = tuple(hexc(c1) * .55)
        oval(ix, iz, rx, ry, dark, clip=m); g = oval(ix, iz, rx * .90, ry * .92, c1, clip=m); g = ImageChops.multiply(g, m)
        oval(ix, iz - ry * .42, rx * 1.0, ry * .82, c2, blur=.0022, clip=g); oval(ix, iz - ry * .80, rx * .74, ry * .46, c3, blur=.0016, clip=g)                   # dark above, glowing below
        oval(ix, iz + ry * .02, rx * .40, ry * .42, dark, blur=.0003, clip=m); poly(np.concatenate([top, (top - [0, eh * .17])[::-1]]), dark, a=150, blur=.0009, clip=g)
        oval(ix - rx * .34, iz + ry * .40, rx * .30, ry * .24, '#ffffff', blur=.0001, clip=m); oval(ix + rx * .40, iz - ry * .40, rx * .15, ry * .13, '#ffffff', a=235, clip=m); oval(ix + rx * .10, iz - ry * .74, rx * .30, ry * .08, '#ffffff', a=110, blur=.0004, clip=g)
        e = np.array(out); wing = np.array([s * ew * .11, -eh * .03 + ew * .05 * sharp]); q = np.concatenate([top, bez(e, e + wing * .4, e + wing * .8, e + wing, n=10)[1:]])                     # one heavy lid line that ends in a point
        band(q, lambda t: lw * (.30 + 1.05 * smooth(0, .55, t)) * np.where(t > .86, np.clip((1 - t) / .14, 0, 1), 1), lambda t: lw * .35 * np.where(t > .86, np.clip((1 - t) / .14, 0, 1), 1), line)
        n = int(len(bot) * .52); band(bot[:n], lambda t: .0009 * (1 - t), lambda t: .0010 * (1 - t), F.get('lower', '#6b3f48'), a=235)
        cr = top + [0, eh * .155]; band(cr[8:50], lambda t: .0007 * np.sin(np.pi * t), lambda t: .0007 * np.sin(np.pi * t), F.get('crease', '#b87468'), a=190)
        bz, bt, bw = F['brow'], F.get('browtilt', .1), F.get('browth', .0030) / 2; B = lambda x, z: (s * (ex + x * w), ez + bz + z * w); br = bez(B(-1.02, -bt), B(-.40, .16 - bt * .3), B(.35, .30), B(1.12, -.02 + bt * .3))
        band(br, lambda t: bw * np.minimum(1, t * 7 + .5) * (1 - t ** 2.4 * .92), lambda t: bw * np.minimum(1, t * 7 + .5) * (1 - t ** 2.4 * .92), F['browc'])
        if F.get('blush'): oval(s * (ex + .010), ez - eh * .5 - .011, .013, .0062, F['blush'], a=105, blur=.0042)
    if F.get('adult') and not F.get('soft'):
        nz = F.get('nz', -.0430); mz, mw = F.get('mz', -.0690), F.get('mouth', .0150); k = '#8a4a48'
        band(bez((.0014, nz + .0125), (.0030, nz + .0080), (.0052, nz + .0040), (.0056, nz + .0016)), lambda t: .0002 + .0003 * t, lambda t: .0002 + .0003 * t, k, a=220)
        for x, d in ((-.0050, 1), (.0056, -1)): q = bez((x, nz - .0006), (x + d * .0006, nz - .0022), (x + d * .0014, nz - .0026), (x + d * .0026, nz - .0022)); band(q, lambda t: .0005 + 0 * t, lambda t: .0005 + 0 * t, k, a=230)
        up = bez((-mw, mz - .0032), (-mw * .45, mz + .0034), (mw * .2, mz + .0030), (mw * 1.0, mz + .0020)); lo_ = bez((mw * 1.0, mz + .0020), (mw * .4, mz - .0004), (-mw * .3, mz - .0010), (-mw, mz - .0032)); m_ = poly(np.concatenate([up, lo_]), '#d9cdd0'); poly(np.concatenate([up, (up - [0, .0009])[::-1]]), '#8d6f78', a=200, clip=m_)
        band(up, lambda t: .0004 + .0005 * np.sin(np.pi * t), lambda t: .0003 + 0 * t, '#40151b'); band(lo_, lambda t: .0002 + 0 * t, lambda t: .0004 * np.sin(np.pi * t), '#6e3034'); oval(-.0005, mz - .0072, mw * .42, .0013, sh, a=190, blur=.0006); oval(-.001, mz - .0050, mw * .34, .0010, '#ffffff', a=120, blur=.0006)
        return np.asarray(im, float)[::-1] / 255, .19
    if F.get('soft'):                                                                              # small drawn shadow beside the nose tip
        poly([(.0004, -.0225), (.0052, -.0350), (.0040, -.0385), (.0006, -.0372)], sh, a=235)
    nz = -.0385; oval(.0008, nz - .0026, .0030, .0011, '#c9776a', a=190, blur=.0005); oval(0, nz - .0045, .0060, .0022, sh, a=70, blur=.0014)
    mz, mw, mc = F.get('mz', -.0590), F.get('mouth', .0095), F.get('mouthc', .0012); q = bez((-mw, mz + mc), (-mw * .4, mz - mc), (mw * .4, mz - mc), (mw, mz + mc)); band(q, lambda t: .0007 + .0004 * np.sin(np.pi * t), lambda t: .0007 + .0004 * np.sin(np.pi * t), '#8c3f42'); oval(0, mz - .0052, mw * .45, .0012, sh, a=95, blur=.0009)
    return np.asarray(im, float)[::-1] / 255, .19


def paint_face(b, t, X, F, skin):
    img, span = (anime_face if F.get('anime') else face_image)(F, skin); H, W = img.shape[:2]; k = 1
    gx = (X[..., 0] + .095) / span * W; gz = (X[..., 2] + .125) / span * H; a = [map_coordinates(img[..., i], [gz, gx], order=1, mode='constant') for i in range(4)]
    front = smooth(-.005, -.03, X[..., 1]); sh = hexc(F.get('shadow', '#d98f86'))
    an = .35 if F.get('anime') else 1.; under = an * smooth(-.085, -.108, X[..., 2]); t.mix(under * .55, sh); t.mix(smooth(.03, .075, X[..., 2]) * .35, sh)                               # under the chin, under the fringe
    t.mix(an * smooth(.045, .075, np.abs(X[..., 0])) * front * .28, sh)
    t.mix(bump(X[..., 2], -.008, .02) * bump(np.abs(X[..., 0]), .034, .02) * front * .15 * an, '#fff3ea')
    if F.get('adult'):                                                                            # hard-edged shadow the fringe throws on the brow and temples
        x = X[..., 0]; z = X[..., 2]; st = lambda v: smooth(-.0005, .0005, v); tooth = np.abs(((x + .1) * 24) % 1 - .5) * 2
        cast = st(z - .0030 + .0125 * tooth - .05 * x)                                              # what the fringe throws on the brow
        cheek = st(x - .0450 - .36 * (z + .060) * (z > -.060) - .85 * (z + .060) * (z <= -.060)) * st(.004 - z)     # one side of the face, ending in a point at the chin
        nose = st(np.minimum(np.minimum((x - .0012) * 1.0, .0092 * np.clip((-.012 - z) / .024, 0, 1) - x + .0012), z + .0372)) * (0 if F.get('soft') else 1)
        t.mix(np.maximum.reduce([cast, cheek, nose]) * front * .80, sh)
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
