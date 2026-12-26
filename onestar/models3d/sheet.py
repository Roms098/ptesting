"""The nine townsfolk and heroes from the turnaround sheet: slim, about six heads tall, soft painted cloth."""
from cast import *
from cast import Char as _Char

GOLD, INKY = '#d8a944', '#15131c'


# ---------------------------------------------------------------- shared pieces
def girl(name, face, skin, hair, h=1.60, head=1.26, bust=.016, **k):
    b = Body(h, female=True, head=head, bust=bust, arm=.90, leg=.88, hip=.84, waist=.96, **k)
    b.anime = True; b.hc = b.hc - np.array([0, 0, .020]); f = dict(anime=1, ex=.0335, ez=-.0140, ew=.0450, eh=.0410, tilt=.06, brow=.0300, browtilt=.02, browth=.0028, mouth=.0085, mouthc=.0014, blush='#f5a79c'); f.update(face); c = _Char(name, b, f, skin, hair); basics(c); return c


def boy(name, face, skin, hair, h=1.70, head=1.22, wide=.93, **k):
    b = Body(h, wide=wide, head=head, arm=k.pop('arm', .88), leg=k.pop('leg', .88), hip=k.pop('hip', .84), waist=k.pop('waist', .92), **k)
    b.anime = True; b.chin = -.086; b.hc = b.hc - np.array([0, 0, .014]); f = dict(anime=1, sharp=.7, ex=.0330, ez=-.0140, ew=.0420, eh=.0310, tilt=.16, brow=.0235, browtilt=.22, browth=.0040, mouth=.0100, mouthc=.0004, mz=-.0610); f.update(face); c = _Char(name, b, f, skin, hair); basics(c); return c


def stamp(t, u, v, s, kind, color, asp=1.0, rot=0.0, amt=1.0, glow=None, **k):
    """Paint a small motif. s = half-size in tile widths, asp = tile height / width on the model."""
    x = ((t.U - u + .5) % 1 - .5) / s; y = -(t.V - v) * asp / s; cr, sr = np.cos(rot), np.sin(rot); x, y = x * cr + y * sr, y * cr - x * sr; r = np.hypot(x, y); a = np.arctan2(y, x); e = .07
    if kind == 'flake': q = (a + np.pi / 6) % (np.pi / 3) - np.pi / 6; px, py = r * np.cos(q), np.abs(r * np.sin(q)); d = np.minimum(np.where(px < 1, py, 9), np.where((px > .35) & (px < .95), np.minimum(np.abs(py - (px - .42) * .8), np.abs(py - (px - .68) * .8)) + 9 * (py > .24), 9)); m = 1 - smooth(.045, .10, d)
    elif kind == 'moon': m = smooth(1 + e, 1 - e, r) * smooth(.78 - e, .78 + e, np.hypot(x - .42, y - .16))
    elif kind == 'star': m = smooth(.12, -.02, r - (.32 + .68 * np.abs(np.cos(a * 2)) ** 6))
    elif kind == 'eye': m = np.maximum(1 - smooth(.06, .14, np.abs(np.abs(y) - .52 * (1 - x * x))) * 1, 0) * (np.abs(x) < 1) + smooth(.26, .18, r)
    elif kind == 'flower': m = smooth(.12, -.05, r - (.55 + .42 * np.cos(a * 5))) * smooth(.12, .2, r)
    elif kind == 'dot': m = smooth(1 + e, 1 - e, r)
    elif kind == 'diamond': m = smooth(1 + e, 1 - e, np.abs(x) + np.abs(y) * .72)
    elif kind == 'anchor': m = np.maximum.reduce([(np.abs(x) < .10) * (np.abs(y) < .72), (np.abs(y - .38) < .09) * (np.abs(x) < .42), (np.abs(np.hypot(x, y - .86) - .17) < .08), (np.abs(np.hypot(x, y + .08) - .72) < .10) * (y < -.20), (np.abs(np.abs(x) - .70) + np.abs(y + .22) < .22)]).astype(float); m = gaussian_filter(m, .7)
    elif kind == 'bolt': z = np.interp(y, [-1, -.55, -.5, -.05, 0, .45, .5, 1], [-.35, .10, -.18, .22, -.10, .30, .02, .40]); m = smooth(.13, .05, np.abs(x - z)) * (np.abs(y) < 1)
    elif kind == 'sprig': m = np.maximum(smooth(.10, .04, np.abs(x - .15 * np.sin(y * 3))) * (np.abs(y) < 1), np.maximum.reduce([smooth(.24, .16, np.hypot((x - q * .34), (y - w) * 1.5)) for q, w in ((1, .5), (-1, .25), (1, -.05), (-1, -.4))]))
    else: raise ValueError(kind)
    t.mix(np.clip(m, 0, 1) * amt, color, z=.002, **k)
    if glow: t.e += np.clip(m, 0, 1)[..., None] * hexc(glow)
    return t


def wave(t, v, color, n=14, amp=.01, w=.004, **k): return t.mix(1 - smooth(w * .6, w * 1.4, np.abs(t.V - v - amp * np.abs(np.sin(t.U * np.pi * n)))), color, z=.002, **k)


def cloth(w, h, base, seed=1, amt=.30, shade='#6a5f94', n=5, fu=3, fv=2.4, rough=.82, light=.04):
    t = Tile(w, h, base, rough=rough); f = folds(t.U, t.V, seed, n, fu, fv) * .8; t.fold(f, amt, shade); t.c = np.clip(t.c + (np.clip(f, 0, 1) * light)[..., None], 0, 1); t.weave(120, .010); t.grain((5, 8), .04, seed + 3); return t


def fold_fn(seed, n=5, fu=3, fv=2.4): return lambda V, U: folds(U, V, seed, n, fu, fv) * .8


def torso(c, tile, z0, z1, off=.008, F=None, amp=.004, vneck=0., vw=.10, vz=1.20, rows=44, bones=None, scoop=0.0):
    b = c.b; P = b.torso(z0, z1, rows, off=off, F=F, amp=amp); col = np.abs(np.linspace(0, 1, 65) - .5); o = off(z1) if callable(off) else off
    drop = vneck * np.clip(1 - col / vw, 0, 1) ** .85 + scoop
    if vneck or scoop: zt = P[..., 2]; k = np.clip((zt - vz) / (z1 - vz), 0, 1); new = np.where(zt < vz, zt, vz + k * (z1 - vz - drop[None])); q, q0 = b.t(new), b.t(zt); P[..., 0] *= (q[..., 0] + o) / (q0[..., 0] + o); P[..., 1] = (P[..., 1] - q0[..., 2]) * (q[..., 1] + o) / (q0[..., 1] + o) + q[..., 2]; P[..., 2] = new
    c.add(grid(P, tile, bones or b.TOR)); return P


def coat(c, name, z0, zf, zb, r1, o0, o1, s0, s1, tile, lining, waves=5, amp=.016, off=.012, ry=.95, m=4, n=4, bell=.85, cy1=.03, stiff=.16, hem_=None, rows=30, seg=48, edge=None, zs=None):
    """Two mirrored coat halves. Opening at the front goes o0..o1 degrees, split at the back s0..s1. U: 0 front edge, 1 back edge."""
    b = c.b; t = np.linspace(0, 1, rows)[:, None]; w = np.linspace(0, 1, seg + 1)[None]; a = np.radians(lerp(o0, o1, t ** .7) * (1 - w) + (180 - lerp(s0, s1, t)) * w); q = b.t(z0); k = t ** bell; rx = lerp(q[0] + off, r1, k); r2 = lerp(q[1] + off, r1 * ry, k)
    s = 1 + (.002 + amp * t ** .8) * np.sin(w * waves * TAU + .6) / rx; ze = lerp(zf, zb, smooth(0, 1, w)) if zs is None else np.interp(w, [0, .5, 1], [zf, zs, zb]); ze = ze + (hem_(w) if hem_ else 0)
    P = np.stack([np.sin(a) * rx * s, -np.cos(a) * r2 * s + lerp(q[2], cy1, k), (z0 + (ze - z0) * t) * np.ones_like(a)], -1)
    J0 = set(c.b.J); bn, W = hang(c, name + '.L_', b, P, n, m, closed=False, stiff=stiff, damp=.88)
    for nm in [x for x in c.b.J if x not in J0]: A, B, p = c.b.J[nm]; c.b.J[nm.replace('.L', '.R')] = ((-A[0], *A[1:]), (-B[0], *B[1:]), p.replace('.L', '.R'))
    for nm in [x for x in c.chains if x.startswith(name + '.L_')]: c.chains[nm.replace('.L', '.R')] = dict(c.chains[nm], bones=[x.replace('.L', '.R') for x in c.chains[nm]['bones']])
    ctr = (0, 0, (z0 + zf) / 2); nr = grid_normals(P); nr *= np.sign((nr * (P - ctr)).sum()); I = grid(P - nr * .0045, lining, bn, weights=(bn, W), center=ctr); I.f = [f[::-1] for f in I.f]; c.both(grid(P, tile, bn, weights=(bn, W), center=ctr), I)
    if edge:                                                                                           # piped edge along front, hem and back
        Wg = W.reshape(rows, seg + 1, -1); line = np.concatenate([P[:, 0], P[-1, 1:], P[::-1, -1][1:]]); wl = np.concatenate([Wg[:, 0], Wg[-1, 1:], Wg[::-1, -1][1:]]); T_ = tube(line, .0042, 6, (.1, .2, 1), cap=False); c.both(grid(T_, edge, bn, weights=(bn, np.repeat(wl, 7, 0))))
    return P


def skirt(c, name, z0, z1, r1, tile, waves=12, amp=.012, off=.012, ry=.92, n=8, m=3, bell=.8, hemf=None, seg=112, seed=0, stiff=.2, reuse=None, rows=24, a=(-180, 180), cy1=None):
    P = ring(c.b, z0, z1, off, r1, rows, seg, a[0], a[1], waves=waves, amp=amp, bell=bell, ry=ry, hemf=hemf, seed=seed, cy1=cy1); w = reuse or hang(c, name, c.b, P, n, m, a[0], a[1], closed=a[1] - a[0] >= 360, stiff=stiff, damp=.87); c.add(grid(P, tile, w[0], weights=w, center=(0, 0, (z0 + z1) / 2))); return P, w


def frill(c, P, w, tile, h=.018, out=.010, n=60):
    """A lace strip hanging off the hem of a skirt grid."""
    L = P[-1]; C = len(L); W = w[1].reshape(P.shape[0], C, -1)[-1]; u = np.linspace(0, 1, C)[None, :, None]; q = np.linspace(-.3, 1, 5)[:, None, None]; rad = norm((L - L.mean(0)) * [1, 1, 0])[None]; G = L[None] + rad * (out * np.clip(q, 0, 1) + .004 * np.sin(u * TAU * n) * np.clip(q, 0, 1) + .002) - np.array([0, 0, h]) * q; c.add(grid(G, tile, w[0], weights=(w[0], np.tile(W, (5, 1))), center=(0, 0, L[:, 2].mean() + .2)))


