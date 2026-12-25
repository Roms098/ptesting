/* Until the Thaw: the picture. Ink and wash, all drawn in code on one canvas. */
const View = (() => {
'use strict';
const H = 3, TAU = Math.PI * 2, INK = '#12151c';
let cv, c, W = 0, Hh = 0, dpr = 1, lc, l, time = 0, hatch, pathCache = {}, flakes = [], shadeOf = {}, ripples = [];
const cam = { x: 8, y: -3, s: 40, px: 0, py: 0, key: '' }; let icons = [];
let sd = 5; const R = (a, b) => { sd = (sd * 16807) % 2147483647; return a + (sd / 2147483647) * (b - a); };
const COAT = { ines: ['#e0ae45', '#566380', '#5a4632'], oskar: ['#c9603a', '#75674f', '#2a2624'], noor: ['#4fb0a9', '#7f7886', '#1c1a1e'], teo: ['#a56ca0', '#5a7068', '#6b4a2c'] };
const TONE = { home: ['#6f7a78', '#8a7a62', '#66707f', '#7a6f62'], row: ['#5d6a66', '#857258', '#6a6f80'], shop: ['#626a72', '#7f8577'], cottage: ['#93805a', '#7d7f8c'], tools: ['#6b6f70', '#5f6668'], clinic: ['#7f8f90', '#758686', '#7c8b93'], school: ['#676d68', '#87805f', '#76796a'] };

function init(canvas) {
  cv = canvas; c = cv.getContext('2d'); lc = document.createElement('canvas'); l = lc.getContext('2d');
  const h = document.createElement('canvas'); h.width = h.height = 48; const g = h.getContext('2d'); g.strokeStyle = 'rgba(12,14,20,.5)'; g.lineWidth = 1; for (let i = -48; i < 96; i += 6) { g.beginPath(); g.moveTo(i + R(-1, 1), 0); g.lineTo(i - 48 + R(-1, 1), 48); g.stroke(); } hatch = c.createPattern(h, 'repeat');
  for (let i = 0; i < 150; i++) flakes.push([R(0, 1), R(0, 1), R(.4, 1.6), R(0, 9)]); resize();
}
function resize() { dpr = Math.min(2, devicePixelRatio || 1); W = innerWidth; Hh = innerHeight; cv.width = W * dpr; cv.height = Hh * dpr; lc.width = Math.ceil(W / 2); lc.height = Math.ceil(Hh / 2); }
const X = x => W / 2 + (x - cam.x) * cam.s, Y = y => Hh * cam.mid + (y - cam.y) * cam.s;
const FY = (pl, f) => -(f - pl.g) * H; // the floor's height, street level = 0

// ---------- drawing helpers: metres, inside a translated context ----------
const bx = (x, y, w, h, fill, line) => { c.fillStyle = fill; c.fillRect(x, y, w, h); if (line !== 0) { c.lineWidth = line || .035; c.strokeStyle = INK; c.strokeRect(x, y, w, h); } };
const ln = (pts, w, col) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.lineWidth = w; c.strokeStyle = col || INK; c.stroke(); };
const poly = (pts, fill, w) => { c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fillStyle = fill; c.fill(); if (w !== 0) { c.lineWidth = w || .03; c.strokeStyle = INK; c.stroke(); } };
const dot = (x, y, r, fill, w) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = fill; c.fill(); if (w) { c.lineWidth = w; c.strokeStyle = INK; c.stroke(); } };

// ---------- the town behind ----------
const CITY = [0, 1, 2].map(k => { const a = []; for (let x = -60; x < 90;) { const w = R(3, 8), h = R(5, 14) - k * 1.5; a.push([x, w, h, R(0, 1), R(0, 1)]); x += w * R(.8, 1.3); } return a; });
function sky(night, t) {
  const g = c.createLinearGradient(0, 0, 0, Hh); if (night) { g.addColorStop(0, '#0b1019'); g.addColorStop(.7, '#1b2636'); g.addColorStop(1, '#2a3547'); } else { g.addColorStop(0, '#6d7b8a'); g.addColorStop(.6, '#a9b1b5'); g.addColorStop(1, '#c4c5bf'); }
  c.fillStyle = g; c.fillRect(0, 0, W, Hh);
  CITY.forEach((row, k) => {
    const d = .25 + k * .2, col = (night ? ['#1d2838', '#172130', '#111927'] : ['#97a1a8', '#7e8993', '#65707c'])[k]; c.fillStyle = col; const base = Y(0);
    for (const [x, w, h, r, q] of row) { const s = cam.s * (.55 + k * .18), sx = W / 2 + (x - cam.x * d) * s; if (sx > W || sx + w * s < 0) continue; const top = base - h * s;
      c.beginPath(); c.moveTo(sx, base + 40); c.lineTo(sx, top + r * s); if (r > .6) { c.lineTo(sx + w * s * .3, top - s); c.lineTo(sx + w * s * .5, top + s * .6); c.lineTo(sx + w * s * .75, top + s * .2); } else if (r > .3) c.lineTo(sx + w * s / 2, top - s * 1.6); c.lineTo(sx + w * s, top + q * s * 2); c.lineTo(sx + w * s, base + 40); c.fill();
      if (k > 0) { c.fillStyle = night ? 'rgba(5,8,14,.55)' : 'rgba(40,48,58,.35)'; for (let i = .7; i < w - .6; i += 1.3) for (let j = 2; j < h - 1; j += 2) if ((i * 7 + j * 3 + r * 10) % 3 > .8) c.fillRect(sx + i * s, base - j * s, s * .5, s * .85); c.fillStyle = col; } }
  });
}
function snow(t, night, pl) { // only outdoors: not in the rooms, not under the street
  const top = FY(pl, pl.n - 1) - H; c.save(); c.beginPath(); c.rect(0, 0, W, Y(.05)); c.moveTo(X(-.2), Y(.1)); c.lineTo(X(-.2), Y(top)); if (pl.roof === 'gable') c.lineTo(X(pl.w / 2), Y(top - 2.7)); c.lineTo(X(pl.w + .2), Y(top)); c.lineTo(X(pl.w + .2), Y(.1)); c.closePath(); c.clip('evenodd');
  const wind = 24, n = t > 0 ? 40 : t > -8 ? 90 : 150; c.fillStyle = night ? 'rgba(205,218,235,.6)' : 'rgba(250,250,248,.85)'; for (let i = 0; i < n; i++) { const [a, b, r, p] = flakes[i], x = ((a * W + time * wind * r + Math.sin(time + p) * 14 - cam.x * 9 * r) % W + W) % W, y = (b * Hh + time * 38 * r) % Hh; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); } c.restore(); }

