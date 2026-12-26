// Draws the village and the fight on a small canvas, 320 wide, from the pictures in pics/. No rules here.
(function () {
  const W = 320, H = 1090, GX = 160, GY = 430, M = 35.4, MY = 18.4, DEEP = .52, sx = x => GX + x * M, sy = y => GY + y * MY, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2;
  const KI = { wystan: [[28, 60, 150], [54, 132, 226], [128, 208, 255], [236, 250, 255]], captain: [[86, 10, 30], [178, 24, 34], [246, 84, 54], [255, 224, 190]], other: [[14, 78, 66], [38, 156, 112], [130, 224, 164], [238, 255, 232]] }, FIRE = [[120, 34, 12], [236, 92, 26], [255, 186, 84], [255, 246, 216]];
  const kiOf = f => KI[f.who || f.kind] || KI.other, REACH = { axe: 1.12, club: 1.08, sickle: .95, hoe: 1.45, shovel: 1.4 };
  const canvas = (w, h, o) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', o)]; };
  const T = new Float32Array(4096); { let s = 7; for (let i = 0; i < 4096; i++) { s = s * 16807 % 2147483647; T[i] = s / 2147483647; } }
  const hash = (x, y, s) => T[(x * 73 + y * 179 + s * 283) & 4095], noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const img = {}, view = { cam: 200, h: 640, shake: 0, blood: true, calm: false }; let P, cv, g, dark, dg, glowC, gg, gl, floor, fg;

  async function load(names, step) {
    P = window.PICS; let n = 0; const one = k => new Promise((ok, no) => { const i = new Image(); i.onload = () => { img[k] = i; step(++n / names.length); ok(); }; i.onerror = () => no(new Error('Picture missing: ' + k)); i.src = 'pics/' + k + '.webp'; });
    await Promise.all(names.map(one)); [floor, fg] = canvas(W, H); clean();
  }
  function clean() { fg.globalCompositeOperation = 'source-over'; fg.drawImage(img.ground, 0, 0); seen = 0; pools.clear(); }
  function fit(canvasEl, h) { cv = canvasEl; view.h = h; cv.width = W; cv.height = h; g = cv.getContext('2d'); g.imageSmoothingEnabled = false; [dark, dg] = canvas(W / 2, Math.ceil(h / 2)); [glowC, gg] = canvas(W, h); gl = gg.createImageData(W, h); }

  // ---- people ----
  const stock = new Map(), masks = new Map(), [tiny, tg] = canvas(160, 160, { willReadFrequently: true });
  const dirOf = face => ((Math.round(face / (Math.PI / 4)) % 8) + 8) % 8;
  function has(who, n) { return P[who][n + '_1']; }
  // Which picture shows this moment?
  function frameOf(f, t) {
    const a = f.a, who = f.who || f.kind, v = f.moved || 0, W4 = Math.floor((f.step % 1 + 1) % 1 * 4), W6 = Math.floor((f.step % 1 + 1) % 1 * 6), or = (n, m) => has(who, n) ? n : m;
    if (f.state === 'dead') { const u = a ? a.t / 1.05 : 1; return (a && a.back ? 't' : 'd') + (u < .26 ? 0 : u < .5 ? 1 : u < .8 ? 2 : 3); }
    if (f.state === 'yield') return (f.kneel || 0) > .7 ? 'y1' : 'y0';
    if (f.state === 'flee') return (f.ran > .25 ? 'f' : 'r') + W6;
    if (!a) { if (f.rest && v < 1.2) return 'tired'; if (f.done > 1) return 'c' + (Math.floor(t * 3 + f.id * .4) % 2); if (f.chase > 0 && v > 2.4 || v > 2.2) return 'r' + W6; return v > .22 ? 'g' + (1 + W4) : 'g0'; }
    if (a.w) {
      const u = a.t / (a[a.phase] || .14); if (a.w.move === 'shove') return a.phase === 'wind' ? 'p0' : a.phase === 'hit' || u < .5 ? 'p1' : 'g0';
      if (a.w.leap && a.phase !== 'back') return a.phase === 'wind' ? or('l0', 'w1') : u < .62 ? or('l1', 'h0') : or('l2', 'h1');
      return a.phase === 'wind' ? 'w' + (u < .4 ? 0 : u < .75 ? 1 : 2) : a.phase === 'draw' ? 'w1' : a.phase === 'hit' ? 'h' + (u < .4 ? 0 : u < .8 ? 1 : 2) : u < .3 ? 'h2' : u < .6 ? 'b0' : u < .88 ? 'b1' : 'g0';
    }
    if (a.n === 'awaken') return a.t < .85 ? or('k0', 'y0') : or('k1', 'c1'); if (a.n === 'charge') return or('k2', 'w1'); if (a.n === 'dash') return or('dash', 'r1'); if (a.t > a.T * .8) return 'g0';
    return a.n === 'block' || a.n === 'parry' ? or('block', 'parry') : has(who, a.n) ? a.n : 'g0';
  }
  const mark = (m, i) => [m[10 + i * 3], m[11 + i * 3], m[12 + i * 3]];
  // The picture with this person's own wounds on it. Kept, because wounds change seldom.
  function worn(who, key, cuts, lost, old) {
    const m = P[who][key]; if (!cuts && !lost) return [img[who], m[0], m[1], m]; const id = who + key + cuts + lost + old; let c = stock.get(id);
    if (!c) {
      let x; [c, x] = canvas(m[2] + 4, m[3] + 8); x.drawImage(img[who], m[0], m[1], m[2], m[3], 0, 0, m[2], m[3]); const px = (X, Y, w, h, col) => { x.fillStyle = col; x.fillRect(Math.round(X), Math.round(Y), w, h); };
      if (cuts) for (const q of cuts.split(' ')) { const [i, r] = q.split(':').map(Number), [X, Y, on] = mark(m, i); if (!on) continue; x.globalCompositeOperation = 'source-atop'; const R = r / 2; for (let b = -R; b <= R * 1.6; b++) for (let a = -R; a <= R; a++) if (Math.hypot(a, b > 0 ? b / 1.6 : b) < R * (.65 + hash(a | 0, b | 0, i) * .5)) px(X + m[4] + a, Y + m[5] + b, 1, 1, b < 0 || hash(a | 0, b | 0, 9) > .7 ? '#8e1a1c' : '#5e0f15'); x.globalCompositeOperation = 'source-over'; }
      if (lost) { const i = { head: 0, hand: 1, foot: 2 }[lost], [X, Y, on] = mark(m, i), cx = X + m[4], cy = Y + m[5], R = { head: 7, hand: 3.6, foot: 4.2 }[lost], n = mark(m, 7), s = mark(m, 5), over = lost === 'hand' && Math.hypot(X - s[0], Y - s[1]) < 7;
        if (on || lost !== 'hand') { if (over) { x.fillStyle = `rgb(${[...x.getImageData(cl(Math.round(s[0] + m[4]), 0, m[2] - 1), cl(Math.round(s[1] + m[5]) + 3, 0, m[3] - 1), 1, 1).data].slice(0, 3)})`; x.beginPath(); x.arc(cx, cy, R - 1, 0, TAU); x.fill(); } else { x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill(); x.globalCompositeOperation = 'source-over'; }
          const col = old ? '#d2c6a8' : '#a01e20', back = lost === 'head' ? [n[0] + m[4], n[1] + m[5]] : [cx + (s[0] - X) * .12, cy + (s[1] - Y) * .14]; if (old && lost === 'foot') { px(back[0] - 1, back[1] - 1, 3, 2, '#d2c6a8'); px(back[0], back[1] + 1, 1, 6, '#7a5638'); px(back[0] + 1, back[1] + 1, 1, 6, '#54382a'); } else { px(back[0] - 1, back[1] - 1, 3, 3, col); if (!old) { px(back[0], back[1], 1, 1, '#e8c8b0'); px(back[0] - 1, back[1] + 2, 1, 2, '#6e1218'); } } } }
      stock.set(id, c); if (stock.size > 700) stock.delete(stock.keys().next().value);
    }
    return [c, 0, 0, m, c.width, c.height];
  }
  const WHERE = { head: 0, arm: 3, leg: 4, body: 5 };
  function cutsOf(f, t) { if (!f.cuts || !f.cuts.length || !view.blood) return ''; const o = {}; for (const c of f.cuts) { const i = c.part === 'body' && c.behind ? 6 : WHERE[c.part] ?? 5, r = Math.round((1.3 + c.sev * 5) * Math.min(1.35, .55 + (t - (c.t || 0)) * .16) * 2); o[i] = Math.min(11, Math.max(o[i] || 0, r) + (o[i] ? 1 : 0)); } return Object.entries(o).map(q => q.join(':')).join(' '); }
  function maskOf(who, key) { const id = who + key; let k = masks.get(id); if (!k) { const m = P[who][key]; tg.clearRect(0, 0, 160, 160); tg.drawImage(img[who], m[0], m[1], m[2], m[3], 0, 0, m[2], m[3]); const d = tg.getImageData(0, 0, m[2], m[3]).data; k = new Uint8Array(m[2] * m[3]); for (let i = 0; i < k.length; i++) k[i] = d[i * 4 + 3] > 127 ? 1 : 0; masks.set(id, k); if (masks.size > 300) masks.delete(masks.keys().next().value); } return k; }
  function shade(X, Y, w = 11, a = .36) { g.fillStyle = `rgba(14,9,16,${a})`; for (let y = -3; y <= 3; y++) { const q = Math.round(w * Math.sqrt(1 - (y / 3.6) ** 2)); g.fillRect(Math.round(X) - q, Math.round(Y) + y, q * 2, 1); } }
  function person(who, n, d, X, Y, o = {}) {
    let key = n + '_' + d; if (!P[who][key]) key = n + '_' + (d > 3 ? 6 : 1); if (!P[who][key]) key = 'g0_' + d; const [src, x, y, m, w, h] = worn(who, key, o.cuts || '', o.lost || '', o.old || ''); X = Math.round(X); Y = Math.round(Y - (o.up || 0));
    if (o.mark) { g.strokeStyle = o.mark; g.lineWidth = 1; g.beginPath(); g.ellipse(X + .5, Y + .5, 14, 7, 0, 0, TAU); g.stroke(); } if (!o.flat) shade(X, Y + (o.up || 0)); if (o.ghost) g.globalAlpha = o.ghost; g.drawImage(src, x, y, w || m[2], h || m[3], X - m[4], Y - m[5], w || m[2], h || m[3]); g.globalAlpha = 1; return [m, key];
  }

  // ---- light that is added: ki, burning arrows, the path of an edge ----
  let bright = 0;
  function glow(x, y, c, a) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= view.h) return; const i = (y * W + x) * 4, d = gl.data; d[i] += c[0] * a; d[i + 1] += c[1] * a; d[i + 2] += c[2] * a; bright = 1; }
  function aura(who, key, X, Y, t, k, C) {
    if (k < .08) return; const m = P[who][key], mk = maskOf(who, key), w = m[2], h = m[3], L = 5 + k * 25, on = (x, y) => { x = Math.round(x + m[4]); y = Math.round(y + m[5]); return x >= 0 && y >= 0 && x < w && y < h && mk[y * w + x]; }, top = -m[5] - 8 - k * 20;
    for (let y = Math.max(top, -Y); y <= 4; y++) for (let x = -m[4] - 6; x <= w - m[4] + 6; x++) {
      if (on(x, y)) { if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1)) glow(X + x, Y + y, C[2], .3 + k * .5); else if (k > .5) glow(X + x, Y + y, C[1], (k - .5) * .28); continue; }
      let v = 0; for (let j = 0; j < L; j += 3) { const q = 1 - j / L, s = (noise(x * .07 + 9, (y + j) * .05 + t * 3.1, 3) - .5) * j * .8; if (on(x + s, y + j)) v = q; else if (on(x + s - 3, y + j) || on(x + s + 3, y + j)) v = q * .75; if (v) break; }
      if (!v) continue; v = v * (.62 + k * .5) + (noise(x * .16, y * .075 + t * 7.5, 7) - .5) * 1.05 * (1.2 - v * .95); const i = v > .92 ? 3 : v > .68 ? 2 : v > .46 ? 1 : v > .3 ? 0 : -1; if (i >= 0) glow(X + x, Y + y, C[i], [.34, .5, .6, .7][i]);
    }
  }
  function edge(A, B, t, k, C) { const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L, full = L + 4 + k * 8; for (let i = -2; i <= full; i++) { const u = Math.max(0, i) / full, x = A[0] + ux * i, y = A[1] + uy * i, wide = (1 - u * .55) * (3 + k * 8); for (let j = 0; j < wide; j++) { const v = 1 - j / wide + (noise(i * .22 - t * 5, j * .3 - t * 9, 6) - .5) * 1.1 - Math.max(0, u - .8) * 2; if (v > .3) glow(x + Math.sin(t * 3) * .2 * j, y - j, C[v > .85 ? 2 : v > .55 ? 1 : 0], v > .85 ? .6 : .4); } if (u < .97) for (const s of [-1, 0, 1]) glow(x - uy * s, y + ux * s, C[s ? 2 : 3], s ? .55 : .9); } }
  function stroke(at, dir, R, from, to, h0, h1, C, a, wide) { for (let i = 0; i <= 80; i++) { const u = i / 80, th = from + (to - from) * u, w = Math.sin(Math.PI * u ** .8) * wide; for (let j = 0; j <= w; j += .7) { const r = R - j / M, p = at(Math.sin(dir + th) * r, Math.cos(dir + th) * r), z = (h0 + (h1 - h0) * u) * M, q = w ? j / w : 0; if (q > .72 && noise(i * .5, j, 3) > .5) continue; glow(p[0], p[1] - z, q < .34 ? C[3] : q < .62 ? C[2] : C[1], a * (q < .62 ? .8 : .5)); } } }
  function ring(x, y, R, k, C) { const n = Math.ceil(R * 6); for (let i = 0; i < n; i++) { const a = i / n * TAU, w = 1 + 3 * (1 - k) * (.5 + noise(Math.cos(a) * 3 + 5, Math.sin(a) * 3 + 5, 2)); if (noise(Math.cos(a) * 5 + 9, Math.sin(a) * 5 + k * 3, 8) < k * .62) continue; for (let j = 0; j < w; j++) glow(x + Math.cos(a) * (R - j), y + Math.sin(a) * (R - j) * DEEP, C[j < 1 ? 3 : 2], (1 - k) * .8); } }

  // ---- the land ----
  function put(n, x, y, clip) { const m = P.land[n]; if (m) g.drawImage(img.land, m[0], m[1], m[2], clip || m[3], Math.round(x) - m[4], Math.round(y) - m[5], m[2], clip || m[3]); }
  function flame(x, y, t) { const m = P.land.flame, i = Math.floor(t * 11) % 8; let l = i * 26 - m[6]; const cut = Math.max(0, -l); l = Math.max(0, l); g.drawImage(img.land, m[0] + l, m[1], 26 - cut, m[3], Math.round(x) - m[4] + cut, Math.round(y) - m[5], 26 - cut, m[3]); }
  const TORCH = [[-1, 24], [1, 24]], WOODS = [['tree5', 24, 62], ['tree9', 300, 58], ['dead3', 92, 34], ['tree5', 232, 26], ['tree9', 60, 20], ['dead11', 312, 150], ['dead5', 6, 176], ['tree9', 2, 300], ['tree5', 322, 322], ['dead3', 318, 236]];
  // town: {wall, work, day, graves, food, wood}
  function things(town, t) {
    const L = [], add = (y, f) => L.push([y, f]), th = (n, x, y, lit) => add(y, () => { put(n, x, y); if (lit) lits.push([n + '_lit', x, y]); }), lv = town.wall, half = [106, 78, 53][lv], w = town.work, old = (n, k) => w >= k ? n : n + '_old';
    for (const [n, x, y] of WOODS) th(n, x, y); th('wall' + lv + 'L', GX - half, GY); th('wall' + lv + 'R', GX + half, GY); if (lv > 1) th('tower', 38, 452);
    for (const s of [-1, 1]) { const x = GX + s * (half + 9); th('torch', x, GY + 8); }
    th(old('barn', 5), 16, 650, 1); th(old('house1', 9), 298, 640, 1); th('well', 204, 694); th('dummy', 226, 596); th('stump', 92, 704); if (town.wood > 0) th('logs', 60, 690); if (town.wood > 8) th('logs', 78, 682); th(old('house2', 13), 40, 832, 1); th('hall', 84, 1044, 1); th('bell', 254, 1040);
    for (let i = 0; i < Math.min(5, Math.ceil(town.food / 5)); i++) th('sack', 100 + (i % 3) * 9, 634 + Math.floor(i / 3) * 7); th('crate', 262, 668); th('barrel', 246, 664);
    for (let i = 0; i < 4; i++) for (let k = 0; k < 1; k++) add(742 + i * 40, () => put('wheat' + i, 190, 742 + i * 40));
    town.graves.forEach((q, i) => th(i % 3 === 2 ? 'stone' : 'cross', 226 + (i % 5) * 20, 944 + Math.floor(i / 5) * 30)); return L;
  }
  let lits = [], seen = 0; const pools = new Map();
  // Blood stays where it fell, all night.
  function stains(F) {
    if (!view.blood) return; for (; seen < F.blood.length; seen++) { const o = F.blood[seen], R = Math.max(1, Math.round(o.r * M)); fg.fillStyle = seen % 3 ? 'rgba(92,14,18,.85)' : 'rgba(66,10,16,.85)'; fg.fillRect(Math.round(sx(o.x)) - (R >> 1), Math.round(sy(o.y)), R, Math.max(1, R >> 1)); }
    for (const f of F.f) if (f.pool) { const R = Math.round(f.pool * 13), q = pools.get(f.id) || 0; if (R <= q) continue; pools.set(f.id, R); const X = Math.round(sx(f.x)), Y = Math.round(sy(f.y)) - 3; fg.fillStyle = 'rgba(84,12,17,.5)'; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (Math.hypot(x, y / DEEP) / R + (noise(x * .16 + f.id * 7, y * .3, 4) - .5) * .9 < .8) fg.fillRect(X + x, Y + y, 1, 1); }
  }

  const edges = new Map(), trail = new Map(); let nowKey = null;
  function drawFighter(f, t, F) {
    const who = f.who || f.kind, d = dirOf(f.face), X = sx(f.x), Y = sy(f.y), a = f.a, up = a && a.w && a.w.leap && a.phase === 'hit' ? Math.sin(Math.min(1, a.t / a.hit) * Math.PI) * 26 : 0, n = frameOf(f, t);
    const lost = view.blood && f.lost ? f.lost : '', [m, key] = person(who, n, d, X, Y, { cuts: cutsOf(f, t), lost, up, flat: f.state === 'dead' && a && a.t > .5, mark: f.player && f.state === 'fight' ? 'rgba(150,210,255,.55)' : null });
    if (f.loot && f.state === 'flee') put('sack', X, Y - 34); const C = kiOf(f), Xi = Math.round(X), Yi = Math.round(Y - up) - camY(), k = f.flare, blade = f.kiMax && f.rank > 1 && !f.empty && f.state === 'fight';
    if (a && a.n === 'dash') { const L = trail.get(f.id) || []; L.forEach((q, i) => { g.globalCompositeOperation = 'screen'; person(who, q[2], q[3], q[0], q[1], { ghost: .18 + i * .1, flat: 1 }); g.globalCompositeOperation = 'source-over'; }); } const Q = trail.get(f.id) || []; Q.push([X, Y, n, d]); if (Q.length > 9) Q.shift(); trail.set(f.id, Q);
    if (k > .08 && Yi > -20 && Yi < view.h + 40) later.push(() => { aura(who, key, Xi, Yi, t + f.id, k * (blade && !(a && (a.n === 'awaken' || a.n === 'charge')) ? .55 : 1), C); if (blade && k > .15 && (m[6] || m[8]) && f.held !== 'bow') edge([m[6] + Xi, m[7] + Yi], [m[8] + Xi, m[9] + Yi], t, Math.min(1, k), C); });
    if (a && a.w && a.w.move === 'chop' && (a.phase === 'hit' && a.t > a.hit * .3 || a.phase === 'back' && a.t < .12)) { const ki = f.kiMax && !f.empty && k > .3, u = a.phase === 'hit' ? a.t / a.hit : 1, fade = a.phase === 'hit' ? 1 : 1 - a.t / .12; later.push(() => stroke((x, y) => [sx(f.x + x), sy(f.y + y) - up - camY()], a.dir, ki ? 1.75 : (REACH[f.held] || 1) - .1, ki ? 1.35 : .85, ki ? 1.35 - 2.7 * u : .85 - 1.5 * u, 1.5, 1.5 - .95 * u, ki ? C : [[60, 54, 54], [100, 92, 84], [150, 138, 124], [206, 196, 176]], fade * (ki ? 1 : .4), ki ? 6 : 4)); }
  }
  function drawBit(b, F) {
    const f = F.f[b.of], who = f.who || f.kind, m = P[who].g0_1, i = { head: 0, hand: 1, foot: 2 }[b.what], [mx, my] = mark(m, i), R = { head: 7, hand: 3, foot: 4 }[b.what], X = Math.round(sx(b.x)), Y = Math.round(sy(b.y) - b.z * M) - 2; shade(sx(b.x), sy(b.y), R, .3);
    g.save(); g.translate(X, Y); g.rotate(Math.round(b.turn / (Math.PI / 4)) * Math.PI / 4); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.drawImage(img[who], m[0] + mx + m[4] - R, m[1] + my + m[5] - R, R * 2, R * 2, -R, -R, R * 2, R * 2); g.restore(); g.fillStyle = '#8e1a1c'; const a = b.turn + (b.what === 'head' ? Math.PI / 2 : -Math.PI / 2); g.fillRect(X + Math.round(Math.cos(a) * (R - 2)) - 1, Y + Math.round(Math.sin(a) * (R - 2)) - 1, 3, 2);
  }
  let later = []; const camY = () => Math.round(view.cam);

  // The whole picture. S: {t, light 0 (deep night) .. 1 (day), town, fight, folk: day people, marks, warm}
  function frame(S) {
    const { t, town, fight: F, folk } = S, cam = camY(), jolt = view.calm ? 0 : view.shake, ox = Math.round((noise(t * 31, 1, 1) - .5) * jolt * 9), oy = Math.round((noise(t * 31, 5, 2) - .5) * jolt * 9); later = []; lits = []; bright = 0;
    if (F) stains(F); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#0b0a10'; g.fillRect(0, 0, W, view.h); g.setTransform(1, 0, 0, 1, ox, oy - cam); g.drawImage(floor, 0, 0);
    if (S.marks) S.marks(g);
    const L = things(town, t).filter(q => q[0] > cam - 10 && q[0] < cam + view.h + 200);
    if (F) { for (const f of F.f) if (f.state === 'dead' && f.a && f.a.t > .8) L.push([sy(f.y) - 6, () => drawFighter(f, t, F)]); else if (f.state !== 'gone') L.push([sy(f.y), () => drawFighter(f, t, F)]); if (view.blood) for (const b of F.bits) L.push([sy(b.y), () => drawBit(b, F)]);
      for (const o of F.arrows) if (o.t < 8) L.push([sy(o.y), () => arrow(o, F, t)]); }
    if (folk) for (const p of folk) L.push([sy(p.y), () => person(p.id, p.n, p.d, sx(p.x), sy(p.y), { cuts: view.blood ? p.cuts : '', lost: p.lost, old: 1, mark: p.mark, up: p.up })]);
    L.sort((a, b) => a[0] - b[0]); for (const q of L) q[1]();
    if (F) { for (const o of F.puffs) dust(o); if (view.blood) for (const o of F.drops) { const x = Math.round(sx(o.x)), y = Math.round(sy(o.y) - o.z * M); g.fillStyle = '#96161a'; g.fillRect(x, y, 1, 1); g.fillStyle = '#68101a'; g.fillRect(x, y - 1, 1, 1); } }
    const half = [106, 78, 53][town.wall], fires = [[GX - half - 9, GY - 30], [GX + half + 9, GY - 30]];
    // night: one dark sheet, with holes of firelight in it
    const n = 1 - S.light; if (n > .02) {
      const mix = (a, b) => Math.round(a + (b - a) * n), warm = S.warm || 0; dg.setTransform(1, 0, 0, 1, 0, 0); dg.globalCompositeOperation = 'source-over'; dg.fillStyle = `rgb(${mix(255, 96)},${Math.round(mix(255 - warm * 70, 106))},${Math.round(mix(255 - warm * 120, 164))})`; dg.fillRect(0, 0, dark.width, dark.height); dg.globalCompositeOperation = 'lighter'; dg.setTransform(.5, 0, 0, .5, ox / 2, (oy - cam) / 2);
      const lamp = (x, y, r, k, c) => { if (y < cam - r || y > cam + view.h + r) return; const q = dg.createRadialGradient(x, y, 2, x, y, r); q.addColorStop(0, `rgba(${c},${k * n})`); q.addColorStop(.45, `rgba(${c},${k * n * .42})`); q.addColorStop(1, `rgba(${c},0)`); dg.fillStyle = q; dg.save(); dg.translate(0, y * (1 - .72)); dg.scale(1, .72); dg.fillRect(x - r, y - r, r * 2, r * 2); dg.restore(); };
      fires.forEach(([x, y], i) => lamp(x, y + 34, 150 + noise(t * 7, i, 4) * 14, .95, '255,150,66')); for (const [x, y] of [[40, 652], [286, 646], [64, 836], [76, 1050], [150, 560]]) lamp(x, y, 92, y === 560 ? .34 : .6, '255,152,70');
      if (F) { for (const f of F.f) if (f.flare > .12 && f.state === 'fight') lamp(sx(f.x), sy(f.y), 50 + f.flare * 70, f.flare * .9, kiOf(f)[1].join()); for (const o of F.arrows) if (o.ki && !o.stuck) lamp(sx(o.x), sy(o.y), 80, .9, '255,140,60'); if (F.me && F.me.state === 'fight') lamp(sx(F.me.x), sy(F.me.y), 62, .22, '190,200,230'); }
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'multiply'; g.imageSmoothingEnabled = true; g.drawImage(dark, 0, 0, W, dark.height * 2); g.imageSmoothingEnabled = false; g.globalCompositeOperation = 'source-over'; g.setTransform(1, 0, 0, 1, ox, oy - cam);
      if (n > .35) { g.globalAlpha = cl((n - .35) * 2.4) * (.86 + noise(t * 5, 3, 3) * .14); for (const q of lits) put(...q); g.globalAlpha = 1; }
    }
    if (n > .2) for (const [x, y] of fires) flame(x, y - 2, t + x);
    g.setTransform(1, 0, 0, 1, ox, oy); if (F) { for (const o of F.rings) { const k = o.t / .5; ring(sx(o.x), sy(o.y) - cam, (1 - (1 - k) ** 2) * o.k * 1.5 * M + 4, k, kiOf(F.f[o.c])); } for (const v of F.waves) { const f = F.f[v.by], C = kiOf(f), mv = (x, y) => [sx(v.x - Math.sin(v.dir) * 1.2 + x), sy(v.y - Math.cos(v.dir) * 1.2 + y) - cam], fa = 1 - v.t * 1.1; stroke(mv, v.dir, 1.45, -1.15, 1.15, .7, .7, C, fa, 13); for (let i = 0; i < 9; i++) { const th = (i - 4) * .2, a = mv(Math.sin(v.dir + th) * 1.05, Math.cos(v.dir + th) * 1.05), l = 10 + hash(i, v.by, 3) * 26; for (let q = 0; q < l; q++) glow(a[0] - Math.sin(v.dir) * q, a[1] - Math.cos(v.dir) * q * DEEP - .7 * M, C[1], fa * .6 * (1 - q / l)); } } }
    for (const q of later) q(); if (bright) { const d = gl.data; for (let i = 3; i < d.length; i += 4) d[i] = 255; gg.putImageData(gl, 0, 0); g.globalCompositeOperation = 'screen'; g.drawImage(glowC, 0, 0); g.globalCompositeOperation = 'source-over'; d.fill(0); }
    if (n > .3 && !view.calm) for (let i = 0; i < 22; i++) { const s = .6 + T[i], x = (T[i + 40] * W + t * 9 * s + Math.sin(t * 1.3 + i) * 5) % W, y = ((T[i + 90] * view.h - t * 12 * s - cam * .6) % view.h + view.h) % view.h; if (Math.sin(t * 5 + i * 2) > -.5) { g.fillStyle = i % 3 ? 'rgba(255,150,60,.8)' : 'rgba(226,90,30,.7)'; g.fillRect(x | 0, y | 0, 1, 1); } }
  }
  function arrow(o, F, t) { const ux = Math.sin(o.dir), uy = Math.cos(o.dir) * DEEP, X = sx(o.x), Y = sy(o.y), z = o.stuck ? 3 : 38; if (o.ki && !o.stuck) later.push(() => { const n = Math.min(95, o.t * o.v * M); for (let i = 0; i < n; i++) { const k = 1 - i / n, wd = 1 + k * 3.4 + (noise(i * .2, t * 9, 2) - .5) * 3; for (let j = -wd; j <= wd; j++) glow(X - ux * i - uy * j, Y - camY() - uy * i - z + ux * j, FIRE[Math.abs(j) < wd * .4 ? 3 : Math.abs(j) < wd * .75 ? 2 : 1], k * .9); } }); for (let i = 0; i < 13; i++) { g.fillStyle = i < 3 && !o.stuck ? '#c4c6cc' : i > 9 ? '#d6ceb8' : '#6a4c36'; g.fillRect(Math.round(X - ux * i * (o.stuck ? .7 : 1)), Math.round(Y - z - uy * i - (o.stuck ? i * .6 : 0)), 1, 1); } }
  function dust(o) { const X = sx(o.x + o.dx * o.t * .9), Y = sy(o.y + o.dy * o.t * .9), k = o.t / 1.1, e = 1 - (1 - k) ** 2; for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + o.s, R = (3 + e * 15) * o.k, r = Math.max(1, (2.5 + e * 6) * o.k * (.7 + hash(i, o.s, 2) * .6)); const x = X + Math.cos(a) * R, y = Y + Math.sin(a) * R * DEEP - e * 5 * o.k; g.fillStyle = `rgba(150,112,96,${(1 - k) * .3})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.fillStyle = `rgba(220,176,134,${(1 - k) * .3})`; g.beginPath(); g.arc(x - 1, y - r * .4, r * .6, 0, TAU); g.fill(); } }
  // A face for the lists: the head and shoulders of the standing picture.
  function face(cnv, who, o = {}) { const c = cnv.getContext('2d'), key = (P[who].i_0 ? 'i' : 'g0') + '_1', [src, x, y, m] = worn(who, key, '', ''), h = mark(m, 0), s = cnv.width; c.imageSmoothingEnabled = false; c.clearRect(0, 0, s, s); c.save(); c.beginPath(); c.rect(0, 0, s, s); c.clip(); c.drawImage(src, x, y, m[2], m[3], Math.round(s / 2 - h[0] - m[4]), Math.round(s * .42 - h[1] - m[5]), m[2], m[3]); c.restore(); if (o.gone) { c.globalCompositeOperation = 'saturation'; c.fillStyle = '#777'; c.fillRect(0, 0, s, s); c.globalCompositeOperation = 'source-over'; } }
  window.Draw = { load, fit, frame, clean, face, view, sx, sy, W, H, GX, GY, M, MY, toWorld: (X, Y) => [(X - GX) / M, (Y + camY() - GY) / MY], names: () => [...Object.keys(window.PICS).filter(k => k !== 'land'), 'ground', 'land'] };
})();