def belt(c, tile, z, h=.038, off=.016, buckle=None, seg=72, tilt=0.0, bones=('hips', 'spine'), size=1.0):
    b = c.b; P = b.torso(z - h / 2, z + h / 2, 6, off=off, seg=seg); P[..., 2] += tilt * P[..., 0]; c.add(shell(P, .005, tile, list(bones), (0, 0, z)))
    y = P[2, seg // 2, 1] - .006
    if buckle: a = np.linspace(0, TAU, 28); c.add(grid(tube(np.stack([np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .6 * .024 * size, 0 * a + y, z + np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .6 * .020 * size], 1), .0042 * size, 8, (0, 1, 0), cap=False), buckle, list(bones)), grid(tube([(-.002, y - .001, z), (.012 * size, y - .003, z), (.024 * size, y - .002, z)], .0028 * size, 6), buckle, list(bones)))
    return y


def leather(c, name='leather', base='#6b4428', w=256, h=96, st='#d2a06a'): t = c.tiles[name] = Tile(w, h, base, rough=.52); t.grain((10, 14), .22, 4, .004); t.edge(.06, .3); t.stitch(.14, st, 60, .014); t.stitch(.86, st, 60, .014); return t


def boots(c, base, z1=.43, sole=None, toe=None, lace=None, trim=None, cuff=None, heel=.020, off=.010, painter=None, foot=None, flare=.008, tall=True, long=1.0):
    b = c.b; T = c.tiles; t = T['boot'] = Tile(256, 448, base, rough=.48); t.grain((12, 8), .14, 6, .003); t.fold(folds(t.U, t.V, 8, 5, 2, 3) * smooth(.45, .95, t.V), .42, '#1d1016')
    if cuff: t.band(-.1, .10, cuff, z=.006); t.stitch(.115, trim or cuff, 50)
    if lace:
        for v0 in np.arange(.18, .92, .075): x = t.U - .75; t.mix((np.abs(np.abs(x) - (t.V - v0) * .9) < .008) & (np.abs(x) < .055), lace, z=.006); t.mix(1 - smooth(.008, .011, np.hypot(np.abs(x) - .055, (t.V - v0) * 1.6)), GOLD, metal=.8, rough=.3, z=.008)
    if painter: painter(t)
    c.both(grid(hem(b.leg(z1, .055, lambda z: off + flare * smooth(z1 - .06, z1, z), 40, F=lambda V, U: folds(U, V, 8, 5, 2, 3) * smooth(.45, .95, V), amp=.003), .004, .02, 'start'), 'boot', b.LEG[1:]), b.shoe('bootf', high=.098, off=.002, heel=heel, wide=.88, toe=2.2, long=long))
    t = T['bootf'] = Tile(192, 192, foot or base, rough=.42); t.grain((8, 8), .14, 6, .003)
    if toe: t.mix(smooth(.70, .73, t.V), toe, rough=.28, metal=.35 if toe != '#ffffff' else 0, z=.006); t.mix(bump(t.V, .71, .012), '#3a2618', z=-.006)
    if sole: T['sole'] = Tile(32, 32, sole, rough=.8)


def leggings(c, base, z0=.965, z1=.09, off=.004, shade='#6a5f94', painter=None, seed=3, pelvis=True, knees=.5):
    b = c.b; F = lambda V, U: folds(U, V, seed, 6, 2, 4) * (bump(V, .52, .09) + bump(V, .97, .07) + .15) * knees * 2; t = c.tiles['legs'] = Tile(256, 512, base, rough=.8); t.fold(F(t.V, t.U), .34, shade); t.weave(80, .01); t.mix(bump(t.U, .75, .10) * .14, '#ffffff'); painter and painter(t)
    c.both(grid(b.leg(z0, z1, off, 52, F=F, amp=.004), 'legs', b.LEG)); pelvis and c.add(grid(b.torso(.85, .99, 12, off=off + .002), 'legs', ['hips', 'thigh.L', 'thigh.R'], uv=None))


def sleeves(c, tile, x0=-.045, x1=.44, off=.008, flare=.0, droop=0., rows=34, seed=12, amp=.005, bones=None, puff=0.0):
    b = c.b; F = lambda V, U: folds(U, V, seed, 5, 2, 3.4); o = lambda x: off + flare * smooth(x0, x1, x) ** 1.5 + puff * np.sin(np.clip((x - x0) / (x1 - x0), 0, 1) * np.pi) ** .7; P = hem(b.sleeve(x0, x1, o, rows, F=F, amp=amp, droop=droop), .004, .03); c.both(grid(P, tile, bones or b.ARM)); return P


def cuff(c, tile, x0, x1, off, **k): P = c.b.sleeve(x0, x1, off, 8, **k); c.both(shell(P, .004, tile, c.b.ARM[2:] if x0 > .2 else c.b.ARM[1:3], P.mean((0, 1)))); return P


def arms(c, x0=.02, hand='skin', off=0.0): c.both(grid(c.b.sleeve(x0, .485, 0, 40), 'skin', c.b.ARM), c.b.hand(hand, off))


def fluff(c, P_line, n, ln, w, tiles, bones, axis, seed=1, up=.3):
    """Fur ring round a cuff, collar or hem line."""
    r = rng(seed); L = np.asarray(P_line); ctr = L.mean(0); out = []
    for i in range(n):
        p = L[int((i + r.uniform(-.2, .2)) / n * (len(L) - 1)) % len(L)]; o = norm(p - ctr); q = np.linspace(0, 1, 7)[:, None]; l = ln * r.uniform(.7, 1.2); path = p - o * .004 + o * l * np.sin(q * 1.7) * .8 + np.asarray(axis, float) * l * (q ** 1.6 * r.uniform(-1, 1) * .9 + up * q); out.append(lock(path, w, w * .55, lambda x, o=o: np.broadcast_to(norm(np.asarray(axis, float) + .02), x.shape), f'{tiles}{r.integers(3)}', bones, root=.8, peak=.35))
    return out


def fur_tiles(c, d='#8b93b5', m='#dfe4f0', l='#ffffff'):
    for i in range(3): c.tiles[f'fur{i}'] = hair_tile(d, m, l, 96, 192, seed=3 + i * 5); c.tiles[f'fur{i}'].r[:] = .9


def bangs(c, n=11, w=.0175, ln=.150, span=50, side=.24, sw=.017, turn=.06, gap=None, tip=.10, jag=5, lift=.013, seed=99):
    r = rng(seed); L = []
    for az in np.linspace(-span, span, n):
        if gap and abs(az - gap[0]) < gap[1]: continue
        L.append((az, 60, ln * r.uniform(.96, 1.04), w, .008, r.uniform(-jag, jag) - az * turn, dict(grav=.85, stiff=.66, lift=lift, rise=.28, off=.009, root=.8, peak=.3, tip=tip)))
    for s in (1, -1):
        for az, k, q in ((span + 12, 1, 1), (span + 22, 1.1, .85), (span + 4, .82, .6)): L.append((s * az, 52, side * k, sw * q, .009, 0, dict(grav=.9, stiff=.62, lift=.010, rise=.2, off=.012, root=.8, n=15)))
    return L


def helm(c, hem, off=.018, ridge=.005, n=30, notch=.030, seed=1, tile='helm', a0=-180, a1=180, cols=300, rows=44, flare=0., jag=.25, wave=0., bones=('head',), body=False, top=88, sharp=1.0, th=.0035, crown=.006):
    """One solid mass of hair running from the crown to a hem of pointed locks.
    hem(azimuth) = height of the lock tips above the head centre, in metres."""
    b = c.b; r = rng(seed); az = np.linspace(a0, a1, cols + 1); edge = np.linspace(a0, a1, n + 1); edge[1:-1] += r.uniform(-jag, jag, n - 1) * (a1 - a0) / n
    i = np.clip(np.searchsorted(edge, az, 'right') - 1, 0, n - 1); f = (az - edge[i]) / (edge[i + 1] - edge[i]); mid = (edge[i] + edge[i + 1]) / 2; lean = np.clip(.5 + r.uniform(-.28, .28, n)[i], .15, .85); d = np.where(f < lean, 1 - f / lean, (f - lean) / (1 - lean))
    z1 = np.vectorize(hem)(mid) * (1 + 0 * d) + r.uniform(-.006, .006, n)[i] + notch * d ** sharp
    El = np.radians(np.concatenate([np.linspace(top, 4, 46), [4] * 70])); A = np.radians(az); o = b.hc + np.array([0, .008, .025]) * b.hs; D = np.stack([np.cos(El)[:, None] * np.sin(A), -np.cos(El)[:, None] * np.cos(A), np.sin(El)[:, None] + 0 * A], -1)[:46]
    lo, hi = np.full(D.shape[:2], .02), np.full(D.shape[:2], .32); q = np.linspace(0, 1, 46)[:, None]; O = off * (.55 + .45 * smooth(0, .3, q)) + crown * (1 - smooth(0, .5, q)) + ridge * (1 - d ** 2)[None] * smooth(.10, .55, q)
    for _ in range(26): m = (lo + hi) / 2; inside = b.head_sdf(o + D * m[..., None]) < O; lo = np.where(inside, m, lo); hi = np.where(inside, hi, m)
    S = o + D * lo[..., None]; dz = np.linspace(.004, 1.0, 70) ** 1.35 * 1.0; F = np.repeat(S[-1:], 70, 0); F[..., 2] -= dz[:, None]; S = np.concatenate([S, F]); P = np.zeros((rows, cols + 1, 3)); t = np.linspace(0, 1, rows) ** .9
    for j in range(cols + 1): z = np.minimum.accumulate(S[:, j, 2]) - np.arange(len(S)) * 1e-6; arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(S[:, j], axis=0), axis=1))]; L = np.interp(-(b.hc[2] + z1[j]), -z, arc); P[:, j] = np.stack([np.interp(t * L, arc, S[:, j, k]) for k in range(3)], -1)
    rad = np.stack([np.sin(A), -np.cos(A), 0 * A], -1)[None]; T_ = t[:, None, None]; tipin = (d ** 1.5)[None, :, None]; P = P + rad * (flare * smooth(.55, 1, T_) * (1 - tipin) + wave * np.sin(T_ * 15 + i[None, :, None] * .9) * smooth(.3, .6, T_)) - rad * (.004 * smooth(.8, 1, T_))
    if body:
        B = b.body_sdf(.016)
        for _ in range(5): k = B(P); g = grad(B, P.reshape(-1, 3)).reshape(P.shape); P = P + g * np.clip(.006 - k, 0, .03)[..., None]
        P[:, :, :2] = gaussian_filter(P[:, :, :2], (2.0, 0, 0)) * smooth(.3, .5, T_) + P[:, :, :2] * (1 - smooth(.3, .5, T_))
    g = shell(P, th, tile, list(bones), b.hc); c.add(g); return P


def helm_tile(c, dark, mid, light, w=1024, h=512, tips=None, name='helm'):
    """Clean strands with one soft band of shine, as on painted models."""
    t = c.tiles[name] = Tile(w, h, mid, rough=.55); n = gaussian_filter(rng(4).random((1, w)), (0, 1.2), mode='wrap'); n = (n - n.min()) / np.ptp(n); m = gaussian_filter(rng(5).random((1, w)), (0, 5), mode='wrap'); m = (m - m.min()) / np.ptp(m)
    t.mix(smooth(.50, .80, n) * .30 + 0 * t.V, dark); t.mix(smooth(.55, .9, m) * .22 + 0 * t.V, dark); t.mix(smooth(.6, .9, 1 - m) * .20 + 0 * t.V, light); t.mix(smooth(.16, 0, t.V) * .35, dark); t.mix(bump(t.V + .05 * (m - .5), .36, .07) * (.22 + .35 * smooth(.35, .8, n)), light)
    if tips: t.mix(smooth(.50, 1, t.V) * .75, tips)
    return t


def fringe(low, side, back, face=52, s1=100):
    """Hem heights: low over the eyes, side beside the face, back behind the ears."""
    return lambda a: low + .004 * np.cos(np.radians(a * 5)) if abs(a) < face else side if abs(a) < s1 else back


def hairbones(c, length, spread=0.):
    b = c.b; bn = ['head']; z0 = b.hc[2] - .05
    for i, x in enumerate((-.075, 0, .075)): bn += c.chain(f'hair{i}_', [(x * (1 + spread * q), .118 * b.hs + .012 * q, z0 - (length - .16) * q) for q in np.linspace(0, 1, 6)], 'head', stiff=.12, damp=.9)
    return bn


def longhair(c, length, n=26, w=.023, wavy=0.0, seed=3, tip=.05, front=62, spread=0.0, chain=True):
    """Hair falling down the back over the shoulders, on two layers of long locks with spring bones."""
    b = c.b; r = rng(seed); body = b.body_sdf(.022); out = []; bn = ['head']
    if chain:
        z0 = b.hc[2] - .05
        for i, x in enumerate((-.075, 0, .075)): pts = [(x * (1 + spread * q), .118 * b.hs + .012 * q, z0 - (length - .16) * q) for q in np.linspace(0, 1, 6)]; bn += c.chain(f'hair{i}_', pts, 'head', stiff=.12, damp=.9)
    for lay, (el, ln, of) in enumerate(((72, 1.0, .010), (56, .93, .020), (80, .90, .026))):
        for i in range(n - lay * 4):
            az = front + (360 - 2 * front) * (i + .5 * (lay % 2)) / (n - lay * 4 - 1) + r.normal() * 1.5
            if az > 360 - front + 3: continue
            back = np.cos(np.radians(az - 180)); L = length * ln * (.80 + .20 * max(back, 0)) * r.uniform(.94, 1.04); ph = r.uniform(0, TAU); cv = (lambda t, ph=ph, az=az: np.array([np.cos(np.radians(az)), np.sin(np.radians(az)), 0]) * wavy * np.sin(t * 15 + ph) * smooth(.25, .6, t)) if wavy else None
            root = b.on_head(az, el, .004 + of * .4); nrm = b.nrm(root[None])[0]; dn = norm(np.array([0, 0, -1.]) + nrm * nrm[2]); path = march(b.head_sdf, root, dn + nrm * .15, L, n=24, grav=.9, stiff=.60, off=of, curl=cv, body=body, lift=.006); out.append(lock(path, w * r.uniform(.85, 1.15), .009, b.nrm, f'hair{r.integers(3)}', bn, root=.85, peak=.55, tip=tip))
    c.add(out)


def scalp(c, dome=.017, **k):
    """Hair-coloured skull cap, plus a thicker dome that fills the crown between the fringe and the back hair."""
    c.add(c.b.cap('cap', **{**dict(front=.062, side=.000, back=-.085, temple=.034), **k})); dome and c.add(c.b.cap('hair1', off=dome, front=.104, temple=.092, side=.080, back=.070))


def comb(c, rows, w=.018, th=.009, off=.010, puff=.010, seed=1, **k):
    """Locks laid along the skull through (azimuth, elevation) keys: slicked, parted or tied-back hair."""
    r = rng(seed); L = []
    for keys in rows:
        K = np.asarray(keys, float); t = np.linspace(0, 1, 18); q = np.linspace(0, 1, len(K)); az, el = (gaussian_filter(np.interp(np.linspace(-.2, 1.2, 40), q, K[:, i]), 3) for i in (0, 1)); g = np.linspace(-.2, 1.2, 40); o = off + r.uniform(0, .005) + puff * np.sin(t * np.pi)
        P = np.array([c.b.on_head(np.interp(x, g, az), np.interp(x, g, el), o_) for x, o_ in zip(t, o)]); L.append(lock(P, w * r.uniform(.9, 1.15), th, c.b.nrm, f'hair{r.integers(3)}', ['head'], **{**dict(root=.7, peak=.45, tip=.2), **k}))
    c.add(L)


def ribbon(c, tile, o, size, bones, ax=(1, .1, .25), tails=.0, fwd=(0, -1, 0)):
    """A bow: two loops, a knot, optional tails."""
    o = np.asarray(o, float); v = np.linspace(0, 1, 12)[:, None]; u = np.linspace(-1, 1, 11)[None]; f = np.asarray(fwd, float)
    for s in (1, -1):
        a = norm(np.asarray(ax, float) * [s, 1, 1]); sd = norm(np.cross(f, a)); wd = size * .42 * np.sin(np.pi * np.clip(v * .82 + .10, 0, 1)) ** .6; P = o + a * (v * size)[..., None] + sd * (u * wd)[..., None] + f * ((1 - u ** 2) * size * .16 * np.sin(np.pi * v))[..., None]; c.add(shell(P, .003, tile, bones, o + a * size * .5 - f * .3))
        if tails: P = o + np.array([s * .35, 0, -1.]) * (v * tails)[..., None] + np.array([1., 0, s * .25]) * (u * size * (.12 + .16 * v))[..., None] + f * (.004 + .010 * np.sin(v * 5))[..., None]; c.add(shell(P, .0025, tile, bones, o - f * .3))
    c.add(ball(o + f * size * .08, np.array([.18, .16, .20]) * size, tile, bones, 8))


def strap(c, tile, z=1.235, dz=.20, w=.013, off=.017, side=1, buckle=None):
    b = c.b; a = np.linspace(0, 1, 60) * TAU; zz = z + dz * np.sin(a); q = b.t(zz); sg = np.cos(a); path = np.stack([-side * np.sin(a) * (q[:, 0] + off), -sg * (q[:, 1] + off) + q[:, 2] - (b.bust + .005) * np.clip(sg, 0, 1) * bump(zz, 1.285, .06), zz], 1); path[-1] = path[0]; o = norm(path * [1, 1, 0]); tn = norm(np.gradient(path, axis=0)); tn[0] = tn[-1] = norm(path[1] - path[-2]); sd = norm(np.cross(tn, o)); c.add(shell(np.stack([path + sd * x for x in np.linspace(-w, w, 5)]), .003, tile, ['chest', 'spine', 'hips'], (0, 0, z)))
    if buckle: m = path[4] + o[4] * .006; f = np.linspace(0, TAU, 24); c.add(grid(tube(m + np.outer(np.cos(f) * w * 1.35, sd[4]) + np.outer(np.sin(f) * w * 1.1, tn[4]), .003, 8, o[4], cap=False), buckle, ['chest']))
    return path


def pouch(c, tile, o, s=(.034, .020, .040), bones=('hips', 'thigh.L')): o = np.asarray(o, float); v = np.linspace(-1, 1, 9); c.add(grid(capped(rings(np.stack([0 * v + o[0], 0 * v + o[1], o[2] + v * s[2]], 1), np.outer(1 - .12 * v ** 4, [s[1], 0, 0]), np.outer(1 - .12 * v ** 4, [0, s[0], 0]), 24, 4)), tile, list(bones)))


def beard(c, long, w=.016, n=13, tiles='hair', stache=True):
    L = []; r = rng(5)
    for az in np.linspace(-78, 78, n): k = 1 - (abs(az) / 78) ** 1.6; L.append((az, lerp(-24, -58, k), lerp(.045, long, k ** .8), w, .009, -az * .25, dict(grav=.95, stiff=.55, off=.006, rise=.12, root=.9, off0=.001, n=11)))
    for az in np.linspace(-40, 40, max(n - 5, 5)): L.append((az, -53, long * .8 * (1 - (abs(az) / 60) ** 2), w * .9, .010, -az * .3, dict(grav=.95, stiff=.55, off=.011, rise=.2, root=.9, n=11)))
    if stache:
        for s in (1, -1): L += [(s * 5, -39, .050, .0085, .007, s * 62, dict(grav=.7, stiff=.72, off=.006, rise=.2, root=.7)), (s * 9, -40, .042, .007, .006, s * 48, dict(grav=.8, stiff=.7, off=.008, rise=.2, root=.7))]
    c.locks(L, body=True, jitter=.4, bones=('head',))


def buttons(c, tile, u, zs, off, r=.006, bones=('chest', 'spine')):
    for z in zs: P = c.b.torso(z, z + .002, 2, off=off); i = u * 64; p = P[0, int(i)] * (1 - i % 1) + P[0, min(int(i) + 1, 64)] * (i % 1); c.add(ball(p, r, tile, list(bones), 6))


