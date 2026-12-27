# python people.py <who> <folder> [only,these] : builds one person, moves them, draws every frame. people: hero spear bow raider rbow goblin orc captain
from body import *
WHO, OUT = sys.argv[1], sys.argv[2]; ONLY = sys.argv[3].split(',') if len(sys.argv) > 3 else None; os.makedirs(f'{OUT}/{WHO}', exist_ok=True); bpy.ops.wm.read_factory_settings(use_empty=True)
m = 'macrodetails/'; u = m + 'universal-male-young-'; ears = [(f'ears/{s}-ear-{t}', v) for s in 'lr' for t, v in (('shape-pointed', 1), ('scale-incr', 1), ('wing-incr', 1), ('scale-vert-incr', .6))]
SOLDIER = [(m + 'caucasian-male-young', 1.), (u + 'averagemuscle-averageweight', 1.)]
BODY = dict(hero=[(m + 'caucasian-male-young', 1.), (u + 'averagemuscle-averageweight', .8), (u + 'averagemuscle-minweight', .2)], spear=SOLDIER, bow=SOLDIER, raider=[(m + 'caucasian-male-young', 1.), (u + 'maxmuscle-averageweight', .7), (u + 'averagemuscle-averageweight', .3)], rbow=SOLDIER,
            goblin=[(m + 'caucasian-male-old', 1.), (m + 'universal-male-old-minmuscle-minweight', .5), (u + 'averagemuscle-minweight', .5), ('nose/nose-scale-depth-incr', 1), ('nose/nose-hump-incr', 1), ('nose/nose-point-down', 1), ('chin/chin-triangle', 1)] + ears,
            orc=[(m + 'african-male-young', 1.), (u + 'maxmuscle-averageweight', 1.2), ('chin/chin-prognathism-incr', 1), ('chin/chin-width-incr', 1), ('chin/chin-prominent-incr', .8), ('nose/nose-nostrils-width-incr', 1), ('nose/nose-point-up', 1)] + ears, captain=[(m + 'caucasian-male-young', 1.), (u + 'maxmuscle-averageweight', 1.)])[WHO]
p = Person(BODY)
if WHO == 'goblin': p.grow('head', 1.22); setV(p.body, p.P)
if WHO == 'orc': p.grow('head', 1.06); setV(p.body, p.P)
P, z = p.P, p.P[:, 2]; at = p.at; low = z.min(); torso = (p.Hd < .3) & (p.Ha < .3); BLUE, RED = '#2d3f5c', '#6b211c'; p.fist = 'R'; p.axis = {}
def legs(c, boot='#2a1c13'): p.shell((p.Ul + p.Ft > .02) & (p.Hd + p.Ha < .1), .012, c, 'cloth', .006); p.shell((p.Ft > .02) | ((p.Lg > .5) & (z < low + .40)), .024, boot, 'leather', .004); p.shell((p.Ft > .3) & (z < low + .03), .03, '#17100b', 'leather')
def belt(c='#2a1a10', r=.2, dz=.0): w = at('spine05'); p.tube([w + [math.cos(a) * r, math.sin(a) * r * .8 - .005, .035 + dz] for a in np.linspace(0, 6.283, 17)], .02, c, 'leather', 'spine05', 6, 1); p.box((.05, .02, .055), w + [.0, -r * .8 - .02, .035 + dz], (0, 0, 0), '#9a7a3c', 'metal', 'spine05')
def coat(c, L=.62, sleeves=1, tear=.1): p.shell(torso & (z > at('spine05')[2] - .1) & (p.Ul < .6) & ((p.Ar < .35) | (sleeves > 0)), .024, c, 'cloth', .008); p.cloth('skirt', c, L, tear, 18, 9, .05, r=.185)
def mail(c='#6a7076', arms=.3): p.shell((p.Hd < .2) & (p.Ha < .1) & (p.Ul < .3) & (p.La < arms), .034, c, 'mail', .003, 6)
def shoulder(c, k=1.2, n=3, mat='steel'):
    for s, q in (('L', 1), ('R', -1)): v = un(p.end('upperarm01.' + s) - at('upperarm01.' + s)); p.cup(at('upperarm01.' + s) + [0, 0, .012], -v + np.array([q * .5, 0, .8]), k, 'upperarm01.' + s, c, n, mat)
hc = at('head'); HT = p.top - hc[2]
def cap(kind, c):
    M = lambda v: Vector((hc[0] + v.x, hc[1] + .008 + v.y * 1.16, hc[2] + v.z))
    if kind == 'kettle': p.lathe([(.225, .085), (.228, .092), (.17, .125), (.128, .135), (.124, .17), (.105, .22), (.06, .248), (0, .256)], c, 'steel', 'head', M, 28); p.shell((p.Hd > .1) & (z < hc[2] + .10) & ~((P[:, 1] < hc[1] - .055) & (z > hc[2] - .03)) & (p.Nk + p.Hd > .3), .016, '#5c6166', 'mail', .003)
    if kind == 'nasal': p.lathe([(.126, .06), (.130, .07), (.126, .13), (.10, .21), (.05, .262), (0, .285)], c, 'steel', 'head', M, 24); p.box((.018, .014, .09), hc + [0, -.142, .045], (.1, 0, 0), c, 'steel', 'head'); p.shell((p.Hd > .1) & (z < hc[2] + .08) & ~((P[:, 1] < hc[1] - .055) & (z > hc[2] - .03)) & (p.Nk + p.Hd > .3), .016, '#4c4f53', 'mail', .003)
    if kind == 'hood': p.shell((p.Hd + p.Nk > .4) & ~((P[:, 1] < hc[1] - .05) & (z > hc[2] - .05) & (z < hc[2] + .135)), .03, c, 'cloth', .008, 3); n = at('neck01'); p.tube([n + [math.cos(a) * .17, .01 + math.sin(a) * .135, -.01 + .02 * math.sin(a)] for a in np.linspace(0, 6.283, 15)], lambda t: .045 * (1 + .15 * math.sin(t * 31)), c, 'cloth', 'spine01', 8, 2)
