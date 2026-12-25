// Five giants drawn with Codixel's core, 16 px to a tile. Origin = ground under the middle.
const P = require(require('os').homedir() + '/.claude/skills/codixel/core/pixel.js');
{ const c0 = P.col; P.col = c => typeof c === 'string' ? c0([1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))) : c0(c); }
const W = 168, H = 150, OX = -78, OY = -140, TAU = Math.PI * 2, N = 12;
const buf = () => { const b = new P.Buf(W, H); b.ox = OX; b.oy = OY; return b; };
const cap = P.cap, ell = P.ell;
const on = (dst, src, d = 0) => dst.sprite(src, OX - d, OY - d);
const edge = (dst, b, cols) => on(dst, P.selout(P.rimLight(b, cols), cols[2], cols[0]), 1);
function part(dst, prims, cols, o = {}) { const b = buf(); P.solid(b, prims, cols, { ambient: 0.2, ...o }); if (o.after) o.after(b); edge(dst, b, cols); }
const inside = (pts, x, y) => { let r = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [c, d] = pts[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) r = !r; } return r; };
// A flat part: a mask, and a value 0..1 for each pixel
function flat(dst, pts, cols, val, o = {}) { const b = buf(), x0 = Math.min(...pts.map(p => p[0])), x1 = Math.max(...pts.map(p => p[0])), y0 = Math.min(...pts.map(p => p[1])), y1 = Math.max(...pts.map(p => p[1])); for (let y = Math.floor(y0); y <= y1; y++) for (let x = Math.floor(x0); x <= x1; x++) if (inside(pts, x + .5, y + .5)) b.pset(x, y, cols[P.band(val(x, y), cols.length, x, y, .3)]); const s = P.smoothEdge(b); s.ox = OX; s.oy = OY; if (o.after) o.after(s); if (o.raw) on(dst, s); else edge(dst, s, cols); }
// A leg that walks: foot path from the phase, knee from ik
let go = 1; // 0 stands still, 1 walks
function step(ph, stride, lift, duty = .62) { stride *= go; lift *= go; ph = ((ph % 1) + 1) % 1; if (ph < duty) return [stride * (0.5 - ph / duty), 0]; const u = (ph - duty) / (1 - duty); return [stride * (-0.5 + P.ease.sine(u)), -Math.sin(u * Math.PI) * lift]; }
const curve = (a, b, c, d, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [0, 1].map(k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]); });
const tube = (pts, r0, r1) => pts.slice(1).map((p, i) => cap(...pts[i], ...p, r0 + (r1 - r0) * i / (pts.length - 1), r0 + (r1 - r0) * (i + 1) / (pts.length - 1)));