# ---------------------------------------------------------------- 1 frost
def frost():
    c = girl('frost', dict(eye=('#232a5e', '#5468b8', '#b9c9f5'), browc='#8f92c4', line='#23213c'), '#fbe6de', ('#8c90cc', '#b9bcec', '#eef0ff'), h=1.60); b, T = c.b, c.tiles; c.head(); scalp(c, 0); helm_tile(c, '#8f92cf', '#b4b6ea', '#e6e8ff', tips='#dfe6fb'); bn = hairbones(c, .72); helm(c, lambda a: -.56 - .05 * np.cos(np.radians(a - 180)), off=.020, n=22, notch=.055, a0=68, a1=292, body=True, bones=bn, seed=3, cols=220, rows=60); helm(c, fringe(.004, -.02, -.02, 60), off=.026, n=15, notch=.014, a0=-78, a1=78, seed=2, cols=200, sharp=1.6)
    for s in (1, -1): helm(c, lambda a: -.33, off=.028, n=3, notch=.10, a0=s * 70 - 12, a1=s * 70 + 12, body=True, seed=5, cols=36, rows=50)
    blue = '#2b46b4'; fur_tiles(c)
    t = T['top'] = cloth(768, 384, blue, 5); x = np.abs(t.U - .5); t.mix(smooth(.066, .062, x), '#f4f6fc'); t.mix(1 - smooth(.0025, .0045, np.abs(x - .064)), '#cfd8f4', z=.005); t.mix(1 - smooth(.002, .0035, np.abs(x - .078)), GOLD, metal=.6, z=.004); t.fold(np.sin(t.U * TAU * 46) * (x < .06), .16, '#9fb0dc', .002)
    for v in np.arange(.12, .85, .12): stamp(t, .5, v, .0055, 'dot', '#8ea4e0', .55)
    for i in range(12): r = rng(i); stamp(t, r.uniform(0, .36), r.uniform(.15, .9), .012, 'star', '#a8bdf4', .55, amt=.7); stamp(t, r.uniform(.64, 1), r.uniform(.15, .9), .010, 'flake', '#a8bdf4', .55, amt=.7)
    torso(c, 'top', 1.02, 1.455, F=fold_fn(5), amp=.003, vneck=.05, vw=.10)
    t = T['scarf'] = cloth(192, 96, '#3558cc', 3); ribbon(c, 'scarf', (0, float(b.t(1.415)[2] - b.t(1.415)[1]) - .020, 1.412), .058, ['chest'], tails=.085); T['gem'] = Tile(32, 32, '#9fd4ff', rough=.08); c.add(ball((0, float(b.t(1.415)[2] - b.t(1.415)[1]) - .036, 1.412), (.009, .006, .011), 'gem', ['chest'], 8))
    c.add(grid(hem(b.torso(1.442, 1.505, 10, off=.006, seg=48), .003, .010), 'navy', ['chest', 'neck'])); T['navy'] = cloth(128, 64, '#1e2c6e', 2)
    t = T['sleeve'] = cloth(384, 256, blue, 12); [stamp(t, rng(i).uniform(0, 1), rng(i + 40).uniform(.2, .92), .028, 'flake', '#b4c6f7', 1.6, amt=.75) for i in range(9)]; sleeves(c, 'sleeve', x1=.425, flare=.016); P = b.sleeve(.410, .425, .026, 3, 64); c.both(fluff(c, P[0], 26, .030, .012, 'fur', ['forearm.L', 'hand.L'], (1, 0, 0), 2, .1), fluff(c, P[2], 24, .032, .012, 'fur', ['forearm.L', 'hand.L'], (1, 0, 0), 3, .4)); P = b.sleeve(.015, .03, .010, 3, 64); c.both(fluff(c, P[0], 20, .026, .011, 'fur', ['shoulder.L', 'upperarm.L'], (-1, 0, 0), 4, .3))
    c.both(grid(b.sleeve(.40, .485, .002, 8), 'navy', b.ARM[3:]), b.hand('gl', .0016)); T['gl'] = Tile(64, 64, '#232845', rough=.55)
    t = T['white'] = cloth(768, 256, '#f3f5fc', 8, .2, '#9fb0dc'); t.fold(np.sin(t.U * TAU * 30) * (.3 + .7 * t.V), .34, '#93a4d6', .003); t.band(.86, .875, '#9db2ea'); t.band(.93, 1.1, '#dfe6fa', z=.003)
    P, w = skirt(c, 'dress', 1.045, .790, .165, 'white', waves=30, amp=.006, stiff=.3, m=2, seg=128, ry=.88); T['lace'] = l = Tile(512, 48, '#ffffff', rough=.9); l.fold(np.sin(l.U * TAU * 60), .3, '#9fb0dc'); frill(c, P, w, 'lace', .020, .006)
    t = T['coat'] = cloth(768, 640, blue, 6, .30); t.fold(np.sin(t.U * TAU * 5 + .6) * t.V, .30, '#1a2466'); t.mix(smooth(.62, 1.0, t.V + .10 * (fbm(640, 768, (5, 9), 4, 4) - .5)) * .75, '#7fa6ee'); t.mix(smooth(.90, 1.02, t.V) * .8, '#dbe7ff')
    for i, (u, v, s) in enumerate(((.15, .74, .050), (.40, .82, .066), (.66, .74, .052), (.86, .84, .062), (.28, .58, .034), (.54, .62, .036), (.76, .56, .034), (.93, .66, .034))): stamp(t, u, v, s, 'flake', '#d9e6ff', 1.05, rot=i * .3)
    for i in range(40): r = rng(i + 7); stamp(t, r.random(), r.uniform(.35, .97), r.uniform(.004, .009), 'star' if i % 2 else 'dot', '#e4edff', 1.05, amt=.85)
    t.band(-.1, .014, '#e4e9fa', axis='u', z=.005); t.band(.020, .025, GOLD, axis='u', metal=.6, z=.004); t.band(.986, 1.1, '#e4e9fa', axis='u', z=.005); T['line'] = cloth(256, 256, '#b8c8ea', 6, .35); coat(c, 'coat', 1.055, .53, .39, .435, 12, 58, 1, 8, 'coat', 'line', waves=5, amp=.020)
    for s in (1, -1):                                                                                 # lace on the coat hem
        pass
    y = belt(c, 'navy', 1.055, .022, .016); [c.add(ball((x_, float(b.t(1.055)[2]) - (float(b.t(1.055)[1]) + .024) * np.sqrt(1 - (x_ / .17) ** 2), 1.055 - .006 * abs(x_) * 9), (.008, .006, .008), 'silver', ['hips', 'spine'], 6)) for x_ in (-.10, -.066, -.033, 0, .033, .066, .10)]; T['silver'] = Tile(32, 32, '#dfe6f6', rough=.25, metal=.7)
    def st(t): t.band(.455, .575, blue, z=.006); t.mix(bump(t.V, .455, .006) + bump(t.V, .575, .006), '#cfd8f4', z=.006); stamp(t, .75, .515, .085, 'diamond', '#eaf0ff', 3.2, z_=0) if False else stamp(t, .75, .515, .10, 'diamond', '#eaf0ff', 3.0); stamp(t, .75, .515, .05, 'diamond', '#6d8ae6', 3.0)
    leggings(c, '#f5f7fd', painter=st, shade='#9fb0dc'); c.both(b.shoe('shoe', high=.100, heel=.026, wide=.86, toe=2.2)); t = T['shoe'] = Tile(192, 192, blue, rough=.4); t.mix(smooth(.66, .70, t.V - .12 * np.abs(t.U - .5)), '#f5f7fd', rough=.35); t.mix(bump(t.V - .12 * np.abs(t.U - .5), .68, .010), '#cfd8f4', z=.006); T['sole'] = Tile(32, 32, '#1b2454', rough=.7)
    c.both(grid(b.leg(.155, .075, lambda z: .004 + .010 * smooth(.08, .15, z), 8), 'boot', ['shin.L', 'foot.L'])); t = T['boot'] = Tile(128, 64, blue, rough=.45); t.mix(smooth(.16, .10, np.abs(t.U - .75)) * 0 + smooth(.5, .0, t.V) * .3, '#6d8ae6')
    o = b.on_head(62, 42, .016); t = T['feather'] = Tile(64, 128, '#5e86e8', rough=.6); t.mix(bump(t.U, .5, .06), '#dfeaff'); t.fold(np.sin((t.V * 16 + np.abs(t.U - .5) * 8) * TAU), .3, '#2b46b4')
    for a_, l_ in ((-.2, .12), (.25, .10), (.7, .075)): v = np.linspace(0, 1, 10)[:, None]; u = np.linspace(-1, 1, 7)[None]; d = np.array([.30 + .3 * a_, .10, -np.cos(a_)]); P = o + d * (v * l_)[..., None] + np.array([.5, -.8, .1]) * (u * .018 * np.sin(np.pi * np.clip(v * .9 + .08, 0, 1)))[..., None] + np.array([1., 0, 0]) * (.012 * np.sin(v * 3))[..., None]; c.add(shell(P, .003, 'feather', ['head'], o - [.2, 0, 0]))
    c.add(ball(o + [.006, -.004, 0], .012, 'silver', ['head'], 8)); return c.done()


# ---------------------------------------------------------------- 2 flame
def shorten(c, k):
    """Shorter forearms, as drawn: everything past the sleeve moves in, hands keep their size."""
    b = c.b; x0, x1 = b.sx + .10, b.sx + .465
    def f(p): p = np.array(p, float); a = np.abs(p[..., 0]); n = np.where(a > x0, x0 + (np.minimum(a, x1) - x0) * k + np.maximum(a - x1, 0), a); p[..., 0] = np.where(p[..., 2] > 1.2, np.sign(p[..., 0]) * n, p[..., 0]); return p
    for p in c.parts:
        if p.tile not in ('bone', 'dark'): p.v = f(p.v)
    for n, (h, t, q) in b.J.items(): b.J[n] = (tuple(f(h)), tuple(f(t)), q)


