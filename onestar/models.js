// Every figure and building, built from simple solids with an ink outline baked into the same mesh.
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
  const spikes = (b, col, n, r, y, len, seed, back = 0) => { const R = Sim.seeded(seed); for (let i = 0; i < n; i++) { const a = i / n * 6.283 + R() * .5, t = .5 + R() * .7 + (Math.cos(a) < 0 ? back : 0); b.add(wedge, col, Math.sin(a) * r * .8, y + R() * .05, Math.cos(a) * r * .7, t * Math.cos(a), 0, -t * Math.sin(a), .17, len * (.8 + R() * .5), .12, .012); } };

  // Parts pivot at the joint: hips, neck, shoulders. All face +z and stand about 1.75 m tall.
  const JOINT = { body: [0, .86, 0], head: [0, 1.42, 0], armL: [-.27, 1.34, 0], armR: [.27, 1.34, 0], legL: [-.12, .86, 0], legR: [.12, .86, 0], cape: [0, 1.38, -.13] };
  const HAIR = ['#14121a', '#a3241f', '#d9b45a', '#cfd3dc', '#5a3522', '#3a4b6e', '#74608c', '#2b2320'], CLOTH = { blade: ['#5b2230', '#2b2a33'], guard: ['#5d6672', '#2f3a4d'], bow: ['#4c5b36', '#3a2d22'], staff: ['#4a3a78', '#241f38'], you: ['#b9a98f', '#2b2a30'], sold: ['#5f7188', '#33394a'], solb: ['#74694e', '#33394a'] };
  const SKIN = ['#f0c6a0', '#d99f74', '#8a5a3c', '#f5d5b8'];
  function weapon(b, kind, y = -.56, stars = 1) {
    const steel = stars > 3 ? '#ffe9a8' : '#c9d3de';
    if (kind === 'sword') b.add(box, steel, 0, y, .55, 0, 0, 0, .035, .1, .95).add(box, '#6b4a2a', 0, y, .05, 0, 0, 0, .07, .26, .06).add(rod, '#3a2a1c', 0, y, -.06, 1.57, 0, 0, .06, .24, .06);
    if (kind === 'big') b.add(box, '#a7adb5', 0, y, .72, 0, 0, 0, .05, .2, 1.25).add(box, '#5a3b28', 0, y, .06, 0, 0, 0, .09, .4, .08).add(rod, '#2a1f18', 0, y, -.12, 1.57, 0, 0, .07, .36, .07);
    if (kind === 'spear') b.add(rod, '#6b4a2a', 0, y, .3, 1.57, 0, 0, .05, 1.9, .05).add(wedge, steel, 0, y, 1.38, 1.57, 0, 0, .13, .32, .06);
    if (kind === 'bow') for (const s of [-1, 1]) b.add(box, '#7a5230', 0, y + s * .3, .1 - .02, s * .45, 0, 0, .05, .62, .06);
    if (kind === 'staff') b.add(rod, '#4a3426', 0, y + .1, .06, .15, 0, 0, .055, 1.6, .055).add(ball, '#8ae0ff', 0, y + .95, .19, 0, 0, 0, .24, .24, .24);
    if (kind === 'club') b.add(log, '#4a3323', 0, y, .55, 1.57, 0, 0, .3, 1.2, .3).add(cone, '#d8d0bd', 0, y + .16, .95, 0, 0, 0, .1, .2, .1).add(cone, '#d8d0bd', .16, y, .8, 0, 0, -1.5, .1, .2, .1);
    if (kind === 'knife') b.add(box, '#a9a38f', 0, y, .3, 0, 0, 0, .04, .13, .5).add(rod, '#3a2a1c', 0, y, 0, 1.57, 0, 0, .05, .18, .05);
  }
  // What a hero wears on the head; the portrait asks the same question.
  const gear = (cls, look) => cls === 'staff' ? 'point' : { bow: ['brim', 'brim', ''], blade: ['hood', '', ''], guard: ['band', '', ''] }[cls] ? { bow: ['brim', 'brim', ''], blade: ['hood', '', ''], guard: ['band', '', ''] }[cls][(look >>> 3) % 3] : '';
  function human(cls, look, stars, name) {
    const wear = gear(cls, look | 0);
    const R = Sim.seeded(look | 0), you = cls === 'you', skin = you ? SKIN[0] : SKIN[R() * 4 | 0], hair = you ? '#0f0e14' : HAIR[R() * 8 | 0], [top, low] = CLOTH[cls] || CLOTH.sold, sol = cls === 'sold' || cls === 'solb', trim = stars > 4 ? '#ffd36a' : stars > 2 ? '#d7dde6' : '#6d543b';
    const P = {}, B = k => P[k] = new Build();
    let b = B('body'); b.add(taper, top, 0, .28, 0, 3.1416, 0, 0, .52, .58, .34).add(box, '#2a1d14', 0, .03, 0, 0, 0, 0, .42, .09, .3).add(taper, low, 0, -.09, 0, 0, 0, 0, .46, .24, .34);
    if (you) b.add(box, '#4a3526', 0, .3, .02, 0, 0, .75, .07, .7, .36, 0); if (cls === 'guard' || stars > 2 || sol) b.add(box, trim, 0, .36, .05, 0, 0, 0, .4, .34, .3); if (cls === 'bow') b.add(rod, '#5a3b22', .1, .4, -.24, .1, 0, .4, .15, .6, .15).add(cone, '#e8e0cf', -.03, .74, -.24, 0, 0, .4, .1, .14, .1);
    b = B('head'); b.add(ball, skin, 0, .17, .01, 0, 0, 0, .3, .36, .31).add(box, '#17131a', -.06, .17, .155, 0, 0, 0, .05, .045, .03, 0).add(box, you ? '#ff5a4a' : '#17131a', .06, .17, .155, 0, 0, 0, .05, .045, .03, 0);
    if (sol) b.add(ball, '#8d99a8', 0, .23, -.01, 0, 0, 0, .37, .34, .38).add(box, '#8d99a8', 0, .18, .17, 0, 0, 0, .05, .2, .03);
    else { b.add(ball, hair, 0, .25, -.04, 0, 0, 0, .36, .32, .36); spikes(b, hair, you ? 11 : 6 + (R() * 5 | 0), .17, .27, you ? .3 : .2 + R() * .12, look | 0, .5); if (!you && R() < .5) b.add(taper, hair, 0, 0, -.17, .25, 0, 0, .24, .55, .12); if (wear === 'brim') b.add(rod, '#6a3a26', 0, .36, -.02, -.08, 0, 0, .74, .05, .74).add(taper, '#6a3a26', 0, .47, -.03, -.08, 0, 0, .4, .22, .4).add(rod, '#2a1a14', 0, .4, -.02, -.08, 0, 0, .42, .06, .42, 0).add(wedge, '#d8cfc0', .2, .6, -.1, -.4, 0, -.4, .08, .42, .04); if (wear === 'hood') b.add(ball, low, 0, .23, -.07, 0, 0, 0, .45, .46, .42).add(cone, low, 0, .3, -.3, -1.9, 0, 0, .3, .34, .24).add(taper, low, 0, -.04, -.02, 0, 0, 0, .52, .2, .44); if (wear === 'band') b.add(rod, trim, 0, .27, -.02, 0, 0, 0, .39, .06, .39); if (cls === 'staff') b.add(cone, low, 0, .56, -.05, -.2, 0, 0, .34, .6, .34).add(rod, low, 0, .33, -.02, 0, 0, 0, .66, .04, .66); }
    for (const [k, s] of [['armL', -1], ['armR', 1]]) { b = B(k); b.add(taper, you ? top : low, 0, -.15, 0, 0, 0, 0, .17, .36, .17).add(rod, you ? skin : top, 0, -.4, .01, 0, 0, 0, .12, .28, .12).add(ball, skin, 0, -.56, .01, 0, 0, 0, .14, .14, .14); if (cls === 'guard' || stars > 2 || sol) b.add(ball, trim, s * .02, -.02, 0, 0, 0, 0, .27, .22, .27); }
    weapon(P.armR, { you: 'sword', blade: 'big', guard: 'spear', staff: 'staff', sold: 'spear' }[cls], -.56, stars); if (cls === 'bow' || cls === 'solb') weapon(P.armL, 'bow'); if (cls === 'guard' || cls === 'sold') P.armL.add(rod, cls === 'guard' ? '#7b3030' : '#48617f', -.1, -.36, .16, 0, 0, 1.57, .72, .06, .6).add(ball, trim, -.14, -.36, .16, 0, 0, 0, .18, .2, .18);
    for (const k of ['legL', 'legR']) B(k).add(taper, low, 0, -.24, 0, 3.1416, 0, 0, .2, .5, .2).add(rod, '#241a14', 0, -.62, 0, 0, 0, 0, .15, .42, .15).add(box, '#241a14', 0, -.81, .05, 0, 0, 0, .15, .1, .28);
    b = B('cape'); if (you) b.add(box, '#a51d25', 0, .02, .1, 0, 0, 0, .3, .13, .3).add(box, '#a51d25', .08, -.32, -.02, 0, 0, .1, .15, .66, .03).add(box, '#7d141b', -.06, -.26, -.03, 0, 0, -.12, .13, .52, .03); else if (stars > 1 || cls !== 'guard') b.add(taper, stars > 3 ? '#8c1f2b' : cls === 'blade' ? '#3a1a26' : low, 0, -.4, -.02, 0, 0, 0, .62, .86, .07);
    if (P.head) for (let i = 0; i < P.head.p.length; i += 3) { P.head.p[i] *= .84; P.head.p[i + 1] = P.head.p[i + 1] * .84 + .02; P.head.p[i + 2] *= .84; } // taller, leaner figures
    return finish(P);
  }
  function goblin(kind) {
    const skin = { gob: '#566a38', arch: '#6b6a3a', bomb: '#8a5a34', brute: '#43573a', ogre: '#6d5a5c' }[kind], big = kind === 'brute' || kind === 'ogre', rag = { gob: '#4a3424', arch: '#5c4a2a', bomb: '#5a1f1a', brute: '#3a2a22', ogre: '#26222b' }[kind], P = {}, B = k => P[k] = new Build(), w = big ? 1.5 : 1.05;
    B('body').add(ball, skin, 0, .26, 0, .2, 0, 0, .56 * w, .66, .46 * w).add(taper, rag, 0, -.04, 0, 0, 0, 0, .5 * w, .34, .42 * w).add(box, rag, 0, .3, 0, 0, 0, .7, .1, .75, .46 * w, 0);
    if (big) P.body.add(box, '#6b6f78', 0, .42, .02, .1, 0, 0, .7, .3, .66).add(cone, '#d8d0bd', -.5, .6, 0, 0, 0, .7, .2, .5, .2).add(cone, '#d8d0bd', .5, .6, 0, 0, 0, -.7, .2, .5, .2);
    if (kind === 'bomb') P.body.add(ball, '#1c1a1e', 0, .42, -.3, 0, 0, 0, .52, .52, .52).add(rod, '#ffb03a', 0, .75, -.3, 0, 0, .3, .05, .2, .05, 0);
    const h = B('head'), hs = big ? .86 : 1.2; h.add(ball, skin, 0, .14 * hs, .04, 0, 0, 0, .42 * hs, .36 * hs, .4 * hs).add(cone, skin, 0, .12 * hs, .26 * hs, 1.7, 0, 0, .1, .22, .1).add(box, '#2a120e', 0, .02 * hs, .19 * hs, 0, 0, 0, .24 * hs, .07, .08, 0).add(box, '#efe6c8', 0, .045 * hs, .2 * hs, 0, 0, 0, .2 * hs, .025, .085, 0);
    for (const s of [-1, 1]) h.add(wedge, skin, s * .33 * hs, .2 * hs, -.02, 0, 0, -s * 1.25, .17, .42 * hs, .09).add(box, '#ff3b28', s * .085 * hs, .17 * hs, .2 * hs, 0, 0, -s * .35, .09 * hs, .05 * hs, .06, 0);
    if (big) for (const s of [-1, 1]) h.add(cone, '#e8dcc0', s * .16, .34, 0, 0, 0, -s * .5, .13, .4, .13); else spikes(h, '#221a14', 4, .09, .3, .2, 5);
    for (const k of ['armL', 'armR']) B(k).add(taper, skin, 0, -.17, 0, 0, 0, 0, .17 * w, .4, .17 * w).add(taper, skin, 0, -.44, .02, 3.14, 0, 0, .17 * w, .3, .17 * w).add(ball, skin, 0, -.6, .02, 0, 0, 0, .18 * w, .16, .18 * w);
    if (big) for (const k of ['armL', 'armR']) P[k].add(rod, '#6b6f78', 0, -.42, .02, 0, 0, 0, .3, .2, .3);
    weapon(P.armR, big ? 'club' : kind === 'gob' ? 'knife' : '', -.58); if (kind === 'arch') weapon(P.armL, 'bow');
    for (const k of ['legL', 'legR']) B(k).add(taper, skin, 0, -.26, 0, 3.14, 0, 0, .22 * w, .54, .22 * w).add(rod, skin, 0, -.62, 0, 0, 0, 0, .13 * w, .4, .13 * w).add(box, rag, 0, -.8, .06, 0, 0, 0, .18 * w, .12, .32);
    B('cape'); if (big) P.cape.add(box, kind === 'ogre' ? '#5b1118' : '#2c211a', 0, -.42, -.24, .1, 0, 0, .8, .95, .05); return finish(P);
  }
  const finish = P => { const o = {}; for (const k in JOINT) if (P[k] && P[k].p.length) o[k] = P[k].done(); return o; };

  const cata = () => { const b = new Build(); for (const s of [-1, 1]) { b.add(box, '#5a4029', s * .8, .5, 0, 0, 0, 0, .22, .25, 3, .04).add(box, '#6b4c30', s * .8, 1.2, .2, .3, 0, 0, .2, 1.6, .2, .04); for (const z of [-1.1, 1.1]) b.add(rod, '#3a2a1d', s * 1.05, .45, z, 0, 0, 1.57, .9, .18, .9, .04); } b.add(rod, '#3a2a1d', 0, 1.8, .4, 0, 0, 1.57, .2, 1.9, .2, .04).add(box, '#5a4029', 0, .55, -1.2, 0, 0, 0, 1.6, .2, .2, .04); return b.done(); };
  const cataArm = () => new Build().add(box, '#7a5636', 0, .7, 0, 0, 0, 0, .2, 3, .2, .04).add(ball, '#4a3626', 0, 2.2, .1, 0, 0, 0, .8, .5, .8, .04).add(ball, '#77706a', 0, 2.4, .1, 0, 0, 0, .55, .55, .55, .03).done();
  const totem = () => { const b = new Build().add(log, '#4a3323', 0, 1.7, 0, 0, 0, 0, .7, 3.4, .7, .05).add(box, '#7d1d1a', 0, 2.5, .3, 0, 0, 0, .8, .8, .4, .05).add(box, '#ffcf4a', -.18, 2.6, .52, 0, 0, -.3, .2, .12, .05, 0).add(box, '#ffcf4a', .18, 2.6, .52, 0, 0, .3, .2, .12, .05, 0).add(box, '#efe6c8', 0, 2.3, .52, 0, 0, 0, .5, .1, .05, 0); for (const s of [-1, 1]) b.add(cone, '#e8dcc0', s * .65, 3.3, 0, 0, 0, -s * .7, .3, 1.3, .3, .04).add(box, '#5b1118', s * .9, 1.7, 0, 0, 0, s * .1, .5, 1.3, .04, .03); return b.done(); };

  const PROP = {
    pine: () => { const b = new Build().add(log, '#3b2a20', 0, .7, 0, 0, 0, 0, .3, 1.5, .3, .03); for (let i = 0; i < 4; i++) b.add(new T.ConeGeometry(.5, 1, 7), i % 2 ? '#24402f' : '#1d3529', 0, 1.6 + i * .95, 0, .04, i, 0, 2.7 - i * .6, 1.7, 2.7 - i * .6, .05); return b.done(); },
    dead: () => { const b = new Build().add(log, '#2a221f', 0, 1.6, 0, .05, 0, .04, .34, 3.4, .34, .035), R = Sim.seeded(9); for (let i = 0; i < 6; i++) { const a = i * 2.4; b.add(taper, '#2a221f', Math.sin(a) * .5, 1.9 + i * .32, Math.cos(a) * .5, Math.cos(a) * .9, 0, -Math.sin(a) * .9, .12, 1.5 - i * .13, .12, .02); } return b.done(); },
    rock: () => new Build().add(new T.IcosahedronGeometry(.5, 0), '#6d6a6e', 0, .35, 0, .3, .5, 0, 2.2, 1.5, 1.8, .05).add(new T.IcosahedronGeometry(.5, 0), '#5c5a60', .7, .2, .5, 0, 1, .4, 1.1, .8, 1, .04).done(),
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
  window.Models = { human, goblin, cata, cataArm, totem, PROP, tower, JOINT, gear, HAIR, SKIN, CLOTH };
})();
