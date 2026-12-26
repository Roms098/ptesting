// The valley of Ashwick: what stands where, what blocks the way, and how to walk round it. Metres; (0, 0) is the middle of the village, y grows to the south.
(function (root) {
  const W = 72, H = 96, X0 = -36, Y0 = -58, C = .5, NX = W / C, NY = H / C, S = 2, SX = W / S, SY = H / S, PLOT = [6, 4], cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), num = Number.isFinite;
  // a: the gable end, going up and left from the front corner. b: the long side, going up and right. In the units the pictures were painted in.
  const SIZE = { hall: [58, 100], house1: [46, 60], house2: [44, 62], barn: [56, 68], house: [46, 58], store: [38, 46], granary: [46, 50], healer: [52, 58], workshop: [50, 52], longhouse: [54, 112] }, UX = .0349, UY = .0386, FLAT = { field: PLOT, yard: [5, 3.4] };
  const STREAM = [[-37, -24], [-24, -30], [-12, -27.5], [0, -28], [12, -31], [24, -27], [37, -32]], BRIDGE = { x: 0, y: -28 }, ROADS = [[[0, 39], [.6, 24], [-.6, 14], [.4, 6], [3.6, -1.5], [4, -9], [1, -17], [0, -24], [0, -33], [2.4, -42], [0, -59]], [[.4, 6], [14, 7.6], [24, 5], [37, 7]], [[.4, 6], [-14, 6.6], [-25, 9.5], [-37, 8]]];
  const START = [['hall', -1.5, -4], ['house1', 8.4, -4], ['house2', -9.4, -1.4, 1], ['barn', 8.6, 5], ['field', 8.2, 12], ['field', -9, 12.4]];
  const FINDS = [['cart', 20.5, 14.5], ['sacks', -23, -9], ['hive', -17, 25], ['chest', 14, -42], ['stone', -13, -47], ['camper', 26, -44], ['spring', -29, -41]];
  const PROPS = [['well', -4.2, 1.2], ['table', 4.6, 2.6], ['bench', 4.4, 3.8], ['ring', 1.2, 2], ['anvil', -6.6, 6.4], ['tent2', -8.6, 5.2], ['barrel', -5.2, 5], ['dummy', 6.4, -12.5], ['dummy', 8.4, -11.4], ['flag_ours', 2.4, -14.5], ['bell', -.4, -.6], ['line', -5, -9.4], ['hay', 12.2, 9.2], ['cart0', -11.6, 8.8], ['stump', 11.8, 1.6], ['logs', 12.9, 3.4]], SOLID = { well: .55, table: .8, ring: .5, anvil: .3, tent2: 1, hay: .5, cart: .9, cart0: .9, bell: .3, stone: .3, chest: .3, rock1: .6, rock2: .4, hive: .3, line: .2, logs: .4, dummy: .25 };
  const seg = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, t = cl(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); }, line = (x, y, L) => { let m = 99; for (let i = 1; i < L.length; i++) m = Math.min(m, seg(x, y, L[i - 1], L[i])); return m; };
  const rnd = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }, wave = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), p = hsh(i, j), q = hsh(i + 1, j), r = hsh(i, j + 1), s = hsh(i + 1, j + 1); return p + (q - p) * a + (r - p) * b + (p - q - r + s) * a * b; };
  const water = (x, y) => 1.55 + wave(x * .3, 4) * .7 - line(x, y, STREAM), road = (x, y) => Math.min(...ROADS.map(L => line(x, y, L)));
  // The same woods for everybody: close at the edges of the valley, in drifts inside it.
  function plant() {
    const r = rnd(41), T = [], rocks = []; for (let n = 0; n < 14000 && T.length < 430; n++) {
      const x = X0 + 1 + r() * (W - 2), y = Y0 + 2 + r() * (H - 3), rim = Math.max(Math.abs(x) - 27, y - 28, -50 - y) / 8, home = Math.hypot(x / 1.12, y - 2), d = wave(x * .09 + 7, y * .1 + 3) + Math.max(0, rim) * .6 + (home > 17 ? .06 : -.5); if (d < .6 + r() * .1 && r() > .012 || water(x, y) > -1.3 || road(x, y) < 2 || home < 14.5 || FINDS.some(f => Math.hypot(f[1] - x, f[2] - y) < 2.4) || T.some(t => Math.hypot(t.x - x, (t.y - y) * 1.1) < 1.6)) continue;
      const k = y < -34 || wave(x * .07, y * .07 + 9) > .62 ? (r() < .55 ? 'pine1' : 'pine2') : r() < .06 ? 'birch' : r() < .5 ? 'tree5' : 'tree9'; T.push({ x: +x.toFixed(2), y: +y.toFixed(2), k, wood: 4, full: 4 }); }
    for (let n = 0; n < 900 && rocks.length < 46; n++) { const x = X0 + 2 + r() * (W - 4), y = Y0 + 3 + r() * (H - 5), k = r() < .3 ? 'rock1' : r() < .5 ? 'rock2' : r() < .5 ? 'bush2' : 'bush6'; if (Math.hypot(x, y - 2) < 15 || water(x, y) > -.7 || road(x, y) < 1.6 || T.some(t => Math.hypot(t.x - x, t.y - y) < 1.4) || FINDS.some(f => Math.hypot(f[1] - x, f[2] - y) < 2)) continue; rocks.push({ k, x: +x.toFixed(2), y: +y.toFixed(2) }); }
    return [T, rocks];
  }

  class Land {
    constructor(o = {}) {
      o = o && typeof o === 'object' ? o : {}; const [T, R] = plant(); this.trees = T; this.stream = STREAM; this.bridge = BRIDGE; this.roads = ROADS; this.fire = { x: 1.2, y: 2 }; this.props = [...PROPS.map(([k, x, y]) => ({ k, x, y })), ...R];
      const ok = b => b && (SIZE[b.k] || FLAT[b.k]) && num(b.x) && num(b.y) && num(b.done); this.builds = Array.isArray(o.builds) && o.builds.length >= START.length && o.builds.every(ok) ? o.builds.map(b => ({ ...b })) : START.map(([k, x, y, broken]) => ({ k, x, y, done: 1, ...(broken ? { broken } : {}) }));
      if (typeof o.trees === 'string' && o.trees.length === T.length) T.forEach((t, i) => { t.wood = cl(+o.trees[i] || 0, 0, t.full); }); this.finds = FINDS.map(([k, x, y], i) => ({ k, x, y, open: typeof o.finds === 'string' && o.finds[i] === '1' }));
      this.seen = new Uint8Array(SX * SY); if (typeof o.seen === 'string' && o.seen.length === SX * SY) for (let i = 0; i < SX * SY; i++) this.seen[i] = +(o.seen[i] === '1'); else this.look(0, 2, 19); this.grid = new Uint8Array(NX * NY); this.block();
    }
    pack() { return { builds: this.builds, trees: this.trees.map(t => t.wood).join(''), finds: this.finds.map(f => +f.open).join(''), seen: this.seen.join('') }; }
    // ---- what has been seen ----
    look(x, y, r) { let n = 0; for (let j = Math.max(0, Math.floor((y - r - Y0) / S)); j <= Math.min(SY - 1, (y + r - Y0) / S); j++) for (let i = Math.max(0, Math.floor((x - r - X0) / S)); i <= Math.min(SX - 1, (x + r - X0) / S); i++) if (!this.seen[j * SX + i] && Math.hypot(X0 + (i + .5) * S - x, Y0 + (j + .5) * S - y) < r) { this.seen[j * SX + i] = 1; n++; } if (n) this.news = 1; return n; }
    known(x, y) { const i = Math.floor((x - X0) / S), j = Math.floor((y - Y0) / S); return i >= 0 && j >= 0 && i < SX && j < SY && !!this.seen[j * SX + i]; }
    // ---- what blocks the way ----
    inside(b, x, y, m = 0) { if (FLAT[b.k]) { const [w, h] = FLAT[b.k]; return Math.abs(x - b.x) < w / 2 + m && Math.abs(y - b.y) < h / 2 + m; } const [A, B] = SIZE[b.k], p = (x - b.x) / UX, q = (b.y - y) / UY, u = (q - p) / 2, v = (q + p) / 2, k = m / UX * .7; return u > -k && v > -k && u < A + k && v < B + k; }
    block() {
      const G = this.grid; G.fill(0); const disc = (x, y, r) => { for (let j = Math.max(0, Math.floor((y - r - Y0) / C)); j <= Math.min(NY - 1, (y + r - Y0) / C); j++) for (let i = Math.max(0, Math.floor((x - r - X0) / C)); i <= Math.min(NX - 1, (x + r - X0) / C); i++) if (Math.hypot(X0 + (i + .5) * C - x, Y0 + (j + .5) * C - y) < r) G[j * NX + i] = 1; };
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const x = X0 + (i + .5) * C, y = Y0 + (j + .5) * C; if (i < 1 || j < 1 || i > NX - 2 || j > NY - 2) G[j * NX + i] = 1; else if (y < -20 && y > -36 && water(x, y) > -.1 && !(Math.abs(x - BRIDGE.x) < 1.25 && Math.abs(y - BRIDGE.y) < 3.4)) G[j * NX + i] = 1; }
      for (const s of [-1, 1]) for (let y = -31; y < -25; y += C) disc(BRIDGE.x + s * 1.55, y, .3);
      for (const b of this.builds) if (SIZE[b.k]) for (let j = 0; j < NY; j++) { const y = Y0 + (j + .5) * C; if (Math.abs(y - b.y) > 9) continue; for (let i = 0; i < NX; i++) { const x = X0 + (i + .5) * C; if (Math.abs(x - b.x) < 7 && this.inside(b, x, y, .2)) G[j * NX + i] = 1; } }
      for (const t of this.trees) if (t.wood) disc(t.x, t.y, .42); for (const p of this.props) if (SOLID[p.k]) disc(p.x, p.y - .15, SOLID[p.k]); for (const f of this.finds) if (SOLID[f.k]) disc(f.x, f.y - .15, SOLID[f.k]);
    }
    cell(x, y) { const i = Math.floor((x - X0) / C), j = Math.floor((y - Y0) / C); return i < 0 || j < 0 || i >= NX || j >= NY ? -1 : j * NX + i; }
    shut(x, y) { const c = this.cell(x, y); return c < 0 || !!this.grid[c]; }
    // the free ground nearest to a point
    free(x, y, R = 14) { x = cl(x, X0 + .8, X0 + W - .8); y = cl(y, Y0 + .8, Y0 + H - .8); if (!this.shut(x, y)) return [x, y]; for (let r = .5; r < R; r += .5) { let best = null, d = 99; for (let k = 0; k < 16 + r * 6; k++) { const a = k / (16 + r * 6) * 6.2832, X = x + Math.cos(a) * r, Y = y + Math.sin(a) * r, q = Math.abs(a - 1.57); if (!this.shut(X, Y) && q < d) { d = q; best = [X, Y]; } } if (best) return best; } return null; }
    clear(x, y, X, Y) { const n = Math.ceil(Math.hypot(X - x, Y - y) / .06); for (let i = 1; i <= n; i++) if (this.shut(x + (X - x) * i / n, y + (Y - y) * i / n)) return false; return true; }
    // A list of points to walk to. If there is no way, the way to the nearest point that can be reached.
    way(x, y, X, Y) {
      const a = this.free(x, y, 6), z = this.free(X, Y); if (!a || !z) return null; if (this.clear(...a, ...z)) return [z]; const s = this.cell(...a), e = this.cell(...z), ex = e % NX, ey = e / NX | 0, G = this.grid, g = this.cost ||= new Float32Array(NX * NY), from = this.from ||= new Int32Array(NX * NY); g.fill(1e9); from.fill(-1);
      const h = c => { const dx = Math.abs(c % NX - ex), dy = Math.abs((c / NX | 0) - ey); return Math.max(dx, dy) + .414 * Math.min(dx, dy); }, heap = [[h(s), s]], push = q => { let i = heap.push(q) - 1; while (i) { const p = i - 1 >> 1; if (heap[p][0] <= q[0]) break; heap[i] = heap[p]; i = p; } heap[i] = q; }, pop = () => { const top = heap[0], q = heap.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let k = i * 2 + 1; if (k >= n) break; if (k + 1 < n && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= q[0]) break; heap[i] = heap[k]; i = k; } heap[i] = q; } return top; };
      g[s] = 0; let near = s, best = h(s); while (heap.length) { const [f, c] = pop(); if (c === e) { near = e; break; } if (f > g[c] + h(c) + .01) continue; const q = h(c); if (q < best) { best = q; near = c; } const cx = c % NX; for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) { if (!dx && !dy) continue; const n = c + dy * NX + dx; if (n < 0 || n >= G.length || cx + dx < 0 || cx + dx >= NX || G[n] || dx && dy && (G[c + dx] || G[c + dy * NX])) continue; const w = g[c] + (dx && dy ? 1.414 : 1); if (w < g[n] - 1e-4) { g[n] = w; from[n] = c; push([w + h(n), n]); } } }
      const P = []; for (let c = near; c !== -1; c = from[c]) P.push([X0 + (c % NX + .5) * C, Y0 + ((c / NX | 0) + .5) * C]); P.reverse(); if (near === e) P[P.length - 1] = z; const out = []; let i = 0; while (i < P.length - 1) { let j = Math.min(P.length - 1, i + 60); while (j > i + 1 && !this.clear(...P[i], ...P[j])) j--; out.push(P[j]); i = j; } return out.length ? out : [P[0]];
    }
    near(L, x, y, f = () => true) { let b = -1, d = 1e9; L.forEach((o, i) => { const q = Math.hypot(o.x - x, o.y - y); if (q < d && f(o)) { d = q; b = i; } }); return b; }
    // where one stands to go in
    door(b) { if (FLAT[b.k]) return [b.x, b.y + FLAT[b.k][1] / 2]; const a = SIZE[b.k][0]; return [b.x - UX * a / 2 - .65, b.y - UY * a / 2 + .7]; }
    middle(b) { if (FLAT[b.k]) return [b.x, b.y]; const [A, B] = SIZE[b.k]; return [b.x + (B - A) / 2 * UX, b.y - (A + B) / 2 * UY]; }
    corners(b, m = 0) { if (FLAT[b.k]) { const [w, h] = FLAT[b.k].map(v => v / 2 + m); return [[b.x - w, b.y + h], [b.x + w, b.y + h], [b.x + w, b.y - h], [b.x - w, b.y - h]]; } const [A, B] = SIZE[b.k]; return [[b.x, b.y + m], [b.x + B * UX + m, b.y - B * UY], [b.x + (B - A) * UX, b.y - (A + B) * UY - m], [b.x - A * UX - m, b.y - A * UY]]; }
  }
  const out = { Land, PLOT, SIZE, FLAT, VALLEY: { W, H, X0, Y0, S, SX, SY, water, road, line, wave } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