def flame():
    c = boy('flame', dict(adult=1, soft=1, ex=.0335, ez=-.0195, ew=.0410, eh=.0235, tilt=.34, lid=.94, low=.84, peak=-.22, wing=.26, arch=.36, eye=('#7a2a08', '#e08a1e', '#ffe48c'), iris=.66, irisw=.250, irisz=.10, brow=.0172, browtilt=.30, browth=.0042, browc='#6a1016', raise_=.0014, line='#2a1014', lash=.0044, mouth=.0092, mouthc=.0003, smirk=.0016, mz=-.0635, crease='#b0665c', shadow='#eeb4a4'), '#ffece2', ('#6e0d14', '#c01f28', '#ff7a5c'), wide=.80, hip=.68, leg=.82, arm=.84, waist=.80); b, T = c.b, c.tiles; b.anime = False; b.webtoon = True; c.head(); ink_hair(c, '#5c0b14', '#a31a24', '#c42e34'); c.add(b.cap('cap', off=.010, front=.050, side=-.004, back=-.080, temple=.028))
    # hair traced off the sheet: parted fringe, crown combed back into spikes, straight layers under it, ribbon tail
    front = [([(258, 92), (212, 84), (150, 124), (114, 195), (116, 258), (90, 246)], 40, .012), ([(258, 98), (200, 102), (144, 160), (134, 240), (166, 312)], 42, .006), ([(258, 100), (208, 112), (160, 168), (146, 240), (158, 302)], 38, .009), ([(260, 102), (224, 118), (190, 160), (178, 200), (186, 232)], 34, .011), ([(260, 104), (236, 128), (217, 168), (208, 204), (216, 229)], 28, .013), ([(262, 106), (249, 136), (240, 172), (236, 198), (243, 216)], 18, .014),
             ([(262, 92), (326, 82), (386, 130), (396, 205), (386, 252), (412, 240)], 40, .012), ([(262, 98), (320, 98), (366, 150), (374, 235), (350, 308)], 42, .006), ([(262, 100), (312, 110), (352, 165), (360, 240), (346, 300)], 38, .009), ([(262, 102), (293, 122), (320, 160), (326, 202), (316, 234)], 34, .011), ([(262, 104), (277, 134), (290, 168), (296, 206), (288, 230)], 28, .013)]
    J = lambda y, p: np.array([y, *p])
    crown = []
    for x_ in np.linspace(-.058, .058, 9):
        k = 1 - (x_ / .105) ** 2; h = np.sqrt(k); f_ = 1 + .25 * abs(x_) / .062
        crown += [([(x_ * .75, -.092 * h, .060 * h + .008), (x_ * .9, -.062 * h, .106 * h + .006), (x_, .000, .124 * h + .006), (x_ * f_, .058, .118 * h + .010), (x_ * f_ * 1.05, .104, .146 * h - .16 * abs(x_) + .009 * np.cos(x_ * 150))], .0230)]
    for x_ in np.linspace(-.075, .075, 6):
        h = np.sqrt(1 - (x_ / .110) ** 2); crown += [([(x_ * .8, -.030, .132 * h), (x_, .030, .128 * h), (x_ * 1.1, .082 * h, .098 * h), (x_ * 1.2, .124 * h, .070 * h + .012)], .0230)]
    def tiers(side, add, r):
        for a in np.linspace(66, 294, 12): side(a + r.normal() * 2, -.078 + .010 * r.normal(), .0300, .001, 9 * (1 if a < 180 else -1), .004)
        for a in np.linspace(74, 286, 10): side(a + r.normal() * 3, -.050 + .010 * r.normal(), .0310, .009, 14 * (1 if a < 180 else -1), .010 + .012 * abs(np.sin(np.radians(a))), z0=.120)
        for a in np.linspace(100, 260, 9): side(a + r.normal() * 3, -.012 + .010 * r.normal(), .0300, .015, 14 * (1 if a < 180 else -1), .012, z0=.128)
    swept(c, 21, front, (250, 355, .00071, -.103), (0, -.020), tiers, crown, False, 1.5)
    q = b.hc + np.array([0, .088, -.070]) * b.hs; pts = q + np.array([(0, 0, 0), (0, .034, -.026), (0, .042, -.090), (0, .034, -.160), (0, .030, -.215)]); bn = c.chain('tail', pts, 'head', stiff=.12, damp=.9); tail(c, pts, 8, .013, .007, .014, bn, 4)
    for s_ in (1, -1): o = b.hc + np.array([s_ * .080, .004, -.048]) * b.hs; v = np.linspace(0, 1, 9); c.add(grid(capped(rings(o + np.outer(v, [0, 0, -.030]), np.outer(0.0045 * np.sin(np.pi * np.clip(v * .8 + .16, 0, 1)), [1, 0, 0]), np.outer(0.0045 * np.sin(np.pi * np.clip(v * .8 + .16, 0, 1)), [0, 1, 0]), 10, 2)), 'bone', ['head']), ball(o + [0, 0, .003], .0045, 'gold', ['head'], 6))
    bk = '#241f26'; red = '#c3271f'; t = T['top'] = cloth(768, 512, bk, 5, .4, '#0a0810'); x = np.abs(t.U - .5); xo = np.interp(t.V, [.44, .62, .78, .84, 1.], [.030, .078, .112, .088, .070]); t.mix(smooth(.050, .047, x), '#2f2220'); lap = smooth(-.0015, .0015, xo - x) * smooth(.028, .030, x) * smooth(.44, .45, t.V); t.mix(lap, red); t.mix(lap * smooth(.02, .0, xo - x - .004) * .5, '#8c1216'); t.mix(np.maximum(1 - smooth(.0016, .0030, np.abs(x - xo)), 1 - smooth(.0014, .0026, np.abs(x - .029))) * smooth(.43, .45, t.V), GOLD, metal=.8, rough=.3, z=.006); [t.mix((1 - smooth(.0014, .0026, np.abs(x - u))) * (t.V < .47), GOLD, metal=.8, rough=.3, z=.006) for u in (.018, .034, .050)]
    for v in np.arange(.10, .92, .095): stamp(t, .5, v, .0075, 'dot', GOLD, .62, metal=.8, rough=.3)
    back = np.minimum(t.U, 1 - t.U); t.mix((1 - smooth(.002, .004, np.abs(back - .085 - .03 * np.sin(t.V * 4)))), GOLD, metal=.7, z=.005); sv = np.clip((t.V - .30) / .42, 0, 1); hw = .060 * np.interp(sv, [0, .12, .22, .32, .42, .62, .80, .90, 1], [.05, .30, .16, .50, .30, .95, .70, .42, 0]) * (.80 + .35 * np.abs(((sv * 7) % 1) - .5) * 2); t.mix(smooth(-.0015, .0015, hw - back) * (sv > 0) * (sv < 1), red); t.mix(smooth(-.0015, .0015, hw * .28 - back) * (sv > .08) * (sv < .8), '#ff7a34')
    torso(c, 'top', 1.00, 1.462, off=.010, F=fold_fn(5), amp=.004, vneck=.035, vw=.07); T['gold'] = g = Tile(48, 48, GOLD, rough=.3, metal=.85); g.grain((6, 6), .1); a_ = np.linspace(-.86, .86, 45) * np.pi; col = []
    for v in np.linspace(0, 1, 7): zc = 1.432 + .080 * v - .030 * smooth(.55, .86, np.abs(a_) / np.pi); qq = b.t(np.clip(zc, 1.36, 1.48)); col.append(np.stack([np.sin(a_) * (qq[:, 0] + .010 + .016 * v), np.cos(a_) * (qq[:, 1] + .010 + .014 * v) + qq[:, 2], zc], -1))
    c.add(shell(np.stack(col), .004, 'neck', ['chest', 'neck'], (0, .012, 1.46)), rim(np.stack(col), .0013, 'gold', ['chest', 'neck'])); c.add(grid(b.torso(1.40, 1.478, 8, off=.004, seg=48), 'under', ['chest', 'neck'])); T['under'] = Tile(32, 32, '#2f2220', rough=.8); t = T['neck'] = Tile(256, 48, bk, rough=.7); t.band(.93, 1.1, GOLD, metal=.8, rough=.35, z=.005)
    y = float(b.t(1.43)[2] - b.t(1.43)[1]) - .022; c.add(ball((0, y, 1.418), (.021, .009, .026), 'gold', ['chest'], 8), ball((0, y - .006, 1.418), (.012, .007, .015), 'ruby', ['chest'], 8)); T['ruby'] = Tile(32, 32, '#f2a040', rough=.1)
    for k_, (x_, dz) in enumerate(((.075, .055), (.060, .035))): q = np.linspace(-1, 1, 17); zz = 1.330 - dz * (1 - q ** 2) - .012 * k_; qq = b.t(zz); X = q * x_; c.add(grid(tube(np.stack([X, qq[:, 2] - (qq[:, 1] + .020) * np.sqrt(1 - (X / (qq[:, 0] + .02)) ** 2) - .010, zz], 1), .0026, 6), 'gold', ['chest']))
    t = T['sleeve'] = cloth(256, 192, bk, 12, .4, '#0a0810'); t.band(.03, .045, GOLD, metal=.7, z=.004); sleeves(c, 'sleeve', x1=.150, off=.010, flare=.010, rows=20); leather(c, 'cuffl', '#4e2e1e'); t = T['cuffl']; [stamp(t, u, .5, .030, 'dot', GOLD, .38, metal=.8, rough=.3) for u in np.arange(.06, 1, .125)]; cuff(c, 'cuffl', .138, .196, .022); P = b.sleeve(.134, .20, .026, 3, 48); fur_tiles(c, '#2c1a14', '#5a3a28', '#8a6244'); c.both(fluff(c, P[0], 18, .012, .010, 'fur', ['upperarm.L'], (-1, 0, 0), 2, .2), fluff(c, P[2], 18, .012, .010, 'fur', ['upperarm.L'], (1, 0, 0), 3, .2))
    arms(c, .10, 'glove', .0018); t = T['glove'] = Tile(96, 64, '#1f1b21', rough=.5); cuff(c, 'glovec', .425, .482, .006); t = T['glovec'] = Tile(128, 48, '#2a2329', rough=.5); t.band(.0, .10, GOLD, metal=.8, z=.005)
    # horned beast skull on the left shoulder
    so = np.array([b.sx + .012, -.034, 1.476]); T['bone'] = t = Tile(96, 96, '#efe3c4', rough=.5); t.grain((8, 8), .16); t.mix(smooth(.62, .74, fbm(96, 96, (5, 5), 3)) * .5, '#b0935c'); T['dark'] = Tile(16, 16, '#1a1014', rough=.9)
    def sk(p):
        d = ell(p, so, (.054, .046, .042)); d = smin(d, cone(p, so + [0, -.030, -.022], so + [0, -.062, -.108], .034, .017), .022)
        for s_ in (1, -1): d = smin(d, ell(p, so + [s_ * .036, -.026, -.026], (.015, .020, .012)), .010); d = smax(d, -ell(p, so + [s_ * .025, -.050, -.012], (.0150, .020, .0145)), .004); d = smax(d, -ell(p, so + [s_ * .007, -.078, -.094], (.0045, .012, .010)), .003)
        return d
    c.add(mc(sk, so - [.07, .10, .14], so + [.07, .06, .06], .0052, 'bone', ['shoulder.L', 'upperarm.L'], lambda v: (v[:, :2] - so[:2]) / .2 + .5)); q = np.linspace(0, 1, 14)[:, None]
    for s_ in (1, -1): h_ = so + np.array([s_ * .044, .006, .016]) + np.array([s_ * .066, .020, 0]) * np.sin(q * 1.8) + np.array([-s_ * .012, .006, .100]) * q ** 1.7; c.add(grid(tube(h_, .0150 * (1 - q[:, 0] * .93), 10, (0, 1, 0)), 'bone', ['shoulder.L', 'upperarm.L'])); c.add(ball(so + [s_ * .025, -.036, -.012], .0125, 'dark', ['shoulder.L', 'upperarm.L'], 7))
    # long coat with flames climbing from the hem
    t = T['coat'] = cloth(768, 768, bk, 6, .4, '#0a0810'); n = fbm(768, 768, (4, 12), 5, 5); lick = np.abs(((t.U * 9 + .5 * np.sin(t.V * 9) + n) % 1) - .5) * 2; h_ = t.V + .20 * (n - .5) + .16 * lick; st = lambda e0, w0=.012: smooth(e0 - w0, e0 + w0, h_); t.mix(st(.60), '#6d1214'); t.mix(st(.68), '#8f1618'); t.mix(st(.80), '#ab1f1a'); n2 = fbm(768, 768, (7, 13), 8, 5); t.mix(smooth(.56, .60, n2) * st(.70), '#c8321c'); t.mix(smooth(.68, .71, n2) * st(.76), '#e8662a'); t.mix(smooth(.42, .38, n2) * st(.72), '#7d1416'); t.fold(np.sin(t.U * TAU * 4 + .6) * t.V, .25, '#2a0a10')
    t.band(-.1, .016, GOLD, axis='u', metal=.7, rough=.4, z=.005); t.band(.984, 1.1, GOLD, axis='u', metal=.7, rough=.4, z=.005); t.band(.982, 1.1, GOLD, metal=.7, rough=.4, z=.005); T['line'] = cloth(256, 256, '#6e1418', 6, .4, '#1c0508'); coat(c, 'coatb', 1.030, .335, .385, .435, 78, 74, .5, 1.5, 'coat', 'line', waves=3, amp=.014, off=.010, edge='gold', hem_=lambda w: -.020 * bump(w, .45, .25)); coat(c, 'coatf', 1.034, .565, .400, .420, 12, 44, 84, 80, 'coat', 'line', waves=2, amp=.010, off=.022, edge='gold', hem_=lambda w: -.030 * bump(w, .62, .18))
    leather(c, 'belt', '#4a2c1c', 384, 64); belt(c, 'belt', 1.036, .040, .026, 'gold', size=1.1); belt(c, 'belt', .984, .030, .034, 'gold', tilt=.20, size=.9); T['pouch'] = t = Tile(96, 96, '#4a2c1c', rough=.5); t.grain((8, 8), .25); t.band(.58, .62, GOLD, metal=.7, z=.006); pouch(c, 'pouch', (-.178, -.010, .985), bones=('hips',))
    t = T['sash'] = cloth(96, 384, red, 4, .4, '#4a0a10'); t.band(.92, .945, GOLD, metal=.7, z=.004); t.band(-.1, .10, GOLD, axis='u', metal=.6, z=.004); t.band(.90, 1.1, GOLD, axis='u', metal=.6, z=.004); v = np.linspace(0, 1, 18)[:, None]; u = np.linspace(-1, 1, 7)[None]; o = np.array([.085, -.112, 1.035]); P = o + np.stack([.030 * v + u * .021, -.050 * v - .006 * np.sin(v * 7) + 0 * u, -.36 * v + 0 * u], -1); bn = c.chain('sash', [P[int(i), 3] for i in np.linspace(0, 17, 5)], 'hips', stiff=.16, damp=.88); c.add(shell(P, .003, 'sash', bn, (0, .3, .85)))
    leggings(c, '#1b181f', shade='#0b0a12', painter=lambda t: t.stitch(.5, '#3a3442', 90, .002, 'u'))
    def bp(t): t.band(.0, .022, GOLD, metal=.8, rough=.35, z=.006); stamp(t, .75, .085, .11, 'diamond', '#e9c98a', 1.5, metal=.8, rough=.35); [stamp(t, .75, v0, .040, 'dot', '#d8c49a', 1.5, metal=.8, rough=.3) for v0 in (.24, .36)]; [t.mix((1 - smooth(.005, .009, np.abs(t.V - v0 - .5 * np.abs(t.U - .75)))) * (np.abs(t.U - .75) < .22), GOLD, metal=.8, z=.006) for v0 in (.70, .78)]
    boots(c, '#2f2022', .475, toe='#f0cf52', lace='#8a6238', trim=GOLD, painter=bp, flare=.016); shorten(c, .74); c.opt = dict(shine=(.26, .055, .050), drawn=1); return c.done()


def spiky(c, seed=21, wild=1.0, w=.022, up=0.0):
    """Short layered hair: two solid layers with pointed tips, then loose tufts on top."""
    r = rng(seed); helm(c, fringe(-.01, -.050, -.088, 50, 78), off=.014, n=24, notch=.034, seed=seed, flare=.012 * wild, jag=.35); helm(c, fringe(.004, -.012, -.030, 56, 100), off=.024, n=19, notch=.046, seed=seed + 1, flare=.022 * wild, jag=.4)
    L = [(az, el, ln * r.uniform(.8, 1.2), .017, .011, r.uniform(-25, 25), dict(grav=.35, stiff=.80, out=.8 * wild, off=.020, off0=.014, rise=.7, root=.9, peak=.25, n=12)) for ln, el, m in ((.085, 58, 9), (.085, 30, 11), (.070, 4, 9)) for az in np.linspace(75, 285, m)] + [(az, 82, .080, .018, .012, r.uniform(-40, 40), dict(grav=.3, stiff=.85, rise=1.1, off=.022, off0=.016, root=.9, peak=.25)) for az in np.linspace(-150, 170, 8)]
    if up: L += [(r.uniform(-180, 180), r.uniform(40, 88), .085 * r.uniform(.8, 1.25) * up, .018, .012, r.uniform(-50, 50), dict(grav=0, stiff=.99, rise=2.6, off0=.014, root=.9, peak=.2)) for _ in range(26)]
    c.locks(L); return
    L = flow(4, 17, lambda a: .235 if a > 110 else .185 if a > 60 else .155, w=w, turn=20, out=.28 * wild, stiff=.70) + flow(7, 14, lambda a: .165, w=w * .95, el=68, lift=.018, turn=30, off=.015, out=.5 * wild, stiff=.74) + flow(3, 8, lambda a: .115, w=w, el=86, lift=.02, turn=40, off=.016, out=.45 * wild, stiff=.76)
    L += flow(5, 11, lambda a: .125, w=w, el=36, a0=88, a1=272, turn=16, off=.010, out=.4 * wild, stiff=.68) + flow(6, 10, lambda a: .100, w=w, el=10, a0=95, a1=265, turn=16, off=.009, out=.45 * wild, stiff=.66)
    for az in np.linspace(112, 248, 9): L.append((az, -14, .080, .016, .008, r.uniform(-14, 14), dict(grav=.7, stiff=.6, out=.45 * wild, root=.8)))
    for az in np.linspace(-60, 60, 15): L.append((az, 60, .150 + .014 * r.random(), .0205, .009, r.uniform(-13, 13), dict(grav=.78, stiff=.70, lift=.013, rise=.3, off=.009, root=.8, peak=.28)))
    for s in (1, -1): L += [(s * 72, 26, .125, .015, .008, s * 6, dict(grav=.8, stiff=.6, root=.8, out=.25)), (s * 88, 20, .118, .014, .007, 0, dict(grav=.8, stiff=.6, root=.8, out=.3))]
    if up:
        for i in range(22): az = r.uniform(-180, 180); el = r.uniform(46, 88); L.append((az, el, .080 * r.uniform(.8, 1.25) * up, .017, .011, r.uniform(-50, 50), dict(grav=.0, stiff=.99, rise=2.6, off0=.012, root=.9, peak=.2)))
    c.locks(L, body=True)


