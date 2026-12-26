// People: a skeleton with real proportions, dressed in cloth, turned to any side, then brought down to pixels with Codixel (global P).
// Lengths are fractions of body height (Drillis & Contini). Body frame: x to the viewer's right when he faces us, y forward, z up. His right hand is at -x.
let SZ = 128, FX = 64, FY = 100; const roomy = () => { SZ = 224; FX = 112; FY = 168; }; // roomy: a wider sheet of paper, for a troll
const TALL = 62, Q = 4, RAD = Math.PI / 180, TILT = 33 * RAD, HEAD0 = 1.27, SHANK = .218, CT = Math.cos(TILT), ST = Math.sin(TILT);
const V = { add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(...a), norm: a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lerp: (a, b, t) => a.map((v, i) => v + (b[i] - v) * t) };
const rx = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0], p[1] * c + p[2] * s, p[2] * c - p[1] * s]; }; // + tips forward
const rz = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[1] * s, p[1] * c - p[0] * s, p[2]]; }; // + turns towards +x
const ry = (p, a) => { const c = Math.cos(a), s = Math.sin(a); return [p[0] * c + p[2] * s, p[1], p[2] * c - p[0] * s]; };

// ---------- movement ----------
// Joint angles over one stride, heel strike to heel strike, in degrees. Stance is the first 60%.
const GAIT = {
  hip: [[0, 30], [.1, 26], [.2, 17], [.3, 6], [.4, -4], [.5, -10], [.6, -5], [.7, 12], [.8, 26], [.9, 32]],
  knee: [[0, 4], [.08, 13], [.15, 17], [.25, 11], [.4, 4], [.5, 10], [.6, 36], [.68, 58], [.74, 62], [.82, 46], [.92, 13], [.97, 4]],
  ankle: [[0, 1], [.07, -7], [.2, 3], [.32, 7], [.45, 11], [.52, 5], [.6, -17], [.66, -13], [.76, 0], [.88, 3]],
};
function curve(k, t) { t -= Math.floor(t); const n = k.length; let i = n - 1; while (i > 0 && k[i][0] > t) i--; const g = j => { const w = Math.floor(j / n); return [k[(j % n + n) % n][0] + w, k[(j % n + n) % n][1]]; }, [t1, b] = g(i), [t2, c] = g(i + 1), a = g(i - 1)[1], d = g(i + 2)[1], u = (t - t1) / (t2 - t1); return .5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u); }
const STAND = { lean: 1, tip: 0, pelvis: 0, chest: 0, head: [0, 0], legs: [[2, 3, 1, 4], [4, 9, 4, 7]], drop: 0, sway: 0, hands: [[-.15, .035, .445], [.15, .03, .445]], aim: [-.05, .3, 1] };
const DO = {
  // breathing, weight on one leg
  idle: t => { const s = Math.sin(t * 6.283); return { ...STAND, lean: 1.5 + s * .5, chest: s * .8, head: [2 + s * 2, 3], sway: s * .15, hands: [[-.15, .035, .447 + s * .003], [.15, .03, .447 + s * .003]] }; },
  sit: t => ({ ...DO.idle(t), lean: 4, legs: [[84, 82, 0, 5], [78, 88, 0, 7]], hands: [[-.1, .2, .56], [.1, .2, .56]] }),
  stir: t => { const a = t * 6.283; return { ...STAND, lean: 16, chest: -8, head: [0, 16], legs: [[-6, 6, 4, 6], [14, 16, 2, 6]], hands: [[-.06 + Math.cos(a) * .035, .27 + Math.sin(a) * .035, .53], [.15, .05, .5]], aim: [.05, .3, -1] }; },
  sleep: t => ({ ...STAND, lean: 0, tip: -88, head: [18, 0], legs: [[6, 12, -30, 4], [2, 4, -30, 4]], hands: [[-.07, .1, .62], [.08, .1, .66]] }),
  hammer: t => { const p = DO.chop(t); return { ...p, lean: p.lean * .6 + 6, legs: SET, hands: [[p.hands[0][0], Math.min(p.hands[0][1], .25), Math.max(p.hands[0][2], .52)], [.1, .27, .5]] }; },
  walk: (t, g = {}) => { const k = g.stride || 1, bad = g.limp || 0; const L = t + .5, c = Math.cos(t * 6.283), leg = (p, i) => { const q = i ? 1 : 1 - bad; return [curve(GAIT.hip, p) * k * q, curve(GAIT.knee, p) * (k * .5 + .5) * (i ? 1 : 1 - bad * .75), curve(GAIT.ankle, p) * k * q, g.wide || 2]; }; // right heel lands at 0
    const arm = (p, s) => { const f = -Math.cos(p * 6.283) * 21 * k * (g.arms ?? 1) + 4, e = 16 + Math.max(0, f) * .9, a = f * RAD, b = (f + e) * RAD; return [s * (.145 - .012 * Math.max(0, f / 20)), Math.sin(a) * .186 + Math.sin(b) * .17, .8 - Math.cos(a) * .186 - Math.cos(b) * .17]; };
    return { ...STAND, lean: 3 + (g.stoop || 0) + bad * 5 * Math.max(0, Math.cos((t - .25) * 6.283)), pelvis: c * 5, chest: -c * 7, head: [0, 2 - (g.stoop || 0) * .4], legs: [leg(t, 0), leg(L, 1)], sway: Math.sin(t * 12.566) * .5 + .5, hands: [arm(t, -1), arm(L, 1)], swing: c }; },
};
// Actions as key poses. A blow starts in the legs and hips, then chest, then arm; the weapon arrives last and carries past.
const LUNGE = [[-20, 16, 8, 5], [32, 34, 2, 5]], SET = [[-12, 14, 6, 7], [18, 20, 2, 7]];
const KEYS = {
  chop: [[0, { lean: 5, pelvis: -10, chest: -14, head: [8, 4], legs: SET, hands: [[-.17, .12, .66], [.12, .16, .62]], aim: [-.1, .35, 1] }], [.34, { lean: -5, pelvis: -20, chest: -36, head: [22, 2], legs: [[-6, 22, 12, 6], [24, 22, -4, 6]], hands: [[-.2, -.03, .99], [.14, .2, .7]], aim: [.1, -.8, .55] }], [.44, { lean: 6, pelvis: 6, chest: -20, head: [8, 6], legs: LUNGE, hands: [[-.15, .14, 1.04], [.15, .1, .62]], aim: [0, -.2, 1] }], [.52, { lean: 20, pelvis: 16, chest: 22, head: [-14, 0], legs: LUNGE, hands: [[-.04, .36, .64], [.16, -.02, .56]], aim: [.05, 1, .05] }], [.64, { lean: 27, pelvis: 18, chest: 34, head: [-18, 2], legs: LUNGE, hands: [[.08, .27, .42], [.17, -.05, .56]], aim: [.35, .7, -.75] }], [1, null]],
  thrust: [[0, { lean: 6, pelvis: -26, chest: -34, head: [28, 2], legs: SET, hands: [[-.16, -.02, .56], [.0, .25, .6]], aim: [.05, 1, .12] }], [.32, { lean: 0, pelvis: -30, chest: -46, head: [36, 2], legs: [[-6, 24, 14, 7], [16, 20, 2, 7]], hands: [[-.17, -.14, .59], [-.01, .17, .62]], aim: [.05, 1, .1] }], [.48, { lean: 19, pelvis: -4, chest: -4, head: [4, -4], legs: LUNGE, hands: [[-.09, .22, .6], [.03, .44, .65]], aim: [.05, 1, .12] }], [.6, { lean: 20, pelvis: -4, chest: -4, head: [4, -4], legs: LUNGE, hands: [[-.09, .23, .6], [.03, .45, .65]], aim: [.05, 1, .12] }], [1, null]],
  brace: [[0, { lean: 17, pelvis: 8, chest: 10, head: [-8, 2], legs: [[-26, 14, 16, 6], [28, 44, 12, 6]], hands: [[-.17, .02, .72], [.03, .24, .9]], aim: [-.02, .5, 1] }], [.3, { lean: 9, pelvis: 8, chest: 14, head: [-8, 8], legs: [[-20, 24, 22, 6], [26, 48, 18, 6]], hands: [[-.18, -.02, .7], [.03, .17, .89]], aim: [-.02, .4, 1] }], [.55, { lean: 21, pelvis: 8, chest: 6, head: [-6, 0], legs: [[-28, 9, 12, 6], [30, 42, 10, 6]], hands: [[-.16, .05, .73], [.03, .28, .92]], aim: [-.02, .55, 1] }], [1, null]],
  hoe: [[0, { lean: 24, pelvis: 0, chest: -8, head: [0, 14], legs: SET, hands: [[-.08, .17, .56], [.03, .36, .48]], aim: [.05, .9, -.5] }], [.36, { lean: 3, pelvis: -6, chest: -14, head: [6, 12], legs: SET, hands: [[-.12, .12, .72], [.02, .27, .94]], aim: [.05, .35, 1] }], [.52, { lean: 32, pelvis: 6, chest: 0, head: [0, 10], legs: LUNGE, hands: [[-.08, .2, .54], [.03, .37, .42]], aim: [.05, .8, -.62] }], [.72, { lean: 29, pelvis: 0, chest: -6, head: [0, 12], legs: SET, hands: [[-.09, .1, .54], [.02, .27, .44]], aim: [.05, .8, -.62] }], [1, null]],
  // thrown on his back
  drop: [[0, { ...STAND, lean: -8, hands: [[-.2, .1, .6], [.18, .14, .66]] }], [.2, { lean: -20, chest: 14, head: [-8, -10], legs: [[6, 30, 0, 8], [32, 40, 4, 10]], hands: [[-.26, .14, .78], [.24, .2, .8]], aim: [-.6, .3, 1], tip: -14 }], [.55, { lean: -4, chest: 8, head: [0, 26], legs: [[40, 60, 0, 8], [58, 80, 4, 12]], hands: [[-.27, .08, .8], [.26, .12, .76]], aim: [-1, .3, .3], tip: -62 }], [.75, { lean: 0, chest: 6, head: [20, -4], legs: [[14, 30, -20, 10], [38, 66, -14, 14]], hands: [[-.3, 0, .82], [.27, .02, .66]], aim: [-1, 0, .3], tip: -88 }], [1, { lean: 0, chest: 6, head: [34, -4], legs: [[5, 12, -30, 10], [16, 44, -26, 14]], hands: [[-.3, -.02, .8], [.26, 0, .6]], aim: [-1, 0, .3], tip: -88 }]],
  // knees give first, then the body goes
  fall: [[0, { ...STAND, hands: [[-.17, .1, .55], [.17, .1, .55]] }], [.16, { lean: -13, chest: 22, head: [-14, -16], legs: [[-4, 12, 4, 5], [10, 22, 2, 8]], hands: [[-.24, .05, .66], [.2, .2, .7]], aim: [-.4, .3, 1], tip: 0 }], [.45, { lean: 14, chest: 14, head: [-8, 24], legs: [[-4, 74, -10, 7], [34, 96, 10, 9]], hands: [[-.17, .16, .5], [.1, .2, .58]], aim: [-.6, .6, .1], tip: 12 }], [.72, { lean: 10, chest: 6, head: [16, 6], legs: [[-6, 62, -26, 8], [10, 58, -20, 10]], hands: [[-.2, .24, .66], [.16, .26, .72]], aim: [-1, .4, -.1], tip: 62 }], [.86, { lean: 2, chest: 5, head: [42, -6], legs: [[-3, 20, -34, 9], [16, 42, -30, 14]], hands: [[-.25, .05, .84], [.2, .07, .6]], aim: [-1, 0, .3], tip: 88 }], [1, { lean: 1, chest: 5, head: [46, -4], legs: [[-3, 14, -38, 9], [14, 38, -34, 14]], hands: [[-.25, .04, .83], [.2, .06, .58]], aim: [-1, 0, .3], tip: 88 }]],
};
// Fighting stances and answers to a blow. roll leans the whole body to his left (+) or right from the feet.
const LOW = [[-16, 26, 10, 9], [24, 30, 6, 8]];
const HOLD = {
  axe: { lean: 9, pelvis: -14, chest: -20, head: [18, 2], legs: LOW, hands: [[-.17, .13, .72], [.09, .21, .66]], aim: [-.05, .4, 1] },
  spear: { lean: 9, pelvis: -24, chest: -32, head: [28, 2], legs: LOW, hands: [[-.17, 0, .58], [.0, .26, .64]], aim: [.05, 1, .2] },
  shield: { lean: 11, pelvis: -2, chest: -8, head: [8, 4], legs: LOW, hands: [[-.2, .03, .68], [.05, .24, .7]], aim: [-.05, .6, .8] },
};
const DRAW = { lean: 2, pelvis: -44, chest: -62, head: [56, 2], legs: [[-14, 10, 6, 12], [18, 12, 0, 10]], hands: [[-.12, .1, .85], [.04, .38, .85]], aim: [0, 1, 0] }, DRAWN = { ...DRAW, lean: -1, chest: -72, head: [64, 2], hands: [[-.14, -.05, .87], [.03, .41, .86]] };
const ANSWER = {
  back: { lean: -15, pelvis: -6, chest: -14, head: [10, 14], legs: [[-26, 34, 6, 7], [34, 14, 10, 6]], hands: [[-.17, .19, .66], [.1, .24, .72]], aim: [-.1, .6, .8] },
  side: { lean: 13, pelvis: -10, chest: -26, head: [24, 4], legs: [[-8, 46, 18, 16], [26, 44, 12, 18]], hands: [[-.17, .1, .62], [.12, .16, .72]], aim: [-.2, .5, .8] },
  parry: { lean: 1, pelvis: -8, chest: -12, head: [10, 8], legs: LOW, hands: [[-.13, .2, .9], [.13, .22, .84]], aim: [.95, .2, .22] },
  block: { lean: 14, pelvis: 6, chest: 6, head: [-4, 8], legs: [[-26, 26, 14, 8], [28, 46, 14, 8]], hands: [[-.19, 0, .64], [.03, .25, .88]], aim: [-.02, .5, 1] },
  hurt: { lean: -12, pelvis: 4, chest: 24, head: [-16, -14], legs: [[-10, 26, 6, 7], [18, 30, 2, 9]], hands: [[-.2, .08, .58], [.05, .17, .62]], aim: [-.5, .5, .4] },
  tired: { lean: 34, pelvis: 0, chest: -4, head: [4, -16], legs: [[-4, 26, 14, 8], [20, 34, 8, 8]], hands: [[-.12, .2, .47], [.11, .2, .47]], aim: [-.2, .5, -.7] },
  shove: { lean: 21, pelvis: 6, chest: 16, head: [-10, 0], legs: [[-22, 14, 10, 5], [34, 38, 4, 5]], hands: [[-.19, -.04, .62], [.02, .33, .78]], aim: [-.1, .5, .9] },
  dash: { lean: 34, pelvis: -10, chest: -20, head: [16, -14], legs: [[-34, 26, -10, 5], [48, 62, 6, 5]], hands: [[-.2, -.12, .6], [.12, .2, .62]], aim: [-.3, -.8, .3] },
  yield: { lean: 6, pelvis: 0, chest: 0, head: [0, 16], legs: [[-6, 88, -30, 6], [82, 90, 2, 8]], hands: [[-.2, .1, .98], [.2, .1, .98]], aim: [-.3, .5, .5] },
  leap: { lean: 16, pelvis: -14, chest: -30, head: [20, 6], legs: [[-32, 70, -20, 8], [58, 92, -10, 8]], hands: [[-.2, -.02, 1.02], [.17, .22, .78]], aim: [.1, -.7, .7] },
  cheer: { lean: -4, pelvis: 0, chest: -6, head: [6, -12], legs: [[-4, 6, 4, 9], [6, 9, 4, 9]], hands: [[-.21, .05, 1.1], [.2, .06, .56]], aim: [-.15, .15, 1] },
  // he goes down on a knee, and rises with it
  sink: { lean: 30, pelvis: 0, chest: 4, head: [0, 22], legs: [[-8, 88, -28, 6], [72, 92, 6, 8]], hands: [[-.13, .22, .46], [.09, .2, .52]], aim: [-.1, .7, -.5] },
  rise: { lean: -7, pelvis: 0, chest: 0, head: [0, -12], legs: [[-8, 16, 8, 14], [14, 18, 2, 14]], hands: [[-.25, .06, .55], [.25, .06, .55]], aim: [-.5, .5, -.4] },
  charge: { lean: 6, pelvis: 0, chest: 0, head: [0, -4], legs: [[-12, 34, 16, 14], [22, 38, 10, 14]], hands: [[-.22, .08, .52], [.22, .08, .52]], aim: [-.4, .7, -.3] },
};
const mixP = (a, b, t) => { if (typeof a === 'number') return a + (b - a) * t; if (Array.isArray(a)) return a.map((v, i) => mixP(v, b[i], t)); const o = {}; for (const k in a) o[k] = mixP(a[k], b[k] ?? a[k], t); return o; };
for (const [n, keys] of Object.entries(KEYS)) DO[n] = t => { t = n === 'fall' || n === 'drop' ? P.clamp(t) : t - Math.floor(t); let i = 0; while (i < keys.length - 2 && keys[i + 1][0] <= t) i++; const a = { ...STAND, ...keys[i][1] }, b = { ...STAND, ...(keys[i + 1][1] || keys[0][1]) }, u = (t - keys[i][0]) / (keys[i + 1][0] - keys[i][0]), fast = n !== 'brace' && i === (n === 'chop' ? 2 : 1); return mixP(a, b, fast ? u * u : u * u * (3 - 2 * u)); };

