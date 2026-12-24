// The 3D table: painted floor, furniture, cut-out creatures, camera, and the
// animation for every engine event. Knows nothing about whose turn it is.
(function () {
  'use strict';
  const T = THREE, E = Engine, S3 = Math.sqrt(3);
  T.ColorManagement.enabled = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TEAM = ['#2f8dff', '#ff7a1c'];
  const THEMES = {
    pillow: { lit: '#cfeee0', mid: '#5c9a8f', dark: '#1d3f4a', far: '#0a1a22', sun: '#fffbe0', cloth: ['#bfe6d2', '#f7efdc', '#a5d6dc', '#f3d6c4', '#d8edc0'], toys: 'pillow' },
    quilt: { lit: '#e9b7c4', mid: '#8a5a8f', dark: '#33204f', far: '#130c26', sun: '#fff0c4', cloth: ['#e2a08f', '#f0d3a0', '#8fb4cf', '#b592c4', '#f2e6d0', '#8abfae', '#d97f8e'], toys: 'quilt' },
    rug: { lit: '#7fb2d8', mid: '#35588f', dark: '#17234d', far: '#090e22', sun: '#e8f4ff', cloth: ['#4f7fb5', '#5f92c4', '#456fa6', '#6fa3cf', '#527bb8'], toys: 'rug' },
    picnic: { lit: '#f6dd9a', mid: '#b98a45', dark: '#4a2a20', far: '#1c0f0c', sun: '#fff6d8', cloth: ['#f5e8c8', '#e6bf62', '#d59a48'], toys: 'picnic' }
  };
  const pos = i => { const c = i % E.W, r = (i / E.W) | 0; return new T.Vector3(S3 * (c + (r & 1) * 0.5 - 5), 0, 1.5 * (r - 3)); };
  const ELEV = 0.78, TALL = 1 / Math.cos(ELEV) * 0.94; // stretch upright cut-outs to undo the camera's tilt

  let renderer, scene, cam, world, canvas, over, W = 1, H = 1, theme, map;
  let units = new Map(), hearts = [], tiles = [], locks = {}, beams = [], tweens = [], bits = [], pulse = [];
  let yaw = 0, zoom = 1, pan = new T.Vector3(), fit = { d: 40, t: new T.Vector3() }, shake = 0, clock = 0, still = 0, room = [], inset = { top: 60, bottom: 100, side: 10 };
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
  function loadImg(name, src) {
    return tex[name] ? Promise.resolve() : new Promise((ok, no) => {
      const im = new Image(); im.onload = () => { const c = cv(384, 384); c.getContext('2d').drawImage(im, 0, 0, 384, 384); tex[name] = texture(c); ok(); }; im.onerror = no; im.src = src;
    });
  }
  // A creature's sixteen poses on one sheet. The canvas is there at once and the picture lands a moment later.
  const SHEET = 1.179; // the sheet leaves this much more room around a creature than its card picture
  function sheet(k) {
    if (tex[k]) return; const { w, h } = Art.SHEET, c = cv(w, h), t = tex[k] = texture(c), im = new Image();
    im.onload = () => { c.getContext('2d').drawImage(im, 0, 0, w, h); t.needsUpdate = true; delete masks[k]; }; im.src = Art.sheet(k);
  }
  function softDot() { const c = cv(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return texture(c); }
  function puffTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y, r] of [[24, 34, 17], [40, 30, 17], [33, 44, 15]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } return texture(c); }
  function starTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i & 1 ? 9 : 31; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); return texture(c); }

  function slashTex() { const c = cv(256, 256), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y] of [[-46, 8], [0, 0], [46, 12]]) { g.beginPath(); g.moveTo(168 + x, 14 + y); g.quadraticCurveTo(136 + x, 120, 74 + x, 236 + y); g.quadraticCurveTo(112 + x, 116, 168 + x, 14 + y); g.fill(); g.beginPath(); g.moveTo(168 + x, 14 + y); g.quadraticCurveTo(164 + x, 130, 74 + x, 236 + y); g.quadraticCurveTo(128 + x, 126, 168 + x, 14 + y); g.fill(); } return texture(c); }
  function splatTex() { const c = cv(256, 256), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 54, 0, 7); g.fill(); for (let i = 0; i < 13; i++) { const a = i / 13 * 6.283, d = 74 + i * 47 % 42, w = 9 + i * 31 % 10; g.lineWidth = w; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.stroke(); g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, w * 0.95, 0, 7); g.fill(); } return texture(c); }
  function jawTex() { const c = cv(256, 128), g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#15100f'; g.lineWidth = 7; g.lineJoin = 'round'; g.beginPath(); g.moveTo(8, 8); g.quadraticCurveTo(128, 44, 248, 8); for (let i = 0; i < 6; i++) { g.lineTo(228 - i * 40, 60 + (i % 5 ? 52 : 34)); g.lineTo(208 - i * 40, 34); } g.closePath(); g.fill(); g.stroke(); return texture(c); }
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
  function scrTex() { const c = cv(256, 256), g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineJoin = 'miter'; g.lineCap = 'round'; for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.3; g.lineWidth = 3 + k % 3 * 1.5; g.beginPath(); for (let i = 0; i < 6; i++) { const d = 58 + i * 11, b = a + (i % 2 ? 0.17 : -0.12) + i * 0.05; g.lineTo(128 + Math.cos(b) * d, 128 + Math.sin(b) * d); } g.stroke(); } return texture(c); }

  // ---------- painted world ----------
  const GX = 38, GZ = 26, PX = 54;
  function hexPath(g, x, y, r) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); }
  // How far the cloth reaches past the outermost hexes, so small boards get a small blanket.
  const cloth = () => { let x = 0, z = 0; for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const p = pos(i); x = Math.max(x, Math.abs(p.x)); z = Math.max(z, Math.abs(p.z)); } return [x + 2.94, z + 2.2]; };
  // A blanket at night: every hex is a sewn patch, with a scalloped hem around the board and the dark beyond it.
  function patch(g, x, y, col, kind, rnd, th) {
    g.save(); hexPath(g, x, y, 1.005); g.fillStyle = col; g.fill(); g.clip(); g.globalAlpha = 0.3; g.fillStyle = g.strokeStyle = '#fff'; g.lineWidth = 0.13;
    if (kind === 1) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) { g.beginPath(); g.arc(x + i * 0.5 + (j & 1) * 0.25, y + j * 0.42, 0.09, 0, 7); g.fill(); }
    if (kind === 2) for (let i = -4; i < 5; i++) { g.beginPath(); g.moveTo(x + i * 0.42 - 1, y - 1); g.lineTo(x + i * 0.42 + 1, y + 1); g.stroke(); }
    if (kind === 3) { g.globalAlpha = 0.18; for (let i = -1; i < 2; i++) { g.fillRect(x + i * 0.66 - 0.16, y - 1, 0.32, 2); g.fillRect(x - 1, y + i * 0.66 - 0.16, 2, 0.32); } }
    if (kind === 4) { g.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - 1.57, q = i & 1 ? 0.2 : 0.46; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fill(); }
    if (kind === 5) { g.beginPath(); g.arc(x, y, 0.42, 0.7, 5.1); g.arc(x + 0.2, y - 0.08, 0.32, 4.9, 1, true); g.fill(); }
    // Padding: every patch swells in the middle and dips at the seam.
    g.globalAlpha = 1; const R = g.createRadialGradient(x - 0.24, y - 0.3, 0.05, x, y, 1.05); R.addColorStop(0, 'rgba(255,252,235,.42)'); R.addColorStop(0.5, 'rgba(255,252,235,.08)'); R.addColorStop(0.72, 'rgba(30,10,60,.08)'); R.addColorStop(1, 'rgba(24,8,50,.62)'); g.fillStyle = R; g.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
    g.restore();
    // Shade inside the seam, then the stitches.
    g.globalAlpha = 0.28; g.strokeStyle = th.dark; g.lineWidth = 0.12; hexPath(g, x, y, 0.97); g.stroke(); g.globalAlpha = 0.75; g.strokeStyle = '#fff8e8'; g.lineWidth = 0.045; g.setLineDash([0.17, 0.12]); hexPath(g, x, y, 0.84); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
  }
  function floor(th, rnd) {
    const c = cv(GX * PX, GZ * PX), g = c.getContext('2d'); g.scale(PX, PX); g.translate(GX / 2, GZ / 2);
    g.fillStyle = th.far; g.fillRect(-GX / 2, -GZ / 2, GX, GZ); g.lineCap = g.lineJoin = 'round';
    const [ex, ez] = cloth(), hem = (o, n) => { g.beginPath(); for (const [x0, z0, x1, z1] of [[-ex, -ez, ex, -ez], [ex, -ez, ex, ez], [ex, ez, -ex, ez], [-ex, ez, -ex, -ez]]) { const L = Math.hypot(x1 - x0, z1 - z0), k = Math.round(L / 1.45); for (let i = 0; i < k; i++) { const m = (i + 0.5) / k; g.arc(x0 + (x1 - x0) * m, z0 + (z1 - z0) * m, L / k / 2 + o, 0, 7); g.closePath(); } } g.rect(-ex - o * 0.3, -ez - o * 0.3, (ex + o * 0.3) * 2, (ez + o * 0.3) * 2); };
    // Its shadow on the mattress, the hem, then the cloth itself in big loose folds.
    g.save(); g.translate(0.25, 0.5); g.filter = 'blur(12px)'; g.globalAlpha = 0.6; g.fillStyle = '#000'; hem(0.3); g.fill('nonzero'); g.restore();
    g.fillStyle = th.dark; hem(0.16); g.fill('nonzero'); g.fillStyle = th.cloth[1]; hem(0); g.fill('nonzero');
    g.fillStyle = th.mid; g.beginPath(); g.roundRect(-ex, -ez, ex * 2, ez * 2, 0.8); g.fill(); g.save(); g.clip();
    for (let r = -5; r <= 5; r++) for (let q = -8; q <= 8; q++) { const x = S3 * (q + (r & 1) * 0.5), z = 1.5 * r; g.globalAlpha = 0.55; hexPath(g, x, z, 0.97); g.fillStyle = th.cloth[Math.abs(q * 3 + r * 5 + 40) % th.cloth.length]; g.fill(); g.globalAlpha = 0.6; g.fillStyle = th.dark; g.fill(); } g.globalAlpha = 1;
    const check = th.toys === 'picnic', kinds = th.toys === 'rug' ? [0, 4, 0, 5, 0, 1] : [0, 1, 2, 0, 3, 4];
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i); if (t === ' ') continue; const q = pos(i), col = i % E.W, row = (i / E.W) | 0, n = th.cloth.length;
      const k = check ? (((col - (row - (row & 1)) / 2) % 3) + 3 + row) % 3 : (col * 3 + row * 5 + (rnd() * 2 | 0)) % n;
      patch(g, q.x, q.z, th.cloth[k], check ? (k === 1 ? 3 : 0) : t === 'x' ? 0 : kinds[rnd() * kinds.length | 0], rnd, th);
    }
    // A star projector turns above the bed.
    g.globalCompositeOperation = 'soft-light'; g.fillStyle = th.sun; for (let k = 0; k < 34; k++) { const x = -11 + rnd() * 22, y = -6 + rnd() * 12, s = 0.3 + rnd() * 0.6, a0 = rnd() * 6; g.globalAlpha = 0.5 + rnd() * 0.4; g.beginPath(); for (let i = 0; i < 10; i++) { const a = a0 + i * Math.PI / 5, q = i & 1 ? s * 0.45 : s; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }
    g.globalCompositeOperation = 'multiply'; g.globalAlpha = 1; const R = g.createRadialGradient(0, 0, 3, 0, 0, 13); R.addColorStop(0, '#ffffff'); R.addColorStop(0.5, '#e6dcf0'); R.addColorStop(1, th.mid); g.fillStyle = R; g.fillRect(-20, -14, 40, 28); g.globalCompositeOperation = 'source-over';
    // Spills to go around, and soft shadows under the toys.
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i), q = pos(i);
      if (t === 'o') { g.globalAlpha = 0.35; g.fillStyle = '#2a0a14'; hexPath(g, q.x + 0.05, q.z + 0.1, 1.02); g.fill(); g.globalAlpha = 1; hexPath(g, q.x, q.z, 1.02); g.fillStyle = '#8e2148'; g.fill(); }
    }
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i), q = pos(i);
      if (t === 'o') { hexPath(g, q.x, q.z + 0.03, 0.9); g.fillStyle = '#b8315e'; g.fill(); g.strokeStyle = '#ffb3c8'; g.lineWidth = 0.08; g.globalAlpha = 0.75; g.beginPath(); g.ellipse(q.x - 0.1 + rnd() * 0.3, q.z - 0.1, 0.4, 0.16, -0.2, 2.6, 5.2); g.stroke(); g.globalAlpha = 1; }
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
  const pillow = (b, x, z, r) => { const a = (r() - 0.5) * 0.9, c = some(['#f6ecdc', '#f3c9cf', '#c9d8f0', '#e4d0f0'], r); b.add(soft(0.72, 0.36, 0.55), c, x, 0.36, z, a); b.add(soft(0.62, 0.32, 0.48), some(['#fff6e6', '#f6dce2', '#dbe6f8'], r), x + 0.06, 0.88, z - 0.04, a + 0.5, 0.08, 0.06); };
  const books = (b, x, z, r) => { let y = 0; for (let k = 0; k < 4; k++) { const h = 0.24 + r() * 0.08, w = 1.25 - k * 0.1, a = (r() - 0.5) * 0.8, dx = (r() - 0.5) * 0.14; b.add(box(w, h, 0.92, r, 0.02), some(BRIGHT, r), x + dx, y + h / 2, z, a); b.add(box(w * 0.97, h * 0.62, 0.95, r, 0.01), '#fff3da', x + dx + 0.03, y + h / 2, z + 0.03, a); y += h; } };
  const blocks = (b, x, z, r) => { const one = (X, Y, Z, s, a) => { const c = some(BRIGHT, r); b.add(box(s, s, s, r, 0.02), c, X, Y + s / 2, Z, a); b.add(box(s * 0.7, s * 0.7, s * 1.06, r, 0.01), '#fff3da', X, Y + s / 2, Z, a); b.add(box(s * 0.44, s * 0.44, s * 1.1, r, 0.01), c, X, Y + s / 2, Z, a + 0.0); b.add(box(s * 0.7, s * 1.05, s * 0.7, r, 0.01), '#fff3da', X, Y + s / 2, Z, a); }; one(x - 0.3, 0, z + 0.12, 0.68, 0.2 - r() * 0.4); one(x + 0.42, 0, z - 0.1, 0.62, r() * 0.6); one(x + 0.02, 0.66, z, 0.56, r()); };
  const rings = (b, x, z, r) => { ['#e8604f', '#f2b63c', '#6fbf73', '#4f9fd8'].forEach((c, k) => b.add(round(new T.TorusGeometry(0.52 - k * 0.085, 0.17 - k * 0.012, 10, 22)), c, x, 0.16 + k * 0.27, z, 0, Math.PI / 2)); b.add(round(new T.SphereGeometry(0.2, 12, 9)), '#b07ad0', x, 1.26, z); };
  const cup = (b, x, z, r) => { const c = some(BRIGHT, r), a = r() > 0.5 ? 0 : Math.PI; b.add(new T.CylinderGeometry(0.72, 0.6, 0.08, 14), '#fff6e6', x, 0.05, z); b.add(new T.CylinderGeometry(0.52, 0.38, 0.92, 24), c, x, 0.53, z); b.add(new T.CylinderGeometry(0.45, 0.45, 0.03, 14), '#6b3a26', x, 0.99, z); b.add(new T.TorusGeometry(0.24, 0.07, 6, 12), c, x + Math.cos(a) * 0.52, 0.56, z, a); };
  const sandwich = (b, x, z, r) => { const a = (r() - 0.5) * 0.7; [['#e9b871', 0.26], ['#7fc05a', 0.09], ['#e8604f', 0.13], ['#ffd65a', 0.08], ['#e9b871', 0.28]].reduce((y, [c, h], k) => { b.add(box(k === 1 || k === 3 ? 1.28 : 1.15, h, k === 1 || k === 3 ? 1.08 : 0.96, r, 0.05), c, x, y + h / 2, z, a + (r() - 0.5) * 0.12); return y + h; }, 0); b.add(new T.CylinderGeometry(0.03, 0.03, 0.7, 5), '#fff3da', x, 1.05, z, 0, 0, 0.12); b.add(new T.SphereGeometry(0.12, 8, 6), '#6f9a3c', x - 0.04, 1.36, z); };
  const TOYS = { pillow: [rings, blocks, cup], quilt: [pillow, books, pillow], rug: [blocks, rings, books], picnic: [cup, sandwich] };
  const pencil = (b, x, z, a, r) => { const c = some(BRIGHT, r), w = 1.9 + r(), dx = Math.cos(a), dz = -Math.sin(a), cone = new T.ConeGeometry(0.16, 0.4, 6); b.add(new T.CylinderGeometry(0.16, 0.16, w, 6), c, x, 0.17, z, a, 0, Math.PI / 2); b.add(cone, '#f4d9a8', x - dx * (w / 2 + 0.2), 0.17, z - dz * (w / 2 + 0.2), a, 0, Math.PI / 2); b.add(new T.CylinderGeometry(0.17, 0.17, 0.26, 6), '#f08aa8', x + dx * (w / 2 + 0.1), 0.17, z + dz * (w / 2 + 0.1), a, 0, Math.PI / 2); };
  function furnish(th, rnd) {
    const b = propsBuilder(th), set = TOYS[th.toys], [ex, ez] = cloth(), back = 6.7 - ez, side = 11.6 - ex;
    for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) === '#') { const q = pos(i); some(set, rnd)(b, q.x, q.z, rnd); }
    // Each shard floats over a sewn cushion with a button and tassels.
    for (let i = 0; i < E.W * E.H; i++) { const p = 'AB'.indexOf(E.at(map, i)); if (p < 0) continue; const q = pos(i), c = new T.Color(p ? '#ee8a4e' : '#5f9fe6').lerp(new T.Color(th.cloth[0]), 0.22).getStyle(), d = new T.Color(c).lerp(new T.Color('#fff3da'), 0.75).getStyle(); b.add(soft(0.72, 0.21, 0.58), c, q.x, 0.23, q.z); b.add(round(new T.TorusGeometry(0.17, 0.04, 8, 18)), d, q.x, 0.41, q.z, 0, Math.PI / 2); for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { b.add(round(new T.SphereGeometry(0.11, 9, 7)), d, q.x + x * 0.67, 0.18, q.z + z * 0.51); b.add(new T.ConeGeometry(0.12, 0.26, 7), d, q.x + x * 0.76, 0.12, q.z + z * 0.58, 0, 0, x * 0.9); } }
    // The rest of the duvet, heaped up in the dark on either side.
    for (const k of [-1, 1]) for (let z = -8; z < 9; z += 3.1) b.add(soft(2.6 + rnd(), 2.1 + rnd() * 1.6, 2.5), th.mid, k * (17.6 - side + rnd() * 1.2), 0.2, z + rnd(), rnd() * 0.8, 0, k * 0.2, 0.42);
    // The head of the bed: a rail with posts, and a row of pillows leaning on it.
    b.add(box(27, 2.5, 0.5, rnd, 0.06), '#8a5a4a', 0, 1.3, back - 10.2, 0, 0, 0, 0.7); b.add(box(27.6, 0.35, 0.8, rnd, 0.04), '#b07a5c', 0, 2.7, back - 10.2, 0, 0, 0, 0.8); for (const x of [-13.4, 13.4]) { b.add(new T.CylinderGeometry(0.45, 0.5, 4, 10), '#8a5a4a', x, 2, back - 10.1, 0, 0, 0, 0.8); b.add(new T.SphereGeometry(0.62, 10, 8), '#b07a5c', x, 4.2, back - 10.1, 0, 0, 0, 0.8); }
    for (let x = -10.6; x < 11; x += 3.5) b.add(soft(1.55, 0.9, 0.55), some(['#e9dcec', '#cfd9ee', '#f0cfd6', '#d9c6ea'], rnd), x + rnd() * 0.4, 0.85, back - 8.5 - rnd() * 0.3, (rnd() - 0.5) * 0.3, -0.5, (rnd() - 0.5) * 0.16, 0.72);
    for (const s of [-1, 1]) for (let z = -5; z < 6; z += 2.7 + rnd() * 0.6) { const x = s * (13.2 - side + rnd() * 0.6); rnd() < 0.5 ? some([books, blocks, rings], rnd)(b, x, z, rnd) : pencil(b, x, z, 1.1 + rnd(), rnd); }
    for (let x = -10; x < 11; x += 4 + rnd() * 2) pencil(b, x, 8 - back + rnd() * 0.5, (rnd() - 0.5) * 0.7, rnd);
    return b.mesh();
  }

  function decal(draw, size, color) { const c = cv(192, 192), g = c.getContext('2d'); g.translate(96, 96); draw(g); const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ map: texture(c), transparent: true, depthWrite: false, color: color || '#ffffff' })); m.rotation.x = -Math.PI / 2; return m; }
  // A wall socket looks back at you: two slots for eyes and a round mouth.
  function socket(g, col, ink) { g.fillStyle = col; g.strokeStyle = ink; g.lineWidth = 6; g.beginPath(); g.roundRect(-37, -37, 74, 74, 18); g.fill(); g.stroke(); g.fillStyle = ink; for (const x of [-15, 15]) { g.beginPath(); g.roundRect(x - 5, -23, 10, 24, 4); g.fill(); } g.beginPath(); g.arc(0, 17, 9, 0, 7); g.fill(); }
  function lockDecal(o) {
    return decal(g => {
      const col = o < 0 ? null : TEAM[o]; g.lineJoin = g.lineCap = 'round';
      if (col) { hexPath(g, 0, 0, 90); g.fillStyle = col; g.fill(); g.strokeStyle = '#15100f'; g.lineWidth = 7; g.stroke(); hexPath(g, 0, 0, 72); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 5; g.stroke(); }
      else { hexPath(g, 0, 0, 80); g.setLineDash([26, 15]); g.strokeStyle = 'rgba(255,250,220,.85)'; g.lineWidth = 6; g.stroke(); g.setLineDash([]); }
      g.rotate(-0.12); g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.roundRect(-34, -31, 76, 76, 18); g.fill(); socket(g, col ? (o ? '#ffe28a' : '#c4efff') : '#fff8e6', col ? '#2a1420' : '#5a4660');
    }, 2.06);
  }
  // Creatures climb out of a mouse hole. Something is already looking.
  function mouseHole(p) {
    const g0 = new T.Group(); const d = decal(g => { const arch = (r, y) => { g.beginPath(); g.moveTo(-r, y); g.lineTo(-r, -6); g.arc(0, -6, r, Math.PI, 0); g.lineTo(r, y); g.closePath(); }; g.shadowColor = TEAM[p]; g.shadowBlur = 26; g.fillStyle = p ? '#ffb13d' : '#5fd0ff'; for (let k = 0; k < 2; k++) { arch(47, 50); g.fill(); } g.shadowBlur = 0; g.fillStyle = '#120a1c'; arch(35, 50); g.fill(); g.fillStyle = '#fff'; for (const x of [-11, 11]) { g.beginPath(); g.ellipse(x, 4, 6, 8, 0, 0, 7); g.fill(); } }, 1.9); d.position.y = 0.03; g0.add(d); g0.userData.d = d;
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
        if (uZ.y > 1.) vMapUv = vec2((mod(uN, 4.) + uv.x) / 4., (3. - floor(uN / 4.) + uv.y) / 4.);`).replace('#include <begin_vertex>', `#include <begin_vertex>
        float sz = uZ.x, h = uv.y * uZ.y, ux = (uv.x - .5) * uZ.y + .5, leg = 1. - smoothstep(.06, .34, h), sd = mix(-1., 1., smoothstep(.42, .58, ux)), a = uP * 6.283 + uT;
        transformed.y += leg * uW * sz * .05 * max(0., sin(uP + (sd > 0. ? 0. : 3.1416))) * abs(sd);
        transformed.x += leg * uW * sz * .04 * cos(uP) * sd;
        transformed.x += (uB * h * h + uS * .022 * sin(uT * 1.7) * h * h + uW * .05 * sin(uP) * h) * sz;
        transformed.x *= 1. + uS * .025 * sin(uT * 2.4) * sin(h * 3.1416);
        float out1 = abs(ux - .5) * 2.; transformed.y += uL * sz * .16 * out1 * out1 * sin(uT * 11.);`);
      s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform float uF, uE, uK, uT, uX, uPt; uniform vec2 uZ; uniform vec3 uC, uEC, uD; varying vec2 vC;
        float solid(vec2 o) { vec2 c = vC + o; return c.x < .015 || c.y < .015 || c.x > .985 || c.y > .985 ? 0. : texture2D(map, vMapUv + o * (uZ.y > 1. ? .25 : 1.)).a; }
        void main() { if (min(min(vC.x, 1. - vC.x), min(vC.y, 1. - vC.y)) < .014) discard;`).replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec3 q = gl_FragColor.rgb; float ink = smoothstep(.34, .1, dot(q, vec3(.33)));
        // Rounds the picture off: how near is the edge on the lit side, and on the far side?
        if (uPt < .5) { vec2 L = vec2(-.55 * uX, .83); float hi = 1. - (solid(L * .035) + solid(L * .065) + solid(L * .1)) / 3., lo = 1. - (solid(L * -.05) + solid(L * -.095) + solid(L * -.15)) / 3.;
          q = mix(q, vec3(1., .97, .88), hi * .42 * (1. - ink)); q *= mix(vec3(1.), vec3(.5, .42, .66), lo * .85); q *= .9 + .14 * vC.y; }
        else q = q * .34 + vec3(.05, .03, .08);
        q *= mix(vec3(1.), uD, uK);
        q = mix(q, mix(uEC * (.62 + .2 * sin(vMapUv.y * 220. - uT * 14.)), vec3(1.), ink), uE); gl_FragColor.rgb = mix(q, uC, uF); if (uPt > 1.5) gl_FragColor.rgb = vec3(.05, .02, .12);`);
    };
    const g = new T.PlaneGeometry(size * big, size * big * TALL, 12, 12); g.translate(0, size * big * TALL / 2 - 0.04 * size, 0);
    const mesh = new T.Mesh(g, m); mesh.userData = { un, name }; if (part) mesh.raycast = () => {}; return mesh;
  }
  // Gives a cut-out a body: two darker layers behind the front, like something cut from thick felt.
  function thicken(body, name, size) { for (const k of [1, 2]) { const m = cutout(name, size, 1, body); m.position.z = -0.075 * k; body.add(m); } }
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
      let x = 24; for (const k of st || []) { g.beginPath(); g.arc(x, 17, 12, 0, 7); g.fillStyle = k; g.fill(); g.lineWidth = 5; g.stroke(); x += 28; }
      t.needsUpdate = true;
    };
    return s;
  }
  const blob = r => { const m = new T.Mesh(new T.CircleGeometry(r, 24), new T.MeshBasicMaterial({ color: '#0c0a10', transparent: true, opacity: 0.42, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.scale.y = 0.72; m.position.y = 0.05; return m; };
  // What a creature is doing, and the frames that lead in and out of it: [frame, ms] pairs, the last one holds.
  const ACT = { wind: [[10, 70], [11, 0]], hit: [[13, 35], [12, 0]], ouch: [[4, 30], [14, 0]], fall: [[14, 0]], show: [[4, 70], [10, 70], [15, 0]] }, AFTER = { hit: [[13, 90], [4, 60]], ouch: [[5, 90], [4, 70]], wind: [[10, 60]], show: [[13, 80], [5, 80], [4, 70]] };
  function posed(v, dt) {
    if (v.act !== v.was) { v.run = v.act ? ACT[v.act] : AFTER[v.was] || []; v.at = 0; v.over = !v.act; v.was = v.act; }
    v.at += dt * api.speed; let t = v.at; for (const [f, ms] of v.run) { if (!ms && !v.over) return f; if (t < ms) return f; t -= ms; } return -1;
  }
  const level = (x, l) => l[Math.round((x + 1) / 2 * (l.length - 1))];
  function addUnit(u) {
    const c = E.CREATURES[u.k], size = 1.72 + c.cost * 0.09, g = new T.Group(), body = cutout(u.k, size), sh = blob(0.5 + c.cost * 0.025), cast = cutout(u.k, size, 2, body), lb = label(1.55); thicken(body, u.k, size); cast.matrixAutoUpdate = false; cast.renderOrder = 1;
    const ring = new T.Mesh(new T.RingGeometry(0.74, 0.88, 6, 1), new T.MeshBasicMaterial({ color: TEAM[u.p], transparent: true, depthWrite: false })); ring.rotation.set(-Math.PI / 2, 0, Math.PI / 6); ring.position.y = 0.04;
    const lift = E.flies(u) ? 0.5 : 0; lb.position.y = size * TALL * 0.93 + lift; g.add(ring, sh, cast, body, lb); g.position.copy(pos(u.at)); world.add(g);
    const v = { id: u.id, g, body, sh, cast, ring, lb, lift, u: { ...u }, dir: u.p ? -1 : 1, hop: 0, sx: 1, sy: 1, lean: 0, walk: 0, step: 0, spin: 0, tilt: 0, fid: Math.random() * 7, act: '', was: '', run: [], at: 0, over: true, idle: 4 + Math.random() * 9, blink: Math.random() * 4, off: new T.Vector3(), ph: Math.random() * 6, ready: false, size };
    units.set(u.id, v); paint(v); return v;
  }
  function paint(v) { const u = v.u; v.lb.userData.draw(u.hp, u.max, u.p, [u.frozen && '#8fe6ff', u.snared && '#ffffff', u.poison && (u.burn ? '#ff8a1f' : '#8bd450')].filter(Boolean)); v.body.material.color.set(u.frozen ? '#8fc4ff' : u.poison ? u.burn ? '#ffc79a' : '#cdf0a0' : '#ffffff'); }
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
  const gemMat = (p, un, back) => new T.ShaderMaterial({ side: back ? T.BackSide : T.FrontSide, transparent: !back, depthWrite: !!back, uniforms: { ...un, uTone: { value: (p ? ['#fff3c4', '#ffb648', '#ff7424', '#a82a16'] : ['#e9fcff', '#7bdcff', '#2f97ff', '#2340b8']).map(c => new T.Color(c)) }, uBack: { value: back ? 1 : 0 }, uD: dim, uT: time },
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

  // ---------- particles ----------
  function bit(kind, at, o = {}) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex['_' + kind], color: o.c || '#fff', transparent: true, depthWrite: false, blending: o.add ? T.AdditiveBlending : T.NormalBlending })); s.position.copy(at); s.renderOrder = 12;
    s.userData = { v: o.v || new T.Vector3(), life: o.life || 600, t: 0, a: o.s || 0.5, z: o.e === undefined ? 0 : o.e, g: o.g || 0, o: o.o || 1, w: o.w || 0 }; s.scale.setScalar(o.s || 0.5); world.add(s); bits.push(s); return s;
  }
  const burst = (at, n, kind, c, o = {}) => { for (let i = 0; i < (calm ? n / 3 : n); i++) { const a = Math.random() * 6.3, sp = (o.sp || 3) * (0.4 + Math.random()); bit(kind, at, { c: Array.isArray(c) ? c[i % c.length] : c, v: new T.Vector3(Math.cos(a) * sp, (o.up || 2) * Math.random(), Math.sin(a) * sp), s: (o.s || 0.35) * (0.6 + Math.random() * 0.8), life: 350 + Math.random() * 450, g: o.g === undefined ? 5 : o.g, add: o.add }); } };
  function screen(v) { const q = v.clone().project(cam); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; }
  function say(at, text, cls) { const [x, y] = screen(at), d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; d.style.left = x + 'px'; d.style.top = y + 'px'; over.append(d); const o = { d, at: at.clone() }; pops.push(o); setTimeout(() => { d.remove(); pops = pops.filter(p => p !== o); }, 1100); }
  const headOf = v => v.g.position.clone().add(new T.Vector3(0, v.size * 1.15 + v.lift, 0));

  // ---------- effects ----------
  // Colour wash over the room. Creatures keep their own colours unless `deep`,
  // which also darkens every cut-out except the ones listed.
  const MOOD = { rage: '#c8322a', dark: '#2b2a4a', summon: ['#5b6cff', '#ff9a5b'] };
  function mood(c, lit, deep) { wash.goal.set(c || '#ffffff'); wash.deep = deep ? 1 : 0; for (const o of [...units.values(), ...hearts]) o.body.userData.un.uK.value = lit && lit.includes(o) ? 0 : 1; }
  const focus = (p, z = 1.35) => { if (!calm) { cine.p = p.clone().setY(0); cine.z = z; cine.hold = 1; } };
  // Drawn every frame of a tween: position, size and see-through of a flat sprite.
  async function sprite(kind, at, ms, fn, c = '#fff', add = true) { const m = bit(kind, at, { c, add, life: 9e9, s: 0.01 }); m.userData.held = true; m.renderOrder = 14; m.material.depthTest = false; await tween(ms, t => fn(m, t), ease.lin); m.userData.t = 9e9; m.userData.held = false; }
  const blast = (at, r, c = '#fff', ms = 260) => { const a = Math.random() * 6; return sprite('blast', at, ms, (m, t) => { m.scale.setScalar(r * (0.55 + 0.6 * ease.out(t))); m.material.rotation = a + t * 0.25; m.material.opacity = 1 - t ** 3; }, c); };
  const ring = (at, r, c = '#fff', ms = 340) => sprite('ring', at, ms, (m, t) => { m.scale.setScalar(r * ease.out(t)); m.material.opacity = 1 - t; }, c);
  const glow = (at, r, c, ms = 500) => sprite('dot', at, ms, (m, t) => { m.scale.setScalar(r * (0.8 + 0.3 * t)); m.material.opacity = 1 - t; }, c);
  // White pencil scratches that jump about for a moment after a blow.
  const scratch = (at, r, c = '#fff', ms = 420) => { let n = 9; return sprite('scr', at, ms, (m, t) => { const k = t * 7 | 0; if (k !== n) { n = k; m.material.rotation = Math.random() * 6.3; m.scale.setScalar(r * (0.75 + Math.random() * 0.4)); } m.material.opacity = 1 - t ** 4; }, c, false); };
  const dust = (at, n = 9, sp = 2.6) => { for (let k = 0; k < (calm ? 3 : n); k++) { const a = k / n * 6.28; bit('puff', at.clone().add(new T.Vector3(Math.cos(a) * 0.5, 0.14, Math.sin(a) * 0.4)), { v: new T.Vector3(Math.cos(a) * sp, 0.5, Math.sin(a) * sp * 0.8), s: 0.42, e: 0.04, life: 420, o: 0.95 }); } };
  // Torn scraps that tumble off a blow, bounce and settle.
  const scraps = (at, n, c, dir) => { for (let k = 0; k < (calm ? n / 4 : n); k++) { const a = Math.random() * 6.3, sp = 1.4 + Math.random() * 3, q = Math.random() * 3.5; bit('scrap', at, { c: c[k % c.length], s: 0.34 + Math.random() * 0.34, e: 0.24, g: 13, w: (Math.random() - 0.5) * 26, life: 700 + Math.random() * 600, v: new T.Vector3(Math.cos(a) * sp + (dir ? dir.x * q : 0), 3 + Math.random() * 4.5, Math.sin(a) * sp + (dir ? dir.z * q : 0)) }); } };
  // A crayon scribble that whips round the target like a whirlwind.
  async function whirl(p, c, r = 1.1, ms = 620) {
    if (calm) return ring(p.clone().setY(0.4), r * 3, c); const set = [[c, 0.075, 1, 0], ['#ffffff', 0.035, 0.8, 2]].map(([c, w, k, o]) => { const pts = []; for (let i = 0; i <= 70; i++) { const q = i / 70, a = q * 20 + o, d = r * k * (0.45 + 0.75 * q) * (1 + 0.1 * Math.sin(q * 47)); pts.push(new T.Vector3(Math.cos(a) * d, q * 2.5 + 0.08 * Math.sin(q * 90), Math.sin(a) * d)); }
      const m = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 210, w, 4), new T.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); m.position.copy(p); m.renderOrder = 13; world.add(m); return m; });
    await tween(ms, t => set.forEach((m, k) => { m.rotation.y = -t * (13 + k * 5); m.scale.set(0.5 + 0.75 * ease.out(t), 0.25 + 0.85 * ease.out(t), 0.5 + 0.75 * ease.out(t)); m.material.opacity = 0.95 * (1 - t ** 3); }), ease.lin); set.forEach(drop);
  }
  // A tall column of coloured light with a pool at its foot.
  async function column(p, c, r = 0.8, ms = 700, h = 6) {
    const m = new T.Mesh(new T.CylinderGeometry(r * 1.15, r, h, 20, 1, true), new T.MeshBasicMaterial({ map: tex._fade, color: c, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending })), f = new T.Mesh(new T.PlaneGeometry(r * 5, r * 5), new T.MeshBasicMaterial({ map: tex._dot, color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    m.position.copy(p).setY(h / 2); f.position.copy(p).setY(0.06); f.rotation.x = -Math.PI / 2; m.renderOrder = 13; f.renderOrder = 3; world.add(m, f);
    if (!calm) for (let k = 0; k < 12; k++) wait(k * ms / 20).then(() => { const a = Math.random() * 6.3; bit('dot', p.clone().add(new T.Vector3(Math.cos(a) * r, 0.1, Math.sin(a) * r)), { c: k % 3 ? c : '#fff', add: 1, s: 0.2, e: 0.03, life: 620, v: new T.Vector3(0, 3 + Math.random() * 3, 0) }); });
    await tween(ms, t => { const k = Math.min(1, t * 7); m.scale.set(k * (1 - t * 0.55), 1, k * (1 - t * 0.55)); m.material.opacity = 0.85 * (1 - t ** 2); f.material.opacity = 1 - t ** 2; f.scale.setScalar(0.4 + 0.6 * k); }, ease.lin); drop(m); drop(f);
  }
  // The whole room goes white for an instant. One soft flash, never a strobe.
  function whiteout(o = 0.8, ms = 420) { if (calm) return; const d = document.createElement('div'); d.className = 'white'; d.style.opacity = o; over.append(d); tween(ms, t => { d.style.opacity = o * (1 - t) ** 2; }, ease.lin).then(() => d.remove()); }
  // A straight bar of light between two points; `r` is its thickness.
  function rod(a, b, c, r) { const d = b.clone().sub(a), m = new T.Mesh(new T.CylinderGeometry(r, r, d.length() || 0.01, 6, 1, true), new T.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); m.renderOrder = 13; world.add(m); return m; }
  const drop = m => { world.remove(m); m.geometry.dispose(); m.material.dispose(); };
  async function beam(a, b, c, ms = 700) { const m = [rod(a, b, '#ffffff', 0.05), rod(a, b, c, 0.15)]; const L = a.distanceTo(b), pts = []; for (let i = 0; i <= 60; i++) { const k = i / 60; pts.push(new T.Vector3(Math.cos(k * L * 3.4) * 0.34 * Math.sin(k * Math.PI) ** 0.5, (k - 0.5) * L, Math.sin(k * L * 3.4) * 0.34 * Math.sin(k * Math.PI) ** 0.5)); }
    const coil = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts), 90, 0.03, 4), new T.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); coil.position.copy(m[0].position); coil.quaternion.copy(m[0].quaternion); coil.renderOrder = 13; world.add(coil); m.push(coil); let was = 0;
    await tween(ms, t => { coil.rotateY((t - was) * 12); was = t; coil.scale.x = coil.scale.z = 1 + t * 1.5; coil.material.opacity = (1 - t) ** 1.5; m[0].material.opacity = 1 - t; m[1].material.opacity = 0.75 * (1 - t); m[1].scale.x = m[1].scale.z = 1 + 1.6 * (1 - t) ** 6; }, ease.lin); m.forEach(drop); }
  async function bolt(a, b, c) {
    for (let k = 0; k < 4; k++) { const m = [], n = 6; let p = a; for (let i = 1; i <= n; i++) { const q = a.clone().lerp(b, i / n); if (i < n) q.add(new T.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5)); m.push(rod(p, q, '#ffffff', 0.05), rod(p, q, c, 0.13)); p = q; } await wait(60); m.forEach(drop); }
  }
  // Holds the whole scene still for a moment, so a blow has weight.
  const stop = ms => { if (!calm) still = ms; };

  // ---------- event playback ----------
  // What a close hit looks like: claws, a bite, a splash, or a slam that cracks the floor.
  const HIT = { ted: ['slash', '#fff4da'], snip: ['slash', '#ffffff'], doll: ['slash', '#ffffff'], needle: ['slash', '#ff5a6a'], sock: ['jaw', '#fff'], rat: ['jaw', '#fff'], bed: ['jaw', '#fff'], hoover: ['jaw', '#fff'], sprout: ['jaw', '#fff'], bin: ['jaw', '#fff'], manor: ['jaw', '#fff'], crumb: ['splat', '#8bd450'], tub: ['splat', '#7fe0e6'], prickle: ['splat', '#6fbb55'], sheet: ['splat', '#bcd0ff'], piano: ['slam', '#fff'], molar: ['slam', '#fff'], chill: ['slam', '#c9f6ff'], ticktock: ['slam', '#ffd890'], dust: ['splat', '#c9c4d4'], fish: ['jaw', '#fff'], coat: ['slash', '#fff4da'], snow: ['slam', '#ffffff'], washer: ['splat', '#dff6ff'] };
  function strike(k, b, dir) {
    const [kind, c] = HIT[k] || ['slam', '#fff'], up = b.clone().setY(1.25);
    if (kind === 'slash') sprite('slash', up, 420, (m, t) => { m.scale.set(3.4, 3.4 * Math.min(1, t * 7), 1); m.material.opacity = 1 - t ** 3; m.material.rotation = dir.x < 0 ? 1.2 : 0; }, c, false);
    else if (kind === 'jaw') for (const s of [1, -1]) sprite('jaw', up, 420, (m, t) => { const o = 1.25 - 1.0 * ease.out(Math.min(1, t * 5)); m.material.rotation = s > 0 ? 0 : Math.PI; m.scale.set(2.7, 1.35, 1); m.position.copy(up).addScaledVector(new T.Vector3(0, 1, 0), s * (o + 0.25)); m.material.opacity = 1 - t ** 4; }, c, false);
    else if (kind === 'splat') { sprite('splat', up, 520, (m, t) => { m.scale.setScalar(3.4 * ease.out(Math.min(1, t * 4))); m.material.opacity = 0.95 * (1 - t ** 3); }, c, false); burst(up, 14, 'dot', c, { sp: 4, up: 5, s: 0.4, g: 9 }); }
    else { dust(b.clone().setY(0), 14, 4.4); ring(b.clone().setY(0.3), 6, '#fff', 420); scratch(b.clone().setY(0.3), 4, '#fff', 520); shake = Math.max(shake, 0.55); }
  }
  // Ranged attacks: colour, height of the arc, and how it travels.
  const SHOT = { peeper: ['#ff3b2a', 0, 'beam'], jack: ['#2a2430', 3.2], waxy: ['#ffa02e', 0.8], chill: ['#a7efff', 0.5], pins: ['#ff9ad0', 0.35], web: ['#ffffff', 0.9], ringer: ['#5ff0d0', 0, 'beam'], plug: ['#ffe45c', 0, 'bolt'], cuckoo: ['#ffd23f', 0.15], toast: ['#ff7a1c', 1.3], kettle: ['#ffffff', 0, 'jet'], tv: ['#7fe8dc', 0, 'beam'], hat: ['#e07aff', 1] };
  const face = (v, to) => { const r = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), d = to.clone().sub(v.g.position).dot(r); if (Math.abs(d) > 0.2) v.dir = Math.sign(d); };
  const mid = v => v.g.position.clone().setY(v.size * 0.55 + v.lift);
  let blow = null; // direction of the last attack, for knockback
  const setMood = h => { h.power = 0.3 + 0.7 * h.hp / E.HEART; h.mood = h.hp > 660 ? 0 : h.hp > 330 ? 1 : 2; h.shape(h.mood); };
  // Somebody was scared off: the other side's shard flares up.
  const gloat = p => { const h = hearts[p]; if (!h.act) { h.act = 14; h.till = clock + 1.1; } };
  const PLAY = {
    async summon(e) {
      const v = addUnit(e.u), un = v.body.userData.un, p = v.g.position, c = TEAM[e.u.p], hot = e.u.p ? '#ffb347' : '#59d8ff';
      un.uE.value = 1; v.act = 'fall'; un.uEC.value.set(hot); v.lb.visible = v.ring.visible = false; focus(p, 1.4);
      if (e.hatch) { dust(p, 10); blast(mid(v), 2.4, '#ffe9b0'); Sfx.play('summon'); await tween(420, t => { v.sx = v.sy = t; v.hop = (1 - t) * 1.2; un.uE.value = 1 - t; }, ease.back); }
      else {
        // An x-ray of the creature tumbles out of the light, slams flat, then fills with colour.
        mood(MOOD.summon[e.u.p], [v]); Sfx.play('charge'); for (const b of beams) if (b.at === e.u.at) b.kick = 1.6;
        glow(mid(v).setY(2.2), 5, c, 620); column(p, hot, 0.85, 760, 7); v.sx = v.sy = 0.2;
        await tween(430, t => { v.sx = v.sy = 0.2 + 0.8 * ease.out(t); v.hop = 1.3; v.spin = (1 - t) * 7; v.tilt = 0.5 * (1 - t); if (!calm && Math.random() < 0.6) bit('dot', p.clone().add(new T.Vector3(Math.random() - 0.5, 1 + Math.random() * 2, 0)), { c: hot, add: 1, s: 0.22, life: 500, v: new T.Vector3(0, 1.6, 0) }); }, ease.lin);
        v.spin = v.tilt = 0;
        await tween(130, t => { v.hop = 1.3 * (1 - t) + 0.5 * Math.sin(t * Math.PI); v.sy = 1 + 0.35 * t; v.sx = 1 - 0.2 * t; }, ease.in);
        Sfx.play('slam'); shake = 0.25 + E.CREATURES[e.u.k].cost * 0.03; ring(p.clone().setY(0.3), 4.6, hot); dust(p, 12, 3.4); scraps(p.clone().setY(0.2), 10, [hot, '#fff']); v.hop = 0; v.sy = 0.16; v.sx = 1.5; v.act = 'hit'; stop(50); mood();
        await tween(330, t => { v.sy = 0.16 + 0.84 * t; v.sx = 1.5 - 0.5 * t; un.uE.value = Math.min(1, 1.1 - t); }, ease.back);
      }
      v.sx = v.sy = 1; v.hop = 0; v.act = ''; un.uE.value = 0; v.lb.visible = v.ring.visible = true; await wait(90);
    },
    async move(e) {
      const v = units.get(e.id), n = e.path.length - 1; if (v.lift) { dust(v.g.position, 9); Sfx.play('throw'); }
      let puff = 0;
      for (let k = 1; k <= n; k++) {
        const a = pos(e.path[k - 1]), b = pos(e.path[k]); face(v, b); focus(b, 1.25); if (!v.lift) Sfx.play('step');
        await tween(v.lift ? 165 : 205, t => {
          const all = (k - 1 + t) / n, w = Math.min(1, all * 5, (1 - all) * 5 + 0.15), s = Math.abs(Math.sin(t * Math.PI * 2)); v.g.position.lerpVectors(a, b, t); v.walk = v.lift ? 0 : w; v.step = (k - 1 + t) * 6.283; v.lean = (v.lift ? 0.32 : 0.25) * w; v.tilt = v.lift ? 0 : 0.07 * Math.sin((k - 1 + t) * 6.283) * w;
          v.hop = (v.lift ? 0.45 * Math.sin(all * Math.PI) : 0.17 * s * w); v.sy = 1 + 0.13 * (s - 0.5) * w; v.sx = 1 - 0.1 * (s - 0.5) * w;
          if (!v.lift && !calm && clock > puff) { puff = clock + 0.05 / api.speed; bit('puff', v.g.position.clone().add(new T.Vector3((Math.random() - 0.5) * 0.4, 0.12, 0.1)), { s: 0.24 + Math.random() * 0.22, e: 0.03, life: 420, o: 0.95, v: new T.Vector3(0, 0.5, 0) }); }
        }, ease.lin);
      }
      v.sx = v.sy = 1; v.hop = v.walk = v.tilt = 0; v.u.at = e.path[n]; const l = v.lean; tween(220, t => (v.lean = l * (1 - t) - 0.12 * Math.sin(t * Math.PI)), ease.lin).then(() => (v.lean = 0)); if (!v.lift) dust(v.g.position, 6, 1.4);
    },
    async attack(e) {
      const v = units.get(e.id), to = pos(e.to), from = v.g.position.clone(), dir = to.clone().sub(from), d = dir.length(), un = v.body.userData.un; dir.normalize(); face(v, to); blow = dir.clone();
      const far = d > 2 && SHOT[e.k], b = to.clone().setY(1.1), a = mid(v), foe = [...units.values(), ...hearts].find(o => (o.u ? o.u.at : o.at) === e.to), c = far ? (e.k === 'jack' ? '#ff9a3c' : far[0]) : '#ffb04a';
      // Wind up: lean away, gather sparks, glow, while the room turns red.
      focus(from.clone().lerp(to, 0.55), 1.45); Sfx.play('charge'); glow(a, 3.6, c, 380); let n = 0; v.act = 'wind';
      await tween(300, t => { v.off.copy(dir).multiplyScalar(-0.35 * t); v.lean = -0.24 * t; v.sx = 1 + 0.12 * t; v.sy = 1 - 0.15 * t; v.off.y = 0; un.uF.value = 0.35 * t; un.uC.value.set(c); if (!calm && n++ % 2) { const q = Math.random() * 6.3, r = 1.3; bit('dot', a.clone().add(new T.Vector3(Math.cos(q) * r, Math.sin(q) * r, 0)), { c, add: 1, s: 0.3, e: 0.1, life: 200, v: new T.Vector3(-Math.cos(q) * r * 4.5, -Math.sin(q) * r * 4.5, 0) }); } });
      mood(MOOD.rage); un.uF.value = 0; v.act = 'hit'; wait(420).then(() => v.act === 'hit' && (v.act = ''));
      if (far) {
        const kind = far[2], s0 = a.clone().addScaledVector(dir, 0.6); blast(s0, 1.9, c, 180); ring(s0, 2.6, c); Sfx.play(kind ? 'zap' : 'throw');
        tween(260, t => { v.off.copy(dir).multiplyScalar(-0.35 - 0.3 * Math.sin(t * Math.PI) + 0.35 * t); v.lean = -0.24 * (1 - t); v.sx = v.sy = 1 + 0.34 * Math.sin(Math.min(1, t * 1.15) * Math.PI); un.uC.value.set('#fff6c8'); un.uF.value = 0.6 * (1 - t); }).then(() => { v.off.set(0, 0, 0); v.sx = v.sy = 1; un.uF.value = 0; });
        if (kind === 'beam') { beam(s0, b, c, 760); for (let k = 1; k < 4; k++) ring(s0.clone().lerp(b, k / 4), 1.3, c, 260 + k * 90); await wait(70); }
        else if (kind === 'bolt') await bolt(s0, b, c);
        else if (kind === 'jet') { const end = b.clone().addScaledVector(dir, 1.9); for (let k = 0; k < 22; k++) wait(k * 9).then(() => bit('puff', s0.clone(), { s: 0.3, e: 1, life: 330, o: 0.85, v: end.clone().sub(s0).multiplyScalar(3).add(new T.Vector3((Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2)) })); await wait(190); }
        else {
          const s = bit('dot', s0, { c: far[0], s: 0.95, e: 0.95, life: 9e9, add: e.k !== 'jack' }); s.userData.held = true; let m = 0;
          await tween(120 + d * 50, t => { s.position.lerpVectors(s0, b, t); s.position.y += far[1] * Math.sin(t * Math.PI); if (m++ % 2) bit(e.k === 'pins' || e.k === 'web' ? 'scr' : 'puff', s.position, { c: e.k === 'jack' ? '#fff' : c, s: 0.42, e: 0.05, life: 300, o: 0.8 }); }, ease.lin); s.userData.held = false; s.userData.t = 9e9;
          if (e.k === 'jack') { burst(b, 18, 'puff', ['#ffcf4a', '#ff7a1c', '#fff'], { sp: 5, s: 0.6 }); shake = 0.4; Sfx.play('boom'); }
        }
      } else {
        await tween(85, t => { v.off.copy(dir).multiplyScalar(-0.35 + (d > 2 ? 1.9 : 1.35) * t); v.lean = -0.24 + 0.6 * t; v.sx = 1.12 + 0.3 * t; v.sy = 0.85 + 0.55 * t; un.uC.value.set('#fff6c8'); un.uF.value = 0.75 * t; }, ease.in);
        const s = v.off.clone(); wait(110).then(() => tween(270, t => { v.off.copy(s).multiplyScalar(1 - t); v.lean = 0.36 * (1 - t); v.sx = 1 + 0.42 * (1 - t); v.sy = 1 + 0.4 * (1 - t); un.uF.value = 0.75 * (1 - t) ** 3; })).then(() => v.off.set(0, 0, 0));
      }
      // Impact: white-hot blast, sparks fan out along the blow, everything holds for a beat.
      Sfx.play('hit'); if (foe) { foe.body.userData.un.uC.value.set('#fff8d0'); foe.body.userData.un.uF.value = 1; }
      blast(b, 3.7, '#fff', 200); blast(b, 5, '#ffb52e', 380); ring(b, 5, '#ffd890'); shake = Math.max(shake, 0.4);
      for (let k = 0; k < (calm ? 4 : 16); k++) { const q = (Math.random() - 0.5) * 1.5, r = 4 + Math.random() * 5; bit('dot', b, { c: k % 3 ? '#ffb52e' : '#fff', add: 1, s: 0.34, e: 0.04, life: 350 + Math.random() * 450, g: 7, v: new T.Vector3(dir.x * r * Math.cos(q) - dir.z * r * Math.sin(q), 1 + Math.random() * 4, dir.z * r * Math.cos(q) + dir.x * r * Math.sin(q)) }); }
      if (!far) strike(e.k, b, dir); whirl(b.clone().setY(0), far ? c : '#ff8a2a', foe && foe.u ? 0.75 + foe.size * 0.18 : 1.4); scraps(b, 14, ['#fff6e0', '#d8c8dc', c], dir); stop(80); await wait(40);
    },
    async again(e) { const v = units.get(e.id), b = pos(e.to).setY(1.1), a = mid(v); v.act = 'wind'; mood(MOOD.rage); await wait(120); v.act = 'hit'; beam(a, b, '#ffd23f', 300); blast(b, 4, '#ffd23f', 300); ring(b, 4); shake = 0.3; Sfx.play('hit'); stop(50); await wait(60); v.act = ''; },
    async miss(e) { const v = units.get(e.id); say(headOf(v), 'Missed', 'ice'); Sfx.play('throw'); const un = v.body.userData.un; un.uEC.value.set('#9fc4ff'); un.uF.value = 0; await tween(420, t => { un.uE.value = Math.sin(t * Math.PI); v.lean = 0.3 * Math.sin(t * 9) * (1 - t); v.hop = 0.35 * Math.sin(t * Math.PI); }, ease.lin); un.uE.value = v.lean = v.hop = 0; mood(); },
    async grow(e) { const v = units.get(e.id); if (e.n < 0) { v.act = 'ouch'; say(headOf(v), '\u2212' + -e.n + ' attack', 'ice'); Sfx.play('no'); scratch(mid(v), 3, '#7fe8dc'); await tween(320, t => { v.sy = 1 - 0.2 * Math.sin(t * Math.PI); }, ease.lin); v.act = ''; v.sy = 1; return; } say(headOf(v), '+' + e.n + ' attack', 'heal'); glow(mid(v), 3.6, '#8fd05a'); column(v.g.position.clone(), '#ffb03a'); ring(v.g.position.clone().setY(0.3), 3, '#8fd05a'); Sfx.play('heal'); v.act = 'hit'; await tween(420, t => { const q = Math.sin(t * Math.PI); v.sy = 1 + 0.42 * q; v.sx = 1 + 0.28 * q; v.lean = 0.07 * Math.sin(t * 40) * q; }, ease.lin); v.lean = 0; v.act = ''; v.sx = v.sy = 1; },
    async rise(e) {
      const v = units.get(e.id), un = v.body.userData.un, p = v.g.position; v.act = 'fall'; un.uF.value = 0; Sfx.play('die'); focus(p, 1.4); mood(MOOD.dark, [v]); await tween(260, t => { v.sy = 1 - 0.86 * t; v.sx = 1 + 0.5 * t; }, ease.in); dust(p, 8); await wait(260); Sfx.play('charge'); glow(mid(v), 5, '#7dffb0', 700); ring(p.clone().setY(0.3), 4, '#7dffb0');
      v.u.hp = e.hp; v.u.poison = 0; paint(v); say(headOf(v), 'Not quite gone', 'heal'); un.uEC.value.set('#7dffb0'); v.act = 'show'; await tween(460, t => { v.sy = 0.14 + 0.86 * t; v.sx = 1.5 - 0.5 * t; v.hop = 0.5 * Math.sin(Math.min(1, t) * Math.PI); un.uE.value = Math.max(0, 1 - t); }, ease.back); v.sx = v.sy = 1; v.hop = un.uE.value = 0; v.act = ''; mood();
    },
    async swap(e) {
      const v = units.get(e.id), w = units.get(e.id2), a = v.g.position.clone(), b = w.g.position.clone(); Sfx.play('summon'); for (const p of [a, b]) { blast(p.clone().setY(1), 3, '#e07aff'); burst(p.clone().setY(0.8), 12, 'star', ['#e07aff', '#fff', '#ffd23f'], { sp: 3, up: 4, add: 1 }); }
      await tween(420, t => { v.g.position.lerpVectors(a, b, t); w.g.position.lerpVectors(b, a, t); v.hop = 1.6 * Math.sin(t * Math.PI); w.hop = 0.7 * Math.sin(t * Math.PI); v.spin = t * 6.283; w.spin = -t * 6.283; }, ease.io); v.hop = w.hop = v.spin = w.spin = 0; v.u.at = e.to; w.u.at = e.to2; dust(a, 7); dust(b, 7);
    },
    async storm(e) {
      const v = units.get(e.id), p = v.g.position; v.act = 'show'; focus(p, 1.15); mood('#7fa4e8'); Sfx.play('freeze'); ring(p.clone().setY(0.6), 9, '#dff4ff', 620); for (let k = 0; k < (calm ? 8 : 46); k++) { const q = Math.random() * 6.3, r = 0.6 + Math.random() * 3.2; bit(k % 3 ? 'dot' : 'star', p.clone().add(new T.Vector3(Math.cos(q) * r, 0.4 + Math.random() * 2, Math.sin(q) * r)), { c: '#fff', s: 0.22, e: 0.08, life: 750, v: new T.Vector3(-Math.sin(q) * 6, 0.3, Math.cos(q) * 6) }); }
      await wait(380); v.act = ''; mood();
    },
    async arc(e) { mood(MOOD.rage); const b = pos(e.to).setY(1.1); await bolt(pos(e.from).setY(1.1), b, '#ffe45c'); blast(b, 3, '#ffe45c'); Sfx.play('zap'); },
    async hurt(e) {
      const v = units.get(e.id), un = v.body.userData.un, fire = e.why === 'burn', bad = e.why === 'poison', c = bad ? '#8bd450' : fire ? '#ff8a1f' : '#ff3524'; v.act = 'ouch'; wait(430).then(() => v.act === 'ouch' && (v.act = '')); v.u.hp = e.hp; paint(v); if (e.why) focus(v.g.position, 1.3);
      say(headOf(v), '\u2212' + e.n, (bad ? 'green' : 'red') + (e.n >= 300 ? ' loud' : ''));
      un.uC.value.set(bad ? '#9be35a' : '#fff3c0'); const hot = new T.Color(c); tween(620, t => { un.uF.value = (1 - t) * 0.95; un.uC.value.lerp(hot, 0.16); }, ease.lin).then(() => (un.uF.value = 0));
      glow(mid(v), 4, c, 620); burst(mid(v), 8, 'dot', bad ? '#8bd450' : ['#ff5a3c', '#ffb52e'], { sp: 2, up: 4, s: 0.26, g: -0.5, add: 1 }); scratch(mid(v), 2.9);
      if (bad) shake = Math.max(shake, 0.1); if (e.why) Sfx.play(bad ? 'poison' : 'hit'); if (e.why === 'mirror') blast(mid(v), 3, '#bff0ff');
      const k = e.why || !blow ? new T.Vector3(v.dir * -0.2, 0, 0) : blow.clone().multiplyScalar(0.55 + Math.min(0.35, e.n / 1000)), s = Math.sign(k.dot(new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))) || 1) * v.dir;
      tween(430, t => { const q = Math.sin(Math.min(1, t * 1.1) * Math.PI) * (1 - t * 0.4); v.off.copy(k).multiplyScalar(q); v.lean = -s * -0.38 * q + 0.1 * Math.sin(t * 20) * (1 - t); }, ease.lin).then(() => { v.off.set(0, 0, 0); v.lean = 0; });
      await wait(e.why ? 260 : 330); mood();
    },
    async die(e) {
      const v = units.get(e.id), p = v.g.position.clone(), un = v.body.userData.un; focus(p, 1.4); shake = e.boom ? 0.6 : 0.2; Sfx.play(e.boom ? 'boom' : 'die'); v.lb.visible = v.ring.visible = false; whiteout(e.boom ? 0.85 : 0.45); scraps(mid(v), 22, ['#fff6e0', '#b9c4d8', TEAM[v.u.p]]);
      if (e.boom) { blast(mid(v), 7, '#ffb52e', 420); ring(mid(v), 7, '#ff7a1c', 420); burst(p.clone().setY(0.8), 26, 'puff', ['#ffcf4a', '#ff5a1c', '#fff'], { sp: 6, s: 0.75 }); }
      // The scare leaves the body: a pale outline stretches up and is gone.
      v.act = 'fall'; un.uE.value = 1; un.uEC.value.set('#b9c4d8'); scratch(mid(v), 3.2, '#fff', 520);
      await tween(230, t => { v.sx = 1 - 0.75 * t; v.sy = 1 + 0.9 * t; v.hop = 0.8 * t; }, ease.in); removeUnit(v);
      for (let k = 0; k < (calm ? 4 : 14); k++) { const q = Math.random() * 6.3; bit('puff', p.clone().add(new T.Vector3(Math.cos(q) * 0.5, 0.3 + Math.random() * 0.8, Math.sin(q) * 0.4)), { c: k % 2 ? '#8f929c' : '#e8e8ee', v: new T.Vector3(Math.cos(q) * 1.5, 0.8, Math.sin(q) * 1.2), s: 0.85, e: 0.1, life: 650 + Math.random() * 350, o: 0.9 }); }
      if (!calm) for (let k = 0; k < 9; k++) wait(60 + k * 45).then(() => bit('puff', p.clone().add(new T.Vector3((k % 3 - 1) * 0.5, 0.15, 0.25)), { c: k % 2 ? '#77798a' : '#a9abb8', s: 0.5, e: 1.25, o: 0.7, life: 900, v: new T.Vector3((k % 3 - 1) * 0.5, 0.75, 0) }));
      const g = cutout('_grave', 1.25); g.rotation.y = yaw; g.position.copy(p); world.add(g);
      tween(260, t => { g.scale.set(1.3 - 0.3 * t, t, 1); g.position.y = 0.5 * Math.sin(t * Math.PI); }, ease.back).then(() => wait(560)).then(() => tween(320, t => { g.position.y = 3.2 * t; g.scale.set(1 - t, 1 + t, 1); }, ease.in)).then(() => { world.remove(g); g.geometry.dispose(); g.material.dispose(); });
      await wait(300);
    },
    async heart(e) {
      const h = hearts[e.p], q = h.g.position.clone().setY(1.4), c = e.p ? '#ff8a1c' : '#4fb0ff', un = h.body.userData.un; focus(q, 1.6); mood(MOOD.dark, [h], true); h.hp = e.hp; h.act = 12; h.till = 0; h.lb.userData.draw(e.hp, E.HEART, e.p); h.lb.visible = false;
      Sfx.play('glass'); shake = 0.55; un.uC.value.set('#fff6b0'); const pillar = rod(q.clone().setY(0), q.clone().setY(9), c, 0.22); column(q.clone().setY(0), c, 0.95, 1000, 8); whirl(q.clone().setY(0), c, 1.15, 800); for (let k = 0; k < (calm ? 4 : 16); k++) { const a = Math.random() * 6.3, d = 2 + Math.random() * 4; bit('chip', q, { c: k % 3 ? TEAM[e.p] : '#fff', s: 0.3 + Math.random() * 0.4, e: 0.2, g: 12, w: (Math.random() - 0.5) * 22, life: 900 + Math.random() * 500, v: new T.Vector3(Math.cos(a) * d, 3 + Math.random() * 5, Math.sin(a) * d) }); } whiteout(e.hp ? 0.5 : 0.9); glow(q, 7, c, 900); blast(q, 4, '#fff', 260); stop(70);
      say(h.g.position.clone().setY(3), "\u2212" + e.n, "red huge"); burst(q, 26, 'dot', ['#fff', c, '#ff3a2a'], { sp: 5, up: 7, s: 0.5, g: 9 }); burst(q, 8, 'star', '#fff', { sp: 4.5, s: 0.4 });
      await tween(620, t => { const k = 1 + 0.75 * (t < 0.12 ? t / 0.12 : (1 - t) / 0.88); h.big = 1 + (k - 1) * 0.6; const j = Math.sin(t * 21) * (1 - t) ** 1.6; h.sx = 1 + 0.3 * j; h.sy = 1 - 0.2 * j; h.dark = t < 0.75 && Math.random() < 0.4 ? 0.35 : 0; h.tilt = 0.13 * Math.sin(t * 26) * (1 - t); un.uF.value = Math.max(0, 0.9 - t * 2.6); pillar.material.opacity = (1 - t) * 0.8; pillar.scale.x = pillar.scale.z = 1 - t * 0.7; }, ease.lin);
      drop(pillar); h.big = h.sx = h.sy = 1; h.dark = 0; setMood(h); h.tilt = 0; h.act = e.hp ? 0 : 13; un.uF.value = 0; h.lb.visible = true;
      if (!e.hp) {
        Sfx.play('charge'); await tween(620, t => { h.big = 1 + 0.35 * t; h.sx = 1 + 0.07 * Math.sin(t * 70); un.uF.value = t * 0.8; }, ease.in);
        Sfx.play('boom'); blast(q, 11, '#fff', 520); blast(q, 13, c, 800); ring(q, 14, '#fff', 700); burst(q, 40, 'chip', [TEAM[e.p], '#fff', TEAM[e.p]], { sp: 9, up: 9, s: 0.8, g: 10 }); burst(q, 26, 'star', ['#fff', TEAM[e.p], '#ff4a3a'], { sp: 8, up: 7, s: 0.6 }); shake = 1; h.g.visible = false; stop(120); await wait(1000);
      } else await wait(140);
      mood();
    },
    async heal(e) { const v = units.get(e.id); v.u.hp = e.hp; paint(v); say(headOf(v), '+' + e.n, 'heal'); Sfx.play('heal'); glow(mid(v), 4, '#6dffa0', 600); column(v.g.position.clone(), '#6dffa0'); ring(v.g.position.clone().setY(0.4), 3, '#8dffa8'); burst(v.g.position.clone().setY(0.6), 10, 'star', '#8dffa8', { add: 1, sp: 1.2, up: 4, g: -1 }); tween(320, t => { v.sy = 1 + 0.16 * Math.sin(t * Math.PI); v.sx = 1 - 0.08 * Math.sin(t * Math.PI); }, ease.lin); await wait(260); },
    async status(e) {
      const v = units.get(e.id), [word, cls, c, n] = { frozen: ['Frozen', 'ice', '#c9f6ff', 1], snared: ['Snared', 'ice', '#ffffff', 1], poison: ['Poisoned', 'green', '#8bd450', 3], burn: ['On fire', 'red', '#ff8a1f', 3] }[e.s]; v.u[e.s === 'burn' ? 'poison' : e.s] = n; v.u.burn = e.s === 'burn'; Sfx.play(e.s === 'poison' || e.s === 'burn' ? 'poison' : 'freeze'); say(headOf(v), word, cls);
      column(v.g.position.clone(), c, 0.8, 760); ring(mid(v), 3.4, c); if (e.s === 'snared') { scratch(mid(v), 3, '#fff', 700); scratch(v.g.position.clone().setY(0.4), 2.6, '#fff', 700); } else burst(mid(v), 14, 'star', c, { sp: 2.4, add: 1 }); paint(v); await wait(200);
    },
    async thaw(e) { const v = units.get(e.id); if (v) { v.u.frozen = v.u.snared = 0; paint(v); } },
    async shove(e) { const v = units.get(e.id), a = v.g.position.clone(), b = pos(e.to); v.u.at = e.to; if (e.pull && blow) beam(a.clone().setY(1), a.clone().addScaledVector(blow, -3).setY(1), '#5ff0d0', 300); await tween(240, t => { v.g.position.lerpVectors(a, b, t); if (!calm && Math.random() < 0.5) bit('puff', v.g.position.clone().setY(0.12), { s: 0.35, e: 0.04, life: 360 }); }); },
    async lock(e) {
      const p = pos(e.at), o = locks[e.at], lay = -Math.PI / 2;
      if (o) { await tween(130, t => { o.rotation.x = lay + t * Math.PI / 2; o.position.y = 0.025 + 0.5 * t; }, ease.in); world.remove(o); } const m = setLock(e.at, e.p); Sfx.play('lock'); burst(p.clone().setY(0.3), 10, 'star', TEAM[e.p], { add: 1, sp: 3, up: 3 }); ring(p.clone().setY(0.3), 3.6, TEAM[e.p]); glow(p.clone().setY(0.4), 3.6, TEAM[e.p], 460);
      m.material.side = T.DoubleSide; await tween(260, t => { m.rotation.x = lay - (1 - t) * Math.PI / 2; m.position.y = 0.025 + 0.5 * (1 - t); m.scale.setScalar(1 + 0.15 * Math.sin(Math.min(1, t) * Math.PI)); }, ease.out); m.rotation.x = lay; m.position.y = 0.025; }
  };
  function setLock(i, o) { const m = lockDecal(o); m.position.copy(pos(i)).setY(0.025); if (yaw) m.rotation.z = yaw; world.add(m); m.material.color.copy(wash.now); locks[i] = m; return m; }

  // ---------- camera ----------
  const fwd = () => new T.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), right = () => new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  function aim(t, d) { cam.position.set(t.x + Math.sin(yaw) * Math.cos(ELEV) * d, Math.sin(ELEV) * d, t.z + Math.cos(yaw) * Math.cos(ELEV) * d); cam.lookAt(t); cam.updateMatrixWorld(); }
  function resize() {
    W = canvas.clientWidth || 1; H = canvas.clientHeight || 1; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(W, H, false); cam.aspect = W / H; cam.updateProjectionMatrix();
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
  const STEAM = { crumb: '#8bd450', toast: '#9a8f9c', kettle: '#ffffff', waxy: '#ffb347', chill: '#c9f6ff', snow: '#ffffff', tub: '#a9ecff', fish: '#a9ecff', bin: '#8bd450', washer: '#dff6ff', plug: '#ffe45c', tv: '#bfe8e2', dust: '#c9c4d4', sprout: '#8fd05a', hat: '#e0b0ff' };
  async function showOff(v) {
    v.act = 'show'; const m = mid(v), c = STEAM[v.u.k]; if (c) for (let k = 0; k < 7; k++) wait(120 + k * 55).then(() => units.get(v.id) === v && bit('puff', m.clone().add(new T.Vector3(v.dir * 0.35 + Math.sin(k) * 0.12, 0.25, 0.2)), { c, s: 0.16 + k * 0.03, e: 0.46, o: 0.75, life: 850, v: new T.Vector3(v.dir * 0.5 + Math.sin(k * 1.7) * 0.7, 1.3, 0) }));
    await tween(640, t => { if (v.act === 'show') { v.sy = 1 + 0.09 * Math.sin(t * Math.PI); v.sx = 1 - 0.05 * Math.sin(t * Math.PI); } }, ease.lin); if (v.act === 'show') { v.act = ''; v.sx = v.sy = 1; }
  }
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(50, now - last); last = now; if (!map || document.hidden) return; clock += dt / 1000;
    if (still > 0) { still -= dt * api.speed; aimNow(dt); renderer.render(scene, cam); return; }
    for (const w of tweens.slice()) { w.t += dt * api.speed; const k = Math.min(1, w.t / w.ms); w.fn(w.e(k)); if (k === 1) { tweens.splice(tweens.indexOf(w), 1); w.done(); } }
    for (const v of units.values()) {
      const s = calm ? 0 : Math.sin(clock * 2.4 + v.ph), alive = v.u.frozen || calm ? 0 : 1, un = v.body.userData.un;
      // Now and then a creature gets restless.
      if (v.u.burn && v.u.poison && !calm && Math.random() < dt / 90) bit('dot', mid(v).add(new T.Vector3((Math.random() - 0.5) * 0.9, -0.3, 0.1)), { c: Math.random() < 0.5 ? '#ff7a1c' : '#ffd23f', add: 1, s: 0.34, e: 0.02, life: 520, v: new T.Vector3(0, 1.7, 0) });
      if (!calm && (v.u.frozen || v.u.poison && !v.u.burn) && Math.random() < dt / 170) { const q = Math.random() * 6.3, r = v.size * 0.42; bit(v.u.frozen ? 'star' : 'dot', mid(v).add(new T.Vector3(Math.cos(q) * r, (Math.random() - 0.4) * v.size * 0.7, 0.15)), { c: v.u.frozen ? '#e6fbff' : Math.random() < 0.6 ? '#8bd450' : '#d5ff9a', s: v.u.frozen ? 0.05 : 0.2, e: v.u.frozen ? 0.26 : 0.03, life: 700, v: new T.Vector3(0, v.u.frozen ? 0.1 : 0.9, 0) }); }
      let fid = 0; if (alive && !v.walk) { v.fid -= dt / 1000; if (v.fid < 0) { fid = Math.sin(v.fid * -9) * (1 + v.fid); if (v.fid < -1) v.fid = 3 + Math.random() * 6; } }
      v.blink -= dt / 1000; if (v.blink < -0.13) v.blink = Math.random() < 0.2 ? 0.12 : 1.5 + Math.random() * 3.5;
      const f = posed(v, dt); un.uN.value = f >= 0 ? f : !alive ? 0 : v.walk > 0.2 ? level(Math.cos(v.step), [9, 8, 0, 7, 6]) : v.blink < 0 ? 1 : level(Math.sin(clock * (fid ? 9 : 2.6) + v.ph), [2, 3, 0, 4, 5]);
      // Every so often it puts on a little show: rears up, roars and lets off steam.
      if (alive && !v.act && !v.walk && !v.hop && (v.idle -= dt / 1000) < 0) { v.idle = 7 + Math.random() * 11; showOff(v); }
      un.uB.value = v.lean + fid * 0.09; un.uW.value = v.walk; un.uP.value = v.step; un.uS.value = alive; un.uL.value = v.lift ? alive : 0;
      v.body.rotation.y = yaw + v.spin; v.body.rotation.z = v.tilt; v.body.scale.set(v.dir * v.sx * (1 - s * 0.012 * alive), v.sy * (1 + s * 0.028 * alive), 1); v.body.position.set(v.off.x, v.hop + v.lift + (v.lift ? s * 0.09 : 0), v.off.z); v.sh.position.x = v.off.x; v.sh.position.z = v.off.z; un.uX.value = v.dir; castShadow(v.cast, v.dir * v.sx * Math.cos(v.spin), v.sy, v.off, v.hop + v.lift);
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
    for (const s of bits.slice()) { const d = s.userData; d.t += dt; const k = d.t / d.life; if (d.held) continue; if (k >= 1) { world.remove(s); s.material.dispose(); bits.splice(bits.indexOf(s), 1); continue; } d.v.y -= d.g * dt / 1000; s.position.addScaledVector(d.v, dt / 1000); if (s.position.y < 0.05) { s.position.y = 0.05; if (d.w) { d.v.multiplyScalar(0.55); d.v.y = Math.abs(d.v.y); d.w *= 0.5; } } if (d.w) s.material.rotation += d.w * dt / 1000; s.scale.setScalar(Math.max(0.001, d.a + (d.z - d.a) * k)); s.material.opacity = d.o * (1 - k * k); }
    time.value = calm ? 0 : clock; wash.now.lerp(wash.goal, 1 - Math.exp(-dt * api.speed / 65)); wash.k += (wash.deep - wash.k) * (1 - Math.exp(-dt * api.speed / 65)); dim.value.set('#ffffff').lerp(wash.now, wash.k);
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
    const m = masks[name] || (masks[name] = (() => { const c = cv(24, 24), g = c.getContext('2d'); const im = tex[name].image, n = name[0] !== '_'; g.drawImage(im, 0, 0, im.width / (n ? 4 : 1), im.height / (n ? 4 : 1), 0, 0, 24, 24); return g.getImageData(0, 0, 24, 24).data; })());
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

  const LOOK = { go: ['#fffbd6', 0.34], hit: ['#ff2f2a', 0.62], far: ['#ff6a3a', 0.4], spawn: ['#ffffff', 0.5], sel: ['#ffffff', 0.5] };
  const api = {
    speed: 1, onTap: null, TEAM,
    async init(c, o) {
      canvas = c; over = o; renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.outputColorSpace = T.LinearSRGBColorSpace;
      scene = new T.Scene(); cam = new T.PerspectiveCamera(27, 1, 1, 200); world = new T.Group(); scene.add(world); tex._dot = softDot(); tex._puff = puffTex(); tex._star = starTex(); tex._ring = ringTex(); tex._blast = blastTex(); tex._scr = scrTex(); tex._slash = slashTex(); tex._splat = splatTex(); tex._jaw = jawTex(); tex._scrap = scrapTex(); tex._fade = fadeTex(); tex._sigil = sigilTex(); tex._chip = chipTex();
      await Promise.all([loadImg('_grave', Art.grave())]);
      listen(); new ResizeObserver(resize).observe(canvas); requestAnimationFrame(frame);
    },
    inset(v) { inset = v; if (map) resize(); },
    load(s) {
      tweens = []; bits = []; units.clear(); locks = {}; hearts = []; beams = []; tiles = []; pulse = []; zoom = 1; pan.set(0, 0, 0);
      scene.remove(world); world.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(tex).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); world = new T.Group(); scene.add(world);
      // Only the creatures in this match are kept in memory.
      const cast = new Set([...s.P.flatMap(p => [...p.hand, ...p.deck]), ...s.units.map(u => u.k), ...s.P.map(p => p.face), 'moth']); for (const k of Art.keys) if (cast.has(k)) sheet(k); else if (tex[k]) { tex[k].dispose(); delete tex[k]; delete masks[k]; }
      map = s.map; theme = THEMES[map]; scene.background = new T.Color(theme.far); const rnd = rand(map.length * 977 + 5);
      room = [floor(theme, rnd), furnish(theme, rnd)]; world.add(...room); wash.goal.set('#ffffff'); wash.now.set('#ffffff'); wash.deep = wash.k = still = shake = 0; cine.p = null; cine.off.set(0, 0, 0); cine.zoom = 1;
      const hex = new T.CircleGeometry(0.93, 6); hex.rotateZ(Math.PI / 6);
      for (let i = 0; i < E.W * E.H; i++) { const t = E.at(map, i); if (t === ' ') continue; const m = new T.Mesh(hex, new T.MeshBasicMaterial({ transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.copy(pos(i)).setY(0.035); m.visible = false; m.userData.at = i; world.add(m); tiles[i] = m; }
      for (const i in s.locks) setLock(+i, s.locks[i]);
      for (const p of [0, 1]) {
        for (const i of E.holes(map, p)) { const b = mouseHole(p); b.at = i; b.position.copy(pos(i)); world.add(b); beams.push(b); }
        const g = new T.Group(), stone = gem(p, s.P[p].face), { core, av } = stone, lb = label(1.9), glow = new T.Sprite(new T.SpriteMaterial({ map: tex._dot, color: TEAM[p], transparent: true, depthWrite: false, blending: T.AdditiveBlending })), at = E.heartTile(s, p);
        const sigil = new T.Mesh(new T.PlaneGeometry(2.9, 2.9), new T.MeshBasicMaterial({ map: tex._sigil, color: new T.Color(p ? '#ffc48a' : '#a9dcff').lerp(new T.Color('#fff8e8'), 0.35), transparent: true, depthWrite: false })), light = new T.Mesh(new T.PlaneGeometry(4.6, 4), new T.MeshBasicMaterial({ map: tex._dot, color: TEAM[p], transparent: true, depthWrite: false, blending: T.AdditiveBlending })), chips = [0, 1, 2, 3, 4, 5].map(i => { const m = new T.Sprite(new T.SpriteMaterial({ map: tex._chip, color: p ? '#ffb648' : '#74d8ff', transparent: true, alphaTest: 0.3 })); m.scale.set(0.13 + i % 3 * 0.03, 0.21 + i % 3 * 0.05, 1); return m; });
        sigil.rotation.x = light.rotation.x = -Math.PI / 2; sigil.position.y = 0.05; light.position.set(0, 0.045, 0.2);
        glow.scale.setScalar(3.8); glow.position.set(0, 1.3, -0.6); lb.position.y = 3.3; g.add(blob(0.84), light, sigil, glow, core, ...chips, lb); g.position.copy(pos(at)); world.add(g); lb.userData.draw(s.P[p].heart, E.HEART, p); hearts.push({ ...stone, p, at, g, body: av, sigil, light, thread: sigil.material.color.clone(), chips, lb, glow, hp: s.P[p].heart, sx: 1, sy: 1, big: 1, tilt: 0, dark: 0, act: 0, till: 0, tick: 0, turn: p }); setMood(hearts[p]);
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
    light(o) { lit = o || {}; pulse = []; for (const m of tiles) if (m) { const k = LOOK[lit[m.userData.at]]; m.visible = !!k; if (k) { m.material.color.set(k[0]); m.material.opacity = m.userData.o = k[1]; if (lit[m.userData.at] !== 'go') pulse.push(m); } } for (const b of beams) b.hot = lit[b.at] === 'spawn'; },
    look(i) { if (zoom > 1.05 && i >= 0) { const a = pan.clone(), b = pos(i).sub(fit.t).multiplyScalar(0.8); tween(260, t => { pan.lerpVectors(a, b, t); clampPan(); }); } },
    stop() { map = null; tweens = []; pops = []; },
    base: p => hearts[p].at, gloat,
    where: (i, up = 0) => screen(pos(i).setY(up)), wait
  };
  window.Scene = api;
})();