# ---------------------------------------------------------------- 3 aqua
def aqua():
    c = girl('aqua', dict(eye=('#0f4a66', '#2fa6c8', '#b6f4ff'), browc='#2f93a8', line='#12303c'), '#fdeae0', ('#1c8fa8', '#45cadb', '#d2fbff'), h=1.58); b, T = c.b, c.tiles; c.head(); scalp(c, 0); helm_tile(c, '#2aa6bd', '#4fd2e2', '#c8fbff', tips='#d9f8fc'); bn = hairbones(c, .66); helm(c, lambda a: -.50 - .04 * np.cos(np.radians(a - 180)), off=.020, n=18, notch=.06, a0=66, a1=294, body=True, bones=bn, seed=3, cols=220, rows=70, wave=.008); helm(c, fringe(.004, -.02, -.02, 60), off=.026, n=13, notch=.016, a0=-78, a1=78, seed=6, cols=200, sharp=1.5)
    for s in (1, -1): helm(c, lambda a: -.34, off=.028, n=3, notch=.10, a0=s * 70 - 12, a1=s * 70 + 12, body=True, seed=5, cols=36, rows=56, wave=.007)
    t = T['top'] = cloth(768, 384, '#f7fbff', 5, .22, '#8fb6de'); x = np.abs(t.U - .5); s_ = smooth(.055, .085, x - .05 * np.abs(t.V - .55)); t.mix(s_, '#2f74c8'); t.mix(bump(x - .05 * np.abs(t.V - .55), .066, .004), '#d8c79a', metal=.5, z=.005); [stamp(t, .5 + s * .20, v, .018, 'flower', '#a9d4f7', .55) for s in (1, -1) for v in (.25, .5, .75)]; torso(c, 'top', 1.02, 1.40, F=fold_fn(5), amp=.003)
    T['silver'] = Tile(48, 48, '#c5d3e4', rough=.28, metal=.7); T['gold'] = Tile(48, 48, '#e6cf8a', rough=.3, metal=.7); t = T['collar'] = Tile(512, 96, '#eaf4ff', rough=.6); t.band(.86, 1.1, '#5a9ad8', z=.004); t.band(-.1, .10, '#e6cf8a', metal=.6, z=.004); [stamp(t, u, .5, .02, 'moon', '#e0b850', .30, metal=.6) for u in np.arange(.1, 1, .2)]
    P = b.torso(1.365, 1.470, 14, off=lambda z: .012 + .016 * smooth(1.42, 1.365, z), seg=64); P[..., 2] -= .022 * (1 - np.abs(np.cos(np.linspace(0, 1, 65) * TAU * 3)))[None] * smooth(1.42, 1.365, P[..., 2]); c.add(shell(P, .003, 'collar', ['chest', 'neck'], (0, 0, 1.38))); y = P[3, 32, 1] - .004
    c.add(ball((0, y, 1.372), (.022, .010, .018), 'silver', ['chest'], 10), ball((0, y - .007, 1.372), (.011, .007, .010), 'gem', ['chest'], 8)); T['gem'] = Tile(32, 32, '#3fd0ff', rough=.06); c.add(grid(hem(b.torso(1.462, 1.500, 8, off=.004, seg=40), .002, .006), 'collar', ['chest', 'neck']))
    # detached hanging sleeves, white running to blue
    t = T['wide'] = Tile(512, 512, '#fbfdff', rough=.8); low = smooth(.0, 1, np.clip(-np.sin(t.U * TAU), 0, 1)); t.mix(low * smooth(.05, .6, t.V + low * .3) * .95, '#4fa6ea'); t.mix(smooth(.80, 1.0, low) * smooth(.3, .9, t.V) * .6, '#1f6cc4'); t.fold(folds(t.U, t.V, 9, 6, 3, 4), .22, '#7fa8d8'); t.band(.955, 1.1, '#e6cf8a', metal=.5, z=.004); [stamp(t, .75 + r_[0], r_[1], .022, 'flower', '#e6f6ff', .9, amt=.8) for r_ in ((-.05, .55), (.06, .7), (0, .85), (-.10, .8), (.11, .5))]
    xs = np.linspace(.055, .455, 34); a = np.linspace(0, 1, 41) * TAU; rr = b.arm_r(xs) + .012 + .012 * smooth(.06, .4, xs); dr = .215 * smooth(.02, .45, xs) ** 1.05; P = np.stack([np.broadcast_to((xs + b.sx + .012 * 0)[:, None], (34, 41)) - .0, .010 + np.cos(a)[None] * rr[:, None] * (1 - .25 * np.clip(-np.sin(a), 0, 1)[None]), 1.392 + np.sin(a)[None] * rr[:, None] - (dr[:, None] + .008 * np.sin(xs * 60)[:, None]) * np.clip(-np.sin(a), 0, 1)[None] ** 1.3], -1); P[:, -1] = P[:, 0]; bn = c.chain('slv.L', [(b.sx + .35, .010, 1.36), (b.sx + .355, .010, 1.27), (b.sx + .36, .010, 1.16)], 'forearm.L', stiff=.12, damp=.9)
    for nm in bn: A, B, p = c.b.J[nm]; c.b.J[nm.replace('.L', '.R')] = ((-A[0], *A[1:]), (-B[0], *B[1:]), p.replace('.L', '.R'))
    c.chains['slv.R'] = dict(c.chains['slv.L'], bones=[n.replace('.L', '.R') for n in bn]); c.both(grid(hem(P, .003, .03), 'wide', ['upperarm.L', 'forearm.L'] + bn)); cuff(c, 'collar', .040, .075, .012); c.both(fluff(c, b.sleeve(.035, .04, .016, 2, 48)[0], 0, .02, .01, 'hair', ['upperarm.L'], (1, 0, 0)))
    arms(c, -.04)
    t = T['sash'] = Tile(768, 96, '#2f5fae', rough=.7); wave(t, .30, '#cfe6ff', 24, .30, .03); t.band(-.1, .10, '#e6cf8a', metal=.6, z=.004); t.band(.90, 1.1, '#e6cf8a', metal=.6, z=.004); belt(c, 'sash', 1.065, .060, .014); y = float(b.t(1.065)[2] - b.t(1.065)[1]) - .022; v = np.linspace(0, 1, 7)[:, None]; u = np.linspace(-1, 1, 7)[None]; c.add(shell(np.stack([u * .022 * np.sin(np.pi * np.clip(v * .9 + .05, 0, 1)), y - .006 * (1 - u ** 2) + 0 * v, 1.110 - .095 * v + 0 * u], -1), .004, 'gold', ['hips', 'spine'], (0, .2, 1.06)))
    # tiered skirt: sheer base, blue diamonds, white petals on top
    t = T['sk0'] = cloth(1024, 256, '#cfeafb', 8, .2, '#6fa0d4'); t.fold(np.sin(t.U * TAU * 18) * t.V, .3, '#5f9ad0', .003); t.mix(smooth(.55, 1, t.V) * .8, '#4db4e6'); t.band(.94, 1.1, '#eafaff', z=.004); t.band(.90, .915, '#eafaff')
    P, w = skirt(c, 'dress', 1.045, .665, .315, 'sk0', waves=18, amp=.012, bell=.66, stiff=.24, ry=.95)
    t = T['sk1'] = cloth(1024, 256, '#2f6fc4', 9, .3, '#173a80'); t.band(.93, 1.1, '#e6cf8a', metal=.5, z=.004); [stamp(t, r_.random(), r_.uniform(.45, .95), .006, 'star', '#e6f6ff', .3) for r_ in [rng(i) for i in range(50)]]; pet = lambda k, ph, d: (lambda a: 1 + d * np.abs(np.cos(np.radians(a) * k / 2 + ph)) ** .9); skirt(c, '', 1.045, .800, .262, 'sk1', waves=0, bell=.66, off=.018, reuse=w, hemf=pet(8, 0, .36), ry=.95, seg=112)
    t = T['sk2'] = cloth(1024, 256, '#ffffff', 10, .16, '#8fb6de'); t.mix(smooth(.60, 1.0, t.V) * .75, '#8fd4f7'); t.band(.95, 1.1, '#3f86d0', z=.004); skirt(c, '', 1.047, .850, .238, 'sk2', waves=0, bell=.62, off=.024, reuse=w, hemf=pet(8, np.pi / 2, .24), ry=.95, seg=112)
    # fin-like tail panels
    t = T['fin'] = Tile(512, 512, '#3f92dc', rough=.6); t.mix(smooth(.15, 1.0, t.V) * .92, '#e2f3fb'); ray = np.abs(((t.U * 9) % 1) - .5) * 2; t.mix(smooth(.86, .97, ray) * .8, '#2a6cb4', z=.004); t.fold(np.cos(t.U * 9 * TAU), .18, '#2a5a9c'); t.band(.965, 1.1, '#d9cfa0', metal=.4, z=.004); [stamp(t, .5 + .1 * np.sin(i * 2), .2 + .02 * i, .008, 'star', '#ffffff', 1) for i in range(4)]; T['finl'] = Tile(64, 64, '#b9d0e4', rough=.8)
    coat(c, 'fin', 1.050, .58, .47, .455, 98, 74, 1, 4, 'fin', 'finl', waves=0, amp=.0, m=4, n=3, bell=.95, cy1=.10, hem_=lambda w: .075 * np.abs(np.sin(w * np.pi * 3)) ** .8 - .11 * bump(w, 0, .10) - .04 * bump(w, 1, .1), edge='gold', stiff=.12)
    leggings(c, '#f3f8ff', shade='#9fb8dc')
    def bp(t): t.mix(smooth(.25, 1, t.V) * .3, '#8fd4f7'); [stamp(t, .75, v, .05, 'star', '#eaf8ff', 1.5) for v in (.25, .5)]; stamp(t, .25, .35, .06, 'star', '#eaf8ff', 1.5); t.mix(smooth(.66, .74, t.V - .35 * np.abs(((t.U - .75 + .5) % 1) - .5)), '#fbfdff')
    boots(c, '#3b8fd8', .40, toe='#f0cf52', painter=bp, foot='#fbfdff', sole='#d8a944', heel=.034); P = b.leg(.415, .385, .020, 4, 40); fur_tiles(c, '#8fb0d4', '#e2eef8', '#ffffff'); c.both(fluff(c, P[1], 20, .026, .011, 'fur', ['shin.L', 'thigh.L'], (0, 0, 1), 3, .1))
    o = b.on_head(-58, 52, .022); T['petal'] = t = Tile(64, 64, '#dff4ff', rough=.5); t.mix(smooth(.5, 0, t.V) * .8, '#5fb4ea'); nr = b.nrm(o[None])[0]; e1 = norm(np.cross(nr, [0, 0, 1])); e2 = np.cross(nr, e1)
    for k in range(6): a = TAU * k / 6; d = e1 * np.cos(a) + e2 * np.sin(a); s = np.cross(nr, d); v = np.linspace(0, 1, 7)[:, None]; u = np.linspace(-1, 1, 7)[None]; c.add(shell(o + d * (v * .036)[..., None] + s * (u * .017 * np.sin(np.pi * np.clip(v * .8 + .1, 0, 1)))[..., None] + nr * (.012 * v ** 2)[..., None], .002, 'petal', ['head'], o - nr))
    c.add(ball(o + nr * .008, .008, 'gold', ['head'], 7)); return c.done()


# ---------------------------------------------------------------- 4 storm
def storm():
    c = boy('storm', dict(eye=('#2c1a5a', '#6a48c0', '#e6b0ff'), browc='#2c1c58', line='#1a1030'), '#fbe2d6', ('#1f1248', '#43289a', '#9a7cf0')); b, T = c.b, c.tiles; c.head(); scalp(c, 0, back=-.078); helm_tile(c, '#261654', '#46299c', '#8f70ea'); spiky(c, seed=33, wild=1.1, up=1.0)
    T['amber0'] = T['amber1'] = T['amber2'] = hair_tile('#b8641a', '#f0a030', '#ffe09a'); c.add(lock(march(b.head_sdf, b.on_head(-12, 62, .014), (-.1, -1, .3), .175, n=15, grav=.8, stiff=.70, off=.036, lift=.012), .015, .009, b.nrm, 'amber0', ['head'], root=.8)); s0 = b.on_head(-88, -8, .010); bn = c.chain('lockt', [s0 + np.array([-.006, -.004, -.045 * i]) for i in range(5)], 'head', stiff=.1, damp=.9); c.add(braid([s0 + np.array([-.006, -.004, -.045 * i]) for i in range(5)], .0060, 'hair1', bn, 7), ball(s0 + [-.006, -.004, -.185], .007, 'gold', bn[-1:], 6)); T['gold'] = g = Tile(48, 48, '#e2a93c', rough=.28, metal=.85); g.grain((6, 6), .1)
    pu = '#4a2c98'; dk = '#241a44'; t = T['top'] = cloth(768, 512, pu, 5, .4, '#150c34'); x = t.U - .5; sl = np.abs(x + .03 * np.sin(t.V * 5) - .03); t.mix(1 - smooth(.002, .004, sl), '#f0c060', metal=.7, z=.006); [stamp(t, .53 - .03 * np.sin(v * 5), v, .010, 'dot', '#f0c060', .62, metal=.8, rough=.3) for v in (.2, .36, .52, .68, .84)]
    for u, v, s, r_ in ((.38, .45, .055, .2), (.64, .40, .050, -.2), (.12, .5, .06, .1), (.88, .5, .06, -.1), (.30, .72, .04, .5), (.70, .72, .04, -.5), (.5 - .20, .2, .035, 0)): stamp(t, u, v, s, 'bolt', '#f4d27a', .62, rot=r_, metal=.4)
    t.band(.045, .06, '#f0c060', metal=.7, z=.004); torso(c, 'top', 1.02, 1.458, off=.010, F=fold_fn(5), amp=.004); c.add(grid(hem(b.torso(1.448, 1.514, 10, off=lambda z: .009 + .008 * smooth(1.45, 1.514, z), seg=48), .003, .012), 'neck', ['chest', 'neck'])); t = T['neck'] = Tile(256, 48, dk, rough=.7); t.band(.80, 1.1, '#f0c060', metal=.8, rough=.35, z=.005)
    t = T['sleeve'] = cloth(384, 256, pu, 12, .4, '#150c34'); [stamp(t, u, v, .06, 'bolt', '#f4d27a', 1.5, rot=1.2, metal=.4) for u, v in ((.2, .3), (.3, .55), (.7, .4), (.95, .6))]; t.band(.90, .915, '#f0c060', metal=.7, z=.004); sleeves(c, 'sleeve', x1=.455, off=.009); T['glove'] = Tile(64, 64, '#1d1636', rough=.5); c.both(b.hand('glove', .0018)); cuff(c, 'neck', .43, .485, .011)
    # right gold gauntlet and round shoulder guard
    parts = []; P = b.sleeve(.350, .492, lambda x: .016 + .014 * smooth(.42, .35, x) + .004 * np.sin((x - .35) * 180), 18); parts += shell(P, .004, 'gaunt', ['forearm.L', 'hand.L'], P.mean((0, 1))); parts += rim(P, .004, 'gold', ['forearm.L', 'hand.L'], sides='bt'); kn = b.wrist + [.050, 0, .012]; v = np.linspace(-1, 1, 7)[:, None]; u = np.linspace(-1, 1, 11)[None]; parts += shell(kn + np.stack([v * .044 + 0 * u, u * .040 + 0 * v, .012 - .016 * u ** 2 - .006 * v ** 2], -1), .004, 'gaunt', ['hand.L'], kn - [0, 0, .2]); c.add([p.mirror() for p in parts]); t = T['gaunt'] = Tile(256, 192, '#e2a93c', rough=.28, metal=.8); t.grain((8, 10), .1); [t.mix(1 - smooth(.006, .012, np.abs(t.V - v0)), '#8a5a18', z=-.010) for v0 in (.25, .5, .75)]; [stamp(t, u0, .37, .05, 'diamond', '#fff0b0', .7) for u0 in (.25, .5, .75, 1)]
    o = np.array([-(b.sx + .004), .008, 1.395]); th = np.linspace(0, 1.25, 10)[:, None]; ph = np.linspace(0, TAU, 29)[None]; ax = norm(np.array([-.35, 0, .94])); e1 = np.array([0, 1., 0]); e2 = np.cross(ax, e1); P = o + .070 * (np.cos(th)[..., None] * ax + (np.sin(th) * np.cos(ph))[..., None] * e1 + (np.sin(th) * np.sin(ph))[..., None] * e2); P[:, -1] = P[:, 0]; c.add(grid(P, 'pad', ['shoulder.R', 'upperarm.R'], center=o - ax * .05), rim(P, .004, 'gold', ['shoulder.R', 'upperarm.R'], sides='t')); t = T['pad'] = Tile(192, 128, '#5a38b0', rough=.45); [stamp(t, u0, .6, .07, 'moon', '#f0c060', .5, metal=.7) for u0 in (.1, .35, .6, .85)]
    # half cape from the left shoulder
    t = T['cape'] = cloth(640, 768, '#5a34ac', 6, .4, '#1c0f44'); t.fold(np.sin(t.U * TAU * 3.5) * (.3 + .7 * t.V), .35, '#1c0f44', .004); t.mix(smooth(.66, .98, t.V) * .95, '#e08a30'); [stamp(t, u, v, s, 'bolt', '#f6dc9a', 1.2, rot=r_) for u, v, s, r_ in ((.25, .40, .07, .1), (.70, .45, .07, -.15), (.15, .65, .05, 0), (.86, .66, .05, .2), (.5, .70, .06, .1))]; stamp(t, .48, .34, .065, 'star', '#f6dc9a', 1.2); stamp(t, .48, .34, .035, 'dot', '#5a34ac', 1.2); stamp(t, .48, .34, .020, 'dot', '#f6dc9a', 1.2); [stamp(t, u, .10 + .02 * np.sin(u * 9), .014, 'dot', '#f6dc9a', 1.2) for u in np.arange(.1, .95, .1)]
    t.band(-.1, .018, '#f0c060', axis='u', metal=.6, z=.004); t.band(.982, 1.1, '#f0c060', axis='u', metal=.6, z=.004); t.band(.982, 1.1, '#f0c060', metal=.6, z=.004); T['capel'] = cloth(128, 128, '#c07a48', 6, .4, '#5a2c30')
    a = np.linspace(100, 197, 41)[None]; v = np.linspace(0, 1, 34)[:, None]; ar = np.radians(a); rx = lerp(.175, .265, v ** .9); ry = lerp(.120, .215, v); ze = .78 - .17 * smooth(197, 100, a); P = np.stack([np.sin(ar) * rx * (1 + .10 * v * np.sin(a * .16)), -np.cos(ar) * ry * (1 + .10 * v * np.sin(a * .16)) + .015, 1.375 + (ze - 1.375) * v], -1); bn, W = hang(c, 'cape', b, P, 4, 5, closed=False, parent='chest', stiff=.12, damp=.9); c.add(grid(P, 'cape', bn, weights=(bn, W), center=(0, -.2, 1.0))); n = grid_normals(P); n *= np.sign((n * (P - [0, -.2, 1.])).sum()); I = grid(P - n * .004, 'capel', bn, weights=(bn, W), center=(0, -.2, 1.0)); I.f = [f[::-1] for f in I.f]; c.add(I)
    a = np.radians(np.linspace(-32, 205, 65))[None]; v = np.linspace(0, 1, 14)[:, None]; sd = np.clip(np.sin(a), 0, 1) ** 1.4; P = np.stack([np.sin(a) * lerp(.080, .262, v ** .85), -np.cos(a) * lerp(.075, .142, v ** .75) + .014, 1.472 - (.012 * v + (.075 * sd + .165 * (1 - sd)) * v ** 1.8)], -1); T['mantle'] = t = cloth(512, 160, '#5a34ac', 8, .35, '#1c0f44'); t.band(.92, 1.1, '#f0c060', metal=.6, z=.005); [stamp(t, u, .72, .014, 'dot', '#f6dc9a', .35) for u in np.arange(.06, 1, .08)]; c.add(shell(P, .004, 'mantle', ['chest', 'shoulder.L', 'upperarm.L'], (0, .01, 1.25))); c.add(ball((-.026, -.112, 1.408), (.015, .008, .015), 'gold', ['chest'], 8))
    # tails, sash, trousers with lightning
    t = T['coat'] = cloth(512, 384, pu, 6, .35, '#150c34'); t.mix(smooth(.55, .98, t.V + .10 * np.sin(t.U * 9)) * .95, '#e8963a'); [stamp(t, u, v, .07, 'bolt', '#f6dc9a', .9, rot=.1) for u, v in ((.25, .45), (.55, .55), (.82, .42))]; t.band(-.1, .02, '#f0c060', axis='u', metal=.6, z=.004); t.band(.97, 1.1, '#f0c060', metal=.6, z=.004); T['line'] = cloth(128, 128, '#7a4a78', 6, .3); coat(c, 'coat', 1.010, .74, .80, .240, 26, 44, 4, 26, 'coat', 'line', waves=2, amp=.010, m=3, n=3, hem_=lambda w: -.085 * bump(w, .22, .16) + .03 * bump(w, .6, .2) - .05 * bump(w, 1, .15), edge='gold')
    t = T['sash'] = cloth(512, 128, '#e29a2c', 4, .2, '#8a4a18'); t.fold(np.sin((t.V * 3 + .3 * np.sin(t.U * TAU * 2)) * TAU), .4, '#8a4a18', .005); belt(c, 'sash', 1.020, .078, .018)
    for i, (x_, l_) in enumerate(((.080, .30), (.112, .36))): v = np.linspace(0, 1, 16)[:, None]; u = np.linspace(-1, 1, 7)[None]; P = np.array([x_, -.108 + .02 * i, 1.0]) + np.stack([.035 * v + u * (.016 + .012 * v), -.045 * v - .007 * np.sin(v * 6 + i) + 0 * u, -l_ * v * (1 + .05 * u)], -1); bn = c.chain(f'sash{i}_', [P[int(k), 3] for k in np.linspace(0, 15, 5)], 'hips', stiff=.16, damp=.88); c.add(shell(P, .003, 'sasht', bn, (0, .3, .85)))
    t = T['sasht'] = cloth(96, 256, '#e29a2c', 4, .35, '#8a4a18'); t.mix(smooth(.45, .95, t.V) * .9, '#5a34ac'); t.band(.93, 1.1, '#f0c060', metal=.6)
    leggings(c, dk, shade='#0c0820', painter=lambda t: [stamp(t, u, v, .07, 'bolt', '#d9b468', 2.6, rot=r_) for u, v, r_ in ((.95, .30, .1), (.05, .42, -.2), (.60, .35, .1), (.45, .24, 0))])
    def bp(t): t.band(.0, .10, '#4a2c98', z=.008); t.mix(bump(t.V, .10, .008) + bump(t.V, .01, .008), '#f0c060', metal=.7, z=.006); stamp(t, .75, .10, .10, 'diamond', '#f0c060', 1.5, metal=.8); stamp(t, .75, .10, .055, 'diamond', '#ff8a5a', 1.5); stamp(t, .5, .55, .05, 'dot', '#f0c060', 1.5, metal=.8); [t.mix((1 - smooth(.005, .009, np.abs(t.V - v0 - .5 * np.abs(t.U - .75)))) * (np.abs(t.U - .75) < .22), '#f0c060', metal=.8, z=.006) for v0 in (.62, .70)]
    boots(c, '#221a3c', .50, toe='#f0cf52', painter=bp, flare=.014); return c.done()