const olive = P.hueRamp(8, { hue: 62, sat: .3, light: [.09, .6], shift: 45 }), stone = P.hueRamp(8, { hue: 80, sat: .16, light: [.08, .6], shift: 70 });
const moss = P.hueRamp(7, { hue: 95, sat: .48, light: [.1, .58], shift: 60 }), bark = P.hueRamp(5, { hue: 26, sat: .35, light: [.1, .42] });
let shellCache = null, treeCache = [];
// s: { t: 0..1 through the loop, go, up: 0 asleep to 1 standing, pose: wind | strike | charge, eye: 0 shut to 1 open }
function mossback(s) {
  const t = s.t, up = s.up ?? 1, wind = s.pose === 'wind', hit = s.pose === 'strike', b = buf(), br = Math.sin(t * TAU) * 1, y0 = Math.round(br * .6 + (1 - up) * 13 + (wind ? -4 : hit ? 5 : 0)), T = t; go = s.go;
  const leg = (x, ph, back) => { const [dx, dy] = step(T + ph, 14, 5), fx = x + dx, cols = back ? olive.slice(0, 6) : olive; part(b, [cap(x, -26 + y0, (x + fx) / 2 + 1, -13 + dy * .5, 9, 8), cap((x + fx) / 2 + 1, -13 + dy * .5, fx, -5 + dy, 8, 7), ell(fx + 1, -3.4 + dy, 9, 4)], cols, { dark: back ? .62 : 1, after: s => { for (const k of [-5, 0, 5]) { s.pset(fx + k + 2, -2 + dy, cols[1]); s.pset(fx + k + 3, -1 + dy, stone[6]); s.pset(fx + k + 4, -1 + dy, stone[6]); } } }); };
  leg(-19, .5, 1); leg(26, 0, 1);
  part(b, [cap(-38, -19 + y0, -47, -11 + y0 + br, 4, 1)], olive);
  // Neck and head: heavy brow, hooked beak, folds of skin
  const hy = -21 + br + (1 - up) * 13 + (wind ? -15 : hit ? 9 : 0), hx = hit ? 5 : wind ? -4 : 0;
  part(b, [cap(28, -25 + y0, 42 + hx, (-24 + y0 + hy) / 2 - 1, 9, 7), cap(42 + hx, (-24 + y0 + hy) / 2 - 1, 52 + hx, hy, 7, 7)], olive, { shade: (x, y) => (Math.round(x * .9 + y * .25) % 5 === 0 && x < 50 ? .62 : 1) });
  part(b, [ell(55 + hx, hy, 9, 7.5), cap(58 + hx, hy + 1, 66 + hx, hy + 3, 6, 3.6), cap(66 + hx, hy + 3, 68 + hx, hy + 6, 2.6, 1.2), ell(57 + hx, hy - 5, 5, 3)], olive, { after: s => { for (let x = 57; x < 68; x++) s.pset(x + hx, Math.round(hy + 5 - (x > 63 ? 0 : (63 - x) * .3)), olive[0]); if (up < .3) s.rect(60 + hx, hy - 2, 64 + hx, hy - 1, olive[0]); else { s.rect(60 + hx, hy - 4, 64 + hx, hy - 1, olive[0]); s.rect(61 + hx, hy - 3, 63 + hx, hy - 1, '#ffb43c'); s.pset(61 + hx, hy - 3, '#ffe27a'); } s.pset(66 + hx, hy + 1, olive[1]); } });
  // Trees first, so the moss covers their feet
  const wob = Math.sin(t * TAU) * .6;
  [[-20, 24, 13, 3], [12, 21, 9, 8], [-3, 30, 7, 5], [26, 15, 6, 12]].forEach(([x, , h, seed], i) => { const s = buf(), top = -20 - Math.sqrt(Math.max(0, 1 - (x / 42) ** 2)) * 40 + 4 + y0; P.branchTree(s, { x, base: top, trunk: h, width: i ? 2 : 3, depth: i ? 2 : 3, spread: .6, up: .2, clumpR: i ? [3, 5] : [4, 6], cols: moss, bark, seed, wind: { phase: t, amp: .5, flutter: .2 } }); on(b, s); });
  if (!shellCache) {
    const s = buf(), rock = P.rockHeight({ sx: 19, sy: 15, seed: 6, crack: .13, tilt: 1.5, warp: 3 });
    const dome = (x, y) => { const u = x / 43, v = (y + 20) / 42, d = 1 - u * u - v * v; return Math.sqrt(Math.max(.02, d)); };
    P.surface(s, { height: (x, y) => rock(x, y) * .75 + dome(x, y) * 6.5, relief: 2.6, gain: 1.35, ambient: .22, cols: stone, moss, mossUp: .3, mossCut: .42, x0: -44, x1: 44, y0: -64, y1: -14, mask: (x, y) => { const u = x / 43, v = (y + 20) / 42; return y < -20 ? u * u + v * v < 1 : u * u + ((y + 20) / 6) ** 2 < 1; } });
    const c = P.smoothEdge(P.cleanup(s, { tol: 20 })); c.ox = OX; c.oy = OY;
    // The lip of the shell, and moss hanging off it
    for (let x = -42; x < 43; x++) { const e = Math.sqrt(1 - (x / 43) ** 2) * 5; for (let y = -21; y < -20 + e; y++) if (c.get(x, y)) c.pset(x, y, stone[P.band(.42 - (y + 21) * .07 + ((x + 60) % 11 < 1 ? -.25 : 0) - (x + 40) * .002, 8, x, y)]); const n = P.noise(x * .3, 4, 9); if (n > .5) for (let k = 0; k < (n - .5) * 22; k++) c.pset(x, -21 + k, moss[k < 1 ? 5 : k < 3 ? 4 : 2]); }
    shellCache = P.selout(c, moss[3], stone[0]);
  }
  b.sprite(shellCache, OX - 1, OY - 1 + y0);
  for (const [x, y] of [[-29, -39], [-26, -38], [19, -51], [33, -34], [3, -33]]) { b.rect(x, y + y0, x + 2, y + 1 + y0, '#7dfbe0'); b.pset(x, y + 1 + y0, '#c9b58a'); }
  leg(-29, 0, 0); leg(17, .5, 0);
  return b;
}