// ---------- the body as surfaces ----------
class Mesh {
  constructor() { this.t = []; this.id = 0; }
  // A tube through rings {p, u, v, a, b}: centre, two axes, two radii. fold deepens towards the last ring.
  tube(rings, col, o = {}) {
    const N = o.n || 16, id = ++this.id, W = [], nr = rings.length;
    rings.forEach((r, i) => { const row = []; for (let j = 0; j <= N; j++) { const a = (o.from ?? 0) + (j / N) * ((o.to ?? 6.28319) - (o.from ?? 0)), f = 1 + (r.f || 0) * (Math.sin(a * (o.k || 5) + (o.ph || 0)) + .4 * Math.sin(a * 11 + 1)), c = Math.cos(a) * r.a * f, s = Math.sin(a) * r.b * f; row.push(V.add(V.add(V.add(r.p, r.u, c), r.v, s), r.w || [0, 0, 1], (r.jag || 0) * Math.sin(a * 7 + i))); } W.push(row); });
    const nrm = W.map((row, i) => row.map((p, j) => { const A = V.sub(row[Math.min(N, j + 1)], row[Math.max(0, j - 1)]), B = V.sub(W[Math.min(nr - 1, i + 1)][j], W[Math.max(0, i - 1)][j]); let n = V.cross(A, B); if (V.len(n) < 1e-9) n = V.sub(p, rings[i].p); n = V.norm(n); return V.dot(n, V.sub(p, V.lerp(rings[Math.max(0, i - 1)].p, rings[Math.min(nr - 1, i + 1)].p, .5))) < 0 ? n.map(v => -v) : n; }));
    for (let i = 0; i < nr - 1; i++) for (let j = 0; j < N; j++) { const q = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => ({ p: W[a][b], n: nrm[a][b], s: j / N, r: a })), a = (o.from ?? 0) + (j + .5) / N * ((o.to ?? 6.28319) - (o.from ?? 0)); if (o.skip && o.skip(a, i)) continue; const c = typeof col === 'function' ? col(a, i, nr) : col; this.t.push({ q: [q[0], q[1], q[2]], c, id, o }, { q: [q[0], q[2], q[3]], c, id, o }); }
  }
  // Tube along points with radii.
  limb(pts, rad, col, o) { const rings = pts.map((p, i) => { const d = V.norm(V.sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)])), u = V.norm(V.cross(d, Math.abs(d[2]) > .9 ? [0, 1, 0] : [0, 0, 1])), v = V.cross(d, u), r = rad[i]; return { p, u, v, a: r, b: r, w: d }; }); this.tube(rings, col, { n: 10, ...o }); }
  ball(p, a, b, c, col, F = [[1, 0, 0], [0, 1, 0], [0, 0, 1]], o) { this.tube([-1, -.8, -.4, 0, .4, .8, 1].map(h => { const k = Math.sqrt(Math.max(.0004, 1 - h * h)); return { p: V.add(p, F[2], h * c), u: F[0], v: F[1], a: a * k, b: b * k }; }), col, { n: 12, ...o }); }
}
function reach(s, h, l1, l2, pole) { let d = V.sub(h, s), L = V.len(d); if (L > (l1 + l2) * .995) { h = V.add(s, d, (l1 + l2) * .995 / L); d = V.sub(h, s); L = V.len(d); } const n = V.norm(d), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), q = V.norm(V.add(pole, n, -V.dot(pole, n))); return [V.add(V.add(s, n, x), q, y), h]; }

