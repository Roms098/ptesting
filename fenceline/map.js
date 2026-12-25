// The place: where everything stands. Data only, shared by the rules and the drawing.
// 1 unit = 1 metre. x and z run from -60 to 60. The camera looks towards -x, -z.
(function (root) {
  'use strict';
  const HALF = 60, SIZE = HALF * 2;
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const BASE = { x0: -16.5, x1: 12.5, z0: -18.5, z1: 18.5 }, GATE = { x: 5, w: 6 };
  const ROADS = [ // dirt runs through the base; tarmac is the old main road
    { kind: 'dirt', pts: [[5, -38], [5, 60]], w: 5.4 },
    { kind: 'tar', pts: [[-60, -39], [24, -39], [31, -37], [35, -32], [36, -25], [36, 60]], w: 7 },
  ];
  const POND = { x: -9.5, z: 11.5, rx: 5.2, rz: 4.6 };
  const TOWER = { x: 10.2, z: -15.6, half: 1.7, top: 5.2 };

  // solid: 'box' (hw, hd) or 'round' (list of [dx, dz, r]). loot: what is inside.
  const props = [];
  const add = (type, x, z, o) => { const p = Object.assign({ id: props.length, type, x, z, rot: 0 }, o); props.push(p); return p; };
  const car = (type, x, z, rot, o) => add(type, x, z, Object.assign({ rot, car: true, name: 'car', loot: 'car' }, o));

  // inside the fence
  car('ambulance', 5.4, 4.5, 1.62, { len: 5.4, name: 'ambulance', loot: 'medical' });
  car('muscle', -5, -2.5, 0.5, { len: 4.8 });
  [[-15, 'big'], [-13, 'big'], [-7.4, 'big'], [-5.4, 'metal'], [-3.6, 'metal'], [1, 'big'], [3, 'big'], [5, 'small']].forEach(([z, look]) => add('crate', -15.1, z, { look, hw: 0.8, hd: 0.85 }));
  [[-11.5, 'big'], [-9.6, 'big'], [-7.7, 'small']].forEach(([x, look]) => add('crate', x, -17.1, { look, hw: 0.85, hd: 0.8 }));
  add('store', -14.9, -1.2, { hw: 0.8, hd: 1, use: 'store', name: 'storage' });
  add('stove', -14.6, -10.2, { hw: 0.5, hd: 0.5, use: 'stove', name: 'stove' });
  add('heap', -9.6, -10.5, {});
  add('solar', -2.5, -11.2, { hw: 2.6, hd: 1.5 });
  add('barrel', 1, -16.6, { hw: 0.5, hd: 0.5, use: 'rain', name: 'rain barrel' });
  add('tent', -2.4, 14.6, { hw: 1.3, hd: 1.7, use: 'bed', name: 'tent' });
  add('lamp', -6.2, -12.6, { round: [[0, 0, 0.2]] });
  add('lamp', 9.6, 9, { round: [[0, 0, 0.2]] });

  // just outside
  car('suv', -12.5, -24.5, 0.1, { len: 5, colour: '#7e1f1c' });
  car('suv', -6.4, -25, 0.05, { len: 5, colour: '#23262b' });
  car('humvee', -0.8, -24, 0.12, { len: 4.9, colour: '#94845f', loot: 'army' });
  car('truck', 11.4, -26, 0.2, { len: 7.4, name: 'army truck', loot: 'army' });
  add('shed', 18.6, -2, { hw: 1.7, hd: 1.5, tall: 1, name: 'shed', loot: 'shed', door: [0, 1] });
  add('shed', 19, 12, { hw: 1.7, hd: 1.5, tall: 1, name: 'shed', loot: 'shed', door: [0, 1], tone: 1 });

  // further out
  const house = (x, z, hw, hd, door, tone, loot) => add('house', x, z, { hw, hd, door, tone, tall: 1, name: loot === 'barn' ? 'barn' : 'house', loot: loot || 'house' });
  house(-32, -51, 5.5, 4, [0, 1], 0); house(-9, -51.5, 5, 4, [0, 1], 1); house(20, -51, 6, 4, [0, 1], 2);
  house(48, -14, 4, 5.5, [-1, 0], 1); house(48, 15, 4, 5, [-1, 0], 0); house(-46, -8, 4.5, 5, [1, 0], 2);
  house(-29, 44, 6.5, 4.5, [1, 0], 3, 'barn');
  car('sedan', -21, -40.4, 0.35, { len: 4.5, colour: '#55606a' }); car('van', 15, -37.6, 2.9, { len: 5.2, colour: '#8a8f86' });
  car('sedan', 37.4, -6, 1.3, { len: 4.5, colour: '#6d5a3c' }); car('suv', 34.6, 31, 1.75, { len: 5, colour: '#3d5044' });
  [[24, -20], [-25, 12], [22, 40], [-22, -28]].forEach(([x, z]) => add('logs', x, z, { hw: 1.5, hd: 0.8, name: 'log pile', loot: 'wood' }));
  [[30, 6], [-36, 26], [-40, -30]].forEach(([x, z]) => add('camp', x, z, { round: [[0, 0, 0.5]], name: 'old camp', loot: 'camp' }));

  for (const p of props) if (p.car) { // three circles along the length
    const c = Math.cos(p.rot), s = Math.sin(p.rot), r = p.type === 'truck' ? 1.35 : 1.15, e = p.len / 2 - r * 0.85, n = p.len > 6 ? [-1, -0.33, 0.33, 1] : [-1, 0, 1];
    p.round = n.map(k => [c * e * k, -s * e * k, r]);
  }

  function segDist(x, z, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); }
  const roadDist = (x, z) => Math.min(...ROADS.flatMap(r => r.pts.slice(1).map((p, i) => segDist(x, z, r.pts[i], p) - r.w / 2)));
  const inBase = (x, z, m) => x > BASE.x0 - (m || 0) && x < BASE.x1 + (m || 0) && z > BASE.z0 - (m || 0) && z < BASE.z1 + (m || 0);
  const nearProp = (x, z, m) => props.some(p => Math.abs(x - p.x) < (p.hw || (p.len || 1) / 2 + 0.6) + m && Math.abs(z - p.z) < (p.hd || (p.len || 1) / 2 + 0.6) + m);

  const trees = [], r = rng(77);
  for (let i = 0; i < 2600 && trees.length < 230; i++) {
    const x = (r() * 2 - 1) * 58, z = (r() * 2 - 1) * 58, edge = Math.max(Math.abs(x), Math.abs(z)) / 58;
    if (r() > 0.25 + edge * 0.75 || inBase(x, z, 5) || roadDist(x, z) < 2.4 || nearProp(x, z, 2.6) || trees.some(t => Math.hypot(t.x - x, t.z - z) < 2.8)) continue;
    trees.push({ x, z, kind: r() < 0.6 ? 0 : r() < 0.75 ? 1 : 2, s: 0.8 + r() * 0.5, rot: r() * 6.28 });
  }
  const DROPS = [[-26, -18], [26, 24], [-30, 30], [24, -28], [-24, 0], [16, 34]];

  const M = { HALF, SIZE, BASE, GATE, ROADS, POND, TOWER, props, trees, DROPS, rng, roadDist, inBase, nearProp };
  if (typeof module === 'object') module.exports = M; else root.FMap = M;
})(this);