def scarf(c): n = at('neck01'); [p.tube([n + [math.cos(a) * r, .008 + math.sin(a) * r * .84, dz + .03 * math.sin(a)] for a in np.linspace(0, 6.283, 15)], lambda t: k * (1 + .15 * math.sin(t * 31)), c, 'cloth', 'spine01', 8, 2) for r, dz, k in ((.125, .03, .04), (.15, -.015, .05))]
def shield(c, r=.36, mark='#d9c9a0', kind='round'):
    s = 'L'; b = 'lowerarm01.L'; o = (at('lowerarm01.L') * .35 + at('wrist.L') * .65); n = np.array([.8, -.6, 0]) if 0 else un(np.cross(at('wrist.L') - at('lowerarm01.L'), [0, 1, 0])) * [1, 1, 1]; n = n if n[0] > 0 else -n; a1 = un(at('wrist.L') - at('lowerarm01.L')); a2 = np.cross(n, a1); o = o + n * .07; M = lambda v: Vector(o + a1 * v.x + a2 * v.y + n * v.z)
    p.lathe([(r, -.01), (r, .012), (r * .93, .022), (r * .6, .045), (r * .25, .055), (0, .057)], c, 'wood', b, M, 28); p.lathe([(r * 1.02, -.016), (r * 1.03, .015), (r * .95, .026)], '#6b5b46', 'metal', b, M, 28); p.lathe([(.075, .05), (.07, .085), (.04, .11), (0, .118)], '#8a8f94', 'steel', b, M, 14)
    for i in range(4): a = i * math.pi / 2 + .785; q = [o + (a1 * math.cos(a) + a2 * math.sin(a)) * t + n * .052 for t in (.09, r * .55, r * .9)]; p.tube(q, .017, mark, 'wood', b, 4, 1)
    p.shield = (o, b)
def pole(L0, L1, c='#4a3626', r=.014): g = p.hand('R'); a, f = p.frame('R'); p.tube([g - a * L0, g, g + a * L1], r, c, 'wood', 'wrist.R', 6, 1); p.root = (g + a * (L1 - .3), 'wrist.R'); p.tip = (g + a * L1, 'wrist.R'); return g, a, f
def spearhead(g, a, f, L): fl = np.cross(a, f); pr = [(0, .0), (.02, .02), (.042, .09), (.0, .30)]; vs = [g + a * (L + v) + f * w + fl * q for v, w, q in [(0, .014, 0), (.08, .045, 0), (.32, 0, 0), (.08, -.045, 0), (0, -.014, 0), (.08, 0, .014), (.08, 0, -.014)]]; p.put(outw(mk('sh', vs, [(0, 1, 5), (1, 2, 5), (2, 3, 5), (3, 4, 5), (4, 0, 5), (1, 0, 6), (2, 1, 6), (3, 2, 6), (4, 3, 6), (0, 4, 6)], False)), '#b4bcc2', 'steel', 'wrist.R', 0); p.tip = (g + a * (L + .32), 'wrist.R')
def bowarm(c='#5a3d24'): g = p.hand('L'); a, f = p.frame('L'); p.tube([g + a * t + f * q for t, q in ((-.62, -.20), (-.42, -.02), (0, .03), (.42, -.02), (.62, -.20))], lambda t: .017 - .010 * abs(t * 2 - 1), c, 'wood', 'wrist.L', 6, 4); p.bow = [g + a * .62 - f * .2, g - a * .62 - f * .2]; p.axis['L'] = B(np.eye(3)) @ a; w = at('spine02'); p.lathe([(.055, -.25), (.065, .2), (.05, .2)], '#4a2f1c', 'leather', 'spine02', lambda v: Vector(w + np.array([-.08 + v.x + v.z * .35, .17 + v.y, .0 + v.z]))); [p.tube([w + [-.02 + .02 * i, .17, .2], w + [.02 + .025 * i, .17, .34]], .009, '#c9bfa6', 'wood', 'spine02', 4, 1) for i in range(-1, 2)]
D = '#17110d'
if WHO == 'hero':
    legs('#26211f'); coat('#4a3b30', .66, 1, .12); mail('#747b82', .25); p.shell((p.La > .7) & (p.Ha < .2), .032, '#3a2616', 'leather', .002); shoulder('#8b9197', 1.12, 2); p.face('#b88a70', '#2a1c14'); p.hair('#231812', .04, 620); scarf('#46506a'); belt(); p.cloth('cape', '#39435a', 1.08, .16, 15, 13, .05); p.blade(.90, .030); p.lathe([(0, -.13), (.045, -.125), (.058, -.06), (.04, 0)], '#4a2e1a', 'leather', 'spine05', lambda v: Vector(at('spine05') + np.array([-.21, -.03, -.02]) + np.array(v)))