const brick = P.hueRamp(8, { hue: 205, sat: .16, light: [.09, .66], shift: 60 }), shellR = P.hueRamp(8, { hue: 14, sat: .55, light: [.11, .66], shift: 45 }), roof = P.hueRamp(6, { hue: 355, sat: .3, light: [.1, .42], shift: 50 });
let hall = null;
function keeper(s) {
  const t = s.t, wind = s.pose === 'wind', hit = s.pose === 'strike', b = buf(), bob = Math.round(Math.sin(t * TAU * 2) * .8) + (wind ? -3 : hit ? 4 : 0); go = s.go;
  const leg = (hx, kx, ky, fx, ph, back) => { const [dx, dy] = step(t + ph, 12, 6), F = [fx + dx, -1 + dy], K = [kx + dx * .5, ky + dy * .6 + bob], c = shellR; part(b, [cap(hx, -21 + bob, ...K, 3.4, 2.8), ell(...K, 3, 3)], c, { dark: back ? .55 : .95 }); part(b, [cap(...K, (K[0] + F[0]) / 2 + Math.sign(kx) * 1.5, (K[1] + F[1]) / 2, 2.8, 2.2), cap((K[0] + F[0]) / 2 + Math.sign(kx) * 1.5, (K[1] + F[1]) / 2, ...F, 2.2, .7)], c, { dark: back ? .55 : 1 }); };
  leg(-20, -36, -34, -44, .3, 1); leg(20, 34, -32, 42, .8, 1);
  // The far claw
  if (!hall) {
    const s = buf(), body = [[-25, -24], [-25, -52], [-22, -52], [-22, -55], [-18, -55], [-18, -51], [-11, -51], [-11, -72], [11, -72], [11, -46], [15, -49], [18, -43], [23, -41], [24, -24]];
    const br = (x, y) => { const row = Math.floor((y + 200) / 5), ox = (row % 2) * 5, u = (x + 200 + ox) % 10, v = (y + 200) % 5, id = P.hash(Math.floor((x + 200 + ox) / 10), row, 3); return Math.min(u, 10 - u, 2) * .16 + Math.min(v, 5 - v, 1.6) * .2 + id * .3 + P.fbm(x * .12, y * .12, 2, 4) * .5; };
    P.surface(s, { height: br, relief: 2, gain: 1.5, ambient: .25, cols: brick, x0: -27, x1: 27, y0: -76, y1: -20, mask: (x, y) => inside(body, x + .5, y + .5), shade: (x, y) => (x > 4 && y < -46 ? .72 : x > 14 ? .75 : 1) * (y > -31 ? .75 : 1) * (.8 + .4 * P.fbm(x * .06, y * .06, 2, 8)) });
    for (const [x, y, w, h, l] of [[-19, -32, 6, 11, 1], [-2, -54, 4, 5, 1], [-4, -29, 8, 14, 0], [14, -31, 5, 9, 1]]) for (let j = 0; j < h; j++) for (let i = -1; i <= w; i++) { const Y = y - j, X = x + i, k = j - (h - w / 2), arch = k > 0 && Math.hypot(i + .5 - w / 2, k) > w / 2; const ar2 = k > 0 && Math.hypot(i + .5 - w / 2, k) > w / 2 + 1.3; if (ar2) continue; if (i < 0 || i === w || arch) s.pset(X, Y, brick[i < 0 ? 2 : 6]); else s.pset(X, Y, l ? (j < 3 ? '#8a3f24' : j < 6 ? '#e08a3c' : '#ffd27a') : j < 9 ? '#0f0d18' : '#191527'); if (l && (i === w >> 1 || j === 5) && i >= 0 && i < w && !arch) s.pset(X, Y, '#40222a'); }
    // Clock with no hands: it is blind
    P.solid(s, [ell(0, -66, 4.4, 4.4)], ['#8b7a55', '#b7a878', '#dccf9d', '#efe5bd']); for (const a of [0, 1, 2, 3]) s.pset(Math.cos(a * TAU / 4) * 3.2, -66 + Math.sin(a * TAU / 4) * 3.2, '#4a3a30');
    on(s, P.selout(s, brick[5], brick[0]), 1);
    // Roof with slates, one corner broken off
    const rf = [[-14, -71], [-7, -84], [-1, -92], [2, -92], [5, -86], [8, -87], [9, -79], [14, -71]];
    flat(s, rf, roof, (x, y) => { const r = Math.floor((y + 200) / 3), u = (x + 200 + (r % 2) * 2) % 4; return P.clamp(.72 - (x + 12) * .026 - ((y + 200) % 3 === 2 ? .25 : 0) - (u === 0 ? .14 : 0) + P.hash(Math.floor((x + 200 + (r % 2) * 2) / 4), r, 2) * .18); });
    s.line(0, -92, 0, -98, brick[4]); s.poly([[1, -98], [8, -96], [1, -94]], '#c8442f'); s.pset(5, -96, '#7d2b2b');
    // Ivy
    for (let i = 0; i < 46; i++) { const x = -24 + P.hash(i, 1) * 13, y = -26 - P.hash(i, 2) * 24 * (1 - (x + 24) / 16); if (s.get(x, y)) { s.pset(x, y, moss[4]); s.pset(x + 1, y, moss[2]); s.pset(x, y + 1, moss[2]); } }
    hall = s;
  }
  b.sprite(hall, OX, OY + bob);
  leg(-23, -45, -27, -55, .8, 0);
  const cr = [ell(0, -20 + bob, 33, 10.5), ell(-20, -20 + bob, 14, 8), ell(21, -20 + bob, 14, 8)];
  part(b, cr, shellR, { inflate: 9, after: s => { for (let x = -30; x < 31; x++) if (Math.abs(x) % 7 < 3) { const y = Math.round(-27 + bob + (x / 33) ** 2 * 7); if (s.get(x, y)) s.pset(x, y, shellR[7]); } for (let x = -26; x < 27; x++) { const y = Math.round(-13 + bob - (x / 30) ** 2 * 5); s.pset(x, y, shellR[1]); if (x % 6 === 0) { s.pset(x, y + 1, shellR[1]); s.pset(x, y + 2, shellR[1]); } } for (let i = 0; i < 26; i++) s.pset(-28 + P.hash(i, 5) * 56, -24 + bob + P.hash(i, 6) * 8, shellR[3]); } });
  leg(-14, -30, -25, -34, .05, 0); leg(12, 27, -23, 27, .55, 0);
  // Feelers in place of eyes
  for (const [y, l, q] of [[-24, 20, 0], [-21, 24, .3]]) { const w = Math.sin((t + q) * TAU) * 2, m = curve([29, y + bob], [36, y - 14], [44, y - 20 + w], [40 + l, y - 14 + w * 2], 24); for (const p of m) { b.pset(p[0], p[1] + 1, shellR[1]); b.pset(...p, shellR[6]); } }
  // The big claw
  const cy = (wind ? -56 : hit ? -7 : -26 + bob) + Math.sin(t * TAU), o = wind ? 6 : hit ? 0 : 1.5 + Math.sin(t * TAU) * 1.5, ey = wind ? -30 : hit ? -16 : -13 + bob;
  part(b, [cap(27, -19 + bob, 40, ey, 4.4, 4), cap(40, ey, 47, cy + 6, 4, 4.6)], shellR);
  part(b, [cap(53, cy - 6 - o, 62, cy - 14 - o, 4.4, 1), ell(52, cy - 4 - o, 5, 5)], shellR);
  part(b, [ell(49, cy, 9, 8), cap(53, cy, 66, cy - 6, 5.6, 1.2)], shellR, { after: s => { for (const x of [56, 59, 62]) s.pset(x, cy - 5 - (x - 56) * .45, shellR[7]); for (const [x, y] of [[45, -2], [48, -4], [46, 2], [51, 1]]) { s.pset(x, cy + y, shellR[7]); s.pset(x + 1, cy + y + 1, shellR[2]); } } });
  return b;
}