// ---------- the building ----------
function shell(pl, key) {
  const tones = TONE[key], top = FY(pl, pl.n - 1) - H, gy = 0;
  // ground
  c.save(); c.translate(X(0), Y(0)); c.scale(cam.s, cam.s);
  poly([-60, .12, 90, .12, 90, 20, -60, 20], '#23252b', 0); c.fillStyle = '#e4e6e4'; c.beginPath(); c.moveTo(-60, .3); for (let x = -60; x < 90; x += 1.5) c.lineTo(x, .02 - Math.abs(Math.sin(x * 1.7)) * .1); c.lineTo(90, .34); c.fill();
  // rooms
  for (let f = 0; f < pl.n; f++) {
    const y = FY(pl, f), xs = [0, ...pl.walls.filter(w => w.f === f && w.x > .1).map(w => w.x).sort((a, b) => a - b), pl.w];
    for (let i = 0; i < xs.length - 1; i++) {
      const a = xs[i], b = xs[i + 1], cellar = f < pl.g; bx(a, y - H, b - a, H, tones[(f + i) % tones.length], 0);
      sd = 900 + f * 77 + i * 13 + pl.w; // the same marks every frame
      if (cellar) { c.fillStyle = 'rgba(20,20,24,.35)'; c.fillRect(a, y - H, b - a, H); for (let k = 0; k < (b - a) * 3; k++) { const x = R(a, b - .5), v = y - Math.ceil(R(0, 9)) * .3; c.strokeStyle = 'rgba(12,14,20,.35)'; c.lineWidth = .02; c.strokeRect(x, v, .5, .3); } }
      else {
        if (i % 2) { c.fillStyle = 'rgba(255,245,220,.07)'; for (let x = a + .1; x < b - .2; x += .5) c.fillRect(x, y - H, .2, H - .9); } else { c.fillStyle = 'rgba(18,20,28,.13)'; for (let x = a + .3; x < b - .2; x += .55) for (let v = y - H + .3; v < y - 1; v += .5) { c.beginPath(); c.arc(x + (Math.round(v * 2) % 2) * .27, v, .06, 0, TAU); c.fill(); } }
        c.fillStyle = 'rgba(20,16,14,.4)'; c.fillRect(a, y - .85, b - a, .85); c.fillStyle = 'rgba(240,225,195,.18)'; c.fillRect(a, y - .87, b - a, .05);
        for (let k = 0; k < 2; k++) { const x = R(a + .4, b - .9), v = R(y - 2.7, y - 1.9), q = R(.3, .7); c.fillStyle = 'rgba(210,205,190,.13)'; c.beginPath(); c.moveTo(x, v); c.lineTo(x + q, v + .1); c.lineTo(x + q * .7, v + q); c.lineTo(x - .1, v + q * .6); c.fill(); }
        for (let x = a + 1.4; x < b - 1; x += 3.1) windowAt(x, y, f === pl.n - 1 && pl.roof === 'gable' && key === 'home', R(0, 1));
      }
    }
  }
  // roof
  if (pl.roof === 'gable') { poly([-.7, top + .05, pl.w * .5, top - 2.6, pl.w + .7, top + .05], '#2b2c33'); poly([-.9, top + .05, pl.w * .5, top - 2.75, pl.w + .9, top + .05, pl.w + .5, top + .05, pl.w * .5, top - 2.4, -.5, top + .05], '#e4e6e4', .02); bx(pl.w * .7, top - 2.7, .8, 1.6, '#3a3230'); bx(pl.w * .7 - .08, top - 2.85, .96, .2, '#e4e6e4', .02); }
  else { bx(-.3, top - .45, pl.w + .6, .5, '#2b2c33'); poly([-.35, top - .45, -.2, top - .65, pl.w * .4, top - .6, pl.w * .8, top - .72, pl.w + .35, top - .45], '#e4e6e4', .02); bx(pl.w * .2, top - 1.3, 1.2, .85, '#34363e'); ln([pl.w * .75, top - .45, pl.w * .75, top - 2.2], .05); ln([pl.w * .75 - .5, top - 1.9, pl.w * .75 + .5, top - 1.9], .04); }
  // slabs and outer walls
  for (let f = 0; f <= pl.n; f++) { const y = FY(pl, f); c.fillStyle = INK; const holes = pl.ladders.filter(q => q.f + 1 === f).map(q => q.x).sort((a, b) => a - b); let x = -.18; for (const q of holes) { c.fillRect(x, y, q - .45 - x, .16); x = q + .45; } c.fillRect(x, y, pl.w + .18 - x, .16); }
  c.fillRect(pl.w, top, .2, FY(pl, 0) - top + .16); for (let f = 0; f < pl.n; f++) if (f !== pl.g) c.fillRect(-.2, FY(pl, f) - H, .2, H + .16); c.fillRect(-.2, -H, .2, H - 2.15); 
  for (const q of pl.ladders) { const a = FY(pl, q.f), b = a - H - .25; ln([q.x - .24, a, q.x - .24, b], .055, '#1a1512'); ln([q.x + .24, a, q.x + .24, b], .055, '#1a1512'); for (let y = a - .25; y > b; y -= .32) ln([q.x - .24, y, q.x + .24, y], .045, '#3d2f24'); }
  if (key === 'home') { bx(3.05, -2.2, .7, .9, '#4a3a2a'); bx(3.15, -2.1, .5, .7, '#8d8a78', .02); dot(8.9, -2.1, .24, '#cfc6ac', .04); ln([8.9, -2.1, 8.9, -2.27], .03); ln([8.9, -2.1, 9.02, -2.05], .03); bx(16.4, -5.2, .8, .6, '#4a3a2a'); poly([16.5, -4.7, 16.8, -5, 17.1, -4.7], '#7f8a80', .01); }
  c.restore();
}
function windowAt(x, y, small, r) { const w = small ? .7 : .95, h = small ? .7 : 1.15, v = y - (small ? 2 : 2.25); bx(x, v, w, h, '#a9bccb', .07); c.fillStyle = 'rgba(255,255,255,.3)'; poly([x, v + h, x + w, v + h * .3, x + w, v + h], 'rgba(235,240,245,.35)', 0); ln([x + w / 2, v, x + w / 2, v + h], .04); ln([x, v + h / 2, x + w, v + h / 2], .04); if (r > .55) { for (const q of [.2, .65]) { c.save(); c.translate(x + w / 2, v + h * q + .1); c.rotate(r - .8); bx(-w * .68, -.09, w * 1.36, .17, '#6b5238', .025); c.restore(); } } }

