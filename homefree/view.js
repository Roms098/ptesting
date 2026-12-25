/* Home Free: everything you see. All of it is drawn in code; there are no image or model files. */
const View = (() => {
'use strict';
const { W, D, H, PIECES, SPOTS, DOORS, PLAN, roomAt, isWall } = Sim, T = THREE;
const DOOR_H = 2.1;
let renderer, scene, cam, candle, flame, glow, smoke, light, fill, it, kidPool = [], shelf = [], marks = {}, dust, pend, quality = 2, moonMat, candleMats, skinMats;
const cv = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); return c; };
const tex = (w, h, f, rep) => { const t = new T.CanvasTexture(cv(w, h, f)); t.colorSpace = T.SRGBColorSpace; if (rep) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; return t; };
let sd = 7; const R = (a = 1, b) => { sd = (sd * 16807) % 2147483647; const r = sd / 2147483647; return b === undefined ? r * a : a + r * (b - a); };

// ---------- surfaces ----------
const PAPER = { // paper, pattern, panelling, motif
  K: ['#9aa08a', '#7d8570', '#6c6a55', 'tile'], P: ['#8d8468', '#766d52', '#5b4a35', 'plain'], D: ['#6d3f3c', '#8a5a4b', '#3b2620', 'damask'], S: ['#3f5a4c', '#587462', '#38281d', 'stripe'],
  H: ['#8b7a4e', '#a08d5c', '#46311f', 'damask'], F: ['#8b7a4e', '#a08d5c', '#46311f', 'damask'], G: ['#8b7a4e', '#a08d5c', '#46311f', 'damask'], N: ['#8fa3a6', '#c2b68c', '#8a7f6a', 'stars'], B: ['#a9b3ad', '#8a9691', '#8fa09b', 'tile'],
  L: ['#5c5f7a', '#777a92', '#3a2a22', 'stripe'], M: ['#7d5a68', '#987484', '#412c26', 'rose'], C: ['#8d8d80', '#77776a', '#66614f', 'plain'], R: ['#a9834f', '#c5a066', '#6b4a30', 'stars'], T: ['#4e4632', '#625942', '#33241a', 'stripe'] };