const snow = P.hueRamp(8, { hue: 218, sat: .3, light: [.16, .93], shift: 40, satDrop: .3 }), ice = ['#1d4f86', '#3d8fc9', '#7fcdf2', '#c9f2ff', '#ffffff'];
function stag(s) {
  const t = s.t, wind = s.pose === 'wind', low = s.pose === 'charge' || s.pose === 'strike', L = low ? 30 : 17, D = low ? .42 : .62, b = buf(), bob = Math.sin(t * TAU * 2) * (low ? 1.6 : .8), by = -50 + bob + (wind ? -3 : s.pose === 'strike' ? 4 : 0); go = s.go;
  // walk: left hind, left front, right hind, right front
  const hind = (ph, back) => { const [dx, dy] = step(t + ph, L, low ? 11 : 6, D), hx = -21, F = [-24 + dx, -5 + dy], hock = P.ik(-19, by + 13, ...F, 14, 17, -1), hk = Array.isArray(hock) ? hock : [hock.x, hock.y]; part(b, [cap(hx + 2, by + 1, -18, by + 13, 8, 5.5), cap(-18, by + 13, ...hk, 4.8, 2.4), cap(...hk, ...F, 2.5, 1.7)], snow, { dark: back ? .6 : 1, k: .6 }); part(b, [cap(...F, F[0] + 2.2, F[1] + 4, 1.9, 2)], snow.slice(0, 5), { dark: .8 }); };
  const fore = (ph, back) => { const [dx, dy] = step(t + ph, L, low ? 12 : 7, D), F = [17 + dx, -5 + dy], kn = P.ik(15, by + 11, ...F, 17, 17, 1), k = Array.isArray(kn) ? kn : [kn.x, kn.y]; part(b, [cap(15, by + 4, 15, by + 11, 6, 4.6), cap(15, by + 11, ...k, 4, 2.4), ell(...k, 2.6, 2.6), cap(...k, ...F, 2.2, 1.7)], snow, { dark: back ? .6 : 1, k: .6 }); part(b, [cap(...F, F[0] + 2, F[1] + 4, 1.9, 2)], snow.slice(0, 5), { dark: .8 }); };
  hind(.5, 1); fore(.75, 1);
  const nod = Math.sin(t * TAU * 2 + 1) * 1, hx = low ? 41 : wind ? 31 : 34, hy = by + (low ? -9 : wind ? -34 : -30) + nod, A = low ? 1.05 : wind ? -.25 : 0, sw = p => { const x = p[0] - hx, y = p[1] - hy; return [hx + x * Math.cos(A) - y * Math.sin(A), hy + x * Math.sin(A) + y * Math.cos(A)]; };
  // Antlers: frost-lit branches; the far one is darker
  const antler = (ox, dim) => { const m = buf(), base = [hx - 3 + ox, hy - 5], main = curve(base, [base[0] - 13, base[1] - 7], [base[0] - 15, base[1] - 20], [base[0] - 3, base[1] - 28], 22).map(sw), at = i => main[i]; const line = (pts, w0, w1) => pts.forEach((p, i) => { const w = w0 + (w1 - w0) * i / pts.length; m.blob(p[0], p[1], w / 2 + .3, ice[2]); }); line(main, 3.6, 1.4); for (const [i, dx, dy] of [[3, 9, -9], [8, -11, -6], [12, 9, -8], [16, -9, -8], [19, 7, -7]]) { const a = at(i); line(curve(a, [a[0] + dx * .6, a[1] + dy * .1], [a[0] + dx, a[1] + dy * .4], [a[0] + dx, a[1] + dy], 12).map(q => { const x = q[0] - a[0], y = q[1] - a[1]; return [a[0] + x * Math.cos(A) - y * Math.sin(A), a[1] + x * Math.sin(A) + y * Math.cos(A)]; }), 2.4, 1); } const s = P.smoothMask ? m : m; for (let y = OY; y < OY + H; y++) for (let x = OX; x < OX + W; x++) if (s.get(x, y)) { const up = !s.get(x - 1, y) || !s.get(x, y - 1), tip = P.clamp(Math.hypot(x - hx, y - hy) / 38); s.pset(x, y, ice[dim ? (up ? 1 : 0) : up ? (tip > .5 ? 4 : 3) : tip > .55 ? 3 : 2]); } on(b, P.outline(s, dim ? '#0f2440' : '#17477c'), 1); };
  antler(7, 1);
  part(b, [cap(-29, by - 5, -34, by + 2 + Math.sin(t * TAU) * 1.5, 3, 1.4)], snow);
  hind(0, 0); fore(.25, 0);
  part(b, [cap(-19, by + 2, -18, by + 12, 8.5, 5.8), cap(15, by + 2, 15, by + 11, 7, 4.9), ell(-15, by - 1, 15, 11.5, -.05), ell(1, by, 16, 10.5), ell(14, by - 2, 13, 13), cap(14, by - 6, hx - 5, hy + 4, 9.5, 5.5)], snow, { inflate: 13, k: 1.4, shade: (x, y) => 1 - P.clamp((y - by - 3) / 14) * .35 });
  // Mane: long locks down the chest
  for (let i = 0; i < 6; i++) { const u = i / 5, x = P.lerp(hx - 3, 19, u), y = P.lerp(hy + 10, by - 3, u), l = 13 + Math.sin(i * 2.3) * 2 + u * 5, s = Math.sin(t * TAU + i * .7) * 1; flat(b, [[x - 7, y - 4], [x + 3, y - 2], [x + 3 + s, y + l * .5], [x - 1 + s, y + l], [x - 5 + s * .5, y + l * .45]], snow, (X, Y) => .95 - (Y - y) / l * .3 - (X - x > 0 ? .14 : 0), { raw: i % 2 }); }
  // Head
  part(b, [cap(hx - 3, hy - 3, hx - 12, hy - 7, 2.6, .8)], snow);
  part(b, [ell(hx, hy, 6.4, 5.6), cap(hx + 2, hy + 1, hx + 14, hy + 7, 4.8, 2.8)], snow, { after: s => { s.rect(hx + 13, hy + 5, hx + 17, hy + 7, snow[1]); s.pset(hx + 13, hy + 5, snow[3]); for (let i = 0; i < 6; i++) s.pset(hx + 9 + i, hy + 8 + i * .35, snow[2]); s.rect(hx + 2, hy - 2, hx + 5, hy, snow[0]); s.pset(hx + 3, hy - 2, '#8fdcff'); s.pset(hx + 4, hy - 2, '#ffffff'); } });
  antler(0, 0);
  // Snow lying on its back
  for (let x = -26; x < 12; x++) { let y = -78; while (y < by && !b.get(x, y)) y++; if (P.noise(x * .25, 2, 3) > .42) { b.pset(x, y, '#fdfeff'); b.pset(x, y + 1, snow[7]); } }
  return b;
}

