// Numbers, noise and the body builder. P.noise, P.hash, P.rng and friends are Codixel's (github.com/mankidev/codixel, MIT); Mesh and reach come from Ashwick's painter, here for the graphics card.
(function (G) {
const P = {}; P.clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v); P.lerp = (a, b, u) => a + (b - a) * u; P.mix = (a, b, u) => { u = P.clamp(u); return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]; };
P.ramp = (c, u) => { u = P.clamp(u) * (c.length - 1); const i = Math.min(c.length - 2, Math.floor(u)); return P.mix(c[i], c[i + 1], u - i); };
P.rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
P.hash = (a, b, s = 0) => { let h = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2246822519); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
P.noise = (x, y, s = 0) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), a = P.hash(ix, iy, s), b = P.hash(ix + 1, iy, s), c = P.hash(ix, iy + 1, s), d = P.hash(ix + 1, iy + 1, s); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
P.fbm = (x, y, o = 4, s = 0) => { let v = 0, a = .5, f = 1, m = 0; for (let i = 0; i < o; i++) { v += P.noise(x * f, y * f, s + i * 17) * a; m += a; a *= .5; f *= 2; } return v / m; };
const V = { add: (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(a[0], a[1], a[2]), norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }, lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] };
// Tubes through rings {p, u, v, a, b}. Points are kept in rows, so that the same animal always has the same points in every pose.
class Mesh {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.i = []; this.id = 0; this.tag = 0; this.t = []; this.isles = []; }
  tube(rings, col, o = {}) {
    const N = o.n || 16, id = o.soft ? 0 : 1 + ((o.same ? this.id - 1 : this.id++) % 100), nr = rings.length, base = this.p.length, W = [];
    for (const r of rings) { const row = []; for (let j = 0; j < N; j++) { const a = j / N * 6.28319, c = Math.cos(a) * r.a, s = Math.sin(a) * r.b; row.push([r.p[0] + r.u[0] * c + r.v[0] * s, r.p[1] + r.u[1] * c + r.v[1] * s, r.p[2] + r.u[2] * c + r.v[2] * s]); } W.push(row); }
    // where each point lies on the skin map: round the tube, and along it. The first row of points is there twice, so that the picture closes
    const far = [0]; let wide = 0; for (let i = 0; i < nr; i++) { if (i) far.push(far[i - 1] + V.len(V.sub(rings[i].p, rings[i - 1].p))); wide = Math.max(wide, Math.PI * (rings[i].a + rings[i].b)); } const tag = o.soft && this.tag !== 4 ? 0 : this.tag, isle = this.isles.push({ w: wide, l: far[nr - 1], tag }) - 1;
    for (let i = 0; i < nr; i++) for (let J = 0; J <= N; J++) { const j = J % N, p = W[i][j]; this.t.push([isle, J / N, far[i] / (far[nr - 1] || 1)]); const A = V.sub(W[i][(j + 1) % N], W[i][(j + N - 1) % N]), B = V.sub(W[Math.min(nr - 1, i + 1)][j], W[Math.max(0, i - 1)][j]); let n = V.cross(A, B); const out = V.sub(p, rings[i].p); n = V.len(n) < 1e-10 ? V.norm(out) : V.norm(n); if (V.dot(n, out) < 0) n = [-n[0], -n[1], -n[2]]; this.p.push(p); this.n.push(n); this.c.push(typeof col === 'function' ? col(j / N * 6.28319, i, nr) : col); this.k.push(id); }
    for (let i = 0; i < nr - 1; i++) for (let j = 0; j < N; j++) { const a = base + i * (N + 1) + j, b = a + 1, c = a + N + 1, d = c + 1; this.i.push(a, c, d, a, d, b); }
  }
  // the frame is carried along from ring to ring, so that a limb never twists at a joint
  limb(pts, rad, col, o) { const L = pts.length; let c = null; this.tube(pts.map((p, i) => { const d = V.norm(V.sub(pts[Math.min(L - 1, i + 1)], pts[Math.max(0, i - 1)])); if (!c) c = Math.abs(d[0]) > .9 ? [0, 1, 0] : [1, 0, 0]; const u = c = V.norm(V.add(c, d, -V.dot(c, d))); return { p, u, v: V.cross(d, u), a: rad[i], b: rad[i] }; }), col, { n: 9, ...o }); }
  ball(p, a, b, c, col, F, o) { this.tube([-1, -.7, 0, .7, 1].map(h => { const k = Math.sqrt(Math.max(.0004, 1 - h * h)); return { p: [p[0], p[1], p[2] + h * c], u: [1, 0, 0], v: [0, 1, 0], a: a * k, b: b * k }; }), col, { n: 8, ...o }); }
}
function reach(s, h, l1, l2, pole) { let d = V.sub(h, s), L = V.len(d); if (L > (l1 + l2) * .995) { h = V.add(s, d, (l1 + l2) * .995 / L); d = V.sub(h, s); L = V.len(d); } const n = V.norm(d), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), y = Math.sqrt(Math.max(0, l1 * l1 - x * x)), q = V.norm(V.add(pole, n, -V.dot(pole, n))); return [V.add(V.add(s, n, x), q, y), h]; }
Object.assign(G, { P, V, Mesh, reach }); if (typeof module !== 'undefined') module.exports = { P, V, Mesh, reach };
})(typeof window !== 'undefined' ? window : globalThis);