# ---------------------------------------------------------------- 5 sage
def sage():
    c = boy('sage', dict(eye=('#26344a', '#5c7894', '#c4dcec'), browc='#c9ccd8', line='#3a3440', eh=.0200, ew=.036, sharp=.9, tilt=.02, irisw=.30, browth=.0050, browtilt=.05, lash=.0026), '#f6dccc', ('#8f94ac', '#d3d7e4', '#ffffff'), h=1.74, head=1.18, wide=.98); b, T = c.b, c.tiles; c.head(); scalp(c, front=.074, temple=.05, side=.006, back=-.070)
    comb(c, [((az, 47 - 20 * smooth(35, 90, abs(az)) - 14 * smooth(80, 112, abs(az))), (az * 1.02, 74 - 46 * smooth(30, 100, abs(az))), (180 * np.sign(az) - (180 * np.sign(az) - az) * .62, 44 - 34 * smooth(20, 100, abs(az))), (180 * np.sign(az) - (180 * np.sign(az) - az) * .22, -8 - 14 * (i % 2))) for i, az in enumerate(np.linspace(-114, 114, 34))], w=.0165, off=.007, puff=.013, tip=.10, seed=2)
    comb(c, [((s * (100 + j * 9), 26 - j), (s * (128 + j * 6), 8), (s * (150 + j * 3), -14), (s * (162 + j * 2), -30)) for s in (1, -1) for j in range(6)], w=.016, puff=.006, tip=.10, seed=3)
    c.locks([(s * az, el, ln, .010, .007, s * tt, dict(grav=.4, stiff=.8, out=.5, rise=.4, root=.8)) for s in (1, -1) for az, el, ln, tt in ((82, 24, .075, -40), (90, 12, .070, -30), (96, 0, .06, -20))]); beard(c, .165, .015, 15)
    for i in range(3): T[f'hair{i}'].mix(np.ones_like(T['hair0'].U) * .25, '#ffffff')
    nv = '#24357e'; t = T['robe'] = cloth(512, 384, nv, 5, .35, '#0f1544'); x = np.abs(t.U - .5); torso(c, 'robe', .98, 1.462, off=.006, vneck=.055, vw=.07)
    t = T['sleeve'] = cloth(384, 256, nv, 12, .35, '#0f1544'); [t.band(v, v + .012, '#c9d2ee', z=.003) for v in (.76, .955)]; [stamp(t, u, .86, .035, 'moon' if i % 2 else 'eye', '#f0d890' if i % 2 else '#c9d2ee', 1.4) for i, u in enumerate(np.arange(.06, 1, .125))]; sleeves(c, 'sleeve', x1=.44, off=.010, flare=.030, droop=.012); arms(c, .20); t = T['under'] = cloth(128, 96, '#e9e4d6', 3, .25); c.both(grid(hem(b.sleeve(.36, .452, .018, 10), .004, .03), 'under', b.ARM[3:]))
    cr = '#efe5c8'; t = T['vest'] = cloth(768, 512, cr, 7, .22, '#a08a78'); t.mix(smooth(.60, .74, fbm(512, 768, (5, 8), 5, 4)) * .22, '#cdb98a')
    P = b.torso(1.0, 1.452, 44, off=.017, F=fold_fn(7), amp=.004, a0=.5 + .085, a1=1.5 - .085, seg=60); x = np.abs(((np.linspace(.585, 1.415, 61) + .5) % 1) - .5); arm = bump(np.abs(((np.linspace(.585, 1.415, 61)) % 1) - .5), .25, .05); P[..., 2] -= (smooth(1.25, 1.452, P[..., 2])) * (.030 * arm)[None]; c.add(shell(P, .005, 'vest', ['chest', 'spine', 'hips', 'shoulder.L', 'shoulder.R'], (0, 0, 1.22)), rim(P, .0032, 'piping', ['chest', 'spine', 'hips'], sides='lrt')); T['piping'] = Tile(16, 16, '#2a2c4c', rough=.7)
    [t.mix(1 - smooth(.0022, .004, np.abs(q - .035)), '#2a2c4c', z=.004) for q in (t.U, 1 - t.U)]; stamp(t, .5, .62, .045, 'moon', '#d8a944', .62, rot=1.4, metal=.5); [stamp(t, .5 + dx, .52, .012, 'star', '#d8a944', .62) for dx in (-.05, 0, .05)]
    t = T['vsk'] = cloth(768, 512, cr, 9, .2, '#a08a78'); t.fold(np.sin(t.U * TAU * 4) * t.V, .22, '#a08a78', .003); [t.band(v, v + .008, '#2a2c4c', z=.003) for v in (.945, .97)]; t.band(.030, .038, '#2a2c4c', axis='u', z=.003); [stamp(t, u, .84, .014, 'dot', '#d9a07a', 1.0, amt=.6) for u in (.35, .55, .75)]; T['line'] = cloth(128, 128, '#cbbfa6', 6, .3); coat(c, 'vest', 1.030, .50, .46, .318, 17, 22, 0, 0, 'vsk', 'line', waves=3, amp=.012, off=.020, edge='piping')
    t = T['skirt'] = cloth(1024, 512, nv, 8, .3, '#0f1544'); t.fold(np.sin(t.U * TAU * 9) * t.V, .30, '#0f1544', .003)
    for v in (.735, .92, .945): t.band(v, v + .007, '#aebbe8', z=.003)
    wave(t, .895, '#8fa2de', 60, -.018, .003); [stamp(t, (i + .5) / 9, .825, .022, 'moon', '#f2dc92', .52, metal=.2) for i in range(9)]; [stamp(t, i / 9, .825, .016, 'eye', '#b9c6ee', .52) for i in range(9)]; [stamp(t, (i + .72) / 9, .78, .006, 'star', '#f2dc92', .52) for i in range(9)]
    P, w = skirt(c, 'robe', 1.035, .165, .385, 'skirt', waves=9, amp=.014, off=.010, bell=.92, m=4, stiff=.18, ry=.92); belt(c, 'belt', 1.030, .062, .026); leather(c, 'belt', '#94683a', 512, 96, '#d8b070')
    q = np.linspace(-1, 1, 21); zz = 1.335 + .105 * q ** 2; X = q * .062; qq = b.t(zz); T['cord'] = Tile(16, 16, '#2a1f24', rough=.8); c.add(grid(tube(np.stack([X, qq[:, 2] - (qq[:, 1] + .024) * np.sqrt(1 - (X / (qq[:, 0] + .024)) ** 2), zz], 1), .0028, 6), 'cord', ['chest'])); y = float(b.t(1.33)[2] - b.t(1.33)[1]) - .030; T['gold'] = Tile(32, 32, GOLD, rough=.3, metal=.8); a = np.linspace(0, TAU, 25); c.add(grid(tube(np.stack([.016 * np.sin(a), 0 * a + y, 1.315 + .020 * np.cos(a)], 1), .0034, 7, (0, 1, 0), cap=False), 'gold', ['chest']), ball((0, y, 1.315), (.009, .006, .012), 'gem', ['chest'], 7), grid(tube([(0, y, 1.292), (0, y - .002, 1.270), (0, y, 1.235)], [.004, .006, .0006], 7), 'gold', ['chest'])); T['gem'] = Tile(16, 16, '#7fc4ff', rough=.08)
    leggings(c, '#2a2f55'); boots(c, '#23222e', .32); return c.done()