const glass = P.hueRamp(8, { hue: 288, sat: .5, light: [.13, .86], shift: 50, satDrop: .25 }), rose = P.hueRamp(6, { hue: 320, sat: .55, light: [.2, .82], shift: 40 });
function shard(b, x0, y0, x1, y1, w, cols, d = 0) { const a = Math.atan2(y1 - y0, x1 - x0), nx = -Math.sin(a), ny = Math.cos(a), mx = x0 + (x1 - x0) * .3, my = y0 + (y1 - y0) * .3; flat(b, [[x0, y0], [mx + nx * w, my + ny * w], [x1, y1], [mx - nx * w, my - ny * w]], cols, (x, y) => { const s = (x + .5 - x0) * nx + (y + .5 - y0) * ny, u = Math.hypot(x - x0, y - y0) / Math.hypot(x1 - x0, y1 - y0), lit = (nx * .6 + ny * .7) < 0 ? s > 0 : s < 0; return P.clamp((lit ? .78 : .36) + u * .2 - d); }); }
function watcher(s) {
  const t = s.t, o = s.eye ?? 1, wind = s.pose === 'wind', hit = s.pose === 'strike', b = buf(), bob = Math.sin(t * TAU) * 1, by = -56 + bob + (wind ? -2 : hit ? 5 : 0); go = s.go;
  const leg = (x, ph, back) => { const [dx, dy] = step(t + ph, 22, 11), F = [x + dx, -3 + dy], q = P.ik(x - 2, by + 8, ...F, 24, 27, -1), k = Array.isArray(q) ? q : [q.x, q.y], c = back ? glass.slice(0, 6) : glass, o = { dark: back ? .6 : 1 }; part(b, [cap(x - 2, by + 6, ...k, 4.4, 2)], c, o); part(b, [cap(...k, ...F, 1.7, 1.5), ell(...k, 2.6, 2.6)], c, o); for (const [a, l] of [[8, 2], [6, 3], [-5, 2]]) b.line(F[0], F[1] + 1, F[0] + a, F[1] + l, c[back ? 2 : 5]); };
  leg(8, .5, 1);
  // Tail: a fan of long splinters
  for (const [i, x, y, l] of [[0, -50, -10, 0], [1, -55, 0, 0], [2, -51, 10, 0], [3, -43, 18, 0]]) shard(b, -12, by + 1 + i, x, by + y + Math.sin(t * TAU + i * .6) * 1.2, 4.6, i % 2 ? rose : glass, i % 2 ? .02 : .1);
  // Body: cut like a gem, each facet its own flat tone
  const m = buf(); P.solid(m, [ell(-2, by, 19, 12.5, -.12), ell(9, by - 3, 11, 10)], glass);
  const cell = {}; for (let y = -80; y < -36; y++) for (let x = -30; x < 30; x++) if (m.get(x, y)) { const v = P.voronoi(x / 8.5, (y - Math.round(bob)) / 7.5, 12), k = v.cx + ',' + v.cy; if (cell[k] == null) { const px = v.cx * 8.5, py = v.cy * 7.5 + bob; cell[k] = P.clamp(.5 - (px / 26) * .26 - ((py - by) / 13) * .32 + (P.hash(v.cx * 3.1, v.cy * 5.7, 2) - .5) * .42, .08, .95); } m.pset(x, y, v.edge < .09 ? glass[Math.min(7, Math.round(cell[k] * 7) + 1)] : glass[P.band(cell[k], 8, x, y, .25)]); }
  // folded wing of splinters
  edge(b, m, glass);
  for (let i = 0; i < 4; i++) shard(b, 5 - i * 2, by - 5 + i * 2.6, -24 + i * 3, by - 1 + i * 3.4, 3.4, i % 2 ? glass : rose, .06);
  leg(-3, 0, 0);
  // Neck of glass beads, then the eye
  const hx = (hit ? 47 : wind ? 19 : 25) + Math.sin(t * TAU) * .6, hy = by - 38 + bob * .5 + (wind ? -9 : hit ? 44 : 0), nk = hit ? curve([13, by - 5], [22, by - 24], [44, by - 22], [hx - 6, hy - 9], 9) : curve([13, by - 5], [32, by - 10], [6, by - 24], [hx - 3, hy + 8], wind ? 11 : 9); nk.forEach((p, i) => part(b, [ell(...p, 4.6 - i * .12, 3.9 - i * .1)], glass, { gloss: .4, dark: 1.35 }));
  for (const [a, l] of [[-2.75, 24], [-2.3, 30], [-1.85, 31], [-1.4, 25]]) shard(b, hx + Math.cos(a) * 8, hy + Math.sin(a) * 8, hx + Math.cos(a) * l, hy + Math.sin(a) * l, 3.4, rose);
  shard(b, hx + 8, hy + 5, hx + 27, hy + 8, 3.6, glass.slice(0, 6));
  part(b, [ell(hx, hy, 12.5, 12.5)], glass, { gloss: .3 });
  part(b, [ell(hx + 1.5, hy, 9.4, 9.2)], ['#6c5a86', '#a898bd', '#d9cde6', '#f4ecff', '#ffffff'], { ambient: .55 });
  const lk = Math.sin(t * TAU) * 1.2; for (let y = -7; y <= 7; y++) for (let x = -7; x <= 7; x++) { const d = Math.hypot(x, y), X = hx + 3.5 + lk + x, Y = hy + y; if (d < 5.9) { const ray = P.noise(Math.atan2(y, x) * 3.2 + 9, 1, 4); b.pset(X, Y, d > 5 ? '#4a1466' : d > 3.4 ? (ray > .5 ? '#e066ff' : '#a92fd0') : (ray > .45 ? '#ff9df0' : '#d04fe8')); } if (Math.abs(x) < 1.9 * Math.sqrt(Math.max(0, 1 - (y / 5.2) ** 2))) b.pset(X, Y, '#180a26'); }
  b.rect(hx + lk, hy - 5, hx + 2 + lk, hy - 2, '#ffffff'); b.pset(hx + 6 + lk, hy + 3, '#ffe0ff');
  // The lids: two shells of glass that close to a line
  if (o < 1) { const k = buf(); P.solid(k, [ell(hx + 1.5, hy, 10.4, 10.2)], glass, { gloss: .35 }); for (let y = -12; y <= 12; y++) for (let x = -11; x <= 13; x++) if (Math.abs(y) < 10 * o || (o === 0 && y === 1 + Math.round(((x - 1) / 7) ** 2 * -1))) k.pset(hx + x, hy + y, 0); for (let y = -12; y <= 12; y++) for (let x = -11; x <= 13; x++) { const c = k.get(hx + x, hy + y); if (c) b.pset(hx + x, hy + y, c); else if (o === 0 && Math.hypot(x - 1.5, y) < 9.6) b.pset(hx + x, hy + y, glass[0]); } }
  return b;
}

