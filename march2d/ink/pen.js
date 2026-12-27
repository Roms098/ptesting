// The pen: one thin, slightly shaky ink line on a canvas. Everything in the picture is drawn with it.
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), css = (c, a = 1) => `rgba(${c.map(Math.round).join()},${a})`;
let s = 11; export const seed = n => { s = n % 2147483647 || 1; }, R = (a = 0, b = 1) => { s = s * 16807 % 2147483647; return a + (s - 1) / 2147483646 * (b - a); }, pick = a => a[Math.floor(R(0, a.length - .001))];
export const MOODS = { // paper, ink and sky of an hour. glow: how much the lights shine
  dusk: { name: 'Burning dusk', top: hex('#1a0b10'), mid: hex('#54191a'), low: hex('#c0562a'), paper: hex('#231518'), ink: hex('#ecd6b4'), far: hex('#7e3324'), glow: 1, stars: .2, moon: hex('#e8b088'), dark: hex('#120a0c'), k: .92 },
  night: { name: 'Dead of night', top: hex('#05070d'), mid: hex('#0d1422'), low: hex('#26344a'), paper: hex('#10151f'), ink: hex('#d6d9d6'), far: hex('#2c3a4f'), glow: 1.15, stars: 1, moon: hex('#dfe6e6'), dark: hex('#080a10'), k: .8 },
  ash: { name: 'Ash morning', top: hex('#6f6a66'), mid: hex('#a0968a'), low: hex('#cdbfa6'), paper: hex('#c9bca6'), ink: hex('#1b1412'), far: hex('#7d746a'), glow: .55, stars: 0, moon: hex('#eadfc8'), dark: hex('#7b6c5d'), k: 1 } };
export class Pen {
  constructor(c) { this.c = c; this.M = MOODS.dusk; this.shake = .55; }
  col(n) { const M = this.M; return n === 'paper' ? css(M.paper) : n === 'ink' ? css(M.ink) : n === 'dark' ? css(M.dark) : css(mix(M.paper, hex(n), M.k)); }
  path(p, close, j = this.shake) { // a hand-drawn way through the points
    const c = this.c, q = []; const n = p.length; for (let i = 0; i < (close ? n : n - 1); i++) { const a = p[i], b = p[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.min(9, Math.round(l / 13))); for (let m = 0; m < k; m++) { const t = m / k, e = m ? j : j * .4; q.push([a[0] + (b[0] - a[0]) * t + R(-e, e), a[1] + (b[1] - a[1]) * t + R(-e, e)]); } } if (!close) q.push(p[n - 1]);
    c.beginPath(); c.moveTo(q[0][0], q[0][1]); for (let i = 1; i < q.length; i++) c.lineTo(q[i][0], q[i][1]); if (close) c.closePath();
  }
  curve(p, close) { const c = this.c, n = p.length; c.beginPath(); if (close) { const m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s0 = m(p[n - 1], p[0]); c.moveTo(...s0); for (let i = 0; i < n; i++) c.quadraticCurveTo(...p[i], ...m(p[i], p[(i + 1) % n])); c.closePath(); } else { c.moveTo(...p[0]); for (let i = 1; i < n - 1; i++) { const e = i === n - 2 ? p[n - 1] : [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2]; c.quadraticCurveTo(...p[i], ...e); } if (n === 2) c.lineTo(...p[1]); } }
  ink(w = .9, a = 1, col = 'ink') { const c = this.c; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.globalAlpha = a; c.strokeStyle = this.col(col); c.stroke(); c.globalAlpha = 1; }
  wash(col = 'paper', a = 1) { const c = this.c; c.globalAlpha = a; c.fillStyle = this.col(col); c.fill(); c.globalAlpha = 1; }
  line(p, w = .9, a = 1) { this.path(p); this.ink(w, a); } bend(p, w = .9, a = 1) { this.curve(p.map(q => [q[0] + R(-.3, .3), q[1] + R(-.3, .3)])); this.ink(w, a); }
  shape(p, fill = 'paper', w = .9, a = 1) { this.path(p, 1); this.wash(fill); if (w) this.ink(w, a); } blob(p, fill = 'paper', w = .9, a = 1) { this.curve(p, 1); this.wash(fill); if (w) this.ink(w, a); }
  box(x, y, w, h, fill = 'paper', lw = .9, a = 1) { this.shape([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], fill, lw, a); }
  oval(x, y, rx, ry, fill = 'paper', w = .9, r = 0) { const c = this.c; c.beginPath(); c.ellipse(x, y, rx, ry, r, 0, 6.2832); this.wash(fill); if (w) this.ink(w); }
  hatch(p, gap = 3, ang = -.9, w = .5, a = .5) { // shading: thin lines inside a shape
    const c = this.c, xs = p.map(q => q[0]), ys = p.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, r = Math.hypot(x1 - x0, y1 - y0) / 2 + 2; c.save(); c.beginPath(); p.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); c.closePath(); c.clip(); const dx = Math.cos(ang), dy = Math.sin(ang); c.beginPath();
    for (let d = -r; d < r; d += gap * R(.7, 1.3)) { const a0 = -r * R(.6, 1), a1 = r * R(.6, 1), ox = cx - dy * d, oy = cy + dx * d; c.moveTo(ox + dx * a0, oy + dy * a0); c.lineTo(ox + dx * a1 + R(-.6, .6), oy + dy * a1); } this.ink(w, a); c.restore(); }
}