if WHO in ('spear', 'bow'):
    legs('#3a332c'); coat(BLUE, .58, 0 if WHO == 'spear' else 1); mail('#6f757b', .5) if WHO == 'spear' else p.shell(torso & (p.Ar < .3) & (p.Ul < .3), .036, '#5b4630', 'leather', .006, 5); p.shell(torso & (p.Ar < .12) & (p.Ul < .3) & (z > at('spine05')[2] - .06), .044, BLUE, 'cloth', .006, 6); p.face('#b98a6c', '#5a3a22'); belt()
    if WHO == 'spear': cap('kettle', '#9aa1a6'); g, a, f = pole(.95, 1.05, '#8a6a48', .021); spearhead(g, a, f, 1.0); shield(BLUE)
    else: cap('hood', '#26354d'); p.fist = 'L'; bowarm()
if WHO in ('raider', 'rbow'):
    legs('#2a2422'); coat('#4a2a22', .55, 1, .2); p.shell(torso & (p.Ar < .12) & (p.Ul < .3) & (z > at('spine05')[2] - .06), .04, RED, 'cloth', .008, 5); p.shell((p.La > .7) & (p.Ha < .2), .03, '#2b1b12', 'leather', .003); p.face('#a87c60', '#1c120c'); belt()
    if WHO == 'raider':
        mail('#54575a', .2); cap('nasal', '#7b8084'); shoulder('#5b4a40', 1.1, 2, 'rust'); shield(RED, .34, '#1c1412'); g, a, f = pole(.3, .52, '#3a281a', .017); fl = np.cross(a, f); pr = [(.0, .34), (.10, .33), (.20, .24), (.235, .38), (.20, .53), (.10, .46), (0, .48)]; n = len(pr); vs = [g + f * u_ + a * v + fl * q * (.014 if u_ < .12 else .002) for q in (1, -1) for u_, v in pr]; p.put(outw(mk('ax', vs, [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)], False)), '#9ea5aa', 'steel', 'wrist.R', 0); p.tip = (g + a * .45 + f * .2, 'wrist.R')
    else: cap('hood', '#5a2420'); p.fist = 'L'; bowarm('#3a2418')
if WHO == 'goblin':
    p.bare = np.ones(len(P), bool); p.face('#95a052', None, '#ffd23a'); p.shell((p.Ul > .3) & (p.Lg < .4), .02, '#5b4430', 'cloth', .01); p.shell(torso & (p.Ar < .3) & (z > at('spine04')[2]) & (p.Ul < .1), .022, '#6d4a2c', 'leather', .01); p.cloth('skirt', '#7a5638', .30, .3, 16, 6, .05, r=.165); belt('#22160e', .175); p.shell((p.La > .7) & (p.Ha < .2), .016, '#3d2a1c', 'leather', .006); p.shell((p.Lg > .7) & (p.Ft < .3), .016, '#4b3a28', 'cloth', .01); p.blade(.50, .036, c='#a39a86', hil='#4a3420', guard=.05); shoulder('#5b4a3a', .9, 1, 'rust'); p.lathe([(.125, .10), (.13, .11), (.12, .16), (.08, .22), (0, .245)], '#6b5a48', 'rust', 'head', lambda v: Vector((hc[0] + v.x, hc[1] + .01 + v.y * 1.14, hc[2] + v.z)), 16)
if WHO == 'orc':
    p.bare = np.ones(len(P), bool); p.face('#74805c', None, '#ffb52a'); p.shell((p.Ul > .2) & (p.Lg < .5), .02, '#33261c', 'cloth', .01); p.shell(torso & (p.Ar < .3) & (z > at('spine04')[2] - .04) & (p.Ul < .1), .03, '#3b2a1e', 'leather', .01); mail('#5d5a54', .02); p.cloth('skirt', '#4a3020', .46, .3, 18, 7, .05, r=.22); belt('#1c120b', .225); shoulder('#5d5148', 1.55, 3, 'rust'); p.shell((p.La > .6) & (p.Ha < .2), .03, '#3b332c', 'rust', .004); p.shell((p.Lg > .6) & (p.Ft < .4), .026, '#3d2c1f', 'leather', .008); p.hair('#120d0a', .10, 300, (.1, .2), .9, .012)
    for q in (-1, 1): e = hc + [q * .034, -.128, -.045]; p.tube([e, e + [q * .008, -.022, .03], e + [q * .012, -.02, .075]], lambda t: .013 * (1 - t) + .002, '#d8ccaa', 'bone', 'head', 6, 2)
    g, a, f = pole(.42, .95, '#3a291c', .022); fl = np.cross(a, f)
    for sg, kk in ((1, 1.3), (-1, .75)): pr = [(.02, .62), (.10, .65), (.19, .54), (.235, .66), (.24, .74), (.225, .84), (.19, .96), (.10, .84), (.02, .86)]; n = len(pr); vs = [g + f * u_ * sg * kk + a * v + fl * q * (.018 if u_ < .12 else .002) for q in (1, -1) for u_, v in pr]; p.put(outw(mk('ax', vs, [tuple(range(n)), tuple(range(n, 2 * n))[::-1]] + [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)], False)), '#8d8a84', 'steel', 'wrist.R', 0)
    p.tip = (g + a * .85 + f * .28, 'wrist.R'); p.root = (g + a * .3, 'wrist.R')