const dusk = P.hueRamp(9, { hue: 262, sat: .34, light: [.08, .66], shift: 45 }), fur = P.hueRamp(7, { hue: 250, sat: .22, light: [.2, .92], shift: 40 });
function mother(s) {
  const t = s.t, wind = s.pose === 'wind', hit = s.pose === 'strike', b = buf(), f = wind ? 1.5 : hit ? -1.3 : Math.sin(t * TAU), by = -56 - f * 1.6 + (wind ? -5 : hit ? 12 : 0);
  const wing = (s, low) => {
    const sp = low ? 36 : 57 - Math.abs(f) * 2, lift = low ? f * 3 : f * 9, r = low ? [0, by + 6] : [0, by - 9];
    const o = low ? [[2, by + 0], [22, by - 2 + lift * .4], [36, by + 12 + lift], [31, by + 26 + lift], [25, by + 28 + lift], [22, by + 45 + lift], [16, by + 46 + lift], [14, by + 32 + lift * .6], [6, by + 24]] : [[2, by - 12], [18, by - 26 - lift * .4], [42, by - 36 - lift], [56, by - 35 - lift], [59, by - 30 - lift], [54, by - 19 - lift], [56, by - 10 - lift], [47, by - 5 - lift * .8], [45, by + 4 - lift * .6], [34, by + 5 - lift * .4], [28, by + 11 - lift * .2], [2, by + 6]];
    const pts = o.map(([x, y]) => [x * s, y]), tips = low ? [[34, by + 14 + lift], [28, by + 26 + lift], [19, by + 43 + lift], [9, by + 24]] : [[55, by - 33 - lift], [53, by - 18 - lift], [45, by - 1 - lift * .7], [29, by + 8 - lift * .2]];
    // distance to the nearest vein gives the small relief of a wing
    const dv = (x, y) => Math.min(...tips.map(([a, c]) => { const dx = a * s - r[0], dy = c - r[1], u = P.clamp(((x - r[0]) * dx + (y - r[1]) * dy) / (dx * dx + dy * dy)); return Math.hypot(x - r[0] - dx * u, y - r[1] - dy * u); }));
    const eye = low ? [20 * s, by + 15 + lift * .7, 5] : [36 * s, by - 17 - lift * .7, 8.5];
    const edgeD = (x, y) => { let d = 99; for (let i = 0; i < pts.length; i++) { const [ax, ay] = pts[i], [bx, by2] = pts[(i + 1) % pts.length], ux = bx - ax, uy = by2 - ay, u = P.clamp(((x - ax) * ux + (y - ay) * uy) / (ux * ux + uy * uy)); d = Math.min(d, Math.hypot(x - ax - ux * u, y - ay - uy * u)); } return d; };
    flat(b, pts, dusk, (x, y) => { const q = Math.hypot(x - r[0], y - r[1]) / (low ? 46 : 62), e = edgeD(x, y), d = Math.min(1, dv(x, y) / 5); let v = .2 + d * .18 + q * .34 + (s < 0 ? .07 : 0) - (low ? .12 : 0); if (e < 2) v = .74; else if (e < 4.5) v = .16; if (Math.abs(q - .4 - Math.sin(Math.atan2(y - r[1], Math.abs(x)) * 7) * .025) < .022) v += .2; return P.clamp(v); }, { after: w => {
      const mk = new Uint8Array(W * H), m = buf(); for (const [a, c] of tips) m.line(...r, a * s * .93, r[1] + (c - r[1]) * .93, '#fff'); for (let i = 0; i < W * H; i++) mk[i] = m.px[i] ? 1 : 0; const pp = P.pixelPerfect(mk, W, H) || mk; for (let i = 0; i < W * H; i++) if (pp[i] && w.px[i]) w.px[i] = P.col(dusk[low ? 1 : 2]);
      const [ex, ey, R] = eye; for (let y = -R - 1; y <= R + 1; y++) for (let x = -R - 1; x <= R + 1; x++) { const d = Math.hypot(x, y * 1.08) / R; if (d > 1 || !w.get(ex + x, ey + y)) continue; w.pset(ex + x, ey + y, d > .84 ? '#1a1230' : d > .62 ? '#ff9fdc' : d > .42 ? '#b8508f' : '#150d26'); } w.pset(ex - 1, ey - 2, '#ffffff'); w.pset(ex, ey - 2, '#ffd9f3'); } });
  };
  for (const s of [-1, 1]) wing(s, 1); for (const s of [-1, 1]) wing(s, 0);
  // Thin legs, hanging
  for (const s of [-1, 1]) for (const i of [0, 1]) { const x = s * (5 + i * 3); b.line(x, by + 2 + i * 4, x + s * 6, by + 10 + i * 6, fur[2]); b.line(x + s * 6, by + 10 + i * 6, x + s * 3, by + 19 + i * 7 + f, fur[3]); }
  // Body: rings, thinner to the tail
  for (let i = 6; i >= 0; i--) part(b, [ell(0, by + 5 + i * 4.4, 6.6 - i * .65, 3.6)], fur, { dark: .95 - i * .05 });
  // Ruff of fur: separate tufts, lit from the top left
  const tuft = (n, R, y, l, d) => { for (let i = 0; i < n; i++) { const a = Math.PI * (.02 + .96 * i / (n - 1)), x = Math.cos(a), w = Math.sin(t * TAU + i) * .5; flat(b, [[x * R - 2.6, y - 3], [x * R + 2.6, y - 3], [x * (R + 4) + w, y + l * (.55 + .45 * Math.sin(a))]], fur, (X, Y) => .9 - d - (Y - y) / l * .3 - (X > x * R ? .16 : 0) - x * .1, {}); } };
  part(b, [ell(0, by - 7, 11, 8.5)], fur); tuft(9, 8, by - 3, 11, .2); tuft(7, 6, by - 8, 9, .02);
  // Head
  for (const s of [-1, 1]) { const m = curve([s * 3, by - 21], [s * 5, by - 30], [s * 12, by - 35], [s * 20, by - 34 + f], 15); m.forEach((p, i) => { b.pset(...p, fur[5]); if (i > 2) { const l = 5 * Math.sin((i - 1) / 15 * Math.PI) + 1; for (const q of [-1, 1]) if (i % 2) b.line(p[0], p[1], p[0] + s * 2, p[1] + q * l, fur[4]); } }); }
  part(b, [ell(0, by - 17, 6.6, 6), ell(0, by - 13, 5, 3.6)], fur, { after: s => { for (const k of [-1, 1]) { for (let y = -3; y <= 3; y++) for (let x = -2; x <= 2; x++) if (Math.hypot(x / 2.4, y / 3.1) <= 1) s.pset(k * 3.6 + x, by - 17 + y, '#140c24'); s.pset(k * 3.6 - 1, by - 19, '#ffffff'); s.pset(k * 3.6, by - 15, '#ff9fdc'); } s.pset(0, by - 11, fur[1]); s.pset(0, by - 10, fur[1]); } });
  return b;
}

