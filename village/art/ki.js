// STUDY: ki, painted over a finished picture. Every pixel gets one value (shape times rising noise), cut into flat see-through bands. Never drawn as a gradient.
const KI = { amber: [[120, 34, 12], [236, 92, 26], [255, 186, 84], [255, 246, 216]], azure: [[28, 60, 150], [54, 132, 226], [128, 208, 255], [236, 250, 255]], crimson: [[86, 10, 30], [178, 24, 34], [246, 84, 54], [255, 224, 190]], jade: [[14, 78, 66], [38, 156, 112], [130, 224, 164], [238, 255, 232]] };
const glow = (b, x, y, c, a, soft) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= b.w || y >= b.h) return; const o = P.unpack(b.px[y * b.w + x]); b.px[y * b.w + x] = P.col([0, 1, 2].map(k => { const add = 255 - (255 - o[k]) * (255 - c[k] * a) / 255, mix = o[k] + (c[k] - o[k]) * a; return P.clamp(soft ? add : (add + mix) / 2, 0, 255); })); };
// Fire that follows the body's outline: each pixel looks down for the body below it, the noise climbs, the top tears off.
function aura(b, s, X, Y, t, k, cols) {
  if (k < .06) return; const L = 5 + k * 25, on = (x, y) => { x = Math.round(x + s.ax); y = Math.round(y + s.ay); return x >= 0 && y >= 0 && x < s.w && y < s.h && (s.px[y * s.w + x] >>> 24) > 0; };
  for (let y = -84 - k * 22; y <= 6; y++) for (let x = -34; x <= 34; x++) {
    const body = on(x, y); let v = 0; if (body) { const rim = !on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1); if (rim) glow(b, X + x, Y + y, cols[2], .3 + k * .6); else if (k > .5) glow(b, X + x, Y + y, cols[1], (k - .5) * .28); continue; }
    for (let j = 0; j < L; j += 2) { const q = 1 - j / L, w = (P.noise(x * .07 + 9, (y + j) * .05 + t * 3.1, 3) - .5) * j * .8; let near = 0; for (const d of [0, -2, 2, -4, 4]) if (on(x + w + d, y + j)) { near = 1 - Math.abs(d) * .15; break; } if (near) { v = Math.max(v, q * near); break; } }
    if (!v) continue; v = v * (.62 + k * .5) + (P.noise(x * .16, y * .075 + t * 7.5, 7) - .5) * 1.05 * (1.2 - v * .95); const i = v > .92 ? 3 : v > .68 ? 2 : v > .46 ? 1 : v > .3 ? 0 : -1; if (i >= 0) glow(b, X + x, Y + y, cols[i], [.3, .46, .6, .74][i], i === 0);
  }
}
// Ki in the weapon: a white-hot line with flame streaming off it, longer than the iron, always towards the back of the swing.
function edge(b, A, B, t, k, cols, drift = [0, -1]) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, full = L + 5 + k * 9; for (let i = -3; i <= full; i += .7) { const u = Math.max(0, i) / full, x = A[0] + ux * i, y = A[1] + uy * i, wide = (1 - u * .55) * (3 + k * 9);
    for (let j = 0; j < wide; j += .7) { const v = 1 - j / wide + (P.noise(i * .22 - t * 5, j * .3 - t * 9, 6) - .5) * 1.1 - Math.max(0, u - .8) * 2; if (v < .3) continue; glow(b, x + drift[0] * j, y + drift[1] * j, cols[v > .85 ? 2 : v > .55 ? 1 : 0], v > .85 ? .7 : .45, v < .55); }
    if (u < .97) for (const s of [-1, 0, 1]) glow(b, x - uy * s, y + ux * s, cols[s ? 2 : 3], s ? .75 : .97); }
}
// The path the edge really took: the space between where it was and where it is.
function sweep(b, tr, cols, a, ext) { for (let n = 1; n < tr.length; n++) { const [A, B] = tr[n - 1], [C, D] = tr[n], age = n / (tr.length - 1), st = Math.max(4, Math.ceil(Math.hypot(D[0] - B[0], D[1] - B[1]) * 1.6)); for (let i = 0; i < st; i++) { const u = i / st, p = [P.lerp(A[0], C[0], u), P.lerp(A[1], C[1], u)], q = [P.lerp(B[0], D[0], u), P.lerp(B[1], D[1], u)], L = Math.hypot(q[0] - p[0], q[1] - p[1]) + ext, ang = Math.atan2(q[1] - p[1], q[0] - p[0]), f = (age - 1 / (tr.length - 1)) + u / (tr.length - 1); for (let j = 0; j < 1; j += .7 / L) { const v = f * (.35 + .65 * j) + (P.noise(j * 7, (n + u) * 2, 5) - .5) * .35; if (v < .28) continue; glow(b, p[0] + Math.cos(ang) * L * j, p[1] + Math.sin(ang) * L * j, cols[v > .82 ? 3 : v > .58 ? 2 : 1], a * (v > .58 ? .8 : .42)); } } } }
// The cut itself, like one brush stroke: thin at both ends, white inside, colour at its back.
function stroke(b, at, dir, R, from, to, h0, h1, cols, a, wide = 6) {
  const n = 90; for (let i = 0; i <= n; i++) { const u = i / n, th = from + (to - from) * u, w = Math.sin(Math.PI * u ** .8) * wide; for (let j = 0; j <= w; j += .5) { const r = R - j / M, p = at(Math.sin(dir + th) * r, Math.cos(dir + th) * r), z = (h0 + (h1 - h0) * u) * M, q = w ? j / w : 0; if (q > .72 && P.noise(i * .5, j, 3) > .5) continue; glow(b, p[0], p[1] - z, q < .34 ? cols[3] : q < .62 ? cols[2] : cols[1], a * (q < .62 ? .95 : .6)); } }
}
function ring(b, x, y, R, k, cols) { const n = Math.ceil(R * 7); for (let i = 0; i < n; i++) { const a = i / n * 6.2832, w = 1 + 3 * (1 - k) * (.5 + P.noise(Math.cos(a) * 3 + 5, Math.sin(a) * 3 + 5, 2)); if (P.noise(Math.cos(a) * 5 + 9, Math.sin(a) * 5 + k * 3, 8) < k * .62) continue; for (let j = 0; j < w; j++) glow(b, x + Math.cos(a) * (R - j), y + Math.sin(a) * (R - j) * DEEP, cols[j < 1 ? 3 : 2], (1 - k) * .85); } }
