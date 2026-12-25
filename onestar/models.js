// Machines, buildings and the tower, built from simple solids with an ink outline baked into the same mesh.
(function () {
  'use strict';
  const T = THREE, M = new T.Matrix4(), Q = new T.Quaternion(), EU = new T.Euler();
  T.ColorManagement.enabled = false;
  class Build {
    constructor() { this.p = []; this.n = []; this.c = []; }
    // Adds a solid: size, place, turn, colour. `ink` is how thick its outline is.
    add(g, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, ink = .022) {
      g = g.index ? g.toNonIndexed() : g.clone(); M.compose(new T.Vector3(x, y, z), Q.setFromEuler(EU.set(rx, ry, rz)), new T.Vector3(sx, sy, sz)); g.applyMatrix4(M); g.computeVertexNormals();
      const P = g.attributes.position.array, N = g.attributes.normal.array, k = new T.Color(col), sum = {}, key = i => (P[i] * 500 | 0) + ',' + (P[i + 1] * 500 | 0) + ',' + (P[i + 2] * 500 | 0);
      for (let i = 0; i < P.length; i += 3) { this.p.push(P[i], P[i + 1], P[i + 2]); this.n.push(N[i], N[i + 1], N[i + 2]); this.c.push(k.r, k.g, k.b); if (ink) { const q = sum[key(i)] || (sum[key(i)] = [0, 0, 0]); q[0] += N[i]; q[1] += N[i + 1]; q[2] += N[i + 2]; } }
      if (ink) for (let i = 0; i < P.length; i += 9) for (const j of [0, 6, 3]) { const q = sum[key(i + j)], l = Math.hypot(...q) || 1; this.p.push(P[i + j] + q[0] / l * ink, P[i + j + 1] + q[1] / l * ink, P[i + j + 2] + q[2] / l * ink); this.n.push(0, 1, 0); this.c.push(0, 0, 0); }
      return this;
    }
    done() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3)); return g; }
  }
  const box = new T.BoxGeometry(1, 1, 1), ball = new T.IcosahedronGeometry(.5, 1), cone = new T.ConeGeometry(.5, 1, 5), rod = new T.CylinderGeometry(.5, .5, 1, 6), taper = new T.CylinderGeometry(.36, .5, 1, 6), wedge = new T.CylinderGeometry(.001, .5, 1, 4), log = new T.CylinderGeometry(.42, .5, 1, 7);

  const HAIR = ['#14121a', '#a3241f', '#d9b45a', '#cfd3dc', '#5a3522', '#3a4b6e', '#74608c', '#2b2320'];
  const SKIN = ['#f0c6a0', '#d99f74', '#8a5a3c', '#f5d5b8'];
  const cata = () => { const b = new Build(); for (const s of [-1, 1]) { b.add(box, '#5a4029', s * .8, .5, 0, 0, 0, 0, .22, .25, 3, .04).add(box, '#6b4c30', s * .8, 1.2, .2, .3, 0, 0, .2, 1.6, .2, .04); for (const z of [-1.1, 1.1]) b.add(rod, '#3a2a1d', s * 1.05, .45, z, 0, 0, 1.57, .9, .18, .9, .04); } b.add(rod, '#3a2a1d', 0, 1.8, .4, 0, 0, 1.57, .2, 1.9, .2, .04).add(box, '#5a4029', 0, .55, -1.2, 0, 0, 0, 1.6, .2, .2, .04); return b.done(); };
  const cataArm = () => new Build().add(box, '#7a5636', 0, .7, 0, 0, 0, 0, .2, 3, .2, .04).add(ball, '#4a3626', 0, 2.2, .1, 0, 0, 0, .8, .5, .8, .04).add(ball, '#77706a', 0, 2.4, .1, 0, 0, 0, .55, .55, .55, .03).done();
  const totem = () => { const b = new Build().add(log, '#4a3323', 0, 1.7, 0, 0, 0, 0, .7, 3.4, .7, .05).add(box, '#7d1d1a', 0, 2.5, .3, 0, 0, 0, .8, .8, .4, .05).add(box, '#ffcf4a', -.18, 2.6, .52, 0, 0, -.3, .2, .12, .05, 0).add(box, '#ffcf4a', .18, 2.6, .52, 0, 0, .3, .2, .12, .05, 0).add(box, '#efe6c8', 0, 2.3, .52, 0, 0, 0, .5, .1, .05, 0); for (const s of [-1, 1]) b.add(cone, '#e8dcc0', s * .65, 3.3, 0, 0, 0, -s * .7, .3, 1.3, .3, .04).add(box, '#5b1118', s * .9, 1.7, 0, 0, 0, s * .1, .5, 1.3, .04, .03); return b.done(); };

  const PROP = {
    hut: () => { const b = new Build().add(new T.CylinderGeometry(.5, .5, 1, 8), '#6b4f35', 0, .8, 0, 0, 0, 0, 2.9, 1.6, 2.9, .06).add(new T.ConeGeometry(.5, 1, 8), '#8b6d3c', 0, 2.4, 0, 0, .2, 0, 4, 1.9, 4, .07).add(box, '#17100c', 0, .7, 1.4, 0, 0, 0, .8, 1.3, .25, 0); for (const s of [-1, 1]) b.add(cone, '#e8dcc0', s * .5, 1.6, 1.5, .4, 0, -s * .4, .14, .6, .14); return b.done(); },
    house: () => { const b = new Build().add(box, '#8d8378', 0, 1.3, 0, 0, 0, 0, 4, 2.6, 3.4, .06), roof = '#5b3630'; for (const s of [-1, 1]) b.add(box, roof, s * 1.1, 3.35, 0, 0, 0, -s * .72, 3, .2, 4, .05).add(box, '#4a3426', s * 1.9, 1.3, 1.72, 0, 0, 0, .22, 2.6, .1, 0); return b.add(box, '#7d746a', 0, 3.1, 0, 0, 0, .785, 1.9, 1.9, 3.3, 0).add(box, '#33231a', .5, .95, 1.74, 0, 0, 0, .95, 1.9, .1, .02).add(box, '#ffb14a', -.9, 1.5, 1.73, 0, 0, 0, .7, .7, .06, .03).add(box, '#4a3426', 0, 2.55, 1.74, 0, 0, 0, 4, .2, .1, 0).add(box, '#5e5a58', 1.2, 3.9, -.8, 0, 0, 0, .6, 1.8, .6, .05).done(); },
    rubble: () => { const b = new Build(), R = Sim.seeded(4); b.add(box, '#6f675e', -1.7, .7, 0, 0, 0, .05, .3, 1.5, 3, .05).add(box, '#6f675e', 0, .45, -1.5, 0, 0, 0, 3, .9, .3, .05); for (let i = 0; i < 13; i++) b.add(box, R() < .5 ? '#3a2c25' : '#625b54', (R() - .5) * 3.4, .15 + R() * .4, (R() - .5) * 3, R() * 3, R() * 3, R(), .3 + R(), .25, .25 + R() * .5, .04); return b.done(); },
    wreck: () => { const b = new Build().add(box, '#2e2925', 0, .8, 0, .1, 0, .16, 2, .5, 3.4, .05).add(box, '#3a322c', .3, 1.4, -.8, .3, 0, .2, 1.8, 1, .15, .04); for (const [x, z, r] of [[-1.1, 1, 0], [1.1, -1, 0], [1.4, 1.4, 1.2]]) b.add(rod, '#241f1c', x, r ? .1 : .6, z, 0, 0, r ? .2 : 1.57, 1.2, .2, 1.2, .04); return b.done(); },
    barrel: () => new Build().add(new T.CylinderGeometry(.42, .42, 1, 9), '#8c2a20', 0, .55, 0, 0, 0, 0, 1, 1.1, 1, .04).add(rod, '#33302f', 0, .3, 0, 0, 0, 0, .92, .1, .92, 0).add(rod, '#33302f', 0, .85, 0, 0, 0, 0, .92, .1, .92, 0).done(),
    chest: () => new Build().add(box, '#7a4f28', 0, .35, 0, 0, 0, 0, 1.2, .6, .8, .04).add(box, '#8f5f30', 0, .72, 0, 0, 0, 0, 1.24, .22, .84, .04).add(box, '#ffd15a', 0, .55, .42, 0, 0, 0, .2, .28, .06, .02).add(box, '#d8a33a', -.45, .5, 0, 0, 0, 0, .1, .84, .88, 0).add(box, '#d8a33a', .45, .5, 0, 0, 0, 0, .1, .84, .88, 0).done(),
    tent: () => { const b = new Build(); for (const s of [-1, 1]) b.add(box, s > 0 ? '#a89878' : '#92835f', s * .85, 1.05, 0, 0, 0, s * .62, .1, 2.6, 3.4, .05); return b.add(rod, '#4a3426', 0, 2.1, 0, 1.57, 0, 0, .1, 3.9, .1, .02).add(box, '#2c2620', 0, .8, -1.5, 0, 0, .785, 1.3, 1.3, .05, 0).done(); },
    fire: () => { const b = new Build(); for (let i = 0; i < 5; i++) b.add(log, '#3a261a', 0, .2, 0, 1.2, i * 1.26, 0, .2, 1.2, .2, .03); for (let i = 0; i < 9; i++) b.add(ball, '#77716c', Math.sin(i * .7) * .85, .1, Math.cos(i * .7) * .85, 0, i, 0, .35, .3, .35, .03); return b.done(); },
    pale: () => { const b = new Build(); for (let i = -2; i < 3; i++) b.add(log, '#5d4430', 0, 1.1 + (i & 1) * .12, i * .75, 0, 0, 0, .55, 2.3, .55, .04).add(cone, '#6b5038', 0, 2.5 + (i & 1) * .12, i * .75, 0, 0, 0, .5, .6, .5, .04); return b.done(); },
    spike: () => { const b = new Build().add(log, '#4a3626', 0, .7, 0, 0, 0, 1.57, .2, 2.6, .2, .03); for (let i = -2; i < 3; i++) b.add(taper, '#5d4430', i * .55, .7, 0, i % 2 ? .8 : -.8, 0, 0, .15, 2, .15, .03); return b.done(); },
    pillar: () => new Build().add(box, '#3a3a48', 0, .3, 0, 0, 0, 0, 2.2, .6, 2.2, .06).add(new T.CylinderGeometry(.42, .5, 1, 8), '#4a4a5a', 0, 3.3, 0, 0, 0, 0, 1.6, 5.6, 1.6, .06).add(box, '#3a3a48', 0, 6.2, 0, .05, .2, .06, 2, .5, 2, .06).done(),
    stone: () => { const b = new Build(); for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; b.add(box, '#4c4960', Math.sin(a) * 2.4, .12, Math.cos(a) * 2.4, 0, a, 0, 1.7, .24, .8, .04); } return b.add(new T.CylinderGeometry(.5, .5, 1, 8), '#3b384c', 0, .15, 0, 0, 0, 0, 3.8, .3, 3.8, .05).add(new T.OctahedronGeometry(.5, 0), '#a67bff', 0, 2.3, 0, 0, 0, 0, 1.3, 2.9, 1.3, .05).done(); }
  };
  // The tower: too big to be anywhere but the horizon.
  function tower() {
    const b = new Build(); let y = 0; const c = (r1, r2, h, col) => { b.add(new T.CylinderGeometry(r2, r1, h, 10), col, 0, y + h / 2, 0, 0, y * .02, 0, 1, 1, 1, .4); y += h; };
    c(22, 19, 14, '#34344a'); for (let i = 0; i < 11; i++) { c(16.500 - i * 1.05, 15.800 - i * 1.05, 17, i % 2 ? '#3a3a52' : '#40405a'); c(18 - i * 1.05, 17 - i * 1.05, 2, '#2a2a3c'); }
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; b.add(cone, '#2f2f44', Math.sin(a) * 5, y + 9, Math.cos(a) * 5, 0, 0, 0, 3.4, 24, 3.4, .3); }
    for (let i = 0; i < 46; i++) { const a = -1.3 + (i * 1.37 % 2.6), h = 20 + i * 4.3, r = 16.2 - (h - 14) / 19 * 1.05; b.add(box, '#ffb75a', Math.sin(a) * r, h, Math.cos(a) * r, 0, a, 0, .9, 2.4, .7, 0); }
    b.add(box, '#23232f', 0, 6.500, 20, 0, 0, 0, 12, 13, 3, .3).add(box, '#8f5cff', 0, 5, 21.300, 0, 0, 0, 6, 9, .6, 0); return b.done();
  }
  window.Models = { cata, cataArm, totem, PROP, tower, HAIR, SKIN };
})();
