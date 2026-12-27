// The island: how high the ground is, where water runs, what grows where, the old tunnel. Metres; x east, y south. The same every time.
(function (G) {
const { P } = G, R = 460, cl = P.clamp, sm = t => { t = cl(t); return t * t * (3 - 2 * t); }, LAKE = { x: 40, y: -130, r: 46 }, TUNNEL = { x: -165, y: -150, w: 15, l: 46, h: 8.5, z: 9 }, SWAMP = { x: 205, y: 165, r: 125 };
const HATCH = [[-60, 90], [118, -30], [-62, 222]];
const river = y => LAKE.x - 8 + Math.sin((y + 130) * .0135) * 62 + Math.sin(y * .041) * 12, wide = y => 6 + cl((y + 130) / 500) * 9;
const wet = (x, y) => { let d = Math.hypot(x - LAKE.x, (y - LAKE.y) * 1.15) - LAKE.r - (P.noise(x * .05, y * .05, 5) - .5) * 16; if (y > LAKE.y) d = Math.min(d, Math.abs(x - river(y)) * .86 - wide(y)); return d; }; // metres to fresh water, less than 0 in it
const inside = (x, y, m = 0) => Math.abs(x - TUNNEL.x) < TUNNEL.w / 2 + 2 + m && Math.abs(y - TUNNEL.y) < TUNNEL.l / 2 + 2 + m;
function height(x, y) {
  const r = Math.hypot(x, y * .98), shore = 392 + (P.fbm(x * .008 + 9, y * .008, 3, 2) - .5) * 130, d = shore - r; let h = d < 0 ? Math.max(-9, d * .09) : 5.2 * sm(d / 90) + .35 * Math.min(1, d / 12); if (d > 0) { const k = sm(d / 120); h += (P.fbm(x * .013, y * .013, 4, 3) - .42) * 9 * k; const n = sm((-y - 120 + (P.noise(x * .012, 3, 8) - .5) * 90) / 170); h += n * k * (13 + P.fbm(x * .014, y * .014, 4, 12) * 30); const s = sm(1.25 - Math.hypot(x - SWAMP.x, y - SWAMP.y) / SWAMP.r); h = P.lerp(h, .55 + (P.fbm(x * .05, y * .05, 3, 21) - .5) * 3.4, s); h = Math.max(h, d < 30 ? -.2 : s > .2 ? -.8 : .5); }
  const w = wet(x, y); if (w < 26) { const bed = -1.7 + sm((w + 9) / 9) * 1.5 - cl((-w - 11) * .24, 0, 5); h = w < 0 ? Math.min(h, bed) : P.lerp(-.2, h, sm(w / 26)); }
  const e = Math.max(Math.abs(x - TUNNEL.x) - TUNNEL.w / 2 - 3, Math.abs(y - TUNNEL.y) - TUNNEL.l / 2 - 4); if (e < 22) h = P.lerp(TUNNEL.z, h, sm(e / 22)); return h;
}
const salt = (x, y) => height(x, y) < 0 && wet(x, y) > 4 && Math.hypot(x - SWAMP.x, y - SWAMP.y) > SWAMP.r * 1.1;
function biome(x, y) { if (height(x, y) < 1.1 && Math.hypot(x, y) > 300 && Math.hypot(x - SWAMP.x, y - SWAMP.y) > SWAMP.r) return 'shore'; if (Math.hypot(x - SWAMP.x, y - SWAMP.y) < SWAMP.r * 1.05) return 'swamp'; const n = (P.noise(x * .011, y * .011, 8) - .5) * 90; if (-y + n > 175) return 'high'; if (-x + n > 95 || P.noise(x * .02, y * .02, 33) > .74) return 'forest'; return 'plain'; }
// the nearest fresh water
function fresh(x, y) { let b = null, m = 1e9; for (let r = 0; r < 260 && r < m + 5; r += 4) for (let a = 0; a < 6.283; a += r ? Math.max(.12, 3 / r) : 7) { const u = x + Math.cos(a) * r, v = y + Math.sin(a) * r; if (r < m && height(u, v) < -.12 && !salt(u, v)) { b = [u, v]; m = r; } } return b || [river(100), 100]; }
// what grows: a share for each kind of land, one seeded list for every square of 12 m
const C = 12, GROW = { plain: { fern: 7, big: 2.2, cycad: .35, treefern: .34, rock: .22, ginkgo: .12, puzzle: .08, conifer: .42, log: .05 }, forest: { fern: 4, big: 2.2, conifer: 1.5, puzzle: .4, treefern: .62, ginkgo: .16, rock: .16, log: .2 }, swamp: { reed: 4.4, big: 1, treefern: .95, fern: 2, conifer: .14, log: .18 }, high: { fern: 2.6, conifer: .5, puzzle: .3, rock: .75, big: .6, cycad: .4 }, shore: { rock: .3, log: .12, fern: .4, cycad: .1 } };
const SOLID = { conifer: .55, puzzle: .6, treefern: .32, ginkgo: .55, rock: 1.1 }, FOOD = { fern: 'leaf', big: 'leaf', cycad: 'fruit', reed: 'stem' }, cells = new Map();
function cell(i, j) {
  const k = i + ',' + j; let L = cells.get(k); if (L) return L; L = []; const r = P.rng((i * 73856093 ^ j * 19349663) >>> 0), cx = (i + .5) * C, cy = (j + .5) * C, h0 = height(cx, cy); if (h0 > -3) { const M = GROW[biome(cx, cy)], bank = wet(cx, cy), thick = .55 + P.fbm(cx * .03, cy * .03, 3, 40) * .95; for (const t in M) { let n = M[t] * (SOLID[t] ? 1 : thick); if (t === 'fern' || t === 'big') { const q = P.noise(cx * .035, cy * .035, 61); n *= q < .36 ? .25 : 1; } if (t === 'cycad') n *= HATCH.some(q => Math.hypot(q[0] - cx, q[1] - cy) < 72) ? 0 : P.noise(cx * .02, cy * .02, 71) > .56 ? 2.6 : 0; n = Math.floor(n + r()); for (let q = 0; q < n; q++) L.push([t, i * C + r() * C, j * C + r() * C]); } if (bank > -2 && bank < 9) for (let q = 0; q < 3; q++) if (r() < .6) L.push(['reed', i * C + r() * C, j * C + r() * C]);
    L = L.map(([t, x, y], n) => { const h = height(x, y), s = .78 + r() * .5; return { k: t, x, y, h, s: t === 'rock' ? .35 + r() * r() * 1.7 : s, a: r() * 6.283, v: r() * 3 | 0, id: k + ':' + n, food: FOOD[t] || null, r: 0 }; }).filter(t => (t.k === 'reed' ? t.h > -.5 && t.h < 2.2 : t.h > .15) && !inside(t.x, t.y, SOLID[t.k] ? 3 : 0) && !(SOLID[t.k] && HATCH.some(q => Math.hypot(q[0] - t.x, q[1] - t.y) < 6))); for (const t of L) if (SOLID[t.k]) t.r = SOLID[t.k] * t.s; }
  cells.set(k, L); if (cells.size > 6000) cells.delete(cells.keys().next().value); return L;
}
function near(x, y, r, want) { const o = []; for (let j = Math.floor((y - r) / C); j <= Math.floor((y + r) / C); j++) for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (const t of cell(i, j)) { const dx = t.x - x, dy = t.y - y; if (dx * dx + dy * dy < r * r && (!want || want(t))) o.push(t); } return o; }
// how tall the leaves stand here, in metres
const cover = (x, y) => { let h = 0; for (const t of near(x, y, 2.3)) { const d = Math.hypot(t.x - x, t.y - y), H = { big: 1.7, fern: .75, cycad: 1.4, reed: 1.5 }[t.k]; if (H && d < (t.k === 'big' ? 2.2 : 1.3) * t.s) h = Math.max(h, H * t.s); } return h; };
// out of trunks, rocks and walls
function push(x, y, r) { for (const t of near(x, y, r + 2.4, t => t.r)) { const dx = x - t.x, dy = y - t.y, d = Math.hypot(dx, dy) || .01, m = t.r + Math.min(r, 1.2) * .7; if (d < m) { x = t.x + dx / d * m; y = t.y + dy / d * m; } } const T = TUNNEL, u = x - T.x, v = y - T.y, hw = T.w / 2, hl = T.l / 2; r = Math.min(r, 1.6);
  if (Math.abs(v) < hl + r) for (const s of [-1, 1]) { const e = u - s * hw; if (Math.abs(e) < r + .01) x = T.x + s * hw + (e * s < 0 ? -s * r : s * r); } if (Math.abs(u) < hw + r && Math.abs(v + hl) < r) y = T.y - hl + (v + hl < 0 ? -r : r); return [x, y]; }
const slope = (x, y) => [height(x + .6, y) - height(x - .6, y), height(x, y + .6) - height(x, y - .6)].map(v => v / 1.2);
const Isle = { R, LAKE, TUNNEL, SWAMP, HATCH, river, wet, height, salt, biome, fresh, near, cover, push, inside, slope, cell, C }; G.Isle = Isle; if (typeof module !== 'undefined') module.exports = Isle;
})(typeof window !== 'undefined' ? window : globalThis);
