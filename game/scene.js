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
  let yaw = 0, zoom = 1, pan = new T.Vector3(), fit = { d: 40, t: new T.Vector3() }, shake = 0, clock = 0, inset = { top: 60, bottom: 100, side: 10 };
  const tex = {};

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
  function softDot() { const c = cv(64, 64), g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(0.35, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return texture(c); }
  function puffTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; for (const [x, y, r] of [[24, 34, 17], [40, 30, 17], [33, 44, 15]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } return texture(c); }
  function starTex() { const c = cv(64, 64), g = c.getContext('2d'); g.fillStyle = '#fff'; g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, r = i & 1 ? 9 : 31; g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); } g.fill(); return texture(c); }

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
    const m = new T.MeshBasicMaterial({ map: tex[name], alphaTest: 0.3, side: T.DoubleSide, alphaToCoverage: true }), fl = { value: 0 }, fc = { value: new T.Color('#fff') };
    m.onBeforeCompile = s => { s.uniforms.uF = fl; s.uniforms.uC = fc; s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uF; uniform vec3 uC;\nvoid main() {').replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uC, uF);'); };
    const g = new T.PlaneGeometry(size, size * TALL); g.translate(0, size * TALL / 2 - 0.04 * size, 0);
    const mesh = new T.Mesh(g, m); mesh.userData = { fl, fc, name }; return mesh;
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
    const v = { id: u.id, g, body, sh, ring, lb, lift, u: { ...u }, dir: u.p ? -1 : 1, hop: 0, sx: 1, sy: 1, off: new T.Vector3(), ph: Math.random() * 6, ready: false, size };
    units.set(u.id, v); paint(v); return v;
  }
  function paint(v) { const u = v.u; v.lb.userData.draw(u.hp, u.max, u.p, [u.frozen && '#8fe6ff', u.poison && '#8bd450'].filter(Boolean)); v.body.material.color.set(u.frozen ? '#8fc4ff' : u.poison ? '#cdf0a0' : '#ffffff'); }
  function removeUnit(v) { world.remove(v.g); units.delete(v.id); v.g.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o === v.lb) o.material.map.dispose(); if (o.material) o.material.dispose(); }); }

  // ---------- particles ----------
  function bit(kind, at, o = {}) {
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex['_' + kind], color: o.c || '#fff', transparent: true, depthWrite: false, blending: o.add ? T.AdditiveBlending : T.NormalBlending })); s.position.copy(at); s.renderOrder = 12;
    s.userData = { v: o.v || new T.Vector3(), life: o.life || 600, t: 0, a: o.s || 0.5, z: o.e === undefined ? 0 : o.e, g: o.g || 0, o: o.o || 1 }; s.scale.setScalar(o.s || 0.5); world.add(s); bits.push(s); return s;
  }
  const burst = (at, n, kind, c, o = {}) => { for (let i = 0; i < (calm ? n / 3 : n); i++) { const a = Math.random() * 6.3, sp = (o.sp || 3) * (0.4 + Math.random()); bit(kind, at, { c: Array.isArray(c) ? c[i % c.length] : c, v: new T.Vector3(Math.cos(a) * sp, (o.up || 2) * Math.random(), Math.sin(a) * sp), s: (o.s || 0.35) * (0.6 + Math.random() * 0.8), life: 350 + Math.random() * 450, g: o.g === undefined ? 5 : o.g, add: o.add }); } };
  function screen(v) { const q = v.clone().project(cam); return [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]; }
  function say(at, text, cls) { const [x, y] = screen(at), d = document.createElement('div'); d.className = 'pop ' + cls; d.textContent = text; d.style.left = x + 'px'; d.style.top = y + 'px'; over.append(d); setTimeout(() => d.remove(), 1100); }
  const headOf = v => v.g.position.clone().add(new T.Vector3(0, v.size * 1.15 + v.lift, 0));
  const flash = (o, ms = 220, c = '#ffffff') => { o.userData.fc.value.set(c); return tween(ms, t => (o.userData.fl.value = 1 - t), ease.in).then(() => (o.userData.fl.value = 0)); };
  function redden() { over.classList.remove('gore'); void over.offsetWidth; over.classList.add('gore'); }

  // ---------- event playback ----------
  const SHOT = { peeper: ['#ff3b2a', 0], jack: ['#2a2430', 3.2], waxy: ['#ffa02e', 0.8], chill: ['#a7efff', 0.5] };
  const spot = i => { const u = [...units.values()].find(v => v.u.at === i); return u || hearts.find(h => h.at === i); };
  const face = (v, to) => { const r = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), d = to.clone().sub(v.g.position).dot(r); if (Math.abs(d) > 0.2) v.dir = Math.sign(d); };
  const PLAY = {
    async summon(e) {
      const v = addUnit(e.u); Sfx.play('summon'); v.sx = v.sy = 0.01; const p = v.g.position;
      for (const b of beams) if (b.at === e.u.at) b.kick = 1;
      burst(p.clone().setY(0.3), 14, 'puff', '#fff', { sp: 3.4, g: 1, s: 0.5 }); burst(p.clone().setY(1), 10, 'star', TEAM[e.u.p], { add: 1, sp: 2, up: 5, g: 2 });
      await tween(380, t => { v.sy = t; v.sx = 2 - t < 0.01 ? 1 : 0.6 + 0.4 * t; v.hop = (1 - t) * 1.6; }, ease.back); v.sx = v.sy = 1; v.hop = 0;
    },
    async move(e) {
      const v = units.get(e.id);
      for (let k = 1; k < e.path.length; k++) {
        const a = pos(e.path[k - 1]), b = pos(e.path[k]); face(v, b); if (!v.lift) Sfx.play('step');
        await tween(v.lift ? 130 : 165, t => { v.g.position.lerpVectors(a, b, t); const h = Math.sin(t * Math.PI); v.hop = v.lift ? 0.2 * h : 0.42 * h; v.sy = 0.93 + 0.14 * h; v.sx = 1.05 - 0.1 * h; }, ease.lin);
        if (!v.lift) bit('puff', b.clone().setY(0.15), { s: 0.5, e: 0.1, life: 340, o: 0.8, v: new T.Vector3(0, 0.6, 0) });
      }
      v.sx = v.sy = 1; v.hop = 0; v.u.at = e.path[e.path.length - 1];
    },
    async attack(e) {
      const v = units.get(e.id), to = pos(e.to), from = v.g.position.clone(), dir = to.clone().sub(from), d = dir.length(); dir.normalize(); face(v, to);
      await tween(150, t => { v.off.copy(dir).multiplyScalar(-0.35 * t); v.sx = 1 + 0.14 * t; v.sy = 1 - 0.14 * t; });
      if (d > 2 && SHOT[e.k]) {
        const [c, arc] = SHOT[e.k], a = from.clone().setY(1.5), b = to.clone().setY(0.9); Sfx.play(e.k === 'peeper' ? 'zap' : 'throw');
        tween(160, t => { v.off.copy(dir).multiplyScalar(-0.35 * (1 - t)); v.sx = v.sy = 1; });
        if (e.k === 'peeper') { for (let k = 0; k < 16; k++) bit('dot', a.clone().lerp(b, k / 15), { c, add: 1, s: 0.75, life: 260 }); await wait(110); }
        else { const s = bit('dot', a, { c, s: 0.8, e: 0.8, life: 9e9, add: e.k !== 'jack' }); let n = 0; await tween(130 + d * 55, t => { s.position.lerpVectors(a, b, t); s.position.y += arc * Math.sin(t * Math.PI); if (n++ % 2) bit('puff', s.position, { c: e.k === 'jack' ? '#fff' : c, s: 0.3, life: 260, o: 0.7 }); }, ease.lin); s.userData.t = 9e9; if (e.k === 'jack') { burst(b, 18, 'puff', ['#ffcf4a', '#ff7a1c', '#fff'], { sp: 5, s: 0.6 }); shake = 0.3; Sfx.play('boom'); } }
      } else {
        await tween(95, t => { v.off.copy(dir).multiplyScalar(-0.35 + 1.25 * t); v.sx = 1.14 - 0.24 * t; v.sy = 0.86 + 0.24 * t; }, ease.in);
        Sfx.play('hit'); burst(to.clone().setY(1), 7, 'star', '#fff6b0', { add: 1, sp: 4 });
        const s = v.off.clone(); wait(70).then(() => tween(230, t => { v.off.copy(s).multiplyScalar(1 - t); v.sx = v.sy = 1; }));
      }
    },
    async hurt(e) {
      const v = units.get(e.id); v.u.hp = e.hp; paint(v); const at = headOf(v);
      say(at, '\u2212' + e.n, e.why === 'poison' ? 'green' : 'red'); flash(v.body, 260, e.why === 'poison' ? '#9be35a' : '#ffffff');
      burst(v.g.position.clone().setY(0.9), 9, 'dot', e.why === 'poison' ? '#8bd450' : ['#e8283a', '#ff6a4a'], { sp: 3.2, s: 0.3 }); shake = Math.max(shake, 0.12 + e.n / 2600);
      if (e.why) Sfx.play(e.why === 'poison' ? 'poison' : 'hit');
      const d = v.dir; tween(260, t => (v.off.x = -d * 0.22 * Math.sin(t * Math.PI * 3) * (1 - t)), ease.lin); await wait(e.why ? 240 : 90);
    },
    async die(e) {
      const v = units.get(e.id), p = v.g.position.clone(); redden(); shake = e.boom ? 0.5 : 0.25; Sfx.play(e.boom ? 'boom' : 'die'); v.lb.visible = false;
      if (e.boom) burst(p.clone().setY(0.8), 26, 'puff', ['#ffcf4a', '#ff5a1c', '#fff'], { sp: 6, s: 0.75 });
      await tween(150, t => { v.sx = 1 + 0.5 * t; v.sy = 1 - 0.8 * t; }, ease.in); removeUnit(v);
      burst(p.clone().setY(0.6), 12, 'puff', ['#fff', '#cfd2da'], { sp: 3, g: 0, s: 0.6 });
      const g = cutout('_grave', 1.25); g.rotation.y = yaw; g.position.copy(p); world.add(g);
      tween(190, t => g.scale.set(1, t, 1), ease.back).then(() => wait(520)).then(() => tween(300, t => (g.position.y = -2 * t), ease.in)).then(() => { world.remove(g); g.geometry.dispose(); g.material.dispose(); });
      await wait(170);
    },
    async heart(e) {
      const h = hearts[e.p]; h.hp = e.hp; h.lb.userData.draw(e.hp, E.HEART, e.p); say(h.g.position.clone().setY(3), '\u2212' + e.n, 'red big'); Sfx.play('glass'); redden(); shake = 0.45; flash(h.body, 380);
      burst(h.g.position.clone().setY(1.2), 16, 'star', ['#fff', e.p ? '#ffb13d' : '#8fe3ff'], { sp: 4.5, s: 0.4 });
      await tween(330, t => { h.sx = 1 + 0.14 * Math.sin(t * 14) * (1 - t); h.body.rotation.z = 0.12 * Math.sin(t * 18) * (1 - t); }, ease.lin); h.sx = 1;
      if (!e.hp) { Sfx.play('boom'); burst(h.g.position.clone().setY(1.2), 46, 'star', ['#fff', TEAM[e.p], '#ff4a3a'], { sp: 8, up: 7, s: 0.6 }); shake = 0.8; h.g.visible = false; await wait(700); }
    },
    async heal(e) { const v = units.get(e.id); v.u.hp = e.hp; paint(v); say(headOf(v), '+' + e.n, 'heal'); Sfx.play('heal'); burst(v.g.position.clone().setY(0.6), 8, 'star', '#8dffa8', { add: 1, sp: 1.2, up: 4, g: -1 }); await wait(160); },
    async status(e) { const v = units.get(e.id); if (e.s === 'frozen') { v.u.frozen = 1; burst(v.g.position.clone().setY(1), 14, 'star', '#c9f6ff', { sp: 2.4, add: 1 }); Sfx.play('freeze'); say(headOf(v), 'Frozen', 'ice'); } else { v.u.poison = 3; say(headOf(v), 'Poisoned', 'green'); } paint(v); await wait(140); },
    async thaw(e) { const v = units.get(e.id); if (v) { v.u.frozen = 0; paint(v); } },
    async shove(e) { const v = units.get(e.id), a = v.g.position.clone(), b = pos(e.to); v.u.at = e.to; await tween(200, t => v.g.position.lerpVectors(a, b, t)); },
    async lock(e) { const o = locks[e.at]; if (o) world.remove(o); const m = setLock(e.at, e.p); Sfx.play('lock'); burst(pos(e.at).setY(0.3), 10, 'star', TEAM[e.p], { add: 1, sp: 3, up: 3 }); await tween(240, t => m.scale.setScalar(t), ease.back); }
  };
  function setLock(i, o) { const m = lockDecal(o); m.position.copy(pos(i)).setY(0.025); if (yaw) m.rotation.z = yaw; world.add(m); locks[i] = m; return m; }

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
    for (const w of tweens.slice()) { w.t += dt * api.speed; const k = Math.min(1, w.t / w.ms); w.fn(w.e(k)); if (k === 1) { tweens.splice(tweens.indexOf(w), 1); w.done(); } }
    for (const v of units.values()) {
      const s = calm ? 0 : Math.sin(clock * 2.4 + v.ph), still = v.u.frozen ? 0 : 1;
      v.body.rotation.y = yaw; v.body.scale.set(v.dir * v.sx * (1 - s * 0.012 * still), v.sy * (1 + s * 0.028 * still), 1); v.body.position.set(v.off.x, v.hop + v.lift + (v.lift ? s * 0.09 : 0), v.off.z); v.sh.position.x = v.off.x; v.sh.position.z = v.off.z;
      v.ring.material.opacity = v.ready ? 0.75 + 0.25 * Math.sin(clock * 5) : 0.55; v.ring.scale.setScalar(v.ready ? 1.06 + 0.05 * Math.sin(clock * 5) : 1);
    }
    for (const h of hearts) { const beat = calm ? 0 : Math.max(0, Math.sin(clock * 3.6 + h.p)) ** 6; h.body.rotation.y = yaw; h.body.scale.set(h.sx * (1 + beat * 0.035), 1 + beat * 0.035, 1); h.glow.material.opacity = 0.42 + beat * 0.25; }
    for (const b of beams) { b.kick = Math.max(0, (b.kick || 0) - dt / 500); b.userData.b.material.opacity = 0.28 + 0.08 * Math.sin(clock * 2) + b.kick * 0.6 + (b.hot ? 0.35 : 0); }
    for (const m of pulse) m.material.opacity = m.userData.o * (0.75 + 0.25 * Math.sin(clock * 5));
    for (const s of bits.slice()) { const d = s.userData; d.t += dt; const k = d.t / d.life; if (k >= 1) { world.remove(s); s.material.dispose(); bits.splice(bits.indexOf(s), 1); continue; } d.v.y -= d.g * dt / 1000; s.position.addScaledVector(d.v, dt / 1000); if (s.position.y < 0.05) s.position.y = 0.05; s.scale.setScalar(Math.max(0.001, d.a + (d.z - d.a) * k)); s.material.opacity = d.o * (1 - k * k); }
    shake = Math.max(0, shake - dt / 700); const q = calm ? 0 : shake * 0.5;
    aim(fit.t.clone().add(pan).add(new T.Vector3((Math.random() - 0.5) * q, 0, (Math.random() - 0.5) * q)), fit.d / zoom); renderer.render(scene, cam);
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
  let lit = {}; const masks = {};
  // Is there ink at this spot of the picture, give or take a fingertip?
  function inked(name, uv) {
    const m = masks[name] || (masks[name] = (() => { const c = cv(24, 24), g = c.getContext('2d'); g.drawImage(tex[name].image, 0, 0, 24, 24); return g.getImageData(0, 0, 24, 24).data; })());
    return m[(Math.min(23, (1 - uv.y) * 24 | 0) * 24 + Math.min(23, uv.x * 24 | 0)) * 4 + 3] > 40;
  }
  function pick(x, y) {
const ray = new T.Raycaster(), all = [...units.values(), ...hearts], under = [], near = []; ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam);
    for (const h of ray.intersectObjects(all.map(v => v.body))) { const v = all.find(v => v.body === h.object), i = v.u ? v.u.at : v.at; if (inked(v.body.userData.name, h.uv)) under.push(i); else if (h.uv.x > 0.14 && h.uv.x < 0.86 && h.uv.y < 0.9) near.push(i); }
    const foe = i => lit[i] === 'hit' || lit[i] === 'far', body = under.find(foe) ?? under.find(i => lit[i] !== 'sel'); if (body !== undefined) return body;
    const g = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3()); let best = -1, bd = 1.05;
    if (g) for (let i = 0; i < E.W * E.H; i++) if (E.at(map, i) !== ' ') { const d = pos(i).distanceTo(g); if (d < bd) { bd = d; best = i; } }
    return lit[best] ? best : near.find(foe) ?? near[0] ?? under[0] ?? best;
  }

  const LOOK = { go: ['#fffbd6', 0.34], hit: ['#ff2f2a', 0.62], far: ['#ff6a3a', 0.4], spawn: ['#ffffff', 0.5], sel: ['#ffffff', 0.5] };
  const api = {
    speed: 1, onTap: null, TEAM,
    async init(c, o) {
      canvas = c; over = o; renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); renderer.outputColorSpace = T.LinearSRGBColorSpace;
      scene = new T.Scene(); cam = new T.PerspectiveCamera(17, 1, 1, 200); world = new T.Group(); scene.add(world); tex._dot = softDot(); tex._puff = puffTex(); tex._star = starTex();
      await Promise.all([...Art.keys.map(k => loadImg(k, Art.creature(k))), loadImg('_h0', Art.heart(0)), loadImg('_h1', Art.heart(1)), loadImg('_grave', Art.grave())]);
      listen(); new ResizeObserver(resize).observe(canvas); requestAnimationFrame(frame);
    },
    inset(v) { inset = v; if (map) resize(); },
    load(s) {
      tweens = []; bits = []; units.clear(); locks = {}; hearts = []; beams = []; tiles = []; pulse = []; zoom = 1; pan.set(0, 0, 0);
      scene.remove(world); world.traverse(o => { if (o.geometry && !o.isSprite) o.geometry.dispose(); if (o.material) { if (o.material.map && !Object.values(tex).includes(o.material.map)) o.material.map.dispose(); o.material.dispose(); } }); world = new T.Group(); scene.add(world);
      map = s.map; theme = THEMES[map]; scene.background = new T.Color(theme.far); const rnd = rand(map.length * 977 + 5);
      world.add(floor(theme, rnd), furnish(theme, rnd));
      const hex = new T.CircleGeometry(0.93, 6); hex.rotateZ(Math.PI / 6);
      for (let i = 0; i < E.W * E.H; i++) { const t = E.at(map, i); if (t === ' ') continue; const m = new T.Mesh(hex, new T.MeshBasicMaterial({ transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.copy(pos(i)).setY(0.035); m.visible = false; m.userData.at = i; world.add(m); tiles[i] = m; }
      for (const i in s.locks) setLock(+i, s.locks[i]);
      for (const p of [0, 1]) {
        for (const i of E.holes(map, p)) { const b = keyhole(p); b.at = i; b.position.copy(pos(i)); world.add(b); beams.push(b); }
        const g = new T.Group(), body = cutout('_h' + p, 2.3), lb = label(2.3), glow = new T.Sprite(new T.SpriteMaterial({ map: tex._dot, color: TEAM[p], transparent: true, depthWrite: false, blending: T.AdditiveBlending })), at = E.heartTile(s, p);
        glow.scale.setScalar(5.4); glow.position.y = 1.2; lb.position.y = 3.7; g.add(blob(0.95), glow, body, lb); g.position.copy(pos(at)); world.add(g); lb.userData.draw(s.P[p].heart, E.HEART, p); hearts.push({ p, at, g, body, lb, glow, sx: 1 });
      }
      for (const u of s.units) addUnit(u);
      resize();
    },
    // Plays events in order. `before` lets the page react (banner, counters).
    async play(evs, before) { for (const e of evs) { if (before) await before(e); if (PLAY[e.t]) await PLAY[e.t](e); } },
    sync(s, canAct) {
      for (const u of s.units) { const v = units.get(u.id); if (!v) { addUnit(u); continue; } v.u = { ...u }; paint(v); v.g.position.copy(pos(u.at)); v.ready = canAct(u); }
      for (const v of [...units.values()]) if (!s.units.some(u => u.id === v.id)) removeUnit(v);
    },
    rest() { for (const v of units.values()) v.ready = false; },
    light(o) { lit = o || {}; pulse = []; for (const m of tiles) if (m) { const k = LOOK[lit[m.userData.at]]; m.visible = !!k; if (k) { m.material.color.set(k[0]); m.material.opacity = m.userData.o = k[1]; if (lit[m.userData.at] !== 'go') pulse.push(m); } } for (const b of beams) b.hot = lit[b.at] === 'spawn'; },
    look(i) { if (zoom > 1.05 && i >= 0) { const a = pan.clone(), b = pos(i).sub(fit.t).multiplyScalar(0.8); tween(260, t => { pan.lerpVectors(a, b, t); clampPan(); }); } },
    stop() { map = null; tweens = []; },
    where: (i, up = 0) => screen(pos(i).setY(up)), wait
  };
  window.Scene = api;
})();