// ---------- furniture ----------
const LOOK = {
  crate(o) { bx(-.45, -.62, .9, .62, '#7b5f3e'); ln([-.45, -.42, .45, -.42], .03); ln([-.45, -.2, .45, -.2], .03); if (o) poly([-.45, -.62, .45, -.62, .7, -.95, -.2, -.95], '#5e482f'); else bx(-.3, -1.05, .6, .43, '#8a6c48'); },
  pile() { for (let i = 0; i < 4; i++) { dot(-.45 + i * .3, -.14, .14, '#8a6a44', .03); dot(-.45 + i * .3, -.14, .05, '#b08d5e'); } for (let i = 0; i < 3; i++) dot(-.3 + i * .3, -.38, .14, '#7a5c3a', .03); dot(-.02, -.62, .14, '#8a6a44', .03); },
  coat(o) { ln([0, 0, 0, -1.8], .06); ln([-.25, 0, 0, -.15, .25, 0], .05); ln([-.25, -1.75, 0, -1.6, .25, -1.75], .04); if (!o) { poly([-.32, -1.65, -.05, -1.7, 0, -.7, -.42, -.75], '#4d5560'); poly([.05, -1.65, .32, -1.6, .42, -.85, .08, -.8], '#6a4433'); } },
  cupboard(o) { bx(-.5, -1.9, 1, 1.9, '#5d4630'); if (o) { bx(-.44, -1.82, .88, 1.1, '#1b1714'); ln([-.44, -1.3, .44, -1.3], .04, '#5d4630'); poly([-.5, -1.85, -.8, -1.7, -.8, -.6, -.5, -.72], '#6e543a'); } else { bx(-.44, -1.82, .42, 1.1, '#6e543a', .025); bx(.02, -1.82, .42, 1.1, '#6e543a', .025); dot(-.09, -1.25, .03, '#c9a65a'); dot(.09, -1.25, .03, '#c9a65a'); } bx(-.44, -.62, .88, .5, '#6e543a', .025); },
  drawers(o) { bx(-.5, -1, 1, 1, '#66503a'); for (let i = 0; i < 3; i++) { const q = o && i !== 1 ? .1 : 0; bx(-.42 - q, -.92 + i * .31, .84 + q * .4, .25, '#7a6147', .025); dot(0, -.8 + i * .31, .03, '#c9a65a'); } bx(.1, -1.25, .22, .25, '#8f8a78', .02); },
  shelf(o) { bx(-.55, -1.9, 1.1, 1.9, '#3a3f45'); for (let i = 0; i < 4; i++) { const y = -1.5 + i * .47; bx(-.5, y - .33, 1, .33, '#20242a', 0); if (!o || i % 2) for (let k = 0; k < 4; k++) if ((k * 3 + i) % 4) bx(-.44 + k * .24, y - .22, .17, .22, ['#8a7a4e', '#7a4a3a', '#56707a', '#8f8d80'][(k + i) % 4], .02); ln([-.55, y, .55, y], .04); } },
  till() { bx(-.7, -.95, 1.4, .95, '#6a5139'); bx(-.75, -1.02, 1.5, .09, '#8a6c48'); bx(-.25, -1.42, .5, .4, '#454b52'); bx(-.18, -1.36, .36, .13, '#9fb0a4', .02); },
  fridge(o) { bx(-.38, -1.75, .76, 1.75, '#a9aca4'); if (o) { bx(-.32, -1.2, .64, 1.1, '#2a2f33'); poly([-.38, -1.25, -.72, -1.15, -.72, -.02, -.38, -.05], '#b9bcb4'); } else { ln([-.38, -1.22, .38, -1.22], .03); ln([.26, -1.1, .26, -.75], .04); ln([.26, -1.55, .26, -1.35], .04); } },
  cabinet(o) { bx(-.45, -1.75, .9, 1.75, '#aeb8b4'); bx(-.38, -1.67, .76, .85, o ? '#20262a' : '#6f868c', .025); ln([-.38, -1.25, .38, -1.25], .03); if (!o) for (let i = 0; i < 5; i++) { bx(-.32 + i * .13, -1.42, .08, .17, i % 2 ? '#8a5a3a' : '#dcdccf', .015); bx(-.3 + i * .13, -1, .07, .17, i % 2 ? '#dcdccf' : '#557a72', .015); } bx(-.38, -.72, .76, .6, '#9ca6a2', .025); },
  locker(o) { for (const x of [-.45, 0]) { bx(x, -1.85, .45, 1.85, '#59666a'); if (o && x < 0) bx(x + .05, -1.78, .35, 1.7, '#181c20', 0); else { for (let i = 0; i < 3; i++) ln([x + .12, -1.65 + i * .08, x + .33, -1.65 + i * .08], .02); dot(x + .37, -.95, .03, '#20242a'); } } },
  bed() { bx(-.9, -.35, 1.8, .14, '#4e3b2b'); ln([-.88, 0, -.88, -.85], .07); ln([.88, 0, .88, -.6], .07); bx(-.85, -.55, 1.7, .22, '#b9b4a4'); poly([-.35, -.62, .86, -.6, .88, -.25, -.4, -.25], '#6c4a48'); bx(-.8, -.68, .4, .15, '#d5d0c0'); },
  pack() { poly([-.3, 0, -.34, -.42, -.15, -.55, .18, -.52, .34, -.36, .3, 0], '#6a5a3c'); ln([-.2, -.3, .22, -.3], .03); } };
const BUILT = {
  bench() { bx(-.95, -.88, 1.9, .1, '#8a6c48'); ln([-.8, -.8, -.8, 0], .09); ln([.8, -.8, .8, 0], .09); bx(-.7, -.3, 1.4, .06, '#5e482f'); bx(.35, -1.08, .3, .2, '#454b52'); ln([-.6, -.92, -.2, -1], .05, '#6b7178'); bx(-.8, -2, 1.5, .65, '#5e482f'); ln([-.6, -1.9, -.6, -1.5], .05, '#9aa0a4'); ln([-.3, -1.9, -.3, -1.55], .06, '#a8512f'); ln([0, -1.9, .15, -1.5], .05, '#9aa0a4'); ln([.4, -1.88, .4, -1.45], .07, '#8a6c48'); },
  stove() { bx(-.42, -.85, .84, .72, '#2d3036'); for (const x of [-.34, .34]) ln([x, -.14, x, 0], .06); bx(-.26, -.62, .4, .32, '#ff9d3c'); ln([-.16, -.62, -.16, -.3], .03); ln([-.03, -.62, -.03, -.3], .03); ln([.24, -.85, .24, -2.6, 1.2, -2.85], .13, '#22252a'); bx(-.32, -1.05, .38, .2, '#6b7178'); },
  heater() { dot(0, -.55, .42, '#34302e', .04); for (const x of [-.25, .25]) ln([x, -.2, x * 1.3, 0], .06); dot(0, -.55, .2, '#ff8a2c', .03); ln([0, -.95, 0, -2.85], .13, '#22252a'); },
  bed: LOOK.bed, bed2: LOOK.bed,
  bucket() { poly([-.6, -.4, .6, -.4, .45, 0, -.45, 0], '#6b7178'); poly([-.55, -.4, -.3, -.6, .1, -.55, .4, -.62, .56, -.4], '#e8ecee', .02); ln([.2, -2.9, .2, -2.2], .1, '#3a3f45'); ln([-.4, -1.9, .2, -2.2, .6, -2], .05); },
  trap() { bx(-.35, -.08, .7, .08, '#8a6c48'); ln([-.2, -.08, -.05, -.35, .2, -.08], .04, '#9aa0a4'); dot(.2, -.13, .05, '#c9a65a', .02); bx(-.6, -.4, .22, .4, '#59503f'); },
  chair() { poly([-.45, -1.15, -.2, -1.2, -.15, -.5, .45, -.5, .45, -.12, -.5, -.12], '#7a4a3a'); bx(-.2, -.72, .7, .16, '#8a5a48'); for (const x of [-.4, .4]) ln([x, -.12, x, 0], .06); },
  radio() { bx(-.5, -.75, 1, .07, '#6e543a'); ln([-.4, -.7, -.4, 0], .06); ln([.4, -.7, .4, 0], .06); bx(-.38, -1.18, .76, .43, '#5d4630'); dot(-.16, -.96, .13, '#c9b27a', .025); bx(.06, -1.08, .24, .1, '#ffd27a', .02); ln([.3, -1.18, .6, -1.8], .025, '#6b7178'); } };

function door(pl, w, i) {
  const y = FY(pl, w.f); c.save(); c.translate(X(w.x), Y(y)); c.scale(cam.s, cam.s); if (w.door !== 'solid' || w.x > .1) { c.fillStyle = INK; c.fillRect(-.09, -H, .18, H - 2.1); }
  if (w.door === 'open') { poly([.06, 0, .62, -.06, .62, -2.02, .06, -2.1], 'rgba(92,70,48,.92)'); dot(.52, -1, .035, '#c9a65a'); }
  else if (w.door === 'rubble') { sd = 41 + i; for (let k = 0; k < 17; k++) { c.save(); c.translate(R(-.55, .55) * (1 - k / 26), -R(.05, .3) - k * .115); c.rotate(R(-.7, .7)); bx(-.26, -.12, R(.3, .55), R(.16, .28), ['#6a6258', '#7d7467', '#54493d', '#6b5238'][k % 4], .025); c.restore(); } }
  else if (w.door === 'solid') { bx(-.12, -2.12, .2, 2.12, '#4a3626'); }
  else { bx(-.09, -2.1, .18, 2.1, w.door === 'locked' ? '#4c4f55' : '#6b5238'); if (w.door === 'locked') { ln([-.16, -1.3, .16, -1.02], .05, '#9aa0a4'); ln([-.16, -1.02, .16, -1.3], .05, '#9aa0a4'); bx(-.09, -1.02, .18, .2, '#c9a65a', .025); } if (w.hp < 4.6) ln([-.05, -1.9, .04, -1.5, -.03, -1.1], .03); }
  c.restore();
}