if WHO == 'captain':
    legs('#1d1a19'); p.shell((p.Hd < .6) & (p.Ha < .3) & (p.Ul < .4), .024, '#565b60', 'mail', .003); coat('#6a1c18', .66, 0, .12); p.shell(torso & (p.Ar < .3) & (z > at('spine04')[2] - .02), .046, '#80868b', 'steel', 0, 12, .01); p.shell((p.Lg > .8) & (p.Ft < .3), .034, '#7b8186', 'steel', 0, 6, .009); p.shell(p.Ft > .02, .028, '#6b7075', 'steel', 0, 3); p.shell((p.La > .8) & (p.Ha < .25), .034, '#7b8186', 'steel', 0, 6); p.shell(p.Ha > .2, .013, '#54585c', 'steel', 0, 1); shoulder('#8b9196', 1.45, 4); p.face('#3a2a22')
    M = lambda v: Vector((hc[0] + v.x, hc[1] - .006 + v.y * 1.14 - (.02 if v.y < 0 else 0) * max(0, 1 - abs(v.x) / .12), hc[2] + v.z)); p.lathe([(.160, -.115), (.154, -.1), (.146, -.04), (.144, .03), (.146, .10), (.143, .115), (.134, .2), (.116, .232), (.05, .246), (0, .248)], '#767c81', 'steel', 'head', M, 40); fr = lambda a, z_, o: np.array([hc[0] + math.sin(a) * (.146 + o), hc[1] - .006 - (math.cos(a) * (.146 + o)) * 1.14 - .02 * max(0, 1 - abs(math.sin(a) * .146) / .12), hc[2] + z_])
    def patch(a0, a1, z0, z1, c, mat, o, n=8): vs = [fr(a0 + (a1 - a0) * i / n, q, o) for q in (z0, z1) for i in range(n + 1)]; p.put(outw(mk('p', vs, [(i, i + 1, n + 2 + i, n + 1 + i) for i in range(n)])), c, mat, 'head', 0)
    patch(-1.0, 1.0, .045, .098, '#b08a3c', 'metal', .004, 16); patch(-.10, .10, -.10, .21, '#b08a3c', 'metal', .006, 4); [patch(s * .15, s * .85, .060, .084, '#ff5a1e', 'glow', .012, 8) for s in (-1, 1)]
    for i in range(11): a = i / 11 * 6.283 + .1; b = np.array(M(Vector((math.cos(a) * .138, math.sin(a) * .138, .17)))); t = np.array(M(Vector((math.cos(a) * (.17 + .02 * (i % 3)), math.sin(a) * (.17 + .02 * (i % 3)), .285 + .05 * p.rs.random())))); p.tube([b, (b + t) / 2, t], lambda t: .010 * (1 - t) ** .6 + .001, '#8a6a34', 'metal', 'head', 6, 1)
    belt('#1a100a', .225); p.cloth('cape', '#8c1f1a', 1.12, .24, 17, 13, .07, arc=2.4); p.blade(1.22, .052, c='#9aa2a8', hil='#8a6a34', guard=.17, two=.12)
if WHO not in ('bow', 'rbow'): p.axis['R'] = B(np.eye(3)) @ p.frame('R')[0]
elif 'L' in p.axis: pass
# ---------------- how they move. arms are (out, up, forward); feet are (forward, up, toes up)
N = lambda **k: k; HV = WHO in ('orc', 'captain'); SP = WHO == 'spear'; AR = WHO in ('bow', 'rbow'); GB = WHO == 'goblin'; SH = WHO in ('spear', 'raider')
base = dict(hip=(0, -.05), pitch=0, lean=8, tw=-14, hd=-4, aR=((.25, -.92, -.1), (.12, -.45, .88)), aL=((.25, -.9, .15), (-.1, -.35, .92)), fL=(.22, 0, 0), fR=(-.24, .0, 0), grip=dict(R=(-.1, .62, .78)))
if WHO == 'hero': base.update(aR=((.3, -.86, -.28), (.1, -.5, .8)), grip=dict(R=(-.12, .35, .93)))
if SH: base.update(tw=-22, aL=((.35, -.62, .6), (-.35, .25, .8)))
if SP: base.update(aR=((.3, -.85, -.35), (.1, -.25, .95)), grip=dict(R=(-.04, .10, 1.)))
if AR: base.update(tw=-10, aL=((.2, -.85, .35), (0, -.3, .95)), aR=((.25, -.95, 0), (0, -.6, .7)), grip=dict(L=(0, .95, .3)))
if GB: base.update(hip=(0, -.16), lean=30, hd=-26, fL=(.26, 0, 0), fR=(-.24, 0, 0), aR=((.5, -.6, -.3), (.1, -.1, .95)), aL=((.5, -.6, .4), (0, -.1, .95)), jaw=16)
if WHO == 'orc': base.update(hip=(0, -.09), lean=18, hd=-14, aR=((.45, -.85, .0), (.1, -.25, .95)), grip=dict(R=(-.1, .85, .5)), jaw=12)
if WHO == 'captain': base.update(lean=5, hd=0, aR=((.35, -.9, -.15), (.05, -.5, .85)), grip=dict(R=(-.1, -.35, .93)))
def K(**k): q = {**base, **k}; q['grip'] = {**base.get('grip', {}), **k.get('grip', {})} if not AR else {**base['grip'], **k.get('grip', {})}; return q
def mixp(a, b, t):
    f = lambda x, y: {k: f(x.get(k, y.get(k)), y.get(k, x.get(k))) for k in {**x, **y}} if isinstance(x, dict) else tuple(f(i, j) for i, j in zip(x, y)) if isinstance(x, (tuple, list)) else x + (y - x) * t if isinstance(x, (int, float)) and not isinstance(x, bool) else x
    return f({'jaw': 0, 'wide': 0, 'hy': 0, **a}, {'jaw': 0, 'wide': 0, 'hy': 0, **b})