# ---------------------------------------------------------------- 6 ranger
def ranger():
    c = girl('ranger', dict(eye=('#3c2010', '#8a5228', '#f0c080'), browc='#6e3a22', line='#2c1812'), '#fbe0d0', ('#5a2a16', '#8f4a28', '#e09a62'), h=1.55); b, T = c.b, c.tiles; c.head(); scalp(c, 0); helm_tile(c, '#6e361e', '#93502e', '#d9935c'); helm(c, lambda a: -.074 if abs(a) > 100 else -.052, off=.016, n=16, notch=.008, a0=62, a1=298, seed=3, cols=200); helm(c, fringe(.003, -.060, -.05, 58), off=.025, n=15, notch=.012, a0=-88, a1=88, seed=8, cols=220, sharp=1.6)
    s0 = b.on_head(112, -26, .010); y = -float(b.t(1.3)[1]); pts = np.array([s0, s0 + [.018, -.020, -.055], [.112, -.052, 1.420], [.112, y - .016, 1.345], [.106, y - .036, 1.265], [.104, y - .034, 1.195]]); bn = c.chain('plait.L', pts, 'head', stiff=.12, damp=.88)
    for nm in bn: A, B, p = b.J[nm]; b.J[nm.replace('.L', '.R')] = ((-A[0], *A[1:]), (-B[0], *B[1:]), p.replace('.L', '.R'))
    c.chains['plait.R'] = dict(c.chains['plait.L'], bones=[n.replace('.L', '.R') for n in bn]); c.both(braid(pts, .0135, 'hair1', bn, 6.5, up=(1, -1, 0))); e = pts[-1]
    for i in range(6): a = TAU * i / 6; q = np.linspace(0, 1, 8)[:, None]; c.both(lock(e + np.array([np.cos(a), np.sin(a), 0]) * .010 * np.sin(q * 2.4) + np.array([0, 0, -.060]) * q, .008, .005, lambda x, a=a: np.broadcast_to([np.cos(a), np.sin(a), 0.], x.shape), 'hair1', bn[-1:]))
    T['orange'] = cloth(96, 96, '#e8762a', 3, .35, '#7a2c14')
    for s in (1, -1): ribbon(c, 'orange', e * [s, 1, 1] + [0, -.012, .006], .034, [n if s > 0 else n.replace('.L', '.R') for n in bn[-1:]], tails=.034)
    gr = '#3f9a3e'; t = T['top'] = cloth(768, 384, gr, 5, .34, '#1c4a2c'); x = np.abs(t.U - .5); t.mix(1 - smooth(.002, .0035, np.abs(x - .070 + .02 * t.V)), '#e8f0d0', z=.005); t.mix(1 - smooth(.002, .0035, np.abs(x - .028)), '#e8f0d0', z=.005); [t.mix((np.abs(np.abs(x - .049) - np.abs(((t.V * 11) % 1) - .5) * .034) < .0025) & (t.V < .72), '#e8f0d0', z=.005)]
    torso(c, 'top', 1.02, 1.458, off=.009, F=fold_fn(5), amp=.004, vneck=.085, vw=.10); c.add(grid(b.torso(1.33, 1.462, 14, off=.003), 'blouse', ['chest', 'neck'])); T['blouse'] = cloth(256, 192, '#f3ead2', 3, .25, '#a89478')
    a = np.linspace(-np.pi, np.pi, 41); zc = 1.452 - .075 * np.clip(np.cos(a), 0, 1) ** 1.5; q = b.t(zc); path = np.stack([np.sin(a) * (q[:, 0] + .014), -np.cos(a) * (q[:, 1] + .016) + q[:, 2], zc], 1); path[-1] = path[0]; c.add(grid(tube(path, .0125 + .002 * np.sin(a * 6), 9, (0, 0, 1), cap=False), 'orange', ['chest', 'neck'])); ribbon(c, 'orange', path[20] + [0, -.010, -.008], .036, ['chest'], tails=.045)
    t = T['puff'] = cloth(256, 192, gr, 12, .34, '#1c4a2c'); t.band(.88, .90, '#e8f0d0', z=.004); sleeves(c, 'puff', x1=.115, off=.008, puff=.016, rows=22); t = T['sleeve'] = cloth(256, 256, '#f3ead2', 14, .3, '#a89478'); sleeves(c, 'sleeve', x0=.08, x1=.345, off=.008, puff=.008, bones=b.ARM[1:]); arms(c, .28); leather(c); cuff(c, 'leather', .445, .474, .006); cuff(c, 'cufft', .330, .352, .012); T['cufft'] = cloth(128, 48, '#e6d8b8', 2, .25)
    t = T['skirt'] = cloth(1024, 256, gr, 8, .3, '#1c4a2c'); t.fold(np.sin(t.U * TAU * 9) * t.V, .30, '#1c4a2c', .003); t.band(.925, 1.1, '#f5f3e2', z=.005); [stamp(t, u, .962, .004, 'dot', '#c0503a', .24) for u in np.arange(0, 1, .025)]; P, w = skirt(c, 'dress', 1.045, .790, .255, 'skirt', waves=9, amp=.012, bell=.72, stiff=.26, m=2, ry=.92); T['lace'] = l = Tile(512, 48, '#ffffff', rough=.9); l.fold(np.sin(l.U * TAU * 60), .25, '#a89478'); frill(c, P, w, 'lace', .014, .004)
    leather(c, 'belt', '#6b4024', 384, 64); T['gold'] = Tile(32, 32, '#e0b04a', rough=.3, metal=.8); belt(c, 'belt', 1.050, .026, .016, 'gold', size=.9); strap(c, 'belt', 1.225, .205, .0095, .019, side=-1); pouch(c, 'bag', (.182, -.018, .960), (.040, .024, .052)); t = T['bag'] = Tile(160, 128, '#74452a', rough=.5); t.grain((8, 8), .25, 3, .004); t.band(.46, .50, '#3a2014', z=-.008); t.stitch(.54, '#d2a06a', 24, .008); t.stitch(.08, '#d2a06a', 24, .008); [stamp(t, u, .44, .022, 'dot', '#e0b04a', .8, metal=.8) for u in (.0, .5)]; T['green'] = Tile(32, 32, '#8fc04a', rough=.6)
    q = np.linspace(0, 1, 6)[:, None]; c.add([lock(np.array([.176 + dx, -.03 + dx, 1.005]) + np.array([dx, -.01, .05]) * q, .008, .003, lambda x: np.broadcast_to([0, -1., 0], x.shape), 'green', ['hips']) for dx in (-.008, .004, .014)])
    leggings(c, '#ecdfc0', shade='#a89478', painter=lambda t: t.stitch(.0, '#b89c74', 60, .003, 'u')); boots(c, '#9a5c30', .455, lace='#e8c890', cuff='#6b3c20', trim='#e8c890', foot='#6e4024', flare=.012); o = b.on_head(52, 52, .018); [c.add(shell(o + np.array([np.cos(a_), -.4, np.sin(a_)]) * (np.linspace(0, 1, 6)[:, None] * .034)[..., None] + np.array([-np.sin(a_), 0, np.cos(a_)]) * (np.linspace(-1, 1, 5)[None] * .010 * np.sin(np.linspace(.15, 1, 6)[:, None] * np.pi * .95))[..., None], .002, 'green', ['head'], o + [-.1, .2, -.1])) for a_ in (.3, 1.3, 2.4)]; return c.done()


# ---------------------------------------------------------------- 7 baker
def baker():
    c = girl('baker', dict(eye=('#2c3818', '#6a7c34', '#dce89a'), browc='#2a2028', line='#241a22', mouth=.0095, mouthc=.0024, eh=.0360, sharp=.3), '#fbe2d4', ('#140f18', '#2b2330', '#6f6480'), h=1.62, bust=.024); b, T = c.b, c.tiles; c.head(); scalp(c, 0, front=.064, side=.0, back=-.078)
    helm_tile(c, '#120e18', '#2b2430', '#7a7090'); helm(c, lambda a: -.074, off=.014, n=12, notch=.004, a0=70, a1=290, seed=3, cols=180); pt = -14
    for s, a, e in ((1, pt, 100), (-1, -100, pt)): helm(c, lambda a, s=s: lerp(.062, -.052, np.clip(s * (a - pt) / 78, 0, 1) ** .85), off=.021, n=7, notch=.003, a0=a, a1=e, seed=5, cols=110, ridge=.0035, jag=.1)
    bun = b.hc + np.array([0, .128, -.030]) * b.hs; c.add(ball(bun, .046, 'hair0', ['head'], 12))
    for i in range(9): a = TAU * i / 9; q = np.linspace(0, 1, 16); P = bun + np.stack([np.cos(a + q * 3.2) * .040 * np.sin(q * np.pi * .9 + .25), .012 + .034 * np.cos(q * np.pi), np.sin(a + q * 3.2) * .040 * np.sin(q * np.pi * .9 + .25)], 1); c.add(lock(P, .015, .009, lambda x: norm(x - bun), f'hair{i % 3}', ['head'], root=.6))
    c.locks([(s * az, 34, ln, .0085, .006, 0, dict(grav=.9, stiff=.6, off=.010, root=.8, curl=lambda t, s=s: (s * .12 * np.sin(t * 9), 0, 0))) for s in (1, -1) for az, ln in ((64, .235), (72, .20))], body=True); T['teal'] = cloth(96, 96, '#2f8c98', 3, .35, '#0f3c48'); ribbon(c, 'teal', b.hc + np.array([.074, .075, .0]) * b.hs, .045, ['head'], ax=(.3, .5, .6), fwd=(1, .2, 0), tails=.12); v = np.linspace(0, 1, 24); hb = np.array([b.on_head(a_, e_, .030) for a_, e_ in zip(np.concatenate([np.full(12, 96.), np.full(12, 264.)]), np.concatenate([np.linspace(0, 86, 12), np.linspace(86, 0, 12)]))]); c.add(grid(tube(hb, .0075, 8, (0, 1, 0), .5), 'teal', ['head']))
    ru = '#b0482a'; T['skin']; t = T['top'] = cloth(768, 384, ru, 5, .32, '#521c1c'); [stamp(t, r.uniform(0, 1), r.uniform(.1, .9), .010, 'sprig', '#f0d8b0', .55, rot=r.uniform(-.5, .5)) for r in [rng(i + 3) for i in range(34)]]; P = torso(c, 'top', 1.02, 1.445, off=.008, F=fold_fn(5), amp=.003, vneck=.050, vw=.15, scoop=.018); T['trim'] = cloth(192, 48, '#f6ecd8', 3, .2, '#a89478'); c.add(grid(tube(P[-1], .0052, 8, (0, 0, 1), cap=False), 'trim', ['chest', 'shoulder.L', 'shoulder.R']))
    q = np.linspace(-1, 1, 23); zz = 1.378 + .080 * q ** 2; X = q * .072; qq = b.t(zz); T['gold'] = Tile(32, 32, '#d8a944', rough=.3, metal=.8); c.add([ball((x_, y2 - (y1 + .006) * np.sqrt(max(1 - (x_ / (x0 + .006)) ** 2, .04)), z_), .0052, 'gold', ['chest'], 5) for x_, z_, (x0, y1, y2, _) in zip(X, zz, qq)])
    t = T['puff'] = cloth(256, 192, ru, 12, .32, '#521c1c'); [stamp(t, u, v, .030, 'sprig', '#f0d8b0', .9) for u, v in ((.2, .3), (.45, .6), (.7, .35), (.95, .65))]; sleeves(c, 'puff', x1=.140, off=.009, puff=.014, rows=22); cuff(c, 'trim', .130, .172, .014); arms(c, .05)
    t = T['skirt'] = cloth(1024, 640, ru, 8, .30, '#521c1c'); t.fold(np.sin(t.U * TAU * 10) * t.V, .30, '#521c1c', .003); t.band(.905, .955, '#f6ecd8', z=.004); [stamp(t, i / 30, .930, .007, 'diamond' if i % 2 else 'dot', '#b0482a', .58) for i in range(30)]; [stamp(t, (i + .5) / 14, .81, .020, 'flower' if i % 2 else 'sprig', '#f6ecd8', .58) for i in range(14)]; [stamp(t, r.random(), r.uniform(.2, .72), .007, 'sprig', '#e8b890', .58, amt=.6) for r in [rng(i + 60) for i in range(24)]]
    P, w = skirt(c, 'dress', 1.050, .165, .375, 'skirt', waves=10, amp=.016, off=.010, bell=1.05, m=4, stiff=.18, ry=.95)
    ap = '#fbf6e4'; t = T['apron'] = cloth(512, 768, ap, 9, .16, '#b8a888'); t.fold(np.sin(t.U * TAU * 3) * t.V, .14, '#b8a888'); [stamp(t, u, .86, .026, 'sprig', '#a08a5c', 1.7) for u in (.14, .32, .5, .68, .86)]; [stamp(t, u, .33, .022, 'sprig', '#a08a5c', 1.7) for u in (.32, .68)]; [t.mix(1 - smooth(.004, .007, np.abs(q - .03)), '#d8c8a0') for q in (t.U, 1 - t.U, 1 - t.V)]
    A = ring(b, 1.052, .270, .020, .352, 26, 32, -46, 46, waves=0, bell=1.05, ry=.95, hemf=lambda d: 1 + .06 * np.cos(np.radians(d * 1.9))); A[..., 1] -= .012 * np.linspace(0, 1, 26)[:, None]; sc = np.clip(np.linspace(.50, 1, 26) ** .7, 0, 1)[:, None]; A[..., 0] *= sc; bn, W = hang(c, 'apron', b, A, 3, 4, closed=False, stiff=.18); c.add(grid(A, 'apron', bn, weights=(bn, W), center=(0, .3, .7)))
    t = T['bib'] = cloth(256, 192, ap, 4, .14, '#b8a888'); [stamp(t, u, .55, .045, 'sprig', '#a08a5c', .8) for u in (.35, .65)]; t.edge(.05, .12); P = b.torso(1.05, 1.335, 20, off=.015)[:, 23:42]; P[..., 1] = np.minimum(P[..., 1], P[..., 1].min(1, keepdims=True) * .35 + P[..., 1] * .65); c.add(shell(P, .003, 'bib', ['chest', 'spine'], (0, .2, 1.2))); belt(c, 'trim', 1.052, .036, .020)
    top = P[-1]; 
    for s, e_ in ((1, top[-1]), (-1, top[0])):                                                        # straps over the shoulders, crossed at the back
        q = np.linspace(0, 1, 40); sx = np.sign(e_[0]); X = np.interp(q, [0, .28, .42, 1], [abs(e_[0]), .078, .078, -.050]) * sx; Z = np.interp(q, [0, .28, .36, .42, 1], [e_[2], 1.425, 1.447, 1.425, 1.065]); Q = []
        for x_, z_, q_ in zip(X, Z, q): r0 = b.t(z_); yy = np.sqrt(max(1 - (x_ / (r0[0] + .010)) ** 2, .02)) * (r0[1] + .014); fr_ = np.interp(q_, [0, .30, .41, 1], [-1, -.85, .85, 1]); Q.append([x_, r0[2] + yy * fr_ - (b.bust * 1.0 * bump(z_, 1.285, .058) if q_ < .3 else 0), z_ + .006])
        c.add(grid(tube(np.array(Q), .0125, 8, (0, 1, .1), .25), 'trim', ['chest', 'spine', 'shoulder.L', 'shoulder.R']))
    ribbon(c, 'trim', (0, float(b.t(1.05)[1] + b.t(1.05)[2]) + .030, 1.052), .090, ['hips'], ax=(1, .1, .12), fwd=(0, 1, 0), tails=.20); leggings(c, '#e6d6c4'); boots(c, '#5e3624', .30, lace='#c89a62'); return c.done()