// ---------- people, living and dead: cel shaded, two flat tones and a hard edge ----------
const PAL = { // scarf, coat, hair, legs, each with its shadow
  ines: { sc: ['#ffc24a', '#d08a22'], co: ['#5b78b8', '#3b4f88'], ha: ['#a8683c', '#743f28'], le: ['#3d4560', '#282d42'], eye: '#d98a1e' },
  oskar: { sc: ['#f2743c', '#b8472a'], co: ['#a08a62', '#6f5c44'], ha: ['#5a4034', '#3a2824'], le: ['#4a4a52', '#2f2f38'], eye: '#5f8a4a' },
  noor: { sc: ['#46d0c2', '#2a928f'], co: ['#dcd6e2', '#a29ab8'], ha: ['#3a3450', '#221e34'], le: ['#50486a', '#352f4a'], eye: '#2fa89c' },
  teo: { sc: ['#c77ad0', '#8d4f9c'], co: ['#6fa384', '#46725f'], ha: ['#c98a4a', '#8e5a30'], le: ['#4a5570', '#30384e'], eye: '#7d5ad0' } };
const SKIN = ['#ffdfc2', '#e0a184'];
const path = pts => { const p = new Path2D(); p.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]); p.closePath(); return p; };
const curve = (x, y, segs) => { const p = new Path2D(); p.moveTo(x, y); for (const q of segs) p.quadraticCurveTo(...q); p.closePath(); return p; };
const orb = (x, y, a, b) => { const p = new Path2D(); p.ellipse(x, y, a, b === undefined ? a : b, 0, 0, TAU); return p; };
// one shape: outline first, then the shadow tone, then the light tone shifted towards the light
function cel(p, tone, ox = .05, oy = -.035, w = .05) { c.lineWidth = w; c.strokeStyle = INK; c.stroke(p); c.fillStyle = tone[1]; c.fill(p); c.save(); c.clip(p); c.translate(ox, oy); c.fillStyle = tone[0]; c.fill(p); c.restore(); }
function limb(ax, ay, bx2, by, bend, w, col) { const mx = (ax + bx2) / 2 + bend, my = (ay + by) / 2; c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(mx, my, bx2, by); c.lineWidth = w; c.strokeStyle = col; c.stroke(); }
function arm(ax, ay, bx2, by, bend, w, tone) { limb(ax, ay, bx2, by, bend, w + .05, INK); limb(ax, ay, bx2, by, bend, w, tone[1]); limb(ax + .018, ay - .012, bx2 + .018, by - .012, bend, w * .58, tone[0]); }
function boot(x, y) { cel(curve(x - .085, y - .15, [[x + .06, y - .17, x + .06, y - .1], [x + .2, y - .09, x + .19, y], [x + .05, y + .01, x - .09, y], [x - .1, y - .08, x - .085, y - .15]]), ['#4a3d3a', '#2b2326'], .02, -.03, .04); }
function eye(x, y, w, h, col, shut) { // tall, lidded, one square glint
  if (shut) { c.beginPath(); c.moveTo(x - w, y + h * .2); c.quadraticCurveTo(x, y + h * .75, x + w, y + h * .2); c.lineWidth = .026; c.strokeStyle = INK; c.stroke(); return; }
  c.fillStyle = '#fff'; c.fill(orb(x, y, w, h)); c.fillStyle = col; c.fill(orb(x + w * .16, y + h * .08, w * .74, h * .86)); c.fillStyle = INK; c.fill(orb(x + w * .2, y + h * .02, w * .38, h * .5)); c.fillStyle = '#fff'; c.fillRect(x - w * .28, y - h * .62, w * .62, h * .48);
  c.beginPath(); c.moveTo(x - w * 1.15, y - h * .45); c.quadraticCurveTo(x, y - h * 1.45, x + w * 1.2, y - h * .55); c.lineWidth = .032; c.strokeStyle = INK; c.stroke();
}
const HAIR = { // [behind the head, in front of it], round a head at 0,0 with radius .2
  ines: () => [curve(-.05, -.24, [[-.3, -.22, -.27, .02], [-.3, .16, -.22, .2], [-.12, .22, -.06, .12], [0, -.05, -.05, -.24]]), path([-.2, -.1, .2, -.12, .19, .0, .13, -.06, .09, .03, .03, -.06, -.04, .04, -.09, -.03, -.11, .14, -.2, .06])],
  oskar: () => [orb(-.05, -.02, .2), path([-.2, -.08, .16, -.12, .1, -.04, -.04, -.04, -.07, .1, -.18, .1])],
  noor: () => [curve(-.05, -.25, [[-.27, -.24, -.24, -.02], [-.46, -.06, -.46, .16], [-.46, .34, -.36, .42], [-.34, .2, -.22, .14], [0, .1, -.05, -.25]]), curve(-.2, .02, [[-.24, -.27, .02, -.26], [.25, -.24, .2, .0], [.17, -.09, .09, -.1], [.1, -.02, .04, .02], [.02, -.07, -.04, -.08], [-.04, .1, -.13, .17], [-.2, .12, -.2, .02]])],
  teo: () => [path([-.02, -.3, -.13, -.24, -.24, -.25, -.23, -.13, -.32, -.04, -.23, .03, -.25, .16, -.12, .14, .05, 0]), path([-.19, .08, -.24, -.06, -.16, -.2, -.08, -.32, -.01, -.24, .1, -.32, .13, -.21, .24, -.2, .18, -.08, .2, .02, .12, -.05, .08, .03, .02, -.06, -.03, .05, -.08, -.03, -.1, .12])] };
