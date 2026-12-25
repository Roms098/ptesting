// The 3D table: painted floor, furniture, cut-out creatures, camera, and the
// animation for every engine event. Knows nothing about whose turn it is.
(function () {
  'use strict';
  // Chrome before 99 has no rounded rectangles on a canvas.
  const pen = CanvasRenderingContext2D.prototype; if (!pen.roundRect) pen.roundRect = function (x, y, w, h, r) { this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath(); };
  const T = THREE, E = Engine, S3 = Math.sqrt(3);
  T.ColorManagement.enabled = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Whoever holds this device is blue and the enemy red, in whichever seat an online battle puts them.
  const BLUE = '#2f8dff', RED = '#f0392b', TEAM = [BLUE, RED], foe = p => TEAM[p] === RED;
  const seat = me => { TEAM[0] = me ? RED : BLUE; TEAM[1] = me ? BLUE : RED; };
  // Night in every one of them: cold moonlight on dark ground, black at the edges.
  const THEMES = {
    pillow: { lit: '#8fb0b4', mid: '#2f4a50', dark: '#101d26', far: '#04080c', sun: '#cfe6ff', cloth: ['#3f5f63', '#6b7f7c'], hex: '#4b6c70', toys: 'yard' },
    quilt: { lit: '#a08aa8', mid: '#43304f', dark: '#1a1026', far: '#07040d', sun: '#e4d0ff', cloth: ['#5a4668', '#7d6a86'], hex: '#66517a', toys: 'crypt' },
    rug: { lit: '#7f98b8', mid: '#263a58', dark: '#0d1628', far: '#03060d', sun: '#cfe0ff', cloth: ['#3a5272', '#647a94'], hex: '#456084', toys: 'yard' },
    picnic: { lit: '#b09a78', mid: '#4f3b2c', dark: '#1f140f', far: '#080504', sun: '#ffe2b8', cloth: ['#6b553e', '#8c7658'], hex: '#77614a', toys: 'wood' },
    bog: { lit: '#8fa07a', mid: '#32442f', dark: '#121d16', far: '#050906', sun: '#e0ffc0', cloth: ['#4d6145', '#74855f'], hex: '#586d50', toys: 'wood' },
    hearth: { lit: '#b07a62', mid: '#4d2428', dark: '#1d0b10', far: '#090305', sun: '#ffc890', cloth: ['#6e3a3a', '#8f5a4c'], hex: '#7a4444', toys: 'crypt' },
    edge: { lit: '#938ab8', mid: '#352e58', dark: '#130e28', far: '#040309', sun: '#ddd4ff', cloth: ['#574f82', '#7e76a4'], hex: '#625a90', toys: 'yard' }
  };
  const pos = i => { const c = i % E.W, r = (i / E.W) | 0; return new T.Vector3(S3 * (c + (r & 1) * 0.5 - 5), 0, 1.5 * (r - 3)); };
  const ELEV = 0.78, TALL = 1 / Math.cos(ELEV) * 0.94; // stretch upright cut-outs to undo the camera's tilt

  let renderer, scene, cam, world, canvas, over, W = 1, H = 1, theme, map;
  let units = new Map(), hearts = [], tiles = [], locks = {}, fires = {}, beams = [], tweens = [], bits = [], pulse = [];
  let yaw = 0, zoom = 1, pan = new T.Vector3(), fit = { d: 40, t: new T.Vector3() }, shake = 0, clock = 0, still = 0, room = [], watchers = [], inset = { top: 60, bottom: 100, side: 10 };
  const masks = {}, tex = {}, dim = { value: new T.Color('#ffffff') }, time = { value: 0 }; // shared by every cut-out
  const wash = { goal: new T.Color('#ffffff'), now: new T.Color('#ffffff'), deep: 0, k: 0 }; // colour of the room
  const cine = { p: null, z: 1, hold: 0, off: new T.Vector3(), zoom: 1 }; // where the action is
  let pops = [];

  // ---------- small helpers ----------
  const rand = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const ease = { out: t => 1 - (1 - t) ** 3, in: t => t * t, io: t => t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2, back: t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2, lin: t => t };
  const tween = (ms, fn, e = ease.out) => new Promise(done => tweens.push({ t: 0, ms, fn, e, done }));
  const wait = ms => tween(ms, () => {});
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  function texture(c) { const t = new T.CanvasTexture(c); t.anisotropy = 4; return t; }
  function loadImg(name, src, px = 384) {
    return tex[name] ? Promise.resolve() : new Promise((ok, no) => {
      const im = new Image(); im.onload = () => { const c = cv(px, px); c.getContext('2d').drawImage(im, 0, 0, px, px); tex[name] = texture(c); ok(); }; im.onerror = no; im.src = src;
    });
  }
  // A creature's twenty-four poses on one sheet. The canvas is there at once and the picture lands a moment later.
  const SHEET = 1.179; // the sheet leaves this much more room around a creature than its card picture
  // One picture is unpacked at a time, with a frame in between, so a match never freezes while its creatures arrive.
  // A creature on the board goes to the front: online, nobody knows a rival's card before it is played.
  let queue = [], busy = false;
  function sheet(k, now) {
    if (tex[k]) { const i = now ? queue.findIndex(q => q[0] === k && q[2] === tex[k]) : -1; if (i > 0) queue.unshift(queue.splice(i, 1)[0]); return; }
    const { w, h } = Art.SHEET, c = cv(w, h); tex[k] = texture(c); tex[k].version = 0; queue[now ? 'unshift' : 'push']([k, c, tex[k]]); if (!busy) unpack();
  }
  async function unpack() {
    busy = true;
    for (let job; (job = queue.shift());) { const [k, c, t] = job; if (tex[k] !== t) continue;
      for (let go = 0; go < 3; go++) try {
        const im = new Image(), src = Art.sheet(k); await (go ? new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = src; }) : (im.src = src, im.decode()));
        if (tex[k] === t) { c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); t.needsUpdate = true; t.userData.drawn = true; delete masks[k]; } break;
      } catch (x) { console.error(k, x); await new Promise(r => setTimeout(r, 150)); }
      await new Promise(r => setTimeout(r, 16)); }
    busy = false;
  }
  // Nobody walks on stage before their picture is there, but a match never hangs on one either.
  async function drawn(k) { sheet(k, true); for (let n = 0; n < 100 && tex[k] && !tex[k].userData.drawn; n++) await new Promise(r => setTimeout(r, 40)); }
  function softDot() { const c = cv(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return texture(c); }
  // A picture on a coarse grid of `n` squares across. bands: see-through in dithered steps; shade: lit from the top left; line: an ink edge; col: keeps its own colours. Anything else is plain white or clear.
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  function pixels(t, n, o = {}) {
    const im = t.image, m = Math.round(n * im.height / im.width), c = cv(n, m), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; const e = o.line ? 1 : 0; g.drawImage(im, e, e, n - 2 * e, m - 2 * e);
    const d = g.getImageData(0, 0, n, m), a = d.data, on = Array.from({ length: n * m }, (_, i) => a[i * 4 + 3] / 255 > (o.cut || 0.42)), at = (x, y) => x >= 0 && y >= 0 && x < n && y < m && on[y * n + x];
    for (let y = 0; y < m; y++) for (let x = 0; x < n; x++) { const i = y * n + x, j = i * 4;
      if (o.bands) { a[j] = a[j + 1] = a[j + 2] = 255; a[j + 3] = Math.floor(a[j + 3] / 255 * 5 + (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16) * 51; continue; }
      if (!on[i]) { const edge = o.line && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)); a[j] = 19; a[j + 1] = 14; a[j + 2] = 23; a[j + 3] = edge ? 255 : 0; continue; }
      a[j + 3] = 255; if (o.col) { for (let q = 0; q < 3; q++) a[j + q] = Math.min(255, Math.round(a[j + q] / 36) * 36); continue; }
      if (o.shade) { const v = (x + y * 1.4) / (n * 2.4); a[j] = v < 0.42 ? 255 : v < 0.62 ? 214 : 160; a[j + 1] = v < 0.42 ? 255 : v < 0.62 ? 206 : 146; a[j + 2] = v < 0.42 ? 255 : v < 0.62 ? 226 : 190; } }
    g.putImageData(d, 0, 0); const r = texture(c); r.magFilter = T.NearestFilter; return r;
  }
  function puffTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y, r] of [[24, 34, 17], [40, 30, 17], [33, 44, 15]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } return texture(c); }
  function starTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i & 1 ? 9 : 31; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); return texture(c); }

  function ringTex() { const c = cv(128, 128), g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.arc(64, 64, 52, 0.3, 4.4); g.stroke(); g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 54, 4.7, 6.3); g.stroke(); g.globalAlpha = 0.25; g.lineWidth = 20; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.stroke(); return texture(c); }
  function blastTex() { const c = cv(256, 256), g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 10, 128, 128, 126); r.addColorStop(0, '#fff'); r.addColorStop(0.5, 'rgba(255,255,255,.95)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.beginPath(); for (let i = 0; i < 34; i++) { const a = i / 34 * 6.283, d = i & 1 ? 52 + (i * 37 % 22) : 84 + (i * 53 % 42); g.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); } g.fill(); return texture(c); }
  // A charm sewn into the blanket under a shard, in the same running stitch as the patches; splinters circle above it.
  function sigilTex() {
    const c = cv(512, 512), g = c.getContext('2d'); g.lineJoin = g.lineCap = 'round'; g.translate(256, 256);
    const sew = (path, w, dash) => { g.setLineDash(dash); for (const [dy, col, k] of [[4, 'rgba(30,14,40,.4)', w + 1], [0, '#fff', w]]) { g.save(); g.translate(0, dy); g.strokeStyle = col; g.lineWidth = k; g.beginPath(); path(); g.stroke(); g.restore(); } };
    sew(() => g.arc(0, 0, 236, 0, 6.283), 8, [26, 17]); sew(() => g.arc(0, 0, 204, 0, 6.283), 5, [9, 13]);
    for (let i = 0; i < 6; i++) { const a = i * 1.0472; sew(() => { for (const [q, d] of [[0, 200], [0.12, 168], [0, 134], [-0.12, 168], [0, 200]]) g.lineTo(Math.sin(a + q) * d, Math.cos(a + q) * d); }, 5, [12, 9]); }
    return texture(c);
  }
  function chipTex() { const c = cv(64, 96), g = c.getContext('2d'), poly = (q, f) => { g.beginPath(); for (const [x, y] of q) g.lineTo(x, y); g.closePath(); if (f) { g.fillStyle = f; g.fill(); } else g.stroke(); }; const all = [[32, 6], [56, 36], [32, 90], [8, 36]]; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = '#15100f'; poly(all, '#fff'); poly([[32, 6], [56, 36], [32, 90]], '#9a9ab8'); poly(all); return texture(c); }
  function scrapTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#15100f'; g.lineWidth = 6; g.lineJoin = 'round'; g.beginPath(); for (const [x, y] of [[10, 20], [34, 8], [56, 28], [44, 54], [18, 48]]) g.lineTo(x, y); g.closePath(); g.fill(); g.stroke(); return texture(c); }
  function fadeTex() { const c = cv(64, 128), g = c.getContext('2d'), q = g.createLinearGradient(0, 128, 0, 0); q.addColorStop(0, '#fff'); q.addColorStop(0.35, '#ffffff99'); q.addColorStop(1, '#ffffff00'); g.fillStyle = q; g.fillRect(0, 0, 64, 128); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#0005'; for (const x of [6, 17, 31, 42, 57]) g.fillRect(x, 0, 4, 128); return texture(c); }
  // One claw mark: a long bent sliver, pointed at both ends.
  function clawTex() { const c = cv(128, 128), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(78, 2); g.quadraticCurveTo(26, 60, 56, 126); g.quadraticCurveTo(66, 62, 78, 2); g.fill(); return texture(c); }
  function scrTex() { const c = cv(256, 256), g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineJoin = 'miter'; g.lineCap = 'round'; for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.3; g.lineWidth = 3 + k % 3 * 1.5; g.beginPath(); for (let i = 0; i < 6; i++) { const d = 58 + i * 11, b = a + (i % 2 ? 0.17 : -0.12) + i * 0.05; g.lineTo(128 + Math.cos(b) * d, 128 + Math.sin(b) * d); } g.stroke(); } return texture(c); }

  // ---------- painted world ----------
  const GX = 38, GZ = 26, PX = 54;
  function hexPath(g, x, y, r) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); }
  // How far the cloth reaches past the outermost hexes, so small boards get a small blanket.
  const cloth = () => { let x = 0, z = 0; for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const p = pos(i); x = Math.max(x, Math.abs(p.x)); z = Math.max(z, Math.abs(p.z)); } return [x + 2.94, z + 2.2]; };
  // Plain ground: one colour with a faint seam, so the only bright hexes are the blue and red ones.
  function patch(g, x, y, col, th) {
    hexPath(g, x, y, 1.01); g.fillStyle = col; g.fill(); g.globalAlpha = 0.2; g.strokeStyle = th.dark; g.lineWidth = 0.04; hexPath(g, x, y, 0.985); g.stroke(); g.globalAlpha = 1;
  }
  const SHARD = 0.7; // size of the dream shard, its charm and its cushion
  const bad = [];
  // The four bad grounds, each with its own colour and its own drawing, so they read without the colour too.
  function hazard(g, x, y, t, rnd) {
    const oval = (a, b, w, h, c, r = 0) => { g.fillStyle = c; g.beginPath(); g.ellipse(x + a, y + b, w, h, r, 0, 7); g.fill(); };
    const rim = (c, r) => { hexPath(g, x, y, r); g.fillStyle = c; g.fill(); };
    g.save(); g.setLineDash([]); g.globalAlpha = 1; g.lineJoin = g.lineCap = 'round';
    if (t === '^') {
      rim('#1c0b10', 1.0); hexPath(g, x, y, 0.93); g.clip(); const R = g.createRadialGradient(x, y, 0.05, x, y, 0.95); R.addColorStop(0, '#fff2a0'); R.addColorStop(0.35, '#ffb52e'); R.addColorStop(0.75, '#ff5a1c'); R.addColorStop(1, '#b3201a'); g.fillStyle = R; g.fillRect(x - 1, y - 1, 2, 2);
      for (let k = 0; k < 6; k++) { const a = k * 1.047 + rnd() * 0.4, d = 0.62 + rnd() * 0.12, cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d; g.beginPath(); for (let i = 0; i < 6; i++) { const q = i * 1.047 + rnd() * 0.5, r = 0.2 + rnd() * 0.12; g.lineTo(cx + Math.cos(q) * r, cy + Math.sin(q) * r * 0.85); } g.closePath(); g.fillStyle = '#3a1518'; g.fill(); g.strokeStyle = '#ffd23f'; g.lineWidth = 0.035; g.stroke(); }
      oval(-0.12, 0.04, 0.1, 0.07, '#fffbe0'); oval(0.2, -0.12, 0.06, 0.045, '#fffbe0');
    } else if (t === '~') {
      rim('#16241c', 1.0); hexPath(g, x, y, 0.93); g.fillStyle = '#4a5a2c'; g.fill(); g.clip(); oval(0, 0.05, 0.8, 0.66, '#5f7434'); oval(0.05, 0.1, 0.55, 0.42, '#3f4f28');
      g.strokeStyle = '#a9bd62'; g.lineWidth = 0.05; for (const [a, b, r] of [[-0.25, -0.2, 0.2], [0.28, 0.22, 0.26], [-0.1, 0.42, 0.14]]) { g.beginPath(); g.ellipse(x + a, y + b, r, r * 0.5, 0, 0.2, 5.4); g.stroke(); }
      g.strokeStyle = '#16241c'; g.lineWidth = 0.13; for (let k = 0; k < 4; k++) { const a = -0.62 + k * 0.13 + rnd() * 0.05; for (const [c, w] of [['#16241c', 0.13], ['#8fae4a', 0.07]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x + a, y + 0.1); g.quadraticCurveTo(x + a, y - 0.2, x + a - 0.12 + k * 0.08, y - 0.44 - (k % 2) * 0.12); g.stroke(); } }
      oval(0.42, -0.28, 0.17, 0.11, '#16241c'); oval(0.42, -0.3, 0.13, 0.08, '#8fae4a');
    } else if (t === '%') {
      rim('#1d1030', 1.0); hexPath(g, x, y, 0.93); g.fillStyle = '#4b2470'; g.fill(); g.clip(); oval(0, 0.05, 0.74, 0.62, '#7ddc2e'); oval(-0.05, 0, 0.6, 0.48, '#b4ff5a');
      for (const [a, b, r] of [[-0.62, 0.3, 0.13], [0.6, -0.34, 0.16], [0.5, 0.48, 0.1], [-0.5, -0.46, 0.1]]) oval(a, b, r, r, '#7ddc2e');
      oval(0, -0.06, 0.29, 0.25, '#2b1245'); g.fillStyle = '#2b1245'; g.fillRect(x - 0.15, y + 0.1, 0.3, 0.2); oval(-0.11, -0.06, 0.075, 0.085, '#b4ff5a'); oval(0.11, -0.06, 0.075, 0.085, '#b4ff5a'); g.fillStyle = '#b4ff5a'; g.fillRect(x - 0.065, y + 0.2, 0.03, 0.12); g.fillRect(x + 0.035, y + 0.2, 0.03, 0.12);
    } else {
      rim('#efe6ff', 1.0); g.beginPath(); for (let k = 0; k < 24; k++) { const a = k / 24 * 6.283, r = (k & 1 ? 0.72 : 0.88) + rnd() * 0.05; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); g.fillStyle = '#7a3fd0'; g.fill(); g.strokeStyle = '#15100f'; g.lineWidth = 0.05; g.stroke();
      oval(0, 0.04, 0.64, 0.58, '#3a1a78'); oval(0, 0.08, 0.52, 0.46, '#170a38'); oval(0, 0.12, 0.38, 0.33, '#05020f');
      g.strokeStyle = '#9a6cf0'; g.lineWidth = 0.045; for (const [r, a] of [[0.56, 3.5], [0.45, 0.4], [0.34, 2.2]]) { g.beginPath(); g.ellipse(x, y + 0.08, r, r * 0.88, 0, a, a + 1.5); g.stroke(); }
      oval(-0.13, 0.12, 0.055, 0.075, '#ffd23f'); oval(0.12, 0.12, 0.055, 0.075, '#ffd23f');
    }
    g.restore();
  }
  function floor(th, rnd) {
    const c = cv(GX * PX, GZ * PX), g = c.getContext('2d'); g.scale(PX, PX); g.translate(GX / 2, GZ / 2);
    g.fillStyle = th.far; g.fillRect(-GX / 2, -GZ / 2, GX, GZ); g.lineCap = g.lineJoin = 'round';
    const [ex, ez] = cloth(), hem = (o, n) => { g.beginPath(); for (const [x0, z0, x1, z1] of [[-ex, -ez, ex, -ez], [ex, -ez, ex, ez], [ex, ez, -ex, ez], [-ex, ez, -ex, -ez]]) { const L = Math.hypot(x1 - x0, z1 - z0), k = Math.round(L / 1.45); for (let i = 0; i < k; i++) { const m = (i + 0.5) / k; g.arc(x0 + (x1 - x0) * m, z0 + (z1 - z0) * m, L / k / 2 + o, 0, 7); g.closePath(); } } g.rect(-ex - o * 0.3, -ez - o * 0.3, (ex + o * 0.3) * 2, (ez + o * 0.3) * 2); };
    // Its shadow on the mattress, the hem, then the cloth itself in big loose folds.
    g.save(); g.translate(0.25, 0.5); g.filter = 'blur(12px)'; g.globalAlpha = 0.6; g.fillStyle = '#000'; hem(0.3); g.fill('nonzero'); g.restore();
    g.fillStyle = th.dark; hem(0.16); g.fill('nonzero'); g.fillStyle = th.cloth[1]; hem(0); g.fill('nonzero');
    g.fillStyle = th.mid; g.beginPath(); g.roundRect(-ex, -ez, ex * 2, ez * 2, 0.8); g.fill(); g.save(); g.clip();
    for (let r = -5; r <= 5; r++) for (let q = -8; q <= 8; q++) { const x = S3 * (q + (r & 1) * 0.5), z = 1.5 * r; hexPath(g, x, z, 1.02); g.fillStyle = th.hex; g.fill(); g.globalAlpha = 0.5; g.fillStyle = th.dark; hexPath(g, x, z, 1); g.fill(); g.globalAlpha = 1; } g.globalAlpha = 1;
    for (let i = 0; i < E.W * E.H; i++) {
      if (E.at(map, i) === ' ') continue; const q = pos(i);
      patch(g, q.x, q.z, th.hex, th); // one colour, so claimed gaps and hazards stand out
    }
    // The moon finds the middle of the ground and little else.
    g.globalCompositeOperation = 'soft-light'; const M = g.createRadialGradient(-1.5, -1.5, 0.5, 0, 0, 9); M.addColorStop(0, th.sun); M.addColorStop(1, th.sun + '00'); g.globalAlpha = 0.75; g.fillStyle = M; g.fillRect(-20, -14, 40, 28);
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = 1; const R = g.createRadialGradient(0, 0, 3, 0, 0, 13); R.addColorStop(0, '#ffffff'); R.addColorStop(0.5, '#cfc8dc'); R.addColorStop(1, th.mid); g.fillStyle = R; g.fillRect(-20, -14, 40, 28); g.globalCompositeOperation = 'source-over';
    // Spills to go around, and soft shadows under the toys.
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i), q = pos(i);
      if (t === 'o') { g.globalAlpha = 0.35; g.fillStyle = '#2a0a14'; hexPath(g, q.x + 0.05, q.z + 0.1, 1.02); g.fill(); g.globalAlpha = 1; hexPath(g, q.x, q.z, 1.02); g.fillStyle = '#4a0810'; g.fill(); }
    }
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i), q = pos(i);
      if (t === 'o') { hexPath(g, q.x, q.z + 0.03, 0.9); g.fillStyle = '#7d0f1a'; g.fill(); g.strokeStyle = '#ff8a84'; g.lineWidth = 0.08; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(q.x - 0.1 + rnd() * 0.3, q.z - 0.1, 0.4, 0.16, -0.2, 2.6, 5.2); g.stroke(); g.globalAlpha = 1; }
      if ('^~%@'.includes(t)) hazard(g, q.x, q.z, t, rnd);
      if (t === '#') { g.globalAlpha = 0.5; g.fillStyle = th.dark; g.filter = 'blur(6px)'; g.beginPath(); g.ellipse(q.x + 0.28, q.z + 0.32, 1.02, 0.78, 0.2, 0, 7); g.fill(); g.filter = 'none'; }
    }
    g.restore(); g.globalAlpha = 1;
    const V = g.createRadialGradient(0, 0, 10, 0, 0, 17); V.addColorStop(0, th.far + '00'); V.addColorStop(1, th.far); g.fillStyle = V; g.fillRect(-GX / 2, -GZ / 2, GX, GZ);
    const m = new T.Mesh(new T.PlaneGeometry(GX, GZ), new T.MeshBasicMaterial({ map: texture(c) })); m.rotation.x = -Math.PI / 2; return m;
  }

  // All toys go into one mesh. Colour comes from which way each face
  // points, so it reads as painted planes rather than lit plastic.
  function propsBuilder(th) {
    const P = [], C = [], hi = new T.Color(), lo = new T.Color(), night = new T.Color(th.dark), L = new T.Vector3(-0.45, 0.8, 0.4).normalize(), n = new T.Vector3(), c = new T.Color();
    return {
      add(geo, col, x, y, z, ry = 0, rx = 0, rz = 0, tint = 1) {
        hi.set(col); lo.copy(hi).multiplyScalar(0.42).lerp(night, 0.45);
        const g = geo.toNonIndexed(); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1))); if (!geo.userData.round) g.computeVertexNormals();
        const p = g.attributes.position, nn = g.attributes.normal;
        for (let i = 0; i < p.count; i++) { n.fromBufferAttribute(nn, i); const t = Math.max(0, n.dot(L)) ** 0.9; c.copy(lo).lerp(hi, 0.12 + t * 0.88).multiplyScalar(tint * (0.8 + 0.2 * Math.min(1, p.getY(i)))); P.push(p.getX(i), p.getY(i), p.getZ(i)); C.push(c.r, c.g, c.b); }
      },
      mesh() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); return new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true })); }
    };
  }
  // Box whose top is a little off-square, like something cut with a bread knife.
  function box(w, h, d, rnd, skew = 0.09) { const g = new T.BoxGeometry(w, h, d), p = g.attributes.position, o = {}; for (let i = 0; i < p.count; i++) { const k = [p.getX(i) > 0, p.getY(i) > 0, p.getZ(i) > 0].join(); const v = o[k] || (o[k] = [(rnd() - 0.5) * skew * 2, p.getY(i) > 0 ? (rnd() - 0.5) * skew : 0, (rnd() - 0.5) * skew * 2]); p.setXYZ(i, p.getX(i) + v[0], p.getY(i) + v[1], p.getZ(i) + v[2]); } return g; }
  const BRIGHT = ['#e8604f', '#f2b63c', '#4f9fd8', '#6fbf73', '#b07ad0', '#f08aa8'], some = (l, r) => l[r() * l.length | 0];
  const round = g => { g.userData.round = true; return g; }; // keep smooth shading
  const soft = (w, h, d) => { const g = new T.SphereGeometry(1, 20, 12), p = g.attributes.position, e = (v, k) => Math.sign(v) * Math.abs(v) ** k; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), n = new T.Vector3(x / w, y / h, z / d).normalize(); p.setXYZ(i, e(x, 0.55) * w, y * h, e(z, 0.55) * d); g.attributes.normal.setXYZ(i, n.x, n.y, n.z); } return round(g); };
  // What blocks the way: graves, coffins, dead trees, skulls and candles.
  const STONE = ['#9aa3ad', '#8b949c', '#a5a59c'];
  const candle = (b, x, z, h) => { b.add(new T.CylinderGeometry(0.13, 0.17, h, 10), '#f0e2c0', x, h / 2, z); b.add(new T.SphereGeometry(0.1, 8, 6), '#ffd060', x, h + 0.12, z, 0, 0, 0, 1.5); b.add(new T.ConeGeometry(0.08, 0.26, 8), '#ffb030', x, h + 0.26, z, 0, 0, 0, 1.6); };
  const skull = (b, x, y, z, s, a) => { b.add(round(new T.SphereGeometry(0.34 * s, 14, 10)), '#e6dcc0', x, y + 0.36 * s, z, a); b.add(new T.BoxGeometry(0.36 * s, 0.2 * s, 0.3 * s), '#d2c6a6', x + Math.sin(a) * 0.12 * s, y + 0.1 * s, z + Math.cos(a) * 0.12 * s, a); for (const k of [-1, 1]) b.add(new T.SphereGeometry(0.1 * s, 8, 6), '#0d0808', x + Math.sin(a) * 0.29 * s + Math.cos(a) * k * 0.13 * s, y + 0.36 * s, z + Math.cos(a) * 0.29 * s - Math.sin(a) * k * 0.13 * s); };
  const grave = (b, x, z, r) => { const c = some(STONE, r), a = (r() - 0.5) * 0.4, q = (r() - 0.5) * 0.22; b.add(box(1.24, 0.22, 0.66, r, 0.05), c, x, 0.11, z, a, 0, 0, 0.8); b.add(box(0.94, 0.95, 0.3, r, 0.05), c, x, 0.64, z, a, 0, q); b.add(new T.CylinderGeometry(0.47, 0.47, 0.3, 18, 1, false, -Math.PI / 2, Math.PI), c, x - q * 1.1, 1.1, z, a, -Math.PI / 2, 0); b.add(new T.BoxGeometry(0.11, 0.6, 0.06), '#3b4048', x + Math.sin(a) * 0.17, 0.8, z + Math.cos(a) * 0.17, a, 0, q); b.add(new T.BoxGeometry(0.38, 0.11, 0.06), '#3b4048', x + Math.sin(a) * 0.17, 0.92, z + Math.cos(a) * 0.17, a, 0, q); b.add(soft(0.5, 0.12, 0.3), '#4a3a2c', x, 0.06, z + 0.42, a); };
  const coffin = (b, x, z, r) => { const a = 0.35 + (r() - 0.5) * 0.5, s = new T.Shape([[-0.24, -0.86], [0.24, -0.86], [0.42, 0.32], [0.22, 0.86], [-0.22, 0.86], [-0.42, 0.32]].map(v => new T.Vector2(v[0] * 1.1, v[1]))), g = h => new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }); b.add(g(0.5), '#6b4028', x, 0.5, z, a, Math.PI / 2, 0); b.add(g(0.14), '#8d5836', x + 0.16, 0.66, z + 0.03, a + 0.18, Math.PI / 2, 0.05); b.add(new T.BoxGeometry(0.1, 0.05, 0.8), '#d8b24a', x + 0.16, 0.7, z, a + 0.18); b.add(new T.BoxGeometry(0.42, 0.05, 0.1), '#d8b24a', x + 0.16, 0.7, z + 0.14, a + 0.18); candle(b, x - 0.62, z + 0.42, 0.5); };
  const skulls = (b, x, z, r) => { skull(b, x - 0.36, 0, z + 0.2, 1.05, 0.2 - r() * 0.5); skull(b, x + 0.38, 0, z + 0.12, 1, 0.5 * r()); skull(b, x + 0.02, 0, z - 0.36, 1, 0); skull(b, x + 0.02, 0.5, z, 1.05, 0.3 - r() * 0.6); candle(b, x + 0.66, z + 0.46, 0.36); };
  const tree = (b, x, z, r, k = 1) => { const c = '#54443c', a0 = r() * 6; b.add(new T.CylinderGeometry(0.16 * k, 0.34 * k, 1.5 * k, 7), c, x, 0.75 * k, z, 0, 0, 0.08); for (let i = 0; i < 5; i++) { const a = a0 + i * 1.3, h = (0.85 + i * 0.17) * k, L = (0.95 - i * 0.08) * k, e = 0.75, ux = Math.cos(a) * Math.sin(e), uz = Math.sin(a) * Math.sin(e), uy = Math.cos(e); const m = new T.CylinderGeometry(0.03 * k, 0.09 * k, L, 5); m.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(ux, uy, uz))); b.add(m, c, x + ux * L / 2, h + uy * L / 2, z + uz * L / 2); const n = new T.CylinderGeometry(0.015 * k, 0.045 * k, L * 0.6, 4); n.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(-ux * 0.4, 1, uz).normalize())); b.add(n, c, x + ux * L * 0.75, h + uy * L * 0.75 + L * 0.25, z + uz * L * 0.75); } for (let i = 0; i < 4; i++) b.add(new T.ConeGeometry(0.13 * k, 0.5 * k, 5), c, x + Math.cos(a0 + i * 1.6) * 0.34 * k, 0.1, z + Math.sin(a0 + i * 1.6) * 0.34 * k, 0, 0, Math.cos(a0 + i * 1.6) * -1.1); };
  const TOYS = { yard: [grave, grave, tree, skulls], crypt: [coffin, skulls, grave], wood: [tree, skulls, tree, grave] };
  const bone = (b, x, z, a, r) => { const c = '#cfc4a4', w = 1 + r() * 0.5, dx = Math.cos(a), dz = -Math.sin(a); b.add(new T.CylinderGeometry(0.09, 0.09, w, 7), c, x, 0.14, z, a, 0, Math.PI / 2); for (const s of [-1, 1]) for (const k of [-1, 1]) b.add(round(new T.SphereGeometry(0.14, 8, 6)), c, x + dx * s * w / 2 + dz * k * 0.1, 0.14, z + dz * s * w / 2 - dx * k * 0.1); };
  function furnish(th, rnd) {
    const b = propsBuilder(th), set = TOYS[th.toys], [ex, ez] = cloth(), back = 6.7 - ez, side = 11.6 - ex;
    for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) === '#') { const q = pos(i); some(set, rnd)(b, q.x, q.z, rnd); }
    // Each shard floats over a sewn cushion with a button and tassels.
    for (let i = 0; i < E.W * E.H; i++) { const p = 'AB'.indexOf(E.at(map, i)); if (p < 0) continue; const q = pos(i), c = new T.Color(foe(p) ? '#e65a4c' : '#5f9fe6').lerp(new T.Color(th.cloth[0]), 0.22).getStyle(), d = new T.Color(c).lerp(new T.Color('#fff3da'), 0.75).getStyle(); const k = SHARD; b.add(soft(0.72 * k, 0.21 * k, 0.58 * k), c, q.x, 0.23 * k, q.z); b.add(round(new T.TorusGeometry(0.17 * k, 0.04 * k, 8, 18)), d, q.x, 0.41 * k, q.z, 0, Math.PI / 2); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { b.add(round(new T.SphereGeometry(0.11 * k, 9, 7)), d, q.x + x * 0.67 * k, 0.18 * k, q.z + z * 0.51 * k); b.add(new T.ConeGeometry(0.12 * k, 0.26 * k, 7), d, q.x + x * 0.76 * k, 0.12 * k, q.z + z * 0.58 * k, 0, 0, x * 0.9); } }
    // The rest of the duvet, heaped up in the dark on either side.
    for (const k of [-1, 1]) for (let z = -8; z < 9; z += 3.1) b.add(soft(2.6 + rnd(), 2.1 + rnd() * 1.6, 2.5), th.mid, k * (17.6 - side + rnd() * 1.2), 0.2, z + rnd(), rnd() * 0.8, 0, k * 0.2, 0.42);
    // At the back an iron fence, and past it dead trees and more graves.
    for (let x = -13; x < 13.5; x += 0.78) { const h = 1.9 + rnd() * 0.25, q = (rnd() - 0.5) * 0.12; b.add(new T.CylinderGeometry(0.06, 0.06, h, 5), '#5a6270', x, h / 2, back - 8.7, 0, 0, q); b.add(new T.ConeGeometry(0.14, 0.4, 5), '#6d7686', x - q, h + 0.15, back - 8.7, 0, 0, q); } for (const y of [0.55, 1.5]) b.add(new T.BoxGeometry(26.6, 0.1, 0.09), '#5a6270', 0, y, back - 8.7);
    for (let x = -12; x < 13; x += 4.6 + rnd() * 1.4) tree(b, x, back - 10 - rnd(), rnd, 2 + rnd() * 0.5);
    for (const s of [-1, 1]) for (let z = -5; z < 6; z += 2.6 + rnd() * 0.7) { const x = s * (13.2 - side + rnd() * 0.6), w = rnd(); w < 0.5 ? grave(b, x, z, rnd) : w < 0.75 ? tree(b, x, z, rnd, 1.35) : skulls(b, x, z, rnd); }
    for (let x = -10; x < 11; x += 3.6 + rnd() * 2) rnd() < 0.7 ? bone(b, x, 8 - back + rnd() * 0.5, (rnd() - 0.5) * 1.6, rnd) : skull(b, x, 0, 8 - back + rnd() * 0.4, 1, (rnd() - 0.5) * 0.8);
    return b.mesh();
  }

  function decal(draw, size, color) { const c = cv(192, 192), g = c.getContext('2d'); g.translate(96, 96); draw(g); const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ map: texture(c), transparent: true, depthWrite: false, color: color || '#ffffff' })); m.rotation.x = -Math.PI / 2; return m; }
  // A gap in a jigsaw. Whoever claims it gets their piece fitted in.
  const PIECE = new Path2D('M18 32h20c-7-18 25-18 18 0h20v20c18-7 18 25 0 18v18H18V70c16 6 16-24 0-18z');
  function piece(g, fill, ink, k) { g.save(); g.scale(k, k); g.translate(-51, -55); g.fillStyle = fill; g.fill(PIECE); g.strokeStyle = ink; g.lineWidth = 7; g.stroke(PIECE); g.restore(); }
  function lockDecal(o) {
    return decal(g => {
      const col = o < 0 ? null : TEAM[o]; g.lineJoin = g.lineCap = 'round';
      if (col) { hexPath(g, 0, 0, 90); g.fillStyle = col; g.fill(); g.strokeStyle = '#15100f'; g.lineWidth = 7; g.stroke(); hexPath(g, 0, 0, 72); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 5; g.stroke(); }
      else { hexPath(g, 0, 0, 80); g.setLineDash([26, 15]); g.strokeStyle = 'rgba(255,250,220,.85)'; g.lineWidth = 6; g.stroke(); g.setLineDash([]); }
      g.rotate(-0.12);
      if (col) { g.save(); g.translate(5, 6); piece(g, 'rgba(0,0,0,.3)', 'rgba(0,0,0,0)', 1.05); g.restore(); piece(g, foe(o) ? '#ffd9cf' : '#d6f2ff', '#15100f', 1.05); }
      else { g.fillStyle = '#fff8e6'; g.strokeStyle = '#5a4660'; g.lineWidth = 6; g.beginPath(); g.roundRect(-44, -44, 88, 88, 14); g.fill(); g.stroke(); piece(g, '#33203f', '#5a4660', 0.78); }
    }, 2.06);
  }
  // Creatures climb out of a mouse hole. Something is already looking.
  function mouseHole(p) {
    const g0 = new T.Group(); const d = decal(g => { const arch = (r, y) => { g.beginPath(); g.moveTo(-r, y); g.lineTo(-r, -6); g.arc(0, -6, r, Math.PI, 0); g.lineTo(r, y); g.closePath(); }; g.shadowColor = TEAM[p]; g.shadowBlur = 26; g.fillStyle = foe(p) ? '#ff6a5a' : '#5fd0ff'; for (let k = 0; k < 2; k++) { arch(47, 50); g.fill(); } g.shadowBlur = 0; g.fillStyle = '#120a1c'; arch(35, 50); g.fill(); g.fillStyle = '#fff'; for (const x of [-11, 11]) { g.beginPath(); g.ellipse(x, 4, 6, 8, 0, 0, 7); g.fill(); } }, 1.9); d.position.y = 0.03; g0.add(d); g0.userData.d = d;
    const c = cv(4, 64), g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 64); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(255,255,255,.75)'); g.fillStyle = l; g.fillRect(0, 0, 4, 64);
    const b = new T.Mesh(new T.CylinderGeometry(0.85, 0.42, 3.4, 20, 1, true), new T.MeshBasicMaterial({ map: texture(c), color: TEAM[p], transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); b.position.y = 1.7; g0.add(b); g0.userData.b = b; return g0;
  }

  // ---------- cut-outs ----------
  // `part` 0 is the painted front, 1 the thickness behind it, 2 the shadow it throws on the blanket.
  function cutout(name, size, part = 0, of) {
    const many = name[0] !== '_', big = many ? SHEET : 1;
    const m = new T.MeshBasicMaterial({ map: tex[name], alphaTest: 0.3, side: T.DoubleSide, ...(part === 2 ? { transparent: true, opacity: 0.4, depthWrite: false } : { alphaToCoverage: true }) });
    // All cut-outs share one compiled shader, so anything that differs between them must be a uniform, not text.
    // uN pose on the sheet, uZ size and sheet scale, uF/uC flash, uE/uEC x-ray, uK takes the room's dimming, uB lean, uW/uP walk, uL wing beat, uS idle sway
    const un = of ? { ...of.userData.un, uPt: { value: part } } : { uX: { value: 1 }, uPt: { value: part }, uF: { value: 0 }, uC: { value: new T.Color('#fff') }, uE: { value: 0 }, uEC: { value: new T.Color('#fff') }, uK: { value: 1 }, uB: { value: 0 }, uW: { value: 0 }, uP: { value: 0 }, uL: { value: 0 }, uS: { value: 0 }, uN: { value: 0 }, uZ: { value: new T.Vector2(size, big) }, uD: dim, uT: time };
    // vC cuts the outermost sliver, so a pose never shows a neighbour from the sheet.
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, un);
      s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float uB, uW, uP, uL, uS, uT, uN; uniform vec2 uZ; varying vec2 vC;\nvoid main() { vC = uv;').replace('#include <uv_vertex>', `#include <uv_vertex>
        if (uZ.y > 1.) vMapUv = vec2((mod(uN, 6.) + uv.x) / 6., (3. - floor((uN + .5) / 6.) + uv.y) / 4.);`).replace('#include <begin_vertex>', `#include <begin_vertex>
        float sz = uZ.x, h = uv.y * uZ.y, ux = (uv.x - .5) * uZ.y + .5, leg = 1. - smoothstep(.06, .34, h), sd = mix(-1., 1., smoothstep(.42, .58, ux)), a = uP * 6.283 + uT;
        transformed.y += leg * uW * sz * .05 * max(0., sin(uP + (sd > 0. ? 0. : 3.1416))) * abs(sd);
        transformed.x += leg * uW * sz * .04 * cos(uP) * sd;
        transformed.x += (uB * h * h + uS * .022 * sin(uT * 1.7) * h * h + uW * .05 * sin(uP) * h) * sz;
        transformed.x *= 1. + uS * .025 * sin(uT * 2.4) * sin(h * 3.1416);
        float out1 = abs(ux - .5) * 2.; transformed.y += uL * sz * .16 * out1 * out1 * sin(uT * 11.);`);
      s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform float uF, uE, uK, uT, uX, uPt; uniform vec2 uZ; uniform vec3 uC, uEC, uD; varying vec2 vC;
        float solid(vec2 o) { vec2 c = vC + o; return c.x < .015 || c.y < .015 || c.x > .985 || c.y > .985 ? 0. : texture2D(map, vMapUv + o * (uZ.y > 1. ? vec2(1. / 6., .25) : vec2(1.))).a; }
        void main() { if (min(min(vC.x, 1. - vC.x), min(vC.y, 1. - vC.y)) < .014) discard;`).replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec3 q = gl_FragColor.rgb; float ink = smoothstep(.34, .1, dot(q, vec3(.33)));
        // Rounds the picture off: how near is the edge on the lit side, and on the far side?
        if (uPt < .5) { vec2 L = vec2(-.55 * uX, .83); float hi = 1. - solid(L * .05), lo = 1. - solid(L * -.075);
          q = mix(q, vec3(1., .97, .88), hi * .1 * (1. - ink)); q *= mix(vec3(1.02, 1.01, 1.), vec3(.72, .67, .8), lo * .32); }
        else q = q * .34 + vec3(.05, .03, .08);
        q *= mix(vec3(1.), uD, uK);
        q = mix(q, mix(uEC * (.62 + .2 * sin(vMapUv.y * 220. - uT * 14.)), vec3(1.), ink), uE); gl_FragColor.rgb = mix(q, uC, uF); if (uPt > 1.5) gl_FragColor.rgb = vec3(.05, .02, .12);`);
    };
    const g = new T.PlaneGeometry(size * big, size * big * TALL, 12, 12); g.translate(0, size * big * TALL / 2 - 0.04 * size, 0);
    const mesh = new T.Mesh(g, m); mesh.userData = { un, name }; if (part) mesh.raycast = () => {}; return mesh;
  }
  // Gives a cut-out a body: two darker layers behind the front, like something cut from thick felt.
  function thicken(body, name, size) { { const m = cutout(name, size, 1, body); m.position.z = -0.06; body.add(m); } }
  // The outline of a cut-out laid on the ground, pointing away from the lamp.
  const slant = new T.Matrix4().set(1, 0.42, 0, 0, 0, 0, 0, 0.055, 0, -0.4, 0, 0, 0, 0, 0, 1), turn = new T.Matrix4(), squash = new T.Matrix4();
  function castShadow(m, x, y, z, up) { m.matrix.makeRotationY(yaw).multiply(slant).multiply(squash.makeScale(x, y, 1)); m.matrix.setPosition(0, 0.055, 0); m.matrix.premultiply(turn.makeTranslation(z.x + up * 0.42 * Math.cos(yaw), 0, z.z - up * 0.4 * Math.cos(yaw))); }
  function label(w) {
    const c = cv(192, 64), t = texture(c); t.generateMipmaps = false; t.minFilter = T.LinearFilter;
    const s = new T.Sprite(new T.SpriteMaterial({ map: t, depthTest: false, transparent: true })); s.scale.set(w, w / 3, 1); s.renderOrder = 20;
    s.userData.draw = (hp, max, p, st) => {
      const g = c.getContext('2d'); g.clearRect(0, 0, 192, 64);
      g.fillStyle = '#15100f'; g.beginPath(); g.roundRect(10, 26, 172, 28, 9); g.fill();
      g.fillStyle = '#3b3037'; g.fillRect(16, 32, 160, 16); g.fillStyle = TEAM[p]; g.fillRect(16, 32, 160 * hp / max, 16); g.fillStyle = 'rgba(255,255,255,.3)'; g.fillRect(16, 32, 160 * hp / max, 5);
      g.font = '900 38px "Londrina Solid", "Arial Black", sans-serif'; g.textAlign = 'center'; g.lineWidth = 9; g.lineJoin = 'round'; g.strokeStyle = '#15100f'; g.strokeText(hp, 96, 44); g.fillStyle = '#fff'; g.fillText(hp, 96, 44);
      let x = 24; for (const k of st || []) { g.beginPath(); g.arc(x, 17, 12, 0, 7); g.fillStyle = typeof k === 'number' ? '#5a4a78' : k; g.fill(); g.lineWidth = 5; g.stroke(); if (typeof k === 'number') { g.font = '900 22px "Londrina Solid", "Arial Black", sans-serif'; g.fillStyle = '#fff'; g.fillText(k, x, 25); } x += 28; }
      t.needsUpdate = true;
    };
    return s;
  }
  const blob = r => { const m = new T.Mesh(new T.CircleGeometry(r, 24), new T.MeshBasicMaterial({ color: '#0c0a10', transparent: true, opacity: 0.42, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.scale.y = 0.72; m.position.y = 0.05; return m; };
  // What a creature is doing, and the frames that lead in and out of it: [frame, ms] pairs, the last one holds.
  const ACT = { wind: [[16, 35], [10, 35], [17, 40], [11, 0]], hit: [[18, 28], [19, 60], [12, 0]], ouch: [[23, 25], [14, 0]], fall: [[14, 0]], show: [[16, 60], [10, 70], [15, 0]] }, AFTER = { hit: [[13, 75], [20, 65], [22, 45]], ouch: [[15, 70], [23, 70]], wind: [[10, 40], [16, 40]], show: [[13, 70], [20, 60], [4, 60]] };
  function posed(v, dt) {
    if (v.act !== v.was) { v.run = v.act ? ACT[v.act] : AFTER[v.was] || []; v.at = 0; v.over = !v.act; v.was = v.act; }
    v.at += dt * api.speed; let t = v.at; for (const [f, ms] of v.run) { if (!ms && !v.over) return f; if (t < ms) return f; t -= ms; } return -1;
  }
  const level = (x, l) => l[Math.round((x + 1) / 2 * (l.length - 1))];
  function addUnit(u) {
    sheet(u.k, true); const c = E.CREATURES[u.k], size = 1.66 + c.cost * 0.045, g = new T.Group(), body = cutout(u.k, size), sh = blob(0.5 + c.cost * 0.025), cast = cutout(u.k, size, 2, body), lb = label(1.55); thicken(body, u.k, size); cast.matrixAutoUpdate = false; cast.renderOrder = 1;
    const ring = new T.Mesh(new T.RingGeometry(0.74, 0.88, 6, 1), new T.MeshBasicMaterial({ color: TEAM[u.p], transparent: true, depthWrite: false })); ring.rotation.set(-Math.PI / 2, 0, Math.PI / 6); ring.position.y = 0.04;
    const lift = E.flies(u) ? 0.5 : 0; lb.position.y = size * TALL * 0.93 + lift; g.add(ring, sh, cast, body, lb); g.position.copy(pos(u.at)); world.add(g);
    const v = { id: u.id, g, body, sh, cast, ring, lb, lift, u: { ...u }, dir: u.p ? -1 : 1, hop: 0, sx: 1, sy: 1, lean: 0, walk: 0, step: 0, spin: 0, tilt: 0, look: u.p ? -1 : 1, fid: Math.random() * 7, act: '', was: '', run: [], at: 0, over: true, idle: 4 + Math.random() * 9, blink: Math.random() * 4, nap: 0.24, off: new T.Vector3(), ph: Math.random() * 6, ready: false, size };
    units.set(u.id, v); paint(v); return v;
  }
  function paint(v) { const u = v.u; v.lb.userData.draw(u.hp, u.max, u.p, [u.frozen && (u.zap ? '#ffe45c' : '#8fe6ff'), u.snared && '#ffffff', u.poison && (u.burn ? '#ff8a1f' : '#8bd450'), u.cool && u.cool].filter(Boolean)); v.body.material.color.set(u.frozen ? u.zap ? '#ffec8a' : '#8fc4ff' : u.poison ? u.burn ? '#ffc79a' : '#cdf0a0' : '#ffffff'); }
  function removeUnit(v) { world.remove(v.g); units.delete(v.id); v.g.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o === v.lb) o.material.map.dispose(); if (o.material) o.material.dispose(); }); }

  // ---------- the shard ----------
  // A real cut stone. Six sides, a waist and two points; the worse it is hurt, the more corners are knocked in.
  // In `tri`, `hide` leaves out the seam opposite that corner, so four-sided facets stay whole.
  function gemGeo(mood) {
    const N = 6, dent = mood ? (mood > 1 ? [[1, 1, 0.5], [2, 3, 0.62], [1, 4, 0.66]] : [[1, 1, 0.68]]) : [], ringAt = (k, r, y) => [...Array(N)].map((_, i) => { const a = i / N * 6.283, d = (dent.find(q => q[0] === k && q[1] === i) || [0, 0, 1])[2]; return [Math.cos(a) * r * d, y * (d < 1 ? 0.96 : 1), Math.sin(a) * r * d]; });
    const up = ringAt(1, 0.4, 1.38), mid = ringAt(2, 0.6, 0.98), top = [mood > 1 ? 0.12 : 0, mood > 1 ? 1.68 : 1.95, 0], low = [0, 0, 0], P = [], B = [];
    const tri = (a, b, c, hide) => { P.push(...a, ...b, ...c); const m = [1, 0, 0, 0, 1, 0, 0, 0, 1]; if (hide !== undefined) for (const k of [0, 3, 6]) m[k + hide] = 1; B.push(...m); }; for (let i = 0; i < N; i++) { const j = (i + 1) % N; tri(top, up[j], up[i]); tri(up[i], up[j], mid[i], 0); tri(up[j], mid[j], mid[i], 1); tri(mid[i], mid[j], low); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('bary', new T.Float32BufferAttribute(B, 3)); g.computeVertexNormals(); return g;
  }
  // Cel-shaded: four flat tones by the way each facet faces, white seams, and a glint that runs up it now and then.
  const gemMat = (p, un, back) => new T.ShaderMaterial({ side: back ? T.BackSide : T.FrontSide, transparent: !back, depthWrite: !!back, uniforms: { ...un, uTone: { value: (foe(p) ? ['#ffe3dc', '#ff8a78', '#f0392b', '#8a1420'] : ['#e9fcff', '#7bdcff', '#2f97ff', '#2340b8']).map(c => new T.Color(c)) }, uBack: { value: back ? 1 : 0 }, uD: dim, uT: time },
    vertexShader: 'attribute vec3 bary; varying vec3 vB, vN, vP, vW; void main() { vB = bary; vP = position; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform vec3 uTone[4], uC, uD, uEnv; uniform float uF, uK, uT, uHurt, uBack; varying vec3 vB, vN, vP, vW;
      void main() { vec3 n = normalize(vN) * (uBack > .5 ? -1. : 1.), v = normalize(cameraPosition - vW); float t = dot(n, normalize(vec3(-.5, .72, .48))), e = min(vB.x, min(vB.y, vB.z)), fr = pow(1. - abs(dot(n, v)), 2.);
        vec3 c = t > .62 ? uTone[0] : t > .22 ? uTone[1] : t > -.25 ? uTone[2] : uTone[3]; c = mix(c, uEnv, .16 + .2 * max(0., -n.y)); c = mix(c, uTone[1], fr * .4);
        float seam = 1. - smoothstep(.0, .035, e), run = smoothstep(.1, .0, abs(fract(vW.y * .22 - vW.x * .14 - uT * .2) - .5) * 2.), al = uBack > .5 ? 1. : .1 + .2 * smoothstep(.3, .8, t) + fr * .5;
        c = mix(c, vec3(1.), max(seam * .85, run * .7)); al = max(al, max(seam * .75, run * .7)); if (uBack > .5) c = mix(mix(uTone[2], uTone[1], step(.0, t)), uTone[3], step(.35, -t) * .6) + seam * .25;
        float k = abs(fract(vP.x * 1.1 + vP.z * .8 + .22 * abs(fract(vP.y * 3.) * 2. - 1.)) - .5); float cr = uHurt * step(k, .012 + .01 * uHurt) * step(.35, vP.y); if (uBack < .5) { c = mix(c, vec3(.08, .05, .1), cr); al = max(al, cr); }
        c *= mix(vec3(1.), uD, uK); gl_FragColor = vec4(mix(c, uC, uF), max(al, uF)); }` });
  function gem(p, face) {
    const g = new T.Group(), un = { uF: { value: 0 }, uC: { value: new T.Color('#fff') }, uK: { value: 1 }, uHurt: { value: 0 }, uEnv: { value: new T.Color(theme.cloth[2 % theme.cloth.length]) } }, geo = [0, 1, 2].map(gemGeo), spin = new T.Group();
    const hull = new T.Mesh(geo[0], new T.MeshBasicMaterial({ color: '#15100f', side: T.BackSide })), back = new T.Mesh(geo[0], gemMat(p, un, 1)), front = new T.Mesh(geo[0], gemMat(p, un, 0)), av = cutout(face, 0.96); hull.scale.set(1.1, 1.055, 1.1); hull.position.y = -0.05; front.renderOrder = 6; av.position.y = 0.42; av.scale.y = 0.82;
    spin.add(hull, back, front); g.add(spin, av); return { core: g, spin, front, av, gu: un, shape(m) { for (const o of [hull, back, front]) o.geometry = geo[m]; un.uHurt.value = m / 2; } };
  }

  // ---------- toys ----------
  // The things creatures throw are solid: the drawing is blown up like a balloon, front and back, and lit as it tumbles.
  const toys = {};
  function toyShape(k) {
    if (toys[k]) return toys[k]; const c = tex['_p:' + k].userData.big, w = c.width, d = c.getContext('2d').getImageData(0, 0, w, w).data, D = new Float32Array(w * w), R = w * 0.2, N = 30, P = [], U = [], I = [];
    const near = (i, j, q) => { if (D[j] + q < D[i]) D[i] = D[j] + q; };
    for (let i = 0; i < D.length; i++) D[i] = d[i * 4 + 3] > 90 ? 999 : 0;
    for (let y = 1; y < w - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; near(i, i - 1, 1); near(i, i - w, 1); near(i, i - w - 1, 1.41); near(i, i - w + 1, 1.41); }
    for (let y = w - 2; y; y--) for (let x = w - 2; x; x--) { const i = y * w + x; near(i, i + 1, 1); near(i, i + w, 1); near(i, i + w + 1, 1.41); near(i, i + w - 1, 1.41); }
    for (const s of [1, -1]) { const o = P.length / 3; for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) { const e = 1 - Math.min(1, Math.min(R, D[Math.min(w - 1, y / N * w | 0) * w + Math.min(w - 1, x / N * w | 0)]) / R); P.push(x / N - 0.5, 0.5 - y / N, s * 0.17 * Math.sqrt(1 - e * e)); U.push(x / N, 1 - y / N); }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = o + y * (N + 1) + x, b = a + 1, e = a + N + 1, f = e + 1; if ([a, b, e, f].every(q => !P[q * 3 + 2])) continue; s > 0 ? I.push(a, e, b, b, e, f) : I.push(a, b, e, b, f, e); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return (toys[k] = g);
  }
  function toy(k, at, o = {}) {
    const m = new T.Mesh(toyShape(k), new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { map: { value: tex['_p:' + k] }, o: { value: 1 } }, vertexShader: 'varying vec2 u; varying vec3 n; void main() { u = uv; n = normalMatrix * normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform sampler2D map; uniform float o; varying vec2 u; varying vec3 n; void main() { vec4 t = texture2D(map, u); if (t.a < .4) discard; vec3 N = normalize(n), S = normalize(vec3(-.45, .7, .55)); float d = dot(N, S), s = pow(max(0., dot(N, normalize(S + vec3(0., 0., 1.)))), 30.); vec3 q = t.rgb / t.a * mix(vec3(.42, .34, .58), vec3(1.15, 1.12, 1.05), smoothstep(-.5, .9, d)) + s * .45; gl_FragColor = vec4(q, o); }' }));
    m.position.copy(at); m.renderOrder = 15; m.userData = { v: o.v || new T.Vector3(), life: o.life || 600, t: 0, a: o.s || 0.5, z: o.e || 0, g: o.g || 0, o: 1, w: o.w || 0, spin: o.spin === undefined ? 9 : o.spin, turn: Math.random() * 6 }; m.material.rotation = 0; m.scale.setScalar(o.s || 0.5); tumble(m, 0); world.add(m); bits.push(m); return m;
  }
  // `material.rotation` turns a toy on the screen, like a sprite; on top of that it rolls round its own axis.
  const roll = new T.Quaternion(), UP = new T.Vector3(0, 1, 0), OUT = new T.Vector3(0, 0, 1);
  function tumble(m, dt) { const d = m.userData; d.turn += d.spin * dt / 1000; m.quaternion.copy(cam.quaternion).multiply(roll.setFromAxisAngle(OUT, m.material.rotation)).multiply(roll.setFromAxisAngle(UP, d.spin ? d.turn : 0.55)); m.material.uniforms.o.value = m.material.opacity; }

  // ---------- particles ----------
  function bit(kind, at, o = {}) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex['_' + kind], color: o.c || '#fff', transparent: true, depthWrite: false, blending: o.add ? T.AdditiveBlending : T.NormalBlending })); s.position.copy(at); s.renderOrder = 12;
    s.userData = { v: o.v || new T.Vector3(), life: o.life || 600, t: 0, a: o.s || 0.5, z: o.e === undefined ? 0 : o.e, g: o.g || 0, o: o.o || 1, w: o.w || 0 }; s.scale.setScalar(o.s || 0.5); world.add(s); bits.push(s); return s;
  }
  const burst = (at, n, kind, c, o = {}) => { for (let i = 0; i < (calm ? n / 3 : n); i++) { const a = Math.random() * 6.3, sp = (o.sp || 3) * (0.4 + Math.random()); bit(kind, at, { c: Array.isArray(c) ? c[i % c.length] : c, v: new T.Vector3(Math.cos(a) * sp, (o.up || 2) * Math.random(), Math.sin(a) * sp), s: (o.s || 0.35) * (0.6 + Math.random() * 0.8), life: 350 + Math.random() * 450, g: o.g === undefined ? 5 : o.g, add: o.add }); } };
  function screen(v) { const q = v.clone().project(cam); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; }
  function say(at, text, cls) { const [x, y] = screen(at), d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; d.style.left = x + 'px'; d.style.top = y + 'px'; over.append(d); const o = { d, at: at.clone() }; pops.push(o); setTimeout(() => { d.remove(); pops = pops.filter(p => p !== o); }, 1100); }
  // What each affliction does to the body it lands on.
  const STRUCK = {
    frozen(v) { const p = v.g.position; orbit('ice', 6, 620, (m, t, a) => { const h = t < 0.3 ? ease.back(t / 0.3) : 1; m.position.set(p.x + Math.cos(a) * 0.72, -0.35 + 0.85 * h, p.z + Math.sin(a) * 0.55); m.scale.set(0.6, 0.95 * h, 0.6); fade(m, t); }, 0); return tween(300, t => { v.off.x = 0.09 * Math.sin(t * 60) * (1 - t); v.sy = 1 + 0.06 * (1 - t); }, ease.lin).then(() => { v.off.x = 0; v.sy = 1; }); },
    shocked(v) { const at = mid(v); Sfx.play('zap'); return Promise.all([0, 1].map(async i => { await wait(i * 120); const q = Math.random() * 6.3, d = new T.Vector3(Math.cos(q) * 0.9, 0.7, 0.3); await bolt(at.clone().add(d), at.clone().sub(d), '#ffe45c'); })).then(() => tween(260, t => { v.off.x = 0.11 * Math.sin(t * 70) * (1 - t); }, ease.lin)).then(() => { v.off.x = 0; }); },
    snared(v) { const p = v.g.position; orbit('web', 3, 620, (m, t, a, i) => { const q = Math.min(1, t * 3); m.position.set(p.x + Math.cos(a) * 1.3 * (1 - q), 0.35 + i * 0.4, p.z + 0.25 + Math.sin(a) * (1 - q)); m.scale.setScalar(0.5 + 0.55 * q); fade(m, t); }, 0); return tween(320, t => { v.sx = 1 - 0.24 * Math.sin(t * PI); v.lean = 0.12 * Math.sin(t * 26) * (1 - t); }, ease.lin).then(() => { v.sx = 1; v.lean = 0; }); },
    poison(v) { const p = v.g.position; orbit('bubble', 7, 760, (m, t, a, i) => { m.position.set(p.x + Math.cos(a) * 0.55 + 0.1 * Math.sin(t * 12 + i), 0.1 + t * (1.5 + i % 3 * 0.35), p.z + 0.2 + Math.sin(a) * 0.4); m.scale.setScalar(0.34 * Math.min(1, t * 5)); fade(m, t); }, 1); return tween(380, t => { v.lean = 0.16 * Math.sin(t * 13) * (1 - t); v.sy = 1 - 0.13 * Math.sin(t * PI); v.sx = 1 + 0.1 * Math.sin(t * PI); }, ease.lin).then(() => { v.lean = 0; v.sx = v.sy = 1; }); },
    burn(v) { const p = v.g.position; orbit('p:flame', 7, 640, (m, t, a, i) => { m.position.set(p.x + Math.cos(a + t * 2) * 0.62, 0.35 + 0.9 * t + i % 2 * 0.2, p.z + 0.15 + Math.sin(a + t * 2) * 0.45); m.scale.set(0.5, 0.75 * Math.sin(Math.min(1, t * 4) * PI / 2) * (1 - t * 0.4), 0.5); fade(m, t); }, 0); return tween(360, t => { v.hop = 0.3 * Math.abs(Math.sin(t * PI * 2)); v.lean = 0.15 * Math.sin(t * 24) * (1 - t); }, ease.lin).then(() => { v.hop = v.lean = 0; }); }
  };
  const headOf = v => v.g.position.clone().add(new T.Vector3(0, v.size * 1.15 + v.lift, 0));

  // ---------- effects ----------
  // Colour wash over the room. Creatures keep their own colours unless `deep`,
  // which also darkens every cut-out except the ones listed.
  const MOOD = { rage: '#e9b4ac', dark: '#2b2a4a', summon: ['#5b6cff', '#ff9a5b'] };
  function mood(c, lit, deep) { wash.goal.set(c || '#ffffff'); wash.deep = deep ? 1 : 0; for (const o of [...units.values(), ...hearts]) o.body.userData.un.uK.value = lit && lit.includes(o) ? 0 : 1; }
  const focus = (p, z = 1.35) => { if (!calm) { cine.p = p.clone().setY(0); cine.z = z; cine.hold = 1; } };
  // Drawn every frame of a tween: position, size and see-through of a flat sprite.
  async function sprite(kind, at, ms, fn, c = '#fff', add = true) { const m = bit(kind, at, { c, add, life: 9e9, s: 0.01 }); m.userData.held = true; m.renderOrder = 14; m.material.depthTest = false; await tween(ms, t => fn(m, t), ease.lin); m.userData.t = 9e9; m.userData.held = false; }
  const blast = (at, r, c = '#fff', ms = 260) => { const a = Math.random() * 6; return sprite('blast', at, ms, (m, t) => { m.scale.setScalar(r * (0.55 + 0.6 * ease.out(t))); m.material.rotation = a + t * 0.25; m.material.opacity = 1 - t ** 3; }, c); };
  const ring = (at, r, c = '#fff', ms = 340) => sprite('ring', at, ms, (m, t) => { m.scale.setScalar(r * ease.out(t)); m.material.opacity = 1 - t; }, c);
  const glow = (at, r, c, ms = 500) => sprite('glow', at, ms, (m, t) => { m.scale.setScalar(r * (0.8 + 0.3 * t)); m.material.opacity = 1 - t; }, c);
  // White pencil scratches that jump about for a moment after a blow.
  const scratch = (at, r, c = '#fff', ms = 420) => { let n = 9; return sprite('scr', at, ms, (m, t) => { const k = t * 7 | 0; if (k !== n) { n = k; m.material.rotation = Math.random() * 6.3; m.scale.setScalar(r * (0.75 + Math.random() * 0.4)); } m.material.opacity = 1 - t ** 4; }, c, false); };
  const dust = (at, n = 9, sp = 2.6) => { for (let k = 0; k < (calm ? 3 : n); k++) { const a = k / n * 6.28; bit('puff', at.clone().add(new T.Vector3(Math.cos(a) * 0.5, 0.14, Math.sin(a) * 0.4)), { v: new T.Vector3(Math.cos(a) * sp, 0.5, Math.sin(a) * sp * 0.8), s: 0.42, e: 0.04, life: 420, o: 0.95 }); } };
  // Torn scraps that tumble off a blow, bounce and settle.
  const scraps = (at, n, c, dir) => { for (let k = 0; k < (calm ? n / 4 : n); k++) { const a = Math.random() * 6.3, sp = 1.4 + Math.random() * 3, q = Math.random() * 3.5; bit('scrap', at, { c: c[k % c.length], s: 0.34 + Math.random() * 0.34, e: 0.24, g: 13, w: (Math.random() - 0.5) * 26, life: 700 + Math.random() * 600, v: new T.Vector3(Math.cos(a) * sp + (dir ? dir.x * q : 0), 3 + Math.random() * 4.5, Math.sin(a) * sp + (dir ? dir.z * q : 0)) }); } };
  // A tall column of coloured light with a pool at its foot.
  async function column(p, c, r = 0.8, ms = 700, h = 6) {
    const m = new T.Mesh(new T.CylinderGeometry(r * 1.15, r, h, 20, 1, true), new T.MeshBasicMaterial({ map: tex._fade, color: c, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending })), f = new T.Mesh(new T.PlaneGeometry(r * 5, r * 5), new T.MeshBasicMaterial({ map: tex._soft, color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    m.position.copy(p).setY(h / 2); f.position.copy(p).setY(0.06); f.rotation.x = -Math.PI / 2; m.renderOrder = 13; f.renderOrder = 3; world.add(m, f);
    if (!calm) for (let k = 0; k < 12; k++) wait(k * ms / 20).then(() => { const a = Math.random() * 6.3; bit('dot', p.clone().add(new T.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r)), { c: k % 3 ? c : '#fff', add: 1, s: 0.2, e: 0.03, life: 620, v: new T.Vector3(0, 3 + Math.random() * 3, 0) }); });
    await tween(ms, t => { const k = Math.min(1, t * 7); m.scale.set(k * (1 - t * 0.55), 1, k * (1 - t * 0.55)); m.material.opacity = 0.85 * (1 - t ** 2); f.material.opacity = 1 - t ** 2; f.scale.setScalar(0.4 + 0.6 * k); }, ease.lin); drop(m); drop(f);
  }
  // A straight bar of light between two points; `r` is its thickness.
  // It is built from loose squares; the edges flicker because some are missing.
  const SQ = 0.085, squares = (P, c) => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); return new T.Points(g, new T.PointsMaterial({ color: c, size: SQ * 1.1 / Math.tan(cam.fov * Math.PI / 360), transparent: true, depthWrite: false, blending: T.AdditiveBlending })); };
  function rod(a, b, c, r) { const d = b.clone().sub(a), L = d.length() || 0.01, P = [], n = Math.max(0, Math.round(r / SQ)); for (let y = -L / 2; y <= L / 2; y += SQ) for (let i = -n; i <= n; i++) if (Math.abs(i) < n || !n || Math.random() < 0.6) { P.push(i * SQ, y, 0); if (i) P.push(0, y, i * SQ); }
    const m = squares(P, c); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); m.renderOrder = 13; world.add(m); return m; }
  const drop = m => { world.remove(m); m.geometry.dispose(); m.material.dispose(); };
  async function beam(a, b, c, ms = 700) { const m = [rod(a, b, '#ffffff', 0.05), rod(a, b, c, 0.15)]; const L = a.distanceTo(b), pts = []; for (let i = 0; i <= 60; i++) { const k = i / 60; pts.push(new T.Vector3(Math.cos(k * L * 3.4) * 0.34 * Math.sin(k * Math.PI) ** 0.5, (k - 0.5) * L, Math.sin(k * L * 3.4) * 0.34 * Math.sin(k * Math.PI) ** 0.5)); }
    const coil = squares(pts.flatMap(p => p.toArray().map(q => Math.round(q / SQ) * SQ)), c); coil.position.copy(m[0].position); coil.quaternion.copy(m[0].quaternion); coil.renderOrder = 13; world.add(coil); m.push(coil); let was = 0;
    await tween(ms, t => { coil.rotateY((t - was) * 12); was = t; coil.scale.x = coil.scale.z = 0.7 + t * 0.4; coil.material.opacity = (1 - t) ** 1.5; m[0].material.opacity = 1 - t; m[1].material.opacity = 0.75 * (1 - t); m[1].scale.x = m[1].scale.z = 1 + 1.6 * (1 - t) ** 6; }, ease.lin); m.forEach(drop); }
  async function bolt(a, b, c, w = 1) {
    for (let k = 0; k < 4; k++) { const m = [], n = 6; let p = a; for (let i = 1; i <= n; i++) { const q = a.clone().lerp(b, i / n); if (i < n) q.add(new T.Vector3((Math.random() - 0.5) * 0.7 * w, (Math.random() - 0.5) * 0.8 * w, (Math.random() - 0.5) * 0.5 * w)); m.push(rod(p, q, '#ffffff', 0.05 * w), rod(p, q, c, 0.13 * w)); p = q; } await wait(60); m.forEach(drop); }
  }
  // Current crawling over something: short sparks from one side of it to another.
  function crackle(p, r, n, c) { if (!calm) for (let k = 0; k < n; k++) wait(k * 70).then(() => { const q = Math.random() * 6.3, o = i => new T.Vector3(Math.cos(q + i) * r, Math.sin(q + i) * r * 1.2, 0.25).add(p); bolt(o(0), o(1.9), c, 0.45); bit('dot', o(0), { c, add: 1, s: 0.2, e: 0.04, life: 320, v: new T.Vector3((Math.random() - 0.5) * 4, 3, 0) }); }); }
  // Pale copies of a moving creature, left behind for an instant, so the eye can follow a fast move.
  async function trail(v, c, go) {
    let on = !calm, last = new T.Vector3(1e3, 0, 0), n = 0; if (on) tween(900, () => {
      const at = v.body.position.clone().add(v.g.position); if (!on || n > 5 || at.distanceTo(last) < 0.38) return; last.copy(at); n++; v.body.updateWorldMatrix(true, false);
      const m = cutout(v.u.k, v.size), un = m.userData.un; m.raycast = () => {}; un.uN.value = v.body.userData.un.uN.value; un.uB.value = v.body.userData.un.uB.value; un.uE.value = 1; un.uEC.value.set(c); m.matrixAutoUpdate = false; m.matrix.copy(v.body.matrixWorld); m.material.transparent = true; m.material.alphaToCoverage = false; m.material.depthWrite = false; m.renderOrder = 4; world.add(m);
      tween(240, t => { m.material.opacity = 0.5 * (1 - t); m.material.alphaTest = 0; }, ease.lin).then(() => drop(m));
    }, ease.lin); await go; on = false;
  }
  // Holds the whole scene still for a moment, so a blow has weight.
  const stop = ms => { if (!calm) still = ms; };

  // ---------- event playback ----------
  // Every creature attacks its own way: how its body gets there, what its props do, which prop, and its colour.
  const OWN = {
    ticktock: ['roll', 'stamp', 'clock', '#ffd890'], sock: ['stretch', 'spray', 'button', '#7ad0c0'], crumb: ['hop', 'rain', 'crumb', '#8bd450'], brolly: ['swoop', 'rain', 'drop', '#9a7cff'], prickle: ['spin', 'spray', 'spike', '#8bd450'],
    molar: ['drill', 'spray', 'tooth', '#9adfff'], hoover: ['suck', 'close', 'fluff', '#c9b8d8'], needle: ['dash', 'stab', 'syringe', '#ff5a6a'], tub: ['hop', 'grow', 'drop', '#7fe0e6'], ted: ['lunge', 'stamp', 'paw', '#ffb04a'],
    moth: ['swoop', 'spray', 'star', '#ffe08a'], knit: ['roll', 'close', 'yarn', '#ff8ac0'], snip: ['dash', 'chop', 'shears', '#ffffff'], nell: ['lunge', 'close', 'glass', '#bff0ff'], manor: ['drop', 'spray', 'wing', '#e0b070'],
    bed: ['drop', 'rain', 'feather', '#b59cff'], rat: ['dash', 'spray', 'cheese', '#ffd23f'], sprout: ['burrow', 'grow', 'leaf', '#8bd450'], sheet: ['ghost', 'close', 'wisp', '#bcd0ff'], doll: ['spin', 'chop', 'knife', '#ff6a8a'],
    bin: ['leap', 'rain', 'can', '#b8d0a0'], piano: ['drop', 'spray', 'note', '#ffffff'], dust: ['roll', 'spray', 'fluff', '#c9c4d4'], fish: ['leap', 'grow', 'bubble', '#7fd8ff'], coat: ['burrow', 'stab', 'hook', '#a08ae0'],
    tin: ['lunge', 'spray', 'spark', '#9fe4ff'], gloop: ['stretch', 'grow', 'drop', '#8bd450', 'drop', 1], fang: ['leap', 'close', 'tooth', '#ff4a6e'], cat: ['leap', 'chop', 'claw', '#b6ff6a'], scrap: ['roll', 'rain', 'can', '#7fe8dc'], slime: ['leap', 'grow', 'bubble', '#5ac8ff'],
    kite: ['swoop', 'grow', 'flame', '#ff7a1c', 'flame', 1], pilot: ['hop', 'grow', 'flame', '#ff8a2c', 'flame', 1], icicle: ['stretch', 'rain', 'ice', '#a7efff', 'ice', 3], rattle: ['leap', 'spray', 'bone', '#c9a0ff'], penny: ['swoop', 'rain', 'button', '#ffc23d'], spork: ['lunge', 'stab', 'sabre', '#dfe6f0'], check: ['leap', 'stab', 'lance', '#ffc23d'], queen: ['spin', 'close', 'card', '#ff4a6e', 'card', 5], joker: ['leap', 'close', 'card', '#e07aff', 'card', 4], hush: ['stretch', 'close', 'star', '#ffe45c', 'star', 4], witch: ['swoop', 'rain', 'bubble', '#8bd450'], wick: ['lunge', 'grow', 'flame', '#ff8a2c', 'flame', 2], block: ['drop', 'stamp', 'can', '#ffc23d'], mo: ['leap', 'stamp', 'paw', '#ffb04a'], bull: ['lunge', 'stamp', 'shoe', '#ffc23d'], owl: ['swoop', 'chop', 'claw', '#d8b0ff'], sphinx: ['lunge', 'chop', 'claw', '#ffd35c'], scarab: ['roll', 'spray', 'spike', '#3fb8b0'], squid: ['stretch', 'grow', 'bubble', '#ff9ab8', 'bubble', 3], shark: ['burrow', 'chop', 'tooth', '#a9ecff'], mimic: ['leap', 'close', 'tooth', '#ff7f9c'], gourd: ['spin', 'spray', 'leaf', '#ff9a34'], reaper: ['ghost', 'chop', 'feather', '#7dffb0'], imp: ['dash', 'stab', 'spike', '#ff5a3c'], gutter: ['drop', 'stamp', 'can', '#b9c4d8'], rex: ['stretch', 'close', 'eye', '#7dffb0'], ninja: ['dash', 'chop', 'star', '#dfe6f0'], ash: ['swoop', 'spray', 'feather', '#ff8a2c'], spore: ['hop', 'rain', 'fluff', '#b6ff6a'], moon: ['stretch', 'rain', 'star', '#ffe9a0', 'star', 6],
    fetch: ['hop', 'spray', 'bone', '#f4ecd6'], whelp: ['hop', 'spray', 'bone', '#c9a0ff'], gift: ['lunge', 'spray', 'star', '#ffd35c'], bolt: ['lunge', 'spray', 'spark', '#ffe45c'], egg: ['hop', 'spray', 'bone', '#c9a0ff'], hop: ['leap', 'stamp', 'charm', '#ffe45c'], tut: ['spin', 'close', 'roll', '#ffffff'], grub: ['lunge', 'rain', 'zed', '#9fd07a'], nod: ['dash', 'stab', 'lance', '#9fe4ff'], nag: ['leap', 'stamp', 'shoe', '#9fe4ff'], rider: ['lunge', 'chop', 'sabre', '#9fe4ff'],
    sheep: ['swoop', 'close', 'bat', '#ff4a6e'], closet: ['burrow', 'grow', 'hand', '#f4ecd6'], tome: ['stretch', 'rain', 'book', '#8fe0a0', 'book', 3],
    snow: ['stretch', 'rain', 'flake', '#dff4ff'], washer: ['spin', 'close', 'bubble', '#dff6ff'],
    jack: ['lunge', 'spray', 'star', '#ff9a3c', 'bomb', 1], waxy: ['lunge', 'grow', 'flame', '#ffa02e', 'flame', 1], chill: ['hop', 'grow', 'ice', '#a7efff', 'ice', 3], pins: ['spin', 'stab', 'pin', '#ff9ad0', 'pin', 5], web: ['drop', 'stamp', 'web', '#ffffff', 'web', 1],
    cuckoo: ['stretch', 'spray', 'feather', '#ffd23f', 'bird', 1], toast: ['hop', 'rain', 'toast', '#ff7a1c', 'toast', 2], hat: ['leap', 'close', 'card', '#e07aff', 'card', 6], peeper: ['stretch', 'close', 'eye', '#ff3b2a'], ringer: ['roll', 'stamp', 'phone', '#5ff0d0'],
    plug: ['dash', 'rain', 'spark', '#ffe45c'], kettle: ['hop', 'spray', 'drop', '#ffffff'], tv: ['stretch', 'spray', 'pixel', '#7fe8dc']
  };
  // One prop flown by hand: `fn(sprite, t)` places it every frame.
  const fly = (k, ms, fn, e = ease.lin, spin) => { const m = toy(k, new T.Vector3(0, -9, 0), { life: 9e9, s: 0.01, spin }); m.userData.held = true; return tween(ms, t => fn(m, t), e).then(() => { m.userData.t = 9e9; m.userData.held = false; }); };
  const spun = (x, y) => right().multiplyScalar(x).setY(y);
  const FX = {
    // bursts out of the target, bounces and settles
    spray: (k, b) => { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283 + Math.random() * 0.4, q = 1.4 + Math.random() * 1.2; toy(k, b, { s: 0.42, e: 0.3, g: 12, w: (Math.random() - 0.5) * 18, life: 600 + Math.random() * 200, v: new T.Vector3(Math.cos(a) * q, 3 + Math.random() * 2, Math.sin(a) * q) }); } },
    // pours down on it
    rain: (k, b) => { for (let i = 0; i < 4; i++) { const x = (i - 1.5) * 0.32, z = (Math.random() - 0.5) * 0.5, s = 0.45; wait(i * 60).then(() => fly(k, 300, (m, t) => { m.position.set(b.x + x, 0.3 + 2.6 * (1 - t * t), b.z + z); m.scale.setScalar(s); m.material.rotation = i + t * 5; }).then(() => dust(new T.Vector3(b.x + x, 0, b.z + z), 2, 0.8))); } },
    // shoots up out of the blanket around it
    grow: (k, b) => { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283, x = Math.cos(a) * 0.7, z = Math.sin(a) * 0.5; wait(i * 22).then(() => fly(k, 620, (m, t) => { const h = Math.min(1, t * 5) * (t > 0.7 ? (1 - t) / 0.3 : 1); m.position.set(b.x + x, 0.12 + 0.5 * h, b.z + z); m.scale.set(0.44 * Math.min(1, h * 2), 0.62 * h + 0.01, 1); m.material.rotation = -Math.cos(a - yaw) * 0.35; })); } },
    // hangs in a ring round it, then snaps shut
    close: (k, b) => { for (let i = 0; i < 5; i++) { const a0 = i / 5 * 6.283; fly(k, 460, (m, t) => { const a = a0 + t * 3.4, q = t < 0.6 ? 1.05 : 1.05 * (1 - (t - 0.6) / 0.4) ** 2; m.position.copy(b).add(spun(Math.cos(a) * q, Math.sin(a) * q * 0.8)); m.scale.setScalar(0.42 * Math.min(1, t * 6)); m.material.rotation = a * 1.5; }); } },
    // one huge one comes down flat on it
    stamp: (k, b) => fly(k, 620, (m, t) => { const q = Math.min(1, t * 4.5); m.position.copy(b).add(new T.Vector3(0, 0.2 + 1.8 * (1 - q * q), 0)); m.scale.setScalar(t < 0.22 ? 1.2 : 1.35 - 0.15 * Math.min(1, (t - 0.22) * 5)); m.material.rotation = (1 - q) * 0.8; m.material.opacity = t > 0.65 ? (1 - t) / 0.35 : 1; }, ease.lin, 0),
    // two huge ones swing across it, one from each side
    chop: (k, b, s) => { for (const q of [1, -1]) wait(q < 0 ? 90 : 0).then(() => fly(k, 430, (m, t) => { const a = q * (1.5 - 2.6 * ease.out(Math.min(1, t * 2.4))); m.material.rotation = a; m.position.copy(b).add(spun(-Math.sin(a) * 0.6 + q * s * 0.2, Math.cos(a) * 0.6 - 0.1)); m.scale.setScalar(1.25); m.material.opacity = t > 0.6 ? (1 - t) / 0.4 : 1; }, ease.lin, 0)); },
    // one long one is driven in from the attacker's side
    stab: (k, b, s) => fly(k, 520, (m, t) => { const q = t < 0.3 ? 1.9 - 2.1 * (t / 0.3) ** 2 : t < 0.6 ? -0.2 + 0.05 * Math.sin(t * 90) : -0.2 + (t - 0.6) * 5; m.position.copy(b).add(spun(-s * q * 0.75 - s * 0.25, 0.25 * q)); m.scale.setScalar(1.25); m.material.rotation = s * 1.75 + (k === 'hook' ? s * 1.2 * t : 0); m.material.opacity = t > 0.7 ? (1 - t) / 0.3 : 1; }, ease.lin, 0)
  };
  // How the body travels from its wind-up to the blow. `D` is how far it goes; `s` is 1 when it faces screen right.
  const GO = {
    lunge: (v, u, D) => tween(85, t => put(v, u, D, t), ease.in),
    stretch: (v, u, D) => tween(190, t => { put(v, u, D * 0.8, t); v.sx = 1 + 0.4 * t; v.sy = 1 - 0.14 * t; v.lean = 0.4 * t; }, ease.in),
    hop: (v, u, D) => tween(270, t => { const q = t * 2 % 1; put(v, u, D, t); v.hop = 0.75 * Math.sin(q * Math.PI); v.sy = 0.85 + 0.45 * Math.sin(q * Math.PI); }, ease.lin),
    leap: (v, u, D, s) => tween(360, t => { put(v, u, D, t); v.hop = 1.5 * Math.sin(Math.min(1, t * 1.04) * Math.PI); v.tilt = s * 0.5 * (1 - 2 * t); }, ease.lin),
    spin: (v, u, D) => tween(340, t => { put(v, u, D, t); v.spin = t * 18.85; v.hop = 0.25 * Math.sin(t * Math.PI); }, ease.in).then(() => (v.spin = 0)),
    drill: (v, u, D) => tween(380, t => { put(v, u, D, t * t); v.spin = t * t * 31.4; v.lean = 0.5 * t; v.sx = 0.75; if (!calm && Math.random() < 0.5) bit('dot', mid(v).addScaledVector(v.off, 1), { c: '#fff0b0', add: 1, s: 0.3, life: 260, g: 6, v: new T.Vector3((Math.random() - 0.5) * 6, 3, (Math.random() - 0.5) * 6) }); }, ease.lin).then(() => { v.spin = 0; }),
    roll: (v, u, D, s) => tween(380, t => { const a = t * 6.283, r = v.size * 0.62; put(v, u, D, t); v.tilt = -s * a; v.off.addScaledVector(right(), -s * r * Math.sin(a)); v.hop = r * (1 - Math.cos(a)); v.sx = v.sy = 0.85; }, ease.lin).then(() => (v.tilt = 0)),
    dash: async (v, u, D) => { const n = new T.Vector3(-u.z, 0, u.x); for (let k = 0; k < 3; k++) { const a = v.off.clone(), b = k < 2 ? u.clone().multiplyScalar(D * (0.1 + k * 0.35)).addScaledVector(n, k ? -0.9 : 0.9) : u.clone().multiplyScalar(D); Sfx.play('throw'); await tween(75, t => { v.off.lerpVectors(a, b, t); v.sx = 1.35; v.sy = 0.85; v.lean = 0.35; }, ease.lin); dust(v.g.position.clone().add(v.off), 4, 1.5); } },
    swoop: (v, u, D, s) => tween(420, t => { put(v, u, D, t * t); v.hop = t < 0.5 ? 1.8 * Math.sin(t * Math.PI) : 1.8 * (1 - ((t - 0.5) * 2) ** 2); v.tilt = -s * 0.7 * t * t; }, ease.lin),
    drop: async (v, u, D) => { await tween(170, t => { v.hop = 2.6 * t; v.sy = 1 + 0.3 * t; v.sx = 1 - 0.2 * t; }, ease.in); v.off.copy(u).multiplyScalar(D + 0.15); await wait(110); await tween(110, t => { v.hop = 2.6 * (1 - t); }, ease.in); shake = Math.max(shake, 0.2); dust(v.g.position.clone().add(v.off), 8, 2.2); v.sx = 1.25; v.sy = 0.8; },
    burrow: async (v, u, D) => { await tween(140, t => { v.sy = 1 - 0.95 * t; v.sx = 1 + 0.3 * t; }, ease.in); await tween(260, t => { v.off.copy(u).multiplyScalar(-0.35 + (D + 0.35) * t); if (Math.random() < 0.6) bit('puff', v.g.position.clone().add(v.off).setY(0.15), { s: 0.5, e: 0.05, life: 380, v: new T.Vector3((Math.random() - 0.5) * 2, 1.4, 0) }); }, ease.lin); dust(v.g.position.clone().add(v.off), 9, 3); await tween(90, t => { v.sy = 0.05 + 1.5 * t; v.sx = 1.3 - 0.4 * t; v.hop = 0.5 * t; }, ease.out); },
    ghost: (v, u, D) => { const un = v.body.userData.un; un.uEC.value.set('#bcd0ff'); return tween(420, t => { put(v, u, D + 1.3, t); un.uE.value = Math.sin(t * Math.PI); v.hop = 0.5 * Math.sin(t * Math.PI); }, ease.io).then(() => (un.uE.value = 0)); },
    suck: async (v, u, D) => { const a = mid(v), far = v.g.position.clone().addScaledVector(u, 1.9).setY(1); await tween(360, t => { v.sx = 1.12 + 0.3 * t + 0.05 * Math.sin(t * 60); v.sy = 0.9 + 0.35 * t; if (!calm && Math.random() < 0.8) { const p = far.clone().add(new T.Vector3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5))); bit('puff', p, { c: '#d8cfe4', s: 0.45, e: 0.08, life: 240, v: a.clone().sub(p).multiplyScalar(4) }); } }, ease.lin); await tween(80, t => put(v, u, D, t), ease.in); }
  };
  const put = (v, u, D, t) => { v.off.copy(u).multiplyScalar(-0.35 + (D + 0.35) * t); v.lean = -0.24 + 0.5 * t; v.sx = 1.12 - 0.02 * t; v.sy = 0.85 + 0.27 * t; };
  // Legendary creatures get a show of their own: a grand entrance, a gathering of power, and a finisher nobody else has.
  const orbit = (k, n, ms, fn, spin) => { for (let i = 0; i < n; i++) fly(k, ms, (m, t) => fn(m, t, i / n * 6.283, i), ease.lin, spin); };
  const fade = (m, t, q = 0.75) => { m.material.opacity = t > q ? (1 - t) / (1 - q) : 1; };
  const FINISH = {
    // Big Ted: his claws tear four long slashes across the target, one after the other, from his side downwards.
    ted: (b, a) => { const s = Math.sign(b.clone().sub(a).dot(right())) || 1; for (let i = 0; i < 4; i++) wait(i * 28).then(() => { const x = (i - 1.5) * 0.42, y = Math.abs(i - 1.5) * -0.12; for (const [c, w, l] of [['#2a0f12', 1.7, 2.6], ['#ffb04a', 1.25, 2.35], ['#fff6d8', 0.6, 2.1]]) sprite('claw1', b.clone(), 460, (m, t) => { const q = ease.out(Math.min(1, t * 4)); m.position.copy(b).add(spun(s * (x + 0.5 * (q - 1)), y + 0.25 + 1.1 * (1 - q))); m.material.rotation = s * -0.42; m.scale.set(w * (t > 0.55 ? (1 - t) / 0.45 : 1), l * q, 1); m.material.opacity = t > 0.7 ? (1 - t) / 0.3 : 1; }, c, false); }); shake = Math.max(shake, 0.26); burst(b, 9, 'p:fluff', ['#ffffff'], { sp: 3, up: 3, s: 0.34 }); Sfx.play('slam'); },
    // The Underbed: the pillows burst, and feathers rock slowly down.
    bed: b => orbit('feather', 12, 1250, (m, t, a, i) => { const q = ease.out(Math.min(1, t * 2.6)), d = (0.5 + i % 3 * 0.4) * q; m.position.set(b.x + Math.cos(a) * d + 0.2 * Math.sin(t * 9 + i), b.y + 1.7 * q - Math.max(0, t - 0.35) * 3.2, b.z + Math.sin(a) * d * 0.7); m.scale.setScalar(0.55); m.material.rotation = a + 0.8 * Math.sin(t * 9 + i); fade(m, t); }, 3),
    // The Plughole: two rings of water roll outwards.
    tub: b => { for (const k of [0, 1]) wait(k * 190).then(() => { ring(b.clone().setY(0.2), 4, '#7fe0e6', 520); orbit('drop', 10, 560, (m, t, a) => { const d = 0.35 + 1.5 * t; m.position.set(b.x + Math.cos(a + k * 0.3) * d, 0.2 + 1.1 * Math.sin(t * Math.PI), b.z + Math.sin(a + k * 0.3) * d * 0.85); m.scale.setScalar(0.45 * (1 - t * 0.4)); fade(m, t); }, 4); }); },
    // Grand Slammer: the last chord winds up into the air.
    piano: b => { orbit('note', 10, 1050, (m, t, a, i) => { const w = a + t * 7, d = 0.95 - 0.35 * t; m.position.set(b.x + Math.cos(w) * d, 0.2 + t * 2.5 + i % 2 * 0.25, b.z + Math.sin(w) * d * 0.8); m.scale.setScalar(0.5 * Math.min(1, t * 6)); fade(m, t); }, 5); for (const k of [0, 1, 2]) wait(k * 130).then(() => ring(b.clone().setY(0.2 + k * 0.7), 2.4, '#d8c0ff')); },
    // Spin Cyclone: a tower of bubbles whirls round the target.
    washer: b => orbit('bubble', 14, 1000, (m, t, a, i) => { const h = i / 14, w = a * 3 + t * 13, d = 0.45 + 0.6 * h; m.position.set(b.x + Math.cos(w) * d, 0.2 + h * 2.3 * Math.min(1, t * 3), b.z + Math.sin(w) * d * 0.8); m.scale.setScalar(0.3 + 0.22 * h); fade(m, t); }, 2),
    // Count Sheep: bats stream out, bite, and carry the life home.
    sheep: (b, a0) => orbit('bat', 8, 1050, (m, t, a, i) => { const q = Math.min(1, Math.max(0, t * 1.25 - i * 0.03)), z = q < 0.5 ? q * 2 : 2 - q * 2, w = Math.sin(q * Math.PI * 2) * (i % 2 ? 0.9 : -0.9); m.position.lerpVectors(a0, b, ease.io(z)); m.position.y += 0.5 * Math.abs(w) + 0.25 * Math.sin(a + t * 20); m.position.z += w * 0.6; m.scale.set(0.62, 0.62 * (0.7 + 0.3 * Math.sin(t * 60 + i)), 0.62); fade(m, t, 0.85); }, 0),
    // Closet Case: bony hands break through the blanket and close on it.
    closet: b => { orbit('hand', 6, 980, (m, t, a) => { const h = t < 0.25 ? ease.back(t * 4) : t > 0.75 ? (1 - t) * 4 : 1, d = 0.95 - 0.45 * Math.min(1, Math.max(0, (t - 0.3) * 4)); m.position.set(b.x + Math.cos(a) * d, -0.45 + 1.1 * h, b.z + Math.sin(a) * d * 0.75); m.scale.set(0.8, 1.15, 0.8); m.material.rotation = Math.cos(a) * 0.6 * (t > 0.3 ? 1 : 0.2); fade(m, t, 0.85); }, 0); dust(b.clone().setY(0), 10, 1.8); },
    // The Dullahan: the ground he rode over burns with cold fire.
    nod: (b, a0) => { for (let i = 0; i < 7; i++) wait(i * 45).then(() => fly('wisp', 620, (m, t) => { m.position.lerpVectors(a0, b, i / 6); m.position.y = 0.25 + 0.7 * Math.sin(Math.min(1, t * 1.4) * 1.571); m.scale.set(0.45, 0.75 * Math.sin(Math.min(1, t * 3) * 1.571), 0.45); fade(m, t, 0.5); }, ease.lin, 0)); column(b.clone().setY(0), '#7fdcff', 0.6, 620, 3.6); }
  };
  const legend = k => !calm && FINISH[k];
  // The room goes dark but for one creature, and its own things spiral in to feed it.
  async function gather(v, prop, c) {
    const p = v.g.position.clone(); mood(MOOD.dark, [v], true); focus(p, 1.4); Sfx.play('charge'); column(p, '#ffd35c', 0.35, 620, 4); const un = v.body.userData.un; un.uC.value.set('#ffe9a0');
    orbit(prop, 7, 460, (m, t, a) => { const w = a + t * 6, d = 1.7 * (1 - t * t); m.position.set(p.x + Math.cos(w) * d, 0.5 + 0.9 * t, p.z + Math.sin(w) * d * 0.8); m.scale.setScalar(0.5 * Math.min(1, t * 5) * (1 - t * 0.5)); }); v.act = 'show';
    await tween(460, t => { un.uF.value = 0.35 * t * t; v.sx = v.sy = 1 + 0.1 * Math.sin(t * Math.PI); }, ease.lin); un.uF.value = 0; v.sx = v.sy = 1; mood();
  }
  // Its name in gold, a spotlight, a roar, and its things circling it like a crown.
  async function arrive(v) {
    const p = v.g.position.clone(), prop = OWN[v.u.k][2], un = v.body.userData.un; mood(MOOD.dark, [v], true); focus(p, 1.5); Sfx.play('win'); say(headOf(v), E.CREATURES[v.u.k].name, 'gold'); column(p, '#ffd35c', 0.4, 1000, 7); ring(p.clone().setY(0.3), 3.4, '#ffd35c', 520); un.uC.value.set('#ffe9a0'); v.act = 'show';
    orbit(prop, 9, 1000, (m, t, a) => { const w = a + t * 5, d = 1.35 * ease.out(Math.min(1, t * 3)); m.position.set(p.x + Math.cos(w) * d, 0.3 + 1.5 * ease.io(t) + 0.12 * Math.sin(w * 3), p.z + Math.sin(w) * d * 0.8); m.scale.setScalar(0.48 * Math.min(1, t * 6)); fade(m, t); });
    await tween(900, t => { const q = Math.sin(Math.min(1, t * 2.2) * Math.PI); v.sy = 1 + 0.22 * q; v.sx = 1 + 0.12 * q; v.lean = 0.05 * Math.sin(t * 50) * (1 - t); un.uF.value = 0.45 * (1 - t) ** 2; }, ease.lin); un.uF.value = v.lean = 0; v.act = ''; mood();
  }
  // How it gets about. ms a hex, how it eases, and what its body does: t runs 0 to 1 over a hex, w fades the ends in and out.
  const PI = Math.PI, GAIT = {
    march: { ms: 205, go(v, t, w) { const s = Math.abs(Math.sin(t * PI * 2)); v.lean = 0.25 * w; v.tilt = 0.09 * Math.sin(t * PI * 2) * w; v.hop = 0.18 * s * w; v.sy = 1 + 0.14 * (s - 0.5) * w; v.sx = 1 - 0.1 * (s - 0.5) * w; } },
    // Crouch, spring, stretch, splat.
    hop: { ms: 270, slide: t => ease.io(Math.min(1, Math.max(0, (t - 0.18) / 0.64))), go(v, t) { const q = Math.min(1, Math.max(0, (t - 0.18) / 0.64)), a = Math.sin(q * PI), low = t < 0.18 ? t / 0.18 : t > 0.82 ? (1 - t) / 0.18 : 0; v.hop = 0.75 * a; v.sy = 1 + 0.2 * a - 0.28 * low; v.sx = 1 - 0.13 * a + 0.24 * low; v.lean = 0.28 * Math.cos(q * PI) * a + 0.08; v.tilt = 0; }, land: 1 },
    // Heavy things rock from foot to foot, and the floor feels it.
    stomp: { ms: 300, slide: t => (Math.floor(t * 2) + ease.io(t * 2 % 1)) / 2, go(v, t, w) { const h = t * 2 % 1, side = t < 0.5 ? 1 : -1, up = Math.sin(h * PI); v.tilt = 0.15 * side * up * w; v.hop = 0.2 * up * w; v.lean = 0.1 * w; v.sy = 1 + (h > 0.85 ? -0.1 : 0.05 * up) * w; v.sx = 1 + (h > 0.85 ? 0.08 : -0.03 * up) * w; }, thud: 1 },
    // Two beats to a stride: hind legs push, front legs reach.
    gallop: { ms: 215, phase: -PI / 2, go(v, t, w) { const q = t * PI * 2, air = Math.max(0, Math.sin(q)); v.hop = 0.42 * air * w; v.tilt = -v.dir * 0.17 * Math.cos(q) * w; v.lean = 0.12 * w; v.sx = 1 + 0.12 * Math.sin(q) * w; v.sy = 1 - 0.09 * Math.sin(q) * w; } },
    // Tiny legs going far too fast.
    scuttle: { ms: 140, go(v, t, w) { v.hop = 0.07 * Math.abs(Math.sin(t * PI * 5)) * w; v.tilt = 0.1 * Math.sin(t * PI * 5) * w; v.lean = 0.34 * w; v.sy = 1 - 0.13 * w; v.sx = 1 + 0.1 * w; }, quick: 2.4 },
    // No feet to speak of: drifts, sways, leaves a little of itself behind.
    glide: { ms: 200, go(v, t, w, all) { v.hop = (0.22 + 0.07 * Math.sin(all * PI * 4)) * w; v.lean = 0.36 * w; v.tilt = 0.08 * Math.sin(all * PI * 3) * w; v.sy = 1 + 0.08 * w; v.sx = 1 - 0.06 * w; }, ghost: 1, soft: 1 },
    // Lurch, drag, lurch.
    shamble: { ms: 290, slide: t => 0.35 * t + 0.65 * ease.io(Math.min(1, t * 1.7)), go(v, t, w) { const q = Math.min(1, t * 1.7); v.lean = (0.1 + 0.36 * Math.sin(q * PI)) * w; v.tilt = 0.17 * Math.sin(t * PI * 2) * w; v.hop = 0.1 * Math.sin(q * PI) * w; v.sy = 1 - 0.09 * Math.sin(t * PI) * w; v.sx = 1 + 0.05 * Math.sin(t * PI) * w; } },
    // On wheels: pops back on its heels to start, then tips forward to brake.
    roll: { ms: 175, go(v, t, w, all) { v.lean = (all < 0.3 ? -0.26 * Math.sin(all / 0.3 * PI) : 0.16) * w; v.tilt = 0.03 * Math.sin(t * PI * 8) * w; v.hop = 0.03 * Math.abs(Math.sin(t * PI * 6)) * w; v.sx = 1 + 0.08 * w; v.sy = 1 - 0.05 * w; } },
    fly: { ms: 165, go(v, t, w, all) { v.lean = 0.34 * w; v.hop = 0.55 * Math.sin(all * PI) + 0.08 * Math.sin(t * PI * 2) * w; v.tilt = 0.12 * Math.sin(all * PI * 2) * w; v.sy = 1 + 0.08 * Math.sin(t * PI * 2) * w; v.sx = 1; }, soft: 1 }
  }, WAY = {}; for (const [g, l] of Object.entries({ hop: 'egg whelp gift sock sprout kettle pins hop toast fish waxy chill gloop fang slime pilot joker wick owl mimic ash spore', stomp: 'bed ted closet piano washer tub manor bin snow molar tin penny spork block mo gutter rex moon bolt', gallop: 'nag nod fetch cat check bull rat icicle rattle', scuttle: 'web ticktock dust crumb plug sphinx scarab squid imp ninja', glide: 'sheet doll hat coat peeper nell kite queen hush witch shark reaper', shamble: 'grub tut tome gourd', roll: 'hoover jack ringer tv scrap' })) for (const k of l.split(' ')) WAY[k] = GAIT[g];
  // White dust from a footfall. It stays behind on the ground, lifts a little and shrinks to nothing.
  const kick = (p, dir) => { for (const [x, z, s] of [[-0.1, 0.12, 0.42], [0.14, 0.2, 0.3], [-0.38, 0.16, 0.32], [-0.6, 0.22, 0.2], [0.02, 0, 0.24]]) bit('puff', p.clone().add(new T.Vector3((x - 0.2) * dir, 0.12 + s * 0.25, z)), { c: '#f6f3ea', s, e: 0.02, o: 0.97, life: 480 + s * 700, v: new T.Vector3(-0.35 * dir * s, 0.42, 0) }); };
  // A hexagon of light that closes round a creature before its ability goes off.
  const enclose = (p, y, c, ms) => { const lay = [[0.09, '#ffffff', 1], [0.26, c, 0.45]].map(([w, k, o]) => { const m = new T.Mesh(new T.RingGeometry(1 - w / 2, 1 + w / 2, 6), new T.MeshBasicMaterial({ color: k, transparent: true, opacity: o, depthTest: false, side: T.DoubleSide, blending: T.AdditiveBlending })); m.renderOrder = 15; m.position.copy(p).setY(y); m.quaternion.copy(cam.quaternion); world.add(m); return [m, o]; }); return tween(ms, t => { for (const [m, o] of lay) { m.scale.setScalar(2.5 - 2.2 * t); m.quaternion.copy(cam.quaternion); m.rotateZ(t * 1.6); m.material.opacity = o * Math.min(1, t * 5); } }, ease.in).then(() => lay.forEach(([m]) => drop(m))); };
  // Stars circling a creature that took a bad knock.
  const dizzy = v => { for (let i = 0; i < 4; i++) sprite('star', headOf(v), 900, (m, t) => { const a = i / 4 * 6.283 + t * 9; m.position.copy(v.g.position).add(v.off).add(new T.Vector3(Math.cos(a) * 0.55, v.size * 0.98 + v.hop + v.lift + 0.12 * Math.sin(a), Math.sin(a) * 0.3)); m.scale.setScalar(0.3 * Math.min(1, t * 8)); m.material.opacity = Math.min(1, (1 - t) * 4); }, '#ffe27a'); };
  // An ability going off: its name, and its own things drawn in.
  async function cast(v, prop, c) {
    const p = v.g.position.clone(); say(headOf(v), E.CREATURES[v.u.k].trick || api.names[E.CREATURES[v.u.k].ab] || '', 'skill'); if (legend(v.u.k) || calm) return; Sfx.play('charge'); mood(MOOD.dark, [v]); enclose(p, v.lift + v.size * 0.45, c, 460).then(() => { blast(mid(v), 1.7, '#ffffff', 200); ring(p.clone().setY(0.25), 2.8, c, 420); }); v.act = 'show'; const un = v.body.userData.un; un.uC.value.set(c);
    orbit(prop, 5, 360, (m, t, a) => { const w = a + t * 5, d = 1.35 * (1 - t * t); m.position.set(p.x + Math.cos(w) * d, 0.4 + v.lift + 0.8 * t, p.z + Math.sin(w) * d * 0.8); m.scale.setScalar(0.42 * Math.min(1, t * 5) * (1 - t * 0.5)); });
    await tween(470, t => { const q = Math.sin(t * PI); v.sy = 1 + 0.18 * q; v.sx = 1 - 0.07 * q; v.hop = 0.22 * q; un.uF.value = 0.35 * t * t; }, ease.lin); un.uF.value = v.hop = 0; v.sx = v.sy = 1; v.act = '';
  }
  // Ranged attacks: colour, height of the arc, and how it travels.
  const SHOT = { bolt: ['#ffe45c', 0, 'bolt'], kite: ['#ff7a1c', 0, 'fire'], pilot: ['#ff8a2c', 0.8], icicle: ['#a7efff', 0.5], queen: ['#ff4a6e', 0.3], joker: ['#e07aff', 0.4], hush: ['#ffe45c', 0, 'bolt'], wick: ['#ff8a2c', 0.8], squid: ['#ff9ab8', 0.7], rex: ['#7dffb0', 0, 'beam'], moon: ['#ffe9a0', 1.6], gloop: ['#8bd450', 0.9], peeper: ['#ff3b2a', 0, 'beam'], jack: ['#2a2430', 3.2], gift: ['#ffd35c', 0, 'gift'], waxy: ['#ffa02e', 0.8], chill: ['#a7efff', 0.5], pins: ['#ff9ad0', 0.35], web: ['#ffffff', 0.9], ringer: ['#5ff0d0', 0, 'beam'], plug: ['#ffe45c', 0, 'bolt'], cuckoo: ['#ffd23f', 0.15], toast: ['#ff7a1c', 1.3], kettle: ['#ffffff', 0, 'jet'], tv: ['#7fe8dc', 0, 'beam'], hat: ['#e07aff', 1], tome: ['#8fe0a0', 0.9] };
  const face = (v, to) => { const r = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), q = to.clone().sub(v.g.position), d = q.dot(r); if (Math.abs(d) > 0.2) v.dir = Math.sign(d); };
  // Turning left or right is a quick spin on the heel: narrow, then wide the other way.
  function turning(v, dt) { v.look += Math.sign(v.dir - v.look) * Math.min(Math.abs(v.dir - v.look), dt / 70); return Math.abs(v.look) < 0.1 ? 0.1 * v.dir : v.look; }
  const mid = v => v.g.position.clone().setY(v.size * 0.55 + v.lift);
  let blow = null; // direction of the last attack, for knockback
  const setMood = h => { h.power = 0.3 + 0.7 * h.hp / E.HEART; h.mood = h.hp > E.HEART * 0.66 ? 0 : h.hp > E.HEART * 0.33 ? 1 : 2; h.shape(h.mood); };
  // Somebody was scared off: the other side's shard flares up.
  const gloat = p => { const h = hearts[p]; if (!h.act) { h.act = 14; h.till = clock + 1.1; } };
  const PLAY = {
    async summon(e) {
      await drawn(e.u.k);
      const v = addUnit(e.u), un = v.body.userData.un, p = v.g.position, c = TEAM[e.u.p], hot = foe(e.u.p) ? '#ff5c4c' : '#59d8ff';
      un.uE.value = 1; v.act = 'fall'; un.uEC.value.set(hot); v.lb.visible = v.ring.visible = false; focus(p, 1.4);
      if (e.hatch) { dust(p, 10); blast(mid(v), 2.4, '#ffe9b0'); Sfx.play('summon'); await tween(420, t => { v.sx = v.sy = t; v.hop = (1 - t) * 1.2; un.uE.value = 1 - t; }, ease.back); }
      else {
        // The player's own crystal throws the creature out: an x-ray of it bursts from the stone, leaps to the gate, slams flat, then fills with colour.
        const to = p.clone(), h = hearts[e.u.p], from = h.g.position.clone(), far = from.distanceTo(to), ms = calm ? 120 : 340 + far * 32; face(v, to); if (Math.abs(to.x - from.x) < 0.2) v.dir = e.u.p ? -1 : 1; p.copy(from); v.sx = v.sy = 0.05;
        focus(from, 1.4); mood(MOOD.summon[e.u.p], [v, h]); Sfx.play('charge'); h.act = 14; h.till = clock + 0.9; const stone = from.clone().setY(1.2); glow(stone, 4, c, 420); enclose(from, 1.2, hot, calm ? 60 : 300);
        await wait(calm ? 60 : 300); blast(stone, 2.6, '#ffffff', 240); ring(stone, 3.4, hot); scraps(stone, 8, [hot, '#fff']); Sfx.play('throw'); focus(to, 1.4); for (const b of beams) if (b.at === e.u.at) b.kick = 1.6; column(to, hot, 0.85, ms + 260, 7);
        let puff = 0; await tween(ms, t => { p.lerpVectors(from, to, t); const g = Math.min(1, t * 2.6); v.sx = g * (1 - 0.12 * Math.sin(t * Math.PI)); v.sy = g * (1 + 0.16 * Math.sin(t * Math.PI)); v.hop = 1.1 * (1 - t) + (1.3 + far * 0.13) * Math.sin(t * Math.PI); v.tilt = v.dir * 0.3 * Math.cos(t * Math.PI); if (!calm && clock > puff) { puff = clock + 0.025 / api.speed; bit('dot', p.clone().add(new T.Vector3((Math.random() - 0.5) * 0.4, v.hop + 0.5, 0)), { c: hot, add: 1, s: 0.45, e: 0.04, life: 420, v: new T.Vector3(0, 0.3, 0) }); } }, ease.lin);
        p.copy(to); v.tilt = 0;
        Sfx.play('slam'); Sfx.voice(e.u.k, E.CREATURES[e.u.k].cost, 'hi'); shake = 0.25 + E.CREATURES[e.u.k].cost * 0.03; ring(p.clone().setY(0.3), 4.6, hot); dust(p, 12, 3.4); scraps(p.clone().setY(0.2), 10, [hot, '#fff']); v.hop = 0; v.sy = 0.16; v.sx = 1.5; v.act = 'hit'; stop(50); mood();
        await tween(330, t => { v.sy = 0.16 + 0.84 * t; v.sx = 1.5 - 0.5 * t; un.uE.value = Math.min(1, 1.1 - t); }, ease.back);
      }
      v.sx = v.sy = 1; v.hop = 0; v.act = ''; un.uE.value = 0; if (legend(e.u.k) && !e.hatch) await arrive(v); v.lb.visible = v.ring.visible = true; await wait(90);
    },
    async move(e) {
      const v = units.get(e.id), n = e.path.length - 1, g = calm ? GAIT.march : WAY[v.u.k] && !v.lift ? WAY[v.u.k] : v.lift ? GAIT.fly : GAIT.march; face(v, pos(e.path[1])); focus(v.g.position, 1.25);
      // A breath before setting off.
      if (!calm) await tween(110, t => { const q = Math.sin(t * PI / 2); v.lean = -0.2 * q; v.sy = 1 - 0.14 * q; v.sx = 1 + 0.1 * q; }, ease.lin); if (v.lift) { dust(v.g.position, 9); Sfx.play('throw'); }
      const go = (async () => {
        for (let k = 1; k <= n; k++) {
          const a = pos(e.path[k - 1]), b = pos(e.path[k]); let foot = 0; face(v, b); focus(b, 1.25); if (!v.lift && !g.soft) Sfx.play('step');
          if (!calm && !v.lift && !g.soft) kick(a, v.dir);
          await tween(g.ms, t => {
            const all = (k - 1 + t) / n, w = Math.min(1, all * 5 + 0.15, (1 - all) * 5 + 0.1); v.g.position.lerpVectors(a, b, g.slide ? g.slide(t) : t); v.walk = v.lift ? 0 : w; v.step = (k - 1 + t) * 6.283 * (g.quick || 1) + (g.phase || 0); g.go(v, t, w, all);
            if (g.thud && !calm && t * 2 >= foot + 0.9) { foot++; dust(v.g.position, 5, 1.7); shake = Math.max(shake, 0.07); Sfx.play('step'); }
          }, ease.lin); if (g.land && !calm) dust(b, 5, 1.5);
        }
      })();
      await (g.ghost ? trail(v, '#cfe6ff', go) : go); v.hop = v.walk = v.tilt = 0; v.u.at = e.path[n]; const l = v.lean; if (!v.lift && !g.soft) dust(v.g.position, 6, 1.4);
      // Pulls up short, rocks, settles.
      tween(320, t => { const q = Math.sin(t * PI * 2.2) * (1 - t); v.lean = l * (1 - t) ** 3 - 0.2 * q; if (!calm) { v.sy = 1 - 0.12 * q; v.sx = 1 + 0.09 * q; } }, ease.lin).then(() => { v.lean = 0; v.sx = v.sy = 1; });
    },
    // Big Ted paws the floor, drops his head and charges. Everything shakes until he arrives.
    async dash(e) {
      const v = units.get(e.id), l = e.path.map(pos), n = l.length - 1, a = l[0], b = l[n], dir = b.clone().sub(a).normalize(), un = v.body.userData.un, c = '#ffb04a'; face(v, b); await cast(v, 'paw', c);
      focus(a.clone().lerp(b, 0.5), 1.3); mood(MOOD.rage); v.act = 'wind'; Sfx.play('charge'); un.uC.value.set(c); let foot = 0;
      await tween(calm ? 80 : 460, t => { const s = Math.sin(t * PI * 6); v.off.copy(dir).multiplyScalar(-0.5 * t); v.lean = 0.2 * t + 0.05 * s; v.sx = 1 + 0.16 * t; v.sy = 1 - 0.16 * t - 0.04 * Math.abs(s); un.uF.value = 0.35 * t; if (!calm && t * 3 >= foot) { foot++; kick(a, v.dir); dust(a, 5, 1.6); Sfx.play('step'); } });
      v.act = 'hit'; const s0 = v.off.clone(); let step = 0; ring(a.clone().setY(0.3), 2.4, c, 320);
      await trail(v, c, tween(130 + 95 * n, t => { v.g.position.lerpVectors(a, b, t); v.off.copy(s0).multiplyScalar(1 - Math.min(1, t * 4)); v.hop = calm ? 0 : 0.22 * Math.abs(Math.sin(t * n * PI * 1.5)); v.lean = 0.42; v.sx = 1.2; v.sy = 0.9; if (!calm && t * n * 2.5 >= step) { step++; dust(v.g.position, 6, 2); shake = Math.max(shake, 0.12); Sfx.play('step'); } }, ease.in));
      v.g.position.copy(b); v.off.set(0, 0, 0); v.u.at = e.path[n]; v.hop = 0; v.lean = 0; v.sx = v.sy = 1; v.act = 'wind'; v.rushed = true; un.uF.value = 0; // straight into the blow
    },
    async attack(e) {
      const v = units.get(e.id), to = pos(e.to), from = v.g.position.clone(), dir = to.clone().sub(from), d = dir.length(), un = v.body.userData.un; dir.normalize(); face(v, to); blow = dir.clone();
      const foe = [...units.values(), ...hearts].find(o => (o.u ? o.u.at : o.at) === e.to), skill = E.CREATURES[e.k].cd && e.k !== 'ted' && !v.u.cool && !e.plain && (e.k !== 'bolt' || !!foe && !!foe.u && E.powered(foe.u.k)), far = (d > 2 || skill && e.k === 'kite' || e.k === 'bolt') && SHOT[e.k], b = to.clone().setY(1.1), a = mid(v), [go, fx, prop, c, shot, many] = OWN[e.k], s1 = Math.sign(dir.dot(right())) || 1;
      if (skill) await cast(v, prop, c); const rushed = v.rushed; v.rushed = false; if (legend(e.k) && !rushed) await gather(v, prop, c);
      // Wind up: lean away, gather sparks, glow, while the room turns red.
      focus(from.clone().lerp(to, 0.55), 1.25); Sfx.play('charge'); glow(a, 1.8, c, 320); let n = 0; v.act = 'wind'; if (e.k === 'bolt') crackle(a, 0.7, 4, c);
      await tween(300, t => { v.off.copy(dir).multiplyScalar(-0.35 * t); v.lean = -0.24 * t; v.sx = 1 + 0.16 * t; v.sy = 1 - 0.2 * t; if (!calm) v.off.x += 0.035 * Math.sin(t * 60) * t; v.off.y = 0; un.uF.value = 0.35 * t; un.uC.value.set(c); if (!calm && n++ % 2) { const q = Math.random() * 6.3, r = 1.3; bit('dot', a.clone().add(new T.Vector3(Math.cos(q) * r, Math.sin(q) * r, 0)), { c, add: 1, s: 0.3, e: 0.1, life: 200, v: new T.Vector3(-Math.cos(q) * r * 4.5, -Math.sin(q) * r * 4.5, 0) }); } });
      mood(MOOD.rage); un.uF.value = 0; v.act = 'hit'; wait(420).then(() => v.act === 'hit' && (v.act = ''));
      if (far) {
        const kind = far[2], s0 = a.clone().addScaledVector(dir, 0.6); if (kind !== 'gift') blast(s0, 0.9, c, 160); Sfx.play(kind && kind !== 'gift' ? 'zap' : 'throw');
        tween(260, t => { v.off.copy(dir).multiplyScalar(-0.35 - 0.3 * Math.sin(t * Math.PI) + 0.35 * t); v.lean = -0.24 * (1 - t); v.sx = v.sy = 1 + 0.14 * Math.sin(Math.min(1, t * 1.15) * Math.PI); un.uC.value.set('#fff6c8'); un.uF.value = 0.6 * (1 - t); }).then(() => { v.off.set(0, 0, 0); v.sx = v.sy = 1; un.uF.value = 0; });
        if (kind === 'beam') { beam(s0, b, c, 480); await wait(70); }
        else if (kind === 'bolt') {
          // Rusty v2 fires both plugs; when it shocks something, the sky joins in and the current stays on the target.
          if (e.k === 'bolt') { s0.y += 0.2; bolt(a.clone().addScaledVector(dir, 0.4).setY(a.y - 0.4), b, c, 0.6); }
          if (skill) { bolt(b.clone().add(new T.Vector3(0.2, 2.6, 0)), b, c, 1.5); crackle(b, 0.65, 8, c); ring(to.clone().setY(0.3), 2.6, c, 380); } await bolt(s0, b, c, e.k === 'bolt' ? 1.2 : 1);
        }
        else if (kind === 'fire') {
          // Dragon fire: a stream of flames from the mouth that widens on its way, white hot first, and licks up around the target.
          const mouth = a.clone().addScaledVector(dir, 0.75).add(new T.Vector3(0, 0.35, 0)), n = calm ? 1 : 16; Sfx.play('poison');
          await Promise.all(Array.from({ length: n }, (_, k) => wait(k * 26).then(() => { const q = Math.random() * 6.3, r = 0.15 + 0.4 * Math.random(); return sprite('p:flame', mouth.clone(), 210, (m, t) => { m.position.lerpVectors(mouth, b, t); m.position.x += Math.cos(q) * r * t; m.position.y += Math.sin(q) * r * t; m.scale.setScalar(0.35 + 0.75 * t); m.material.rotation = -s1 * 1.571 * (1 - t); m.material.opacity = t < 0.75 ? 1 : 4 * (1 - t); }, k % 3 ? '#ffffff' : '#ffd9a0', false); })));
          if (!calm) for (let k = 0; k < 5; k++) bit('p:flame', b.clone().add(new T.Vector3((k - 2) * 0.3, -0.5, 0.1)), { s: 0.7, e: 0.1, life: 480, v: new T.Vector3(0, 1.8, 0) });
        }
        else if (kind === 'gift') {
          // Peekabox opens and spits out a small present. It lands on the target, swells, and its lid blows off.
          const top = headOf(v).add(new T.Vector3(0, -0.35, 0)), hit = b.clone().add(new T.Vector3(0, 0.3, 0)), bits2 = ['#ff5a4a', '#ffd23f', '#58d86a', '#4aa8ff', '#ffffff']; v.act = 'wind'; burst(top, 8, 'dot', bits2, { sp: 2, up: 5, s: 0.34, g: 9 }); let n2 = 0;
          await fly('parcel', calm ? 200 : 430, (m, t) => { m.position.lerpVectors(top, hit, t); m.position.y += 1.7 * Math.sin(t * PI); m.scale.setScalar(0.45 + 0.5 * Math.min(1, t * 2.5)); m.material.rotation = -s1 * t * 6.283; if (!calm && n2++ % 2) bit('star', m.position, { c, s: 0.28, e: 0.04, life: 300 }); }, ease.lin, 0); v.act = 'hit'; Sfx.play('card');
          if (!calm) await fly('parcel', 190, (m, t) => { m.position.copy(hit); m.position.x += 0.05 * Math.sin(t * 60); m.scale.set(0.95 + 0.35 * t, 0.95 + 0.2 * t - 0.25 * Math.sin(t * PI), 1); m.material.rotation = 0.1 * Math.sin(t * 45); }, ease.lin, 0);
          Sfx.play('boom'); ring(to.clone().setY(0.3), 2.6, c, 380); glow(hit, 2.8, c, 420); burst(hit, 34, 'dot', bits2, { sp: 4.6, up: 7, s: 0.5, g: 9 }); fly('lid', 620, (m, t) => { m.position.copy(hit).add(new T.Vector3(s1 * 1.3 * t, 0.3 + 2.6 * t - 3.1 * t * t, 0.2)); m.scale.setScalar(1.05); m.material.rotation = -s1 * t * 8; m.material.opacity = t < 0.7 ? 1 : (1 - t) / 0.3; }, ease.lin, 0);
        }
        else if (kind === 'jet') { const end = b.clone().addScaledVector(dir, 1.9); for (let k = 0; k < 12; k++) wait(k * 14).then(() => bit('puff', s0.clone(), { s: 0.2, e: 0.55, life: 330, o: 0.85, v: end.clone().sub(s0).multiplyScalar(3).add(new T.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2)) })); await wait(190); }
        else {
          // Its own ammunition: one big thing, or a volley that fans out and comes together on the target.
          const n = calm ? 1 : many, one = k => { let m0 = 0; const side = (k - (n - 1) / 2) * 0.55, aim = Math.atan2(b.y - s0.y, d * s1) - 1.571; return wait(k * 55).then(() => fly(shot, 140 + d * 52, (m, t) => { m.position.lerpVectors(s0, b, t); m.position.y += far[1] * Math.sin(t * Math.PI) + side * Math.sin(t * Math.PI); m.scale.setScalar(n > 1 ? 0.5 : 0.75); m.material.rotation = shot === 'pin' || shot === 'ice' ? aim : shot === 'bird' ? (s1 < 0 ? 3.1416 : 0) : -s1 * t * 9; if (m0++ % 2) bit('puff', m.position, { c, s: 0.24, e: 0.04, life: 240, o: 0.7 }); })); };
          await Promise.all(Array.from({ length: n }, (_, k) => one(k)));
          if (e.k === 'jack') { burst(b, 7, 'puff', ['#ffcf4a', '#ff7a1c', '#fff'], { sp: 2.6, s: 0.42 }); Sfx.play('boom'); }
        }
      } else {
        const D = d > 2 ? 1.9 : 1.35; un.uC.value.set('#fff6c8'); await trail(v, c, (calm ? GO.lunge : GO[go])(v, dir, D, s1)); un.uF.value = 0.4; const top = v.hop, lean = v.tilt; if (top > 0.01) tween(120, t => { v.hop = top * (1 - t); v.tilt = lean * (1 - t); }).then(() => (v.hop = v.tilt = 0)); else v.tilt = 0;
// Home again in one springy hop, with a squash on landing.
        const s = v.off.clone(); wait(130).then(() => tween(300, t => { const q = Math.sin(t * Math.PI); v.off.copy(s).multiplyScalar(1 - t); v.hop = calm ? 0 : 0.55 * q; v.lean = 0.26 * (1 - t) - 0.16 * q; v.sx = 1.1 - 0.1 * t - 0.08 * q; v.sy = 1.12 - 0.12 * t + 0.1 * q; un.uF.value = 0.4 * (1 - t) ** 3; }, ease.io)).then(() => { v.off.set(0, 0, 0); v.hop = 0; if (!calm) dust(v.g.position, 4, 1); return tween(240, t => { const q = Math.sin(t * Math.PI * 2.2) * (1 - t); v.sy = 1 - 0.17 * q; v.sx = 1 + 0.13 * q; v.lean = -0.05 * q; }, ease.lin); }).then(() => { v.sx = v.sy = 1; v.lean = 0; });
      }
      // Impact: one small star, the creature's own prop, a few sparks. Everything holds for a beat.
      Sfx.play('hit'); if (foe) { if (foe.u && E.CREATURES[foe.u.k]) Sfx.voice(foe.u.k, E.CREATURES[foe.u.k].cost, 'ow'); foe.body.userData.un.uC.value.set('#fff8d0'); foe.body.userData.un.uF.value = 0.7; }
      blast(b, 1.7, '#fff', 200); if (!calm) { if (legend(e.k)) FINISH[e.k](b, a.clone().setY(0.9)); else FX[fx](prop, b, s1); shake = Math.max(shake, 0.14); burst(b, 5, 'dot', [c, '#fff'], { sp: 2.6, up: 3, s: 0.2, add: 1 }); } stop(60); await wait(40);
    },
    // The ability starts resting, or comes back.
    // The box rattles, the lid flies open in a cloud of confetti, and a puzzle piece jumps out. The page flies the piece to the counter.
    async present(e) {
      const v = units.get(e.id), p = v.g.position, un = v.body.userData.un, c = '#ffd35c'; un.uC.value.set(c); v.act = 'show'; if (!calm) { focus(p, 1.3); mood(MOOD.dark, [v]); } Sfx.play('charge'); glow(mid(v), 2.4, c, 460);
      await tween(calm ? 120 : 460, t => { if (!calm) { v.lean = 0.2 * t * Math.sin(t * 46); v.hop = 0.14 * t * Math.abs(Math.sin(t * 23)); v.sy = 1 - 0.14 * t; v.sx = 1 + 0.1 * t; } un.uF.value = 0.3 * t; }, ease.lin); v.lean = 0; v.act = 'wind';
      const top = headOf(v); Sfx.play('win'); blast(top, 1.3, '#ffffff', 160); glow(top, 2, c, 900); ring(p.clone().setY(0.3), 2.8, c, 460); burst(top, 34, 'dot', ['#ff5a4a', '#ffd23f', '#58d86a', '#4aa8ff', '#ffffff'], { sp: 4.2, up: 9, s: 0.5, g: 9 }); burst(top, 8, 'star', [c, '#ffffff'], { sp: 2.6, up: 6, s: 0.34, g: 6 });
      const out = api.onPresent(v.u.at, v.size, e.p); await tween(calm ? 120 : 420, t => { const q = Math.sin(t * PI); v.hop = calm ? 0 : 0.45 * q; v.sy = 0.86 + 0.14 * t + 0.3 * q; v.sx = 1.1 - 0.1 * t - 0.12 * q; un.uF.value = 0.25 * (1 - t); }, ease.lin); v.hop = un.uF.value = 0; v.sx = v.sy = 1; if (!v.lift) dust(p, 5, 1.2); say(mid(v), '+1 puzzle piece', 'heal');
      await out; v.act = ''; mood();
    },
    async cool(e) { const v = units.get(e.id); v.u.cool = e.n; paint(v); if (!e.n) { glow(mid(v), 2, '#ffe9a0', 420); ring(v.g.position.clone().setY(0.3), 2, '#ffe9a0'); } },
    async again(e) { const v = units.get(e.id), b = pos(e.to).setY(1.1), a = mid(v); v.act = 'wind'; mood(MOOD.rage); await wait(120); v.act = 'hit'; beam(a, b, '#ffd23f', 300); blast(b, 1.5, '#ffd23f', 220); Sfx.play('hit'); stop(50); await wait(60); v.act = ''; },
    async miss(e) { const v = units.get(e.id); say(headOf(v), 'Missed', 'ice'); Sfx.play('throw'); const un = v.body.userData.un; un.uEC.value.set('#9fc4ff'); un.uF.value = 0; await tween(420, t => { un.uE.value = Math.sin(t * Math.PI); v.lean = 0.3 * Math.sin(t * 9) * (1 - t); v.hop = 0.35 * Math.sin(t * Math.PI); }, ease.lin); un.uE.value = v.lean = v.hop = 0; mood(); },
    async grow(e) { const v = units.get(e.id); if (e.n < 0) { v.act = 'ouch'; say(headOf(v), '\u2212' + -e.n + ' attack', 'ice'); Sfx.play('no'); scratch(mid(v), 3, '#7fe8dc'); await tween(320, t => { v.sy = 1 - 0.2 * Math.sin(t * Math.PI); }, ease.lin); v.act = ''; v.sy = 1; return; } say(headOf(v), '+' + e.n + ' attack', 'heal'); glow(mid(v), 3.6, '#8fd05a'); column(v.g.position.clone(), '#ffb03a'); ring(v.g.position.clone().setY(0.3), 3, '#8fd05a'); Sfx.play('heal'); v.act = 'hit'; await tween(420, t => { const q = Math.sin(t * Math.PI); v.sy = 1 + 0.42 * q; v.sx = 1 + 0.28 * q; v.lean = 0.07 * Math.sin(t * 40) * q; }, ease.lin); v.lean = 0; v.act = ''; v.sx = v.sy = 1; },
    async rise(e) {
      const v = units.get(e.id), un = v.body.userData.un, p = v.g.position; v.act = 'fall'; un.uF.value = 0; Sfx.play('die'); focus(p, 1.4); mood(MOOD.dark, [v]); await tween(260, t => { v.sy = 1 - 0.86 * t; v.sx = 1 + 0.5 * t; }, ease.in); dust(p, 8); await wait(260); Sfx.play('charge'); glow(mid(v), 5, '#7dffb0', 700); ring(p.clone().setY(0.3), 4, '#7dffb0');
      v.u.hp = e.hp; v.u.poison = 0; paint(v); say(headOf(v), 'Not quite gone', 'heal'); un.uEC.value.set('#7dffb0'); v.act = 'show'; await tween(460, t => { v.sy = 0.14 + 0.86 * t; v.sx = 1.5 - 0.5 * t; v.hop = 0.5 * Math.sin(Math.min(1, t) * Math.PI); un.uE.value = Math.max(0, 1 - t); }, ease.back); v.sx = v.sy = 1; v.hop = un.uE.value = 0; v.act = ''; mood();
    },
    // Horse and rider: he vaults over, both spin up in blue fire, and one creature lands.
    async join(e) {
      await drawn(e.u.k);
      const v = units.get(e.id), w = units.get(e.id2), a = w.g.position.clone(), b = v.g.position.clone(), c = '#7fdcff'; focus(b, 1.45); mood(MOOD.dark, [v, w]); Sfx.play('charge'); face(w, b); w.act = v.act = 'show';
      await tween(340, t => { w.g.position.lerpVectors(a, b, t); w.hop = 1.5 * Math.sin(t * Math.PI) + 0.5 * t; w.tilt = w.dir * -0.4 * Math.sin(t * Math.PI); }, ease.lin);
      column(b, c, 0.75, 620, 4); await tween(300, t => { for (const o of [v, w]) { o.spin = t * t * 12.566; o.sx = 1 - 0.75 * t; o.body.userData.un.uC.value.set(c); o.body.userData.un.uF.value = t; } }, ease.lin); const dir = v.dir; removeUnit(v); removeUnit(w);
      const n = addUnit(e.u), un = n.body.userData.un; n.dir = dir; un.uC.value.set(c); n.act = 'show'; Sfx.play('win'); say(headOf(n), 'The Dullahan', 'heal'); blast(mid(n), 2.2, c, 260); ring(b.clone().setY(0.3), 3, c); dust(b, 9, 2.4); shake = Math.max(shake, 0.18);
      await tween(420, t => { n.sx = 0.25 + 0.75 * t; n.sy = 1.35 - 0.35 * t; n.hop = 0.9 * (1 - t); un.uF.value = Math.max(0, 1 - t); }, ease.back); n.sx = n.sy = 1; n.hop = un.uF.value = 0; n.act = ''; mood();
    },
    // The egg rocks harder and harder, bursts, and the little one jumps out.
    async hatch(e) {
      await drawn(e.u.k);
      const v = units.get(e.id), p = v.g.position.clone(), c = '#c9a0ff', dir = v.dir; focus(p, 1.4); Sfx.play('charge'); v.act = 'show';
      await tween(calm ? 200 : 620, t => { v.lean = 0.3 * t * Math.sin(t * 38); v.hop = 0.16 * t * Math.abs(Math.sin(t * 19)); }, ease.lin); removeUnit(v);
      const n = addUnit(e.u); n.dir = dir; n.act = 'show'; Sfx.play('summon'); blast(mid(n), 1.9, c, 240); burst(mid(n), 9, 'puff', ['#e6dcf6', '#a898c8', '#ffffff'], { sp: 3, up: 3, s: 0.3 }); dust(p, 7); say(headOf(n), 'Hatched', 'heal');
      await tween(380, t => { n.sx = n.sy = 0.3 + 0.7 * t; n.hop = 0.9 * Math.sin(Math.min(1, t) * Math.PI); }, ease.back); n.sx = n.sy = 1; n.hop = 0; n.act = ''; mood();
    },
    async swap(e) {
      const v = units.get(e.id), w = units.get(e.id2), a = v.g.position.clone(), b = w.g.position.clone(); Sfx.play('summon'); for (const p of [a, b]) { blast(p.clone().setY(1), 3, '#e07aff'); burst(p.clone().setY(0.8), 12, 'star', ['#e07aff', '#fff', '#ffd23f'], { sp: 3, up: 4, add: 1 }); }
      await tween(420, t => { v.g.position.lerpVectors(a, b, t); w.g.position.lerpVectors(b, a, t); v.hop = 1.6 * Math.sin(t * Math.PI); w.hop = 0.7 * Math.sin(t * Math.PI); v.spin = t * 6.283; w.spin = -t * 6.283; }, ease.io); v.hop = w.hop = v.spin = w.spin = 0; v.u.at = e.to; w.u.at = e.to2; dust(a, 7); dust(b, 7);
    },
    async storm(e) {
      const v = units.get(e.id), p = v.g.position; v.act = 'show'; focus(p, 1.15); mood('#7fa4e8'); Sfx.play('freeze'); ring(p.clone().setY(0.6), 9, '#dff4ff', 620); for (let k = 0; k < (calm ? 8 : 46); k++) { const q = Math.random() * 6.3, r = 0.6 + Math.random() * 3.2; bit(k % 3 ? 'dot' : 'star', p.clone().add(new T.Vector3(Math.cos(q) * r, 0.4 + Math.random() * 2, Math.sin(q) * r)), { c: '#fff', s: 0.22, e: 0.08, life: 750, v: new T.Vector3(-Math.sin(q) * 6, 0.3, Math.cos(q) * 6) }); }
      await wait(380); v.act = ''; mood();
    },
    async arc(e) { mood(MOOD.rage); const b = pos(e.to).setY(1.1); await bolt(pos(e.from).setY(1.1), b, '#ffe45c'); blast(b, 1.4, '#ffe45c'); Sfx.play('zap'); },
    async hurt(e) {
      const v = units.get(e.id), un = v.body.userData.un, fire = e.why === 'burn', bad = e.why === 'poison', c = bad ? '#8bd450' : fire ? '#ff8a1f' : '#ff3524'; v.act = 'ouch'; wait(430).then(() => v.act === 'ouch' && (v.act = '')); v.u.hp = e.hp; paint(v); if (e.why) focus(v.g.position, 1.3);
      say(headOf(v), '\u2212' + e.n, (bad ? 'green' : 'red') + (e.n >= 300 && !calm ? ' loud' : ''));
      un.uC.value.set(bad ? '#9be35a' : '#fff3c0'); const hot = new T.Color(c); tween(620, t => { un.uF.value = (1 - t) * 0.6; un.uC.value.lerp(hot, 0.16); }, ease.lin).then(() => (un.uF.value = 0));
      glow(mid(v), 2.2, c, 420); burst(mid(v), 4, 'dot', bad ? '#8bd450' : ['#ff5a3c', '#ffb52e'], { sp: 2, up: 4, s: 0.2, g: -0.5, add: 1 });
      if (bad) shake = Math.max(shake, 0.1); if (e.why) Sfx.play(bad ? 'poison' : 'hit'); if (e.why === 'mirror') blast(mid(v), 1.8, '#bff0ff'); if (e.why === 'curse') { blast(mid(v), 1.8, '#b06aff'); ring(mid(v), 2, '#b06aff'); }
      if (e.why === 'haunt') { blast(mid(v), 1.7, '#9fe0ff'); ring(mid(v), 1.9, '#9fe0ff'); for (let i = 0; i < (calm ? 1 : 4); i++) bit('p:wisp', mid(v).add(new T.Vector3((i - 1.5) * 0.4, -0.3, 0.3)), { v: new T.Vector3((i - 1.5) * 0.5, 1.6, 0), g: 0, s: 0.5, life: 700 }); }
      const k = e.why || !blow ? new T.Vector3(v.dir * -0.2, 0, 0) : blow.clone().multiplyScalar(0.3 + Math.min(0.2, e.n / 1500)), s = Math.sign(k.dot(new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))) || 1) * v.dir;