// What still shines when the lamp is out, and what it turns to when the giant is angry.
const RED = { '#ffe27a': '#ff8a5a', '#ffb43c': '#ff3a2a', '#ffd27a': '#ff8a4a', '#e08a3c': '#e0402a', '#8fdcff': '#ff6a5a', '#e066ff': '#ff4a5a', '#ff9df0': '#ff8a7a', '#a92fd0': '#c01838', '#d04fe8': '#e83048', '#ff9fdc': '#ff5a6a', '#b8508f': '#a81838', '#ffd9f3': '#ffc0b0' };
const LIT = [['#ffe27a', '#ffb43c', '#7dfbe0'], ['#ffd27a', '#e08a3c', '#8a3f24'], ['#3d8fc9', '#7fcdf2', '#c9f2ff', '#ffffff', '#8fdcff'], ['#e066ff', '#ff9df0', '#a92fd0', '#d04fe8', '#ffffff', '#f4ecff', '#d9cde6', '#180a26', '#4a1466', '#ffe0ff'], ['#ff9fdc', '#b8508f', '#ffd9f3', '#ffffff', '#150d26']];
const loop = (n, o) => Array.from({ length: n }, (_, i) => ({ t: i / n, go: 1, ...o })), still = o => loop(4, { go: 0, ...o }), blow = o => [{ t: 0, go: 0, pose: 'wind', angry: 1, ...o }, { t: 0, go: 0, pose: 'strike', angry: 1, ...o }];
// stride: how many pixels of ground one walk loop covers, so feet do not slide.
module.exports = { P, W, H, OX, OY, LIT, RED, GIANTS: [
  { name: 'Mossback', draw: mossback, stride: 22.6, seq: { walk: loop(8), stand: still(), blow: blow(), sleep: loop(4, { go: 0, up: 0 }), rise: [.3, .65].map(up => ({ t: 0, go: 0, up })) } },
  { name: 'Hall Keeper', draw: keeper, stride: 19.4, seq: { walk: loop(8), stand: still(), blow: blow() } },
  { name: 'Pale Stag', draw: stag, stride: 27.4, seq: { walk: loop(8), stand: still(), blow: [{ t: 0, go: 0, pose: 'wind', angry: 1 }, { t: 0, go: 0, pose: 'strike', angry: 1 }], charge: loop(8, { pose: 'charge', angry: 1 }) }, chargeStride: 71 },
  { name: 'The Watcher', draw: watcher, stride: 35.5, seq: { walk: loop(8), stand: still(), blow: blow(), walkHalf: loop(8, { eye: .5 }), standHalf: still({ eye: .5 }), walkShut: loop(8, { eye: 0 }), standShut: still({ eye: 0 }) } },
  { name: 'Night Mother', draw: mother, stride: 0, seq: { walk: loop(8), blow: blow() } },
] };