function head(id, x, y, tilt, o) {
  const P = PAL[id], big = id === 'oskar', [back, front] = HAIR[id](); c.save(); c.translate(x, y); c.rotate(tilt); if (id === 'teo') c.scale(1.12, 1.12);
  cel(back, [P.ha[1], P.ha[1]]);
  const jaw = big ? .17 : .12; cel(curve(-.19, -.04, [[-.18, -.21, .02, -.21], [.2, -.2, .195, -.01], [.19, .1, jaw, .15], [.07, .215, .03, .2], [-.12, .16, -.19, -.04]]), SKIN, .03, .05, .045);
  if (big) cel(path([-.13, .04, -.05, .1, .02, .095, .17, .09, .185, .12, .15, .24, .09, .2, .06, .29, 0, .22, -.07, .24, -.13, .14]), P.ha, .03, -.03, .03);
  const shut = o.shut || (time * .37 + id.length * .31) % 1 < .035, h = big ? .042 : .066;
  if (!big) { c.fillStyle = 'rgba(240,120,100,.5)'; c.fill(orb(-.02, .1, .032, .014)); c.fill(orb(.15, .1, .02, .014)); }
  eye(.035, .022, .042, h, P.eye, shut); eye(.148, .022, .028, h * .95, P.eye, shut);
  c.lineWidth = .02; c.strokeStyle = INK; c.beginPath(); const m = big ? .118 : .13; if (o.yell) { c.fillStyle = '#8c2f34'; c.fill(orb(.1, m + .01, .026, .032)); c.stroke(orb(.1, m + .01, .026, .032)); } else { c.moveTo(.08, m); c.lineTo(.12, m - .002); c.stroke(); }
  const br = o.act || o.yell ? .035 : 0; ln([-.02, -.075 - br * .3, .07, -.085 + br], big ? .036 : .02, P.ha[1]); ln([.125, -.085 + br, .185, -.075 - br * .3], big ? .032 : .018, P.ha[1]);
  if (id !== 'oskar') { cel(front, P.ha, .035, -.03, .04); if (id !== 'ines') { c.save(); c.clip(front); c.lineWidth = .028; c.strokeStyle = id === 'noor' ? '#8f86c4' : '#ffd08a'; c.beginPath(); c.arc(0, .04, .2, -Math.PI * .72, -Math.PI * .34); c.stroke(); c.restore(); } }
  if (id === 'ines') { cel(curve(-.235, -.09, [[-.3, -.29, -.02, -.31], [.24, -.31, .21, -.1], [0, -.05, -.235, -.09]]), ['#4460a0', '#2c3d70']); cel(path([.06, -.125, .22, -.13, .32, -.075, .1, -.075]), ['#2c3554', '#1c2238'], .02, -.02, .035); ln([-.21, -.115, .19, -.128], .03, '#ffc24a'); c.fillStyle = '#ffe08a'; c.fill(orb(.1, -.2, .032)); }
  if (big) { cel(curve(-.225, -.06, [[-.27, -.31, -.01, -.32], [.22, -.31, .205, -.09], [0, -.06, -.225, -.06]]), ['#b8503a', '#7e3030']); cel(path([-.235, -.13, .21, -.155, .215, -.075, -.23, -.045]), ['#d96a48', '#9a4034'], .02, -.03, .035); }
  c.restore();
}
function human(o) {
  const { x, y, dir, walk, id, run, climb, act, swing, weapon, crouch, hurt, still } = o, P = PAL[id], k = id === 'teo' ? .84 : id === 'oskar' ? 1.08 : 1, wide = id === 'oskar' ? 1.32 : id === 'teo' ? .95 : 1;
  c.save(); c.translate(X(x), Y(y)); c.scale(cam.s * k * dir, cam.s * k); c.lineCap = 'round'; c.lineJoin = 'round'; if (o.lie) { c.translate(-.75, o.floor ? -.2 : -.52); c.rotate(-Math.PI / 2 + .02); c.translate(0, 1.6); }
  const ph = walk * (run ? 2.7 : 3.9), mv = still ? 0 : 1, a = Math.sin(ph) * (run ? .42 : .27) * mv + (still ? .07 : 0), lift = q => Math.max(0, Math.cos(ph + q)) * (run ? .24 : .1) * mv, bob = (still ? Math.sin(time * 1.9 + x) * .01 : Math.abs(Math.cos(ph)) * .035) + (crouch ? .28 : 0), lean = run ? .16 : crouch ? .1 : act ? .08 : .01, wind = still ? Math.sin(time * 1.3 + x) * .02 : Math.sin(time * 8) * .05;
  const sx = lean, sy = -1.27 + bob, hx = lean * 1.5 + .02, hy = -1.47 + bob, wob = act ? Math.sin(time * 9) * .07 : 0, sleeve = P.co;
  if (climb) { const q = Math.sin(walk * 5), l1 = -.12 - Math.max(0, q) * .3, l2 = -.12 - Math.max(0, -q) * .3; arm(-.08, -.75, -.11, l1, .1, .13, [P.le[1], P.le[1]]); boot(-.11, l1 + .12); arm(.08, -.75, .12, l2, .1, .13, P.le); boot(.12, l2 + .12); }
  else { const y1 = -.12 - lift(Math.PI), y2 = -.12 - lift(0); arm(-.03, -.75 + bob, -a, y1, .08, .13, [P.le[1], P.le[1]]); boot(-a, y1 + .12); arm(.04, -.75 + bob, a, y2, .08, .14, P.le); boot(a, y2 + .12); }
  arm(sx - .05, sy + .07, act ? .4 : climb ? .16 : sx + a * .9 - .1, act ? -.92 + wob : climb ? -1.55 + Math.sin(walk * 5) * .2 : -.8 + bob, -.08, .1, [sleeve[1], sleeve[1]]);
  if (o.bag) { cel(curve(sx - .1, sy, [[sx - .46, sy - .04, sx - .45, sy + .2], [sx - .46, sy + .46, sx - .1, sy + .44], [sx - .1, sy + .2, sx - .1, sy]]), ['#b08a4e', '#74562f']); ln([sx - .42, sy + .17, sx - .16, sy + .17], .025); }
  // the coat: narrow shoulders, a flared hem
  const co = curve(sx - .13 * wide, sy, [[sx, sy - .05, sx + .12 * wide, sy], [sx + .17 * wide, sy + .2, .14 * wide + lean * .5, -.92 + bob], [.2 * wide, -.72 + bob, .24 * wide + a * .14, -.52 + bob], [.04, -.47 + bob, -.23 * wide + a * .14, -.52 + bob], [-.19 * wide, -.72 + bob, -.14 * wide + lean * .4, -.92 + bob], [sx - .19 * wide, sy + .2, sx - .13 * wide, sy]]);
  cel(co, P.co, .085, -.02); c.save(); c.clip(co); ln([.07 + lean, sy, .07 + lean * .4, -.45 + bob], .02); ln([-.3, -.9 + bob, .3, -.9 + bob], id === 'noor' ? .02 : .055, id === 'noor' ? INK : '#33262a');
  for (let i = 0; i < 3; i++) { c.fillStyle = id === 'noor' ? '#8a80a0' : '#ffd877'; c.fill(orb(.115 * wide + lean * .7, sy + .12 + i * .16, .016)); } c.restore();
  // the tail of the scarf flies behind
  const tail = still ? curve(sx - .1, sy - .04, [[sx - .2, sy + .1, sx - .15 + wind, sy + .33], [sx - .08, sy + .36, sx - .04 + wind, sy + .32], [sx - .06, sy + .1, sx - .02, sy]]) : curve(sx - .06, sy - .05, [[sx - .25, sy - .08 + wind, sx - .52, sy + .02 - wind * 1.6], [sx - .5, sy + .08, sx - .47, sy + .13 - wind * 1.4], [sx - .25, sy + .06 + wind, sx - .06, sy + .07]]); cel(tail, P.sc, .02, -.04, .04);
  head(id, hx, hy, lean * .35 + (still ? Math.sin(time * 1.1 + x) * .015 : 0), { act, yell: swing > 0 || hurt > 0, shut: o.lie || o.nap });
  cel(curve(sx - .14, sy - .03, [[sx + .02, sy - .1 + .05, sx + .15, sy - .05], [sx + .2, sy + .03, sx + .13, sy + .07], [sx, sy + .11, sx - .13, sy + .07], [sx - .19, sy + .02, sx - .14, sy - .03]]), P.sc, .02, -.035, .04);
  let ex = act ? .45 : climb ? .14 : sx - a * .9 + .1, ey = act ? -.87 - wob : climb ? -1.55 - Math.sin(walk * 5) * .2 : -.78 + bob; if (swing > 0) { const q = 1 - swing / .3; ex = .25 + Math.sin(q * 3) * .4; ey = -1.75 + q * .95; } else if (o.aim) { ex = .5; ey = -1.2; } else if (weapon) { ex += .1; ey -= .06; }
  if (weapon) { c.save(); c.translate(ex, ey); c.rotate(swing > 0 ? 1.2 - swing * 6 : weapon === 'gun' ? .5 : .6); if (weapon === 'gun') { ln([-.3, .06, 0, 0], .11); ln([0, 0, .5, -.02], .09); ln([-.3, .06, 0, 0], .07, '#a8743e'); ln([0, 0, .5, -.02], .045, '#7d8a98'); } else if (weapon === 'knife') cel(path([0, -.025, .24, -.06, .3, -.03, .02, .03]), ['#eef4f8', '#93a3b5'], 0, -.03, .035); else { ln([-.1, .05, .42, -.2], .085); ln([-.1, .05, .42, -.2], .042, weapon === 'crowbar' ? '#9fb0c0' : '#c08a50'); if (weapon === 'hatchet') cel(path([.3, -.28, .48, -.34, .58, -.12, .42, -.1]), ['#eef4f8', '#93a3b5'], .03, -.03, .04); } c.restore(); }
  if (swing > 0) { const q = 1 - swing / .3; c.beginPath(); c.arc(.12, -1.15, .72, -1.5, -1.5 + q * 1.9); c.arc(.2, -1.1, .5, -1.5 + q * 1.9, -1.4, true); c.fillStyle = 'rgba(255,246,214,.85)'; c.fill(); }
  arm(sx + .02, sy + .09, ex, ey, .06, .115, sleeve); if (id === 'noor') { const mx = (sx + ex) / 2 + .03, my = (sy + .09 + ey) / 2; c.fillStyle = '#fff'; c.fill(orb(mx, my, .05)); ln([mx - .025, my, mx + .025, my], .022, '#e2433c'); ln([mx, my - .025, mx, my + .025], .022, '#e2433c'); } cel(orb(ex, ey, .05), SKIN, .02, -.02, .035);
  c.restore();
}
const DEAD = [{ co: ['#6d8fa0', '#40566c'], ha: ['#4a4038', '#2c2628'] }, { co: ['#a87a62', '#6e4644'], ha: ['#7c8a80', '#4e5a5c'] }, { co: ['#7a78a8', '#4b4674'], ha: ['#2f3040', '#1d1d2a'] }, { co: ['#8c9a60', '#566042'], ha: ['#84583a', '#523430'] }];
function deadOne(d, i) {
  const gone = d.hp <= 0, q = gone ? Math.min(1, (d.fell || 0) * 2.4) : 0, chase = d.mode === 'chase', D = DEAD[i % 4], skin = ['#c3dcc0', '#7fa596'], le = ['#454a5a', '#2b2e3c'];
  c.save(); c.translate(X(d.x), Y(FY(cur, d.y))); c.scale(cam.s * d.dir, cam.s); c.lineCap = 'round'; c.lineJoin = 'round'; if (gone) { c.rotate(-q * 1.5); c.translate(0, q * .1); }
  const ph = d.walk * 4.4, a = Math.sin(ph) * .24, drag = Math.max(0, Math.cos(ph)) * .06, tw = Math.sin(time * (chase ? 7 : 1.3) + i * 2) * .03, lean = (chase ? .28 : .14) + (d.stag > 0 ? -.35 : 0) + tw;
  arm(-.03, -.74, -a - .04, -.12, .06, .12, [le[1], le[1]]); boot(-a - .04, 0); arm(.03, -.74, a, -.12 - drag, .12, .13, le); boot(a, -drag);
  const sx = lean, sy = -1.24, hx = lean * 1.6 + .05, hy = -1.4 + Math.abs(tw);
  const claw = (x, y, t) => { for (const s of [-.03, .005, .04]) limb(x, y, x + .09, y + s + .02, 0, .045, INK); for (const s of [-.03, .005, .04]) limb(x, y, x + .085, y + s + .02, 0, .022, t); cel(orb(x, y, .048), skin, .02, -.02, .035); };
  const fx = chase ? .56 : sx + .06 - a * .3, fy = chase ? -1.06 + tw * 2 : -.7; arm(sx - .05, sy + .07, fx, fy, .04, .085, [skin[1], skin[1]]); claw(fx, fy, skin[1]);
  const co = path([sx - .15, sy - .02, sx + .13, sy, .16 + lean * .4, -.88, .22, -.6, .13, -.67, .07, -.52, -.03, -.64, -.1, -.5, -.21, -.62, -.16, -.92]); cel(co, D.co, .08, -.02); c.save(); c.clip(co); ln([sx + .03, sy + .16, sx + .15, sy + .2, sx + .05, sy + .25, sx + .17, sy + .3], .02); ln([.02, -.88, .12, -.8], .02); c.restore();
  c.save(); c.translate(hx, hy); c.rotate(.2 + tw * 3);
  cel(path([-.02, -.24, -.14, -.25, -.17, -.17, -.27, -.13, -.22, -.03, -.29, .08, -.2, .1, -.21, .2, -.06, .14, .04, 0]), [D.ha[1], D.ha[1]]);
  const open = chase ? .06 : .015; cel(curve(-.18, -.04, [[-.17, -.2, .02, -.2], [.19, -.19, .19, 0], [.18, .1, .14, .15 + open], [.06, .22 + open, .02, .18 + open], [-.12, .16, -.18, -.04]]), skin, .03, .045, .045);
  c.fillStyle = '#5a7a78'; c.fill(orb(.04, .015, .058, .062)); c.fill(orb(.15, .015, .036, .058)); // sunken, with a cold light in it
  if (gone) { for (const [ex, w] of [[.04, .03], [.15, .02]]) { ln([ex - w, -.015, ex + w, .045], .02); ln([ex + w, -.015, ex - w, .045], .02); } } else { const g = chase ? '#ffe66a' : '#e8fff0', r = chase ? '#ff7a3a' : '#9fe0d0'; c.fillStyle = r; c.fill(orb(.045, .018, .04, .044)); c.fill(orb(.152, .018, .024, .042)); c.fillStyle = g; c.fill(orb(.045, .018, .027, .031)); c.fill(orb(.152, .018, .016, .03)); c.fillStyle = INK; c.fill(orb(.052, .02, .009, .013)); c.fill(orb(.156, .02, .007, .013)); }
  c.fillStyle = '#4a1f2a'; const m = path([.045, .1, .165, .095, .15, .135 + open, .07, .14 + open]); c.fill(m); c.lineWidth = .018; c.strokeStyle = INK; c.stroke(m); c.fillStyle = '#f4f2dc'; for (let t = 0; t < 3; t++) c.fill(path([.06 + t * .035, .1, .085 + t * .033, .1, .073 + t * .034, .125]));
  cel(path([-.18, .08, -.21, -.06, -.13, -.21, 0, -.26, .13, -.22, .21, -.12, .12, -.13, .1, -.04, .04, -.12, -.02, -.02, -.06, -.1, -.1, .07]), D.ha, .035, -.03, .04); c.restore();
  const gx = chase ? .68 : sx + .18 + a * .3, gy = chase ? -1.14 - tw * 2 : -.66, mx = sx + (gx - sx) * .5; arm(mx, (sy + .1 + gy) / 2 + .01, gx, gy, .02, .08, skin); arm(sx + .02, sy + .1, mx + .04, (sy + .1 + gy) / 2, .03, .11, D.co); claw(gx, gy, skin[0]); c.restore();
}
let cur = null;