def seq(keys, n): # keys: [(time 0..1, pose, easing)]
    o = []
    for i in range(n):
        t = i / max(1, n - 1); j = max(0, max((k for k in range(len(keys)) if keys[k][0] <= t + 1e-6), default=0)); j = min(j, len(keys) - 2) if len(keys) > 1 else 0
        if len(keys) == 1: o.append(keys[0][1]); continue
        a, b = keys[j], keys[j + 1]; q = min(1, (t - a[0]) / (b[0] - a[0])); q = q ** 2 if len(b) > 2 and b[2] == 'in' else 1 - (1 - q) ** 2 if len(b) > 2 and b[2] == 'out' else smooth01(q); o.append(mixp(a[1], b[1], q))
    return o
STRIDE = {}
def gait(n, step, lift, bob, lean, arm, run):
    o = []; STRIDE['run' if run else 'walk'] = 2 * step / (.42 if run else .6)
    for i in range(n):
        a = i / n * 2 * math.pi; q = {}
        for k, s in (('L', 0), ('R', math.pi)):
            b = (a + s) % (2 * math.pi); st = .42 if run else .6; u_ = b / (2 * math.pi)
            if u_ < st: v = u_ / st; f = step * (1 - 2 * v); q['f' + k] = (f, .0 + (.07 * max(0, v - .7) / .3), (14 * (1 - v * 4) if v < .25 else -38 * max(0, v - .62) / .38))
            else: v = (u_ - st) / (1 - st); f = -step + 2 * step * smooth01(v); q['f' + k] = (f, lift * math.sin(v * math.pi) ** .8 + .07 * (1 - v) + (.10 * math.sin(v * math.pi) if run else 0), -46 * (1 - v) ** 1.2 + 16 * v)
        w = math.cos(a); q.update(hip=(0, base['hip'][1] - .02 + bob * math.cos(2 * a + (2.6 if run else .6))), lean=lean, tw=base['tw'] * .4 - w * (12 if run else 6))
        if arm: s_ = arm; q['aL'] = ((.22, -.85, .1 - w * .7 * s_), (-.05, -.35 - .2 * w, .85)) if not SH else base['aL']; 
        if WHO == 'hero': q['aR'] = ((.28, -.85, -.25 + w * .45 * s_), (.05, -.55 + .2 * w, .75)); q['grip'] = dict(R=(-.12, -.12 + .15 * w, -.95) if run else (-.12, .1, .95))
        elif not (SP or HV or AR): q['aR'] = ((.28, -.85, -.1 + w * .5 * s_), (.05, -.2, .9))
        o.append(K(**q))
    return o
