// Command mode's place: the survivor yard in the middle of a bigger map, cut into 1 m cells.
(function (root) {
  'use strict';
  const F = typeof module === 'object' ? require('./map.js') : root.FMap;
  const HALF = 90, SIZE = HALF * 2, rng = F.rng;
  const cell = (x, z) => Math.max(0, Math.min(SIZE - 1, Math.floor(z + HALF))) * SIZE + Math.max(0, Math.min(SIZE - 1, Math.floor(x + HALF)));
  const cx = c => c % SIZE - HALF + 0.5, cz = c => Math.floor(c / SIZE) - HALF + 0.5;

  const ROADS = [
    { kind: 'dirt', pts: [[5, -38], [5, 90]], w: 5.4 },
    { kind: 'tar', pts: [[-90, -39], [24, -39], [31, -37], [35, -32], [36, -25], [36, 90]], w: 7 },
  ];
  const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const roadDist = (x, z) => Math.min(...ROADS.flatMap(r => r.pts.slice(1).map((p, i) => seg(x, z, r.pts[i], p) - r.w / 2)));

  // The yard is cleared so there is room to build and for trucks to pass.
  const GONE = ['ambulance', 'muscle', 'heap', 'store', 'stove', 'tent'];
  const props = F.props.filter(p => !GONE.includes(p.type)).map(p => Object.assign({}, p));
  const add = (type, x, z, o) => props.push(Object.assign({ type, x, z, rot: 0 }, o));
  const house = (x, z, hw, hd, door, tone, loot) => add('house', x, z, { hw, hd, door, tone, tall: 1, loot: loot || 'house' });
  house(-64, -54, 5, 4, [0, 1], 2); house(-72, -20, 4.5, 5, [1, 0], 0); house(-66, 30, 4.5, 5, [1, 0], 1); house(-52, 70, 6.5, 4.5, [1, 0], 3, 'barn');
  house(16, 74, 5, 4, [-1, 0], 2); house(56, 62, 4, 5, [-1, 0], 0); house(74, -8, 4, 5.5, [-1, 0], 2); house(62, -56, 6, 4, [0, 1], 1);
  [[-50, 8], [70, 34], [-8, 66], [52, -34], [-36, -70], [26, -74]].forEach(([x, z]) => add('logs', x, z, { hw: 1.5, hd: 0.8 }));

  const HQ = { x: -1.5, z: 4.5 }, BAY = { x: 5.5, z: 4.5 }, DEPOT = { x: -86.5, z: -39.5 }, CAMP = { x: 70, z: 15 }; // CAMP: where the raiders live in an army battle
  const FLAGS = [{ name: 'Norvale', x: 5.5, z: -45.5 }, { name: 'Brannock', x: -17.5, z: 44.5 }, { name: 'Orlenia', x: 44.5, z: 0.5 }], AREA = 15; // a flag stands for a country; AREA: how near counts as holding it
  const near = (x, z, m) => props.some(p => Math.abs(x - p.x) < (p.hw || (p.len || 1) / 2 + 0.6) + m && Math.abs(z - p.z) < (p.hd || (p.len || 1) / 2 + 0.6) + m);
  const trees = F.trees.filter(t => !FLAGS.some(f => Math.hypot(f.x - t.x, f.z - t.z) < 8) && roadDist(t.x, t.z) > 2 && !near(t.x, t.z, 2)), r = rng(78);
  for (let i = 0, n = 0; i < 4000 && n < 230; i++) { const x = (r() * 2 - 1) * 88, z = (r() * 2 - 1) * 88; if (Math.max(Math.abs(x), Math.abs(z)) < 59 || roadDist(x, z) < 2.4 || near(x, z, 2.6) || trees.some(t => Math.hypot(t.x - x, t.z - z) < 3)) continue; n++; trees.push({ x, z, kind: r() < 0.6 ? 0 : r() < 0.75 ? 1 : 2, s: 0.8 + r() * 0.5, rot: r() * 6.28 }); }

  for (let i = trees.length - 1; i >= 0; i--) if (Math.hypot(trees[i].x - CAMP.x, trees[i].z - CAMP.z) < 11) trees.splice(i, 1);

  // solid: 1 cannot be walked on. tall: cannot be shot over. low: gives cover. road: trucks prefer it.
  const N = SIZE * SIZE, solid = new Uint8Array(N), tall = new Uint8Array(N), low = new Uint8Array(N), road = new Uint8Array(N), P = F.POND;
  for (let c = 0; c < N; c++) {
    const x = cx(c), z = cz(c); road[c] = roadDist(x, z) < 0.2 ? 1 : 0;
    if (((x - P.x) / (P.rx + 0.3)) ** 2 + ((z - P.z) / (P.rz + 0.3)) ** 2 < 1) solid[c] = 1;
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 1) solid[c] = 1;
  }
  for (const p of props) {
    const mark = c => { solid[c] = 1; p.tall ? tall[c] = 1 : low[c] = 1; }, q = Math.ceil(Math.max(p.hw || 4, p.hd || 4)) + 1;
    for (let i = -q; i <= q; i++) for (let j = -q; j <= q; j++) {
      const c = cell(p.x + i, p.z + j), x = cx(c), z = cz(c);
      if (p.round ? p.round.some(([a, b, d]) => Math.hypot(x - p.x - a, z - p.z - b) < d + 0.15) : Math.abs(x - p.x) < p.hw + 0.3 && Math.abs(z - p.z) < p.hd + 0.3) mark(c);
    }
  }
  for (const t of trees) { const c = cell(t.x, t.z); solid[c] = 1; low[c] = 1; }

  // Houses soldiers can go into. at: which house (from 1) covers a cell. out: just outside the door, step: just inside it.
  // Floors: how many storeys each has. slots: the windows, the same on every floor. steps: the stairs from one floor to the next, foot and head.
  const FLOOR = 2.7, STOREYS = [2, 3, 2, 2, 3, 3, 1, 1, 2, 1, 1, 3, 2, 3, 1];
  const slots = p => { const out = [], a = p.hw - 0.75, b = p.hd - 0.75, n = Math.max(2, Math.round(p.hw / 1.3)), m = Math.max(2, Math.round(p.hd / 1.3)); for (let i = 0; i < n; i++) for (const k of [-1, 1]) out.push({ x: ((i + 0.5) / n * 2 - 1) * a, z: k * b, dx: 0, dz: k }); for (let i = 0; i < m; i++) for (const k of [-1, 1]) out.push({ x: k * a, z: ((i + 0.5) / m * 2 - 1) * b, dx: k, dz: 0 }); return out; };
  const steps = fl => ({ z: fl % 2 ? 0.65 : -0.65, foot: 1.6, head: -1.6 });
  const homeAt = new Uint8Array(N), homes = props.filter(p => p.type === 'house').map((p, i) => {
    const cells = [], [dx, dz] = p.door, barn = p.loot === 'barn'; for (let c = 0; c < N; c++) if (tall[c] && Math.abs(cx(c) - p.x) < p.hw + 0.3 && Math.abs(cz(c) - p.z) < p.hd + 0.3) { cells.push(c); homeAt[c] = i + 1; }
    return { i, p, x: p.x, z: p.z, hw: p.hw, hd: p.hd, w: p.hw * 2, h: p.hd * 2, cells, barn, floors: barn ? 1 : STOREYS[i] || 1, room: barn ? 10 : 6, hp: barn ? 1100 : 600 + 200 * (STOREYS[i] || 1), out: { x: p.x + dx * (p.hw + 1.2), z: p.z + dz * (p.hd + 1.2) }, step: { x: p.x + dx * (p.hw - 0.8), z: p.z + dz * (p.hd - 0.8) } };
  });

  // Whose land every cell is: 1 to 3, or 0 round your base and the raiders' camp. The borders wander a little.
  const landAt = (x, z) => { if (Math.hypot(x - HQ.x + 3, z - HQ.z) < 25 || Math.hypot(x - CAMP.x, z - CAMP.z) < 15) return 0; const wx = x + Math.sin(z * 0.11) * 5 + Math.sin(z * 0.31 + x * 0.07) * 1.6, wz = z + Math.sin(x * 0.13 + 2) * 5 + Math.sin(x * 0.29 - z * 0.05) * 1.6; let b = 0, m = 1e9; FLAGS.forEach((f, i) => { const d = Math.hypot(wx - f.x, wz - f.z); if (d < m) { m = d; b = i + 1; } }); return b; }, land = new Uint8Array(N); for (let c = 0; c < N; c++) land[c] = landAt(cx(c), cz(c));
  const M = { AREA, land, landAt, HALF, SIZE, N, BASE: F.BASE, GATE: F.GATE, POND: P, TOWER: { x: 9.5, z: -14.5, top: F.TOWER.top }, ROADS, HQ, BAY, DEPOT, CAMP, FLAGS, props, trees, solid, tall, low, road, homes, homeAt, slots, steps, FLOOR, cell, cx, cz, rng, roadDist };
  if (typeof module === 'object') module.exports = M; else root.CMap = M;
})(this);