// ---------- light: a second, small canvas laid over the picture ----------
const box = (pl, f, a, b) => { const y = FY(pl, f); return [X(a) / 2, Y(y - H) / 2, (b - a) * cam.s / 2, (H + .05) * cam.s / 2]; };
function lamp(pl, f, x, y, r, col, pow) { const [a, b] = Thaw.bounds(pl, f, x), q = box(pl, f, Math.max(a, f === pl.g ? -9 : 0), b); l.save(); l.beginPath(); l.rect(...q); l.clip(); const cx = X(x) / 2, cy = Y(FY(pl, f) + y) / 2, rr = r * cam.s / 2, g = l.createRadialGradient(cx, cy, 0, cx, cy, rr); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); l.globalAlpha = pow; l.fillStyle = g; l.fillRect(cx - rr, cy - rr, rr * 2, rr * 2); l.restore(); }
function lightHome(S, dayness) {
  const pl = S.home, m = (a, b) => Math.round(a + (b - a) * dayness); l.globalCompositeOperation = 'source-over'; l.fillStyle = `rgb(${m(72, 250)},${m(86, 248)},${m(118, 242)})`; l.fillRect(0, 0, lc.width, lc.height); const amb = l.fillStyle;
  l.fillStyle = `rgb(${m(74, 178)},${m(80, 182)},${m(104, 186)})`; for (let f = 0; f < pl.n; f++) l.fillRect(...box(pl, f, 0, pl.w)); if (pl.walls[1].door === 'rubble') { l.fillStyle = '#101218'; l.fillRect(...box(pl, 0, 0, 8.5)); }
  l.globalCompositeOperation = 'lighter'; const fl = 1 + Math.sin(time * 9) * .03 + Math.sin(time * 23) * .03;
  for (let f = 1; f < 4; f++) for (const x of [4, 13.5]) lamp(pl, f, x, -2.3, 5, '#ffcf8a', f === 1 ? .75 : .55); lamp(pl, 0, 14.5, -2.3, 5, '#ffcf8a', .45); if (pl.walls[1].door !== 'rubble') lamp(pl, 0, 4, -2.3, 4.5, '#ffcf8a', .4);
  if (S.built.stove) lamp(pl, 1, 4.6, -.6, 3.4, '#ff8a3a', .6 * fl); if (S.built.heater) lamp(pl, 2, 11.6, -.6, 3.6, '#ff8a3a', .6 * fl);
}
function lightNight(S) {
  const t = S.trip, pl = cur; l.globalCompositeOperation = 'source-over'; l.fillStyle = '#6a7da0'; l.fillRect(0, 0, lc.width, lc.height);
  for (let f = 0; f < pl.n; f++) { const xs = [0, ...pl.walls.filter(w => w.f === f && w.x > .1).map(w => w.x).sort((a, b) => a - b), pl.w]; for (let i = 0; i < xs.length - 1; i++) { const k = Thaw.room(pl, f, xs[i] + .05), want = t.view[k] ? .46 : pl.seen[k] ? .19 : .035; shadeOf[k] = (shadeOf[k] === undefined ? .02 : shadeOf[k]) + (want - (shadeOf[k] || 0)) * .12; const v = shadeOf[k]; l.fillStyle = `rgb(${v * 215 | 0},${v * 245 | 0},${v * 330 | 0})`; l.fillRect(...box(pl, f, xs[i], xs[i + 1])); } }
  l.globalCompositeOperation = 'lighter'; const y = -(t.y - t.f) * H - 1.1, fl = 1 + Math.sin(time * 13) * .02;
  for (const k in t.view) { const [f, n] = k.split(':'), ws = pl.walls.filter(w => w.f === +f).map(w => w.x).sort((a, b) => a - b), a = +n ? ws[n - 1] : -9, b = n < ws.length ? ws[n] : pl.w; l.save(); l.beginPath(); l.rect(...box(pl, +f, a, b)); l.clip(); const cx = X(t.x) / 2, cy = Y(FY(pl, t.f) + y) / 2; let r = 4.2 * cam.s / 2, g = l.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(255,214,150,${t.hidden ? .15 : .62 * fl})`); g.addColorStop(1, 'rgba(0,0,0,0)'); l.fillStyle = g; l.fillRect(cx - r, cy - r, r * 2, r * 2);
    if (!t.hidden && t.y === t.f) { r = 8.5 * cam.s / 2; g = l.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(255,226,170,${.6 * fl})`); g.addColorStop(1, 'rgba(0,0,0,0)'); l.fillStyle = g; l.beginPath(); l.moveTo(cx, cy - 2); l.lineTo(cx + t.dir * r, cy - r * .26); l.lineTo(cx + t.dir * r, cy + r * .24); l.closePath(); l.fill(); } l.restore(); }
}

