// Every model, built in code. Each one becomes a single mesh with coloured corners, so phones draw it quickly.
(function (root) {
  'use strict';
  const T = root.THREE, M = root.FMap, C = {}, col = h => C[h] || (C[h] = new T.Color(h));
  class Kit {
    constructor() { this.p = []; this.n = []; this.c = []; this.m = new T.Matrix4(); this.r = M.rng(5); }
    at(x, y, z, ry, s) { this.m.compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, ry || 0, 0)), new T.Vector3(s || 1, s || 1, s || 1)); return this; }
    put(geo, hex, x, y, z, rx, ry, rz, vary) {
      const g = geo.index ? geo.toNonIndexed() : geo, q = new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx || 0, ry || 0, rz || 0)), new T.Vector3(1, 1, 1)).premultiply(this.m), nm = new T.Matrix3().getNormalMatrix(q), v = new T.Vector3(), a = g.attributes, c = col(hex), k = 1 + (this.r() - 0.5) * (vary === undefined ? 0.08 : vary);
      for (let i = 0; i < a.position.count; i++) { v.fromBufferAttribute(a.position, i).applyMatrix4(q); this.p.push(v.x, v.y, v.z); v.fromBufferAttribute(a.normal, i).applyMatrix3(nm).normalize(); this.n.push(v.x, v.y, v.z); this.c.push(c.r * k, c.g * k, c.b * k); }
      return this;
    }
    box(w, h, d, hex, x, y, z, rx, ry, rz, vary) { return this.put(new T.BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz, vary); }
    cyl(a, b, h, hex, x, y, z, rx, rz, seg, vary) { return this.put(new T.CylinderGeometry(a, b, h, seg || 10), hex, x, y, z, rx, 0, rz, vary); }
    tri(a, b, c, hex) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([...a, ...b, ...c], 3)); g.computeVertexNormals(); return this.put(g, hex, 0, 0, 0, 0, 0, 0, 0); }
    quad(a, b, c, d, hex) { return this.tri(a, b, c, hex).tri(a, c, d, hex); }
    // A side outline (x, y), going anticlockwise, pushed out to both sides. w(y) is half the width at that height.
    prism(pts, w, hex) {
      const f = T.ShapeUtils.triangulateShape(pts.map(p => new T.Vector2(p[0], p[1])), []);
      for (const [a, b, c] of f) { const q = [pts[a], pts[b], pts[c]]; this.tri(...q.map(p => [p[0], p[1], w(p[1])]), hex); this.tri(...[q[2], q[1], q[0]].map(p => [p[0], p[1], -w(p[1])]), hex); }
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; this.quad([p[0], p[1], w(p[1])], [p[0], p[1], -w(p[1])], [q[0], q[1], -w(q[1])], [q[0], q[1], w(q[1])], hex); }); return this;
    }
    side(pts, w, hex, o) { const e = o || 0.015; for (let i = 1; i < pts.length - 1; i++) { const q = [pts[0], pts[i], pts[i + 1]]; this.tri(...q.map(p => [p[0], p[1], w(p[1]) + e]), hex); this.tri(...[q[2], q[1], q[0]].map(p => [p[0], p[1], -w(p[1]) - e]), hex); } return this; }
    pane(x1, y1, x2, y2, w, inset, hex) { const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy), nx = dy / l * 0.02, ny = -dx / l * 0.02, a = w(y1) - inset, b = w(y2) - inset; return this.quad([x1 + nx, y1 + ny, a], [x1 + nx, y1 + ny, -a], [x2 + nx, y2 + ny, -b], [x2 + nx, y2 + ny, b], hex); }
    done() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); g.computeBoundingSphere(); return g; }
  }
  const GLASS = '#1b2429', TYRE = '#17181a', DARK = '#1d1f21', CHROME = '#8d9396', WOOD = '#8a6848', WOOD2 = '#644b36', PALE = '#ad8c62';

  function wheels(k, xs, z, r, w) { for (const x of xs) for (const s of [-1, 1]) { k.cyl(r, r, w, TYRE, x, r, s * z, Math.PI / 2, 0, 14); k.cyl(r * 0.55, r * 0.5, w + 0.04, '#6c7073', x, r, s * z, Math.PI / 2, 0, 8); k.cyl(r * 0.18, r * 0.18, w + 0.09, '#2a2c2e', x, r, s * z, Math.PI / 2, 0, 6); } }
  function arches(k, xs, w, r) { for (const x of xs) { const p = []; for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; p.push([x + Math.cos(a) * r * 1.22, 0.32 + Math.sin(a) * r * 1.22 + 0.06]); } k.side(p, w, DARK, 0.012); } }
  function lights(k, xf, xb, y, z, bw) { for (const s of [-1, 1]) { k.box(0.07, 0.17, 0.32, '#d9d3b4', xf, y, s * z); k.box(0.06, 0.16, 0.24, '#8e1d17', xb, y, s * z); } k.box(0.16, 0.2, bw * 2.02, DARK, xf + 0.05, 0.45, 0); k.box(0.16, 0.2, bw * 2.02, DARK, xb - 0.05, 0.45, 0); }
  const CAR = {
    ambulance(k) {
      const w = y => y < 1.15 ? 1.03 : 1.03 - (y - 1.15) * 0.07, white = '#d8d2c0', red = '#8f2a20';
      k.prism([[-2.65, 0.42], [2.65, 0.42], [2.65, 0.95], [2.5, 1.1], [1.62, 1.22], [1.02, 2.08], [0.7, 2.42], [-2.6, 2.46], [-2.65, 2.3]], w, white);
      k.side([[0.75, 0.44], [2.62, 0.44], [2.62, 0.93], [2.48, 1.08], [1.62, 1.2], [0.75, 1.2]], w, red); k.pane(2.66, 0.55, 2.66, 0.94, w, 0.02, red); k.pane(2.49, 1.11, 1.64, 1.225, w, 0.02, red);
      k.side([[-2.62, 1.3], [0.72, 1.3], [0.72, 1.46], [-2.62, 1.46]], w, '#c0702a'); k.side([[-2.62, 1.52], [0.72, 1.52], [0.72, 1.58], [-2.62, 1.58]], w, red);
      k.side([[0.82, 1.3], [1.5, 1.3], [1.03, 1.98], [0.82, 2.02]], w, GLASS); k.pane(1.58, 1.3, 1.06, 2.04, w, 0.1, GLASS); k.side([[-1.9, 1.75], [-0.9, 1.75], [-0.9, 2.2], [-1.9, 2.2]], w, GLASS);
      k.side([[-0.45, 1.75], [-0.25, 1.75], [-0.25, 2.25], [-0.45, 2.25]], w, red); k.side([[-0.6, 1.9], [-0.1, 1.9], [-0.1, 2.1], [-0.6, 2.1]], w, red, 0.02);
      k.box(0.3, 0.12, 1.5, DARK, 0.62, 2.5, 0); k.box(0.26, 0.17, 0.55, '#b3261c', 0.62, 2.62, 0.42); k.box(0.26, 0.17, 0.55, '#2c4f9e', 0.62, 2.62, -0.42); k.box(0.9, 0.14, 0.7, '#b9b4a4', -1.4, 2.52, 0);
      k.box(0.04, 1.5, 0.03, DARK, -2.67, 1.45, 0); for (const s of [-1, 1]) { k.box(0.05, 0.5, 0.6, GLASS, -2.65, 1.9, s * 0.48); k.box(0.2, 0.28, 0.12, DARK, 1.35, 1.45, s * 1.14); }
      k.box(0.3, 0.1, 1.9, '#4a4d4f', 2.78, 0.5, 0); k.box(0.1, 0.4, 0.1, '#4a4d4f', 2.88, 0.7, 0.5); k.box(0.1, 0.4, 0.1, '#4a4d4f', 2.88, 0.7, -0.5); k.box(0.1, 0.1, 1.5, '#4a4d4f', 2.88, 0.92, 0);
      lights(k, 2.66, -2.66, 0.8, 0.76, 0.95); arches(k, [-1.6, 1.75], w, 0.42); wheels(k, [-1.6, 1.75], 0.94, 0.42, 0.28);
    },
    muscle(k) {
      const w = y => y < 0.85 ? 0.96 : 0.96 - (y - 0.85) * 0.5, b = '#1e2125';
      k.prism([[-2.38, 0.36], [2.38, 0.34], [2.42, 0.7], [2.3, 0.82], [0.95, 0.9], [0.25, 1.32], [-0.75, 1.34], [-1.75, 0.94], [-2.36, 0.92], [-2.42, 0.7]], w, b);
      k.side([[-1.25, 0.95], [0.75, 0.95], [0.2, 1.26], [-0.7, 1.28]], w, GLASS); k.pane(0.88, 0.96, 0.3, 1.3, w, 0.1, '#263138'); k.pane(-0.85, 1.32, -1.68, 0.98, w, 0.12, '#263138');
      k.box(0.9, 0.07, 0.55, '#141618', 1.55, 0.9, 0); k.box(0.3, 0.05, 1.8, '#141618', -2.25, 1.02, 0); k.box(0.06, 0.22, 1.5, '#101213', 2.42, 0.62, 0); k.box(0.03, 0.03, 0.02, CHROME, 0, 0.8, 0.97); for (const s of [-1, 1]) k.box(1.1, 0.03, 0.02, '#3a3f45', 0, 0.62, s * 0.965);
      lights(k, 2.42, -2.42, 0.66, 0.72, 0.9); arches(k, [-1.45, 1.5], w, 0.36); wheels(k, [-1.45, 1.5], 0.86, 0.36, 0.26);
    },
    suv(k, p) {
      const w = y => y < 1.1 ? 0.98 : 0.98 - (y - 1.1) * 0.2, b = p.colour;
      k.prism([[-2.4, 0.5], [2.4, 0.5], [2.42, 1], [2.3, 1.12], [1.1, 1.2], [0.6, 1.8], [-2.3, 1.84], [-2.42, 1.2]], w, b); k.side([[-2.38, 0.5], [2.38, 0.5], [2.38, 0.66], [-2.38, 0.66]], w, DARK);
      for (const [a, c, d, e] of [[-2.2, -1.35, -1.35, -2.15], [-1.25, -0.4, -0.4, -1.25], [-0.3, 0.9, 0.5, -0.3]]) k.side([[a, 1.25], [c, 1.25], [d, 1.72], [e, 1.72]], w, GLASS); k.pane(1.06, 1.24, 0.63, 1.76, w, 0.08, GLASS); k.pane(-2.32, 1.76, -2.41, 1.28, w, 0.12, GLASS);
      for (const s of [-1, 1]) { k.box(2.5, 0.05, 0.05, DARK, -0.8, 1.93, s * 0.72); k.box(0.04, 0.5, 0.04, '#c9c4b8', 1.6, 1.22, 0); } for (const x of [-1.8, -1, 0.1]) k.box(0.05, 0.07, 1.5, DARK, x, 1.92, 0);
      k.box(0.5, 0.05, 0.08, '#c9c4b8', 1.75, 1.2, 0, 0, 0.7, 0); k.box(0.5, 0.05, 0.08, '#c9c4b8', 1.75, 1.2, 0, 0, -0.7, 0); k.box(0.12, 0.5, 1.6, '#33373a', 2.5, 0.8, 0);
      lights(k, 2.42, -2.42, 0.92, 0.74, 0.96); arches(k, [-1.5, 1.5], w, 0.42); wheels(k, [-1.5, 1.5], 0.9, 0.42, 0.28); k.cyl(0.36, 0.36, 0.2, TYRE, -2.55, 1.15, 0.2, 0, Math.PI / 2, 12);
    },
    humvee(k, p) {
      const w = y => y < 1.2 ? 1.08 : 1.08 - (y - 1.2) * 0.35, b = p.colour;
      k.prism([[-2.4, 0.6], [2.4, 0.6], [2.42, 1.05], [2.3, 1.18], [0.95, 1.3], [0.55, 1.84], [-1.1, 1.86], [-1.3, 1.3], [-2.4, 1.24]], w, b);
      k.side([[-0.95, 1.33], [-0.2, 1.33], [-0.2, 1.74], [-0.95, 1.74]], w, GLASS); k.side([[-0.08, 1.33], [0.78, 1.33], [0.48, 1.74], [-0.08, 1.74]], w, GLASS); k.pane(0.93, 1.34, 0.58, 1.8, w, 0.12, GLASS); k.box(0.04, 0.5, 0.06, b, 0.78, 1.6, 0, 0, 0, 0.55);
      k.cyl(0.42, 0.42, 0.1, '#7c6e4c', -0.3, 1.9, 0, 0, 0, 14); k.cyl(0.3, 0.3, 0.12, '#6a5d40', -0.3, 1.93, 0, 0, 0, 12); k.box(1, 0.35, 1.5, '#6f6547', -1.85, 1.4, 0); for (const x of [1.3, 1.6, 1.9]) k.box(0.12, 0.03, 0.9, '#5f553c', x, 1.29, 0, 0, 0, -0.08);
      for (const s of [-1, 1]) { k.box(0.04, 0.6, 0.02, '#6a5d40', -0.14, 1, s * 1.1); k.box(0.16, 0.25, 0.1, DARK, 0.75, 1.45, s * 1.2); } k.box(0.12, 0.35, 1.3, '#4b4635', 2.48, 0.85, 0); lights(k, 2.43, -2.42, 0.95, 0.85, 1); arches(k, [-1.55, 1.6], w, 0.5); wheels(k, [-1.55, 1.6], 1, 0.5, 0.34);
    },
    truck(k) {
      const w = () => 1.15, g = '#3c4330', c = '#5b5536', cw = y => y < 2.3 ? 1.22 : 1.22 - (y - 2.3) * 0.75;
      k.prism([[1.2, 0.75], [3.65, 0.75], [3.68, 1.35], [3.5, 1.5], [2.5, 1.6], [2.25, 2.4], [1.2, 2.45]], w, g); k.side([[1.4, 1.65], [2.38, 1.65], [2.18, 2.25], [1.4, 2.28]], w, GLASS); k.pane(2.48, 1.66, 2.27, 2.36, w, 0.12, GLASS); k.box(0.03, 0.7, 0.08, g, 2.4, 2, 0, 0, 0, 0.28);
      k.box(4.7, 0.16, 2.35, '#2a2e23', -1.3, 1.05, 0); k.box(4.7, 0.5, 2.4, g, -1.3, 1.36, 0); k.prism([[-3.6, 1.6], [1, 1.6], [1, 2.6], [0.95, 2.95], [-3.55, 2.95], [-3.6, 2.6]], cw, c); for (const x of [-3.55, -2.4, -1.3, -0.2, 0.95]) k.side([[x - 0.05, 1.6], [x + 0.05, 1.6], [x + 0.05, 2.92], [x - 0.05, 2.92]], cw, '#4a4530', 0.03);
      k.box(0.05, 1.1, 1.7, '#23251c', -3.62, 2.15, 0); k.box(0.2, 0.3, 2.3, '#2b2f24', 3.78, 0.8, 0); for (const z of [-0.45, -0.15, 0.15, 0.45]) k.box(0.06, 0.5, 0.1, '#23271c', 3.7, 1.15, z); for (const s of [-1, 1]) { k.box(0.8, 0.12, 0.35, g, 2.9, 1.25, s * 1.12); k.box(0.07, 0.2, 0.2, '#cfc9ab', 3.7, 1.15, s * 0.85); k.box(0.1, 0.4, 0.2, DARK, 2.45, 2, s * 1.32); k.cyl(0.22, 0.22, 0.9, '#33382a', 0.9, 0.7, s * 0.95, 0, Math.PI / 2); }
      k.cyl(0.07, 0.07, 1.4, DARK, 1.1, 2.3, 1.2); wheels(k, [-2.9, -1.75, 2.7], 1.02, 0.55, 0.38);
    },
    sedan(k, p) {
      const w = y => y < 0.92 ? 0.9 : 0.9 - (y - 0.92) * 0.42; k.prism([[-2.2, 0.38], [2.2, 0.38], [2.23, 0.72], [2.1, 0.86], [1, 0.95], [0.45, 1.42], [-0.95, 1.44], [-1.55, 1], [-2.15, 0.97], [-2.23, 0.75]], w, p.colour);
      k.side([[-1.25, 1.01], [-0.3, 1.01], [-0.3, 1.36], [-0.92, 1.37]], w, GLASS); k.side([[-0.2, 1.01], [0.8, 1.01], [0.4, 1.36], [-0.2, 1.36]], w, GLASS); k.pane(0.95, 1, 0.5, 1.39, w, 0.1, GLASS); k.pane(-1, 1.42, -1.5, 1.04, w, 0.12, GLASS);
      k.box(0.9, 0.03, 0.9, '#5a3a24', 1.5, 0.93, 0.2, 0, 0.4, -0.08); lights(k, 2.23, -2.22, 0.7, 0.66, 0.86); arches(k, [-1.35, 1.4], w, 0.33); wheels(k, [-1.35, 1.4], 0.8, 0.33, 0.24);
    },
    van(k, p) {
      const w = y => 0.98 - Math.max(0, y - 1.2) * 0.08; k.prism([[-2.55, 0.42], [2.5, 0.42], [2.55, 0.95], [2.2, 1.2], [1.45, 2.05], [-2.5, 2.1]], w, p.colour); k.side([[0.7, 1.25], [2, 1.25], [1.4, 1.92], [0.7, 1.94]], w, GLASS); k.pane(2.17, 1.27, 1.5, 2.02, w, 0.1, GLASS); k.side([[-2.5, 0.8], [2.4, 0.8], [2.4, 0.95], [-2.5, 0.95]], w, '#55524a'); k.box(1.4, 0.8, 0.02, '#6b3f25', -1, 1.4, 1.0); lights(k, 2.55, -2.54, 0.85, 0.75, 0.94); arches(k, [-1.6, 1.6], w, 0.38); wheels(k, [-1.6, 1.6], 0.9, 0.38, 0.26);
    },
  };

  function crate(k, w, h, d, tone) {
    const a = tone ? '#4d5357' : '#7f6345', b = tone ? '#363b3e' : '#58432f'; k.box(w, h, d, a, 0, h / 2, 0);
    for (const y of [0.07, h - 0.07]) { k.box(w + 0.07, 0.13, d + 0.07, b, 0, y, 0); } for (const x of [-1, 1]) for (const z of [-1, 1]) k.box(0.13, h, 0.13, b, x * (w / 2 - 0.03), h / 2, z * (d / 2 - 0.03));
    for (let i = 1; i < 5; i++) k.box(0.015, 0.02, d - 0.1, b, -w / 2 + w * i / 5, h + 0.005, 0); k.box(0.02, 0.16, 0.34, '#c8bfa4', w / 2 + 0.03, h * 0.55, 0); k.box(0.3, 0.14, 0.02, '#c8bfa4', 0, h * 0.55, d / 2 + 0.03);
  }
  const PROP = {
    crate(k, p) { if (p.look === 'small') { crate(k, 1.1, 0.8, 1.1); k.at(p.x + 0.2, 0.8, p.z, 0.4); crate(k, 0.7, 0.55, 0.7); } else if (p.look === 'metal') { crate(k, 1.4, 1.25, 1.5, 1); k.cyl(0.09, 0.09, 0.3, '#262a2c', 0.3, 1.4, 0.2); k.box(0.7, 0.3, 0.5, '#5d6468', -0.1, 1.4, -0.2); } else { crate(k, 1.5, 1.15, 1.6); if (k.r() < 0.7) { k.at(p.x, 1.15, p.z, (k.r() - 0.5) * 0.3); crate(k, 1.25, 0.85, 1.3); } } },
    store(k) { k.box(1.3, 1.5, 1.9, '#4c5a4a', 0, 0.8, 0); k.box(1.36, 0.1, 1.96, '#38443a', 0, 1.56, 0); for (const z of [-0.48, 0.48]) { k.box(0.04, 1.3, 0.86, '#5a6a57', 0.66, 0.8, z); k.box(0.05, 0.2, 0.05, CHROME, 0.7, 0.9, z * 0.25); for (let i = 0; i < 3; i++) k.box(0.05, 0.03, 0.5, '#2e3830', 0.68, 1.25 - i * 0.08, z); } k.box(0.6, 0.35, 0.7, '#8b2f22', -0.1, 1.8, 0.3); k.box(0.5, 0.3, 0.5, '#7f6345', 0.1, 1.77, -0.5); },
    stove(k) { k.cyl(0.42, 0.46, 0.8, '#24272a', 0, 0.6, 0, 0, 0, 12); for (const a of [0, 2.1, 4.2]) k.cyl(0.04, 0.04, 0.3, '#1b1d1f', Math.cos(a) * 0.35, 0.12, Math.sin(a) * 0.35); k.cyl(0.5, 0.5, 0.06, '#33373a', 0, 1.02, 0, 0, 0, 12); k.cyl(0.11, 0.11, 1.7, '#2a2d30', -0.1, 1.85, 0); k.cyl(0.18, 0.2, 0.14, '#1f2224', -0.1, 2.75, 0); k.box(0.06, 0.3, 0.36, '#0f1011', 0.43, 0.6, 0); k.box(0.25, 0.2, 0.25, '#56605f', 0.12, 1.14, 0.1); },
    heap(k) { for (let i = 0; i < 26; i++) { const a = k.r() * 6.28, r = Math.sqrt(k.r()) * 1.5, h = 0.75 * (1 - r / 1.7); k.put(new T.IcosahedronGeometry(0.28 + k.r() * 0.22, 0), k.r() < 0.6 ? '#6e2a20' : '#4b2219', Math.cos(a) * r, h * 0.7, Math.sin(a) * r, k.r() * 3, k.r() * 3, 0, 0.2); } for (let i = 0; i < 5; i++) k.box(0.12, 0.05, 1.3, WOOD2, (k.r() - 0.5) * 2, 0.5, (k.r() - 0.5) * 2, 0.4, k.r() * 3, 0); },
    solar(k) { for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const x = -1.95 + c * 1.3, z = -0.75 + r * 1.55; k.box(1.22, 0.06, 1.3, '#aeb6ba', x, 0.72, z, 0.5); k.box(1.14, 0.065, 1.22, '#17305f', x, 0.73, z + 0.004, 0.5, 0, 0, 0.15); for (let i = 1; i < 4; i++) k.box(0.02, 0.07, 1.22, '#6f8fc0', x - 0.57 + i * 0.285, 0.732, z + 0.004, 0.5); for (let i = -1; i < 2; i++) k.box(1.14, 0.07, 0.02, '#6f8fc0', x, 0.735 - i * 0.145, z + i * 0.268, 0.5); k.box(0.06, 1, 0.06, '#5c6265', x, 0.5, z - 0.5); k.box(0.06, 0.4, 0.06, '#5c6265', x, 0.2, z + 0.5); } k.box(0.4, 0.5, 0.3, '#4e5658', 2.5, 0.25, 0.9); },
    barrel(k) { k.cyl(0.46, 0.46, 1.15, '#2e5b72', 0, 0.58, 0, 0, 0, 16); for (const y of [0.08, 0.4, 0.78, 1.12]) k.cyl(0.49, 0.49, 0.05, '#244a5e', 0, y, 0, 0, 0, 16); k.cyl(0.4, 0.4, 0.02, '#1b2c33', 0, 1.15, 0, 0, 0, 16); k.box(0.1, 0.1, 0.1, CHROME, 0, 0.25, 0.5); for (const [x, z] of [[-0.8, -0.6], [0.8, -0.6], [-0.8, 0.6], [0.8, 0.6]]) k.cyl(0.03, 0.03, 2, WOOD2, x, 1, z); k.quad([-0.8, 2, 0.6], [0, 1.6, 0], [0, 1.6, 0], [0.8, 2, 0.6], '#7b8c8f').tri([-0.8, 2, -0.6], [0, 1.6, 0], [-0.8, 2, 0.6], '#6f8083').tri([0.8, 2, 0.6], [0, 1.6, 0], [0.8, 2, -0.6], '#839598').tri([0.8, 2, -0.6], [0, 1.6, 0], [-0.8, 2, -0.6], '#788a8d'); },
    tent(k) { const a = '#8a3d26', b = '#74301d'; k.quad([0, 1.55, 1.6], [0, 1.55, -1.6], [-1.35, 0.02, -1.7], [-1.35, 0.02, 1.7], a); k.quad([0, 1.55, -1.6], [0, 1.55, 1.6], [1.35, 0.02, 1.7], [1.35, 0.02, -1.7], b); k.tri([-1.3, 0.02, 1.62], [1.3, 0.02, 1.62], [0, 1.5, 1.55], '#5c2616'); k.tri([-0.45, 0.02, 1.66], [0.45, 0.02, 1.66], [0, 1.3, 1.6], '#140b08'); k.tri([1.3, 0.02, -1.62], [-1.3, 0.02, -1.62], [0, 1.5, -1.55], '#5c2616'); k.cyl(0.03, 0.03, 3.3, '#c1b9a5', 0, 1.56, 0, Math.PI / 2); for (const x of [-1.8, 1.8]) for (const z of [-1.5, 1.5]) k.box(0.05, 0.2, 0.05, WOOD2, x, 0.1, z, 0, 0, 0.3); k.box(0.8, 0.12, 0.5, '#3f5240', 0.4, 0.08, 2.1, 0, 0.3); },
    lamp(k) { k.cyl(0.06, 0.08, 4.2, '#3c4144', 0, 2.1, 0, 0, 0, 8); k.box(0.7, 0.06, 0.06, '#3c4144', 0.3, 4.15, 0); k.box(0.36, 0.12, 0.26, '#55595c', 0.6, 4.1, 0); k.box(0.28, 0.02, 0.2, '#fff1c4', 0.6, 4.03, 0); k.cyl(0.22, 0.26, 0.2, '#6d6f6c', 0, 0.1, 0); },
    logs(k) { for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) { const z = (i - (3 - r) / 2) * 0.42, y = 0.21 + r * 0.36, l = 2.7 + k.r() * 0.3; k.cyl(0.21, 0.21, l, '#5d4028', 0, y, z, 0, Math.PI / 2, 8, 0.3); for (const s of [-1, 1]) k.cyl(0.17, 0.17, 0.02, '#b98d5a', s * l / 2, y, z, 0, Math.PI / 2, 8); } },
    camp(k) { for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28; k.put(new T.IcosahedronGeometry(0.17, 0), '#6d6c66', Math.cos(a) * 0.55, 0.1, Math.sin(a) * 0.55, a, a, 0, 0.3); } for (let i = 0; i < 4; i++) k.cyl(0.05, 0.05, 0.8, '#2b211a', 0, 0.16, 0, 1.2, 0, 5); },
    shed(k, p) {
      const a = p.tone ? '#6d6a5e' : '#7a7568', b = '#4b4a45'; k.box(3.3, 2, 2.9, a, 0, 1, 0); for (let i = 0; i < 12; i++) { k.box(0.03, 2, 0.03, b, -1.65 + i * 0.3, 1, 1.46); k.box(0.03, 2, 0.03, b, 1.66, 1, -1.45 + i * 0.265); }
      k.tri([-1.65, 2, 1.45], [1.65, 2, 1.45], [0, 2.85, 1.45], a).tri([1.65, 2, -1.45], [-1.65, 2, -1.45], [0, 2.85, -1.45], a); for (const s of [-1, 1]) { k.box(2.1, 0.09, 3.4, '#3d4245', s * 0.93, 2.42, 0, 0, 0, -s * 0.475); for (let i = 0; i < 6; i++) k.box(2.1, 0.05, 0.05, '#565c5f', s * 0.93, 2.5, -1.5 + i * 0.6, 0, 0, -s * 0.475); }
      k.box(1.05, 1.75, 0.08, WOOD2, 0, 0.88, 1.48); k.box(1.1, 0.12, 0.1, '#8d8674', 0, 1.8, 1.5); k.box(0.9, 0.08, 0.05, '#8d8674', 0, 0.9, 1.53, 0, 0, 0.9); k.box(0.08, 0.08, 0.06, CHROME, 0.38, 0.9, 1.54);
    },
    house(k, p) {
      const [wall, trim, roof] = [['#8f8a78', '#c6bfa8', '#46403c'], ['#6e7b78', '#b9bdb0', '#50423a'], ['#8a6f55', '#c2ae8c', '#3b3d42'], ['#6f2f24', '#b9ae98', '#4b4a48']][p.tone], w = p.hw * 2, d = p.hd * 2, h = p.loot === 'barn' ? 3.6 : 2.9, up = p.hd * 0.72, sl = Math.atan2(up, p.hd);
      k.box(w + 0.1, 0.35, d + 0.1, '#5c5a55', 0, 0.17, 0); k.box(w, h, d, wall, 0, h / 2 + 0.2, 0); for (let y = 0.5; y < h; y += 0.27) k.box(w + 0.05, 0.035, d + 0.05, col(wall).clone().multiplyScalar(0.72).getHexString().replace(/^/, '#'), 0, y, 0);
      const t = h + 0.2; for (const s of [-1, 1]) { const x = s * p.hw; s > 0 ? k.tri([x, t, p.hd], [x, t, -p.hd], [x, t + up, 0], wall) : k.tri([x, t, -p.hd], [x, t, p.hd], [x, t + up, 0], wall); for (const z of [-1, 1]) k.box(0.18, h, 0.18, trim, x, t - h / 2, z * p.hd); const len = Math.hypot(up, p.hd) + 0.55; k.box(w + 0.9, 0.14, len, roof, 0, t + up / 2 - 0.05, s * (p.hd / 2 + 0.12), s * sl); for (let i = 1; i < 7; i++) k.box(w + 0.92, 0.03, 0.05, '#2c2a29', 0, t + up - i / 7 * (up + 0.3) + 0.1, s * (i / 7 * (p.hd + 0.4)), s * sl); }
      k.box(w + 0.95, 0.12, 0.25, '#2f2d2c', 0, t + up + 0.06, 0); if (p.loot !== 'barn') { k.box(0.7, 1.7, 0.7, '#6d4a3d', p.hw * 0.5, t + up * 0.8, -p.hd * 0.35); k.box(0.82, 0.14, 0.82, '#4d4946', p.hw * 0.5, t + up * 0.8 + 0.9, -p.hd * 0.35); }
      const win = (x, z, ry) => { const m = k.m.clone(); k.m.multiply(new T.Matrix4().makeRotationY(ry).setPosition(x, 1.75, z)); k.box(1.25, 1.35, 0.1, trim, 0, 0, 0); k.box(1.05, 1.15, 0.13, '#161b1d', 0, 0, 0); if (k.r() < 0.65) for (const [y, a] of [[0.3, 0.08], [-0.05, -0.12], [-0.38, 0.05]]) k.box(1.4, 0.2, 0.06, PALE, 0, y, 0.1, 0, 0, a, 0.3); else k.box(0.05, 1.15, 0.15, trim, 0, 0, 0); k.m.copy(m); };
      const [dx, dz] = p.door, side = (f, n, ry, along, off, has) => { for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * 2 - 1; if (has && Math.abs(u) < 0.25) continue; along === 'x' ? win(u * p.hw * 0.95, off, ry) : win(off, u * p.hd * 0.95, ry); } };
      side(0, 5, 0, 'x', p.hd, dz === 1); side(0, 3, Math.PI / 2, 'z', p.hw, dx === 1); side(0, 3, -Math.PI / 2, 'z', -p.hw, dx === -1); side(0, 4, Math.PI, 'x', -p.hd, false);
      const m = k.m.clone(); k.m.multiply(new T.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(dx * p.hw, 0, dz * p.hd)); const dw = p.loot === 'barn' ? 2.6 : 1.1; k.box(dw + 0.3, 2.45, 0.12, trim, 0, 1.4, 0); k.box(dw, 2.2, 0.18, '#4a2f20', 0, 1.35, 0); if (dw > 2) { k.box(2.9, 0.12, 0.2, trim, 0, 1.35, 0.06, 0, 0, 0.75); k.box(2.9, 0.12, 0.2, trim, 0, 1.35, 0.06, 0, 0, -0.75); } else { k.box(0.09, 0.09, 0.1, CHROME, 0.4, 1.3, 0.12); k.box(2, 0.14, 1.1, '#6a6862', 0, 0.07, 0.5); k.box(2.2, 0.08, 1.3, roof, 0, 2.85, 0.6, 0.18); for (const s of [-1, 1]) k.box(0.1, 2.8, 0.1, trim, s * 0.95, 1.4, 1.1); } k.m.copy(m);
    },
  };
  function tower(k) {
    const h = M.TOWER.top, a = 1.55, b = 1.25; for (const x of [-1, 1]) for (const z of [-1, 1]) { const l = Math.hypot(h, (a - b) * 1.4); k.box(0.22, l + 0.1, 0.22, WOOD2, x * (a + b) / 2, h / 2, z * (a + b) / 2, -z * (a - b) / h * 1, 0, x * (a - b) / h); k.box(0.16, 2.1, 0.16, WOOD2, x * 1.4, h + 1.05, z * 1.4); }
    for (const [y, r] of [[1.5, 1.46], [3.3, 1.36]]) for (const s of [-1, 1]) { k.box(r * 2, 0.13, 0.1, WOOD, 0, y, s * r); k.box(0.1, 0.13, r * 2, WOOD, s * r, y, 0); }
    for (const s of [-1, 1]) for (const [y, t] of [[2.4, 0.56], [2.4, -0.56], [4.2, 0.6], [4.2, -0.6], [0.75, 0.5], [0.75, -0.5]]) { k.box(3.1, 0.1, 0.07, '#77593b', 0, y, s * 1.42, 0, 0, t); k.box(0.07, 0.1, 3.1, '#77593b', s * 1.42, y, 0, t); }
    for (let i = 0; i < 9; i++) k.box(0.36, 0.12, 3.4, i % 2 ? WOOD : '#7e5330', -1.52 + i * 0.38, h, 0, 0, 0, 0, 0.25);
    for (const s of [-1, 1]) { for (const y of [0.5, 0.95]) { k.box(3.3, 0.12, 0.08, PALE, 0, h + y, s * 1.6); k.box(0.08, 0.12, 3.3, PALE, s * 1.6, h + y, 0); } for (let i = 0; i < 6; i++) { k.box(0.42, 0.5, 0.05, WOOD, -1.35 + i * 0.54, h + 0.32, s * 1.62, 0, 0, 0, 0.3); if (s > 0 || i > 2) k.box(0.05, 0.5, 0.42, WOOD, s * 1.62, h + 0.32, -1.35 + i * 0.54, 0, 0, 0, 0.3); } }
    const t = h + 2.1, r = 2.15, y2 = t + 1.05, c = ['#5c4735', '#6d543e', '#503d2d', '#654e39'], q = [[-r, t, r], [r, t, r], [r, t, -r], [-r, t, -r]]; q.forEach((p, i) => { const n = q[(i + 1) % 4]; k.tri(p, n, [0, y2, 0], c[i]); k.tri(n, p, [0, t + 0.05, 0], '#2b1c12'); for (let j = 1; j < 4; j++) { const f = j / 4, m = 1 - f; k.box(j % 1 + 0.01 + r * 2 * m, 0.05, 0.05, '#3b2617', (p[0] + n[0]) / 2 * m, t + (y2 - t) * f + 0.03, (p[2] + n[2]) / 2 * m, 0, i % 2 ? Math.PI / 2 : 0, 0); } });
    for (let i = 0; i < 12; i++) k.box(0.06, 0.06, 0.6, PALE, -1.75 + i * 0.01, 0.4 + i * 0.42, 0); for (const z of [-0.32, 0.32]) k.box(0.09, h + 0.7, 0.09, WOOD2, -1.72, h / 2 + 0.3, z);
    k.box(0.7, 0.3, 0.4, '#6d6a4a', 0.9, h + 0.22, -1.1); k.box(0.5, 0.35, 0.5, '#7f6345', -0.9, h + 0.24, 1.1);
  }
  // 0 whole, 1 battered, 2 fallen. Along x, 2 m long.
  function fence(state, seed) {
    const k = new Kit(); k.r = M.rng(seed); const tones = ['#94704a', '#846240', '#a07c52', '#77583a']; if (state < 2) { for (const y of [0.55, 1.6]) k.box(2, 0.13, 0.07, WOOD2, 0, y, -0.08); k.box(0.17, 2.25, 0.17, '#574231', -0.95, 1.12, -0.12); }
    for (let i = 0; i < 7; i++) { const x = -0.86 + i * 0.287, h = 1.95 + k.r() * 0.22, t = tones[Math.floor(k.r() * 4)]; if (state === 0) k.box(0.265, h, 0.055, t, x, h / 2, 0, 0, 0, (k.r() - 0.5) * 0.025, 0.2); else if (state === 1) { const m = k.r(); if (m < 0.35) continue; if (m < 0.6) k.box(0.265, 1.1, 0.055, t, x, 0.55, 0, 0.1); else k.box(0.265, h, 0.055, t, x, h / 2, 0, (k.r() - 0.5) * 0.25, 0, (k.r() - 0.5) * 0.2); } else k.box(0.265, 0.6 + k.r() * 1.2, 0.055, t, x, 0.06 + i * 0.012, (k.r() - 0.5) * 0.9, Math.PI / 2, 0, k.r() * 1.6); }
    if (state === 2) k.box(0.17, 0.7, 0.17, '#574231', -0.95, 0.35, -0.12, 0, 0, 0.2); return k.done();
  }
  function gateLeaf() { const k = new Kit(); for (let i = 0; i < 10; i++) k.box(0.275, 2.05, 0.06, i % 3 ? '#8a6744' : '#9b764e', 0.17 + i * 0.29, 1.12, 0, 0, 0, 0, 0.2); for (const y of [0.35, 1.9]) k.box(2.95, 0.16, 0.09, '#4a4d4c', 1.5, y, 0.05); k.box(3.2, 0.14, 0.08, '#4a4d4c', 1.5, 1.12, 0.06, 0, 0, 0.48); k.box(0.12, 0.3, 0.14, '#222', 2.8, 1.1, 0.08); return k.done(); }
  function gatePosts() { const k = new Kit(); for (const x of [-3.08, 3.08]) { k.box(0.34, 2.7, 0.34, '#574231', x, 1.35, 0); k.box(0.42, 0.12, 0.42, '#3f2817', x, 2.75, 0); } return k.done(); }

  // ---------- plants ----------
  function rough(geo, amt, r) { const a = geo.attributes.position, seen = {}; for (let i = 0; i < a.count; i++) { const id = [a.getX(i), a.getY(i), a.getZ(i)].map(v => v.toFixed(2)).join(), k = seen[id] || (seen[id] = 1 + (r() - 0.5) * amt); a.setXYZ(i, a.getX(i) * k, a.getY(i) * k, a.getZ(i) * k); } geo.computeVertexNormals(); return geo; }
  function tree(kind) {
    const k = new Kit(), r = k.r = M.rng(20 + kind);
    if (kind === 0) { k.cyl(0.1, 0.22, 2.4, '#4d3a2a', 0, 1.2, 0, 0, 0, 7); for (let i = 0; i < 6; i++) { const w = 1.75 - i * 0.27, g = rough(new T.ConeGeometry(w, 1.55, 9, 1).toNonIndexed(), 0.34, r); k.put(g, ['#2f4128', '#364a2c', '#3c5230', '#3f5733', '#486037', '#51693d'][i], (r() - 0.5) * 0.12, 1.7 + i * 0.78, (r() - 0.5) * 0.12, 0, r() * 6, 0, 0.1); } }
    if (kind === 1) { k.cyl(0.13, 0.24, 2.6, '#54402d', 0, 1.3, 0, 0, 0, 7); k.cyl(0.05, 0.09, 1.3, '#54402d', 0.4, 2.5, 0, 0, -0.8, 5); for (let i = 0; i < 11; i++) { const a = r() * 6.28, d = i ? 0.55 + r() * 0.75 : 0, y = 3.1 + r() * 1.5; k.put(rough(new T.IcosahedronGeometry(0.75 + r() * 0.35, 1), 0.3, r), y > 3.9 ? '#66743c' : y > 3.4 ? '#55652f' : '#414f27', Math.cos(a) * d, y, Math.sin(a) * d, r() * 3, r() * 3, 0, 0.18); } }
    if (kind === 2) { k.cyl(0.08, 0.2, 3.4, '#5b5147', 0, 1.7, 0, 0, 0, 6); for (let i = 0; i < 6; i++) { const a = i * 1.15, y = 1.6 + i * 0.33; k.box(0.07, 1.4, 0.07, '#5b5147', Math.cos(a) * 0.45, y + 0.4, Math.sin(a) * 0.45, Math.sin(a) * 0.8, 0, -Math.cos(a) * 0.8); } }
    return k.done();
  }
  function bush() { const k = new Kit(), r = k.r = M.rng(9); for (let i = 0; i < 6; i++) { const a = i * 1.05; k.put(rough(new T.IcosahedronGeometry(0.36 + r() * 0.2, 1), 0.4, r), i % 2 ? '#4b5a2c' : '#5c6a34', Math.cos(a) * 0.4 * (i > 0), 0.28 + r() * 0.25, Math.sin(a) * 0.4 * (i > 0), 0, r() * 3, 0, 0.2); } return k.done(); }
  function rock() { const k = new Kit(); k.put(rough(new T.IcosahedronGeometry(0.4, 0), 0.5, k.r), '#77756c', 0, 0.12, 0); k.put(rough(new T.IcosahedronGeometry(0.22, 0), 0.5, k.r), '#69675f', 0.4, 0.06, 0.2); return k.done(); }
  function grass() { const p = [], n = [], c = [], r = M.rng(3), lo = new T.Color('#59643a'), hi = new T.Color('#98a266'); for (let i = 0; i < 6; i++) { const a = i * 1.05 + r(), x = Math.cos(a) * 0.13 * r() * 2, z = Math.sin(a) * 0.13 * r() * 2, h = 0.22 + r() * 0.26, w = 0.035, bx = Math.cos(a + 1.57) * w, bz = Math.sin(a + 1.57) * w; p.push(x - bx, 0, z - bz, x + bx, 0, z + bz, x + Math.cos(a) * 0.13, h, z + Math.sin(a) * 0.13); for (let j = 0; j < 3; j++) n.push(0, 1, 0); c.push(lo.r, lo.g, lo.b, lo.r, lo.g, lo.b, hi.r, hi.g, hi.b); } const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); return g; }
  function dropBox() { const k = new Kit(); k.box(1.5, 0.95, 1.1, '#58624a', 0, 0.6, 0); for (const x of [-0.55, 0.55]) k.box(0.1, 1, 1.16, '#2f3528', x, 0.6, 0); k.box(1.6, 0.12, 1.2, WOOD2, 0, 0.08, 0); k.box(0.5, 0.3, 0.02, '#c8bfa4', 0, 0.7, 0.57); for (let i = 0; i < 6; i++) k.put(rough(new T.IcosahedronGeometry(0.7, 1), 0.4, k.r), i % 2 ? '#c2571f' : '#cfc6b3', 1.5 + i * 0.35, 0.05, Math.sin(i * 2) * 0.7, 0, i, 0).at(0, 0, 0); return k.done(); }

  // ---------- people: each part starts at its joint; they face +z ----------
  function limb(a, b, len, hex, extra) { const k = new Kit(); k.cyl(a, b, len, hex, 0, -len / 2, 0, 0, 0, 8, 0); k.put(new T.SphereGeometry(a, 8, 5), hex, 0, 0, 0, 0, 0, 0, 0); if (extra) extra(k); return k.done(); }
  function torso(shirt, belt, extra) { const k = new Kit(); const g = new T.CylinderGeometry(0.21, 0.165, 0.5, 10); g.scale(1.08, 1, 0.68); k.put(g, shirt, 0, 0.29, 0, 0, 0, 0, 0); const s = new T.SphereGeometry(0.21, 10, 6, 0, 6.29, 0, 1.6); s.scale(1.12, 0.5, 0.72); k.put(s, shirt, 0, 0.53, 0, 0, 0, 0, 0); const h = new T.CylinderGeometry(0.17, 0.18, 0.17, 10); h.scale(1.05, 1, 0.72); k.put(h, belt, 0, -0.01, 0, 0, 0, 0, 0); k.cyl(0.065, 0.075, 0.12, '#b98f70', 0, 0.63, 0, 0, 0, 8, 0); if (extra) extra(k); return k.done(); }
  function head(skin, hair, extra) { const k = new Kit(); const g = new T.SphereGeometry(0.135, 12, 9); g.scale(0.92, 1.15, 1); k.put(g, skin, 0, 0.15, 0.01, 0, 0, 0, 0); k.box(0.035, 0.05, 0.05, skin, 0, 0.13, 0.145, 0, 0, 0, 0); if (hair) { const h = new T.SphereGeometry(0.148, 12, 6, 0, 6.29, 0, 1.5); h.scale(0.95, 1.1, 1.02); k.put(h, hair, 0, 0.17, -0.02, -0.28, 0, 0, 0); } for (const s of [-1, 1]) k.box(0.03, 0.022, 0.02, '#120f0d', s * 0.05, 0.17, 0.132, 0, 0, 0, 0); if (extra) extra(k); return k.done(); }
  const ZOMBIE = () => ({ // white parts take each zombie's own colour
    torso: torso('#ffffff', '#4b463f', k => { k.box(0.2, 0.17, 0.03, '#5b1712', 0.05, 0.3, 0.145, 0, 0, 0.3, 0); k.box(0.1, 0.22, 0.03, '#46100c', -0.09, 0.22, 0.135, 0, 0, -0.2, 0); }), head: head('#8d9a7c', null, k => { const h = new T.SphereGeometry(0.145, 9, 5, 0, 4.4, 0, 1.2); h.scale(0.95, 1.12, 1.02); k.put(h, '#2c241c', 0, 0.17, -0.02, -0.4, 0, 0, 0); k.box(0.1, 0.05, 0.05, '#4a0f0b', 0, 0.075, 0.115, 0, 0, 0, 0); }),
    arm: limb(0.066, 0.055, 0.29, '#ffffff'), fore: limb(0.053, 0.04, 0.27, '#8a9779', k => { k.box(0.075, 0.11, 0.045, '#6b2a20', 0, -0.32, 0, 0, 0, 0, 0); }), thigh: limb(0.088, 0.07, 0.43, '#ffffff'), shin: limb(0.068, 0.052, 0.4, '#ffffff', k => { k.box(0.1, 0.08, 0.23, '#2a2521', 0, -0.42, 0.045, 0, 0, 0, 0); }),
  });
  const HERO = () => ({
    torso: torso('#5a5b3c', '#3a2f22', k => { const v = new T.CylinderGeometry(0.228, 0.19, 0.38, 10); v.scale(1.06, 1, 0.74); k.put(v, '#8a7448', 0, 0.33, 0, 0, 0, 0, 0); for (const x of [-0.12, 0, 0.12]) k.box(0.09, 0.12, 0.05, '#5f4f30', x, 0.23, 0.165, 0, 0, 0, 0); for (const s of [-1, 1]) k.box(0.055, 0.4, 0.38, '#4a3e28', s * 0.13, 0.42, 0, 0, 0, 0, 0); k.box(0.34, 0.42, 0.18, '#46503a', 0, 0.36, -0.25, 0, 0, 0, 0); k.box(0.28, 0.18, 0.09, '#3a4330', 0, 0.28, -0.37, 0, 0, 0, 0); k.cyl(0.07, 0.07, 0.38, '#94794c', 0, 0.62, -0.25, 0, Math.PI / 2, 8, 0); k.box(0.36, 0.05, 0.05, '#2b2118', 0, 0.06, 0.12, 0, 0, 0, 0); }),
    head: head('#c79a78', '#3b2619', k => { const c = new T.SphereGeometry(0.155, 12, 5, 0, 6.29, 0, 1.45); c.scale(0.97, 0.95, 1.04); k.put(c, '#6b6a45', 0, 0.2, -0.005, 0, 0, 0, 0); k.box(0.2, 0.02, 0.13, '#57563a', 0, 0.215, 0.18, 0.15, 0, 0, 0); k.box(0.17, 0.07, 0.1, '#3b2619', 0, 0.06, 0.09, 0, 0, 0, 0); }),
    arm: limb(0.07, 0.06, 0.29, '#5a5b3c'), fore: limb(0.057, 0.045, 0.27, '#5a5b3c', k => { k.box(0.075, 0.1, 0.06, '#2f2a22', 0, -0.31, 0, 0, 0, 0, 0); }), thigh: limb(0.092, 0.075, 0.43, '#46505c'), shin: limb(0.072, 0.06, 0.4, '#46505c', k => { k.box(0.12, 0.1, 0.25, '#33271c', 0, -0.41, 0.045, 0, 0, 0, 0); k.box(0.14, 0.12, 0.13, '#2d3238', 0, -0.03, 0.03, 0, 0, 0, 0); }),
    rifle: (() => { const k = new Kit(); k.box(0.055, 0.1, 0.42, '#22252a', 0, 0, 0.1); k.cyl(0.016, 0.016, 0.36, '#15171a', 0, 0.02, 0.47, Math.PI / 2, 0, 6); k.box(0.05, 0.06, 0.22, '#5d4329', 0, 0.01, 0.36); k.box(0.045, 0.2, 0.08, '#1a1c20', 0, -0.13, 0.17, 0.25); k.box(0.05, 0.1, 0.24, '#5d4329', 0, -0.03, -0.2, -0.12); k.box(0.03, 0.05, 0.14, '#111', 0, 0.08, 0.1); return k.done(); })(),
    pistol: (() => { const k = new Kit(); k.box(0.04, 0.06, 0.22, '#24272b', 0, 0.02, 0.2); k.box(0.038, 0.13, 0.06, '#3a2c20', 0, -0.05, 0.13, 0.2); return k.done(); })(),
    bat: (() => { const k = new Kit(); k.cyl(0.045, 0.022, 0.82, '#9a6d3f', 0, 0, 0.36, Math.PI / 2, 0, 8); for (let i = 0; i < 6; i++) k.box(0.14, 0.012, 0.012, '#9aa0a3', 0, 0, 0.5 + i * 0.045, 0, 0, i * 1.1); return k.done(); })(),
  });
  root.FModels = { Kit, CAR, PROP, tower, fence, gateLeaf, gatePosts, tree, bush, rock, grass, dropBox, ZOMBIE, HERO };
})(this);