A = {} # name: [frames, loop, frames a second, wind]
back = dict(aR=((.45, .35, -.8), (.0, .55, -.75)))
if WHO == 'hero':
    A['idle'] = [seq([(0, K()), (.5, K(hip=(0, -.066), lean=10, aR=((.3, -.86, -.25), (.1, -.52, .8)))), (1, K())], 7)[:6], 1, 6, 1.0]
    A['run'] = [gait(10, .46, .26, .035, 20, 1, 1), 1, 16, 2.9]
    A['jump'] = [seq([(0, K(hip=(0, -.05), lean=10, fL=(.12, .10, -20), fR=(-.22, .02, -50), aL=((.3, .1, .9), (0, .6, .8)))), (1, K(hip=(0, 0), lean=4, fL=(.22, .42, -10), fR=(-.16, .22, -50), rel=1, aL=((.6, -.1, .7), (0, .3, .9))))], 3), 0, 12, 1.5]
    A['fall'] = [seq([(0, K(hip=(0, 0), lean=4, fL=(.24, .30, -12), fR=(-.14, .14, -40), aL=((.8, .15, .3), (.3, .5, .6)))), (1, K(hip=(0, 0), lean=10, fL=(.2, .18, 0), fR=(-.2, .1, -30), aL=((.9, .35, .1), (.4, .7, .3)), aR=((.7, .0, -.6), (.2, -.2, .5))))], 3), 0, 12, 0]
    A['land'] = [seq([(0, K(hip=(0, -.30), lean=30, hd=-20)), (1, K(hip=(0, -.10), lean=12))], 2), 0, 14, 0]
    w1 = K(hip=(-.08, -.06), lean=0, tw=-52, **back, grip=dict(R=(-.1, .72, -.68)), aL=((.3, -.5, .8), (0, .0, 1)), fL=(.24, 0, 0), fR=(-.30, 0, 0)); h1 = K(hip=(.16, -.14), lean=24, tw=38, aR=((.1, -.35, .95), (-.1, -.35, .95)), grip=dict(R=(.2, -.35, .9)), aL=((.5, -.7, -.5), (.2, -.6, -.5)), fL=(.48, 0, 0), fR=(-.34, .03, -30)); e1 = K(hip=(.16, -.13), lean=24, tw=52, aR=((-.25, -.72, .65), (-.6, -.55, .4)), grip=dict(R=(.8, -.5, -.1)), aL=((.5, -.7, -.5), (.2, -.6, -.5)), fL=(.48, 0, 0), fR=(-.32, .03, -30))
    A['cut1'] = [seq([(0, w1), (.35, w1), (.6, h1, 'in'), (1, e1, 'out')], 7), 0, 0, 2]
    h2 = K(hip=(.2, -.10), lean=14, tw=-6, aR=((.5, .05, .85), (.1, .1, 1)), grip=dict(R=(-.3, .25, .93)), aL=((.4, -.5, -.7), (.2, -.4, -.8)), fL=(.44, 0, 0), fR=(-.30, .03, -30)); e2 = K(hip=(.18, -.06), lean=2, tw=-46, aR=((.6, .65, -.1), (.2, .85, -.3)), grip=dict(R=(-.2, .7, -.7)), aL=((.3, -.4, .8), (0, -.2, .95)), fL=(.44, 0, 0), fR=(-.30, .02, -20))
    A['cut2'] = [seq([(0, e1), (.2, e1), (.5, h2, 'in'), (1, e2, 'out')], 6), 0, 0, 2]
    w3 = K(hip=(-.02, .0), lean=-10, tw=-20, aR=((.25, .9, -.3), (-.1, .8, -.6)), aL=((.25, .8, .0), (-.3, .8, -.4)), grip=dict(R=(0, .15, -1)), fL=(.30, .12, 10), fR=(-.26, 0, -10)); h3 = K(hip=(.26, -.26), lean=40, tw=8, hd=-24, aR=((.1, -.30, .95), (-.1, -.55, .85)), aL=((.1, -.35, .9), (-.35, -.5, .8)), grip=dict(R=(0, -.55, .85)), fL=(.60, 0, 0), fR=(-.36, .05, -44))
    A['cut3'] = [seq([(0, e2), (.35, w3), (.5, w3), (.58, mixp(w3, {**h3, 'grip': dict(R=(0, 1, .3))}, .4)), (.68, h3, 'in'), (1, K(**{**h3, 'hip': (.26, -.29), 'lean': 43}))], 8), 0, 0, 2]
    A['air'] = [seq([(0, K(hip=(0, 0), tw=-40, **back, grip=dict(R=(0, .8, -.6)), fL=(.24, .32, -20), fR=(-.1, .2, -40))), (.45, K(hip=(0, 0), lean=26, tw=30, aR=((.1, -.3, .95), (-.1, -.5, .9)), grip=dict(R=(.1, -.6, .8)), fL=(.2, .36, -20), fR=(-.24, .26, -50)), 'in'), (1, K(hip=(0, 0), lean=30, tw=46, aR=((-.2, -.8, .5), (-.5, -.7, .1)), grip=dict(R=(.5, -.8, -.4)), fL=(.2, .3, -20), fR=(-.24, .2, -50)))], 5), 0, 0, 1]
    A['roll'] = [[K(hip=(0, -.44), pitch=x, lean=62, hd=40, rel=1, fL=(.16, .02, -20), fR=(.02, .02, -30), aR=((.3, -.6, .7), (0, -.5, .8)), aL=((.3, -.6, .7), (-.2, -.5, .8)), grip=dict(R=(0, -.2, -1))) for x in (20, 80, 140, 200, 260, 320)] + [K(hip=(0, -.24), lean=30)], 0, 0, 1.5]
    for i, q in enumerate(A['roll'][0][:6]): c_, s_ = math.cos(math.radians(q['pitch'])), math.sin(math.radians(q['pitch'])); rr = lambda f, u_: (f * c_ - (u_) * -0 + (-u_) * -s_ * -1, u_ * c_ - f * s_ * -1 * -1); q['fL'], q['fR'] = [(d_[0] * c_ - d_[1] * s_, .52 - .0 + (-d_[1]) * c_ * 1 - d_[0] * s_ - .06, -40 + q['pitch'] * -1) for d_ in ((.20, .30), (.06, .34))]
    A['guard'] = [[K(hip=(-.04, -.12), lean=10, tw=-6, aR=((.5, -.1, .8), (-.3, .45, .8)), aL=((.4, -.3, .8), (-.2, .4, .9)), grip=dict(R=(.35, .85, .1)), fL=(.3, 0, 0), fR=(-.3, 0, 0))], 0, 0, 0]
    A['hurt'] = [seq([(0, K(hip=(-.06, -.08), lean=-16, hd=-20, tw=-20, aL=((.8, -.2, -.3), (.3, .3, .5)), aR=((.8, -.3, -.4), (.4, -.2, .4)))), (1, K(hip=(-.02, -.12), lean=18))], 3), 0, 0, 0]
    A['cheer'] = [seq([(0, K()), (1, K(hip=(0, -.02), lean=-4, aR=((.35, .9, .2), (.0, 1, .1)), grip=dict(R=(0, .98, .2)), aL=((.3, -.9, 0), (0, -.6, .6))))], 4), 0, 8, 1]
    A['order'] = [[K(hip=(.03, -.06), lean=10, tw=20, aR=((.2, .25, .95), (0, .2, 1)), grip=dict(R=(0, .15, 1)), aL=((.35, -.85, -.2), (.1, -.5, .4)))], 0, 0, 1]