const WOODC = [118, 92, 66], STEEL = [150, 154, 162], LEATHER = [66, 48, 38];
const TOOLS = { // d: along the shaft, e: the way the edge points
  spear(m, h, d) { m.limb([V.add(h, d, -.42), V.add(h, d, .62)], [.0095, .0085], WOODC); m.limb([.61, .66, .75].map(k => V.add(h, d, k)), [.008, .02, .002], STEEL); },
  fork(m, h, d, e) { m.limb([V.add(h, d, -.3), V.add(h, d, .55)], [.011, .0095], WOODC); for (const s of [-1, 1]) m.limb([V.add(h, d, .54), V.add(V.add(h, d, .62), e, s * .035), V.add(V.add(h, d, .82), e, s * .05)], [.009, .008, .003], [104, 82, 62]); },
  axe(m, h, d, e) { m.limb([V.add(h, d, -.1), V.add(h, d, .26)], [.011, .01], WOODC); const n = V.norm(V.cross(d, e)); m.tube([[-.03, .014, .013], [.015, .02, .012], [.05, .032, .009], [.085, .056, .003], [.09, .058, .001]].map(([x, r, th]) => ({ p: V.add(V.add(h, d, .22 - x * .2), e, x), u: d, v: n, a: r, b: th })), STEEL, { n: 8 }); },
  ladle(m, h, d) { m.limb([V.add(h, d, -.03), V.add(h, d, .2)], [.007, .006], WOODC); },
  hammer(m, h, d, e) { m.limb([V.add(h, d, -.05), V.add(h, d, .16)], [.01, .009], WOODC); m.limb([V.add(V.add(h, d, .17), e, -.035), V.add(V.add(h, d, .17), e, .04)], [.021, .021], STEEL); },
  knife(m, h, d, e) { m.limb([V.add(h, d, -.05), V.add(h, d, .04)], [.014, .013], LEATHER); const n = V.norm(V.cross(d, e)); m.tube([[.04, .02], [.13, .03], [.22, .024], [.29, .002]].map(([k, w]) => ({ p: V.add(V.add(h, d, k), e, k * .1), u: e, v: n, a: w, b: .006 })), [142, 130, 118], { n: 8 }); },
  cleaver(m, h, d, e) { m.limb([V.add(h, d, -.09), V.add(h, d, .1)], [.015, .014], LEATHER); const n = V.norm(V.cross(d, e)); m.tube([[.09, .02, 0], [.12, .042, .012], [.26, .056, .02], [.38, .062, .024], [.41, .034, .044], [.43, .003, .06]].map(([k, w, x]) => ({ p: V.add(V.add(h, d, k), e, x), u: e, v: n, a: w, b: .009 })), [128, 126, 130], { n: 8 }); },
  // the chief's axe: a long shaft, one broad bearded blade, an iron spike behind
  great(m, h, d, e) { m.limb([V.add(h, d, -.24), V.add(h, d, .47)], [.013, .012], [84, 62, 46]); for (const k of [.1, .16, .22]) m.limb([V.add(h, d, k), V.add(h, d, k + .025)], [.016, .016], LEATHER, { n: 6 }); const n = V.norm(V.cross(d, e)); m.tube([[-.02, .022, .014], [.02, .03, .014], [.07, .056, .011], [.125, .098, .005], [.14, .104, .001]].map(([x, r, th]) => ({ p: V.add(V.add(h, d, .39 - x * .3), e, x), u: d, v: n, a: r, b: th })), [138, 138, 144], { n: 8 }); m.limb([V.add(V.add(h, d, .39), e, -.01), V.add(V.add(h, d, .4), e, -.09)], [.014, .003], [112, 110, 114], { n: 6 }); },
  trunk(m, h, d) { const K = [-.1, .05, .22, .4, .52, .56], B = [92, 72, 54]; m.limb(K.map(k => V.add(h, d, k)), [.016, .02, .03, .046, .05, .02], (a, i) => i > 3 ? [150, 118, 80] : B, { n: 10, rough: .5 }); for (const [k, x, y] of [[.3, .07, .02], [.42, -.08, .03], [.47, .03, -.09]]) m.limb([V.add(h, d, k), V.add(V.add(h, d, k + .05), [x, y, 0])], [.016, .008], B, { n: 6 }); },
  club(m, h, d) { m.limb([-.06, .06, .18, .27, .3].map(k => V.add(h, d, k)), [.011, .013, .022, .026, .008], WOODC); },
  sickle(m, h, d, e) { m.limb([V.add(h, d, -.05), V.add(h, d, .08)], [.012, .012], WOODC); const c = V.add(V.add(h, d, .19), e, .06); m.limb(Array.from({ length: 11 }, (_, i) => { const a = 3.75 - i / 10 * 4.1; return V.add(V.add(c, e, Math.cos(a) * .1), d, Math.sin(a) * .12); }), Array.from({ length: 11 }, (_, i) => .013 - i * .0011), [186, 196, 206]); },
  sword(m, h, d, e) { const n = V.norm(V.cross(d, e)); m.limb([V.add(h, d, -.09), V.add(h, d, -.07)], [.016, .013], STEEL); m.limb([V.add(h, d, -.07), V.add(h, d, .05)], [.011, .011], LEATHER); m.limb([V.add(V.add(h, d, .06), e, -.075), V.add(V.add(h, d, .06), e, .075)], [.011, .011], [128, 112, 78]); m.tube([[.07, .021], [.3, .019], [.46, .015], [.54, .002]].map(([k, w]) => ({ p: V.add(h, d, k), u: e, v: n, a: w, b: .006 })), [186, 194, 206], { n: 8 }); },
  torch(m, h, d) { m.limb([V.add(h, d, -.1), V.add(h, d, .2)], [.012, .013], WOODC); m.limb([.17, .2, .27].map(k => V.add(h, d, k)), [.014, .022, .02], [70, 46, 36]); },
  staff(m, h, d) { m.limb([-.52, -.2, .1, .22].map((k, i) => V.add(V.add(h, d, k), [1, 0, 0], i === 2 ? .008 : 0)), [.01, .011, .011, .015], WOODC); },
  shovel(m, h, d, e) { m.limb([V.add(h, d, -.2), V.add(h, d, .46)], [.0105, .0095], WOODC); m.tube([[.43, .014], [.47, .044], [.56, .046], [.63, .026], [.65, .002]].map(([k, r]) => ({ p: V.add(h, d, k), u: V.norm(V.cross(d, e)), v: e, a: r, b: .008 })), STEEL, { n: 10 }); },
  hoe(m, h, d, e) { m.limb([V.add(h, d, -.2), V.add(h, d, .56)], [.0105, .0095], WOODC); const q = V.add(h, d, .56); m.tube([[0, .012], [.05, .03], [.1, .034], [.101, .001]].map(([x, r]) => ({ p: V.add(q, e, x), u: V.cross(d, e), v: d, a: r, b: .006 })), STEEL, { n: 8 }); },
  bow(m, h) { m.limb([-.36, -.3, -.14, 0, .14, .3, .36].map(z => [h[0], h[1] + .05 - Math.abs(z) ** 1.6 * .75, h[2] + z]), [.005, .008, .011, .012, .011, .008, .005], WOODC); m.limb([[h[0], h[1] - .096, h[2] - .36], [h[0], h[1] - .096, h[2] + .36]], [.0025, .0025], [170, 160, 140]); },
};
// where the working end begins and stops, along the shaft: what ki clings to
const EDGE = { spear: [.5, .75], fork: [.5, .82], axe: [.12, .3], sword: [.08, .54], sickle: [.05, .34], shovel: [.42, .65], hoe: [.45, .6], club: [.05, .3], knife: [.05, .28], cleaver: [.1, .42], trunk: [.2, .54], great: [.26, .5] };
function shieldOn(m, kind, at, n, col) {
  const up = Math.abs(n[2]) > .8 ? [0, 1, 0] : [0, 0, 1], u = V.norm(V.cross(up, n)), v = V.cross(n, u), c = V.add(at, n, .045);
  if (kind === 'round') { const board = a => col, R = .245; m.tube([[.0, .02], [.06, .018], [.16, .01], [R, 0], [R, -.012], [.0, -.012]].map(([r, z]) => ({ p: V.add(c, n, z), u, v, a: r + .0005, b: r + .0005 })), (a, i) => i === 3 ? P.mix(STEEL, [60, 50, 50], .5) : i >= 4 ? P.mix(col, [60, 44, 40], .3) : i === 2 ? col : P.mix(col, [40, 28, 26], .12), { n: 22, plank: [u, c, .055] }); m.ball(V.add(c, n, .02), .036, .036, .028, STEEL, [u, v, n]); }
  else { const w = .155, h = .34, q = [[-w, -h], [w, -h], [w, h], [-w, h]], sq = z => q; m.tube([[0, .0], [1, .0], [1, -.016], [0, -.016]].map(([k, z]) => ({ p: V.add(c, n, z), u, v, a: k * w * 1.42 + .0004, b: k * h * 1.42 + .0004 })), (a, i) => i === 2 ? P.mix(col, [60, 44, 40], .3) : col, { n: 4, from: Math.PI / 4, to: Math.PI / 4 + 6.28319, plank: [u, c, .07], bars: [v, c] }); }
}

