// The 3D table: painted floor, furniture, cut-out creatures, camera, and the
// animation for every engine event. Knows nothing about whose turn it is.
(function () {
  'use strict';
  const T = THREE, E = Engine, S3 = Math.sqrt(3);
  T.ColorManagement.enabled = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TEAM = ['#2f8dff', '#ff7a1c'];
  const THEMES = {
    attic: { lit: '#c3d573', mid: '#7d9a3c', dark: '#1d3a1d', hi: '#a9b548', lo: '#28361a', far: '#0d2113', sun: '#f7ee9a', plank: 1 },
    boiler: { lit: '#f3b267', mid: '#b5563a', dark: '#431a26', hi: '#d9773f', lo: '#431726', far: '#1c0a14', sun: '#ffdf8f', plank: 0 },
    bath: { lit: '#b9e3d2', mid: '#5b9fa6', dark: '#1b3d58', hi: '#7dbcc0', lo: '#1f3a5c', far: '#0a1a2b', sun: '#f3ffe6', plank: 0 }
  };
  const pos = i => { const c = i % E.W, r = (i / E.W) | 0; return new T.Vector3(S3 * (c + (r & 1) * 0.5 - 5), 0, 1.5 * (r - 3)); };
  const ELEV = 0.88, TALL = 1 / Math.cos(ELEV) * 0.94; // stretch upright cut-outs to undo the camera's tilt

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
  // A creature's eight poses on one sheet. The canvas is there at once and the picture lands a moment later.
  const SHEET = 1.179; // the sheet leaves this much more room around a creature than its card picture
  function sheet(k) {
    if (tex[k]) return; const c = cv(1280, 640), t = tex[k] = texture(c), im = new Image();
    im.onload = () => { c.getContext('2d').drawImage(im, 0, 0, 1280, 640); t.needsUpdate = true; delete masks[k]; }; im.src = Art.sheet(k);
  }
  function softDot() { const c = cv(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return texture(c); }
  function puffTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y, r] of [[24, 34, 17], [40, 30, 17], [33, 44, 15]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } return texture(c); }
  function starTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i & 1 ? 9 : 31; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); return texture(c); }

  function slashTex() { const c = cv(256, 256), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y] of [[-46, 8], [0, 0], [46, 12]]) { g.beginPath(); g.moveTo(168 + x, 14 + y); g.quadraticCurveTo(136 + x, 120, 74 + x, 236 + y); g.quadraticCurveTo(112 + x, 116, 168 + x, 14 + y); g.fill(); g.beginPath(); g.moveTo(168 + x, 14 + y); g.quadraticCurveTo(164 + x, 130, 74 + x, 236 + y); g.quadraticCurveTo(128 + x, 126, 168 + x, 14 + y); g.fill(); } return texture(c); }
  function splatTex() { const c = cv(256, 256), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 128, 54, 0, 7); g.fill(); for (let i = 0; i < 13; i++) { const a = i / 13 * 6.283, d = 74 + i * 47 % 42, w = 9 + i * 31 % 10; g.lineWidth = w; g.strokeStyle = '#fff'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); g.stroke(); g.beginPath(); g.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, w * 0.95, 0, 7); g.fill(); } return texture(c); }
  function jawTex() { const c = cv(256, 128), g = c.getContext('2d'); g.fillStyle = '#fff'; g.strokeStyle = '#15100f'; g.lineWidth = 7; g.lineJoin = 'round'; g.beginPath(); g.moveTo(8, 8); g.quadraticCurveTo(128, 44, 248, 8); for (let i = 0; i < 6; i++) { g.lineTo(228 - i * 40, 60 + (i % 5 ? 52 : 34)); g.lineTo(208 - i * 40, 34); } g.closePath(); g.fill(); g.stroke(); return texture(c); }
  function ringTex() { const c = cv(128, 128), g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineWidth = 9; g.beginPath(); g.arc(64, 64, 52, 0.3, 4.4); g.stroke(); g.lineWidth = 5; g.beginPath(); g.arc(64, 64, 54, 4.7, 6.3); g.stroke(); g.globalAlpha = 0.25; g.lineWidth = 20; g.beginPath(); g.arc(64, 64, 46, 0, 7); g.stroke(); return texture(c); }
  function blastTex() { const c = cv(256, 256), g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 10, 128, 128, 126); r.addColorStop(0, '#fff'); r.addColorStop(0.5, 'rgba(255,255,255,.95)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.beginPath(); for (let i = 0; i < 34; i++) { const a = i / 34 * 6.283, d = i & 1 ? 52 + (i * 37 % 22) : 84 + (i * 53 % 42); g.lineTo(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); } g.fill(); return texture(c); }
  function scrTex() { const c = cv(256, 256), g = c.getContext('2d'); g.strokeStyle = '#fff'; g.lineJoin = 'miter'; g.lineCap = 'round'; for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.3; g.lineWidth = 3 + k % 3 * 1.5; g.beginPath(); for (let i = 0; i < 6; i++) { const d = 58 + i * 11, b = a + (i % 2 ? 0.17 : -0.12) + i * 0.05; g.lineTo(128 + Math.cos(b) * d, 128 + Math.sin(b) * d); } g.stroke(); } return texture(c); }

  // ---------- painted world ----------
  const GX = 38, GZ = 26, PX = 54;
  function hexPath(g, x, y, r) { g.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } g.closePath(); }
  function floor(th, rnd) {
    const c = cv(GX * PX, GZ * PX), g = c.getContext('2d'); g.scale(PX, PX); g.translate(GX / 2, GZ / 2);
    g.fillStyle = th.far; g.fillRect(-GX / 2, -GZ / 2, GX, GZ);
    // Room outline with a ragged, broken edge.
    g.save(); g.beginPath();
    const edge = []; const ex = 12.4, ez = 7.6;
    for (let x = -ex; x < ex; x += 0.5) edge.push([x, -ez + (rnd() - 0.5) * 0.9]);
    for (let z = -ez; z < ez; z += 0.5) edge.push([ex + (rnd() - 0.5) * 1.3, z]);
    for (let x = ex; x > -ex; x -= 0.5) edge.push([x, ez + (rnd() - 0.5) * 0.9]);
    for (let z = ez; z > -ez; z -= 0.5) edge.push([-ex + (rnd() - 0.5) * 1.3, z]);
    edge.forEach(p => g.lineTo(p[0], p[1])); g.closePath(); g.clip();
    g.fillStyle = th.mid; g.fillRect(-20, -14, 40, 28);
    const R = g.createRadialGradient(0.5, 0, 1, 0, 0, 13); R.addColorStop(0, th.lit); R.addColorStop(0.45, th.lit + 'cc'); R.addColorStop(1, th.dark); g.fillStyle = R; g.fillRect(-20, -14, 40, 28);
    // Boards run at a slant; bath and boiler get flagstones.
    g.strokeStyle = th.dark; g.lineCap = 'round';
    if (th.plank) for (let k = -20; k < 20; k += 1.45) { g.globalAlpha = 0.2; g.lineWidth = 0.05; g.beginPath(); g.moveTo(-20, k * 1); g.lineTo(20, k + 5); g.stroke(); for (let j = 0; j < 5; j++) { const x = -18 + rnd() * 36, y = k + (x + 20) / 8; g.globalAlpha = 0.3; g.beginPath(); g.moveTo(x, y); g.lineTo(x - 0.3, y + 1.4); g.stroke(); g.fillStyle = th.dark; g.beginPath(); g.arc(x + 0.25, y + 0.2, 0.05, 0, 7); g.fill(); } }
    else for (let y = -13, o = 0; y < 13; y += 1.9, o ^= 1) { g.globalAlpha = 0.16; g.lineWidth = 0.07; g.beginPath(); g.moveTo(-20, y); g.lineTo(20, y + rnd() * 0.3); g.stroke(); for (let x = -20 + o * 1.3; x < 20; x += 2.6) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 0.3, y + 1.9); g.stroke(); } }
    for (let k = 0; k < 40; k++) { g.globalAlpha = 0.14; g.lineWidth = 0.06; const x = -12 + rnd() * 24, y = -7 + rnd() * 14; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.3 + rnd() * 0.8, y + 0.15); g.stroke(); }
    // Light falling through a window, cut into panes.
    g.globalCompositeOperation = 'soft-light'; g.fillStyle = th.sun; g.globalAlpha = 0.75;
    for (const [x, w] of [[-7, 2.1], [-4.4, 2.1], [1.6, 3], [5.2, 3]]) for (const [y, h] of [[-9, 6.6], [-1.9, 6.4]]) { g.beginPath(); g.moveTo(x - y * 0.45, y); g.lineTo(x + w - y * 0.45, y); g.lineTo(x + w - (y + h) * 0.45, y + h); g.lineTo(x - (y + h) * 0.45, y + h); g.fill(); }
    g.globalCompositeOperation = 'source-over';
    // Hexes, pits and the soft shadows under furniture.
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i); if (t === ' ') continue; const q = pos(i);
      if (t === 'o') { g.globalAlpha = 1; hexPath(g, q.x, q.z, 1.01); g.fillStyle = '#0e2c47'; g.fill(); }
      else { g.globalAlpha = (i % 3) * 0.05; g.fillStyle = th.dark; hexPath(g, q.x, q.z, 1); g.fill(); g.globalAlpha = 0.22; g.lineWidth = 0.045; hexPath(g, q.x, q.z, 0.96); g.stroke(); }
    }
    for (let i = 0; i < E.W * E.H; i++) {
      const t = E.at(map, i), q = pos(i);
      if (t === 'o') { g.globalAlpha = 1; hexPath(g, q.x, q.z + 0.16, 0.9); g.fillStyle = '#1f6d8c'; g.fill(); g.strokeStyle = '#8fe0e6'; g.lineWidth = 0.06; g.globalAlpha = 0.7; g.beginPath(); g.ellipse(q.x + rnd() * 0.3, q.z + 0.1, 0.34, 0.13, 0, 0.4, 4.4); g.stroke(); g.strokeStyle = th.dark; }
      if (t === '#') { g.globalAlpha = 0.5; g.fillStyle = th.dark; g.filter = 'blur(6px)'; g.beginPath(); g.ellipse(q.x + 0.28, q.z + 0.32, 1.02, 0.78, 0.2, 0, 7); g.fill(); g.filter = 'none'; }
    }
    g.restore(); g.globalAlpha = 1;
    const V = g.createRadialGradient(0, 0, 8, 0, 0, 15); V.addColorStop(0, th.far + '00'); V.addColorStop(1, th.far); g.fillStyle = V; g.fillRect(-GX / 2, -GZ / 2, GX, GZ);
    const m = new T.Mesh(new T.PlaneGeometry(GX, GZ), new T.MeshBasicMaterial({ map: texture(c) })); m.rotation.x = -Math.PI / 2; return m;
  }

  // All furniture goes into one mesh. Colour comes from which way each face
  // points, so it reads as painted planes rather than lit plastic.
  function propsBuilder(th) {
    const P = [], C = [], hi = new T.Color(th.hi), lo = new T.Color(th.lo), L = new T.Vector3(-0.45, 0.8, 0.4).normalize(), n = new T.Vector3(), c = new T.Color();
    return {
      add(geo, x, y, z, ry = 0, rx = 0, rz = 0, tint = 1) {
        const g = geo.toNonIndexed(); g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(1, 1, 1))); g.computeVertexNormals();
        const p = g.attributes.position, nn = g.attributes.normal;
        for (let i = 0; i < p.count; i++) { n.fromBufferAttribute(nn, i); const t = Math.max(0, n.dot(L)) ** 0.9; c.copy(lo).lerp(hi, 0.12 + t * 0.88).multiplyScalar(tint * (0.8 + 0.2 * Math.min(1, p.getY(i)))); P.push(p.getX(i), p.getY(i), p.getZ(i)); C.push(c.r, c.g, c.b); }
      },
      mesh() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); return new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true })); }
    };
  }
  // Box whose top is a little off-square, like something cut with a bread knife.
  function box(w, h, d, rnd, skew = 0.09) { const g = new T.BoxGeometry(w, h, d), p = g.attributes.position, o = {}; for (let i = 0; i < p.count; i++) { const k = [p.getX(i) > 0, p.getY(i) > 0, p.getZ(i) > 0].join(); const v = o[k] || (o[k] = [(rnd() - 0.5) * skew * 2, p.getY(i) > 0 ? (rnd() - 0.5) * skew : 0, (rnd() - 0.5) * skew * 2]); p.setXYZ(i, p.getX(i) + v[0], p.getY(i) + v[1], p.getZ(i) + v[2]); } return g; }
  const FURN = [
    (b, x, z, r) => { const a = (r() - 0.5) * 0.5; b.add(box(1.25, 0.2, 1.1, r), x, 0.86, z, a); for (const [i, j] of [[-0.45, -0.38], [0.45, -0.38], [-0.45, 0.38], [0.45, 0.38]]) b.add(box(0.22, 0.8, 0.2, r, 0.05), x + i, 0.38, z + j, a, 0, 0, 0.85); b.add(box(0.95, 0.12, 0.12, r), x, 0.3, z + 0.38, a); },
    (b, x, z, r) => { const a = (r() - 0.5) * 0.6; b.add(box(1.2, 0.95, 1.05, r), x, 0.47, z, a); b.add(box(1.34, 0.17, 0.2, r), x, 0.22, z + 0.52, a); b.add(box(1.34, 0.17, 0.2, r), x, 0.76, z + 0.5, a, 0, 0.05); b.add(box(0.1, 0.34, 0.1, r, 0.03), x + 0.3, 1.05, z - 0.2, a, 0.3, -0.3); },
    (b, x, z, r) => { let y = 0; for (let k = 0; k < 4; k++) { const h = 0.2 + r() * 0.1; b.add(box(1.25 - k * 0.12, h, 0.9, r, 0.04), x + (r() - 0.5) * 0.16, y + h / 2, z, (r() - 0.5) * 0.9, 0, 0, k & 1 ? 0.82 : 1.08); y += h; } },
    (b, x, z, r) => { b.add(new T.CylinderGeometry(0.56, 0.5, 1.05, 9), x, 0.52, z, r() * 3, 0.03); b.add(new T.CylinderGeometry(0.62, 0.62, 0.12, 9), x, 0.3, z, r()); b.add(new T.CylinderGeometry(0.64, 0.64, 0.12, 9), x, 0.8, z, r()); }
  ];
  function furnish(th, rnd) {
    const b = propsBuilder(th);
    for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) === '#') { const q = pos(i); FURN[(rnd() * 4) | 0](b, q.x, q.z, rnd); }
    // Clutter around the room: tall at the back, low where the camera looks over it.
    for (let x = -13; x < 13; x += 1.5 + rnd()) { const h = 1.2 + rnd() * 2.6, w = 1.2 + rnd() * 1.3; b.add(box(w, h, 1.2, rnd, 0.22), x, h / 2, -7 - rnd() * 1.4, (rnd() - 0.5) * 0.35, 0, 0, 0.75); if (rnd() < 0.6) b.add(box(w * 0.7, 0.14, 0.2, rnd), x, h * 0.62, -6.35, 0, 0, 0.05, 0.95); }
    for (let z = -5; z < 6; z += 2 + rnd()) { const h = 0.7 + rnd() * 1.1; b.add(box(1.3, h, 1.3, rnd, 0.2), 11.9 + rnd(), h / 2, z, rnd(), 0, 0, 0.7); const h2 = 0.3 + rnd() * 0.5; b.add(box(1.2, h2, 1.2, rnd, 0.2), -11.9 - rnd(), h2 / 2, z, rnd(), 0, 0, 0.7); }
    for (let x = -11; x < 12; x += 2.6 + rnd() * 2) b.add(box(1 + rnd() * 1.6, 0.3, 0.6, rnd, 0.2), x, 0.12, 6.7 + rnd() * 0.6, (rnd() - 0.5) * 0.7, 0, 0, 0.55);
    return b.mesh();
  }

  function decal(draw, size, color) { const c = cv(192, 192), g = c.getContext('2d'); g.translate(96, 96); draw(g); const m = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ map: texture(c), transparent: true, depthWrite: false, color: color || '#ffffff' })); m.rotation.x = -Math.PI / 2; return m; }
  const keyShape = g => { g.beginPath(); g.arc(-22, 0, 17, 0, 7); g.moveTo(-5, 0); g.lineTo(42, 0); g.moveTo(26, 0); g.lineTo(26, 16); g.moveTo(39, 0); g.lineTo(39, 18); g.stroke(); };
  function lockDecal(o) {
    return decal(g => {
      const col = o < 0 ? null : TEAM[o]; g.lineJoin = g.lineCap = 'round';
      if (col) { hexPath(g, 0, 0, 90); g.fillStyle = col; g.fill(); g.strokeStyle = '#15100f'; g.lineWidth = 7; g.stroke(); hexPath(g, 0, 0, 72); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 5; g.stroke(); }
      else { hexPath(g, 0, 0, 80); g.setLineDash([26, 15]); g.strokeStyle = 'rgba(255,250,220,.85)'; g.lineWidth = 6; g.stroke(); g.setLineDash([]); }
      g.rotate(-0.5); g.strokeStyle = col ? 'rgba(0,0,0,.35)' : 'rgba(0,0,0,.3)'; g.lineWidth = 13; g.translate(3, 4); keyShape(g); g.translate(-3, -4); g.strokeStyle = col ? (o ? '#ffe28a' : '#a9ecff') : '#fffbe0'; g.lineWidth = 11; keyShape(g);
    }, 2.06);
  }
  function keyhole(p) {
    const g0 = new T.Group(); const d = decal(g => { g.shadowColor = TEAM[p]; g.shadowBlur = 26; g.fillStyle = p ? '#ffb13d' : '#5fd0ff'; for (let k = 0; k < 2; k++) { g.beginPath(); g.arc(0, -22, 26, 0, 7); g.fill(); g.beginPath(); g.moveTo(-10, -10); g.lineTo(10, -10); g.lineTo(25, 52); g.lineTo(-25, 52); g.fill(); } }, 1.9); d.position.y = 0.03; g0.add(d); g0.userData.d = d;
    const c = cv(4, 64), g = c.getContext('2d'), l = g.createLinearGradient(0, 0, 0, 64); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(1, 'rgba(255,255,255,.75)'); g.fillStyle = l; g.fillRect(0, 0, 4, 64);
    const b = new T.Mesh(new T.CylinderGeometry(0.85, 0.42, 3.4, 20, 1, true), new T.MeshBasicMaterial({ map: texture(c), color: TEAM[p], transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })); b.position.y = 1.7; g0.add(b); g0.userData.b = b; return g0;
  }

  // ---------- cut-outs ----------
  function cutout(name, size) {
    const many = name[0] !== '_', big = many ? SHEET : 1;
    const m = new T.MeshBasicMaterial({ map: tex[name], alphaTest: 0.3, side: T.DoubleSide, alphaToCoverage: true });
    // All cut-outs share one compiled shader, so anything that differs between them must be a uniform, not text.
    // uN pose on the sheet, uZ size and sheet scale, uF/uC flash, uE/uEC x-ray, uK takes the room's dimming, uB lean, uW/uP walk, uL wing beat, uS idle sway
    const un = { uF: { value: 0 }, uC: { value: new T.Color('#fff') }, uE: { value: 0 }, uEC: { value: new T.Color('#fff') }, uK: { value: 1 }, uB: { value: 0 }, uW: { value: 0 }, uP: { value: 0 }, uL: { value: 0 }, uS: { value: 0 }, uN: { value: 0 }, uZ: { value: new T.Vector2(size, big) }, uD: dim, uT: time };
    m.onBeforeCompile = s => {
      Object.assign(s.uniforms, un);
      s.vertexShader = s.vertexShader.replace('void main() {', 'uniform float uB, uW, uP, uL, uS, uT, uN; uniform vec2 uZ;\nvoid main() {').replace('#include <uv_vertex>', `#include <uv_vertex>
        if (uZ.y > 1.) vMapUv = vec2((mod(uN, 4.) + uv.x) / 4., (1. - floor(uN / 4.) + uv.y) / 2.);`).replace('#include <begin_vertex>', `#include <begin_vertex>
        float sz = uZ.x, h = uv.y * uZ.y, ux = (uv.x - .5) * uZ.y + .5, leg = 1. - smoothstep(.06, .34, h), sd = mix(-1., 1., smoothstep(.42, .58, ux)), a = uP * 6.283 + uT;
        transformed.y += leg * uW * sz * .05 * max(0., sin(uP + (sd > 0. ? 0. : 3.1416))) * abs(sd);
        transformed.x += leg * uW * sz * .04 * cos(uP) * sd;
        transformed.x += (uB * h * h + uS * .022 * sin(uT * 1.7) * h * h + uW * .05 * sin(uP) * h) * sz;
        transformed.x *= 1. + uS * .025 * sin(uT * 2.4) * sin(h * 3.1416);
        float out1 = abs(ux - .5) * 2.; transformed.y += uL * sz * .16 * out1 * out1 * sin(uT * 11.);`);
      s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uF, uE, uK, uT; uniform vec3 uC, uEC, uD;\nvoid main() {').replace('#include <opaque_fragment>', `#include <opaque_fragment>
        vec3 q = gl_FragColor.rgb; float ink = smoothstep(.34, .1, dot(q, vec3(.33))); q *= mix(vec3(1.), uD, uK);
        q = mix(q, mix(uEC * (.62 + .2 * sin(vMapUv.y * 110. - uT * 14.)), vec3(1.), ink), uE); gl_FragColor.rgb = mix(q, uC, uF);`);
    };
    const g = new T.PlaneGeometry(size * big, size * big * TALL, 12, 12); g.translate(0, size * big * TALL / 2 - 0.04 * size, 0);
    const mesh = new T.Mesh(g, m); mesh.userData = { un, name }; return mesh;
  }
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
  function addUnit(u) {
    const c = E.CREATURES[u.k], size = 1.72 + c.cost * 0.09, g = new T.Group(), body = cutout(u.k, size), sh = blob(0.62 + c.cost * 0.03), lb = label(1.55);
    const ring = new T.Mesh(new T.RingGeometry(0.74, 0.88, 6, 1), new T.MeshBasicMaterial({ color: TEAM[u.p], transparent: true, depthWrite: false })); ring.rotation.set(-Math.PI / 2, 0, Math.PI / 6); ring.position.y = 0.04;
    const lift = E.flies(u) ? 0.5 : 0; lb.position.y = size * TALL * 0.93 + lift; g.add(ring, sh, body, lb); g.position.copy(pos(u.at)); world.add(g);
    const v = { id: u.id, g, body, sh, ring, lb, lift, u: { ...u }, dir: u.p ? -1 : 1, hop: 0, sx: 1, sy: 1, lean: 0, walk: 0, step: 0, spin: 0, tilt: 0, fid: Math.random() * 7, pose: -1, blink: Math.random() * 4, off: new T.Vector3(), ph: Math.random() * 6, ready: false, size };
    units.set(u.id, v); paint(v); return v;
  }
  function paint(v) { const u = v.u; v.lb.userData.draw(u.hp, u.max, u.p, [u.frozen && '#8fe6ff', u.snared && '#ffffff', u.poison && (u.burn ? '#ff8a1f' : '#8bd450')].filter(Boolean)); v.body.material.color.set(u.frozen ? '#8fc4ff' : u.poison ? u.burn ? '#ffc79a' : '#cdf0a0' : '#ffffff'); }
  function removeUnit(v) { world.remove(v.g); units.delete(v.id); v.g.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o === v.lb) o.material.map.dispose(); if (o.material) o.material.dispose(); }); }

  // ---------- particles ----------
  function bit(kind, at, o = {}) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex['_' + kind], color: o.c || '#fff', transparent: true, depthWrite: false, blending: o.add ? T.AdditiveBlending : T.NormalBlending })); s.position.copy(at); s.renderOrder = 12;
    s.userData = { v: o.v || new T.Vector3(), life: o.life || 600, t: 0, a: o.s || 0.5, z: o.e === undefined ? 0 : o.e, g: o.g || 0, o: o.o || 1 }; s.scale.setScalar(o.s || 0.5); world.add(s); bits.push(s); return s;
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
  // A straight bar of light between two points; `r` is its thickness.
  function rod(a, b, c, r) { const d = b.clone().sub(a), m = new T.Mesh(new T.CylinderGeometry(r, r, d.length() || 0.01, 6, 1, true), new T.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, blending: T.AdditiveBlending })); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); m.renderOrder = 13; world.add(m); return m; }
  const drop = m => { world.remove(m); m.geometry.dispose(); m.material.dispose(); };
  async function beam(a, b, c, ms = 700) { const m = [rod(a, b, '#ffffff', 0.05), rod(a, b, c, 0.15)]; await tween(ms, t => { m[0].material.opacity = 1 - t; m[1].material.opacity = 0.75 * (1 - t); m[1].scale.x = m[1].scale.z = 1 + 1.6 * (1 - t) ** 6; }, ease.lin); m.forEach(drop); }
  async function bolt(a, b, c) {
    for (let k = 0; k < 4; k++) { const m = [], n = 6; let p = a; for (let i = 1; i <= n; i++) { const q = a.clone().lerp(b, i / n); if (i < n) q.add(new T.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5)); m.push(rod(p, q, '#ffffff', 0.05), rod(p, q, c, 0.13)); p = q; } await wait(60); m.forEach(drop); }
  }
  // Holds the whole scene still for a moment, so a blow has weight.
  const stop = ms => { if (!calm) still = ms; };

  // ---------- event playback ----------
  // What a close hit looks like: claws, a bite, a splash, or a slam that cracks the floor.
  const HIT = { ted: ['slash', '#fff4da'], snip: ['slash', '#ffffff'], doll: ['slash', '#ffffff'], needle: ['slash', '#ff5a6a'], sock: ['jaw', '#fff'], rat: ['jaw', '#fff'], bed: ['jaw', '#fff'], hoover: ['jaw', '#fff'], sprout: ['jaw', '#fff'], bin: ['jaw', '#fff'], manor: ['jaw', '#fff'], crumb: ['splat', '#8bd450'], tub: ['splat', '#7fe0e6'], prickle: ['splat', '#6fbb55'], sheet: ['splat', '#bcd0ff'], piano: ['slam', '#fff'], molar: ['slam', '#fff'], chill: ['slam', '#c9f6ff'], ticktock: ['slam', '#ffd890'] };
  function strike(k, b, dir) {
    const [kind, c] = HIT[k] || ['slam', '#fff'], up = b.clone().setY(1.25);
    if (kind === 'slash') sprite('slash', up, 420, (m, t) => { m.scale.set(3.4, 3.4 * Math.min(1, t * 7), 1); m.material.opacity = 1 - t ** 3; m.material.rotation = dir.x < 0 ? 1.2 : 0; }, c, false);
    else if (kind === 'jaw') for (const s of [1, -1]) sprite('jaw', up, 420, (m, t) => { const o = 1.25 - 1.0 * ease.out(Math.min(1, t * 5)); m.material.rotation = s > 0 ? 0 : Math.PI; m.scale.set(2.7, 1.35, 1); m.position.copy(up).addScaledVector(new T.Vector3(0, 1, 0), s * (o + 0.25)); m.material.opacity = 1 - t ** 4; }, c, false);
    else if (kind === 'splat') { sprite('splat', up, 520, (m, t) => { m.scale.setScalar(3.4 * ease.out(Math.min(1, t * 4))); m.material.opacity = 0.95 * (1 - t ** 3); }, c, false); burst(up, 14, 'dot', c, { sp: 4, up: 5, s: 0.4, g: 9 }); }
    else { dust(b.clone().setY(0), 14, 4.4); ring(b.clone().setY(0.3), 6, '#fff', 420); scratch(b.clone().setY(0.3), 4, '#fff', 520); shake = Math.max(shake, 0.55); }
  }
  // Ranged attacks: colour, height of the arc, and how it travels.
  const SHOT = { peeper: ['#ff3b2a', 0, 'beam'], jack: ['#2a2430', 3.2], waxy: ['#ffa02e', 0.8], chill: ['#a7efff', 0.5], pins: ['#ff9ad0', 0.35], web: ['#ffffff', 0.9], ringer: ['#5ff0d0', 0, 'beam'], plug: ['#ffe45c', 0, 'bolt'], cuckoo: ['#ffd23f', 0.15], toast: ['#ff7a1c', 1.3] };
  const face = (v, to) => { const r = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), d = to.clone().sub(v.g.position).dot(r); if (Math.abs(d) > 0.2) v.dir = Math.sign(d); };
  const mid = v => v.g.position.clone().setY(v.size * 0.55 + v.lift);
  let blow = null; // direction of the last attack, for knockback
  const PLAY = {
    async summon(e) {
      const v = addUnit(e.u), un = v.body.userData.un, p = v.g.position, c = TEAM[e.u.p], hot = e.u.p ? '#ffb347' : '#59d8ff';
      un.uE.value = 1; v.pose = 6; un.uEC.value.set(hot); v.lb.visible = v.ring.visible = false; focus(p, 1.4);
      if (e.hatch) { dust(p, 10); blast(mid(v), 2.4, '#ffe9b0'); Sfx.play('summon'); await tween(420, t => { v.sx = v.sy = t; v.hop = (1 - t) * 1.2; un.uE.value = 1 - t; }, ease.back); }
      else {
        // An x-ray of the creature tumbles out of the light, slams flat, then fills with colour.
        mood(MOOD.summon[e.u.p], [v]); Sfx.play('charge'); for (const b of beams) if (b.at === e.u.at) b.kick = 1.6;
        glow(mid(v).setY(2.2), 5, c, 620); v.sx = v.sy = 0.2;
        await tween(430, t => { v.sx = v.sy = 0.2 + 0.8 * ease.out(t); v.hop = 1.3; v.spin = (1 - t) * 7; v.tilt = 0.5 * (1 - t); if (!calm && Math.random() < 0.6) bit('dot', p.clone().add(new T.Vector3(Math.random() - 0.5, 1 + Math.random() * 2, 0)), { c: hot, add: 1, s: 0.22, life: 500, v: new T.Vector3(0, 1.6, 0) }); }, ease.lin);
        v.spin = v.tilt = 0;
        await tween(130, t => { v.hop = 1.3 * (1 - t) + 0.5 * Math.sin(t * Math.PI); v.sy = 1 + 0.35 * t; v.sx = 1 - 0.2 * t; }, ease.in);
        Sfx.play('slam'); shake = 0.25 + E.CREATURES[e.u.k].cost * 0.03; ring(p.clone().setY(0.3), 4.6, hot); dust(p, 12, 3.4); v.hop = 0; v.sy = 0.16; v.sx = 1.5; v.pose = 5; stop(50); mood();
        await tween(330, t => { v.sy = 0.16 + 0.84 * t; v.sx = 1.5 - 0.5 * t; un.uE.value = Math.min(1, 1.1 - t); }, ease.back);
      }
      v.sx = v.sy = 1; v.hop = 0; v.pose = -1; un.uE.value = 0; v.lb.visible = v.ring.visible = true; await wait(90);
    },
    async move(e) {
      const v = units.get(e.id), n = e.path.length - 1; if (v.lift) { dust(v.g.position, 9); Sfx.play('throw'); }
      let puff = 0;
      for (let k = 1; k <= n; k++) {
        const a = pos(e.path[k - 1]), b = pos(e.path[k]); face(v, b); focus(b, 1.25); if (!v.lift) Sfx.play('step');
        await tween(v.lift ? 165 : 205, t => {
          const all = (k - 1 + t) / n, w = Math.min(1, all * 5, (1 - all) * 5 + 0.15), s = Math.abs(Math.sin(t * Math.PI * 2)); v.g.position.lerpVectors(a, b, t); v.walk = v.lift ? 0 : w; v.step = (k - 1 + t) * 6.283; v.lean = (v.lift ? 0.3 : 0.17) * w;
          v.hop = (v.lift ? 0.45 * Math.sin(all * Math.PI) : 0.1 * s * w); v.sy = 1 + 0.05 * (s - 0.5) * w; v.sx = 1 - 0.04 * (s - 0.5) * w;
          if (!v.lift && !calm && clock > puff) { puff = clock + 0.05 / api.speed; bit('puff', v.g.position.clone().add(new T.Vector3((Math.random() - 0.5) * 0.4, 0.12, 0.1)), { s: 0.24 + Math.random() * 0.22, e: 0.03, life: 420, o: 0.95, v: new T.Vector3(0, 0.5, 0) }); }
        }, ease.lin);
      }
      v.sx = v.sy = 1; v.hop = v.walk = 0; v.u.at = e.path[n]; const l = v.lean; tween(220, t => (v.lean = l * (1 - t) - 0.12 * Math.sin(t * Math.PI)), ease.lin).then(() => (v.lean = 0)); if (!v.lift) dust(v.g.position, 6, 1.4);
    },
    async attack(e) {
      const v = units.get(e.id), to = pos(e.to), from = v.g.position.clone(), dir = to.clone().sub(from), d = dir.length(), un = v.body.userData.un; dir.normalize(); face(v, to); blow = dir.clone();
      const far = d > 2 && SHOT[e.k], b = to.clone().setY(1.1), a = mid(v), foe = [...units.values(), ...hearts].find(o => (o.u ? o.u.at : o.at) === e.to), c = far ? (e.k === 'jack' ? '#ff9a3c' : far[0]) : '#ffb04a';
      // Wind up: lean away, gather sparks, glow, while the room turns red.
      focus(from.clone().lerp(to, 0.55), 1.45); Sfx.play('charge'); glow(a, 3.6, c, 380); let n = 0; v.pose = 4;
      await tween(300, t => { v.off.copy(dir).multiplyScalar(-0.35 * t); v.lean = -0.24 * t; v.sx = 1 + 0.12 * t; v.sy = 1 - 0.15 * t; v.off.y = 0; un.uF.value = 0.35 * t; un.uC.value.set(c); if (!calm && n++ % 2) { const q = Math.random() * 6.3, r = 1.3; bit('dot', a.clone().add(new T.Vector3(Math.cos(q) * r, Math.sin(q) * r, 0)), { c, add: 1, s: 0.3, e: 0.1, life: 200, v: new T.Vector3(-Math.cos(q) * r * 4.5, -Math.sin(q) * r * 4.5, 0) }); } });
      mood(MOOD.rage); un.uF.value = 0; v.pose = 5; wait(420).then(() => (v.pose = -1));
      if (far) {
        const kind = far[2], s0 = a.clone().addScaledVector(dir, 0.6); blast(s0, 1.9, c, 180); ring(s0, 2.6, c); Sfx.play(kind ? 'zap' : 'throw');
        tween(260, t => { v.off.copy(dir).multiplyScalar(-0.35 - 0.3 * Math.sin(t * Math.PI) + 0.35 * t); v.lean = -0.24 * (1 - t); v.sx = v.sy = 1; }).then(() => v.off.set(0, 0, 0));
        if (kind === 'beam') { beam(s0, b, c, 760); for (let k = 1; k < 4; k++) ring(s0.clone().lerp(b, k / 4), 1.3, c, 260 + k * 90); await wait(70); }
        else if (kind === 'bolt') await bolt(s0, b, c);
        else {
          const s = bit('dot', s0, { c: far[0], s: 0.95, e: 0.95, life: 9e9, add: e.k !== 'jack' }); s.userData.held = true; let m = 0;
          await tween(120 + d * 50, t => { s.position.lerpVectors(s0, b, t); s.position.y += far[1] * Math.sin(t * Math.PI); if (m++ % 2) bit(e.k === 'pins' || e.k === 'web' ? 'scr' : 'puff', s.position, { c: e.k === 'jack' ? '#fff' : c, s: 0.42, e: 0.05, life: 300, o: 0.8 }); }, ease.lin); s.userData.held = false; s.userData.t = 9e9;
          if (e.k === 'jack') { burst(b, 18, 'puff', ['#ffcf4a', '#ff7a1c', '#fff'], { sp: 5, s: 0.6 }); shake = 0.4; Sfx.play('boom'); }
        }
      } else {
        await tween(85, t => { v.off.copy(dir).multiplyScalar(-0.35 + (d > 2 ? 1.9 : 1.35) * t); v.lean = -0.24 + 0.6 * t; v.sx = 1.12 + 0.16 * Math.sin(t * Math.PI); v.sy = 0.85 + 0.2 * t; }, ease.in);
        const s = v.off.clone(); wait(110).then(() => tween(270, t => { v.off.copy(s).multiplyScalar(1 - t); v.lean = 0.36 * (1 - t); v.sx = v.sy = 1; })).then(() => v.off.set(0, 0, 0));
      }
      // Impact: white-hot blast, sparks fan out along the blow, everything holds for a beat.
      Sfx.play('hit'); if (foe) { foe.body.userData.un.uC.value.set('#fff8d0'); foe.body.userData.un.uF.value = 1; }
      blast(b, 3.7, '#fff', 200); blast(b, 5, '#ffb52e', 380); ring(b, 5, '#ffd890'); shake = Math.max(shake, 0.4);
      for (let k = 0; k < (calm ? 4 : 16); k++) { const q = (Math.random() - 0.5) * 1.5, r = 4 + Math.random() * 5; bit('dot', b, { c: k % 3 ? '#ffb52e' : '#fff', add: 1, s: 0.34, e: 0.04, life: 350 + Math.random() * 450, g: 7, v: new T.Vector3(dir.x * r * Math.cos(q) - dir.z * r * Math.sin(q), 1 + Math.random() * 4, dir.z * r * Math.cos(q) + dir.x * r * Math.sin(q)) }); }
      if (!far) strike(e.k, b, dir); stop(80); await wait(40);
    },
    async again(e) { const v = units.get(e.id), b = pos(e.to).setY(1.1), a = mid(v); v.pose = 4; mood(MOOD.rage); await wait(120); v.pose = 5; beam(a, b, '#ffd23f', 300); blast(b, 4, '#ffd23f', 300); ring(b, 4); shake = 0.3; Sfx.play('hit'); stop(50); await wait(60); v.pose = -1; },
    async miss(e) { const v = units.get(e.id); say(headOf(v), 'Missed', 'ice'); Sfx.play('throw'); const un = v.body.userData.un; un.uEC.value.set('#9fc4ff'); un.uF.value = 0; await tween(420, t => { un.uE.value = Math.sin(t * Math.PI); v.lean = 0.3 * Math.sin(t * 9) * (1 - t); v.hop = 0.35 * Math.sin(t * Math.PI); }, ease.lin); un.uE.value = v.lean = v.hop = 0; mood(); },
    async grow(e) { const v = units.get(e.id); say(headOf(v), '+' + e.n + ' attack', 'heal'); glow(mid(v), 3.6, '#8fd05a'); ring(v.g.position.clone().setY(0.3), 3, '#8fd05a'); Sfx.play('heal'); v.pose = 5; await tween(300, t => { v.sy = 1 + 0.3 * Math.sin(t * Math.PI); v.sx = 1 - 0.12 * Math.sin(t * Math.PI); }, ease.lin); v.pose = -1; v.sx = v.sy = 1; },
    async arc(e) { mood(MOOD.rage); const b = pos(e.to).setY(1.1); await bolt(pos(e.from).setY(1.1), b, '#ffe45c'); blast(b, 3, '#ffe45c'); Sfx.play('zap'); },
    async hurt(e) {
      const v = units.get(e.id), un = v.body.userData.un, fire = e.why === 'burn', bad = e.why === 'poison', c = bad ? '#8bd450' : fire ? '#ff8a1f' : '#ff3524'; v.pose = 6; wait(430).then(() => (v.pose = -1)); v.u.hp = e.hp; paint(v); if (e.why) focus(v.g.position, 1.3);
      say(headOf(v), '\u2212' + e.n, (bad ? 'green' : 'red') + (e.n >= 300 ? ' loud' : ''));
      un.uC.value.set(bad ? '#9be35a' : '#fff3c0'); const hot = new T.Color(c); tween(620, t => { un.uF.value = (1 - t) * 0.95; un.uC.value.lerp(hot, 0.16); }, ease.lin).then(() => (un.uF.value = 0));
      glow(mid(v), 4, c, 620); burst(mid(v), 8, 'dot', bad ? '#8bd450' : ['#ff5a3c', '#ffb52e'], { sp: 2, up: 4, s: 0.26, g: -0.5, add: 1 }); scratch(mid(v), 2.9);
      if (bad) shake = Math.max(shake, 0.1); if (e.why) Sfx.play(bad ? 'poison' : 'hit'); if (e.why === 'mirror') blast(mid(v), 3, '#bff0ff');
      const k = e.why || !blow ? new T.Vector3(v.dir * -0.2, 0, 0) : blow.clone().multiplyScalar(0.55 + Math.min(0.35, e.n / 1000)), s = Math.sign(k.dot(new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))) || 1) * v.dir;
      tween(430, t => { const q = Math.sin(Math.min(1, t * 1.1) * Math.PI) * (1 - t * 0.4); v.off.copy(k).multiplyScalar(q); v.lean = -s * -0.38 * q + 0.1 * Math.sin(t * 20) * (1 - t); }, ease.lin).then(() => { v.off.set(0, 0, 0); v.lean = 0; });
      await wait(e.why ? 260 : 330); mood();
    },
    async die(e) {
      const v = units.get(e.id), p = v.g.position.clone(), un = v.body.userData.un; focus(p, 1.4); shake = e.boom ? 0.6 : 0.2; Sfx.play(e.boom ? 'boom' : 'die'); v.lb.visible = v.ring.visible = false;
      if (e.boom) { blast(mid(v), 7, '#ffb52e', 420); ring(mid(v), 7, '#ff7a1c', 420); burst(p.clone().setY(0.8), 26, 'puff', ['#ffcf4a', '#ff5a1c', '#fff'], { sp: 6, s: 0.75 }); }
      // The scare leaves the body: a pale outline stretches up and is gone.
      v.pose = 6; un.uE.value = 1; un.uEC.value.set('#b9c4d8'); scratch(mid(v), 3.2, '#fff', 520);
      await tween(230, t => { v.sx = 1 - 0.75 * t; v.sy = 1 + 0.9 * t; v.hop = 0.8 * t; }, ease.in); removeUnit(v);
      for (let k = 0; k < (calm ? 4 : 14); k++) { const q = Math.random() * 6.3; bit('puff', p.clone().add(new T.Vector3(Math.cos(q) * 0.5, 0.3 + Math.random() * 0.8, Math.sin(q) * 0.4)), { c: k % 2 ? '#8f929c' : '#e8e8ee', v: new T.Vector3(Math.cos(q) * 1.5, 0.8, Math.sin(q) * 1.2), s: 0.85, e: 0.1, life: 650 + Math.random() * 350, o: 0.9 }); }
      const g = cutout('_grave', 1.25); g.rotation.y = yaw; g.position.copy(p); world.add(g);
      tween(260, t => { g.scale.set(1.3 - 0.3 * t, t, 1); g.position.y = 0.5 * Math.sin(t * Math.PI); }, ease.back).then(() => wait(560)).then(() => tween(320, t => { g.position.y = 3.2 * t; g.scale.set(1 - t, 1 + t, 1); }, ease.in)).then(() => { world.remove(g); g.geometry.dispose(); g.material.dispose(); });
      await wait(300);
    },
    async heart(e) {
      const h = hearts[e.p], q = h.g.position.clone().setY(1.6), c = e.p ? '#ff8a1c' : '#4fb0ff', un = h.body.userData.un; focus(q, 1.6); mood(MOOD.dark, [h], true); h.hp = e.hp; h.lb.userData.draw(e.hp, E.HEART, e.p); h.lb.visible = false;
      Sfx.play('glass'); shake = 0.55; un.uC.value.set('#fff6b0'); const pillar = rod(q.clone().setY(0), q.clone().setY(9), c, 0.35); glow(q, 9, c, 900); blast(q, 5, '#fff', 260); stop(70);
      say(h.g.position.clone().setY(3.4), '\u2212' + e.n, 'red huge'); burst(q, 26, 'dot', ['#fff', c, '#ff3a2a'], { sp: 5, up: 7, s: 0.5, g: 9 }); burst(q, 8, 'star', '#fff', { sp: 4.5, s: 0.4 });
      await tween(620, t => { const k = 1 + 0.75 * (t < 0.12 ? t / 0.12 : (1 - t) / 0.88); h.big = k; h.sx = 1 + 0.1 * Math.sin(t * 30) * (1 - t); h.tilt = 0.13 * Math.sin(t * 26) * (1 - t); un.uF.value = Math.max(0, 0.9 - t * 2.6); pillar.material.opacity = (1 - t) * 0.8; pillar.scale.x = pillar.scale.z = 1 - t * 0.7; }, ease.lin);
      drop(pillar); h.big = h.sx = 1; h.tilt = 0; un.uF.value = 0; h.lb.visible = true;
      if (!e.hp) {
        Sfx.play('charge'); await tween(620, t => { h.big = 1 + 0.35 * t; h.sx = 1 + 0.07 * Math.sin(t * 70); un.uF.value = t * 0.8; }, ease.in);
        Sfx.play('boom'); blast(q, 11, '#fff', 520); blast(q, 13, c, 800); ring(q, 14, '#fff', 700); burst(q, 46, 'star', ['#fff', TEAM[e.p], '#ff4a3a'], { sp: 8, up: 7, s: 0.6 }); shake = 1; h.g.visible = false; stop(120); await wait(1000);
      } else await wait(140);
      mood();
    },
    async heal(e) { const v = units.get(e.id); v.u.hp = e.hp; paint(v); say(headOf(v), '+' + e.n, 'heal'); Sfx.play('heal'); glow(mid(v), 4, '#6dffa0', 600); ring(v.g.position.clone().setY(0.4), 3, '#8dffa8'); burst(v.g.position.clone().setY(0.6), 10, 'star', '#8dffa8', { add: 1, sp: 1.2, up: 4, g: -1 }); tween(320, t => { v.sy = 1 + 0.16 * Math.sin(t * Math.PI); v.sx = 1 - 0.08 * Math.sin(t * Math.PI); }, ease.lin); await wait(260); },
    async status(e) {
      const v = units.get(e.id), [word, cls, c, n] = { frozen: ['Frozen', 'ice', '#c9f6ff', 1], snared: ['Snared', 'ice', '#ffffff', 1], poison: ['Poisoned', 'green', '#8bd450', 3], burn: ['On fire', 'red', '#ff8a1f', 3] }[e.s]; v.u[e.s === 'burn' ? 'poison' : e.s] = n; v.u.burn = e.s === 'burn'; Sfx.play(e.s === 'poison' || e.s === 'burn' ? 'poison' : 'freeze'); say(headOf(v), word, cls);
      ring(mid(v), 3.4, c); if (e.s === 'snared') { scratch(mid(v), 3, '#fff', 700); scratch(v.g.position.clone().setY(0.4), 2.6, '#fff', 700); } else burst(mid(v), 14, 'star', c, { sp: 2.4, add: 1 }); paint(v); await wait(200);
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
    const pts = []; for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const q = pos(i); pts.push(q.clone().setY(0), q.clone().setY(1.7)); }
    let t = new T.Vector3(), d = 42; const x1 = 1 - 2 * inset.side / W, y1 = 1 - 2 * inset.top / H, y0 = -1 + 2 * inset.bottom / H;
    for (let k = 0; k < 14; k++) {
      aim(t, d); let a = 9, b = -9, c = 9, e = -9; for (const p of pts) { const q = p.clone().project(cam); a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); e = Math.max(e, q.y); }
      const tan = Math.tan(cam.fov * Math.PI / 360) * d; t.addScaledVector(right(), (a + b) / 2 * tan * cam.aspect).addScaledVector(fwd(), ((c + e) / 2 - (y1 + y0) / 2) * tan / Math.sin(ELEV)); d *= Math.max((b - a) / (2 * x1), (e - c) / (y1 - y0)) * 0.6 + 0.4;
    }
    fit = { t, d };
  }
  function clampPan() { const m = (zoom - 1) * 5; pan.x = Math.max(-m * 1.4, Math.min(m * 1.4, pan.x)); pan.z = Math.max(-m, Math.min(m, pan.z)); }

  // ---------- frame ----------
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame); const dt = Math.min(50, now - last); last = now; if (!map || document.hidden) return; clock += dt / 1000;
    if (still > 0) { still -= dt * api.speed; aimNow(dt); renderer.render(scene, cam); return; }
    for (const w of tweens.slice()) { w.t += dt * api.speed; const k = Math.min(1, w.t / w.ms); w.fn(w.e(k)); if (k === 1) { tweens.splice(tweens.indexOf(w), 1); w.done(); } }
    for (const v of units.values()) {
      const s = calm ? 0 : Math.sin(clock * 2.4 + v.ph), alive = v.u.frozen || calm ? 0 : 1, un = v.body.userData.un;
      // Now and then a creature gets restless.
      if (v.u.burn && v.u.poison && !calm && Math.random() < dt / 90) bit('dot', mid(v).add(new T.Vector3((Math.random() - 0.5) * 0.9, -0.3, 0.1)), { c: Math.random() < 0.5 ? '#ff7a1c' : '#ffd23f', add: 1, s: 0.34, e: 0.02, life: 520, v: new T.Vector3(0, 1.7, 0) });
      let fid = 0; if (alive && !v.walk) { v.fid -= dt / 1000; if (v.fid < 0) { fid = Math.sin(v.fid * -9) * (1 + v.fid); if (v.fid < -1) v.fid = 3 + Math.random() * 6; } }
      v.blink -= dt / 1000; if (v.blink < -0.13) v.blink = Math.random() < 0.2 ? 0.12 : 1.5 + Math.random() * 3.5;
      un.uN.value = v.pose >= 0 ? v.pose : !alive ? 0 : v.walk > 0.2 ? [2, 0, 3, 0][(v.step / 1.5708 | 0) % 4] : fid ? (v.fid * -7 | 0) % 2 ? 3 : 2 : v.blink < 0 ? 1 : Math.sin(clock * 2.1 + v.ph) > 0.35 ? 7 : 0;
      un.uB.value = v.lean + fid * 0.09; un.uW.value = v.walk; un.uP.value = v.step; un.uS.value = alive; un.uL.value = v.lift ? alive : 0;
      v.body.rotation.y = yaw + v.spin; v.body.rotation.z = v.tilt; v.body.scale.set(v.dir * v.sx * (1 - s * 0.012 * alive), v.sy * (1 + s * 0.028 * alive), 1); v.body.position.set(v.off.x, v.hop + v.lift + (v.lift ? s * 0.09 : 0), v.off.z); v.sh.position.x = v.off.x; v.sh.position.z = v.off.z;
      v.ring.material.opacity = v.ready ? 0.75 + 0.25 * Math.sin(clock * 5) : 0.55; v.ring.scale.setScalar(v.ready ? 1.06 + 0.05 * Math.sin(clock * 5) : 1);
    }
    for (const h of hearts) { const beat = calm ? 0 : Math.max(0, Math.sin(clock * 3.6 + h.p)) ** 6; h.body.rotation.y = yaw; h.body.rotation.z = h.tilt; h.body.scale.set(h.big * h.sx * (1 + beat * 0.035), h.big * (1 + beat * 0.035), 1); h.glow.material.opacity = 0.42 + beat * 0.25; }
    for (const b of beams) { b.kick = Math.max(0, (b.kick || 0) - dt / 500); b.userData.b.material.opacity = 0.28 + 0.08 * Math.sin(clock * 2) + b.kick * 0.6 + (b.hot ? 0.35 : 0); }
    for (const m of pulse) m.material.opacity = m.userData.o * (0.75 + 0.25 * Math.sin(clock * 5));
    for (const s of bits.slice()) { const d = s.userData; d.t += dt; const k = d.t / d.life; if (d.held) continue; if (k >= 1) { world.remove(s); s.material.dispose(); bits.splice(bits.indexOf(s), 1); continue; } d.v.y -= d.g * dt / 1000; s.position.addScaledVector(d.v, dt / 1000); if (s.position.y < 0.05) s.position.y = 0.05; s.scale.setScalar(Math.max(0.001, d.a + (d.z - d.a) * k)); s.material.opacity = d.o * (1 - k * k); }
    time.value = calm ? 0 : clock; wash.now.lerp(wash.goal, 1 - Math.exp(-dt * api.speed / 65)); wash.k += (wash.deep - wash.k) * (1 - Math.exp(-dt * api.speed / 65)); dim.value.set('#ffffff').lerp(wash.now, wash.k);
    for (const m of room) m.material.color.copy(wash.now); for (const i in locks) locks[i].material.color.copy(wash.now); scene.background.set(theme.far).multiply(wash.now);
    aimNow(dt); renderer.render(scene, cam);
  }
  // Camera: the player's own pan and zoom, plus a lean towards the action.
  function aimNow(dt) {
    shake = Math.max(0, shake - dt / 700); const q = calm ? 0 : shake * 0.55, r = () => (Math.random() - 0.5) * q, k = 1 - Math.exp(-dt * api.speed / 190);
    if (cine.p && cine.hold <= 0 && (cine.hold -= dt * api.speed) < -420) cine.p = null;
    const z = cine.p ? Math.max(1, cine.z / zoom) : 1, goal = cine.p ? cine.p.clone().sub(fit.t).sub(pan).setY(0).multiplyScalar(0.62) : new T.Vector3(); if (z === 1) goal.set(0, 0, 0);
    cine.off.lerp(goal, k); cine.zoom += (z - cine.zoom) * k; aim(fit.t.clone().add(pan).add(cine.off).add(new T.Vector3(r(), 0, r())), fit.d / zoom / cine.zoom);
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
    const m = masks[name] || (masks[name] = (() => { const c = cv(24, 24), g = c.getContext('2d'); const im = tex[name].image, n = name[0] !== '_'; g.drawImage(im, 0, 0, im.width / (n ? 4 : 1), im.height / (n ? 2 : 1), 0, 0, 24, 24); return g.getImageData(0, 0, 24, 24).data; })());
    return m[(Math.min(23, (1 - uv.y) * 24 | 0) * 24 + Math.min(23, uv.x * 24 | 0)) * 4 + 3] > 40;
  }
  function pick(x, y) {
    const foe = i => lit[i] === 'hit' || lit[i] === 'far', ray = new T.Raycaster(), all = [...units.values(), ...hearts.filter(h => foe(h.at))], under = [], near = []; ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam);
    for (const h of ray.intersectObjects(all.map(v => v.body))) { const v = all.find(v => v.body === h.object), i = v.u ? v.u.at : v.at; if (inked(v.body.userData.name, h.uv)) under.push(i); else if (h.uv.x > 0.2 && h.uv.x < 0.8 && h.uv.y < 0.77) near.push(i); }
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
      scene = new T.Scene(); cam = new T.PerspectiveCamera(17, 1, 1, 200); world = new T.Group(); scene.add(world); tex._dot = softDot(); tex._puff = puffTex(); tex._star = starTex(); tex._ring = ringTex(); tex._blast = blastTex(); tex._scr = scrTex(); tex._slash = slashTex(); tex._splat = splatTex(); tex._jaw = jawTex();
      await Promise.all([loadImg('_h0', Art.heart(0)), loadImg('_h1', Art.heart(1)), loadImg('_grave', Art.grave())]);
      listen(); new ResizeObserver(resize).observe(canvas); requestAnimationFrame(frame);
    },
    inset(v) { inset = v; if (map) resize(); },
    load(s) {
      tweens = []; bits = []; units.clear(); locks = {}; hearts = []; beams = []; tiles = []; pulse = []; zoom = 1; pan.set(0, 0, 0);
      scene.remove(world); world.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(tex).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); world = new T.Group(); scene.add(world);
      // Only the creatures in this match are kept in memory.
      const cast = new Set([...s.P.flatMap(p => [...p.hand, ...p.deck]), ...s.units.map(u => u.k), 'moth']); for (const k of Art.keys) if (cast.has(k)) sheet(k); else if (tex[k]) { tex[k].dispose(); delete tex[k]; delete masks[k]; }
      map = s.map; theme = THEMES[map]; scene.background = new T.Color(theme.far); const rnd = rand(map.length * 977 + 5);
      room = [floor(theme, rnd), furnish(theme, rnd)]; world.add(...room); wash.goal.set('#ffffff'); wash.now.set('#ffffff'); wash.deep = wash.k = still = shake = 0; cine.p = null; cine.off.set(0, 0, 0); cine.zoom = 1;
      const hex = new T.CircleGeometry(0.93, 6); hex.rotateZ(Math.PI / 6);
      for (let i = 0; i < E.W * E.H; i++) { const t = E.at(map, i); if (t === ' ') continue; const m = new T.Mesh(hex, new T.MeshBasicMaterial({ transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.copy(pos(i)).setY(0.035); m.visible = false; m.userData.at = i; world.add(m); tiles[i] = m; }
      for (const i in s.locks) setLock(+i, s.locks[i]);
      for (const p of [0, 1]) {
        for (const i of E.holes(map, p)) { const b = keyhole(p); b.at = i; b.position.copy(pos(i)); world.add(b); beams.push(b); }
        const g = new T.Group(), body = cutout('_h' + p, 2.3), lb = label(2.3), glow = new T.Sprite(new T.SpriteMaterial({ map: tex._dot, color: TEAM[p], transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending })), at = E.heartTile(s, p);
        glow.scale.setScalar(5.4); glow.position.y = 1.2; lb.position.y = 3.7; g.add(blob(0.95), glow, body, lb); g.position.copy(pos(at)); world.add(g); lb.userData.draw(s.P[p].heart, E.HEART, p); hearts.push({ p, at, g, body, lb, glow, sx: 1, big: 1, tilt: 0 });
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
    where: (i, up = 0) => screen(pos(i).setY(up)), wait
  };
  window.Scene = api;
})();
