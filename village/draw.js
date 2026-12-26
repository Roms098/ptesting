// Draws the map of the county on a small canvas, 320 wide, and lends its hand to view.js: people, fighters, blood, aura, things. From the pictures in pics/. No rules here.
(function () {
  const W = 320, M = 35.4, MY = 18.4, DEEP = .52, sx = x => OX + x * M, sy = y => OY + y * MY, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), TAU = Math.PI * 2;
  const KI = { wystan: [[28, 60, 150], [54, 132, 226], [128, 208, 255], [236, 250, 255]], captain: [[86, 10, 30], [178, 24, 34], [246, 84, 54], [255, 224, 190]], marshal: [[92, 50, 8], [190, 118, 22], [255, 204, 88], [255, 248, 222]], other: [[14, 78, 66], [38, 156, 112], [130, 224, 164], [238, 255, 232]] }, FIRE = [[120, 34, 12], [236, 92, 26], [255, 186, 84], [255, 246, 216]];
  const kiOf = f => KI[f.who || f.kind] || KI.other, REACH = { axe: 1.12, club: 1.08, sickle: .95, hoe: 1.45, shovel: 1.4 };
  const canvas = (w, h, o) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d', o)]; };
  const T = new Float32Array(4096); { let s = 7; for (let i = 0; i < 4096; i++) { s = s * 16807 % 2147483647; T[i] = s / 2147483647; } }
  const hash = (x, y, s) => T[(x * 73 + y * 179 + s * 283) & 4095], noise = (x, y, s) => { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const a = hash(i, j, s), b = hash(i + 1, j, s), c = hash(i, j + 1, s), d = hash(i + 1, j + 1, s); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const img = {}, view = { cam: 200, h: 640, shake: 0, blood: true, calm: false }; let P, cv, g, glowC, gg, gl, OX = 0, OY = 0, cx = 0, cy = 0, vw = 0, vh = 0, box = null; // OX, OY: where the fight stands in the land; cx, cy, vw, vh: what the camera sees

  async function load(names, step) {
    P = window.PICS; let n = 0; const one = k => new Promise((ok, no) => { const i = new Image(); i.onload = () => { img[k] = i; step(++n / names.length); ok(); }; i.onerror = () => no(new Error('Picture missing: ' + k)); i.src = 'pics/' + k + '.webp'; });
    await Promise.all(names.map(one));
  }
  // The same land in four seasons: young green, summer as painted, ochre, snow.
  const lands = new Map();
  function land(key, n) {
    const id = key + n; if (n === 1) return img[key]; if (lands.has(id)) return lands.get(id); const im = img[key], [c, x] = canvas(im.width, im.height, { willReadFrequently: true }); x.drawImage(im, 0, 0); const D = x.getImageData(0, 0, c.width, c.height), d = D.data;
    for (let i = 0, q = 0; i < d.length; i += 4, q++) { const X = q % c.width, Y = q / c.width | 0, R = d[i], G = d[i + 1], B = d[i + 2], green = G >= R * .92 && G > B * 1.04, water = B > R * 1.2 && B > G; if (water) { if (n === 3) { d[i] = R * .9 + 26; d[i + 1] = G * .9 + 30; d[i + 2] = B * .9 + 36; } continue; }
      if (n === 0) { if (green) { d[i] = R * .92; d[i + 1] = Math.min(255, G * 1.09 + 3); } } else if (n === 2) { if (green) { const k = .55 + noise(X * .03, Y * .05, 12) * .7; d[i] = Math.min(255, R + (R * .36 + 10) * k); d[i + 1] = G * (1 + .03 * k); d[i + 2] = B * (1 - .22 * k); } }
      else { const L = (R + G + B) / 765, road = R > G * 1.13, k = Math.min(.94, (road ? .2 : .56) + noise(X * .045, Y * .08, 13) * (road ? .3 : .42)), v = .5 + L * 1.05; d[i] += (190 * v - R) * k; d[i + 1] += (200 * v - G) * k; d[i + 2] += (218 * v - B) * k; } }
    x.putImageData(D, 0, 0); lands.set(id, c); if (lands.size > 7) lands.delete(lands.keys().next().value); return c;
  }
  function fit(canvasEl, h) { cv = canvasEl; view.h = h; cv.width = W; cv.height = h; g = cv.getContext('2d'); g.imageSmoothingEnabled = false; }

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
    if (a.n === 'bind') return a.t < .2 || a.t > a.T - .15 ? 'y0' : 'y1';
    if (a.n === 'awaken') return a.t < .85 ? or('k0', 'y0') : or('k1', 'c1'); if (a.n === 'charge') return or('k2', 'w1'); if (a.n === 'dash') return or('dash', 'r1'); if (a.t > a.T * .8) return 'g0';
    return a.n === 'block' || a.n === 'parry' ? or('block', 'parry') : has(who, a.n) ? a.n : 'g0';
  }
  const mark = (m, i) => [m[10 + i * 3], m[11 + i * 3], m[12 + i * 3]];
  // The picture with this person's own wounds on it. Kept, because wounds change seldom.
  function worn(who, key, cuts, lost, old) {
    const m = P[who][key]; if (!cuts && !lost) return [img[who], m[0], m[1], m]; const id = who + key + cuts + lost + old; let c = stock.get(id);
    if (!c) {
      let x; [c, x] = canvas(m[2] + 4, m[3] + 8); x.drawImage(img[who], m[0], m[1], m[2], m[3], 0, 0, m[2], m[3]); const px = (X, Y, w, h, col) => { x.fillStyle = col; x.fillRect(Math.round(X), Math.round(Y), w, h); };
      if (cuts) for (const q of cuts.split(' ')) { const [i, r] = q.split(':').map(Number), [X, Y, on] = mark(m, i); if (!on) continue; x.globalCompositeOperation = 'source-atop'; if (!r) { for (const k of [.38, -.3]) for (let a = -6; a <= 6; a++) { const y = Y + m[5] + Math.round(a * k); px(X + m[4] + a, y - 1, 1, 1, hash(a, i, 3) > .3 ? '#c4b896' : '#a89c7c'); px(X + m[4] + a, y, 1, 1, hash(a, i, 4) > .25 ? '#b3a684' : '#94876a'); px(X + m[4] + a, y + 1, 1, 1, '#5f5541'); } for (const [a, b] of [[0, 0], [1, 0], [0, -1], [-1, 0], [1, 1]]) px(X + m[4] + a, Y + m[5] + b, 1, 1, a + b ? '#8c5a48' : '#74302a'); x.globalCompositeOperation = 'source-over'; continue; } const R = r / 2; for (let b = -R; b <= R * 1.6; b++) for (let a = -R; a <= R; a++) if (Math.hypot(a, b > 0 ? b / 1.6 : b) < R * (.65 + hash(a | 0, b | 0, i) * .5)) px(X + m[4] + a, Y + m[5] + b, 1, 1, b < 0 || hash(a | 0, b | 0, 9) > .7 ? '#8e1a1c' : '#5e0f15'); x.globalCompositeOperation = 'source-over'; }
      if (lost) { const i = { head: 0, hand: 1, foot: 2 }[lost], [X, Y, on] = mark(m, i), cx = X + m[4], cy = Y + m[5], R = { head: 7, hand: 3.6, foot: 4.2 }[lost], n = mark(m, 7), s = mark(m, 5), over = lost === 'hand' && Math.hypot(X - s[0], Y - s[1]) < 7;
        if (on || lost !== 'hand') { if (over) { x.fillStyle = `rgb(${[...x.getImageData(cl(Math.round(s[0] + m[4]), 0, m[2] - 1), cl(Math.round(s[1] + m[5]) + 3, 0, m[3] - 1), 1, 1).data].slice(0, 3)})`; x.beginPath(); x.arc(cx, cy, R - 1, 0, TAU); x.fill(); } else { x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(cx, cy, R, 0, TAU); x.fill(); x.globalCompositeOperation = 'source-over'; }
          const col = old ? '#d2c6a8' : '#a01e20', back = lost === 'head' ? [n[0] + m[4], n[1] + m[5]] : [cx + (s[0] - X) * .12, cy + (s[1] - Y) * .14]; if (old && lost === 'foot') { px(back[0] - 1, back[1] - 1, 3, 2, '#d2c6a8'); px(back[0], back[1] + 1, 1, 6, '#7a5638'); px(back[0] + 1, back[1] + 1, 1, 6, '#54382a'); } else { px(back[0] - 1, back[1] - 1, 3, 3, col); if (!old) { px(back[0], back[1], 1, 1, '#e8c8b0'); px(back[0] - 1, back[1] + 2, 1, 2, '#6e1218'); } } } }
      stock.set(id, c); if (stock.size > 700) stock.delete(stock.keys().next().value);
    }
    return [c, 0, 0, m, c.width, c.height];
  }
  const WHERE = { head: 0, arm: 3, leg: 4, body: 5 };
  function cutsOf(f, t) { if (!f.cuts || !f.cuts.length || !view.blood) return ''; const o = {}, B = {}; for (const c of f.cuts) { const i = c.part === 'body' && c.behind ? 6 : WHERE[c.part] ?? 5, r = Math.round((1.3 + c.sev * 5) * Math.min(1.35, .55 + (t - (c.t || 0)) * .16) * 2); if (c.bound) { B[i] = 1; continue; } o[i] = Math.min(11, Math.max(o[i] || 0, r) + (o[i] ? 1 : 0)); } return [...Object.keys(B).map(i => i + ':0'), ...Object.entries(o).map(q => q.join(':'))].join(' '); }
  function maskOf(who, key) { const id = who + key; let k = masks.get(id); if (!k) { const m = P[who][key]; tg.clearRect(0, 0, 160, 160); tg.drawImage(img[who], m[0], m[1], m[2], m[3], 0, 0, m[2], m[3]); const d = tg.getImageData(0, 0, m[2], m[3]).data; k = new Uint8Array(m[2] * m[3]); for (let i = 0; i < k.length; i++) k[i] = d[i * 4 + 3] > 127 ? 1 : 0; masks.set(id, k); if (masks.size > 300) masks.delete(masks.keys().next().value); } return k; }
  function shade(X, Y, w = 11, a = .36) { g.fillStyle = `rgba(14,9,16,${a})`; for (let y = -3; y <= 3; y++) { const q = Math.round(w * Math.sqrt(1 - (y / 3.6) ** 2)); g.fillRect(Math.round(X) - q, Math.round(Y) + y, q * 2, 1); } }
  function person(who, n, d, X, Y, o = {}) {
    let key = n + '_' + d; if (!P[who][key]) key = n + '_' + (d > 3 ? 6 : 1); if (!P[who][key]) key = 'g0_' + d; const [src, x, y, m, w, h] = worn(who, key, o.cuts || '', o.lost || '', o.old || ''); X = Math.round(X); Y = Math.round(Y - (o.up || 0));
    if (o.mark) { g.strokeStyle = o.mark; g.lineWidth = 1; g.beginPath(); g.ellipse(X + .5, Y + .5, 14, 7, 0, 0, TAU); g.stroke(); } if (!o.flat) shade(X, Y + (o.up || 0)); if (o.ghost) g.globalAlpha = o.ghost; g.drawImage(src, x, y, w || m[2], h || m[3], X - m[4], Y - m[5], w || m[2], h || m[3]); g.globalAlpha = 1; return [m, key];
  }

  // ---- light that is added: ki, burning arrows, the path of an edge ----
  function glow(x, y, c, a) { x = Math.round(x) - cx; y = Math.round(y) - cy; if (x < 0 || y < 0 || x >= vw || y >= vh) return; if (!box) box = [x, y, x, y]; else { if (x < box[0]) box[0] = x; else if (x > box[2]) box[2] = x; if (y < box[1]) box[1] = y; else if (y > box[3]) box[3] = y; } const i = (y * vw + x) * 4, d = gl.data; d[i] += c[0] * a; d[i + 1] += c[1] * a; d[i + 2] += c[2] * a; d[i + 3] = 255; }
  // Aura sits on the weapon: a lit rim round its real shape, small flames that lick off it, and the steel still seen inside. A, B: the ends of the blade.
  function edge(who, key, X, Y, t, k, C) {
    const m = P[who][key]; if (!(m[6] || m[8]) || k < .06) return; const mk = maskOf(who, key), w = m[2], h = m[3], on = (x, y) => { x += m[4]; y += m[5]; return x >= 0 && y >= 0 && x < w && y < h && mk[y * w + x]; };
    const ax = m[6], ay = m[7], dx = m[8] - ax, dy = m[9] - ay, LL = dx * dx + dy * dy || 1, R = 7 + k * 4, x0 = Math.floor(Math.min(ax, ax + dx) - R), x1 = Math.ceil(Math.max(ax, ax + dx) + R), y0 = Math.floor(Math.min(ay, ay + dy) - R - 5), y1 = Math.ceil(Math.max(ay, ay + dy) + R);
    const far = (x, y) => { const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / LL)); return Math.hypot(x - ax - dx * u, y - ay - dy * u); };
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const q = far(x, y), n = noise(x * .24, y * .2 + t * 6, 7);
      if (on(x, y)) { if (q > 4.5) continue; const rim = !on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1); if (rim) glow(X + x, Y + y, C[2], (.7 + n * .5) * k); else if (q < 2.5) glow(X + x, Y + y, C[1], (.45 + n * .5) * k); continue; }
      const lick = far(x, y + 3 + n * 3), v = 1 - Math.min(q, lick * .9) / R + (n - .5) * 1.1; if (q < 1.6) glow(X + x, Y + y, C[2], .6 * k); else if (v > .34) glow(X + x, Y + y, C[v > .8 ? 2 : v > .55 ? 1 : 0], (v > .55 ? .85 : .7) * k);
    }
    for (let i = 0; i < 3; i++) { const p = (t * 1.3 + i / 3) % 1, u = hash(i, Math.floor(t * 1.3 + i / 3), 5); glow(X + ax + dx * u + Math.sin(t * 5 + i * 2) * 2, Y + ay + dy * u - 3 - p * 13, C[2], (1 - p) * k); }
  }
  function stroke(at, dir, R, from, to, h0, h1, C, a, wide, torn) { for (let i = 0; i <= 80; i++) { const u = i / 80, th = from + (to - from) * u, w = Math.sin(Math.PI * u ** .8) * wide; for (let j = 0; j <= w; j += .7) { const r = R - j / M, p = at(Math.sin(dir + th) * r, Math.cos(dir + th) * r), z = (h0 + (h1 - h0) * u) * M, q = w ? j / w : 0; if (q > .72 && noise(i * .5, j, 3) > .5 || torn && noise(i * .13, j * .9, 4) > .56) continue; glow(p[0], p[1] - z, q < .34 ? C[3] : q < .62 ? C[2] : C[1], a * (q < .62 ? .8 : .5)); } } }

  // ---- the land ----
  let sheet = null;
  function put(n, x, y, clip) { const m = P.land[n]; if (m) g.drawImage(sheet || img.land, m[0], m[1], m[2], clip || m[3], Math.round(x) - m[4], Math.round(y) - m[5], m[2], clip || m[3]); }
  function flame(x, y, t) { const m = P.land.flame, i = Math.floor(t * 11) % 8; let l = i * 26 - m[6]; const cut = Math.max(0, -l); l = Math.max(0, l); g.drawImage(img.land, m[0] + l, m[1], 26 - cut, m[3], Math.round(x) - m[4] + cut, Math.round(y) - m[5], 26 - cut, m[3]); }
  // One post of a fence, cut from the painted wall. Broken stakes (0) are lower and stand apart.
  function post(fort, n, x, y, side) { if (side && fort) { post(fort, n + 5, x - 5, y - 3); post(fort, n + 3, x, y - 4); } const m = P.land[fort > 1 ? 'wall2L' : 'wall1L'], i = n % 12, full = m[3] - 9; if (!fort) { if (n % 5 > 2) return; const c = 14 + n * 7 % 11; g.drawImage(sheet || img.land, m[0] + i * 6 + 1, m[1] + 8, 6, c, Math.round(x) - 3, Math.round(y) - c + 2, 6, c); return; } g.drawImage(sheet || img.land, m[0] + i * 6 + 1, m[1] + 8, 6, full, Math.round(x) - 3, Math.round(y) - full + 2, 6, full); }

  // ---- the fight, on view.js's canvas ----
  let later = []; const trails = new WeakMap();
  // before anything of a frame is drawn: what the camera sees
  function begin(camX, camY, w, h) { cx = camX; cy = camY; later = []; if (w !== vw || h !== vh) { vw = w; vh = h; [glowC, gg] = canvas(w, h); gl = gg.createImageData(w, h); } }
  // add(x, y, f): something to draw at a place of the land, in metres. X, Y: the fight's middle, in metres; ox, oy: the same in pixels.
  function fighters(F, X, Y, ox, oy, t, add) {
    const at = f => () => { OX = ox; OY = oy; f(); }; for (const f of F.f) if (f.state === 'dead' && f.a && f.a.t > .8) add(X + f.x, Y + f.y - .33, at(() => drawFighter(f, t, F))); else if (f.state !== 'gone') add(X + f.x, Y + f.y, at(() => drawFighter(f, t, F)));
    if (view.blood) for (const b of F.bits) add(X + b.x, Y + b.y, at(() => drawBit(b, F))); for (const o of F.arrows) if (o.t < 8) add(X + o.x, Y + o.y, at(() => arrow(o, F, t)));
  }
  function loose(F, ox, oy) { OX = ox; OY = oy; for (const o of F.puffs) dust(o); if (view.blood) for (const o of F.drops) { const x = Math.round(sx(o.x)), y = Math.round(sy(o.y) - o.z * M); g.fillStyle = '#96161a'; g.fillRect(x, y, 1, 1); g.fillStyle = '#68101a'; g.fillRect(x, y - 1, 1, 1); } }
  function shine(F, ox, oy, lamp) { OX = ox; OY = oy; for (const f of F.f) if (f.flare > .12 && f.state === 'fight') lamp(sx(f.x), sy(f.y) - 20, 34 + f.flare * 14, f.flare * .5, kiOf(f)[1].join()); for (const o of F.arrows) if (o.ki && !o.stuck) lamp(sx(o.x), sy(o.y), 80, .9, '255,140,60'); if (F.me && F.me.state === 'fight') lamp(sx(F.me.x), sy(F.me.y), 74, .3, '190,200,230'); }
  // after everything else: aura and the path of an edge, as added light
  function end() { for (const q of later) q(); if (!box) return; const [a, b, c, d] = box, w = c - a + 1, h = d - b + 1; gg.putImageData(gl, 0, 0, a, b, w, h); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'screen'; g.drawImage(glowC, a, b, w, h, a, b, w, h); g.globalCompositeOperation = 'source-over'; gg.clearRect(a, b, w, h); for (let y = b; y <= d; y++) gl.data.fill(0, (y * vw + a) * 4, (y * vw + c + 1) * 4); box = null; }
  // Blood stays where it fell. ink(x, y, w, h, colour) paints on the ground.
  function stains(F, ox, oy, ink) {
    if (!view.blood) return; OX = ox; OY = oy; for (F.shown ||= 0; F.shown < F.blood.length; F.shown++) { const o = F.blood[F.shown], R = Math.max(1, Math.round(o.r * M)); ink(Math.round(sx(o.x)) - (R >> 1), Math.round(sy(o.y)), R, Math.max(1, R >> 1), F.shown % 3 ? 'rgba(92,14,18,.85)' : 'rgba(66,10,16,.85)'); }
    for (const f of F.f) if (f.pool) { const R = Math.round(f.pool * 13), q = f.wet || 0; if (R <= q) continue; f.wet = R; const X = Math.round(sx(f.x)), Y = Math.round(sy(f.y)) - 3; for (let y = -R; y <= R; y++) { let s = null; for (let x = -R; x <= R + 1; x++) { const on = x <= R && Math.hypot(x, y / DEEP) / R + (noise(x * .16 + f.id * 7, y * .3, 4) - .5) * .9 < .8; if (on && s === null) s = x; else if (!on && s !== null) { ink(X + s, Y + y, x - s, 1, 'rgba(84,12,17,.5)'); s = null; } } } }
  }

  function drawFighter(f, t, F) {
    const who = f.who || f.kind, d = dirOf(f.face), X = sx(f.x), Y = sy(f.y), a = f.a, up = a && a.w && a.w.leap && a.phase === 'hit' ? Math.sin(Math.min(1, a.t / a.hit) * Math.PI) * 26 : 0, n = frameOf(f, t);
    const lost = view.blood && f.lost ? f.lost : '', [m, key] = person(who, n, d, X, Y, { cuts: cutsOf(f, t), lost, up, flat: f.state === 'dead' && a && a.t > .5, mark: f.player && f.state === 'fight' ? 'rgba(150,210,255,.55)' : null });
    const C = kiOf(f), Xi = Math.round(X), Yi = Math.round(Y - up), k = f.flare; let trail = trails.get(F); if (!trail) trails.set(F, trail = new Map());
    if (a && a.n === 'dash') { const L = trail.get(f.id) || []; L.forEach((q, i) => { g.globalCompositeOperation = 'screen'; person(who, q[2], q[3], q[0], q[1], { ghost: .18 + i * .1, flat: 1 }); g.globalCompositeOperation = 'source-over'; }); } const Q = trail.get(f.id) || []; Q.push([X, Y, n, d]); if (Q.length > 9) Q.shift(); trail.set(f.id, Q);
    if (k > .06 && Yi - cy > -20 && Yi - cy < vh + 40) later.push(() => edge(who, key, Xi, Yi, t + f.id, k, C));
    if (a && a.w && a.w.move === 'chop' && (a.phase === 'hit' && a.t > a.hit * .3 || a.phase === 'back' && a.t < .12)) { const ki = f.lit && k > .3, u = a.phase === 'hit' ? a.t / a.hit : 1, fade = a.phase === 'hit' ? 1 : 1 - a.t / .12; later.push(() => stroke((x, y) => [X + x * M, Y + y * MY - up], a.dir, (REACH[f.held] || 1) - .05, .85, .85 - 1.5 * u, 1.5, 1.5 - .95 * u, ki ? [C[0], C[0], C[1], C[1]] : [[60, 54, 54], [100, 92, 84], [150, 138, 124], [206, 196, 176]], fade * (ki ? .75 : .4), ki ? 3.4 : 4, ki)); }
  }
  function drawBit(b, F) {
    const f = F.f[b.of], who = f.who || f.kind, m = P[who].g0_1, i = { head: 0, hand: 1, foot: 2 }[b.what], [mx, my] = mark(m, i), R = { head: 7, hand: 3, foot: 4 }[b.what], X = Math.round(sx(b.x)), Y = Math.round(sy(b.y) - b.z * M) - 2; shade(sx(b.x), sy(b.y), R, .3);
    g.save(); g.translate(X, Y); g.rotate(Math.round(b.turn / (Math.PI / 4)) * Math.PI / 4); g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip(); g.drawImage(img[who], m[0] + mx + m[4] - R, m[1] + my + m[5] - R, R * 2, R * 2, -R, -R, R * 2, R * 2); g.restore(); g.fillStyle = '#8e1a1c'; const a = b.turn + (b.what === 'head' ? Math.PI / 2 : -Math.PI / 2); g.fillRect(X + Math.round(Math.cos(a) * (R - 2)) - 1, Y + Math.round(Math.sin(a) * (R - 2)) - 1, 3, 2);
  }
  const camY = () => Math.round(view.cam);
  function snow(t, cam) { for (let i = 0; i < 70; i++) { const s = .5 + T[i + 200], x = ((T[i + 300] * W + Math.sin(t * .7 + i) * 9 - t * 6 * s) % W + W) % W, y = ((T[i + 400] * view.h + t * 24 * s - cam * .7) % view.h + view.h) % view.h; g.fillStyle = s > 1 ? 'rgba(240,244,250,.9)' : 'rgba(214,222,236,.7)'; g.fillRect(x | 0, y | 0, s > 1.2 ? 2 : 1, s > 1.2 ? 2 : 1); } }

  // ---- the map of the county ----
  const FLAG = { ours: ['#4c6a9c', '#7d9bc8', '#e2d3a4'], bandit: ['#8a2622', '#c24a3a', '#5c1a1a'], empire: ['#b57f28', '#e2ac4c', '#2c262c'], free: ['#a89c82', '#d6cbae', '#8a7f68'] };
  function banner(x, y, who, t, big) { const C = FLAG[who], n = big ? 11 : 9; g.fillStyle = '#1a1412'; g.fillRect(x - 1, y - 21, 3, 22); g.fillStyle = '#8a6a4c'; g.fillRect(x, y - 20, 1, 20); for (let i = 0; i < n; i++) { const w = Math.round(Math.sin(t * 3 - i * .7 + x) * i * .13), h = who === 'bandit' ? 7 - (i > 6 ? 3 : i % 3) : 7; g.fillStyle = '#1a1412'; g.fillRect(x + 1 + i, y - 21 + w, 1, h + 2); g.fillStyle = Math.sin(t * 3 - i * .7 + x) > 0 ? C[1] : C[0]; g.fillRect(x + 1 + i, y - 20 + w, 1, h); if (who === 'empire') { g.fillStyle = C[2]; g.fillRect(x + 1 + i, y - 17 + w, 1, 2); } if (who === 'ours' && i > 2 && i < 7) { g.fillStyle = C[2]; g.fillRect(x + 1 + i, y - 17 + w + (i === 3 || i === 6 ? -1 : 0), 1, 1); } } }
  // S: {t, season, who(id), sel, from, band: 0..1 on the way}
  function map(S) {
    const { t } = S, cam = camY(), A = S.from && PLACES[S.from].at, B = S.sel && PLACES[S.sel].at; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#1b1513'; g.fillRect(0, 0, W, view.h); g.setTransform(1, 0, 0, 1, 0, -cam); g.drawImage(land('map', S.season), 0, 0);
    if (B) { g.strokeStyle = '#1a1412'; g.lineWidth = 3; g.beginPath(); g.ellipse(B[0], B[1] + 3, 27, 16, 0, 0, TAU); g.stroke(); g.strokeStyle = '#f0cd86'; g.lineWidth = 1; g.beginPath(); g.ellipse(B[0], B[1] + 3, 27, 16, 0, 0, TAU); g.stroke(); }
    if (A && B) { const d = Math.hypot(B[0] - A[0], B[1] - A[1]); for (let q = 22 + (view.calm ? 0 : t * 9 % 8); q < d - 22; q += 8) { const x = Math.round(A[0] + (B[0] - A[0]) * q / d), y = Math.round(A[1] + (B[1] - A[1]) * q / d); g.fillStyle = '#1a1412'; g.fillRect(x - 1, y - 1, 4, 4); g.fillStyle = '#f0cd86'; g.fillRect(x, y, 2, 2); } }
    for (const [id, p] of Object.entries(PLACES).sort((a, b) => a[1].at[1] - b[1].at[1])) banner(p.at[0] + (id === 'varn' ? 12 : 17), p.at[1] - (id === 'varn' ? 22 : 2), S.who(id), t, id === S.sel);
    if (S.band != null && A && B) for (let i = 0; i < 6; i++) { const u = cl(S.band - i * .035), x = Math.round(A[0] + (B[0] - A[0]) * u) + (i % 2) * 3, y = Math.round(A[1] + (B[1] - A[1]) * u - Math.abs(Math.sin(t * 9 + i)) * 1.4); if (S.band - i * .035 < 0) continue; g.fillStyle = '#15100f'; g.fillRect(x - 2, y - 7, 5, 8); g.fillStyle = ['#a8b6d0', '#c08a5a', '#8a9a6a', '#b0584c', '#9a8f80', '#c8b070'][i]; g.fillRect(x - 1, y - 4, 3, 4); g.fillStyle = '#d8b090'; g.fillRect(x, y - 6, 1, 2); if (!i) banner(x + 3, y - 1, 'ours', t); }
    if (S.me && S.band == null) { const [x, y] = S.me.map(Math.round), u = view.calm ? 0 : Math.round(Math.sin(t * 4)); g.fillStyle = '#1a1412'; g.fillRect(x - 4, y - 13 + u, 9, 5); g.fillRect(x - 2, y - 8 + u, 5, 3); g.fillRect(x - 1, y - 5 + u, 3, 3); g.fillStyle = '#ffe2a0'; g.fillRect(x - 3, y - 12 + u, 7, 3); g.fillRect(x - 1, y - 9 + u, 3, 3); g.fillRect(x, y - 6 + u, 1, 2); }
    if (S.season === 3 && !view.calm) { g.setTransform(1, 0, 0, 1, 0, 0); snow(t, cam); }
  }
  function arrow(o, F, t) { const ux = Math.sin(o.dir), uy = Math.cos(o.dir) * DEEP, X = sx(o.x), Y = sy(o.y), z = o.stuck ? 3 : 38; if (o.ki && !o.stuck) later.push(() => { for (let i = -2; i < 13; i++) { const k = 1 - i / 13, wd = 2.6 * k + (noise(i * .4, t * 9, 2) - .5) * 2; for (let j = -wd; j <= wd; j++) glow(X - ux * i - uy * j, Y - uy * i - z + ux * j - Math.abs(j) * .4, FIRE[Math.abs(j) < wd * .5 ? 2 : 1], k * .8); } }); for (let i = 0; i < 13; i++) { g.fillStyle = i < 3 && !o.stuck ? '#c4c6cc' : i > 9 ? '#d6ceb8' : '#6a4c36'; g.fillRect(Math.round(X - ux * i * (o.stuck ? .7 : 1)), Math.round(Y - z - uy * i - (o.stuck ? i * .6 : 0)), 1, 1); } }
  function dust(o) { const X = sx(o.x + o.dx * o.t * .9), Y = sy(o.y + o.dy * o.t * .9), k = o.t / 1.1, e = 1 - (1 - k) ** 2; for (let i = 0; i < 7; i++) { const a = i / 7 * TAU + o.s, R = (3 + e * 15) * o.k, r = Math.max(1, (2.5 + e * 6) * o.k * (.7 + hash(i, o.s, 2) * .6)); const x = X + Math.cos(a) * R, y = Y + Math.sin(a) * R * DEEP - e * 5 * o.k; g.fillStyle = `rgba(150,112,96,${(1 - k) * .3})`; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.fillStyle = `rgba(220,176,134,${(1 - k) * .3})`; g.beginPath(); g.arc(x - 1, y - r * .4, r * .6, 0, TAU); g.fill(); } }
  // A face for the lists: the head and shoulders of the standing picture.
  function face(cnv, who, o = {}) { const c = cnv.getContext('2d'), key = (P[who].i_0 ? 'i' : 'g0') + '_1', [src, x, y, m] = worn(who, key, '', ''), h = mark(m, 0), s = cnv.width; c.imageSmoothingEnabled = false; c.clearRect(0, 0, s, s); c.save(); c.beginPath(); c.rect(0, 0, s, s); c.clip(); c.drawImage(src, x, y, m[2], m[3], Math.round(s / 2 - h[0] - m[4]), Math.round(s * .42 - h[1] - m[5]), m[2], m[3]); c.restore(); if (o.gone) { c.globalCompositeOperation = 'saturation'; c.fillStyle = '#777'; c.fillRect(0, 0, s, s); c.globalCompositeOperation = 'source-over'; } }
  // lets the valley (view.js) draw with the same hand on its own canvas
  function on(ctx, s) { g = ctx; sheet = s; } const back = f => (...a) => { if (cv) { g = cv.getContext('2d'); sheet = null; } return f(...a); };
  window.Draw = { load, fit, map: back(map), on, begin, fighters, loose, shine, end, stains, post, put, person, flame, shade, land, hash, noise, canvas, dirOf, MAPH: 600, face, view, M, MY, names: () => [...Object.keys(window.PICS).filter(k => k !== 'land'), 'grass', 'soil', 'map', 'land'] };
})();