// ---------- one person in one moment ----------
// look: cloth and colours. pose: from DO. yaw: 0 faces us, 90 to the right, 180 away.
// Clothes of about 1150 to 1290. body: 'wool' (tunic over a linen shirt), 'quilt' (padded coat, stitched in rows), 'mail' (rings). coat: a surcoat over it.
// head: coif (linen), mailcoif, hood, kettle (wide iron brim), helm (nose guard), cap. legs: wool hose, wraps up to the knee, low turned shoes.
const LINEN = [196, 184, 158], RINGS = [116, 118, 128];
function person(L, pose, yaw = 0, o = {}) {
  if (L.stoop && Math.abs(pose.tip || 0) < 20) pose = { ...pose, lean: pose.lean + L.stoop, head: [pose.head[0], pose.head[1] - L.stoop * .5] };
  const m = new Mesh(), W = (L.wide || 1) * 1.13, mailed = L.body === 'mail', quilted = L.body === 'quilt', F = (L.fat || 1) * (quilted ? 1.07 : mailed ? 1.04 : 1), under = mailed ? RINGS : L.tunic, s = L.coat || under, S1 = L.sleeve || under, TB = L.coat ? { rough: .2 } : mailed ? { mail: 1 } : quilted ? { quilt: 20, rough: .1 } : { rough: .24 }, TS = L.sleeve ? { rough: .2 } : mailed ? { mail: 1 } : quilted ? { quilt: 8 } : { rough: .22 }, Y = pose.lean * RAD, U = [1, 0, 0], FWD = [0, 1, 0], hipZ = .53;
  // spine: pelvis leans a third, chest all of it
  const hipP = p => rz(p, pose.pelvis * RAD), sp = (x, y, z) => { const k = P.clamp((z - hipZ) / .24), q = rx([x, y, z - hipZ], Y * (.35 + .65 * k)), a = (pose.pelvis + (pose.chest - pose.pelvis) * k) * RAD; return V.add(rz(q, a), [0, 0, hipZ]); };
  const axes = z => { const o0 = sp(0, 0, z), a = V.norm(V.sub(sp(.1, 0, z), o0)), b = V.norm(V.sub(sp(0, .1, z), o0)); return { p: o0, u: a, v: b, w: V.cross(a, b) }; }, ring = (z, a, b, y = 0, f = 0) => { const q = axes(z); return { ...q, p: V.add(q.p, q.v, y), a, b, f }; };
  // legs
  const legs = [-1, 1].map((sd, i) => { const [h, k, an, ab] = pose.legs[i], hip = V.add(hipP([sd * .05 * W, 0, 0]), [0, 0, hipZ - .01]), dir = (a, w) => hipP([Math.sin(ab * RAD) * sd * w, Math.sin(a * RAD), -Math.cos(a * RAD)]), kn = V.add(hip, dir(h, 1), SHANK), ank = V.add(kn, dir(h - k, .5), SHANK), fp = (h - k + an) * RAD, out = (5 + ab) * RAD * sd, f = hipP(rz([0, Math.cos(fp), Math.sin(fp)], out)), dn = hipP([0, Math.sin(fp), -Math.cos(fp)]); return { hip, kn, ank, f, dn }; });
  for (const [i, l] of legs.entries()) {
    const back = V.norm(V.sub(l.kn, V.lerp(l.hip, l.ank, .5))), th = t => V.lerp(l.hip, l.kn, t), sh = t => V.lerp(l.kn, l.ank, t);
    if (!L.gown) m.limb([th(0), th(.4), th(.85), V.add(l.kn, l.f, .004), V.add(sh(.12), l.f, -.002), V.add(sh(.32), l.f, -.009), sh(.7), sh(.96)], [.056, .053, .041, .038, .036, .04, .029, .025].map(r => r * F), L.hose || [92, 82, 72], { rough: .16 }); if (!L.gown && L.wraps) m.limb([sh(.1), sh(.32), sh(.6), sh(.88)].map((p, j) => V.add(p, l.f, j === 1 ? -.009 : j === 0 ? -.004 : 0)), [.0405, .0435, .0365, .03].map(r => r * F), L.wraps, { bands: 1.7 });
    const heel = V.add(V.add(l.ank, l.f, -.03), l.dn, .024), toe = V.add(V.add(l.ank, l.f, .095), l.dn, .028), bc = L.boot || [70, 54, 44];
    m.limb([sh(L.tall ? .55 : .84), sh(.92), V.add(l.ank, l.f, .002)], [L.tall ? .037 : .031, .029, .03], bc); m.limb([V.add(heel, l.f, -.012), heel, V.add(l.ank, l.f, .02), V.lerp(heel, toe, .62), toe, V.add(toe, l.f, .018)].map((p, j) => j === 2 ? V.add(p, l.dn, .016) : p), [.01, .026, .032, .027, .023, .009], bc);
  }
  // tunic: straight cloth over the body, only a little drawn in by the belt
  const Wk = L.loin ? 1.13 + (W - 1.13) * .4 : W, kz = L.loin ? .395 : L.gown ? .115 : L.coat ? .27 : quilted ? .36 : mailed ? .31 : L.hem || .315, sk = [], sw = pose.sway || 0;
  for (let i = 0; i <= 6; i++) { const t = i / 6, z = .585 - (.585 - kz) * t, at = l => { const T = P.clamp((l.hip[2] - z) / Math.max(.05, l.hip[2] - l.kn[2])), a = T < 1 ? V.lerp(l.hip, l.kn, T) : V.lerp(l.kn, l.ank, P.clamp((l.kn[2] - z) / Math.max(.05, l.kn[2] - l.ank[2]))); return a; }, a = at(legs[0]), b = at(legs[1]), top = axes(.585), q = P.clamp(t * 1.6), mid = V.lerp(a, b, .5), c = V.lerp(top.p, [mid[0], mid[1], z], q); c[2] = V.lerp(top.p, [0, 0, z], q)[2]; const dx = Math.abs(a[0] - b[0]) / 2, dy = Math.abs(a[1] - b[1]) / 2; sk.push({ p: V.add(c, FWD, -sw * .012 * t), u: V.norm(V.lerp(top.u, U, q)), v: V.norm(V.lerp(top.v, FWD, q)), a: (P.lerp(.092 * W / Wk, dx * (L.loin ? .8 : 1) + .066 + (L.gown ? .035 * t : .012), q)) * Wk * (F * .4 + .6), b: P.lerp(.07, dy * 1.02 + .07 + (L.gown ? .03 * t : .012), q) * F, f: quilted && !L.coat ? .008 + .015 * t : .016 + .1 * t, jag: i === 6 ? (L.torn || .4) * .012 : 0 }); }
  m.tube(sk, L.loin || s, { k: L.gown ? 9 : 7, ph: 1 + sw, n: 30, ...TB, slit: L.gown ? 0 : .5 });
  // what shows below the edge: the linen shirt, or the longer coat under a surcoat
  const low = sk[6], hemUp = d => ({ ...low, p: V.add(low.p, [0, 0, 1], d), a: low.a * .955, b: low.b * .955, f: .05 }); if (!L.gown && !L.loin) m.tube([hemUp(.03), hemUp(L.coat && !mailed ? -.02 : -.022)], L.coat ? under : LINEN, { k: 7, ph: 1.4 + sw, n: 26, ...(L.coat ? TS : { rough: .2 }) });
  if (L.trim) m.tube([{ ...sk[5], p: V.lerp(sk[5].p, low.p, .62), a: P.lerp(sk[5].a, low.a, .62) * 1.012, b: P.lerp(sk[5].b, low.b, .62) * 1.012 }, { ...low, a: low.a * 1.012, b: low.b * 1.012 }], L.trim, { k: L.gown ? 9 : 7, ph: 1 + sw, n: 30, rough: .15 });
  if (L.gown || L.skirt2) m.limb([legs[0].hip, legs[0].kn], [.03, .03], s);
  m.tube([ring(.55, .096 * W, .072 * F), ring(.6, .092 * W, .07 * F), ring(.66, .096 * W, .073 * F, .003, .012), ring(.72, .103 * W, .076 * F, .004, .014), ring(.765, .107 * W, .073 * F, .002, .01), ring(.795, .1 * W, .062 * F, -.002), ring(.818, .076 * W, .05, -.004), ring(.835, .052, .041, -.003), ring(.848, .036, .034, 0)], (a, i) => L.mark && i > 1 && i < 6 && Math.abs(a - 1.5708) < .3 ? L.mark : s, { n: 26, ...TB });
  if (!L.loin && (!L.gown || !L.hood)) m.tube([ring(.826, .062 * W, .047, -.001), ring(.842, .05, .042, .001), ring(.852, .037, .036, .002)], quilted || mailed ? under : LINEN, { n: 16, rough: .14 }); // the shirt at the neck
  { const bl = L.sash || LEATHER, z = .583; m.tube([ring(z - .01, .1 * W, .078 * F), ring(z - .008, .104 * W, .082 * F), ring(z + .009, .103 * W, .081 * F), ring(z + .011, .096 * W, .074 * F)], bl, { n: 20 }); const q = axes(z), kp = (x, y, d) => V.add(V.add(V.add(q.p, q.u, x), q.v, y), [0, 0, 1], d); if (!L.apron) { m.ball(kp(.02, .083 * F, 0), .012, .006, .012, L.sash ? bl : [168, 146, 96], undefined, { n: 6 }); m.limb([kp(.024, .086 * F, -.004), kp(.03, .092 * F, -.06), kp(.032, .098 * F + (pose.sway || 0) * .01, -.12)], [.0085, .008, .007], bl, { n: 5 }); } if (L.purse) m.ball(kp(-.085 * W, .05 * F, -.045), .026, .018, .03, L.purse, undefined, { n: 8 }); }
  if (L.apron) { const f0 = Math.PI * .22, f1 = Math.PI * .78; m.tube([ring(.77, .112, .08), ring(.68, .106, .081), ring(.6, .106, .085), ...sk.slice(1, 6).map(r => ({ ...r, a: r.a * 1.05, b: r.b * 1.1 }))], L.apron, { from: f0, to: f1, n: 12, k: 6, rough: .12 }); }
  // arms
  const HD = pose.hands.map(h => h.slice()), hw = 'both' in (o.a || {}), aim = V.norm(pose.aim), arms = [-1, 1].map((sd, i) => { const sh = sp(sd * .108 * W, -.004, .806), [el, h] = reach(sh, L.reach ? V.add(sh, V.sub(HD[i], sh), L.reach) : HD[i], .172 * (L.reach || 1), .158 * (L.reach || 1), HD[i][0] * sd < .07 && HD[i][2] > .5 ? [sd * .9, -.1, -.6] : [sd * .35, -.75, -.55]); return { sh, el, h, sd }; });
  for (const A of arms) { const f = V.norm(V.sub(A.h, A.el)), bare = L.bare; m.limb([V.add(A.sh, [-A.sd * .035, 0, .014]), V.add(A.sh, [0, 0, -.006]), V.lerp(A.sh, A.el, .3), V.lerp(A.sh, A.el, .8), A.el, V.lerp(A.el, A.h, .3), V.lerp(A.el, A.h, .85), V.add(A.h, f, -.004)], [.02, .038, .039, .033, .033, .034, .026, .024].map(r => r * (F * .5 + .5) * (L.arm || 1)), bare ? (a, i) => i < 2 ? under : (L.skin || SKIN) : (a, i) => i === 6 && !mailed && !quilted ? LINEN : S1, bare ? { rough: .12 } : TS); if (L.coat && !L.sleeve) m.limb([V.add(A.sh, [-A.sd * .03, 0, .016]), V.add(A.sh, [0, 0, -.004]), V.lerp(A.sh, A.el, .22)], [.03, .043, .043], s, { rough: .16 }); m.ball(V.add(A.h, f, .022), .022, .018, .026, L.wrap ? [150, 118, 98] : L.skin || SKIN, undefined, { n: 8 }); }
  // head
  const HEAD = HEAD0 * (L.head || 1), top = axes(.82), hy = (pose.head[0] - (o.fixed ? 0 : 0)) * RAD, hp = (pose.head[1] - 11) * RAD, base = pose.chest * RAD * .35, hF = p => V.add(rx(rz(rx(p, hp), 0), Y * .45), [0, 0, 0]), hd = (x, y, z) => { let q = [x * HEAD, (y + .012) * HEAD, (z - .84) * HEAD - .012]; q = rx(q, hp + Y * .4); q = rz(q, base + hy); return V.add(top.p, V.add(q, top.w, .022)); }, hr = (z, a, b, y = 0) => { const p = hd(0, y, z); return { p, u: V.norm(V.sub(hd(.1, y, z), p)), v: V.norm(V.sub(hd(0, y + .1, z), p)), a: a * HEAD, b: b * HEAD }; }, skin = L.skin || SKIN, face = L.wrap || skin, hc = L.hair || [58, 42, 34];
  m.limb([V.add(top.p, top.w, -.01), hd(0, -.008, .885)], [.031, .029], P.mix(skin, [60, 34, 34], .2));
  m.tube([hr(.866, .012, .014, .022), hr(.872, .024, .026, .018), hr(.888, .036 * (F * .5 + .5), .042, .01), hr(.912, .042 * (F * .4 + .6), .05, .004), hr(.94, .046, .056, 0), hr(.965, .045, .056, -.002), hr(.985, .035, .044, -.004), hr(.998, .015, .02, -.004)], face, { n: 16 });
  if (!L.wrap) m.limb([hd(0, .052, .938), hd(0, .064, .918), hd(0, .05, .911)], [.006, .011, .008], P.mix(skin, [255, 220, 180], .12), { n: 6, soft: 1 });
  else m.tube([hr(.9, .044, .055, .004), hr(.915, .047, .058, .004), hr(.918, .044, .054, .004)], P.mix(face, [70, 56, 52], .3), { n: 14, soft: 1 });
  // what is not a man: ears, tusks, a long nose, a heavy jaw, bristles, a belly, moss on the back
  if (L.ears) for (const s of [-1, 1]) m.limb([hd(s * .036, -.004, .936), hd(s * (.05 + L.ears * .45), -.014, .952), hd(s * (.05 + L.ears), -.036, .972 + L.ears * .2)], [.017, .015, .002], P.mix(skin, [150, 70, 60], .16), { n: 7 });
  if (L.jaw) m.ball(hd(0, .022, .888), .04 * L.jaw, .042 * L.jaw, .024 * L.jaw, P.mix(skin, [40, 34, 34], .1), undefined, { n: 10 });
  if (L.nose) m.limb([hd(0, .048, .938), hd(0, .06 + L.nose * .6, .926), hd(0, .06 + L.nose, .9)], [.009, .014, .008], P.mix(skin, [150, 80, 60], .22), { n: 7, soft: 1 });
  if (L.tusks) for (const s of [-1, 1]) m.limb([hd(s * .02, .054, .892), hd(s * .025, .068, .9), hd(s * .027, .068, .9 + L.tusks)], [.007, .007, .002], [214, 202, 168], { n: 6, soft: 1 });
  if (L.crest) for (let i = 0; i < 7; i++) { const t = i / 6, a = -.35 + t * 2.1; m.limb([hd(0, .046 * Math.cos(a + .3) - .004, .962 + .034 * Math.sin(a + .3)), hd(0, (.046 + L.crest) * Math.cos(a + .2) - .01, .962 + (.034 + L.crest) * Math.sin(a + .2))], [.012, .002], hc, { n: 5 }); }
  if (L.belly) m.ball(sp(0, .035, .635), .1 * W * L.belly, .085 * F * L.belly, .085 * L.belly, P.mix(L.belt2 || under, [210, 196, 160], .14), undefined, { n: 16, rough: .2 });
  if (L.moss) for (const [x, y, z, r] of [[-.1, -.03, .84, .05], [.09, -.04, .845, .055], [0, -.075, .8, .07], [-.05, -.085, .73, .05], [.13, -.01, .81, .035]]) m.ball(sp(x * W, y * F, z), r * W, r, r * .62, L.moss, undefined, { n: 9, rough: .5 });
  if (L.pad) { const p = arms[1].sh; m.ball(V.add(p, [.012, 0, .012]), .058, .062, .05, L.pad, undefined, { n: 10 }); m.limb([V.add(p, [.04, 0, .05]), V.add(p, [.07, 0, .105])], [.014, .002], [200, 190, 160], { n: 6 }); }
  if (L.beard) { const lg = L.beard[3] || 0, bc = L.beard; m.tube([hr(.858 - lg * .02, .012, .014, .034), hr(.872 - lg * .012, .028, .03, .026), hr(.89, .041, .046, .013), hr(.912, .045, .05, .008)], bc, { n: 14, skip: (a, i) => a > 3.4 && a < 6, rough: .3 }); m.limb([hd(-.022, .054, .904), hd(0, .064, .909), hd(.022, .054, .904)], [.006, .009, .006], bc, { n: 6, soft: 1 }); }
  if (L.coif || L.mailcoif) { const c = L.mailcoif ? RINGS : L.coif, t = L.mailcoif ? { mail: 1 } : { rough: .16 }; m.tube([hr(L.mailcoif ? .85 : .872, L.mailcoif ? .06 : .034, L.mailcoif ? .058 : .036, L.mailcoif ? 0 : .004), hr(.89, .05, .054, -.002), hr(.93, .053, .061, -.005), hr(.965, .052, .062, -.005), hr(.992, .04, .05, -.006), hr(1.008, .014, .02, -.006)], c, { n: 18, skip: (a, i) => i > 0 && i < 3 && a > .72 && a < 2.42, ...t }); if (L.mailcoif) m.tube([ring(.785, .112 * W, .08), ring(.822, .09 * W, .066), ring(.856, .054, .054)], c, { n: 20, mail: 1 }); }
  if (L.kettle) m.tube([hr(.974, .046, .056, -.006), hr(.966, .074, .08, -.008), hr(.973, .074, .08, -.008), hr(.98, .053, .061, -.006), hr(1, .046, .054, -.006), hr(1.022, .029, .035, -.006), hr(1.03, .005, .006, -.006)], L.kettle, { n: 22 });
  if (L.hood) { m.limb([hd(0, -.05, 1.0), hd(0, -.085, .95), hd(.012, -.095, .86), hd(.018, -.1, .78)], [.026, .017, .011, .007], L.hood, { n: 8, rough: .14 }); m.tube([hr(.852, .07, .07, 0), hr(.88, .056, .062, -.004), hr(.92, .057, .066, -.006), hr(.96, .056, .066, -.008), hr(.99, .044, .054, -.012), hr(1.012, .02, .03, -.02)], L.hood, { n: 18, skip: (a, i) => i > 0 && i < 4 && a > .75 && a < 2.39, rough: .16 }); m.tube([ring(.79, .108 * W, .078), ring(.82, .088 * W, .066), ring(.856, .052, .052)], L.hood, { n: 18, rough: .16, k: 5 }); }
  else if (L.coif || L.mailcoif) { if (L.helm) { const c = L.helm; m.tube([hr(.95, .056, .066, -.002), hr(.956, .058, .068, -.002), hr(.978, .052, .062, -.003), hr(1.004, .034, .042, -.004), hr(1.03, .005, .007, -.004)], c, { n: 18 }); m.limb([hd(0, .066, .958), hd(0, .071, .912)], [.008, .007], c, { n: 6 }); } }
  else if (L.kettle) m.tube([hr(.885, .042, .03, -.03), hr(.92, .047, .046, -.016), hr(.95, .048, .056, -.006)], hc, { n: 14, skip: a => a > .5 && a < 2.64, rough: .3 });
  else if (L.helm || L.cap) { const c = L.helm || L.cap; m.tube([hr(.95, .052, .062, -.002), hr(.956, .054, .064, -.002), hr(.975, .05, .06, -.003), hr(1, .034, .042, -.004), hr(1.016, .006, .008, -.004)], c, { n: 18 }); if (L.helm) m.limb([hd(0, .063, .956), hd(0, .067, .915)], [.007, .006], c, { n: 6 }); m.tube([hr(.885, .042, .03, -.03), hr(.92, .047, .046, -.016), hr(.95, .048, .056, -.006)], hc, { n: 14, skip: a => a > .5 && a < 2.64, rough: .3 }); }
  else if (!L.bald) m.tube([hr(L.long ? .8 : .875, .036, .026, -.034), hr(L.long ? .86 : .9, .046, .04, -.024), hr(.935, .051, .056, -.01), hr(.965, .051, .061, -.004), hr(.992, .04, .05, -.004), hr(1.01, .014, .02, -.006)].map(r => ({ ...r, f: L.wild ? .06 : .02 })), hc, { n: 18, skip: (a, i) => i < 3 && a > .42 && a < 2.72, rough: .34, k: 7 });
  else m.tube([hr(.885, .04, .03, -.03), hr(.92, .047, .046, -.016), hr(.945, .048, .056, -.006)], hc, { n: 14, skip: a => a > .2 && a < 2.94, rough: .3 });
  // cloak: hangs from the shoulders, follows late
  if (L.cloak) { const lag = (pose.sway || 0) * .03 + Math.max(0, Y) * .02, rg = [[.835, .06, .052, 0, 0], [.81, .118, .076, -.004, .01], [.72, .13, .098, -.012, .03], [.6, .14, .104, -.022, .05], [.45, .152, .112, -.034, .07], [.3, .165, .12, -.046 - lag, .085], [L.cloakTo || .15, .176, .126, -.056 - lag * 2, .1]]; m.tube(rg.map(([z, a, b, y, f], i) => { const q = axes(Math.max(z, .56)), p = V.add([q.p[0] * (z > .56 ? 1 : .8), q.p[1] * (z > .56 ? 1 : .7) + y, z > .56 ? q.p[2] : z], [0, 0, 0]); return { p, u: q.u, v: q.v, a: a * W, b, f, jag: i === 6 ? .02 : 0 }; }), (a, i) => i < 1 ? P.mix(L.cloak, [200, 180, 150], .16) : L.cloak, { from: Math.PI * (L.shut ? .72 : .86), to: Math.PI * (L.shut ? 2.28 : 2.14), n: 30, k: 8, rough: .15 }); }
  // what he carries
  const grip = i => V.add(arms[i].h, V.norm(V.sub(arms[i].h, arms[i].el)), .02), g0 = grip(0), g1 = grip(1), two = o.two && V.len(V.sub(g1, g0)) > .08, ax = two ? V.norm(V.sub(g1, g0)) : aim, side = V.norm(V.cross(ax, [1, 0, .001])), edge = o.held === 'fork' ? V.norm(V.add([1, 0, 0], ax, -ax[0])) : V.norm(V.add([0, .9, -.35], ax, -V.dot([0, .9, -.35], ax)));
  if (o.held) TOOLS[o.held](m, g0, ax, edge); if (o.pull) { const d = V.norm(V.sub(g1, g0)), up = V.norm(V.add([0, 0, 1], d, -d[2])), tip = s => V.add(V.add(g1, up, s * .33), d, -.13); m.limb([tip(-1), V.add(V.add(g1, up, -.2), d, -.03), g1, V.add(V.add(g1, up, .2), d, -.03), tip(1)], [.005, .011, .013, .011, .005], WOODC); for (const s of [-1, 1]) m.limb([tip(s), g0], [.003, .003], [180, 170, 150]); if (o.pull > 1) m.limb([g0, V.add(g1, d, .06)], [.006, .004], [206, 196, 170]); } else if (o.off && TOOLS[o.off]) TOOLS[o.off](m, g1, [0, 0, 1], [0, 1, 0]);
  const flame = o.held === 'torch' ? V.add(g0, ax, .3) : null;
  if (o.shield) shieldOn(m, o.shield, g1, V.norm(o.guard || rz([.25, 1, .12], pose.chest * RAD)), o.shieldCol || [128, 98, 72]);
  // wounds: where on the body, and how far the cloth has soaked
  const sore = (o.cuts || []).map((c, i) => { const j = i % 2 ? 1 : -1, bk = c.behind ? -1 : 1; return { at: c.part === 'head' ? hd(j * .026, .05 * bk, .955) : c.part === 'arm' ? V.add(V.lerp(arms[0].sh, arms[0].el, .55), FWD, .03 * bk) : c.part === 'leg' ? V.add(V.lerp(legs[1].hip, legs[1].kn, .82), FWD, .075 * bk) : sp(j * .035, .083 * F * bk, .67 + (i % 3) * .03), r: c.r }; });
  const marks = o.marks && [hd(0, 0, .935), V.add(arms[0].h, V.norm(V.sub(arms[0].h, arms[0].el)), .02), V.add(legs[1].ank, FWD, .03), V.add(V.lerp(arms[0].sh, arms[0].el, .55), FWD, .03), V.add(V.lerp(legs[1].hip, legs[1].kn, .82), FWD, .075), sp(.02, .083 * F, .68), sp(0, -.083 * F, .68), hd(0, 0, .862)];
  let keep; if (o.on) { keep = m.id; for (const t of o.on.t) m.t.push({ ...t, id: t.id + keep, q: t.q.map(v => ({ ...v, p: [v.p[0], v.p[1], v.p[2] - o.lift] })) }); } // in the saddle
  return draw(m, pose, yaw * RAD, L, { ...(o.on ? { keep, low: -o.lift } : {}), hd, flame, face, sore, marks, blade: o.pull > 1 ? [g0, V.add(g1, V.norm(V.sub(g1, g0)), .07)] : o.held ? [V.add(g0, ax, EDGE[o.held]?.[0] ?? .1), V.add(g0, ax, EDGE[o.held]?.[1] ?? .3)] : null });
}