else:
    n = 8; A['idle'] = [seq([(0, K()), (.5, K(hip=(0, base['hip'][1] - .015), lean=base['lean'] + 2)), (1, K())], 5)[:4], 1, 5, .8]; A['walk'] = [gait(8, .30 if not GB else .32, .13, .018, base['lean'] + 4, .7, 0), 1, 10, 1.6]
    if not HV: A['run'] = [gait(8, .38, .22, .03, base['lean'] + 12, 1, 1), 1, 15, 2.4]
    if SP:
        A['hit'] = [seq([(0, K()), (.4, K(hip=(-.10, -.10), tw=-48, lean=4, aR=((.35, -.45, -.85), (.05, .05, 1)))), (.6, K(hip=(.18, -.14), tw=18, lean=20, aR=((.15, -.3, .95), (0, -.02, 1)), fL=(.44, 0, 0), fR=(-.32, .03, -26)), 'in'), (1, K())], 7), 0, 0, 0]; A['wall'] = [[K(hip=(-.02, -.20), lean=14, tw=-26, aL=((.2, -.35, .9), (-.5, .35, .75)), fL=(.34, 0, 0), fR=(-.34, 0, 0), aR=((.35, -.5, -.6), (.05, .35, .9)))], 0, 0, 0]
    elif AR:
        dr = K(tw=-78, hy=60, lean=2, aL=((.95, .02, .25), (.95, .05, .2)), aR=((.75, .05, -.5), (-.9, .12, .3)), grip=dict(L=(.0, 1, .05))); dr['aL'] = ((.2, .02, 1), (.05, .06, 1)); dr['aR'] = ((.9, .1, -.1), (-.75, .1, .65)); dr['tw'] = -60; no = {**dr, 'aR': ((.6, -.3, .5), (-.4, .2, .9))}; A['hit'] = [seq([(0, K()), (.25, no), (.6, dr), (.72, dr), (.76, {**dr, 'aR': ((.9, .2, -.5), (.3, .2, -.6))}), (1, K())], 8), 0, 0, 0]
    elif HV:
        hv = WHO == 'captain'; w = K(hip=(-.08, -.05), lean=-14, tw=-34, aR=((.35, .8, -.5), (-.1, .6, -.8)), aL=((.3, .7, .1), (-.4, .8, -.2)), grip=dict(R=(0, .1, -1)), jaw=30, fL=(.26, .05, 5)); h = K(hip=(.22, -.24), lean=42, tw=14, hd=-26, aR=((.1, -.35, .95), (-.1, -.6, .8)), aL=((.1, -.4, .9), (-.4, -.5, .8)), grip=dict(R=(0, -.5, .87)), fL=(.55, 0, 0), fR=(-.36, .04, -36), jaw=34); A['hit'] = [seq([(0, K()), (.4, w), (.52, w), (.60, mixp(w, {**h, 'grip': dict(R=(0, 1.6, .6))}, .5)), (.7, h, 'in'), (.85, h), (1, K(lean=22))], 10), 0, 0, 0]
        w = K(hip=(-.1, -.12), lean=6, tw=-70, aR=((.6, -.05, -.85), (.2, .1, -.95)), grip=dict(R=(-.3, .1, -.95)), fL=(.26, 0, 0), fR=(-.32, 0, 0)); h = K(hip=(.16, -.16), lean=20, tw=30, aR=((.3, -.1, 1), (-.1, -.1, 1)), grip=dict(R=(-.1, -.06, 1)), fL=(.44, 0, 0), fR=(-.34, .03, -30)); e = K(hip=(.16, -.16), lean=20, tw=68, aR=((-.4, -.2, .8), (-.8, -.1, .4)), grip=dict(R=(.9, .1, -.2)), fL=(.44, 0, 0), fR=(-.34, .03, -30)); A['sweep'] = [seq([(0, K()), (.4, w), (.52, w), (.68, h, 'in'), (.82, e, 'out'), (1, K())], 10), 0, 0, 0]
        A['leap'] = [seq([(0, K(hip=(0, -.34), lean=34)), (.35, K(hip=(0, 0), lean=-12, aR=((.3, .85, -.4), (-.1, .7, -.7)), aL=((.3, .8, 0), (-.4, .8, -.2)), grip=dict(R=(0, .1, -1)), fL=(.2, .4, -20), fR=(-.2, .25, -50))), (.6, K(hip=(0, 0), lean=-6, aR=((.3, .85, -.4), (-.1, .7, -.7)), aL=((.3, .8, 0), (-.4, .8, -.2)), grip=dict(R=(0, .1, -1)), fL=(.3, .3, 0), fR=(-.1, .3, -40))), (.68, mixp(w, {**h, 'grip': dict(R=(0, 1.6, .6)), 'hip': (0, 0), 'fL': (.3, .25, 0), 'fR': (-.1, .25, -40)}, .5)), (.77, h | dict(hip=(.1, -.34), lean=48, aR=((.1, -.5, .9), (-.1, -.8, .6)), grip=dict(R=(0, -.75, .65))), 'in'), (1, K(hip=(.05, -.3), lean=40))], 9), 0, 0, 0]
        A['call'] = [seq([(0, K()), (1, K(lean=-16, hd=-16, jaw=38, aR=((.5, .7, .2), (.1, .95, .1)), grip=dict(R=(0, 1, .1)), aL=((.7, -.5, -.1), (.3, .4, .5))))], 4), 0, 0, 0]
    else:
        w = K(hip=(-.06, base['hip'][1]), lean=base['lean'] - 14, tw=-46, aR=((.4, .6, -.65), (0, .7, -.7)), grip=dict(R=(0, .6, -.8))); h = K(hip=(.16, base['hip'][1] - .06), lean=base['lean'] + 14, tw=30, aR=((.1, -.35, .95), (-.1, -.5, .9)), grip=dict(R=(.1, -.45, .9)), fL=(.44, 0, 0), fR=(-.32, .03, -30)); A['hit'] = [seq([(0, K()), (.4, w), (.55, w), (.7, h, 'in'), (.85, h), (1, K())], 8), 0, 0, 0]
    if SH: A['block'] = [[K(hip=(-.05, -.14), lean=6, tw=-30, aL=((.2, -.1, .95), (-.5, .5, .7)))], 0, 0, 0]
    A['hurt'] = [seq([(0, K(hip=(-.06, base['hip'][1]), lean=base['lean'] - 26, hd=-14, tw=-24, aL=((.8, -.2, -.3), (.3, .2, .5)))), (1, K(lean=base['lean'] + 6))], 2), 0, 0, 0]
    A['cheer'] = [seq([(0, K()), (1, K(hip=(0, -.02), lean=-2, aR=((.35, .85, .2), (.0, 1, .1)), aL=((.5, .5, .4), (0, .9, .2)) if not SH else base['aL'], grip=dict(R=(0, .95, .3)) if not AR else {}))], 3), 0, 6, .5]
