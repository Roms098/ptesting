"""Shapes, hair, painted textures and skeleton for the character models.

Everything is a grid of points (rows x columns) with its own texture tile, so
each part unwraps cleanly and can be painted by code. Metres, Z up, facing -Y,
arms out along X; the character's left is +X.
"""
import numpy as np
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter, zoom

TAU = np.pi * 2


def rng(seed): return np.random.default_rng(seed)
def lerp(a, b, t): return a + (b - a) * t
def norm(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def bump(x, c, w): return np.exp(-((x - c) / w) ** 2)
def hexc(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def curve(xs, ys):
    f = PchipInterpolator(np.asarray(xs, float), np.asarray(ys, float), axis=0)
    lo, hi = xs[0], xs[-1]
    return lambda x: f(np.clip(x, lo, hi))


# ---------------------------------------------------------------- noise
_cache = {}


def noise(h, w, cells, seed=0, wrap=True):
    """Smooth noise in 0..1; cells = (rows, cols)."""
    k = (h, w, cells, seed)
    if k not in _cache:
        a = rng(seed).random((cells[0] + 1, cells[1] + 1))
        if wrap: a[:, -1] = a[:, 0]
        yy = np.linspace(0, cells[0], h); xx = np.linspace(0, cells[1], w)
        y0 = np.minimum(yy.astype(int), cells[0] - 1); x0 = np.minimum(xx.astype(int), cells[1] - 1)
        fy = (yy - y0)[:, None]; fx = (xx - x0)[None]; fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
        _cache[k] = (a[y0][:, x0] * (1 - fy) + a[y0 + 1][:, x0] * fy) * (1 - fx) + (a[y0][:, x0 + 1] * (1 - fy) + a[y0 + 1][:, x0 + 1] * fy) * fx
    return _cache[k]


def fbm(h, w, cells, seed=0, octaves=4):
    out = 0; amp = 1; tot = 0
    for i in range(octaves):
        out = out + amp * noise(h, w, (cells[0] * 2 ** i, cells[1] * 2 ** i), seed + i * 17); tot += amp; amp *= .5
    return out / tot


def folds(U, V, seed, n=5, fu=2, fv=5, sharp=1.6):
    """Cloth folds: a few slanted ridges, seamless around U. About -1..1."""
    r = rng(seed); out = 0
    for i in range(n):
        a = int(r.integers(-fu, fu + 1)); b = r.uniform(.5, 1) * fv * r.choice([-1, 1]); p = r.uniform(0, TAU)
        wob = .7 * np.sin(TAU * (U * int(r.integers(1, 3)) + V * r.uniform(.5, 1.5)) + r.uniform(0, TAU))
        s = np.sin(TAU * (a * U + b * V) + p + wob)
        out = out + (1 - 2 * np.abs(s) ** (1 / sharp)) * r.uniform(.5, 1)
    return out / n * 1.6


# ---------------------------------------------------------------- distance fields
def ell(p, c, r):
    q = (p - np.asarray(c)) / np.asarray(r); k0 = np.linalg.norm(q, axis=-1)
    k1 = np.linalg.norm((p - np.asarray(c)) / np.asarray(r) ** 2, axis=-1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def cone(p, a, b, ra, rb):
    a = np.asarray(a, float); b = np.asarray(b, float); ab = b - a
    t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)


def smin(a, b, k): h = np.maximum(k - np.abs(a - b), 0) / k; return np.minimum(a, b) - h * h * k * .25
def smax(a, b, k): return -smin(-a, -b, k)


def grad(f, p, e=1e-3):
    g = np.stack([f(p + d) - f(p - d) for d in np.eye(3) * e], -1); return norm(g)


# ---------------------------------------------------------------- parts
class Part:
    """verts, faces, per-vertex uv in its tile, a paint key and bone names."""
    def __init__(s, P, faces, uv, tile, bones, mat='body', weights=None, group='body'):
        s.v = np.asarray(P, float).reshape(-1, 3); s.f = faces; s.uv = np.asarray(uv, float).reshape(-1, 2)
        s.tile = tile; s.bones = bones; s.mat = mat; s.w = weights; s.group = group; s.n = None

    def mirror(s):
        v = s.v * [-1, 1, 1]; sw = lambda n: n.replace('.L', '.#').replace('.R', '.L').replace('.#', '.R')
        w = None if s.w is None else ([sw(n) for n in s.w[0]], s.w[1])
        return Part(v, [f[::-1] for f in s.f], s.uv, s.tile, [sw(b) for b in s.bones], s.mat, w, s.group)

    def move(s, d): s.v = s.v + np.asarray(d); return s
    def map(s, fn): s.v = fn(s.v); return s


def grid(P, tile, bones, flip=None, uv=None, center=None, **kw):
    """Quads over an R x C x 3 array; faces point away from `center` (default: each row's middle)."""
    P = np.asarray(P, float); R, C = P.shape[:2]
    idx = np.arange(R * C).reshape(R, C)
    f = np.stack([idx[:-1, :-1], idx[:-1, 1:], idx[1:, 1:], idx[1:, :-1]], -1).reshape(-1, 4)
    if flip is None:
        n = np.cross(P[1:, 1:] - P[:-1, :-1], P[1:, :-1] - P[:-1, 1:])
        mid = (P[1:, 1:] + P[:-1, :-1]) / 2
        c = P.mean(1, keepdims=True)[:-1] if center is None else np.asarray(center)
        flip = (n * (mid - c)).sum() < 0
        flip = not flip if False else flip
        # quad (a,b,c,d) normal is cross(c-a, d-b)
    if flip: f = f[:, ::-1]
    if uv is None:
        uu, vv = np.meshgrid(np.linspace(0, 1, C), np.linspace(0, 1, R)); uv = np.stack([uu, vv], -1)
    return Part(P, [tuple(int(i) for i in q) for q in f], uv, tile, bones, **kw)


def rings(C, X, Y, seg=40, e=2.0, start=0.0):
    """Superellipse rings. C centres (R,3), X and Y half-axis vectors (R,3). Column 0 at `start` turns."""
    a = (np.linspace(0, 1, seg + 1) + start) * TAU
    e = np.broadcast_to(np.asarray(e, float), (len(C),))[:, None]
    ca, sa = np.cos(a)[None], np.sin(a)[None]
    cx = np.sign(ca) * np.abs(ca) ** (2 / e); sy = np.sign(sa) * np.abs(sa) ** (2 / e)
    P = np.asarray(C)[:, None] + cx[..., None] * np.asarray(X)[:, None] + sy[..., None] * np.asarray(Y)[:, None]
    P[:, -1] = P[:, 0]
    return P


def frames(path, up):
    """Tangent, side and up per path point."""
    path = np.asarray(path, float); t = norm(np.gradient(path, axis=0)); up = np.broadcast_to(np.asarray(up, float), path.shape)
    b = norm(np.cross(t, up)); return t, b, norm(np.cross(b, t))


def tube(path, r, seg=12, up=(0, 0, 1), flat=1.0, cap=True, e=2.0):
    path = np.asarray(path, float); r = np.broadcast_to(np.asarray(r, float), (len(path),)); _, b, n = frames(path, up)
    P = rings(path, b * r[:, None], n * r[:, None] * flat, seg, e)
    if cap: P = capped(P)
    return P


def capped(P, start=True, end=True):
    a = [P]
    if start: c = P[0].mean(0); a = [np.repeat(c[None, None], P.shape[1], 1), (c + (P[0] - c) * .7)[None]] + a
    if end: c = P[-1].mean(0); a = a + [(c + (P[-1] - c) * .7)[None], np.repeat(c[None, None], P.shape[1], 1)]
    return np.concatenate(a)


def hem(P, inward=.006, depth=.03, at='end'):
    """Turn the open edge of a sleeve or shirt back inside so cloth has thickness."""
    if at == 'start': return hem(P[::-1], inward, depth)[::-1]
    c = P[-1].mean(0); d = norm(P[-1].mean(0) - P[-3].mean(0)); rad = norm(P[-1] - c)
    rows = [P[-1] - rad * inward * .5 + d * inward * .4, P[-1] - rad * inward, P[-1] - rad * inward * 1.3 - d * depth * .5, P[-1] - rad * inward * 1.6 - d * depth]
    return np.concatenate([P, np.stack(rows)])


def grid_normals(P, closed=False):
    du = np.gradient(P, axis=1); dv = np.gradient(P, axis=0)
    if closed: du[:, 0] = du[:, -1] = (P[:, 1] - P[:, -2]) / 2
    return norm(np.cross(du, dv))


def shell(P, th, tile, bones, center, **kw):
    """A plate: outer face, inner face and the edges between them."""
    n = grid_normals(P); mid = P - np.asarray(center)
    if (n * mid).sum() < 0: n = -n
    I = P - n * th
    outer = grid(P, tile, bones, center=center, **kw)
    inner = grid(I, tile, bones, center=center, **kw); inner.f = [f[::-1] for f in inner.f]
    parts = [outer, inner]
    R, C = P.shape[:2]
    for a, b in ((P[0], I[0]), (P[-1], I[-1]), (P[:, 0], I[:, 0]), (P[:, -1], I[:, -1])):
        parts.append(grid(np.stack([a, b]), tile, bones, center=(P.mean((0, 1)) + I.mean((0, 1))) / 2, uv=np.full((2, len(a), 2), .02), **kw))
    return parts


def rim(P, r, tile, bones, seg=6, sides='tblr', **kw):
    """Beads along the edges of a plate."""
    out = []
    for k, line in (('b', P[0]), ('t', P[-1]), ('l', P[:, 0]), ('r', P[:, -1])):
        if k in sides:
            up = norm(line - P.mean((0, 1)) + 1e-4)
            t = norm(np.gradient(line, axis=0)); up = norm(np.cross(t, norm(np.cross(up, t))) + 1e-6)
            out.append(grid(tube(line, r, seg, up), tile, bones, **kw))
    return out


def ball(c, r, tile, bones, n=10, **kw):
    r = np.broadcast_to(np.asarray(r, float), (3,)); t = np.linspace(0, np.pi, n)[:, None]; a = np.linspace(0, TAU, n * 2 + 1)[None]
    P = np.stack([np.sin(t) * np.cos(a), np.sin(t) * np.sin(a), np.cos(t) * np.ones_like(a)], -1) * r + np.asarray(c)
    return grid(P, tile, bones, center=np.asarray(c), **kw)


def mc(f, lo, hi, step, tile, bones, uvfn, **kw):
    """Mesh a distance field."""
    from skimage.measure import marching_cubes
    ax = [np.arange(a, b + step, step) for a, b in zip(lo, hi)]
    G = np.stack(np.meshgrid(*ax, indexing='ij'), -1); D = f(G)
    v, fa, _, _ = marching_cubes(D, 0, spacing=(step,) * 3); v = v + np.asarray(lo)
    d = f(v)[:, None]; v = v - grad(f, v) * d
    p = Part(v, [tuple(int(i) for i in t) for t in fa], uvfn(v), tile, bones, **kw)
    a, b, c = (v[fa[:, i]] for i in range(3)); n = np.cross(b - a, c - a)
    if (n * grad(f, (a + b + c) / 3)).sum() < 0: p.f = [t[::-1] for t in p.f]
    return p


# ---------------------------------------------------------------- hair
def march(sdf, root, d0, length, n=14, grav=.6, stiff=.75, off=.006, curl=None, body=None, lift=0.0, wind=None, out=0.0):
    """Grow one lock over the skull: keep going, get pulled down, never sink in."""
    p = np.array(root, float); v = norm(np.array(d0, float)); step = length / (n - 1); pts = [p.copy()]
    down = np.array([0, 0, -1.])
    for i in range(1, n):
        t = i / (n - 1)
        a = v * stiff + down * grav * (.25 + t) * (1 - stiff) * 2
        if curl is not None: a = a + np.asarray(curl(t))
        if wind is not None: a = a + np.asarray(wind) * t
        if out: c_ = np.array([p[0], p[1], 0.]); a = a + norm(c_) * out * smooth(.45, 1, t) + np.array([0, 0, out * .35 * smooth(.6, 1, t)])
        v = norm(a); q = p + v * step
        for f, o in ((sdf, off + lift * np.sin(min(t * 1.4, 1) * np.pi)), (body, .012)):
            if f is None: continue
            d = float(f(q[None])[0])
            if d < o: q = q + grad(f, q[None])[0] * (o - d)
        v = norm(q - p); p = q; pts.append(p.copy())
    return np.array(pts)


def lock(path, w, th, sdf_n, tile, bones, tip=.04, root=.55, peak=.35, seg=7, twist=0.0, pw=1.7, **kw):
    """A tapered, ridged clump of hair along a path. sdf_n gives the outward normal at a point."""
    path = np.asarray(path); n = len(path); t = np.linspace(0, 1, n)
    prof = np.where(t < peak, lerp(root, 1, smooth(0, peak, t)), lerp(1, tip, np.clip((t - peak) / (1 - peak), 0, 1) ** pw))
    T = norm(np.gradient(path, axis=0)); N = sdf_n(path); N = norm(N - (N * T).sum(-1, keepdims=True) * T); B = np.cross(T, N)
    if twist: c, s_ = np.cos(twist * t)[:, None], np.sin(twist * t)[:, None]; N, B = N * c + B * s_, B * c - N * s_
    a = np.linspace(0, 1, seg + 1) * TAU
    # lens section with a crisp ridge on the outside
    cu = np.cos(a); su = np.sin(a); hgt = np.where(su > 0, np.clip(su, 0, 1) ** .8 * (1 + .25 * np.cos(3 * a)), su * .35)
    P = path[:, None] + (cu[None, :, None] * B[:, None] * (w * prof)[:, None, None] + hgt[None, :, None] * N[:, None] * (th * (prof * .8 + .2 * prof ** .5))[:, None, None])
    # bend the section round the head a little
    P = P - N[:, None] * (cu[None, :, None] ** 2) * (w * prof * .35)[:, None, None]
    P[:, -1] = P[:, 0]
    return grid(capped(P), tile, bones, **kw)


def braid(path, r, tile, bones, turns, up=(0, -1, 0), seg=8, taper=None, **kw):
    """Three strands plaited along a path."""
    path = np.asarray(path, float); L = np.linspace(0, 1, len(path)); n = int(turns * 14); t = np.linspace(0, 1, n)
    f = PchipInterpolator(L, path, axis=0); c = f(t); T, B, N = frames(c, up)
    tp = np.ones(n) if taper is None else taper(t); out = []
    for k in range(3):
        a = TAU * (t * turns + k / 3)
        q = c + (B * np.sin(a)[:, None] * 1.0 + N * np.sin(2 * a)[:, None] * .45) * (r * tp)[:, None]
        T2, B2, N2 = frames(q, up); rr = r * tp * .62
        P = rings(q, B2 * rr[:, None], N2 * rr[:, None] * .8, seg)
        uu, vv = np.meshgrid(np.linspace(0, 1, seg + 1), np.linspace(0, turns * 1.0, n + 4)); vv = .25 + .5 * np.abs((vv % 1) * 2 - 1)
        out.append(grid(capped(P), tile, bones, uv=np.stack([uu, vv], -1), **kw))
    return out


# ---------------------------------------------------------------- painting
class Tile:
    """Colour, height, roughness and metalness for one part."""
    def __init__(s, w, h, base, rough=.75, metal=0.0):
        s.w, s.h = w, h; s.U, s.V = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h)
        s.c = np.ones((h, w, 3)) * (hexc(base) if isinstance(base, str) else np.asarray(base)); s.z = np.zeros((h, w)); s.r = np.full((h, w), float(rough)); s.m = np.full((h, w), float(metal))
        s.e = np.zeros((h, w, 3)); s.a = np.ones((h, w))

    def mix(s, mask, color=None, rough=None, metal=None, z=None):
        m = np.clip(np.broadcast_to(mask, s.U.shape), 0, 1)
        if color is not None: s.c = s.c * (1 - m[..., None]) + (hexc(color) if isinstance(color, str) else np.asarray(color)) * m[..., None]
        if rough is not None: s.r = s.r * (1 - m) + rough * m
        if metal is not None: s.m = s.m * (1 - m) + metal * m
        if z is not None: s.z = s.z + m * z
        return s

    def shade(s, k): s.c = np.clip(s.c * np.asarray(k)[..., None] if np.ndim(k) == 2 else s.c * k, 0, 1); return s
    def tint(s, mask, color, amt=1.0): m = (np.clip(mask, 0, 1) * amt)[..., None]; s.c = s.c * (1 - m) + s.c * hexc(color) * m; return s

    def weave(s, n=90, amt=.05, bump_=.0006):
        a = np.sin(s.U * TAU * n) * np.sin(s.V * TAU * n * s.h / s.w); s.c *= 1 + (a * amt)[..., None]; s.z += a * bump_; return s

    def grain(s, cells=(8, 8), amt=.12, seed=1, bump_=0.0):
        a = fbm(s.h, s.w, cells, seed) - .5; s.c = np.clip(s.c * (1 + a[..., None] * amt * 2), 0, 1); s.z += a * bump_; s.r = np.clip(s.r + a * amt, .05, 1); return s

    def fold(s, F, amt=.3, color='#6a5a8c', bump_=.004):
        """Hand-painted fold shading: cool in the dips, lighter on the ridges."""
        d = np.clip(-F, 0, 1)[..., None] * amt; l = np.clip(F, 0, 1)[..., None] * amt * .55
        s.c = np.clip(s.c * (1 - d) + s.c * hexc(color) * d * 1.0 + l * s.c, 0, 1); s.z += F * bump_; return s

    def grad(s, top, bot, a=0., b=1., amt=1.0): k = (smooth(a, b, s.V) * amt)[..., None]; s.c = s.c * (1 - k) + hexc(top) * k; _ = bot; return s
    def band(s, v0, v1, color, z=.002, soft=.004, axis='v', **k): X = s.V if axis == 'v' else s.U; return s.mix(smooth(v0 - soft, v0 + soft, X) * (1 - smooth(v1 - soft, v1 + soft, X)), color, z=z, **k)

    def stitch(s, v, color, n=60, w=.004, axis='v'):
        X, Y = (s.V, s.U) if axis == 'v' else (s.U, s.V); m = (np.abs(X - v) < w) & ((Y * n) % 1 < .62); return s.mix(gaussian_filter(m.astype(float), .6), color, z=.0006)

    def edge(s, w=.03, dark=.25):
        d = np.minimum(np.minimum(s.U, 1 - s.U), np.minimum(s.V, 1 - s.V)); s.c *= (1 - dark * (1 - smooth(0, w, d)))[..., None]; return s

    def wear(s, amt=.4, seed=5, color='#ffffff'):
        n = fbm(s.h, s.w, (10, 10), seed, 5); return s.mix(smooth(.62, .72, n) * amt, color)

    def blood(s, seed, spots, color='#6e1a1d', amt=.85):
        """Thrown spatter: ragged clusters of fine drops and a few runs."""
        r = rng(seed); n = fbm(s.h, s.w, (18, 18), seed, 4) - .5; asp = s.h / s.w; m = np.zeros_like(s.U)
        for u, v, q in spots:
            ang = r.uniform(0, TAU)
            for _ in range(26):
                d = abs(r.normal()) * q; a = ang + r.normal() * .5; uu, vv = u + np.cos(a) * d, v + np.sin(a) * d / asp; rad = q * .13 * r.random() ** 2 + .0012; L = np.hypot((s.U - uu) * np.cos(a) + (s.V - vv) * asp * np.sin(a), ((s.V - vv) * asp * np.cos(a) - (s.U - uu) * np.sin(a)) * 1.9) + n * rad * 1.3; m = np.maximum(m, 1 - smooth(rad * .75, rad, L))
        return s.mix(m * amt, color, rough=.5)

    def splat(s, seed, n, color, area=(0, 1, 0, 1), size=.02, amt=.9):
        r = rng(seed); m = np.zeros_like(s.U); asp = s.h / s.w
        for _ in range(n):
            u, v = r.uniform(area[0], area[1]), r.uniform(area[2], area[3]); q = size * r.random() ** 2.2 + .0015
            d = np.hypot((s.U - u), (s.V - v) * asp); m = np.maximum(m, 1 - smooth(q * .7, q, d))
        return s.mix(m * amt, color, rough=.45)


def draw(size, fn, scale=3):
    """PIL painting helper: fn(draw, S) in a supersampled image; returns float RGBA with row 0 at the bottom."""
    from PIL import Image, ImageDraw
    im = Image.new('RGBA', (size[0] * scale, size[1] * scale), (0, 0, 0, 0)); fn(ImageDraw.Draw(im), scale, im)
    return np.asarray(im.resize(size, Image.LANCZOS), float)[::-1] / 255


def pack(tiles, size, pad=4):
    """Shelf-pack tiles into maps; returns arrays and each tile's rectangle."""
    order = sorted(tiles, key=lambda k: -tiles[k].h); x = y = shelf = 0; rect = {}
    M = dict(c=np.full((size, size, 3), .5), z=np.zeros((size, size)), r=np.full((size, size), .8), m=np.zeros((size, size)), e=np.zeros((size, size, 3)), n=np.zeros((size, size, 3)))
    M['n'][...] = (.5, .5, 1)
    for k in order:
        t = tiles[k]; w, h = t.w + pad * 2, t.h + pad * 2
        if x + w > size: x = 0; y += shelf; shelf = 0
        if y + h > size: raise ValueError(f'atlas full at {k}: {y + h} > {size}')
        pd = lambda a: np.pad(a, ((pad, pad), (pad, pad)) + ((0, 0),) * (a.ndim - 2), 'edge')
        gy, gx = np.gradient(gaussian_filter(t.z, .7)); kz = 260
        n = norm(np.stack([-gx * kz, -gy * kz, np.ones_like(gx)], -1)) * .5 + .5
        for a, b in (('c', t.c), ('r', t.r), ('m', t.m), ('e', t.e), ('n', n)): M[a][y:y + h, x:x + w] = pd(b)
        rect[k] = ((x + pad + .5) / size, (y + pad + .5) / size, (t.w - 1) / size, (t.h - 1) / size); x += w; shelf = max(shelf, h)
    return M, rect, (y + shelf) / size