const n0 = (t, a, b, c) => t.q[0].s * a + t.q[1].s * b + t.q[2].s * c;
function draw(m, pose, yaw, L, X) {
  const K = TALL * (L.big || 1), N = SZ * Q, tp = pose.tip * RAD, rl = (pose.roll || 0) * RAD, turn = p => { if (rl) p = ry(p, rl); let q = tp ? V.add(rx(V.sub(p, [0, 0, .3]), tp), [0, 0, .3]) : p; return rz(q, yaw); }, zb = new Float32Array(N * N).fill(-1e9), idb = new Uint8Array(N * N), rgb = new Float32Array(N * N * 3), nb = new Float32Array(N * N * 3);
  let low = 1e9; const cache = new Map(), tv = (p) => { let q = cache.get(p); if (!q) cache.set(p, q = turn(p)); return q; };
  for (const t of m.t) for (const v of t.q) low = Math.min(low, tv(v.p)[2]); if (X.flame || pose.tip) low = Math.max(low, -.2);
  low = Math.max(low, Math.min(...m.t.filter(t => t.id <= 6).flatMap(t => t.q.map(v => tv(v.p)[2])))); if (Math.abs(pose.tip) > 40) low = Math.min(...m.t.filter(t => t.id <= 16).flatMap(t => t.q.map(v => tv(v.p)[2])));
  if (X.low !== undefined) low = X.low;
  const shift = pose.tip ? rz([0, -.32 * Math.sin(tp), 0], yaw) : [0, 0, 0], proj = q => [(FX + (q[0] + shift[0]) * K) * Q, (FY - (q[2] - low) * CT * K + (q[1] + shift[1]) * ST * K) * Q, ((q[1] + shift[1]) * CT + (q[2] - low) * ST) * K];
  for (const t of m.t) {
    const a = t.q.map(v => proj(tv(v.p))), n = t.q.map(v => rz(tp ? rx(v.n, tp) : v.n, yaw)), ar = (a[1][0] - a[0][0]) * (a[2][1] - a[0][1]) - (a[2][0] - a[0][0]) * (a[1][1] - a[0][1]); if (Math.abs(ar) < 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0][0], a[1][0], a[2][0]))), x1 = Math.min(N - 1, Math.ceil(Math.max(a[0][0], a[1][0], a[2][0]))), y0 = Math.max(0, Math.floor(Math.min(a[0][1], a[1][1], a[2][1]))), y1 = Math.min(N - 1, Math.ceil(Math.max(a[0][1], a[1][1], a[2][1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const w1 = ((x - a[0][0]) * (a[2][1] - a[0][1]) - (a[2][0] - a[0][0]) * (y - a[0][1])) / ar, w2 = ((a[1][0] - a[0][0]) * (y - a[0][1]) - (x - a[0][0]) * (a[1][1] - a[0][1])) / ar, w0 = 1 - w1 - w2; if (w0 < -.02 || w1 < -.02 || w2 < -.02) continue;
      const z = a[0][2] * w0 + a[1][2] * w1 + a[2][2] * w2, i = y * N + x; if (z <= zb[i]) continue; zb[i] = z; idb[i] = t.o.soft ? 250 : t.id;
      let nn = [0, 1, 2].map(k => n[0][k] * w0 + n[1][k] * w1 + n[2][k] * w2), inside = 0; if (nn[1] * CT + nn[2] * ST < -.05) { nn = nn.map(v => -v); inside = t.o.from !== undefined && !t.o.plank ? 1 : 0; }
      let c = t.c, k = 1; if (t.o.rough) k += (P.noise(x * .16 + t.id * 9, y * .07, t.id) - .5) * t.o.rough * 1.6; if (inside) k *= .5;
      if (t.o.quilt) { const e = n0(t, w0, w1, w2) * t.o.quilt, f = e - Math.floor(e); k *= f < .2 ? .66 : .94 + .2 * Math.sin((f - .2) / .8 * Math.PI); } // rows of stitching, padding swelling between them
      else if (t.o.mail) { const e = n0(t, w0, w1, w2) * 46, z = (t.q[0].p[2] * w0 + t.q[1].p[2] * w1 + t.q[2].p[2] * w2) * 52; k *= ((Math.floor(e) + Math.floor(z)) & 1 ? .74 : 1.16) * (.94 + .12 * P.hash(Math.floor(e), Math.floor(z), 5)); }
      else if (t.o.bands) { const e = (t.q[0].r * w0 + t.q[1].r * w1 + t.q[2].r * w2) * t.o.bands * 1.5 + n0(t, w0, w1, w2), f = e - Math.floor(e); k *= f < .24 ? .6 : 1.02; }
      if (t.o.slit) { const e = n0(t, w0, w1, w2) - .25, rr = t.q[0].r * w0 + t.q[1].r * w1 + t.q[2].r * w2; if (rr > 2.6 && Math.abs(e) < .006 + (rr - 2.6) * .006) k *= .42; } // cut in front, so a man can stride if (t.o.plank) k *= 1.12;
      if (t.o.plank) { const p = t.q.reduce((s, v, j) => V.add(s, v.p, [w0, w1, w2][j]), [0, 0, 0]), [u, o0, w] = t.o.plank, d = V.dot(V.sub(p, o0), u) / w + 50; if (d - Math.floor(d) < .13) k *= .55; k *= .9 + .2 * P.hash(Math.floor(d), 3, 7); if (t.o.bars) { const h = Math.abs(V.dot(V.sub(p, t.o.bars[1]), t.o.bars[0])); if (h > .14 && h < .2) k *= h < .15 || h > .19 ? .55 : .8; } }
      for (let j = 0; j < 3; j++) { rgb[i * 3 + j] = c[j] * k * (t.c === X.face ? 1.34 : 1); nb[i * 3 + j] = nn[j]; }
    }
  }
  // face marks, where the face can be seen
  if (!L.hidden) { const dot = (p, w, h, c, a) => { const q = proj(turn(p)), X0 = Math.round(q[0]), Y0 = Math.round(q[1]); for (let y = -h; y <= h; y++) for (let x = -w; x <= w; x++) { const X1 = X0 + x, Y1 = Y0 + y; if (X1 < 0 || Y1 < 0 || X1 >= N || Y1 >= N) continue; const i = Y1 * N + X1; if (zb[i] > q[2] + 1.1 || zb[i] < -1e8) continue; for (let j = 0; j < 3; j++) rgb[i * 3 + j] = P.lerp(rgb[i * 3 + j], c[j], a); } };
    for (const s of [-1, 1]) { if (L.wrap) { dot(X.hd(s * .02, .055, .938), 5, 3, [26, 18, 20], .92); } else { if (L.eye) { dot(X.hd(s * .021, .056, .938), 4, 3, [24, 14, 16], .95); dot(X.hd(s * .021, .058, .938), 2, 1, L.eye, 1); } else dot(X.hd(s * .02, .054, .936), 3, 2, [22, 14, 18], .95); dot(X.hd(s * .021, .057, .949), 5, 2, P.mix(L.hair || [50, 36, 30], [22, 14, 16], .6), .92); } }
    if (!L.wrap && !L.beard) dot(X.hd(0, .058, .897), 4, 1, [84, 40, 40], .8); }
  for (const w of X.sore || []) { const q = proj(turn(w.at)), R = w.r * Q; for (let y = -R; y <= R * 1.7; y++) for (let x = -R; x <= R; x++) { const i = Math.round(q[1] + y) * N + Math.round(q[0] + x); if (i < 0 || i >= N * N || zb[i] < -1e8 || Math.abs(zb[i] - q[2]) > 5) continue; if (Math.hypot(x, y > 0 ? y / 1.7 : y) / R + (P.noise(x * .13 + 5, y * .1, 9) - .5) * .8 > .85) continue; for (let j = 0; j < 3; j++) rgb[i * 3 + j] = P.lerp(rgb[i * 3 + j], [112, 16, 20][j], .82); } }
  if (X.keep) for (let i = 0; i < N * N; i++) if (idb[i] !== 250 && idb[i] > X.keep) zb[i] = -1e9; // the horse has its own picture
  // light on the forms, contact shade and ink
  const b = new P.Buf(N, N), at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? -1 : y * N + x);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    if (zb[i] < -1e8) { let e = 0; for (const [dx, dy] of [[-4, 0], [4, 0], [0, -4], [0, 4], [-3, -3], [3, 3], [3, -3], [-3, 3], [-2, 0], [2, 0], [0, -2], [0, 2]]) { const j = at(x + dx, y + dy); if (j >= 0 && zb[j] > -1e8) e = 1; } if (e) b.px[i] = P.rgb(16, 12, 15); continue; }
    const n = [nb[i * 3], nb[i * 3 + 1], nb[i * 3 + 2]]; let v = .72 + .3 * n[2] + .2 * n[1] - .3 * n[0], line = 0, occ = 0;
    for (const [dx, dy] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-1, 0], [1, 0], [0, -1], [0, 1]]) { const j = at(x + dx, y + dy); if (j >= 0 && zb[j] > -1e8 && idb[j] !== idb[i] && idb[j] !== 250 && idb[i] !== 250) line = Math.max(line, zb[j] - zb[i] > .5 ? .86 : zb[j] > zb[i] ? .42 : 0); }
    for (const [dx, dy, w] of [[0, -6, .16], [-5, -4, .1], [5, -4, .1], [0, -11, .08], [-6, 0, .06], [6, 0, .06]]) { const j = at(x + dx, y + dy); if (j >= 0 && zb[j] > zb[i] + 1) occ += w; }
    v = P.clamp(v * (1 - occ), .2, 1.12) * (1 - line); const c = [0, 1, 2].map(k => rgb[i * 3 + k] * v), cool = P.clamp((.75 - v) * .5, 0, .25); b.px[i] = P.col(P.mix(c, [c[0] * .78, c[1] * .82, c[2] * 1.12 + 5], cool * 2).map(t => P.clamp(t, 0, 255)));
  }
  const small = P.resize(b, SZ, SZ, { alpha: .46 }), out = P.cleanup(P.quantize(small, 40).buf, { tol: 9 }), nx = new Float32Array(SZ * SZ), ny = new Float32Array(SZ * SZ);
  for (let y = 0; y < SZ; y++) for (let x = 0; x < SZ; x++) { let a = 0, c = 0, k = 0; for (let j = 0; j < Q; j++) for (let i = 0; i < Q; i++) { const q = (y * Q + j) * N + x * Q + i; if (zb[q] > -1e8) { a += nb[q * 3]; c += nb[q * 3 + 1]; k++; } } if (k) { nx[y * SZ + x] = a / k; ny[y * SZ + x] = c / k; } }
  const f = X.flame && proj(turn(X.flame)), bl = X.blade && X.blade.map(v => { const q = proj(turn(v)); return [q[0] / Q - FX, q[1] / Q - FY]; });
  const marks = X.marks && X.marks.map(v => { const q = proj(turn(v)), i = Math.round(q[1]) * N + Math.round(q[0]); return [q[0] / Q - FX, q[1] / Q - FY, zb[i] > q[2] + 4 ? 0 : 1]; });
  return Object.assign(out, { K, ax: FX, ay: FY, nx, ny, marks, blade: bl, flame: f && [f[0] / Q - FX, f[1] / Q - FY] });
}