kn = K(hip=(-.12, -.42), lean=26, hd=20, tw=-10, fL=(.28, 0, 0), fR=(-.52, .06, -70), aR=((.3, -.9, .1), (.1, -.8, .5)), aL=((.3, -.9, .1), (0, -.7, .6)), grip=dict(R=(-.2, -.3, .9)) if not AR else {}); dn = K(hip=(-.30, -.78), pitch=-84, lean=-4, hd=-6, tw=-8, fL=(.62, .04, 50), fR=(.44, .02, 60), aR=((.8, -.1, .5), (.5, .2, .4)), aL=((.9, .1, .1), (.6, .5, .2)), grip=dict(R=(-.5, -.1, .85)) if not AR else {})
A['die'] = [seq([(0, K(hip=(-.05, -.08), lean=-14, hd=-20)), (.35, kn), (.5, kn), (1, dn, 'in')], 7), 0, 9, 0]
SC = dict(hero=1.04, spear=1.0, bow=.98, raider=1.03, rbow=.98, goblin=.80, orc=1.30, captain=1.22)[WHO]; p.scale = SC; PX = 42; W, H, FOOT = {'goblin': (120, 96, 16), 'orc': (224, 176, 30), 'captain': (232, 184, 30), 'spear': (200, 128, 20)}.get(WHO, (168, 140, 22)); SS = 3
ri, up = stage(PX * SS, W * SS, H * SS, FOOT * SS, spp=9); meta = {}; proj = lambda v: [round(float(np.dot(np.asarray(v) * SC, ri)) * PX, 1), round(float(-np.dot(np.asarray(v) * SC, up)) * PX, 1)]
for name, (fr_, loop, fps, wind) in A.items():
    if ONLY and name not in ONLY: continue
    warm = range(-len(fr_) * (2 if loop else 0) - (0 if loop else 8), len(fr_)); meta[name] = dict(n=len(fr_), loop=loop, fps=fps, stride=round(STRIDE.get(name, 0) * SC, 3), tip=[], root=[])
    for i in warm:
        q = fr_[i % len(fr_)] if loop else fr_[max(0, i)]; p.pose(q)
        if i == warm[0]:
            for c in p.cloths: c['G'] = np.stack([np.stack([p.move(v, b) for v, b in zip(c['pin'], c['bind'])]) + np.array([0, .10 * j / c['m'], -1]) * c['L'] * j for j in range(c['m'])]); c['Q'] = c['G'].copy()
        p.step(wind, .8 if wind else .2)
        if i < 0: continue
        p.show(); bpy.context.scene.render.filepath = f'{OUT}/{WHO}/{name}{i}.png'; bpy.ops.render.render(write_still=True)
        if hasattr(p, 'tip'): meta[name]['tip'].append(proj(p.move(*p.tip))); meta[name]['root'].append(proj(p.move(*p.root)))
        if AR: meta[name].setdefault('hand', []).append(proj(p.T[p.ix['wrist.R']])); meta[name].setdefault('bow', []).append([proj(p.move(b, 'wrist.L')) for b in p.bow])
json.dump(dict(w=W, h=H, foot=FOOT, anim=meta), open(f'{OUT}/{WHO}/meta{"" if not ONLY else "-part"}.json', 'w'))