function paper([base, ink, wood, motif]) {
  return tex(256, 640, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h); g.fillStyle = g.strokeStyle = ink;
    const rail = h * .66;
    if (motif === 'stripe') for (let x = 0; x < w; x += 64) { g.fillRect(x, 0, 26, rail); g.fillRect(x + 44, 0, 3, rail); }
    if (motif === 'tile') { g.lineWidth = 3; for (let y = 0; y < h; y += 42.6) { g.strokeRect(-2, y, w + 4, 42.6); for (let x = 0; x < w; x += 42.67) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 42.6); g.stroke(); } } }
    if (motif === 'damask') for (let y = 0, r = 0; y < rail; y += 64, r++) for (let x = r % 2 ? 64 : 0; x <= w; x += 128) { g.save(); g.translate(x, y); for (const s of [1, -1]) { g.save(); g.scale(s, 1); g.beginPath(); g.moveTo(0, -46); g.bezierCurveTo(34, -20, 8, 4, 40, 8); g.bezierCurveTo(30, 34, 14, 14, 0, 46); g.bezierCurveTo(10, 20, 22, 12, 0, -46); g.fill(); g.beginPath(); g.arc(44, -8, 5, 0, 7); g.fill(); g.restore(); } g.restore(); }
    if (motif === 'rose') for (let y = 20, r = 0; y < rail; y += 58, r++) for (let x = r % 2 ? 32 : 0; x <= w; x += 64) { for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(x + Math.cos(i * 1.047) * 8, y + Math.sin(i * 1.047) * 8, 6, 0, 7); g.fill(); } g.fillRect(x - 1, y + 10, 3, 24); }
    if (motif === 'stars') for (let y = 24, r = 0; y < rail; y += 52, r++) for (let x = r % 2 ? 42 : 0; x <= w; x += 85.33) { g.beginPath(); for (let i = 0; i < 10; i++) { const q = i % 2 ? 6 : 15, a = i * .628 - 1.57; g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); } g.fill(); }
    if (motif !== 'tile') { // panelling below the rail
      g.fillStyle = wood; g.fillRect(0, rail, w, h - rail);
      for (let x = 0; x < w; x += 64) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, rail, 3, h); g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x + 3, rail, 2, h); }
      g.fillStyle = 'rgba(255,230,190,.12)'; g.fillRect(0, rail, w, 9); g.fillStyle = 'rgba(0,0,0,.45)'; g.fillRect(0, rail + 9, w, 6);
    }
    g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(0, h - 34, w, 4); g.fillStyle = 'rgba(255,230,190,.07)'; g.fillRect(0, h - 30, w, 30);
    for (let i = 0; i < 26; i++) { const x = R(w), y = R(h), r = R(10, 60), q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(25,16,6,${R(.03, .14)})`); q.addColorStop(1, 'rgba(25,16,6,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); }
    const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(10,6,2,.5)'); q.addColorStop(.2, 'rgba(10,6,2,0)'); q.addColorStop(.85, 'rgba(10,6,2,0)'); q.addColorStop(1, 'rgba(10,6,2,.45)'); g.fillStyle = q; g.fillRect(0, 0, w, h);
  }, true);
}
const boards = () => tex(512, 512, (g, w, h) => {
  for (let i = 0; i < 8; i++) for (let y = -R(200); y < h; y += 260) {
    const l = R(24, 33); g.fillStyle = `hsl(${R(22, 30)},36%,${l}%)`; g.fillRect(i * 64, y, 64, 260);
    for (let k = 0; k < 12; k++) { g.fillStyle = `rgba(20,8,0,${R(.06, .2)})`; g.fillRect(i * 64 + R(62), y, R(1, 3), 260); }
    g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(i * 64, y, 64, 3);
  }
  for (let i = 0; i < 8; i++) { g.fillStyle = 'rgba(0,0,0,.65)'; g.fillRect(i * 64, 0, 3, h); }
}, true);
const checker = () => tex(256, 256, (g, w) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = (i + j) % 2 ? '#3a4140' : '#a8a692'; g.fillRect(i * 64, j * 64, 64, 64); g.strokeStyle = 'rgba(0,0,0,.4)'; g.strokeRect(i * 64, j * 64, 64, 64); } for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(30,20,8,${R(.03, .12)})`; g.beginPath(); g.arc(R(w), R(w), R(6, 34), 0, 7); g.fill(); } }, true);
const grain = () => tex(256, 256, (g, w, h) => { g.fillStyle = '#d6d2cc'; g.fillRect(0, 0, w, h); for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(30,15,5,${R(.04, .16)})`; g.fillRect(0, R(h), w, R(1, 3)); } }, true);
const plaster = () => tex(256, 256, (g, w, h) => { g.fillStyle = '#6f695c'; g.fillRect(0, 0, w, h); for (let i = 0; i < 60; i++) { const x = R(w), y = R(h), r = R(10, 50), q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(30,20,10,${R(.05, .22)})`); q.addColorStop(1, 'rgba(30,20,10,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r); } g.strokeStyle = 'rgba(20,12,4,.5)'; for (let i = 0; i < 3; i++) { g.beginPath(); let x = R(w), y = R(h); g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo(x += R(-18, 22), y += R(-14, 20)); g.stroke(); } }, true);
const softDot = (c) => tex(64, 64, g => { const q = g.createRadialGradient(32, 32, 0, 32, 32, 32); q.addColorStop(0, c || 'rgba(255,255,255,1)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 64, 64); });

// ---------- one mesh per surface: everything that never moves is baked together ----------
class Bake {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; }
  quad(a, b, c, d, n, uv, col) { for (const [v, q] of [[a, 0], [b, 1], [c, 2], [a, 0], [c, 2], [d, 3]]) { this.p.push(...v); this.n.push(...n); this.u.push(...uv[q]); this.c.push(col.r, col.g, col.b); } }
  geo(g, m, col) {
    g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, v = new T.Vector3(), nm = new T.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.u.push(u.getX(i), u.getY(i)); this.c.push(col.r, col.g, col.b); }
  }
  mesh(mat, cast) { const g = new T.BufferGeometry(); for (const [k, a, s] of [['position', this.p, 3], ['normal', this.n, 3], ['uv', this.u, 2], ['color', this.c, 3]]) g.setAttribute(k, new T.Float32BufferAttribute(a, s)); const m = new T.Mesh(g, mat); m.castShadow = !!cast; m.receiveShadow = true; scene.add(m); return m; }
}
const col = {}, C = h => col[h] || (col[h] = new T.Color(h));
const WHITE = new T.Color(1, 1, 1);

function buildHouse() {
  const walls = {}, floors = { wood: new Bake(), tile: new Bake() }, ceil = new Bake(), trim = new Bake();
  const wallQuad = (room, x0, z0, x1, z1, n, y0, y1, u0, u1) => { const b = walls[room] || (walls[room] = new Bake()); b.quad([x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0], n, [[u0, y0 / H], [u1, y0 / H], [u1, y1 / H], [u0, y1 / H]], WHITE); };
  const t = .08;
  for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) {
    const r = PLAN[z][x], f = 'KB'.includes(r) || r === 'C' || r === 'P' ? floors.tile : floors.wood;
    f.quad([x, 0, z + 1], [x + 1, 0, z + 1], [x + 1, 0, z], [x, 0, z], [0, 1, 0], [[x / 2, -(z + 1) / 2], [(x + 1) / 2, -(z + 1) / 2], [(x + 1) / 2, -z / 2], [x / 2, -z / 2]], WHITE);
    ceil.quad([x, H, z], [x + 1, H, z], [x + 1, H, z + 1], [x, H, z + 1], [0, -1, 0], [[x / 3, z / 3], [(x + 1) / 3, z / 3], [(x + 1) / 3, (z + 1) / 3], [x / 3, (z + 1) / 3]], WHITE);
    const side = (kind, wx, wz, a, b, n) => { const w = isWall(kind, wx, wz), other = kind === 'h' ? roomAt(x, wz === z ? z - 1 : z + 1) : roomAt(wx === x ? x - 1 : x + 1, z); if (w || other !== r) wallQuad(r, a[0], a[1], b[0], b[1], n, w ? 0 : DOOR_H, H, 0, 1); };
    side('h', x, z, [x, z + t], [x + 1, z + t], [0, 0, 1]); side('h', x, z + 1, [x + 1, z + 1 - t], [x, z + 1 - t], [0, 0, -1]);
    side('v', x, z, [x + t, z + 1], [x + t, z], [1, 0, 0]); side('v', x + 1, z, [x + 1 - t, z], [x + 1 - t, z + 1], [-1, 0, 0]);
  }
  const box = (x, y, z, w, h, d, c) => trim.geo(new T.BoxGeometry(w, h, d), new T.Matrix4().makeTranslation(x, y, z), C(c));
  for (const [k, x, z, l] of DOORS) { // frames, and a door standing open against the wall
    const a = '#3a281b', y = DOOR_H, big = l > 1;
    if (k === 'h') { for (const q of [x + .03, x + l - .03]) box(q, y / 2, z, .12, y, .26, a); box(x + l / 2, y + .04, z, l + .16, .14, .28, a); if (!big) { box(x + 1.42, 1.02, z + .13, .8, 2.0, .045, '#4a3322'); box(x + 1.42, 1.5, z + .16, .56, .7, .02, '#3a281b'); box(x + 1.42, .55, z + .16, .56, .7, .02, '#3a281b'); box(x + 1.74, 1, z + .19, .05, .05, .06, '#b08a3e'); } }
    else { for (const q of [z + .03, z + l - .03]) box(x, y / 2, q, .26, y, .12, a); box(x, y + .04, z + l / 2, .28, .14, l + .16, a); }
  }
  for (const r in walls) walls[r].mesh(new T.MeshLambertMaterial({ map: paper(PAPER[r]) }));
  floors.wood.mesh(new T.MeshLambertMaterial({ map: boards() })); floors.tile.mesh(new T.MeshLambertMaterial({ map: checker() }));
  ceil.mesh(new T.MeshLambertMaterial({ map: plaster() }));
  return trim;
}

// ---------- windows: a cold square of night, and its light on the floor ----------
const WINDOWS = [[4.75, 0, 's'], [13.6, 0, 's'], [21, 0, 's'], [24, 1.6, 'w'], [24, 3.8, 'w'], [24, 7, 'w'], [24, 12.85, 'w'], [24, 17.6, 'w'], [0, 11.6, 'e'], [0, 18.6, 'e'], [12.6, 20, 'n'], [22.8, 20, 'n']];
function buildWindows() {
  const pane = tex(128, 192, (g, w, h) => {
    const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#5f7fa6'); q.addColorStop(1, '#1d2b41'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#0b121d'; g.lineCap = 'round'; const br = (x, y, a, l, t) => { if (l < 6) return; const X = x + Math.cos(a) * l, Y = y + Math.sin(a) * l; g.lineWidth = t; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); br(X, Y, a + R(.2, .7), l * .72, t * .65); br(X, Y, a - R(.2, .7), l * .72, t * .65); };
    br(20, h, -1.3, 56, 8); g.fillStyle = '#2a1d14'; g.fillRect(0, 0, w, 7); g.fillRect(0, h - 9, w, 9); g.fillRect(0, 0, 7, h); g.fillRect(w - 7, 0, 7, h); g.fillRect(w / 2 - 3, 0, 6, h); g.fillRect(0, h * .45, w, 6);
  });
  const patch = tex(128, 128, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.filter = 'blur(4px)'; g.fillStyle = '#7fa6dd'; for (const [x, y, a, b] of [[14, 12, 46, 44], [68, 12, 46, 44], [14, 64, 46, 52], [68, 64, 46, 52]]) g.fillRect(x, y, a, b); g.filter = 'none'; const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,.85)'); g.fillStyle = q; g.fillRect(0, 0, w, h); });
  const pm = new T.MeshBasicMaterial({ map: pane }); moonMat = new T.MeshBasicMaterial({ map: patch, blending: T.AdditiveBlending, transparent: true, opacity: .3, depthWrite: false });
  for (const [x, z, f] of WINDOWS) {
    const [fx, fz] = Sim.DIR[f], ry = Math.atan2(fx, fz);
    const m = new T.Mesh(new T.PlaneGeometry(1, 1.4), pm); m.position.set(x + fx * .095, 1.6, z + fz * .095); m.rotation.y = ry; scene.add(m);
    const p = new T.Mesh(new T.PlaneGeometry(1.5, 2.3), moonMat); p.rotation.set(-Math.PI / 2, 0, ry + Math.PI, 'YXZ'); p.rotation.set(-Math.PI / 2, 0, 0); const g = new T.Group(); g.rotation.y = ry + Math.PI; p.position.y = 0; g.add(p); g.position.set(x + fx * 1.75, .012, z + fz * 1.75); scene.add(g);
  }
}

// ---------- furniture ----------
function buildFurniture(b) {
  const cloth = new Bake();
  for (const p of PIECES) {
    // local space: x across the front, z out of the front, origin on the floor at the middle
    const [fx, fz] = Sim.DIR[p.face], ry = Math.atan2(fx, fz), side = p.face === 'e' || p.face === 'w', w = side ? p.d : p.w, d = side ? p.w : p.d, h = p.h;
    const base = new T.Matrix4().makeRotationY(ry).setPosition(p.x + p.w / 2, 0, p.z + p.d / 2);
    const add = (g, x, y, z, c, rx, rz, bk) => (bk || b).geo(g, base.clone().multiply(new T.Matrix4().makeRotationFromEuler(new T.Euler(rx || 0, 0, rz || 0)).setPosition(x, y, z)), C(c));
    const box = (x, y, z, a, e, f, c, bk) => add(new T.BoxGeometry(a, e, f), x, y, z, c, 0, 0, bk);
    const cyl = (x, y, z, r0, r1, l, c, rx, rz) => add(new T.CylinderGeometry(r0, r1, l, 14), x, y, z, c, rx, rz);
    const ball = (x, y, z, r, c, bk) => add(new T.SphereGeometry(r, 12, 9), x, y, z, c, 0, 0, bk);
    const legs = (top, c, t = .07) => { for (const i of [-1, 1]) for (const j of [-1, 1]) box(i * (w / 2 - t), top / 2, j * (d / 2 - t), t, top, t, c); };
    const f = d / 2; // the front
    const doors = (c, dark, n = 2, y0 = .1) => { const dw = (w - .08) / n; for (let i = 0; i < n; i++) { const x = -w / 2 + .04 + dw * (i + .5), H0 = h - y0 - .1; box(x, y0 + H0 / 2, f - .015, dw - .02, H0, .03, c); if (H0 > 1) { for (let k = 0; k < 9; k++) box(x, y0 + H0 * .52 + k * H0 * .05, f + .004, dw - .16, .022, .02, dark); box(x, y0 + H0 * .24, f + .002, dw - .16, H0 * .36, .012, dark); } ball(x + (i ? -1 : 1) * (dw / 2 - .06), y0 + H0 * .48, f + .025, .022, '#b8923f'); } };
    const K = {
      counter() { box(0, .42, -.02, w, .84, d - .06, '#75705a'); box(0, h - .03, 0, w, .06, d, '#b5ad97'); const n = Math.round(w / .5); for (let i = 0; i < n; i++) { box(-w / 2 + (i + .5) * w / n, .4, f - .035, w / n - .05, .62, .02, '#858067'); ball(-w / 2 + (i + .5) * w / n + .12, .6, f - .01, .02, '#b8923f'); } if (w > 1.5) { cyl(-.5, .99, 0, .13, .1, .18, '#6b4b2f'); cyl(.3, .92, -.1, .16, .1, .04, '#c9c2ae'); cyl(.3, .96, -.1, .16, .1, .04, '#c9c2ae'); } },
      sink() { box(0, .42, -.02, w, .84, d - .06, '#75705a'); box(0, h - .03, 0, w, .06, d, '#c8c6bb'); box(0, h + .002, 0, w * .7, .01, d * .6, '#33322e'); cyl(0, h + .15, -.22, .018, .018, .3, '#aaa'); cyl(0, h + .29, -.14, .016, .016, .18, '#aaa', 1.57); for (const i of [-1, 1]) { box(i * w / 4, .4, f - .03, w / 2 - .05, .64, .025, '#8f8a70'); ball(i * .08, .5, f, .022, '#b8923f'); } },
      stove() { box(0, h / 2, 0, w, h, d, '#26272a'); box(0, .42, f, w * .7, .4, .03, '#3a3b40'); cyl(0, .66, f + .04, .014, .014, w * .6, '#a08a55', 0, 1.57); for (const i of [-1, 1]) cyl(i * .2, h + .01, 0, .13, .13, .02, '#111'); cyl(-.2, h + .12, 0, .12, .13, .2, '#7b3f33'); cyl(.25, 1.8, -.2, .07, .07, 1.75, '#1c1d20'); },
      closet() { const c = p.x > 5 && p.x < 5.35 ? '#7f8f86' : h > 2.05 ? '#54361f' : '#6a553a', k = p.x > 5 && p.x < 5.35 ? '#66766d' : '#3a2413'; box(0, h / 2, -.02, w, h, d - .04, c); box(0, h - .03, .02, w + .04, .08, d + .04, c); box(0, .05, .01, w + .02, .1, d + .01, k); doors(c, k); },
      fridge() { box(0, h / 2, 0, w, h, d, '#b9b7a3'); box(0, 1.25, f + .01, w - .06, .98, .03, '#c8c6b2'); box(0, .38, f + .01, w - .06, .6, .03, '#c8c6b2'); cyl(-w / 2 + .12, 1.1, f + .06, .016, .016, .3, '#8f8d80'); },
      table() { legs(h - .05, '#5a3f28', .09); box(0, h - .03, 0, w, .06, d, '#6e4e32'); cyl(-.3, h + .02, .1, .14, .09, .03, '#d3ccb8'); cyl(.35, h + .09, -.1, .05, .06, .18, '#6e8a83'); },
      barrel() { cyl(0, h * .25, 0, .4, .33, h * .5, '#6b4a2c'); cyl(0, h * .75, 0, .33, .4, h * .5, '#6b4a2c'); for (const y of [.18, .5, .82]) cyl(0, y * h, 0, y === .5 ? .408 : .375, y === .5 ? .408 : .375, .05, '#2f2c28'); cyl(0, h + .01, 0, .35, .35, .04, '#8a6540'); },
      shelf() { const books = h > 2.1 || p.z > 11; box(0, h / 2, -f + .02, w, h, .04, '#2c1d13'); for (const i of [-1, 1]) box(i * (w / 2 - .02), h / 2, 0, .04, h, d, '#4a3220'); const n = 5; for (let k = 0; k <= n; k++) { const y = k * (h - .04) / n + .02; box(0, y, 0, w - .04, .035, d, '#4a3220'); if (k === n) break; for (let x = -w / 2 + .07; x < w / 2 - .08;) { if (books) { const t = R(.025, .06), e = R(.22, .33); if (R() > .1) box(x + t / 2, y + e / 2 + .02, 0, t - .004, e, d * .7, ['#6e2f2a', '#2f4a45', '#7a6433', '#39324d', '#80705a', '#29384f'][Math.floor(R(6))]); x += t; } else { const r = R(.05, .08), e = R(.12, .26); cyl(x + r, y + e / 2 + .02, 0, r, r, e, ['#8a6b3c', '#7d8a78', '#8f4a34', '#b8ad8e'][Math.floor(R(4))]); x += r * 2 + R(.02, .1); } } } if (p.x > 18 && p.x < 21 && p.z > 16 && p.z < 17) box(0, h / 2, -f - .01, w, h, .02, '#3a281b'); },
      crate() { box(0, h / 2, 0, w, h, d, '#7a5c38'); for (const y of [.06, h - .06]) for (const i of [-1, 1]) box(0, y, i * f, w + .02, .1, .03, '#5c4326'); },
      cloth() { box(0, h, 0, w + .04, .03, d + .04, '#b9ab8c', cloth); for (let i = 0; i < 26; i++) { const x = -w / 2 + (i + .5) * w / 26; for (const s of [-1, 1]) cloth.geo(new T.CylinderGeometry(.05, .075, .52, 6), base.clone().multiply(new T.Matrix4().makeTranslation(x, h - .26, s * (f - .02))), C(i % 2 ? '#a89a7c' : '#b9ab8c')); } for (let i = 0; i < 10; i++) for (const s of [-1, 1]) cloth.geo(new T.CylinderGeometry(.05, .075, .52, 6), base.clone().multiply(new T.Matrix4().makeTranslation(s * (w / 2 - .02), h - .26, -f + (i + .5) * d / 10)), C(i % 2 ? '#a89a7c' : '#b9ab8c')); legs(h, '#3c281a', .09); for (const x of [-1.1, -.35, .4, 1.1]) for (const s of [-1, 1]) { cyl(x, h + .025, s * .35, .13, .09, .02, '#cfc9b6'); } cyl(0, h + .2, 0, .02, .05, .36, '#a08140'); for (const x of [-.16, 0, .16]) { cyl(x, h + .42, 0, .018, .018, .14, '#d8cfb4'); } cyl(0, h + .35, 0, .012, .012, .34, '#a08140', 0, 1.57); },
      chair() { legs(.45, '#4a301d', .045); box(0, .46, 0, w, .05, d, '#5e3f27'); for (const i of [-1, 1]) box(i * (w / 2 - .03), .72, -f + .03, .05, .5, .05, '#4a301d'); for (const y of [.65, .78, .92]) box(0, y, -f + .03, w - .05, .06, .025, '#5e3f27'); },
      sideboard() { box(0, h / 2 + .05, 0, w, h - .1, d, '#4b2f1d'); box(0, h, 0, w + .05, .05, d + .03, '#5d3c25'); for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) { box((i - 1) * w / 3, .3 + k * .32, f, w / 3 - .06, .26, .025, '#5d3c25'); ball((i - 1) * w / 3, .3 + k * .32, f + .025, .02, '#b8923f'); } legs(.1, '#2c1b10'); box(-w / 4, h + .17, -.08, .2, .28, .03, '#a08140'); box(-w / 4, h + .17, -.062, .15, .22, .01, '#8c8069'); cyl(w / 4, h + .14, 0, .05, .08, .24, '#4b6b70'); },
      fire() { box(0, h / 2, -.1, w, h, d - .2, '#6d6558'); box(-w / 2 + .18, h / 2, .06, .34, h, .32, '#7d7566'); box(w / 2 - .18, h / 2, .06, .34, h, .32, '#7d7566'); box(0, h - .03, .05, w + .2, .09, d + .02, '#8b8373'); box(0, h - .2, .06, w, .26, .32, '#7d7566'); box(0, .42, .03, w - .7, .82, .03, '#0b0908'); for (let i = 0; i < 3; i++) cyl((i - 1) * .16, .1 + (i % 2) * .08, .1, .05, .05, .5, '#2b1c12', 0, 1.45); cyl(-.5, h + .12, .05, .04, .07, .2, '#a08140'); cyl(.5, h + .12, .05, .04, .07, .2, '#a08140'); box(0, h + .55, -f + .03, .9, .8, .04, '#6b5128'); box(0, h + .55, -f + .055, .74, .64, .02, '#2a2620'); },
      desk() { box(0, h - .03, 0, w, .06, d, '#4c2f1c'); for (const i of [-1, 1]) { box(i * (w / 2 - .2), h / 2, 0, .38, h - .06, d - .06, '#432817'); for (let k = 0; k < 3; k++) box(i * (w / 2 - .2), .16 + k * .22, f - .02, .32, .18, .02, '#5a3a24'); } box(0, h / 2, -f + .05, w - .7, h - .1, .04, '#38210f'); box(.1, h + .005, .1, .42, .008, .3, '#d6cdb2'); box(-.15, h + .012, .05, .3, .008, .22, '#c4b99a'); cyl(.7, h + .14, -.2, .02, .08, .26, '#a08140'); add(new T.CylinderGeometry(.08, .17, .14, 12, 1, true), .7, h + .33, -.2, '#3f6b4f'); },
      curtain() { cyl(0, h - .02, .1, .02, .02, w + .3, '#a08140', 0, 1.57); const n = 15, c = p.z < 5 ? ['#5b2b2c', '#71393a'] : ['#35495c', '#46607a']; for (let i = 0; i < n; i++) cloth.geo(new T.CylinderGeometry(.05, .075, h - .08, 8), base.clone().multiply(new T.Matrix4().makeTranslation(-w / 2 + (i + .5) * w / n, h / 2 - .02, f - .1 + Math.sin(i * 2.1) * .03)), C(c[i % 2])); },
      armchair() { const c = '#5d4a33'; box(0, .24, 0, w, .3, d, c, cloth); box(0, .45, .05, w - .3, .16, d - .15, '#6e593f', cloth); box(0, .68, -f + .1, w - .1, .66, .2, c, cloth); for (const i of [-1, 1]) box(i * (w / 2 - .08), .45, 0, .16, .4, d, c, cloth); },
      coats() { box(0, 1.78, -f + .05, w, .12, .05, '#4a301d'); for (let i = 0; i < 5; i++) { const x = -w / 2 + .14 + i * w / 5.4, c = ['#3c3a33', '#6a4b2f', '#46505a', '#59322e', '#4d4a3a'][i]; cloth.geo(new T.CylinderGeometry(.08, .19, 1.35, 9), base.clone().multiply(new T.Matrix4().makeScale(1, 1, .9).setPosition(x, 1.02, .02 + (i % 2) * .05)), C(c)); ball(x, 1.68, .02, .09, c, cloth); } for (const x of [-.4, .1, .35]) box(x, .06, .08, .1, .11, .26, '#1f1812'); },
      side() { legs(h - .03, '#3e2817', .04); box(0, h - .02, 0, w, .05, d, '#573823'); box(0, h - .1, 0, w - .06, .1, d - .05, '#492d1b'); cyl(-.25, h + .1, 0, .06, .04, .16, '#7c8f93'); for (let i = 0; i < 4; i++) cyl(-.25 + (i - 1.5) * .025, h + .3, (i % 2) * .03, .005, .005, .28, '#5c5033', .1 * (i - 1.5), .12 * (i - 1.5)); box(.2, h + .1, -.05, .16, .2, .02, '#a08140'); },
      bed() { const c = h > .57 ? '#4a2d1a' : '#7e8c86', l = side ? w : w; box(0, h - .16, 0, w, .1, d, c); for (const i of [-1, 1]) for (const j of [-1, 1]) box(i * (w / 2 - .04), h / 2, j * (d / 2 - .04), .08, h, .08, c); const big = h > .57, hx = big ? 0 : -w / 2 + .03; box(0, h + .04, 0, w - .06, .24, d - .06, '#c8bfa8', cloth); if (big) { box(w / 2 - .03, .75, 0, .07, 1.3, d, c); box(-w / 2 + .03, .5, 0, .07, .8, d, c); box(-.2, h + .13, 0, w - .5, .12, d + .02, '#6f4350', cloth); for (const j of [-1, 1]) box(w / 2 - .35, h + .22, j * d / 4, .42, .13, d / 2 - .2, '#d5cdb8', cloth); } else { box(-w / 2 + .03, .6, 0, .06, 1.05, d, c); box(w / 2 - .03, .42, 0, .06, .7, d, c); box(.2, h + .12, 0, w - .6, .12, d + .02, '#4f6b7d', cloth); box(-w / 2 + .35, h + .2, 0, .4, .12, d - .25, '#d5cdb8', cloth); } },
      crib() { for (const j of [-1, 1]) { box(0, h, j * (f - .02), w, .04, .04, '#b0a78e'); box(0, .3, j * (f - .02), w, .04, .04, '#b0a78e'); for (let i = 0; i <= 10; i++) cyl(-w / 2 + .03 + i * (w - .06) / 10, .6, j * (f - .02), .011, .011, .62, '#b0a78e'); } for (const i of [-1, 1]) box(i * (w / 2 - .02), h / 2, 0, .04, h, d, '#a0977e'); box(0, .36, 0, w - .08, .12, d - .08, '#cfc7b0', cloth); },
      dollhouse() { box(0, .4, 0, w, .8, d, '#8f8468'); add(new T.CylinderGeometry(.02, .5, .32, 4, 1), 0, h - .06, 0, '#5b3330'); for (const x of [-.2, .05]) for (const y of [.25, .58]) box(x, y, f, .13, .16, .01, '#1a1712'); box(.24, .15, f, .11, .24, .01, '#5b3330'); },
      tub() { box(0, .34, 0, w, .5, d, '#b9bdb4'); box(0, .585, 0, w + .04, .04, d + .04, '#d0d3c9'); box(0, .6, 0, w - .2, .02, d - .2, '#252a29'); for (const i of [-1, 1]) for (const j of [-1, 1]) ball(i * (w / 2 - .2), .06, j * (d / 2 - .15), .07, '#a08140'); cyl(0, 2.15, f, .014, .014, w + .1, '#8d9390', 0, 1.57); for (let i = 0; i < 13; i++) if (i < 6 || i > 7) cloth.geo(new T.CylinderGeometry(.045, .075, 1.75, 7), base.clone().multiply(new T.Matrix4().makeTranslation(-w / 2 + (i + .5) * w / 13, 1.27, f + Math.sin(i * 1.7) * .02)), C(i % 2 ? '#9aa79f' : '#acb8b0')); },
      basin() { cyl(0, .4, -.05, .07, .12, .8, '#c3c6bc'); cyl(0, h - .06, 0, .27, .16, .16, '#d0d3c9'); cyl(0, h + .021, 0, .2, .2, .01, '#4a4f4c'); box(0, 1.55, -f + .02, .5, .7, .03, '#6a5a3c'); box(0, 1.55, -f + .037, .42, .62, .01, '#20292c'); },
      toilet() { box(0, .62, -f + .1, w - .06, .36, .19, '#c9ccc2'); cyl(0, .2, .06, .14, .1, .4, '#c9ccc2'); cyl(0, .42, .07, .21, .16, .08, '#d3d6cc'); cyl(0, .47, .07, .21, .21, .03, '#5c432b'); },
      clock() { const c = '#4b2a16', k = '#321a0c'; box(0, .2, 0, w * .86, .4, d, c); box(0, 1.05, 0, w * .56, 1.4, d * .72, c); box(0, 1.02, d * .36, w * .36, 1.1, .02, '#120c07'); box(0, 2, 0, w * .76, .62, d * .9, c); box(0, 2.33, 0, w * .9, .08, d, k); add(new T.CylinderGeometry(.02, .3, .2, 4), 0, 2.42, 0, k); cyl(0, 2, d * .45 + .01, .235, .235, .03, '#b8923f', 1.57); cyl(0, 2, d * .45 + .025, .205, .205, .02, '#ddd3b4', 1.57); for (let i = 0; i < 12; i++) box(Math.sin(i * .5236) * .17, 2 + Math.cos(i * .5236) * .17, d * .45 + .038, .014, i % 3 ? .02 : .04, .006, '#1b130a'); },
      piano() { box(0, .78, 0, w, .3, d, '#17120f'); box(0, .95, -.12, w - .02, .035, d - .3, '#1e1713'); box(0, .8, f - .12, w - .12, .05, .2, '#d8d1bd'); for (let i = 0; i < 22; i++) if (i % 7 !== 2 && i % 7 !== 6) box(-w / 2 + .12 + i * (w - .2) / 22, .835, f - .16, .03, .03, .11, '#0d0a08'); for (const [x, z] of [[-w / 2 + .12, f - .15], [w / 2 - .12, f - .15], [0, -f + .15]]) cyl(x, .32, z, .06, .04, .64, '#17120f'); box(0, 1.1, .2, .7, .3, .03, '#251b15', b); box(0, 1.13, .23, .4, .25, .01, '#cfc5a7'); },
      sofa() { const c = '#4f5a48', q = '#5e6a55'; box(0, .24, 0, w, .3, d, c, cloth); for (const i of [-1, 0, 1]) box(i * (w - .4) / 3, .46, .08, (w - .4) / 3 - .02, .16, d - .25, q, cloth); box(0, .6, -f + .12, w - .1, .5, .22, c, cloth); for (const i of [-1, 1]) box(i * (w / 2 - .1), .42, 0, .2, .4, d, c, cloth); },
      low() { legs(h - .03, '#43291a', .05); box(0, h - .02, 0, w, .05, d, '#5e3d26'); box(-.15, h + .02, .05, .22, .03, .16, '#6e2f2a'); cyl(.2, h + .05, -.05, .035, .03, .08, '#cfc9b6'); },
      tv() { legs(.5, '#38220f', .05); box(0, .72, 0, w * .9, .48, d * .8, '#4b321f'); box(-.1, .74, d * .4 + .01, w * .55, .36, .02, '#1e2a28'); for (const y of [.62, .74, .86]) cyl(.32, y, d * .4 + .02, .025, .025, .03, '#b8923f', 1.57); for (const i of [-1, 1]) cyl(i * .1, 1.12, -.1, .005, .005, .42, '#888', 0, -i * .45); },
      chest() { const c = p.z > 19 ? '#8a5a3a' : '#5f4129'; box(0, (h - .14) / 2, 0, w, h - .14, d, c); box(0, h - .07, 0, w + .03, .14, d + .03, '#74502f'); for (const i of [-1, 1]) box(i * w / 3, h / 2, 0, .06, h + .01, d + .04, '#33271b'); box(0, h - .18, f + .02, .1, .13, .02, '#b8923f'); if (p.x > 23) box(0, h + .05, 0, w - .05, .1, d - .05, '#6f4350', cloth); if (p.z > 19) { ball(.35, h + .13, 0, .13, '#7a3a33'); } },
      mirror() { legs(h - .03, '#43291a', .05); box(0, h - .05, 0, w, .12, d, '#54351f'); box(0, 1.4, -f + .06, .78, 1.05, .05, '#7a6030'); box(0, 1.4, -f + .09, .66, .92, .01, '#1c2528'); cyl(.35, h + .07, .05, .03, .04, .12, '#8fa3a6'); },
      hamper() { box(0, h / 2, 0, w, h, d, '#8b7550'); for (let k = 0; k < 8; k++) box(0, .08 + k * .1, 0, w + .02, .035, d + .02, k % 2 ? '#75613f' : '#9c855c'); box(0, h, 0, w + .04, .06, d + .04, '#75613f'); },
      washer() { box(0, h / 2, 0, w, h, d, '#b3b5aa'); cyl(0, .45, f + .005, .21, .21, .03, '#8b8d84', 1.57); cyl(0, .45, f + .015, .16, .16, .03, '#161a1c', 1.57); box(0, .82, f + .01, w - .08, .1, .02, '#8b8d84'); },
      tent() { const m = [['#7c4a45', -1], ['#6b5a44', 1]]; for (const [c, s] of m) add(new T.BoxGeometry(.03, 1.5, d), s * w * .235, h * .5, 0, c, 0, s * .45, cloth); box(0, .03, 0, w - .1, .05, d, '#8d7f62', cloth); add(new T.BoxGeometry(w * .8, .7, .02), 0, .4, -f + .03, '#5c4b3a', 0, 0, cloth); cyl(0, h - .06, 0, .02, .02, d + .2, '#5a3f28', 1.57); ball(.3, .16, .2, .1, '#a08d5c', cloth); }
    };
    K[p.kind]();
  }
  const g = grain();
  b.mesh(new T.MeshLambertMaterial({ map: g, vertexColors: true, side: T.DoubleSide }), true);
  cloth.mesh(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), true);
  // rugs
  const rug = (x, z, w, d, a, c) => { const m = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshLambertMaterial({ map: tex(256, 256, (g, s) => { g.fillStyle = a; g.fillRect(0, 0, s, s); g.strokeStyle = c; g.lineWidth = 7; g.strokeRect(14, 14, s - 28, s - 28); g.lineWidth = 2; g.strokeRect(28, 28, s - 56, s - 56); for (let i = 0; i < 5; i++) { g.save(); g.translate(s / 2, s / 2); g.rotate(.785); const q = 78 - i * 16; g.lineWidth = 4; g.strokeRect(-q / 1.0, -q, q * 2, q * 2); g.restore(); } for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(0,0,0,${R(.05, .25)})`; g.fillRect(R(s), R(s), 3, 1); } }) })); m.rotation.x = -Math.PI / 2; m.position.set(x, .008, z); m.receiveShadow = true; scene.add(m); };
  rug(12.8, 10.5, 3, 3, '#5a2623', '#b09358'); rug(19, 10.9, 3.4, 2.2, '#2f3a4a', '#93865f'); rug(12.8, 17, 3, 2.2, '#4d5a3f', '#c0a262'); rug(3.6, 10.2, 1.8, 1.4, '#53666c', '#c2b68c'); rug(17, 7, 9, 1.1, '#5a2623', '#b09358'); rug(5, 7, 6, 1.1, '#5a2623', '#b09358'); rug(7.5, 14, 8, 1.1, '#3d2a24', '#93865f');
}

// ---------- the seeker: it has counted for so long that its hands have grown over its face ----------
function buildIt() {
  const g = new T.Group(), body = new T.Group(); g.add(body);
  const gown = new T.MeshLambertMaterial({ color: '#b7b2a3', side: T.DoubleSide }), skin = new T.MeshLambertMaterial({ color: '#c9beab', emissive: '#15120e' }), dark = new T.MeshLambertMaterial({ color: '#0d0b0a' });
  const prof = [[.36, 0], [.33, .25], [.27, .7], [.2, 1.15], [.17, 1.4], [.21, 1.62], [.19, 1.74], [.07, 1.84], [.055, 1.95]].map(p => new T.Vector2(...p));
  const lathe = new T.LatheGeometry(prof, 40), P = lathe.attributes.position;
  for (let i = 0; i < P.count; i++) { const x = P.getX(i), z = P.getZ(i), y = P.getY(i), a = Math.atan2(z, x), k = 1 + Math.sin(a * 11) * .09 * Math.max(0, 1 - y / 1.5); P.setX(i, x * k); P.setZ(i, z * k * .8); if (y < .01) P.setY(i, .04 + Math.sin(a * 7) * .035 + Math.sin(a * 3) * .03); }
  lathe.computeVertexNormals();
  const dress = new T.Mesh(lathe, gown); body.add(dress);
  const ball = (r, m, x, y, z, sx = 1, sy = 1, sz = 1, to = body) => { const o = new T.Mesh(new T.SphereGeometry(r, 18, 14), m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); to.add(o); return o; };
  const bone = (a, b, r0, r1, m, to) => { const v0 = new T.Vector3(...a), v1 = new T.Vector3(...b), d = v1.clone().sub(v0), o = new T.Mesh(new T.CylinderGeometry(r1, r0, d.length(), 9), m); o.position.copy(v0).addScaledVector(d, .5); o.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()); to.add(o); ball(r1, m, b[0], b[1], b[2], 1, 1, 1, to); return o; };
  const head = new T.Group(); head.position.set(0, 2.08, .05); body.add(head);
  ball(.17, skin, 0, 0, 0, .92, 1.22, .95, head);
  const face = new T.Mesh(new T.PlaneGeometry(.32, .42), new T.MeshBasicMaterial({ transparent: true, map: tex(256, 336, (c, w, h) => {
    const q = c.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, 150); q.addColorStop(0, '#77695a'); q.addColorStop(.75, '#4b4036'); q.addColorStop(1, 'rgba(50,42,34,0)'); c.fillStyle = q; c.fillRect(0, 0, w, h);
    for (const x of [78, 178]) { const e = c.createRadialGradient(x, 118, 8, x, 118, 46); e.addColorStop(0, '#050302'); e.addColorStop(.7, '#0b0705'); e.addColorStop(1, 'rgba(10,6,4,0)'); c.fillStyle = e; c.fillRect(x - 50, 66, 100, 104); c.fillStyle = '#f3ecd6'; c.beginPath(); c.ellipse(x, 118, 21, 24, 0, 0, 7); c.fill(); c.strokeStyle = 'rgba(130,40,30,.6)'; for (let i = 0; i < 9; i++) { const a = R(6.28); c.beginPath(); c.moveTo(x + Math.cos(a) * 20, 118 + Math.sin(a) * 23); c.lineTo(x + Math.cos(a + .2) * 11, 118 + Math.sin(a + .2) * 12); c.stroke(); } c.fillStyle = '#050302'; c.beginPath(); c.arc(x, 119, 4.5, 0, 7); c.fill(); }
    c.fillStyle = '#070303'; c.beginPath(); c.moveTo(34, 200); c.quadraticCurveTo(w / 2, 232, 222, 200); c.quadraticCurveTo(206, 318, w / 2, 322); c.quadraticCurveTo(50, 318, 34, 200); c.fill();
    c.fillStyle = '#cfc3a2'; for (let i = 0; i < 13; i++) { const x = 46 + i * 13.6, y = 206 + Math.sin(i / 12 * 3.14) * 13; c.beginPath(); c.moveTo(x - 6, y); c.lineTo(x + 6, y); c.lineTo(x + R(-2, 2), y + R(20, 32)); c.fill(); } for (let i = 0; i < 10; i++) { const x = 68 + i * 13.2, y = 300 + Math.sin(i / 9 * 3.14) * 18; c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x + 5, y); c.lineTo(x + R(-2, 2), y - R(14, 26)); c.fill(); }
  }) })); face.position.set(0, -.005, .172); head.add(face);
  const hairM = new T.MeshLambertMaterial({ color: '#14100e' });
  ball(.185, hairM, 0, .045, -.035, .98, 1.15, .95, head);
  for (let i = 0; i < 26; i++) { const a = Math.PI + (i / 25 - .5) * 4.6, l = R(.5, .95), x = Math.sin(a) * .165, z = Math.cos(a) * .15 - .02; bone([x, .06, z], [x * 1.25 + R(-.03, .03), .06 - l, z * 1.1 + R(-.03, .03)], .03, .006, hairM, head); }
  const hands = [];
  for (const s of [-1, 1]) {
    bone([s * .17, 1.68, 0], [s * .42, 1.36, .2], .065, .05, gown, body); bone([s * .42, 1.36, .2], [s * .12, 1.9, .3], .045, .03, skin, body);
    const hand = new T.Group(); hand.position.set(s * .115, 1.9, .3); body.add(hand);
    ball(.068, skin, -s * .02, .09, -.005, 1, 1.25, .38, hand);
    const fingers = [];
    for (let i = 0; i < 4; i++) { const f = new T.Group(), x = (i - 1.5) * .034 - s * .02, l = [.115, .14, .145, .12][s > 0 ? 3 - i : i]; f.position.set(x, .155, 0); bone([0, 0, 0], [0, l * .8, .012], .0155, .0135, skin, f); bone([0, l * .8, .012], [0, l * 1.55, -.012], .013, .0075, skin, f); hand.add(f); fingers.push([f, i - 1.5]); }
    const th = new T.Group(); th.position.set(s * .045, .06, 0); th.rotation.z = -s * .9; bone([0, 0, 0], [0, .12, 0], .017, .009, skin, th); hand.add(th);
    hands.push({ hand, s, fingers });
  }
  const feet = [-1, 1].map(s => ball(.07, skin, s * .11, .04, .1, .8, .5, 1.7));
  g.traverse(o => { if (o.isMesh && o !== face) o.castShadow = true; });
  scene.add(g);
  skinMats = [[gown, new T.Color('#b7b2a3')], [skin, new T.Color('#c9beab')]];
  return { g, body, head, hands, feet, face, dress };
}
function buildKid() {
  const g = new T.Group(), m = new T.MeshBasicMaterial({ color: '#6fa9e8', transparent: true, opacity: .55 });
  const add = (geo, x, y, z, sx = 1, sy = 1, sz = 1) => { const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); g.add(o); return o; };
  add(new T.SphereGeometry(.13, 14, 12), 0, .92, 0, 1, 1.08, 1); add(new T.CylinderGeometry(.08, .22, .55, 14, 1), 0, .55, 0);
  for (const s of [-1, 1]) { const a = add(new T.CylinderGeometry(.03, .025, .36, 8), s * .15, .62, 0); a.rotation.z = s * .45; add(new T.CylinderGeometry(.035, .03, .28, 8), s * .07, .15, 0); }
  const dark = new T.MeshBasicMaterial({ color: '#0a1626', transparent: true }); for (const s of [-1, 1]) { const e = new T.Mesh(new T.SphereGeometry(.018, 8, 8), dark); e.position.set(s * .045, .93, .122); g.add(e); } g.userData.dark = dark;
  g.userData.m = m; g.visible = false; scene.add(g); return g;
}

function init(canvas) {
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.35;
  scene = new T.Scene(); scene.background = C('#04060a'); scene.fog = new T.Fog('#04060a', 5, 17);
  cam = new T.PerspectiveCamera(72, 1, .03, 40); cam.rotation.order = 'YXZ'; scene.add(cam);
  scene.add(new T.HemisphereLight('#5672a0', '#22242e', 1.25));
  light = new T.PointLight('#ffb765', 9, 10.5, 1.55); light.castShadow = true; light.shadow.mapSize.set(512, 512); light.shadow.bias = -.004; light.shadow.normalBias = .03; light.shadow.camera.near = .12; scene.add(light);
  fill = new T.PointLight('#7f9ccc', .5, 5, 1.5); scene.add(fill);
  const trim = buildHouse(); buildWindows(); buildFurniture(trim);
  it = buildIt();
  // the clock: pendulum and hands
  pend = new T.Group(); pend.position.set(10.64, 1.5, 10.5); const br = new T.MeshLambertMaterial({ color: '#b8923f' }); const rod = new T.Mesh(new T.BoxGeometry(.01, .7, .012), br); rod.position.y = -.35; const bob = new T.Mesh(new T.CylinderGeometry(.07, .07, .015, 18), br); bob.rotation.z = Math.PI / 2; bob.position.y = -.7; pend.add(rod, bob); pend.position.x = 10.55; scene.add(pend);
  for (let i = 0; i < 5; i++) { kidPool.push(buildKid()); const s = new T.Sprite(new T.SpriteMaterial({ map: softDot('rgba(190,225,255,1)'), blending: T.AdditiveBlending, transparent: true, depthWrite: false })); s.scale.setScalar(.26); s.position.set(10.68, 2.62 - 0, 10.18 + i * .16); s.visible = false; scene.add(s); shelf.push(s); }
  // chalk crosses for places it knows
  const chalk = tex(128, 128, g => { g.strokeStyle = 'rgba(236,230,214,.9)'; g.lineCap = 'round'; g.lineWidth = 7; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(26 + i * 20 + R(-3, 3), 24 + R(8)); g.lineTo(24 + i * 20 + R(-5, 5), 100 + R(8)); g.stroke(); } g.beginPath(); g.moveTo(10, 88); g.lineTo(108, 36); g.stroke(); });
  const cm = new T.MeshLambertMaterial({ map: chalk, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, emissive: '#333', emissiveMap: chalk });
  for (const q of SPOTS) { const m = new T.Mesh(new T.PlaneGeometry(.34, .34), cm), low = q.piece.h < .7; m.position.set(q.faceX + q.fx * .05, low ? q.piece.h - .05 : Math.min(1.25, q.piece.h * .62), q.faceZ + q.fz * .05); if (low) m.scale.setScalar(.6); m.rotation.y = Math.atan2(q.fx, q.fz); m.visible = false; scene.add(m); marks[q.id] = m; }
  // your candle
  candle = new T.Group(); // painted, not lit: the light sits right on top of it
  const round = (a, b, c) => new T.MeshBasicMaterial({ fog: false, map: tex(128, 64, (g, w, h) => { const q = g.createLinearGradient(0, 0, w, 0); [[0, b], [.2, a], [.42, b], [.7, c], [1, b]].forEach(e => q.addColorStop(...e)); g.fillStyle = q; g.fillRect(0, 0, w, h); const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, 'rgba(255,190,100,.5)'); v.addColorStop(.35, 'rgba(255,170,80,0)'); v.addColorStop(1, 'rgba(20,8,0,.5)'); g.fillStyle = v; g.fillRect(0, 0, w, h); }) });
  const wax = round('#d9b98a', '#a67c4e', '#5e4026'), brass = round('#8f6a2c', '#5a3f18', '#2b1c0a'); candleMats = [wax, brass];
  const mk = (g, m, y) => { const o = new T.Mesh(g, m); o.position.y = y; candle.add(o); return o; };
  mk(new T.CylinderGeometry(.013, .0145, .075, 14), wax, .04); mk(new T.CylinderGeometry(.045, .032, .009, 22), brass, 0); mk(new T.CylinderGeometry(.018, .02, .014, 14), brass, .01); const ring = mk(new T.TorusGeometry(.013, .003, 8, 16), brass, .003); ring.position.x = .054; ring.rotation.x = 1.57; const drip = mk(new T.SphereGeometry(.0045, 8, 8), wax, .055); drip.position.x = -.013; drip.scale.y = 2.6; const wick = mk(new T.CylinderGeometry(.001, .001, .01, 5), new T.MeshBasicMaterial({ color: '#1a0f08' }), .081);
  const ft = tex(64, 128, (g, w, h) => { const q = g.createRadialGradient(32, 88, 2, 32, 78, 46); q.addColorStop(0, 'rgba(255,255,255,1)'); q.addColorStop(.45, 'rgba(255,255,255,.85)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.beginPath(); g.moveTo(32, 4); g.bezierCurveTo(40, 40, 54, 66, 50, 92); g.bezierCurveTo(47, 116, 17, 116, 14, 92); g.bezierCurveTo(10, 66, 24, 40, 32, 4); g.fill(); });
  flame = new T.Mesh(new T.PlaneGeometry(.024, .05), new T.MeshBasicMaterial({ map: ft, transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false })); flame.position.y = .104; candle.add(flame);
  glow = new T.Sprite(new T.SpriteMaterial({ map: softDot('rgba(255,255,255,.55)'), transparent: true, blending: T.AdditiveBlending, depthWrite: false, fog: false })); glow.position.y = .105; glow.scale.setScalar(.17); candle.add(glow);
  smoke = new T.Sprite(new T.SpriteMaterial({ map: softDot('rgba(200,205,215,.5)'), transparent: true, depthWrite: false, opacity: 0 })); candle.add(smoke);
  cam.add(candle);
  const dp = new Float32Array(420); for (let i = 0; i < 140; i++) { dp[i * 3] = R(-4, 4); dp[i * 3 + 1] = R(.1, 2.6); dp[i * 3 + 2] = R(-4, 4); }
  const dg = new T.BufferGeometry(); dg.setAttribute('position', new T.BufferAttribute(dp, 3)); dust = new T.Points(dg, new T.PointsMaterial({ color: '#ffd9a0', size: .014, transparent: true, opacity: .35, depthWrite: false, map: softDot(), blending: T.AdditiveBlending })); dust.frustumCulled = false; scene.add(dust);
  resize();
}
function resize() {
  const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, [.75, 1, 1.5][quality])); renderer.setSize(w, h, false);
  cam.aspect = w / h; cam.fov = w > h ? 66 : 82; cam.updateProjectionMatrix();
}
function setQuality(q) { if (q === quality) return; quality = q; light.castShadow = q > 0; resize(); }

const warm = new T.Color('#ffb765'), cold = new T.Color('#5aa8ff'), tint = new T.Color(), flameWarm = new T.Color('#ffd28a'), flameCold = new T.Color('#7fc0ff');
let bobT = 0, eyeY = 1.35, lit = 1, tw = 0, shownMarks = -1, closeUp = 1;
const ghosts = [];
function kidFound(spot, n) { const q = SPOTS[spot], g = kidPool[n % 5]; g.position.set(q.faceX + q.fx * .35, 0, q.faceZ + q.fz * .35); g.rotation.y = Math.atan2(q.fx, q.fz); g.visible = true; g.userData.t = 0; g.userData.n = n; ghosts.push(g); }
function reset() { ghosts.length = 0; kidPool.forEach(k => { k.visible = false; }); shelf.forEach(s => { s.visible = false; }); shownMarks = -1; }
const ease = (a, b, k) => a + (b - a) * k;

/* look: {yaw, pitch}. menu: true for the title picture. */
function draw(s, look, dt, menu) {
  tw += dt;
  const p = s.p, I = s.it, q = p.hidden >= 0 ? SPOTS[p.hidden] : null, k = Math.min(1, dt * 9), d = Math.hypot(I.x - p.x, I.z - p.z);
  // you
  bobT += dt * [0, 5, 8.5, 13][p.gait];
  const amp = [0, .012, .022, .04][p.gait], shake = s.phase === 'caught' ? .02 : 0;
  if (menu) { cam.position.set(13.75, 1.35, 11.35); cam.rotation.set(.06 + Math.sin(tw * .5) * .006, 1.33 + Math.sin(tw * .31) * .015, 0); if (innerWidth < innerHeight) cam.rotation.y = 1.2; else cam.rotation.y += .2; }
  else {
    const ty = q ? q.eye : p.gait === 1 ? 1.12 : 1.35; eyeY = ease(eyeY, ty, q ? 1 : k);
    const X = q ? q.faceX + q.fx * .06 : p.x, Z = q ? q.faceZ + q.fz * .06 : p.z;
    cam.position.set(X + R(-shake, shake), eyeY + Math.abs(Math.sin(bobT)) * amp + (p.holding ? 0 : Math.sin(tw * 1.7) * .004) + R(-shake, shake), Z);
    cam.rotation.set(look.pitch, look.yaw, Math.sin(bobT * .5) * amp * .25);
  }
  // your candle
  const on = !menu && p.candle && !q; lit = ease(lit, on ? 1 : 0, on ? k : Math.min(1, dt * 14));
  const near = I.mode === 'count' ? 0 : Math.max(0, 1 - d / 9), w = s.warmth * s.warmth * (3 - 2 * s.warmth);
  const fl = 1 + Math.sin(tw * 11) * .03 + Math.sin(tw * 17.3) * .03 + Math.sin(tw * (23 + near * 14)) * (.02 + near * .16);
  candle.visible = !menu && !q; const wide = cam.aspect > 1;
  candle.position.set((wide ? -.13 : -.05) + Math.sin(bobT * .5) * amp * .25, (wide ? -.135 : -.155) + Math.abs(Math.sin(bobT)) * amp * .2, -.24); candle.rotation.set(.12, 0, Math.sin(bobT * .5) * .03);
  flame.visible = glow.visible = lit > .05; flame.scale.set(lit, lit * fl * (1 + near * .2), 1); flame.rotation.z = Math.sin(tw * 9) * (.05 + near * .4);
  flame.material.color.copy(flameWarm).lerp(flameCold, w); glow.material.color.copy(warm).lerp(cold, w); glow.material.opacity = .75 * lit;
  smoke.material.opacity = Math.max(0, smoke.material.opacity - dt * .35); smoke.position.y += dt * .05; smoke.scale.setScalar(.03 + (smoke.position.y - .09) * .6);
  tint.copy(warm).lerp(cold, w); light.color.copy(tint);
  if (menu) { light.position.set(12.6, 1.0, 11.6); light.intensity = 8 * fl; fill.intensity = .3; }
  else {
    const c = Math.cos(cam.rotation.y), n = Math.sin(cam.rotation.y); light.position.set(cam.position.x - n * .12 - c * .1, eyeY - .02 + (fl - 1) * .06, cam.position.z - c * .12 + n * .1);
    closeUp = ease(closeUp, s.near ? .3 : 1, k); light.intensity = 8.5 * fl * lit * closeUp; if (s.phase === 'caught') { light.intensity = 5; light.color.copy(warm); }
    fill.position.copy(cam.position); fill.intensity = q ? 1.0 : .35 + (1 - lit) * .8;
  }
  // it
  it.g.position.set(I.x, 0, I.z); it.g.rotation.y = I.yaw;
  const still = I.mode === 'count' || I.mode === 'check' || I.pause > 0, ph = I.stride / .85 * Math.PI, chase = I.mode === 'chase';
  const lean = I.mode === 'check' ? Math.min(1, I.t * 1.5) : 0, low = I.mode === 'check' && I.spot >= 0 && SPOTS[I.spot].eye < 1 ? 1 : 0;
  it.body.rotation.x = ease(it.body.rotation.x, chase ? .3 : lean * (low ? .62 : .1) + (s.phase === 'caught' ? .12 : .05), k);
  it.body.position.y = ease(it.body.position.y, lean * low * -.28, k) + (still ? 0 : Math.abs(Math.sin(ph)) * .02);
  it.body.rotation.z = still ? Math.sin(tw * 1.1) * .012 : Math.sin(ph) * (chase ? .07 : .035); it.body.rotation.y = still ? 0 : Math.sin(ph) * .08;
  it.head.rotation.z = Math.sin(tw * .7) * .06 + lean * .28 + (chase ? Math.sin(tw * 19) * .06 : 0); it.head.rotation.x = lean * low * -.25;
  it.feet.forEach((f, i) => { f.position.z = still ? .1 : .1 + Math.sin(ph + i * Math.PI) * .18; });
  const o = I.open; it.face.material.color.setScalar(.25 + o * .95);
  for (const h of it.hands) { h.hand.rotation.set(-.1 - o * .25, h.s * o * .5, h.s * (.16 - o * 1.25)); h.fingers.forEach(([f, i]) => { f.rotation.z = -i * (.04 + o * .22) + Math.sin(tw * 2.3 + i) * .015; f.rotation.x = -.06 + o * .2 + Math.sin(tw * 3 + i * 2) * (chase ? .12 : .02); }); }
  // when caught it is right in front of you, whichever way you were turned
  if (s.phase === 'caught' && !menu) {
    const c = s.caughtFor, a = cam.rotation.y, r = Math.max(.5, .95 - c * 1.6), x = cam.position.x - Math.sin(a) * r, z = cam.position.z - Math.cos(a) * r;
    it.g.position.set(x, cam.position.y - 2.07 + Math.min(0, -.02), z); it.g.rotation.y = a; it.body.rotation.set(.02, 0, Math.sin(c * 40) * .015); it.body.position.y = 0; cam.rotation.x = 0; it.head.rotation.set(0, 0, Math.sin(c * 31) * .1);
    fill.intensity = 1.3; it.g.visible = c < 1.7;
  } else it.g.visible = true;
  // light this close would wash it out, so it darkens as it nears you
  { const e = s.phase === 'caught' ? .34 : Math.max(.2, Math.min(1, d / 3.2)); for (const [m, c] of skinMats) m.color.copy(c).multiplyScalar(menu ? .8 : e); }
  for (const m of candleMats) m.color.setScalar(.3 + lit * .75).lerp(cold, lit * w * .35);
  pend.rotation.x = Math.sin(tw * Math.PI) * .09;
  // children
  for (let i = ghosts.length - 1; i >= 0; i--) {
    const g = ghosts[i], t = g.userData.t += dt; g.position.y = t < 1.6 ? .3 + Math.sin(t * 5) * .02 : .3 + (t - 1.6) * (t - 1.6) * .55; g.rotation.z = Math.sin(t * 6) * .05;
    g.userData.m.opacity = Math.max(0, Math.min(.8, t * 2) * (t > 2 ? 1 - (t - 2) : 1)); g.userData.dark.opacity = g.userData.m.opacity * 1.6;
    if (t > 3) { g.visible = false; shelf[g.userData.n].visible = true; ghosts.splice(i, 1); }
  }
  shelf.forEach((x, i) => { if (x.visible) x.scale.setScalar(.24 + Math.sin(tw * 2 + i) * .03); });
  const u = Object.keys(s.used).length; if (u !== shownMarks) { shownMarks = u; for (const id in marks) marks[id].visible = !!s.used[id]; }
  dust.position.set(cam.position.x, Math.sin(tw * .2) * .1, cam.position.z); dust.rotation.y = tw * .02; dust.material.opacity = .32 * Math.max(lit, menu ? 1 : 0);
  dust.material.color.copy(tint);
  renderer.render(scene, cam);
}
function snuff() { smoke.material.opacity = .7; smoke.position.y = .09; }
return { init, resize, draw, kidFound, reset, snuff, setQuality, get quality() { return quality; }, get calls() { return renderer.info.render.calls; } };
})();