# ---------------------------------------------------------------- 8 smith
def smith():
    c = boy('smith', dict(eye=('#2a180e', '#6a4024', '#c89058'), browc='#1d1412', line='#1d1210', eh=.0235, ew=.038, irisw=.31, browth=.0066, browtilt=.10, brow=.0215, lash=.0032), '#eebf9e', ('#0f0a0a', '#2c1e1a', '#6e5040'), h=1.74, head=1.17, wide=1.08, arm=1.12, leg=1.0, waist=1.02, hip=.95); b, T = c.b, c.tiles; c.head(); scalp(c, back=-.078)
    r = rng(8); L = []
    for i in range(86): u_ = (i + .5) / 86; el = np.degrees(np.arcsin(1 - u_ * 1.22)); az = (i * 137.508) % 360 - 180; k = .9 + .2 * r.random(); (abs(az) > 62 or el > 34) and L.append((az, el, .072 * k, .0185, .013, r.uniform(-90, 90), dict(grav=.35, stiff=.70, rise=1.0, root=.9, off=.012, off0=.004, n=11, curl=lambda t, p=r.uniform(0, TAU): (.55 * np.sin(t * 8 + p), .55 * np.cos(t * 8 + p), -.1))))
    c.locks(L); beard(c, .060, .017, 17); T['band'] = t = cloth(384, 48, '#b8301f', 4, .35, '#4a0f0c'); wave(t, .35, '#f0c060', 30, .25, .05); hb = np.array([b.on_head(a_, e_, .015) for a_, e_ in zip(np.linspace(-180, 180, 49), 27 - 22 * smooth(50, 150, np.abs(np.linspace(-180, 180, 49))))]); hb[-1] = hb[0]; nr = b.nrm(hb); up = np.array([0, 0, 1.]); c.add(shell(np.stack([hb + up * h_ + nr * .002 for h_ in (-.014, -.005, .005, .014)]), .004, 'band', ['head'], b.hc + [0, .01, .04])); ribbon(c, 'band', hb[0] + [0, .014, 0], .032, ['head'], fwd=(0, 1, 0), tails=.085)
    t = T['shirt'] = cloth(768, 512, '#8f9bb0', 5, .34, '#3c4462'); t.fold(np.sin(t.U * TAU * 40) * .4, .15, '#3c4462'); x = np.abs(t.U - .5); t.mix(smooth(.012, .008, x) * smooth(.6, .7, t.V), '#6d7890'); torso(c, 'shirt', 1.0, 1.458, off=.010, F=fold_fn(5, 6, 3, 2.6), amp=.006, vneck=.05, vw=.07); T['trim'] = cloth(64, 64, '#6d7890', 3); T['collar'] = cloth(256, 48, '#a4b0c4', 3, .25); c.add(grid(hem(b.torso(1.435, 1.480, 8, off=lambda z: .014 + .008 * smooth(1.44, 1.48, z), seg=48), .003, .012), 'collar', ['chest', 'neck']))
    sleeves(c, 'shirt', x1=.030, off=.009, rows=10, amp=.002); arms(c, -.03); T['red'] = cloth(96, 32, '#a02a20', 3, .3, '#3c0c0c'); cuff(c, 'red', .070, .098, .005); leather(c, 'gaunt', '#7a4c28', 256, 160); P = cuff(c, 'gaunt', .365, .492, lambda x: .009 + .026 * smooth(.45, .365, x)); T['belt'] = leather(c, 'belt', '#4a2e1c', 384, 64)
    ap = '#83532c'; le = lambda w, h, s: (lambda t: (t.grain((9, 7), .42, s, .006), t.mix(smooth(.55, .75, fbm(h, w, (6, 5), s + 4, 5)) * .5, '#4a2c18'), t.mix(smooth(.64, .74, fbm(h, w, (12, 9), s + 9, 4)) * .3, '#b8834c'), t)[-1])(Tile(w, h, ap, rough=.6)); t = T['apron'] = le(512, 512, 3); [t.stitch(v, '#d8b078', 50, .004, a_) for v, a_ in ((.03, 'u'), (.97, 'u'), (.965, 'v'))]; t.mix((np.abs(np.abs(t.U - .5) - .16) < .004) * (t.V > .25) * (t.V < .50) + (np.abs(t.V - .5) < .004) * (np.abs(t.U - .5) < .16) + (np.abs(t.V - .25) < .008) * (np.abs(t.U - .5) < .16), '#4a2c18', z=-.008); t.splat(5, 16, '#2c1a10', (0, 1, .4, 1), .03, .4)
    A = ring(b, 1.045, .505, .022, .215, 26, 40, -72, 72, bell=.8, waves=2, amp=.006, ry=.86); bn, W = hang(c, 'apron', b, A, 5, 3, closed=False, stiff=.2); c.add(grid(A, 'apron', bn, weights=(bn, W), center=(0, .3, .8))); n = grid_normals(A); n *= np.sign((n * (A - [0, .3, .8])).sum()); I = grid(A - n * .006, 'apron', bn, weights=(bn, W), center=(0, .3, .8)); I.f = [f[::-1] for f in I.f]; c.add(I)
    t = T['bib'] = le(384, 256, 8); t.stitch(.93, '#d8b078', 40, .005); [t.stitch(v, '#d8b078', 30, .005, 'u') for v in (.05, .95)]; stamp(t, .5, .72, .05, 'diamond', '#3a2012', .75); t.mix((np.abs(t.V - .55) < .008) * (np.abs(t.U - .5) < .20) + (np.abs(np.abs(t.U - .5) - .20) < .006) * (t.V < .55) * (t.V > .2), '#3a2012', z=-.008); P = b.torso(1.03, 1.372, 24, off=.018)[:, 20:45]; hw = np.linspace(1.0, .72, 24)[:, None]; P[..., 0] *= hw; P[..., 1] -= .006; c.add(shell(P, .005, 'bib', ['chest', 'spine'], (0, .2, 1.2))); T['steelm'] = Tile(32, 32, '#b9c0cc', rough=.3, metal=.8); top = P[-1]
    for e_ in (top[-2], top[1]):
        q = np.linspace(0, 1, 40); sx = np.sign(e_[0]); X = np.interp(q, [0, .26, .42, 1], [abs(e_[0]), .085, .085, -.075]) * sx; Z = np.interp(q, [0, .28, .36, .42, 1], [e_[2] - .01, 1.430, 1.455, 1.430, 1.05]); Q = []
        for x_, z_, q_ in zip(X, Z, q): r0 = b.t(z_); yy = np.sqrt(max(1 - (x_ / (r0[0] + .012)) ** 2, .02)) * (r0[1] + .018); fr_ = np.interp(q_, [0, .30, .41, 1], [-1, -.85, .85, 1]); Q.append([x_, r0[2] + yy * fr_ - .012 * (q_ < .2), z_ + .006])
        c.add(grid(tube(np.array(Q), .0155, 8, (0, 1, .1), .28), 'belt', ['chest', 'spine', 'shoulder.L', 'shoulder.R']), ball(np.array(Q[1]) + [0, -.008, 0], .009, 'gold', ['chest'], 7))
    T['gold'] = Tile(32, 32, '#d8a944', rough=.3, metal=.8); y = belt(c, 'belt', 1.040, .042, .028); a = np.linspace(0, TAU, 25); c.add(grid(tube(np.stack([.027 * np.cos(a), 0 * a + y - .004, 1.040 + .025 * np.sin(a)], 1), .0055, 8, (0, 1, 0), cap=False), 'steelm', ['hips']), ball((0, y - .003, 1.040), (.012, .005, .011), 'steelm', ['hips'], 7))
    T['wood'] = t = Tile(32, 96, '#9a6a3a', rough=.6); t.grain((16, 3), .3); hp = np.array([-.195, -.030, 1.0]); c.add(grid(tube([hp + [0, 0, .085], hp, hp + [0, 0, -.13]], .0095, 8, (0, 1, 0)), 'wood', ['hips']), grid(tube([hp + [0, -.034, .088], hp + [0, 0, .088], hp + [0, .034, .088]], .019, 12, e=3.5), 'steelm', ['hips'])); v = np.linspace(0, 1, 12)[:, None]; u = np.linspace(-1, 1, 5)[None]; P = np.array([.190, -.040, 1.045]) + np.stack([.020 * v + 0 * u, u * .013 + 0 * v, -.20 * v + 0 * u], -1); bn = c.chain('rag', [P[int(i), 2] for i in np.linspace(0, 11, 4)], 'hips', stiff=.16); c.add(shell(P, .003, 'red', bn, (0, 0, .95)))
    leggings(c, '#3b3836', off=.010, shade='#14121a', seed=9, knees=.8); boots(c, '#5a3822', .400, toe='#e6eaf2', lace='#c89a62', cuff='#7a4c28', trim='#c89a62', flare=.014, off=.013); t = T['boot']; [t.band(v0, v0 + .05, '#3a2214', z=.008) for v0 in (.45,)]; c.both(ball((b.J['shin.L'][0][0] + .058, -.012, .250), .010, 'steelm', ['shin.L'], 7)); return c.done()


# ---------------------------------------------------------------- 9 captain
def captain():
    c = girl('captain', dict(eye=('#2c3a1c', '#6d8a3c', '#dcf0a0'), browc='#7a3420', line='#2c1614'), '#fbe2d4', ('#6a2412', '#b04a24', '#ffa468'), h=1.62); b, T = c.b, c.tiles; c.head(); scalp(c, 0); helm_tile(c, '#8a3418', '#bf5a2e', '#ffb27c'); bn = hairbones(c, .56); helm(c, lambda a: -.40 - .05 * np.cos(np.radians(a - 180)), off=.016, n=16, notch=.06, a0=64, a1=296, body=True, bones=bn, seed=3, cols=220, rows=64, wave=.008, crown=0); helm(c, fringe(.006, -.02, -.02, 60), off=.020, n=10, notch=.022, a0=-78, a1=78, seed=9, cols=200, jag=.35, crown=0)
    for s in (1, -1): helm(c, lambda a: -.25, off=.022, n=3, notch=.09, a0=s * 70 - 13, a1=s * 70 + 13, body=True, seed=5, cols=36, rows=50, wave=.006, crown=0)
    bl = '#274a9e'; t = T['top'] = cloth(768, 512, bl, 5, .34, '#101f56'); x = np.abs(t.U - .5); t.mix(smooth(.052, .048, x), '#fbf8f0'); t.fold(np.sin(t.U * TAU * 40) * (x < .05), .14, '#a8a0b8'); t.band(.0, 0, bl) if False else None; t.mix(1 - smooth(.0025, .0045, np.abs(x - .052)), GOLD, metal=.7, z=.006); t.mix(smooth(.004, -.004, np.abs(x - .072) - .013) * smooth(.15, .2, t.V), '#b83224'); t.mix(1 - smooth(.002, .0035, np.abs(np.abs(x - .072) - .014)), GOLD, metal=.7, z=.005); [stamp(t, .5 + s * .098, v, .0085, 'dot', GOLD, .62, metal=.8, rough=.3) for s in (1, -1) for v in np.arange(.12, .9, .11)]
    bk = np.minimum(t.U, 1 - t.U); t.mix(1 - smooth(.002, .0035, np.abs(bk - .075 - .03 * np.sin(t.V * 4))), '#a9b4cc', z=.005); stamp(t, 0, .30, .028, 'moon', '#dfe6f4', .62, rot=1.6); torso(c, 'top', 1.02, 1.455, off=.010, F=fold_fn(5), amp=.003, vneck=.04, vw=.09); T['gold'] = Tile(48, 48, GOLD, rough=.3, metal=.8)
    T['white'] = cloth(192, 128, '#fdfaf2', 3, .28, '#a8a0b8'); y = float(b.t(1.42)[2] - b.t(1.42)[1]) - .018; c.add(grid(hem(b.torso(1.44, 1.505, 10, off=.007, seg=48), .003, .010), 'white', ['chest', 'neck'])); q = np.linspace(0, 1, 8)[:, None]; u = np.linspace(-1, 1, 23)[None]
    for i, z_ in enumerate((1.330, 1.365, 1.400, 1.430)): c.add(shell(np.stack([u * (.030 + .008 * q - .002 * i), y - .010 * i * 0 - .012 - .012 * q + .008 * np.sin(u * 9 + i) * q + .010 * u ** 2, z_ + .02 - .052 * q + .004 * np.sin(u * 9) * q], -1), .002, 'white', ['chest'], (0, .3, 1.38)))
    T['rose'] = cloth(64, 64, '#c43a2a', 3, .35, '#5a1210')
    for s in (1, -1):                                                                                  # red rosettes and ribbons on the lapels
        o = np.array([s * .078, y - .006, 1.392])
        for k in range(8): a = TAU * k / 8; c.add(ball(o + [np.cos(a) * .013, 0, np.sin(a) * .013], (.008, .006, .008), 'rose', ['chest'], 5))
        c.add(ball(o + [0, -.006, 0], .007, 'gold', ['chest'], 6))
    lp = T['lapel'] = cloth(96, 96, '#2f56b4', 3, .2, '#101f56'); lp.edge(.05, .0); [lp.mix(1 - smooth(.02, .035, np.abs(q_ - .06)), GOLD, metal=.7, z=.006) for q_ in (lp.U, 1 - lp.U, 1 - lp.V)]
    a = np.linspace(.30, 1.70, 41) * np.pi; zc = np.full(41, 1.448); Q = [np.stack([np.sin(a) * (b.t(1.45)[0] + d_), -np.cos(a) * (b.t(1.45)[1] + d_) + b.t(1.45)[2], zc + z_], 1) for d_, z_ in ((.012, .0), (.014, .026), (.022, .034), (.034, .022), (.046, -.004))]; c.add(shell(np.stack(Q), .003, 'lapel', ['chest', 'neck'], (0, .01, 1.42)))
    t = T['sleeve'] = cloth(384, 256, bl, 12, .34, '#101f56'); sleeves(c, 'sleeve', x1=.375, off=.009, flare=.004); t = T['cuffb'] = cloth(384, 128, '#223f8a', 3, .25, '#101f56'); [t.band(v, v + .05, '#c9d2e8', z=.004) for v in (.12, .42, .72)]; [stamp(t, u, .30, .022, 'dot', GOLD, .33, metal=.8) for u in np.arange(.05, 1, .125)]; cuff(c, 'cuffb', .335, .432, .020); arms(c, .30); c.both(grid(hem(b.sleeve(.40, .455, .012, 8, F=lambda V, U: np.sin(U * TAU * 9), amp=.003), .003, .02), 'white', b.ARM[3:]))
    t = T['coat'] = cloth(768, 640, bl, 6, .30, '#101f56'); t.fold(np.sin(t.U * TAU * 5 + .6) * t.V, .30, '#101f56', .003); [stamp(t, u, .85, s, k_, '#e4eaf6', 1.05, rot=r_) for u, s, k_, r_ in ((.14, .038, 'moon', 0), (.36, .052, 'anchor', .1), (.60, .034, 'moon', 0), (.80, .052, 'anchor', -.1), (.93, .026, 'moon', 0))]; wave(t, .93, '#8fa2cc', 40, -.012, .003)
    [t.mix(1 - smooth(.004, .007, np.abs(q_ - w_)), '#b9a878', metal=.4, z=.004) for q_, w_ in ((t.U, .035), (1 - t.U, .035), (1 - t.V, .035))]; t.band(-.1, .012, '#8f96a8', axis='u', z=.004); t.band(.988, 1.1, '#8f96a8', axis='u', z=.004); T['line'] = cloth(256, 256, '#a5302a', 6, .4, '#3c0c10'); coat(c, 'coat', 1.045, .47, .39, .375, 14, 44, 1, 6, 'coat', 'line', waves=5, amp=.016, edge='gold')
    leather(c, 'belt', '#5a3622', 384, 64); belt(c, 'belt', 1.045, .032, .018, 'gold'); belt(c, 'belt', 1.010, .020, .022, None, tilt=-.14)
    leggings(c, '#f0e6d0', shade='#a89a90', z1=.40, seed=5); boots(c, '#4a2e24', .560, foot='#3c241c', off=.007, flare=.004, sole='#241612', painter=lambda t: (stamp(t, .75, .80, .05, 'dot', GOLD, 1.7, metal=.8), t.band(.785, .80, '#2c1a14', z=.006)))
    # tricorn with braid and a plume
    hc = b.hc + np.array([0, .010, .090]) * b.hs; T['hat'] = t = cloth(512, 256, '#2a4fa6', 7, .25, '#101f56', rough=.75); t.band(.955, 1.1, '#c9d2e8', z=.005); T['hatc'] = cloth(256, 128, '#274a9e', 7, .25, '#101f56'); a = np.linspace(0, TAU, 73)[None]; v = np.linspace(0, 1, 14)[:, None]; tri = (.5 + .5 * np.cos(3 * (a + np.pi / 6 * 0 + np.pi / 2 * 0) + np.pi)); fr = -np.cos(a); sd = np.sin(a)
    rad = lerp(.120 * b.hs, .172 * b.hs + .042 * np.cos(3 * a) , v ** .9); lift = (.078 * (1 - (.5 + .5 * np.cos(3 * a)) ** .8)) * v ** 1.4 - .012 * v * (.5 + .5 * np.cos(3 * a)); P = hc + np.stack([sd * rad, fr * rad * 1.02, lift + 0 * a], -1); P[:, -1] = P[:, 0]; c.add(shell(P, .005, 'hat', ['head'], hc + [0, 0, -.5]), grid(tube(P[-1], .0045, 7, (0, 0, 1), cap=False), 'gold', ['head']))
    th = np.linspace(0, 1, 12)[:, None]; R_ = .123 * b.hs * np.cos(th * np.pi / 2) ** .55; Q = hc + np.stack([sd * R_, fr * R_ * 1.03, .108 * np.sin(th * np.pi / 2) - .004 + 0 * a], -1); c.add(grid(Q, 'hatc', ['head'], center=hc)); o = hc + np.array([.104, -.045, .036]) * b.hs; T['plume'] = t = hair_tile('#a8b4d0', '#f4f7ff', '#ffffff', 96, 192); T['plume'].r[:] = .85
    q = np.linspace(0, 1, 18)[:, None]; sp_ = o + np.array([.055, .11, 0]) * q + np.array([.030, -.02, .125]) * np.sin(q * 2.5) * .9; c.add([lock(sp_[i] + np.array([s * .7, .25, .15]) * np.linspace(0, 1, 6)[:, None] * .036 * np.sin(np.pi * min(i / 17 * .85 + .12, 1)) + np.array([0, .4, -.2]) * np.linspace(0, 1, 6)[:, None] ** 2 * .02, .0085, .0025, lambda x: np.broadcast_to([.3, -.8, .5], x.shape), 'plume', ['head'], root=.8) for i in range(1, 18) for s in (1, -1)], grid(tube(sp_, .0026, 6), 'white', ['head'])); c.add(ball(o, .013, 'gold', ['head'], 8)); return c.done()


CAST = dict(frost=frost, flame=flame, aqua=aqua, storm=storm, sage=sage, ranger=ranger, baker=baker, smith=smith, captain=captain)