// A tap makes it flinch. A real blow lifts it off its feet, drops it, and leaves it seeing stars.
      const hard = !calm && !e.why && e.n >= v.u.max * 0.25, tip = Math.sign(k.dot(right())) || 1;
      if (hard) {
        if (e.hp > 0) wait(300).then(() => units.get(e.id) === v && dizzy(v));
        tween(300, t => { const q = Math.sin(t * PI); v.off.copy(k).multiplyScalar(1.7 * ease.out(t)); v.hop = 0.7 * q; v.tilt = -tip * 0.55 * q; v.sx = 1 - 0.16 * q; v.sy = 1 + 0.1 * q; }, ease.lin).then(() => { dust(v.g.position.clone().add(v.off), 7, 1.8); Sfx.play('step'); v.hop = v.tilt = 0; const o = v.off.clone(); return tween(420, t => { const w = Math.sin(t * PI * 2.4) * (1 - t); v.off.copy(o).multiplyScalar(1 - ease.io(t)); v.sy = 1 - 0.3 * w; v.sx = 1 + 0.24 * w; v.lean = 0.16 * Math.sin(t * 15) * (1 - t); }, ease.lin); }).then(() => { v.off.set(0, 0, 0); v.lean = 0; v.sx = v.sy = 1; });
      } else tween(430, t => { const q = Math.sin(Math.min(1, t * 1.1) * PI) * (1 - t * 0.4); v.off.copy(k).multiplyScalar(q); if (!calm && t < 0.5) v.off.x += 0.07 * Math.sin(t * 90) * (1 - t * 2); v.lean = s * 0.42 * q + 0.1 * Math.sin(t * 20) * (1 - t); if (!calm) { const w = Math.sin(t * PI * 2.4) * (1 - t); v.sx = 1 - 0.2 * w; v.sy = 1 + 0.16 * w; } }, ease.lin).then(() => { v.off.set(0, 0, 0); v.lean = 0; v.sx = v.sy = 1; });
      await wait(e.why ? 260 : hard ? 480 : 330); mood();
    },
    async die(e) {
      const v = units.get(e.id), p = v.g.position.clone(), un = v.body.userData.un;
      if (e.fell) { // teeters on the edge, then drops out of sight
        focus(p, 1.5); v.lb.visible = v.ring.visible = false; v.act = 'ouch'; say(headOf(v), 'Aaah!', 'red'); await tween(calm ? 60 : 340, t => { v.sx = 1 + 0.12 * Math.sin(t * 25); v.sy = 1 - 0.12 * Math.sin(t * 25); }); Sfx.play('die'); Sfx.voice(v.u.k, E.CREATURES[v.u.k].cost, 'bye');
        await tween(420, t => { v.sx = v.sy = 1 - 0.96 * t; v.hop = -0.35 * t; if (!calm) v.g.rotation.y += 0.25; }, ease.in); removeUnit(v); ring(p.clone().setY(0.2), 2.6, '#9a6cf0'); burst(p.clone().setY(0.2), calm ? 4 : 10, 'puff', ['#7a3fd0', '#3a1a78', '#efe6ff'], { sp: 2.6, s: 0.4 }); shake = 0.2; await wait(320); return;
      } focus(p, 1.4); shake = e.boom ? 0.4 : 0.1; Sfx.play(e.boom ? 'boom' : 'die'); v.lb.visible = v.ring.visible = false; scraps(mid(v), 7, ['#fff6e0', '#b9c4d8', TEAM[v.u.p]]);
      if (e.boom) { blast(mid(v), 3, '#ffb52e', 320); ring(mid(v), 4, '#ff7a1c', 380); burst(p.clone().setY(0.8), 12, 'puff', ['#ffcf4a', '#ff5a1c', '#fff'], { sp: 3.6, s: 0.5 }); }
      // A beam finds the body, turns it to gold and draws it up.
      v.act = 'fall'; column(p, '#ff9a3c', 0.75, calm ? 200 : 760, 8); un.uEC.value.set('#ffc83c'); await tween(calm ? 40 : 300, t => { un.uE.value = Math.min(1, t * 1.6); v.hop = 0.12 * t; v.sx = 1 + 0.03 * Math.sin(t * 40); }, ease.lin);
      await tween(230, t => { v.sx = 1 - 0.8 * t; v.sy = 1 + 0.7 * t; v.hop = 0.12 + 1.5 * t; }, ease.in); removeUnit(v);
      for (let k = 0; k < (calm ? 4 : 8); k++) { const q = Math.random() * 6.3; bit('puff', p.clone().add(new T.Vector3(Math.cos(q) * 0.5, 0.3 + Math.random() * 0.8, Math.sin(q) * 0.4)), { c: k % 2 ? '#8f929c' : '#e8e8ee', v: new T.Vector3(Math.cos(q) * 1.5, 0.8, Math.sin(q) * 1.2), s: 0.55, e: 0.08, life: 500 + Math.random() * 350, o: 0.9 }); }
      if (!calm) for (let k = 0; k < 9; k++) wait(60 + k * 45).then(() => bit('puff', p.clone().add(new T.Vector3((k % 3 - 1) * 0.5, 0.15, 0.25)), { c: k % 2 ? '#77798a' : '#a9abb8', s: 0.5, e: 1.25, o: 0.7, life: 900, v: new T.Vector3((k % 3 - 1) * 0.5, 0.75, 0) }));
      const g = cutout('_grave', 1.25); g.rotation.y = yaw; g.position.copy(p); world.add(g);
      tween(260, t => { g.scale.set(1.3 - 0.3 * t, t, 1); g.position.y = 0.5 * Math.sin(t * Math.PI); }, ease.back).then(() => wait(560)).then(() => tween(320, t => { g.position.y = 3.2 * t; g.scale.set(1 - t, 1 + t, 1); }, ease.in)).then(() => { world.remove(g); g.geometry.dispose(); g.material.dispose(); });
      await wait(300);
    },
    async heart(e) {
      const h = hearts[e.p], q = h.g.position.clone().setY(1.4), c = foe(e.p) ? '#ff4a3a' : '#4fb0ff', un = h.body.userData.un; if (e.from !== undefined) { Sfx.play('zap'); beam(pos(e.from).setY(0.4), q, '#ffe45c', 420); await wait(200); } focus(q, 1.35); mood(MOOD.dark, [h], true); h.hp = e.hp; h.act = 12; h.till = 0; h.lb.userData.draw(e.hp, E.HEART, e.p); h.lb.visible = false;
      Sfx.play('glass'); shake = 0.25; un.uC.value.set('#fff6b0'); for (let k = 0; k < (calm ? 4 : 9); k++) { const a = Math.random() * 6.3, d = 1.4 + Math.random() * 4; bit('chip', q, { c: k % 3 ? TEAM[e.p] : '#fff', s: 0.3 + Math.random() * 0.4, e: 0.2, g: 12, w: (Math.random() - 0.5) * 22, life: 900 + Math.random() * 500, v: new T.Vector3(Math.cos(a) * d, 3 + Math.random() * 5, Math.sin(a) * d) }); } glow(q, 3.4, c, 600); blast(q, 1.9, '#fff', 220); stop(70);
      say(h.g.position.clone().setY(3), '\u2212' + e.n, 'red loud');
      await tween(620, t => { const k = 1 + 0.35 * (t < 0.12 ? t / 0.12 : (1 - t) / 0.88); h.big = 1 + (k - 1) * 0.6; const j = Math.sin(t * 21) * (1 - t) ** 1.6; h.sx = 1 + 0.3 * j; h.sy = 1 - 0.2 * j; h.dark = t < 0.75 && Math.random() < 0.4 ? 0.35 : 0; h.tilt = 0.13 * Math.sin(t * 26) * (1 - t); un.uF.value = Math.max(0, 0.9 - t * 2.6); }, ease.lin);
      h.big = h.sx = h.sy = 1; h.dark = 0; setMood(h); h.tilt = 0; h.act = e.hp ? 0 : 13; un.uF.value = 0; h.lb.visible = true;
      if (!e.hp) {
        Sfx.play('charge'); await tween(620, t => { h.big = 1 + 0.35 * t; h.sx = 1 + 0.07 * Math.sin(t * 70); un.uF.value = t * 0.8; }, ease.in);
        Sfx.play('boom'); blast(q, 11, '#fff', 520); blast(q, 13, c, 800); ring(q, 14, '#fff', 700); burst(q, 40, 'chip', [TEAM[e.p], '#fff', TEAM[e.p]], { sp: 9, up: 9, s: 0.8, g: 10 }); burst(q, 26, 'star', ['#fff', TEAM[e.p], '#ff4a3a'], { sp: 8, up: 7, s: 0.6 }); shake = 1; h.g.visible = false; stop(120); await wait(1000);
      } else await wait(140);
      mood();
    },
    async fire(e) { setFire(e.at, e.n > 0); if (e.n > 0) { ring(pos(e.at).setY(0.3), 2.6, '#ff8a1f'); await wait(180); } },
    async heal(e) { const v = units.get(e.id), kind = E.CREATURES[v.u.k].ab; if (!calm && blow && (kind === 'drain' || kind === 'vamp' || kind === 'gobble')) { const from = mid(v).addScaledVector(blow, 1.9); await Promise.all(Array.from({ length: 6 }, (_, i) => wait(i * 35).then(() => sprite('dot', from.clone(), 300, (m, t) => { m.position.lerpVectors(from, mid(v), t); m.position.y += Math.sin(t * PI) * (0.3 + i % 3 * 0.35); m.scale.setScalar(0.42 * (1 - t * 0.4)); }, '#ff5a7a')))); v.act = 'hit'; wait(260).then(() => v.act === 'hit' && (v.act = '')); } v.u.hp = e.hp; paint(v); say(headOf(v), '+' + e.n, 'heal'); Sfx.play('heal'); glow(mid(v), 4, '#6dffa0', 600); column(v.g.position.clone(), '#6dffa0'); ring(v.g.position.clone().setY(0.4), 3, '#8dffa8'); burst(v.g.position.clone().setY(0.6), 10, 'star', '#8dffa8', { add: 1, sp: 1.2, up: 4, g: -1 }); tween(320, t => { v.sy = 1 + 0.16 * Math.sin(t * Math.PI); v.sx = 1 - 0.08 * Math.sin(t * Math.PI); }, ease.lin); await wait(260); },
    async status(e) {
      const v = units.get(e.id), [word, cls, c, n] = { frozen: ['Frozen', 'ice', '#c9f6ff', 1], shocked: ['Electrified', 'ice', '#ffe45c', 1], snared: ['Snared', 'ice', '#ffffff', 1], poison: ['Poisoned', 'green', '#8bd450', 3], burn: ['On fire', 'red', '#ff8a1f', 3] }[e.s]; v.u[e.s === 'burn' ? 'poison' : e.s === 'shocked' ? 'frozen' : e.s] = n; if (e.s === 'shocked' || e.s === 'frozen') v.u.zap = e.s === 'shocked'; v.u.burn = e.s === 'burn'; Sfx.play(e.s === 'poison' || e.s === 'burn' ? 'poison' : 'freeze'); say(headOf(v), word, cls);
      column(v.g.position.clone(), c, 0.8, 760); ring(mid(v), 3.4, c); if (e.s === 'snared') { scratch(mid(v), 3, '#fff', 700); scratch(v.g.position.clone().setY(0.4), 2.6, '#fff', 700); } else burst(mid(v), 8, 'star', c, { sp: 2.4, add: 1 }); paint(v); if (!calm) await STRUCK[e.s](v); await wait(120);
    },
    async thaw(e) { const v = units.get(e.id); if (v) { v.u.frozen = v.u.snared = v.u.zap = 0; paint(v); } },
    async shove(e) { const v = units.get(e.id), a = v.g.position.clone(), b = pos(e.to); v.u.at = e.to; if (e.pull && blow) beam(a.clone().setY(1), a.clone().addScaledVector(blow, -3).setY(1), '#5ff0d0', 300); await tween(240, t => { v.g.position.lerpVectors(a, b, t); if (!calm && Math.random() < 0.5) bit('puff', v.g.position.clone().setY(0.12), { s: 0.35, e: 0.04, life: 360 }); }); },
    async lock(e) {
      const p = pos(e.at), o = locks[e.at], lay = -Math.PI / 2;
      if (o) { await tween(130, t => { o.rotation.x = lay + t * Math.PI / 2; o.position.y = 0.025 + 0.5 * t; }, ease.in); world.remove(o); } const m = setLock(e.at, e.p); Sfx.play('lock'); burst(p.clone().setY(0.3), 10, 'star', TEAM[e.p], { add: 1, sp: 3, up: 3 }); ring(p.clone().setY(0.3), 3.6, TEAM[e.p]); glow(p.clone().setY(0.4), 3.6, TEAM[e.p], 460); say(p.clone().setY(1.6), e.d > 0 ? 'In the lead!' : e.d < 0 ? 'Still behind: no damage' : 'Even: no damage', e.d > 0 ? 'skill' : 'ice');
      m.material.side = T.DoubleSide; await tween(260, t => { m.rotation.x = lay - (1 - t) * Math.PI / 2; m.position.y = 0.025 + 0.5 * (1 - t); m.scale.setScalar(1 + 0.15 * Math.sin(Math.min(1, t) * Math.PI)); }, ease.out); m.rotation.x = lay; m.position.y = 0.025; }
  };
  // A hex on fire: scorched ground with a glowing edge, and flames that lick up from it until it goes out.
  function setFire(i, on) {
    if (!on) { if (fires[i]) { const p = pos(i); world.remove(fires[i]); fires[i].traverse(o => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); delete fires[i]; for (let k = 0; k < (calm ? 1 : 6); k++) bit('puff', p.clone().add(new T.Vector3((k % 3 - 1) * 0.4, 0.2, (k >> 1) * 0.2)), { c: '#5a4a58', s: 0.25, e: 0.6, o: 0.6, life: 800, v: new T.Vector3(0, 0.9, 0) }); } return; }
    if (fires[i]) return; const g = new T.Group(), flat = (geo, c, o, y, add) => { const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, blending: add ? T.AdditiveBlending : T.NormalBlending })); m.rotation.x = -Math.PI / 2; m.position.y = y; g.add(m); };
    const six = new T.CircleGeometry(0.93, 6), rim = new T.RingGeometry(0.8, 0.95, 6); six.rotateZ(Math.PI / 6); rim.rotateZ(Math.PI / 6); flat(six, '#3a0f08', 0.62, 0.028); flat(rim, '#ff8a1f', 0.95, 0.031);
    g.position.copy(pos(i)); g.userData.p = pos(i); world.add(g); fires[i] = g;
    if (calm) for (const x of [-0.45, 0.45]) { const m = new T.Sprite(new T.SpriteMaterial({ map: tex['_p:flame'], transparent: true, depthWrite: false })); m.position.set(x, 0.3, 0.2); m.scale.setScalar(0.6); m.renderOrder = 12; g.add(m); } // no moving flames, but still plainly on fire
  }
  function setLock(i, o) { const m = lockDecal(o); m.position.copy(pos(i)).setY(0.025); if (yaw) m.rotation.z = yaw; world.add(m); m.material.color.copy(wash.now); locks[i] = m; return m; }

  // ---------- camera ----------
  const fwd = () => new T.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), right = () => new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  function aim(t, d) { cam.position.set(t.x + Math.sin(yaw) * Math.cos(ELEV) * d, Math.sin(ELEV) * d, t.z + Math.cos(yaw) * Math.cos(ELEV) * d); cam.lookAt(t); cam.updateMatrixWorld(); }
  function resize() {
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75) * sharp); renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
    const y = W < H ? -Math.PI / 2 : 0; if (y !== yaw) { yaw = y; pan.set(0, 0, 0); zoom = 1; }
    if (!map) return;
    for (const i in locks) locks[i].rotation.z = yaw; beams.forEach(b => (b.userData.d.rotation.z = yaw));
    // Pull back until every hex fits between the top bar and the cards.
    const pts = []; for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const q = pos(i); pts.push(q.clone().setY(0), q.clone().setY(E.heartAt({ map }, i) < 0 ? 1.7 : 3.1)); }
    let t = new T.Vector3(), d = 42; const x1 = 1 - 2 * inset.side / W, y1 = 1 - 2 * inset.top / H, y0 = -1 + 2 * inset.bottom / H;
    for (let k = 0; k < 14; k++) {
      aim(t, d); let a = 9, b = -9, c = 9, e = -9; for (const p of pts) { const q = p.clone().project(cam); a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); e = Math.max(e, q.y); }
      const tan = Math.tan(cam.fov * Math.PI / 360) * d; t.addScaledVector(right(), (a + b) / 2 * tan * cam.aspect).addScaledVector(fwd(), ((c + e) / 2 - (y1 + y0) / 2) * tan / Math.sin(ELEV)); d *= Math.max((b - a) / (2 * x1), (e - c) / (y1 - y0)) * 0.6 + 0.4;
    }
    fit = { t, d };
  }
  function clampPan() { const m = (zoom - 1) * 5; pan.x = Math.max(-m * 1.4, Math.min(m * 1.4, pan.x)); pan.z = Math.max(-m, Math.min(m, pan.z)); }

  // ---------- frame ----------
  const STEAM = { crumb: '#8bd450', toast: '#9a8f9c', kettle: '#ffffff', waxy: '#ffb347', chill: '#c9f6ff', snow: '#ffffff', tub: '#a9ecff', fish: '#a9ecff', bin: '#8bd450', washer: '#dff6ff', plug: '#ffe45c', tv: '#bfe8e2', dust: '#c9c4d4', sprout: '#8fd05a', gloop: '#a4f06a', slime: '#8fdcff', hat: '#e0b0ff' };
  async function showOff(v) {
    v.act = 'show'; const m = mid(v), c = STEAM[v.u.k]; if (c) for (let k = 0; k < 7; k++) wait(120 + k * 55).then(() => units.get(v.id) === v && bit('puff', m.clone().add(new T.Vector3(v.dir * 0.35 + Math.sin(k) * 0.12, 0.25, 0.2)), { c, s: 0.16 + k * 0.03, e: 0.46, o: 0.75, life: 850, v: new T.Vector3(v.dir * 0.5 + Math.sin(k * 1.7) * 0.7, 1.3, 0) }));
    await tween(640, t => { if (v.act === 'show') { v.sy = 1 + 0.09 * Math.sin(t * Math.PI); v.sx = 1 - 0.05 * Math.sin(t * Math.PI); } }, ease.lin); if (v.act === 'show') { v.act = ''; v.sx = v.sy = 1; }
  }
  let last = 0, sharp = 1, slow = 0, seen = 0;
  // A phone that can't keep up gets a slightly coarser picture, step by step, until it runs smoothly.
  function pace(ms) { if (ms > 150 || busy) return; slow += ms; if (++seen < 45) return; const mean = slow / seen; slow = seen = 0; const low = Math.max(0.55, 0.8 / Math.min(devicePixelRatio || 1, 1.75)); if (mean > 23 && sharp > low) { sharp = Math.max(low, sharp * 0.82); resize(); } }
  function frame(now) {
    requestAnimationFrame(frame); const gap = now - last, dt = Math.min(50, gap); last = now; if (!map || document.hidden) return; pace(gap); clock += dt / 1000;
    if (still > 0) { still -= dt * api.speed; aimNow(dt); renderer.render(scene, cam); return; }
    // An animation step that throws is dropped and counts as finished, so one mistake can never freeze a match.
    for (const w of tweens.slice()) { w.t += dt * api.speed; let k = Math.min(1, w.t / w.ms); try { w.fn(w.e(k)); } catch (x) { console.error(x); k = 1; } if (k === 1) { tweens.splice(tweens.indexOf(w), 1); w.done(); } }
    if (!calm && bad.length && Math.random() < dt * bad.length / 1500) {
      const [t, q] = bad[Math.random() * bad.length | 0], a = Math.random() * 6.3, r = Math.random() * 0.6, at = q.clone().add(new T.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r * 0.8));
      if (t === '^') bit('dot', at, { c: Math.random() < 0.5 ? '#ff7a1c' : '#ffd23f', add: 1, s: 0.24, e: 0.02, life: 1100, v: new T.Vector3((Math.random() - 0.5) * 0.5, 1.5, 0) });
      else bit('dot', at, { c: t === '%' ? '#b4ff5a' : t === '~' ? '#a9bd62' : '#9a6cf0', s: 0.06, e: 0.24, life: 900, v: new T.Vector3(0, t === '@' ? 0.9 : 0.35, 0) });
    }
    if (!calm) for (const i in fires) if (Math.random() < dt / 85) { const x = (Math.random() - 0.5) * 1.25, z = (Math.random() - 0.5) * 0.9; bit('p:flame', fires[i].userData.p.clone().add(new T.Vector3(x, 0.25, z)), { s: 0.42 + Math.random() * 0.34, e: 0.06, life: 520, v: new T.Vector3(-x * 0.3, 1.25, 0) }); }
    for (const v of units.values()) {
      const s = calm ? 0 : Math.sin(clock * 2.4 + v.ph), alive = v.u.frozen || calm ? 0 : 1, un = v.body.userData.un;
      // Now and then a creature gets restless and growls; otherwise its mouth is shut.
      if (v.u.burn && v.u.poison && !calm && Math.random() < dt / 90) bit('dot', mid(v).add(new T.Vector3((Math.random() - 0.5) * 0.9, -0.3, 0.1)), { c: Math.random() < 0.5 ? '#ff7a1c' : '#ffd23f', add: 1, s: 0.34, e: 0.02, life: 520, v: new T.Vector3(0, 1.7, 0) });
      if (!calm && (v.u.frozen || v.u.poison && !v.u.burn) && Math.random() < dt / 170) { const q = Math.random() * 6.3, r = v.size * 0.42; bit(v.u.frozen ? 'star' : 'dot', mid(v).add(new T.Vector3(Math.cos(q) * r, (Math.random() - 0.4) * v.size * 0.7, 0.15)), { c: v.u.frozen ? v.u.zap ? '#ffe45c' : '#e6fbff' : Math.random() < 0.6 ? '#8bd450' : '#d5ff9a', s: v.u.frozen ? 0.05 : 0.2, e: v.u.frozen ? 0.26 : 0.03, life: 700, v: new T.Vector3(0, v.u.frozen ? 0.1 : 0.9, 0) }); }
      if (alive && !v.act && v.u.hp > 0 && v.u.hp < v.u.max * 0.3 && Math.random() < dt / 900) bit('dot', headOf(v).add(new T.Vector3((Math.random() - 0.5) * 0.7, -0.25, 0.15)), { c: '#9fe0ff', s: 0.2, e: 0.08, g: 6, life: 480, v: new T.Vector3((Math.random() - 0.5) * 2.4, 1.8, 0) });
      let fid = 0; if (alive && !v.walk) { v.fid -= dt / 1000; if (v.fid < 0) { fid = Math.sin(v.fid * -9) * (1 + v.fid); if (v.fid < -1) v.fid = 3 + Math.random() * 6; } }
      v.blink -= dt / 1000; if (v.blink < -v.nap) { v.blink = Math.random() < 0.25 ? 0.14 : 1.4 + Math.random() * 2.6; v.nap = Math.random() < 0.18 ? 1.1 : 0.24; }
      const f = posed(v, dt); un.uN.value = f >= 0 ? f : !alive ? 0 : v.walk > 0.2 ? level(Math.cos(v.step), [9, 8, 0, 7, 6]) : fid ? 10 : v.blink < 0 ? 1 : level(Math.sin(clock * 2.6 + v.ph), [2, 3, 21, 0, 22, 4, 5]); const thin = turning(v, dt);
      // Every so often it puts on a little show: rears up, roars and lets off steam.
      if (alive && !v.act && !v.walk && !v.hop && (v.idle -= dt / 1000) < 0) { v.idle = 7 + Math.random() * 11; showOff(v); }
      un.uB.value = v.lean + fid * 0.09; un.uW.value = v.walk; un.uP.value = v.step; un.uS.value = alive; un.uL.value = v.lift ? alive : 0;
      v.body.rotation.y = yaw + v.spin; v.body.rotation.z = v.tilt; v.body.scale.set(thin * v.sx * (1 - s * 0.012 * alive), v.sy * (1 + s * 0.028 * alive), 1); v.body.position.set(v.off.x, v.hop + v.lift + (v.lift ? s * 0.09 : 0), v.off.z); v.sh.position.x = v.off.x; v.sh.position.z = v.off.z; un.uX.value = v.dir; castShadow(v.cast, v.dir * v.sx * Math.cos(v.spin), v.sy, v.off, v.hop + v.lift);
      v.ring.material.opacity = v.ready ? 0.75 + 0.25 * Math.sin(clock * 5) : 0.55; v.ring.scale.setScalar(v.ready ? 1.06 + 0.05 * Math.sin(clock * 5) : 1);
    }
    // The shards hover and turn their light; splinters circle them. Hurt ones sink, flicker and shed dust.
    for (const h of hearts) {
      const un = h.body.userData.un, t = clock * [3.2, 4.2, 6][h.mood] + h.p * 2, k = Math.floor(t), wild = h.act === 14 ? 1 : 0, slow = calm ? 0 : clock; if (h.act && h.till && clock > h.till) h.act = h.till = 0;
un.uN.value = h.act === 14 ? 15 : h.act === 12 || h.act === 13 ? 14 : calm ? 0 : h.mood === 2 ? [4, 14, 5, 4][k & 3] : [0, 3, 1, 4][k & 3]; un.uX.value = h.p ? -1 : 1;
      if (!calm && k !== h.tick && h.g.visible) { h.tick = k; const q = Math.random() * 6.3, at = h.g.position.clone().add(new T.Vector3(Math.cos(q) * 1.1, 0.3 + Math.random() * 2.4, 0.3)); bit('star', at, { c: k & 1 ? '#fff' : TEAM[h.p], add: 1, s: 0.05, e: 0.34, life: 700, v: new T.Vector3(0, 0.5, 0) }); if (h.mood && k % (5 - h.mood * 2) === 0) bit('chip', h.g.position.clone().add(new T.Vector3((Math.random() - 0.5) * 1.2, 1 + Math.random(), 0.3)), { c: TEAM[h.p], s: 0.2, e: 0.12, g: 9, w: 9, life: 800, v: new T.Vector3(Math.random() - 0.5, 1, 0) }); }
      const bob = 0.56 - h.mood * 0.05 + Math.sin(slow * 1.9 + h.p * 2) * 0.09 + wild * 0.2, jit = h.mood === 2 && !calm ? 0.018 * Math.sin(clock * 47) : 0;
      h.turn += calm ? 0 : dt / 1000 * (0.55 + wild * 5 + (h.act === 12 ? 9 : 0)); h.spin.rotation.set(0, h.turn, 0);
      h.core.position.set(jit, bob, 0); h.core.rotation.set(0, 0, 0); h.core.rotateY(yaw); h.core.rotateZ(h.tilt + Math.sin(slow * 1.1 + h.p) * 0.04 + h.g.position.dot(right()) * 0.03); h.core.scale.set(h.big * h.sx, h.big * h.sy * 1.22, h.big * h.sx); h.av.scale.x = h.p ? -1 : 1;
      h.gu.uF.value = un.uF.value; h.gu.uK.value = un.uK.value; h.gu.uC.value.copy(un.uC.value);
      h.chips.forEach((m, i) => { const a = slow * (0.9 + wild * 0.1) + i * 6.283 / 6 + h.p; m.visible = h.act !== 13 && i < 6 - h.mood * 2; m.position.set(Math.cos(a) * 1.02 * h.big, bob + 0.95 + Math.sin(a * 2 + i) * 0.2 + wild * 0.3, Math.sin(a) * 1.02 * h.big); m.material.rotation = Math.sin(a) * 0.5; });
      const pulse = Math.sin(slow * 1.9), dim = h.power * (1 - h.dark * 2); h.sigil.material.color.copy(h.thread).multiply(wash.now); h.sigil.material.opacity = 0.9;
      h.light.material.opacity = (0.5 + 0.14 * pulse + wild * 0.3) * dim; h.glow.material.opacity = (0.26 + 0.08 * pulse + wild * 0.4) * dim;
    }
    for (const b of beams) { b.kick = Math.max(0, (b.kick || 0) - dt / 500); b.userData.b.material.opacity = 0.28 + 0.08 * Math.sin(clock * 2) + b.kick * 0.6 + (b.hot ? 0.35 : 0); }
    for (const m of pulse) m.material.opacity = m.userData.o * (0.75 + 0.25 * Math.sin(clock * 5));
    if (!calm && Math.random() < dt / 260) bit('dot', new T.Vector3((Math.random() - 0.5) * 20, 0.4 + Math.random() * 3, (Math.random() - 0.5) * 11), { c: theme.sun, add: 1, s: 0.05, e: 0.13, o: 0.6, life: 4200, v: new T.Vector3(0.25 + Math.random() * 0.2, 0.12, Math.random() * 0.2) });
    for (const s of bits.slice()) { const d = s.userData; d.t += dt; const k = d.t / d.life; if (s.isMesh) tumble(s, dt); if (d.held) continue; if (k >= 1) { world.remove(s); s.material.dispose(); bits.splice(bits.indexOf(s), 1); continue; } d.v.y -= d.g * dt / 1000; s.position.addScaledVector(d.v, dt / 1000); if (s.position.y < 0.05) { s.position.y = 0.05; if (d.w) { d.v.multiplyScalar(0.55); d.v.y = Math.abs(d.v.y); d.w *= 0.5; } } if (d.w) s.material.rotation += d.w * dt / 1000; s.scale.setScalar(Math.max(0.001, d.a + (d.z - d.a) * k)); s.material.opacity = d.o * (1 - k * k); }
    time.value = calm ? 0 : clock; wash.now.lerp(wash.goal, 1 - Math.exp(-dt * api.speed / 65)); wash.k += (wash.deep - wash.k) * (1 - Math.exp(-dt * api.speed / 65)); dim.value.set('#ffffff').lerp(wash.now, wash.k);
    for (const m of watchers) { const s = Math.sin(clock * 0.42 + m.userData.ph), shut = Math.sin(clock * 1.7 + m.userData.ph * 3) > 0.97; m.material.opacity = calm ? 0.8 : Math.max(0, Math.min(1, s * 2.4)); m.scale.y = shut && !calm ? 0.06 : 0.52; }
    for (const m of room) m.material.color.copy(wash.now); for (const i in locks) locks[i].material.color.copy(wash.now); scene.background.set(theme.far).multiply(wash.now);
    aimNow(dt); renderer.render(scene, cam);
  }
  // Camera: the player's own pan and zoom, plus a lean towards the action.
  function aimNow(dt) {
    shake = Math.max(0, shake - dt / 700); const q = calm ? 0 : shake * 0.55, r = () => (Math.random() - 0.5) * q, k = 1 - Math.exp(-dt * api.speed / 190);
    if (cine.p && cine.hold <= 0 && (cine.hold -= dt * api.speed) < -420) cine.p = null;
    const z = cine.p ? Math.max(1, cine.z / zoom) : 1, goal = cine.p ? cine.p.clone().sub(fit.t).sub(pan).setY(0).multiplyScalar(0.62) : new T.Vector3(); if (z === 1) goal.set(0, 0, 0);
    cine.off.lerp(goal, k); cine.zoom += (z - cine.zoom) * k; const w = calm ? 0 : 0.14; aim(fit.t.clone().add(pan).add(cine.off).add(new T.Vector3(r() + w * Math.sin(clock * 0.37), 0, r() + w * 0.6 * Math.sin(clock * 0.29))), fit.d / zoom / cine.zoom);
    for (const p of pops) { const [x, y] = screen(p.at); p.d.style.left = Math.max(60, Math.min(W - 60, x)) + 'px'; p.d.style.top = Math.max(70, y) + 'px'; }
  }

  // ---------- input ----------
  function listen() {
    const pts = new Map(); let start = null, moved = false, pinch = 0;
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) { start = [e.clientX, e.clientY]; moved = false; } else { moved = true; pinch = 0; } });
    canvas.addEventListener('pointermove', e => {
      const o = pts.get(e.pointerId); if (!o) return; const dx = e.clientX - o[0], dy = e.clientY - o[1]; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom = Math.max(1, Math.min(2.6, zoom * d / pinch)); pinch = d; }
      else if (!moved && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 9) return;
      moved = true; const k = 2 * Math.tan(cam.fov * Math.PI / 360) * fit.d / zoom / H / pts.size; pan.addScaledVector(right(), -dx * k).addScaledVector(fwd(), dy * k / Math.sin(ELEV)); clampPan();
    });
    const up = e => { if (!pts.delete(e.pointerId)) return; if (!moved && e.type === 'pointerup' && api.onTap) { const r = canvas.getBoundingClientRect(); api.onTap(pick(e.clientX - r.left, e.clientY - r.top)); } };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(1, Math.min(2.6, zoom * Math.exp(-e.deltaY * 0.0012))); clampPan(); }, { passive: false });
  }
  // A tap can land on a tall creature or on the hex behind it. What you can see
  // under your finger wins, then lit hexes, then a near miss on a creature.
  let lit = {};
  // Is there ink at this spot of the picture, give or take a fingertip?
  function inked(name, uv) {
    const m = masks[name] || (masks[name] = (() => { const c = cv(24, 24), g = c.getContext('2d'); const im = tex[name].image, n = name[0] !== '_'; g.drawImage(im, 0, 0, im.width / (n ? Art.SHEET.n : 1), im.height / (n ? Art.SHEET.rows : 1), 0, 0, 24, 24); return g.getImageData(0, 0, 24, 24).data; })());
    return m[(Math.min(23, (1 - uv.y) * 24 | 0) * 24 + Math.min(23, uv.x * 24 | 0)) * 4 + 3] > 40;
  }
  function pick(x, y) {
    const foe = i => lit[i] === 'hit' || lit[i] === 'far', ray = new T.Raycaster(), all = [...units.values(), ...hearts.filter(h => foe(h.at)).flatMap(h => [h, { at: h.at, body: h.front, gem: 1 }])], under = [], near = []; ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam);
    for (const h of ray.intersectObjects(all.map(v => v.body))) { const v = all.find(v => v.body === h.object), i = v.u ? v.u.at : v.at; if (v.gem || inked(v.body.userData.name, h.uv)) under.push(i); else if (h.uv.x > 0.2 && h.uv.x < 0.8 && h.uv.y < 0.77) near.push(i); }
    const body = under.find(foe) ?? under.find(i => lit[i] !== 'sel'); if (body !== undefined) return body;
    const g = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3()); let best = -1, bd = 1.05;
    if (g) for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const d = pos(i).distanceTo(g); if (d < bd) { bd = d; best = i; } }
    return lit[best] ? best : near.find(foe) ?? near[0] ?? under[0] ?? best;
  }

  // A hex you can step on: blue with a dark rim and a dot. Everything out of reach goes dark.
  const stepTex = foe => { const c = cv(192, 192), g = c.getContext('2d'); g.translate(96, 96); g.rotate(Math.PI / 6); hexPath(g, 0, 0, 90); g.fillStyle = foe ? 'rgba(255,30,30,.62)' : 'rgba(30,140,255,.5)'; g.fill(); g.lineJoin = 'round'; for (const [w, s] of [[20, '#15100f'], [10, foe ? '#ff4a3a' : '#6fd0ff']]) { hexPath(g, 0, 0, 80); g.lineWidth = w; g.strokeStyle = s; g.stroke(); } if (foe) return texture(c); g.beginPath(); g.arc(0, 0, 17, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 7; g.strokeStyle = '#15100f'; g.stroke(); return texture(c); };
  const LOOK = { off: ['#0b0618', 0.42], go: ['#ffffff', 1], hit: ['#ffffff', 1], far: ['#ffffff', 0.72], spawn: ['#ffffff', 0.5], sel: ['#ffffff', 0.5] };
  const api = {
    names: {},
    speed: 1, onTap: null, TEAM, seat,
    async init(c, o) {
      canvas = c; over = o; renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.outputColorSpace = T.LinearSRGBColorSpace; renderer.debug.checkShaderErrors = false;
      scene = new T.Scene(); cam = new T.PerspectiveCamera(27, 1, 1, 200); world = new T.Group(); scene.add(world); tex._soft = softDot(); tex._puff = puffTex(); tex._star = starTex(); tex._go = stepTex(); tex._hit = stepTex(1); const blank = cv(2, 2), bg = blank.getContext('2d'); bg.fillStyle = '#fff'; bg.fillRect(0, 0, 2, 2); tex._blank = texture(blank); tex._ring = ringTex(); tex._blast = blastTex(); tex._scr = scrTex(); tex._claw1 = clawTex(); tex._scrap = scrapTex(); tex._fade = fadeTex(); tex._sigil = sigilTex(); tex._chip = chipTex();
      // Effects are pixels, the creatures ink: every flying picture is drawn again on a coarse grid.
      tex._dot = pixels(tex._soft, 8, { cut: 0.3 }); tex._glow = pixels(tex._soft, 40, { bands: 1 }); for (const [k, n, o] of [['puff', 14, { shade: 1, line: 1 }], ['star', 11], ['ring', 44], ['blast', 40], ['scr', 56], ['claw1', 30], ['scrap', 12], ['chip', 12], ['fade', 16, { bands: 1 }]]) tex['_' + k] = pixels(tex['_' + k], n, o);
      await Promise.all([loadImg('_grave', Art.grave()), ...Art.props.map(k => loadImg('_p:' + k, Art.prop(k), 128))]);
      for (const k of Art.props) { const t = tex['_p:' + k]; tex['_p:' + k] = pixels(t, 24, { col: 1 }); tex['_p:' + k].userData.big = t.image; }
      listen(); new ResizeObserver(resize).observe(canvas); requestAnimationFrame(frame);
    },
    // Gets creatures ready ahead of a match.
    warm(list) { list.forEach(sheet); },
    inset(v) { inset = v; if (map) resize(); },
    load(s) {
      tweens = []; bits = []; units.clear(); locks = {}; fires = {}; hearts = []; beams = []; tiles = []; pulse = []; zoom = 1; pan.set(0, 0, 0);
      scene.remove(world); world.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(tex).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); world = new T.Group(); scene.add(world);
      // Only the creatures in this match are kept in memory.
      const cast = new Set([...s.P.flatMap(p => [...p.hand, ...p.deck]), ...s.units.map(u => u.k), ...s.P.map(p => p.face), 'moth']); if (cast.has('tome')) cast.add('fetch'); if (cast.has('rattle')) { cast.add('whelp'); cast.add('egg'); } if (cast.has('nag') || cast.has('rider')) cast.add('nod'); for (const k of Art.keys) if (!cast.has(k) && tex[k]) { tex[k].dispose(); delete tex[k]; delete masks[k]; }
      for (const k of new Set([...s.units.map(u => u.k), ...s.P.map(p => p.face), ...s.P.flatMap(p => p.hand), ...cast])) if (Art.keys.includes(k)) sheet(k);
      map = s.map; theme = THEMES[map]; scene.background = new T.Color(theme.far); const rnd = rand(map.length * 977 + 5);
      room = [floor(theme, rnd), furnish(theme, rnd)]; world.add(...room);
      // Pairs of eyes in the dark around the board. They come and go.
      watchers = [[-9, -8.4], [-3.5, -8.8], [4, -8.6], [9.5, -8.2], [-13.2, -1.5], [13.2, 0.8], [-13, 4], [13, -4.5]].map(([x, z], i) => { const c = cv(96, 48), g = c.getContext('2d'); g.shadowBlur = 12; g.shadowColor = g.fillStyle = ['#ff3a24', '#ffd23f', '#b8ff5a'][i % 3]; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(48 + s * 19, 24, 11, 8, s * 0.35, 0, 7); g.fill(); } g.shadowBlur = 0; g.fillStyle = '#120505'; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(48 + s * 18, 24, 2.6, 7, 0, 0, 7); g.fill(); } const m = new T.Sprite(new T.SpriteMaterial({ map: texture(c), transparent: true, depthWrite: false, opacity: 0 })); const [ex, ez] = cloth(); m.position.set(x * ex / 11.6, 1 + (i % 3) * 0.35, z * ez / 6.7); m.scale.set(1.05, 0.52, 1); m.userData.ph = i * 2.3; world.add(m); return m; }); wash.goal.set('#ffffff'); wash.now.set('#ffffff'); wash.deep = wash.k = still = shake = 0; cine.p = null; cine.off.set(0, 0, 0); cine.zoom = 1;
      const hex = new T.CircleGeometry(0.93, 6); hex.rotateZ(Math.PI / 6);
      bad.length = 0; for (let i = 0; i < E.W * E.H; i++) { const t = E.at(map, i); if (t === ' ') continue; if ('^~%@'.includes(t)) bad.push([t, pos(i)]); const m = new T.Mesh(hex, new T.MeshBasicMaterial({ map: tex._blank, transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.copy(pos(i)).setY(0.035); m.visible = false; m.userData.at = i; world.add(m); tiles[i] = m; }
      for (const i in s.locks) setLock(+i, s.locks[i]);
      for (const i in s.fires || {}) setFire(+i, true);
      for (const p of [0, 1]) {
        for (const i of E.holes(map, p)) { const b = mouseHole(p); b.at = i; b.position.copy(pos(i)); world.add(b); beams.push(b); }
        const g = new T.Group(), stone = gem(p, s.P[p].face), { core, av } = stone, lb = label(1.9), glow = new T.Sprite(new T.SpriteMaterial({ map: tex._soft, color: TEAM[p], transparent: true, depthWrite: false, blending: T.AdditiveBlending })), at = E.heartTile(s, p);
        const sigil = new T.Mesh(new T.PlaneGeometry(2.9, 2.9), new T.MeshBasicMaterial({ map: tex._sigil, color: new T.Color(foe(p) ? '#ffb0a6' : '#a9dcff').lerp(new T.Color('#fff8e8'), 0.35), transparent: true, depthWrite: false })), light = new T.Mesh(new T.PlaneGeometry(4.6, 4), new T.MeshBasicMaterial({ map: tex._soft, color: TEAM[p], transparent: true, depthWrite: false, blending: T.AdditiveBlending })), chips = [0, 1, 2, 3, 4, 5].map(i => { const m = new T.Sprite(new T.SpriteMaterial({ map: tex._chip, color: foe(p) ? '#ff5c4c' : '#74d8ff', transparent: true, alphaTest: 0.3 })); m.scale.set(0.13 + i % 3 * 0.03, 0.21 + i % 3 * 0.05, 1); return m; });
        sigil.rotation.x = light.rotation.x = -Math.PI / 2; sigil.position.y = 0.05; light.position.set(0, 0.045, 0.2);
        glow.scale.setScalar(3.8); glow.position.set(0, 1.3, -0.6); lb.position.y = 3.3; g.add(blob(0.84), light, sigil, glow, core, ...chips, lb); g.position.copy(pos(at)); g.scale.setScalar(SHARD); lb.scale.divideScalar(SHARD); world.add(g); lb.userData.draw(s.P[p].heart, E.HEART, p); hearts.push({ ...stone, p, at, g, body: av, sigil, light, thread: sigil.material.color.clone(), chips, lb, glow, hp: s.P[p].heart, sx: 1, sy: 1, big: 1, tilt: 0, dark: 0, act: 0, till: 0, tick: 0, turn: p }); setMood(hearts[p]);
      }
      for (const u of s.units) addUnit(u);
      resize();
    },
    // Plays events in order. `before` lets the page react (banner, counters).
    async play(evs, before) { try { for (const e of evs) { if (before) await before(e); if (PLAY[e.t]) await PLAY[e.t](e); } } finally { mood(); cine.hold = 0; } },
    sync(s, canAct) {
      for (const u of s.units) { const v = units.get(u.id); if (!v) { addUnit(u); continue; } v.u = { ...u }; paint(v); v.g.position.copy(pos(u.at)); v.ready = canAct(u); }
      for (const v of [...units.values()]) if (!s.units.some(u => u.id === v.id)) removeUnit(v);
    },
    rest() { for (const v of units.values()) v.ready = false; },
    light(o) { lit = o || {}; pulse = []; const on = Object.keys(lit).length > 0; for (const m of tiles) if (m) { const w = lit[m.userData.at] || (on ? 'off' : ''), k = LOOK[w]; m.visible = !!k; if (k) { m.material.map = w === 'go' ? tex._go : w === 'hit' || w === 'far' ? tex._hit : tex._blank; m.material.color.set(k[0]); m.material.opacity = m.userData.o = k[1]; if (w !== 'go' && w !== 'off') pulse.push(m); } } for (const b of beams) b.hot = lit[b.at] === 'spawn'; },
    look(i) { if (zoom > 1.05 && i >= 0) { const a = pan.clone(), b = pos(i).sub(fit.t).multiplyScalar(0.8); tween(260, t => { pan.lerpVectors(a, b, t); clampPan(); }); } },
    stop() { map = null; tweens = []; pops = []; },
    base: p => hearts[p].at, gloat,
    where: (i, up = 0) => screen(pos(i).setY(up)), wait
  };
  window.Scene = api;
})();