// ---------- the people of the story ----------
const CAST = {
  hero: { look: { tunic: [78, 80, 92], hose: [58, 56, 64], trim: [104, 98, 96], hair: [32, 28, 34], wild: 1, wraps: [104, 96, 86], purse: [78, 56, 42], cloak: [86, 94, 118], shut: 0 }, gear: { held: 'sickle' } },
  elder: { look: { tunic: [128, 112, 92], gown: 1, trim: [96, 82, 68], sash: [84, 66, 52], hair: [190, 184, 174], bald: 1, beard: [200, 194, 184, 2.4], big: .95 }, gear: { held: 'staff' }, rest: { lean: 9, hands: [[-.17, .16, .56], [.13, .06, .46]], aim: [0, .04, 1], head: [0, 2] } },
  farmer: { look: { tunic: [88, 100, 148], hair: [70, 48, 34], beard: [74, 50, 36], wraps: [118, 106, 88], purse: [92, 66, 46] }, gear: { held: 'fork' }, rest: { hands: [[-.17, .1, .56], [.15, .03, .445]], aim: [.05, .06, 1] } },
  widow: { look: { tunic: [122, 74, 70], apron: [182, 170, 148], gown: 1, hair: [118, 74, 44], long: 1, big: .94, wide: .9, fat: .94 }, gear: {}, rest: { hands: [[-.03, .13, .6], [.03, .13, .59]], head: [6, 14] } },
  smith: { look: { tunic: [100, 90, 82], bare: 1, apron: [98, 70, 50], hose: [66, 60, 60], hair: [46, 36, 32], beard: [48, 38, 34, .6], wraps: [84, 76, 70], coif: [150, 138, 116], wide: 1.14, fat: 1.16, big: 1.04 }, gear: { held: 'axe' } },
  child: { look: { tunic: [150, 128, 88], hair: [100, 68, 44], hose: SKIN, big: .68, hem: .3, sash: [104, 84, 62] }, gear: {} },
  shield: { look: { tunic: [148, 132, 104], body: 'quilt', coat: [190, 176, 146], mark: [138, 58, 46], hair: [70, 48, 34], coif: [186, 174, 148], kettle: [122, 124, 132], wraps: [118, 106, 88] }, gear: { held: 'spear', shield: 'round', shieldCol: [136, 106, 78] }, rest: { hands: [[-.18, .1, .6], [.13, .14, .6]], aim: [0, .03, 1] } },
  pike: { look: { tunic: [112, 118, 84], body: 'quilt', hair: [96, 66, 44], kettle: [122, 124, 130], wraps: [118, 106, 88] }, gear: { held: 'spear' }, rest: { hands: [[-.17, .11, .6], [.15, .03, .445]], aim: [0, .03, 1] } },
  archer: { look: { tunic: [96, 114, 82], hood: [80, 96, 72], wraps: [118, 106, 88], purse: [92, 66, 46] }, gear: { off: 'bow' }, rest: { hands: [[-.15, .03, .445], [.17, .12, .5]] } },
  raider: { look: { tunic: [96, 78, 64], hose: [72, 62, 56], hood: [76, 62, 54], wrap: [190, 180, 162], torn: 1.6, body: 'quilt', wraps: [86, 78, 68], hem: .31 }, gear: { held: 'axe' }, rest: { hands: [[-.17, .1, .5], [.15, .03, .445]], aim: [-.1, .7, .5] } },
  doorman: { look: { tunic: [86, 74, 64], hose: [68, 60, 56], wrap: [184, 172, 152], mailcoif: 1, body: 'quilt', wraps: [84, 74, 64], hair: [50, 40, 36], torn: 1.6 }, gear: { held: 'club', shield: 'door', shieldCol: [126, 98, 74] }, rest: { hands: [[-.17, .12, .62], [.1, .15, .62]], aim: [-.1, .3, 1] } },
  torcher: { look: { tunic: [108, 80, 62], hose: [70, 60, 54], hood: [70, 58, 52], wrap: [194, 184, 164], torn: 1.6, wraps: [88, 76, 64] }, gear: { held: 'torch' }, rest: { hands: [[-.21, .17, .84], [.15, .03, .445]], aim: [-.08, .15, 1] } },
  reaver: { look: { tunic: [74, 66, 66], body: 'mail', coat: [82, 40, 38], mailcoif: 1, tall: 1, cloak: [112, 46, 40], helm: [124, 126, 134], hair: [44, 36, 36], beard: [122, 68, 42, 1.4], hose: [60, 54, 56], wide: 1.15, fat: 1.15, big: 1.14, cloakTo: .22 }, gear: { held: 'axe', shield: 'round', shieldCol: [104, 46, 40] }, rest: { hands: [[-.21, .12, .56], [.14, .14, .58]], aim: [-.15, .5, .8] } },
};
const TWO = { thrust: 1, hoe: 1 };
// show('farmer', 'walk', .25, 90): one frame. x can change colours (look) or gear.
function show(who, act = 'idle', t = 0, yaw = 0, x = {}) {
  const c = CAST[who], G = x.gait || {}, p = DO[act](t, G), rest = Object.fromEntries(Object.entries({ ...c.rest, ...x.rest }).filter(e => e[1] !== undefined)), gear = { ...c.gear, ...x.gear, two: TWO[act] };
  if (act === 'idle') Object.assign(p, rest, { hands: (rest.hands || p.hands).map((h, i) => [h[0], h[1], h[2] + Math.sin(t * 6.283) * .003]) });
  if (act === 'idle' && G.stoop) { p.lean = Math.max(p.lean, G.stoop + 1); p.head = [p.head[0], p.head[1] - G.stoop * .4]; }
  if (act === 'walk') { p.aim = rest.aim || p.aim; for (const i of [0, 1]) if (rest.hands && (i ? gear.shield || gear.off : gear.held) || (rest.hands && x.rest === undefined && !gear.held && !gear.off && !gear.shield)) p.hands[i] = [rest.hands[i][0], rest.hands[i][1] + (i ? 1 : -1) * p.swing * .03, rest.hands[i][2]]; if (rest.lean) p.lean = Math.max(p.lean, rest.lean); }
  if (act === 'chop' && gear.shield) p.hands[1] = [.1, .22, .66];
  if (act === 'brace') gear.guard = [-.1, 1, .5];
  if (act === 'fall') { gear.held = gear.shield = gear.off = undefined; }
  return person({ ...c.look, ...x.look }, p, yaw, gear);
}
// ---------- everyone is somebody ----------
// someone(7) is always the same person: a name, an age, a body, a face, clothes, a way of standing and of walking.
const NAMES = [['Aldo', 'Bram', 'Corin', 'Dunstan', 'Edric', 'Garrick', 'Hob', 'Joss', 'Lorn', 'Matthis', 'Oswin', 'Perrin', 'Rafe', 'Tam', 'Wat', 'Wystan'], ['Ada', 'Bettrys', 'Cecily', 'Edda', 'Greta', 'Hild', 'Isolde', 'Joan', 'Linnet', 'Marta', 'Nell', 'Orla', 'Rowan', 'Sib', 'Tilda', 'Wenna']];
const SKINS = [[222, 178, 146], [206, 160, 126], [190, 142, 108], [168, 120, 90], [136, 94, 70], [214, 164, 138]], HAIRS = [[40, 32, 32], [66, 46, 34], [96, 66, 42], [134, 92, 52], [172, 134, 82], [128, 62, 36]];
const DYES = [[158, 142, 116], [122, 100, 78], [92, 104, 146], [74, 88, 118], [138, 76, 66], [112, 62, 62], [104, 118, 78], [150, 128, 74], [96, 88, 86], [120, 96, 112]], HOSES = [[92, 82, 72], [70, 62, 60], [112, 98, 78], [78, 84, 96]];
const STAND_WAYS = [{}, { hands: [[-.14, -.05, .5], [.04, -.09, .5]] }, { hands: [[-.18, .02, .56], [.15, .03, .445]], legs: [[0, 2, 2, 9], [8, 12, 4, 8]] }, { hands: [[.04, .175, .64], [-.05, .165, .655]] }, { hands: [[-.05, .13, .56], [.03, .13, .55]] }, { hands: [[-.15, .035, .445], [.17, .03, .57]], legs: [[7, 11, 4, 8], [0, 2, 2, 7]] }];
function someone(seed, o = {}) {
  const r = P.rng(seed * 7919 + 13), pick = a => a[r() * a.length | 0], N = (m, s) => m + (r() + r() + r() - 1.5) * s, f = o.woman ?? r() < .5, age = o.age ?? Math.round(r() < .2 ? 6 + r() * 9 : r() < .28 ? 58 + r() * 20 : 17 + r() * 38), kid = age < 15, old = P.clamp((age - 50) / 25);
  const grown = kid ? .6 + (age - 6) * .032 : 1, big = N(f ? .95 : 1.01, .055) * grown * (1 - old * .04), fat = kid ? .92 : N(f ? .96 : 1, .16) + (age > 35 && r() < .3 ? .14 : 0), wide = kid ? .94 : N(f ? .9 : 1.02, .07), hair = P.mix(pick(HAIRS), [198, 194, 188], P.clamp(old * 1.3 + (r() - .7) * .3)), dye = pick(DYES), wear = P.mix(dye, [110, 98, 84], r() * .3).map(v => v * (.88 + r() * .26));
  const look = { big, fat, wide, skin: P.mix(pick(SKINS), [176, 120, 96], old * .2), hair, tunic: wear, hose: kid && r() < .6 ? undefined : pick(HOSES), torn: r() * 1.4, hem: .3 + r() * .08 };
  if (look.hose === undefined) look.hose = look.skin;
  if (f && !kid) { look.gown = 1; if (r() < .5) look.apron = P.mix([186, 174, 150], dye, r() * .3); } if (f) { if (r() < .4 && !kid) look.hood = pick([[170, 158, 136], [116, 92, 84], [92, 98, 118]]); else look.long = r() < .75; }
  else if (!kid) { if (r() < .62) look.beard = [...P.mix(hair, [40, 28, 26], .12), r() * r() * 2.6]; const h = r(); if (h < .2) look.cap = pick([[112, 82, 56], [92, 60, 52], [96, 100, 86]]); else if (h < .3) look.hood = pick([[92, 80, 66], [84, 92, 76]]); else if (h < .3 + old * .5) look.bald = 1; else look.wild = r() < .3; if (r() < .16) look.sleeve = P.mix(pick(DYES), [120, 110, 100], .3); }
  look.trim = r() < .3 ? P.mix(pick(DYES), [150, 130, 96], .4) : undefined; if (!look.gown) { if (r() < .6) look.wraps = P.mix(pick(HOSES), [150, 136, 112], .35); else look.tall = r() < .3; } if (!kid && r() < .5) look.purse = pick([[92, 66, 46], [78, 56, 42], [112, 84, 58]]); if (r() < .35) look.sash = pick([[104, 84, 62], [120, 104, 78], [88, 62, 54]]);
  if (!f && !kid && !look.hood && !look.cap && !look.bald && r() < .42) look.coif = pick([[196, 186, 162], [178, 166, 140], [160, 146, 122]]);
  if (r() < .12 && !kid) look.cloak = P.mix(pick(DYES), [70, 62, 60], .45);
  const gait = { stride: kid ? N(1.12, .1) : N(1, .13) * (1 - old * .32), stoop: old * 13 * r() + (r() < .1 ? 5 : 0), limp: !kid && r() < .12 + old * .2 ? .35 + r() * .3 : 0, arms: N(1, .35), wide: fat > 1.12 ? 4 : 2, start: r(), pace: (kid ? 1.35 : 1) * N(1, .12) * (1 - old * .25) };
  return { name: pick(NAMES[f ? 1 : 0]), age, woman: f, look, gait, rest: kid ? {} : pick(STAND_WAYS), gear: { held: old > .5 && r() < .6 ? 'staff' : undefined } };
}
// A person and what they are doing: soldier's gear, a tool, or nothing.
function act(who, doing = 'idle', t = 0, yaw = 0, x = {}) { const staff = who.gear.held === 'staff' && !x.gear; return show('farmer', doing, doing === 'walk' ? t + who.gait.start : t, yaw, { look: { hair: undefined, beard: undefined, ...who.look, ...x.look }, gait: who.gait, gear: { ...who.gear, ...x.gear }, rest: { hands: undefined, aim: undefined, ...(staff ? CAST.elder.rest : who.rest), ...x.rest } }); }
if (typeof window !== 'undefined') Object.assign(window, { someone, act, show, person, CAST, DO });