// ---------- one frame ----------
function draw(S, o, dt) { // o: sel (whose turn), spots (things to tap), pan, menu
  time += dt; const night = S.phase === 'night' && S.trip, pl = cur = night ? S.town[S.place] : S.home, key = night ? S.place : 'home', t = S.trip, port = W < Hh;
  const fit = Math.min(W / (pl.w + 3), (Hh - 190) / (pl.n * H + 2.5)), s = o.menu ? Math.max(fit, port ? 26 : 30) : Math.max(fit, night ? (port ? 50 : 46) : (port ? 38 : 34)); cam.mid = o.menu ? (port ? .4 : .62) : port ? .5 : .52;
  const who = night ? t : o.sel, tx = o.menu ? pl.w / 2 + (port ? 0 : -6) : who ? who.x + (night ? t.dir * .8 : 0) : 8, ty = o.menu ? -2.6 : who ? -(who.y - pl.g) * H - 1.3 : -3, snap = cam.key !== key + S.day + o.menu, half = W / 2 / s, lo = -8 + half, hi = pl.w + 2.5 - half; cam.key = key + S.day + o.menu;
  const gx = (lo > hi ? pl.w / 2 : Math.max(lo, Math.min(hi, tx))) + (o.pan ? o.pan.x / s : 0), hv = Hh / 2 / s, top = -(pl.n - pl.g) * H - 2.8 + hv - (o.menu ? 0 : 60 / s), bot = pl.g * H + 1.4 - hv + (o.menu ? 0 : 118 / s), gy = (o.menu ? ty : top > bot ? (top + bot) / 2 : Math.max(top, Math.min(bot, ty))) + (o.pan ? o.pan.y / s : 0), e = snap ? 1 : Math.min(1, dt * 6);
  cam.s += (s - cam.s) * (snap ? 1 : .2); cam.x += (gx - cam.x) * e; cam.y += (gy - cam.y) * e;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); const dayness = o.menu ? .35 : night || S.phase === 'dusk' ? .05 : Math.max(.15, Math.min(1, (20.5 - S.hour) / 4)) * Math.min(1, .55 + (S.hour - 8) * .3);
  sky(night || dayness < .4, Thaw.temp(S)); shell(pl, key);
  const put = (f, x, fn) => { c.save(); c.translate(X(x), Y(FY(pl, f))); c.scale(cam.s, cam.s); c.lineJoin = 'round'; fn(); c.restore(); };
  if (!night) { put(1, Thaw.BENCH.x, BUILT.bench); for (const id in S.built) { const b = Thaw.BUILD[id]; if (id !== 'boards') put(b[2], b[3], BUILT[id]); } }
  pl.hides.forEach(h => put(h.f, h.x, () => { bx(-.5, -2.05, 1, 2.05, '#2c2721'); c.fillStyle = '#0a0b0e'; c.fillRect(-.42, -1.97, .84, 1.97); poly([-.42, -1.97, -.18, -1.97, -.26, 0, -.42, 0], '#5a4a48', .02); poly([.42, -1.97, .22, -1.97, .3, 0, .42, 0], '#5a4a48', .02); }));
  pl.boxes.forEach(b => put(b.f, b.x, () => LOOK[b.look](b.open)));
  (pl.folk || []).forEach((p, i) => put(p.f, p.x, () => { bx(-.35, -.5, .7, .5, '#5d4630'); c.lineCap = 'round'; limb(0, -.6, .3, -.02, .25, .13, '#26292f'); poly([-.18, -.5, .2, -.5, .13, -1.1, -.13, -1.1], i ? '#6a5a62' : '#55604f'); dot(.03, -1.24, .12, '#d2b79c', .022); c.beginPath(); c.arc(0, -1.27, .13, Math.PI * .8, Math.PI * 1.9); c.fillStyle = '#d9d9d2'; c.fill(); }));
  if (night) pl.dead.forEach((d, i) => { if (t.view[Thaw.room(pl, d.f, d.x)] || (d.hp <= 0 && pl.seen[Thaw.room(pl, d.f, d.x)])) deadOne(d, i); });
  if (night) { const me = S.people.find(p => p.id === t.who), acting = t.act && t.act.t > 0 && t.act.k !== 'go'; if (t.hidden) c.globalAlpha = .45; if (t.dead) { human({ x: t.x, y: FY(pl, t.y), dir: t.dir, walk: 0, id: t.who, still: true, lie: true, floor: true }); } else human({ x: t.x, y: FY(pl, t.y), dir: t.dir, walk: t.walk, id: t.who, run: t.run && t.path.length, climb: t.climb, act: acting, swing: t.swing, weapon: Thaw.best(t.bag) || (t.bag.gun ? 'gun' : ''), bag: true, still: !t.path.length, crouch: t.hidden, hurt: t.hurt }); c.globalAlpha = 1; }
  else Thaw.home(S).forEach(p => { const k = p.task && p.task.on ? p.task.job.k : ''; human({ x: p.x, y: FY(pl, p.y) - (k === 'sleep' && p.task.x < 7 ? .1 : 0), dir: p.dir, walk: p.walk, id: p.id, climb: p.climb, still: !p.path.length, act: k && !['sleep', 'sit', 'read', 'radio'].includes(k), lie: k === 'sleep', crouch: k === 'sit' || k === 'read', nap: false }); });
  pl.walls.forEach((w, i) => { if (w.door !== 'open' || true) door(pl, w, i); });
  if (!night && S.built.boards) put(1, 0, () => { for (let i = 0; i < S.built.boards * 2; i++) { c.save(); c.translate(.12, -.3 - i * .3); c.rotate((i % 2 ? .16 : -.12)); bx(-.12, -.09, .62, .18, '#8a6c48', .025); c.restore(); } });
  c.save(); c.globalAlpha = .05; c.fillStyle = hatch; c.fillRect(0, 0, W, Hh); c.restore();
  // light
  l.setTransform(1, 0, 0, 1, 0, 0); if (night) lightNight(S); else lightHome(S, dayness); c.globalCompositeOperation = 'multiply'; c.imageSmoothingEnabled = true; c.drawImage(lc, 0, 0, W, Hh); c.globalCompositeOperation = 'source-over';
  snow(Thaw.temp(S), night || dayness < .4, pl);
  // eyes and sounds in the dark
  if (night) { pl.dead.forEach(d => { if (d.hp > 0 && !t.view[Thaw.room(pl, d.f, d.x)] && Math.hypot(d.x - t.x, (d.f - t.f) * 3) < 11) { const q = (time * .7 + d.home) % 1.6; if (q < 1 && (d.path || []).length) ring(d.x, FY(pl, d.y) - .9, .25 + q * .7, `rgba(226,96,70,${.6 * (1 - q)})`); } if (d.hp > 0 && d.notice > .15 && d.mode !== 'chase' && t.view[Thaw.room(pl, d.f, d.x)]) { c.fillStyle = 'rgba(12,14,20,.7)'; c.fillRect(X(d.x) - 17, Y(FY(pl, d.y) - 2) - 3, 34, 6); c.fillStyle = '#e2a046'; c.fillRect(X(d.x) - 16, Y(FY(pl, d.y) - 2) - 2, 32 * Math.min(1, d.notice), 4); } }); }
  for (let i = ripples.length - 1; i >= 0; i--) { const r = ripples[i]; r.t += dt * 1.8; if (r.t > 1) { ripples.splice(i, 1); continue; } ring(r.x, FY(pl, r.f) - .5, r.r * r.t, `rgba(236,226,200,${.32 * (1 - r.t)})`); }
  // progress and things to tap
  const bar = (x, y, f) => { c.lineWidth = 5; c.strokeStyle = 'rgba(12,14,20,.75)'; c.beginPath(); c.arc(X(x), Y(y), 12, 0, TAU); c.stroke(); c.strokeStyle = '#f0c873'; c.beginPath(); c.arc(X(x), Y(y), 12, -Math.PI / 2, -Math.PI / 2 + f * TAU); c.stroke(); };
  if (night) { const a = t.act; if (a && a.t > 0 && a.k !== 'go') bar(t.x, FY(pl, t.y) - 2.25, Math.min(1, a.t / (a.k === 'box' ? 2.2 : a.need || 1))); } else Thaw.home(S).forEach(p => { const k = p.task; if (k && k.on && k.job.k !== 'sleep') bar(p.x, FY(pl, p.y) - 2.2, Math.min(1, k.t / k.need)); });
  if (o.sel && !night && !o.menu) { const p = o.sel; c.fillStyle = '#f0c873'; const x = X(p.x), y = Y(FY(pl, p.y) - 1.95 * (p.id === 'teo' ? .9 : 1)) + Math.sin(time * 3) * 2; if (!(p.task && p.task.on)) { c.beginPath(); c.moveTo(x - 7, y - 8); c.lineTo(x + 7, y - 8); c.lineTo(x, y); c.fill(); } }
  icons = (o.spots || []).map(q => ({ q, x: X(q.x), y: Y(FY(pl, q.f) - (q.up || 2.25)) }));
  for (const { q, x, y } of icons) { c.beginPath(); c.arc(x, y, 17, 0, TAU); c.fillStyle = q.hot ? '#a83f2c' : q.dim ? 'rgba(24,28,37,.66)' : 'rgba(24,28,37,.92)'; c.fill(); c.lineWidth = 1.5; c.strokeStyle = q.hot ? '#f3c5b4' : q.dim ? 'rgba(236,226,200,.4)' : '#ece2c8'; c.stroke(); c.save(); c.translate(x - 10, y - 10); c.scale(.84, .84); c.lineWidth = 2; c.lineCap = c.lineJoin = 'round'; c.stroke(pathCache[q.icon] || (pathCache[q.icon] = new Path2D(ICON[q.icon]))); c.restore(); }
  if (night && t.hurt > 0) { const g = c.createRadialGradient(W / 2, Hh / 2, Math.min(W, Hh) * .3, W / 2, Hh / 2, Math.max(W, Hh) * .7); g.addColorStop(0, 'rgba(120,20,12,0)'); g.addColorStop(1, `rgba(120,20,12,${t.hurt * 1.4})`); c.fillStyle = g; c.fillRect(0, 0, W, Hh); }
}
const ring = (x, y, r, col) => { c.beginPath(); c.arc(X(x), Y(y), r * cam.s, 0, TAU); c.lineWidth = 2; c.strokeStyle = col; c.stroke(); };
const face = (id, el) => { const k = el.getContext('2d'), keep = [c, cam.x, cam.y, cam.s, cam.mid, W, Hh]; c = k; W = Hh = 0; cam.mid = 0; cam.x = cam.y = 0; cam.s = 150; k.setTransform(1, 0, 0, 1, 0, 0); k.clearRect(0, 0, 112, 112); k.fillStyle = '#39414f'; k.fillRect(0, 0, 112, 112); const kk = id === 'teo' ? .84 : id === 'oskar' ? 1.08 : 1; k.translate(id === 'oskar' ? 52 : 50, 66 + 1.47 * 150 * kk * .92); k.scale(.92, .92); human({ x: 0, y: 0, dir: 1, walk: 0, id, still: true }); [c, cam.x, cam.y, cam.s, cam.mid, W, Hh] = keep; };
return { init, resize, draw, face, ripple(e) { if (ripples.length < 8 && e.r > 1.6) ripples.push({ x: e.x, f: e.f, r: Math.min(e.r, 9), t: 0 }); }, forget() { shadeOf = {}; ripples = []; }, tap(x, y) { let b = null, bd = 27; for (const i of icons) { const d = Math.hypot(i.x - x, i.y - y); if (d < bd) { bd = d; b = i.q; } } return b; }, floorAt(x, y) { const wx = cam.x + (x - W / 2) / cam.s, wy = cam.y + (y - Hh * cam.mid) / cam.s; return { x: wx, f: Math.max(0, Math.min(cur.n - 1, Math.floor(-wy / H) + cur.g + (wy > 0 && wy < .5 ? 1 : 0))) }; }, at: (S, x, f, y) => [X(x), Y(FY(cur, f) - y)] };
})();
