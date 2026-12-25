/* Home Free: the house, the rules and the seeker. No drawing, no sound, so node can test it. */
(function (root) {
'use strict';

// ---------- the house: one letter per square metre, a wall wherever two letters meet ----------
const W = 24, D = 20, H = 2.7;
const ROOMS = { K: 'Kitchen', P: 'Pantry', D: 'Dining room', S: 'Study', H: 'Long hall', N: 'Nursery', B: 'Bathroom', F: 'Front hall', L: 'Living room', G: 'Back hall', M: 'Big bedroom', C: 'Laundry', R: 'Playroom', T: 'Library' };
const row = (...parts) => parts.map(([c, n]) => c.repeat(n)).join('');
const PLAN = [].concat(
  Array(6).fill(row(['K', 7], ['P', 3], ['D', 7], ['S', 7])),
  Array(2).fill(row(['H', 24])),
  Array(5).fill(row(['N', 6], ['B', 4], ['F', 5], ['L', 9])),
  Array(2).fill(row(['G', 15], ['L', 9])),
  Array(5).fill(row(['M', 7], ['C', 3], ['R', 6], ['T', 8])));
const roomAt = (x, z) => (PLAN[Math.floor(z)] || '')[Math.floor(x)] || '';

// Openings: h = in a wall running along x, v = in a wall running along z. [kind, x, z, length]
const DOORS = [
  ['h', 4, 6, 1], ['v', 7, 3, 1], ['v', 10, 1, 1], ['h', 13, 6, 1], ['v', 17, 3, 1], ['h', 20, 6, 1],
  ['h', 2, 8, 1], ['h', 4, 13, 1], ['h', 8, 8, 1], ['h', 11, 8, 3], ['h', 11, 13, 3], ['h', 18, 8, 1],
  ['v', 15, 10, 1], ['v', 15, 13, 2], ['h', 19, 15, 1], ['h', 3, 15, 1], ['v', 7, 17, 1], ['v', 10, 17, 1],
  ['h', 12, 15, 1], ['v', 16, 17, 1]];

const DIR = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };

// Furniture: [kind, x, z, width, depth, height, facing, hiding-place name]. A name makes it somewhere to hide.
// The hiding name reads after "Look" and "Hide".
const FURNITURE = [
  ['counter', .1, .1, 1.1, .65, .9, 's'], ['sink', 1.2, .1, 1, .65, .9, 's', 'under the sink'], ['counter', 2.2, .1, 1.9, .65, .9, 's'],
  ['stove', 4.2, .1, .8, .65, .95, 's'], ['closet', 5.4, .1, 1, .6, 2, 's', 'in the cupboard'], ['fridge', .1, 4.2, .7, .8, 1.8, 'e'],
  ['table', 2.4, 2.6, 1.8, 1.1, .78, 's'],
  ['barrel', 7.4, .3, .8, .8, 1, 's', 'in the barrel'], ['shelf', 7.3, 5.35, 2.4, .5, 2, 'n'], ['crate', 9.1, 4, .7, .7, .7, 'w'],
  ['cloth', 12, 2.2, 3.2, 1.2, .8, 's', 'under the table'], ['chair', 12.4, 1.6, .45, .45, .95, 's'], ['chair', 14.2, 1.6, .45, .45, .95, 's'],
  ['chair', 15.5, 2.6, .45, .45, .95, 'w'], ['sideboard', 11.4, .1, 1.9, .45, .95, 's'], ['fire', 14.5, .1, 1.6, .45, 1.3, 's'],
  ['desk', 19.4, 2, 1.8, .9, .8, 's', 'under the desk'], ['shelf', 17.9, .1, 2.6, .4, 2.2, 's'], ['curtain', 23.45, 3, .45, 1.6, 2.5, 'w', 'behind the curtain'], ['armchair', 22, .6, .9, .9, 1, 's'],
  ['closet', .1, 6.4, .6, 1.2, 2.1, 'e', 'in the linen cupboard'], ['coats', 23.3, 6.4, .6, 1.2, 1.9, 'w', 'behind the coats'], ['side', 6.2, 6.1, 1, .35, .8, 's'], ['side', 15.6, 7.55, 1, .35, .8, 'n'],
  ['bed', .1, 10.2, 2, 1, .55, 's', 'under the small bed'], ['closet', 5.3, 9.2, .6, 1.2, 2.1, 'w', 'in the toy wardrobe'], ['crib', .2, 8.3, 1.1, .7, .9, 's'], ['dollhouse', .2, 12.1, .8, .6, 1, 'e'],
  ['tub', 6.3, 12, 2, .85, .6, 'n', 'in the bathtub'], ['basin', 9.4, 9.6, .5, .7, .85, 'w'], ['toilet', 9.25, 11, .65, .5, .8, 'w'],
  ['clock', 10.1, 10.1, .5, .8, 2.45, 'e'],
  ['piano', 21.4, 8.6, 1.9, 1.5, 1, 's', 'under the piano'], ['curtain', 23.45, 12, .45, 1.7, 2.5, 'w', 'behind the long curtain'], ['sofa', 17.8, 11.8, 2.4, .9, .85, 'n'],
  ['low', 18.4, 10.3, 1.3, .6, .4, 's'], ['tv', 21.3, 14.3, 1, .55, 1, 'n'], ['shelf', 15.12, 11.6, .4, 1.2, 2, 'e'],
  ['chest', .1, 13.5, .6, 1, .7, 'e', 'in the blanket chest'], ['side', 7.2, 13.1, 1, .35, .8, 's'],
  ['bed', 2.4, 17.8, 1.8, 2.1, .6, 'e', 'under the big bed'], ['closet', .1, 16.2, .6, 1.3, 2.1, 'e', 'in the wardrobe'], ['sideboard', 5.2, 19.4, 1.5, .5, .9, 'n'], ['mirror', 5, 15.1, 1.2, .45, .8, 's'],
  ['hamper', 7.3, 15.2, .8, .7, .9, 's', 'in the hamper'], ['washer', 9.2, 15.2, .65, .65, .9, 's'], ['side', 7.8, 19.4, 1.4, .45, .9, 'n'],
  ['chest', 13.4, 19.2, 1.3, .7, .7, 'n', 'in the toy box'], ['tent', 10.4, 18.6, 1.3, 1.25, 1.4, 'n', 'in the blanket fort'], ['low', 14.7, 15.6, .8, .8, .5, 's'],
  ['shelf', 18.2, 16.8, .45, 2, 2.2, 'e'], ['shelf', 20.5, 16.8, .45, 2, 2.2, 'w'], ['shelf', 17, 19.5, 5, .4, 2.2, 'n'], ['chest', 23.3, 16.8, .6, 1.6, .6, 'w', 'in the window seat']];

const VIEW = { closet: ['slats', 1.4], curtain: ['slit', 1.4], coats: ['slit', 1.35], tent: ['slit', .75], tub: ['slit', .8], barrel: ['lid', .95], chest: ['lid', .62], hamper: ['lid', .85] };

// ---------- solid boxes ----------
const T = .08;
const isDoor = (kind, x, z) => DOORS.some(d => d[0] === kind && (kind === 'h' ? d[2] === z && x >= d[1] && x < d[1] + d[3] : d[1] === x && z >= d[2] && z < d[2] + d[3]));
const isWall = (kind, x, z) => {
  const a = kind === 'h' ? roomAt(x, z - 1) : roomAt(x - 1, z), b = roomAt(x, z);
  return a !== b && !isDoor(kind, x, z);
};
const WALLS = [];
for (let z = 0; z <= D; z++) for (let x = 0, s = -1; x <= W; x++) {
  const w = x < W && isWall('h', x, z);
  if (w && s < 0) s = x;
  if (!w && s >= 0) { WALLS.push([s - T, z - T, x + T, z + T]); s = -1; }
}
for (let x = 0; x <= W; x++) for (let z = 0, s = -1; z <= D; z++) {
  const w = z < D && isWall('v', x, z);
  if (w && s < 0) s = z;
  if (!w && s >= 0) { WALLS.push([x - T, s - T, x + T, z + T]); s = -1; }
}
const PIECES = FURNITURE.map(([kind, x, z, w, d, h, face, name]) => ({ kind, x, z, w, d, h, face, name }));
const boxOf = p => [p.x, p.z, p.x + p.w, p.z + p.d];
const SOLID = WALLS.concat(PIECES.map(boxOf));
const OPAQUE = WALLS.concat(PIECES.filter(p => p.h > 1.5).map(boxOf));

function segHits(x0, z0, x1, z1, boxes, grow) {
  const dx = x1 - x0, dz = z1 - z0;
  for (const b of boxes) {
    let t0 = 0, t1 = 1, ok = true;
    for (const [p, d, lo, hi] of [[x0, dx, b[0] - grow, b[2] + grow], [z0, dz, b[1] - grow, b[3] + grow]]) {
      if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) { ok = false; break; } continue; }
      let a = (lo - p) / d, c = (hi - p) / d;
      if (a > c) { const q = a; a = c; c = q; }
      t0 = Math.max(t0, a); t1 = Math.min(t1, c);
      if (t0 >= t1) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}
const canSee = (a, b) => !segHits(a.x, a.z, b.x, b.z, OPAQUE, 0);
const BODY = .28;
function isFree(x, z, r) {
  if (x < r || z < r || x > W - r || z > D - r) return false;
  return !SOLID.some(b => x > b[0] - r && x < b[2] + r && z > b[1] - r && z < b[3] + r);
}
function slide(o, dx, dz) { // move, then push out of anything solid
  o.x += dx; o.z += dz;
  for (let pass = 0; pass < 2; pass++) for (const b of SOLID) {
    const nx = Math.max(b[0], Math.min(o.x, b[2])), nz = Math.max(b[1], Math.min(o.z, b[3]));
    const ex = o.x - nx, ez = o.z - nz, d = Math.hypot(ex, ez);
    if (d >= BODY) continue;
    if (d > 1e-6) { o.x = nx + ex / d * BODY; o.z = nz + ez / d * BODY; continue; }
    const out = [[o.x - b[0], -1, 0], [b[2] - o.x, 1, 0], [o.z - b[1], 0, -1], [b[3] - o.z, 0, 1]].sort((p, q) => p[0] - q[0])[0];
    o.x += out[1] * (out[0] + BODY); o.z += out[2] * (out[0] + BODY);
  }
}

// ---------- hiding places ----------
const SPOTS = PIECES.filter(p => p.name).map((p, id) => {
  const [fx, fz] = DIR[p.face], cx = p.x + p.w / 2, cz = p.z + p.d / 2;
  const ex = cx + fx * p.w / 2, ez = cz + fz * p.d / 2;
  const gap = [.85, .7, .55, .4].find(g => isFree(ex + fx * g, ez + fz * g, BODY)) || .4;
  const [cover, eye] = VIEW[p.kind] || ['low', .34];
  return { id, piece: p, name: p.name, x: cx, z: cz, fx, fz, faceX: ex, faceZ: ez, sx: ex + fx * gap, sz: ez + fz * gap, cover, eye, room: roomAt(cx, cz) };
});
const CLOCK = { x: 10.6, z: 10.5 }, COUNT_AT = { x: 11.05, z: 10.5 }, START = { x: 12.9, z: 10.5 };

// ---------- finding a way through the house ----------
const STEP = .5, NX = W / STEP + 1, NZ = D / STEP + 1;
const OPEN = new Uint8Array(NX * NZ);
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) OPEN[j * NX + i] = isFree(i * STEP, j * STEP, BODY + .005) ? 1 : 0;
function nearestNode(x, z) {
  let best = -1, bd = 1e9;
  const ci = Math.round(x / STEP), cj = Math.round(z / STEP);
  for (let r = 0; r <= 4 && best < 0; r++) for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
    if (i < 0 || j < 0 || i >= NX || j >= NZ || !OPEN[j * NX + i]) continue;
    const d = Math.hypot(i * STEP - x, j * STEP - z) + (segHits(x, z, i * STEP, j * STEP, WALLS, 0) ? 50 : 0);
    if (d < bd) { bd = d; best = j * NX + i; }
  }
  return best;
}
function findPath(ax, az, bx, bz) {
  const from = nearestNode(ax, az), to = nearestNode(bx, bz);
  if (from < 0 || to < 0) return null;
  const cost = new Float32Array(NX * NZ).fill(1e9), prev = new Int32Array(NX * NZ).fill(-1), heap = [[0, from]];
  const ti = to % NX, tj = (to / NX) | 0;
  cost[from] = 0;
  const push = e => { let i = heap.push(e) - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) { heap[0] = last; for (let i = 0; ;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[i][0] <= heap[c][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; } }
    return top;
  };
  while (heap.length) {
    const n = pop()[1];
    if (n === to) break;
    const i = n % NX, j = (n / NX) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const m = (j + dj) * NX + i + di;
      if (i + di < 0 || j + dj < 0 || i + di >= NX || j + dj >= NZ || !OPEN[m]) continue;
      if (di && dj && (!OPEN[j * NX + i + di] || !OPEN[(j + dj) * NX + i])) continue;
      const c = cost[n] + (di && dj ? 1.4142 : 1);
      if (c < cost[m] - 1e-4) { cost[m] = c; prev[m] = n; push([c + Math.hypot(i + di - ti, j + dj - tj), m]); }
    }
  }
  if (cost[to] > 1e8) return null;
  const path = [{ x: bx, z: bz }];
  if (!isFree(bx, bz, BODY - .01)) path.length = 0;
  for (let n = to; n !== from && n >= 0; n = prev[n]) path.unshift({ x: (n % NX) * STEP, z: ((n / NX) | 0) * STEP });
  return path;
}
function follow(o, path, dist) { // returns true at the end of the path
  if (!path || !path.length) return true;
  for (let i = Math.min(path.length - 1, 5); i > 0; i--) if (!segHits(o.x, o.z, path[i].x, path[i].z, SOLID, BODY - .02)) { path.splice(0, i); break; }
  const dx = path[0].x - o.x, dz = path[0].z - o.z, d = Math.hypot(dx, dz);
  if (d < .12) { path.shift(); return !path.length; }
  const m = Math.min(dist, d);
  slide(o, dx / d * m, dz / d * m);
  o.face = Math.atan2(dx, dz);
  return false;
}

// ---------- numbers to tune ----------
const RULE = {
  kids: 5, matches: 3, sneak: 1.05, walk: 2.1, run: 3.6, runFor: 5, breath: 5.5,
  seek: (k, n) => 1.55 + .09 * k + .1 * (n - 1), chase: (k, n) => 2.9 + .09 * k + .1 * (n - 1),
  countTo: (k, n) => Math.max(10, 20 - 2 * k - (n - 1)), seekFor: (k, n) => 38 + 5 * k + 4 * (n - 1),
  seeLit: 9.5, seeDark: 5, seeSneak: 2.8, hearRun: 8.5, hearWalk: 3.2, listen: k => 2.6 + .2 * k, heardIn: .75, sitFor: 25
};
const NAMES = [['Wren', 'I hid the best. Nobody ever came.'], ['Tobias', 'Is it morning yet?'], ['Clementine', 'I counted too. I got to four million.'], ['Ned', 'You are not It. Good.'], ['Pearl', 'My knees hurt from hiding.'],
  ['Osric', 'I heard my mother call. I thought it was a trick.'], ['Dot', 'Shh. It listens with its hands.'], ['Hazel', 'I won, didn’t I?'], ['Milo', 'I was only going to hide for a minute.'], ['Ada', 'Do not use the same place twice.']];

function create(opt) {
  opt = opt || {};
  let seed = (opt.seed || 1) >>> 0;
  const rand = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const s = { night: opt.night || 1, rand, time: 0, phase: 'play', found: 0, matches: RULE.matches, round: 0, final: false, events: [], used: {}, looked: {}, kids: [], near: null, warmth: 0, noise: 0, usedNow: {} };
  const names = shuffle(NAMES.slice()), rooms = {};
  for (const sp of shuffle(SPOTS.slice())) { // one child to a room, so the search covers the house
    if (s.kids.length === RULE.kids) break;
    if (rooms[sp.room]) continue;
    rooms[sp.room] = 1;
    const [name, line] = names[s.kids.length];
    s.kids.push({ spot: sp.id, name, line, found: false });
  }
  place(s);
  return s;
}
function place(s) { // everyone back to the clock
  s.p = { x: START.x, z: START.z, hidden: -1, breath: RULE.breath, holding: false, gasped: false, wind: RULE.runFor, tired: false, candle: true, gait: 0, stride: 0, still: 0 };
  s.it = { x: COUNT_AT.x, z: COUNT_AT.z, yaw: -Math.PI / 2, face: -Math.PI / 2, mode: 'count', t: 0, n: 0, open: 0, notice: 0, lost: 0, path: null, spot: -1, sure: -1, queue: [], done: {}, heard: 0, stride: 0, last: null, repath: 0 };
  startCount(s);
}
function startCount(s) {
  s.round++;
  Object.assign(s.it, { mode: 'count', t: 0, n: 0, to: RULE.countTo(s.found, s.night), notice: 0, spot: -1, sure: -1, queue: [], done: {}, path: null, face: -Math.PI / 2 });
  s.events.push({ t: 'count', to: s.it.to });
}
function startSeek(s) {
  Object.assign(s.it, { mode: 'seek', t: 0, path: null, spot: -1, roundT: 0, pause: 1.6, face: Math.PI / 2 }); // it turns round and looks before it sets off
  s.events.push({ t: 'seek' });
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function hear(s, x, z, sureSpot) {
  const it = s.it;
  if (it.mode === 'count' || it.mode === 'chase' || it.mode === 'grab') return;
  if (sureSpot >= 0) { it.sure = sureSpot; it.queue = [sureSpot]; it.mode = 'seek'; it.spot = -1; it.path = null; s.events.push({ t: 'heard' }); return; }
  if (it.mode === 'look' && dist(it.last, { x, z }) < 2) return;
  it.mode = 'look'; it.last = { x, z }; it.path = findPath(it.x, it.z, x, z); it.spot = -1;
  s.events.push({ t: 'heard' });
}
function nearestSpots(x, z, n) { return SPOTS.map(q => [Math.hypot(q.sx - x, q.sz - z) + (roomAt(x, z) === q.room ? 0 : 3), q.id]).sort((a, b) => a[0] - b[0]).slice(0, n).map(q => q[1]); }

function chooseSpot(s) {
  const it = s.it;
  while (it.queue.length) { const q = it.queue.shift(); if (!it.done[q] || q === it.sure) return q; }
  let total = 0;
  const pool = SPOTS.filter(q => !it.done[q.id]).map(q => {
    const w = (s.used[q.id] ? 2.5 : 1) / (2 + Math.hypot(q.sx - it.x, q.sz - it.z)) * (1 + 4 / (1 + Math.hypot(q.sx - s.p.x, q.sz - s.p.z)));
    total += w; return [w, q.id];
  });
  if (!pool.length) { it.done = {}; return chooseSpot(s); }
  let r = s.rand() * total;
  for (const [w, id] of pool) if ((r -= w) <= 0) return id;
  return pool[pool.length - 1][1];
}
function grab(s) {
  const p = s.p, it = s.it;
  s.phase = 'caught'; s.caughtFor = 0; it.mode = 'grab'; s.matches--;
  s.grabbedIn = p.hidden;
  if (p.hidden >= 0) s.used[p.hidden] = 1;
  it.face = Math.atan2(p.x - it.x, p.z - it.z);
  s.events.push({ t: 'caught', left: s.matches });
}

function stepPlayer(s, inp, dt) {
  const p = s.p, it = s.it;
  if (inp.candle) { p.candle = !p.candle; s.events.push({ t: 'candle', on: p.candle }); }
  // breath
  const want = !!inp.hold && p.hidden >= 0;
  if (!want) p.gasped = false;
  p.holding = want && !p.gasped;
  if (p.holding) {
    p.breath -= dt;
    if (p.breath <= 0) { p.breath = 0; p.holding = false; p.gasped = true; s.events.push({ t: 'gasp' }); if (dist(p, it) < 4.5) { if (it.mode === 'check' && it.spot === p.hidden) it.heard = 9; else hear(s, p.x, p.z, p.hidden); } }
  } else p.breath = Math.min(RULE.breath, p.breath + dt * 1.1);

  let act = inp.act; // one press does one thing
  if (p.hidden >= 0) {
    p.gait = 0; s.noise = 0;
    p.wind = Math.min(RULE.runFor, p.wind + dt * .9);
    if (act) { act = false; const q = SPOTS[p.hidden]; p.hidden = -1; p.x = q.sx; p.z = q.sz; s.events.push({ t: 'out', spot: q.id }); }
  } else {
    const m = Math.min(1, Math.hypot(inp.mx || 0, inp.mz || 0));
    const run = m > .1 && inp.run && !p.tired;
    if (run) { p.wind -= dt; if (p.wind <= 0) { p.wind = 0; p.tired = true; s.events.push({ t: 'tired' }); } }
    else { p.wind = Math.min(RULE.runFor, p.wind + dt * .7); if (p.wind > 1.6) p.tired = false; }
    p.gait = m < .1 ? 0 : run ? 3 : inp.sneak || m < .55 ? 1 : 2;
    const v = [0, RULE.sneak, RULE.walk, RULE.run][p.gait];
    s.noise = p.gait;
    if (v) {
      const k = v * dt / Math.hypot(inp.mx, inp.mz);
      slide(p, inp.mx * k, inp.mz * k);
      p.stride += v * dt;
      if (p.stride > (p.gait === 3 ? 1.15 : .8)) {
        p.stride = 0; s.events.push({ t: 'step', gait: p.gait });
        const r = p.gait === 3 ? RULE.hearRun : p.gait === 2 ? RULE.hearWalk : 0;
        if (dist(p, it) < r) hear(s, p.x, p.z, -1);
      }
    }
  }
  // what is in reach
  s.near = null;
  if (p.hidden < 0) {
    let bd = .95;
    for (const q of SPOTS) {
      const d = Math.min(Math.hypot(q.sx - p.x, q.sz - p.z), Math.hypot(q.faceX - p.x, q.faceZ - p.z));
      if (d < bd && (q.faceX - p.x) * q.fx + (q.faceZ - p.z) * q.fz < .1 && canReach(p, q)) { bd = d; s.near = q; }
    }
    if (act && s.near) use(s, s.near);
  }
  // warmer, colder
  let best = 1e9;
  for (const k of s.kids) if (!k.found) { const q = SPOTS[k.spot]; best = Math.min(best, Math.hypot(q.x - p.x, q.z - p.z) + (roomAt(p.x, p.z) === q.room ? 0 : 2)); }
  s.warmth = Math.max(0, Math.min(1, 1 - (best - 1.2) / 7));
}
const canReach = (p, q) => !segHits(p.x, p.z, q.faceX + q.fx * .06, q.faceZ + q.fz * .06, WALLS, 0);

function use(s, q) {
  const kid = s.kids.find(k => k.spot === q.id && !k.found);
  if (kid) {
    kid.found = true; s.found++; s.looked[q.id] = 1;
    s.events.push({ t: 'kid', kid, spot: q.id });
    if (s.found === RULE.kids) {
      s.final = true;
      s.events.push({ t: 'final' });
      if (s.it.mode === 'count') startSeek(s);
      s.it.pause = 3; // it stops dead: your head start
    }
    hear(s, q.sx, q.sz, -1); // children laugh when they are found
  } else if (!s.looked[q.id]) { s.looked[q.id] = 1; s.events.push({ t: 'empty', spot: q.id }); }
  else {
    s.p.hidden = q.id; s.p.x = q.x; s.p.z = q.z;
    s.events.push({ t: 'hide', spot: q.id });
    if (s.it.mode === 'chase' && s.it.lost < .9) s.it.sure = q.id; // it saw you climb in
  }
}

function sees(s) {
  const p = s.p, it = s.it;
  if (p.hidden >= 0) return 0;
  const d = dist(p, it), range = p.candle ? RULE.seeLit : p.gait <= 1 ? RULE.seeSneak : RULE.seeDark;
  if (d > range) return 0;
  if (d > 1.3) {
    const dot = ((p.x - it.x) * Math.sin(it.yaw) + (p.z - it.z) * Math.cos(it.yaw)) / d;
    if (dot < (it.mode === 'chase' ? -.2 : .45)) return 0;
  }
  return canSee(it, p) ? (d < 2.5 ? 4 : .7 + 1.6 * (1 - d / range)) : 0;
}

function stepIt(s, dt) {
  const it = s.it, p = s.p, k = s.found, ox = it.x, oz = it.z;
  it.t += dt;
  if (it.mode === 'count') {
    const n = Math.floor(it.t);
    if (n > it.n && n <= it.to) { it.n = n; s.events.push({ t: 'number', n }); }
    if (it.t > it.to + 1) startSeek(s);
    it.notice = 0;
  } else {
    it.roundT = (it.roundT || 0) + dt;
    const v = sees(s);
    it.notice = Math.max(0, Math.min(1, it.notice + (v ? v : -.5) * dt));
    if (it.mode !== 'chase' && it.notice >= 1) { it.mode = 'chase'; it.lost = 0; it.last = { x: p.x, z: p.z }; it.repath = 0; it.sure = -1; s.events.push({ t: 'spotted' }); }

    if (it.mode === 'chase') {
      if (v) it.lost = 0; else it.lost += dt;
      if (it.lost < .7 && p.hidden < 0) it.last = { x: p.x, z: p.z };
      if (it.sure >= 0) { it.mode = 'seek'; it.queue = [it.sure]; it.spot = -1; }
      else {
        it.repath -= dt;
        if (it.repath <= 0) { it.path = findPath(it.x, it.z, it.last.x, it.last.z); it.repath = .25; }
        const there = follow(it, it.path, RULE.chase(k, s.night) * dt);
        if (p.hidden < 0 && dist(it, p) < .8 && canSee(it, p)) return grab(s);
        if ((there && it.lost > .9) || it.lost > 5) {
          it.mode = 'seek'; it.spot = -1; it.notice = 0; it.roundT = Math.min(it.roundT, RULE.seekFor(k, s.night) - 12);
          it.queue = nearestSpots(it.last.x, it.last.z, 2); it.queue.forEach(q => { delete it.done[q]; });
          s.events.push({ t: 'lost' });
        }
      }
    } else if (it.mode === 'look') {
      if (follow(it, it.path, RULE.seek(k, s.night) * 1.25 * dt)) { it.mode = 'seek'; it.spot = -1; it.queue = nearestSpots(it.last.x, it.last.z, 1).filter(q => !it.done[q]); }
    } else if (it.pause > 0) it.pause -= dt;
    else if (it.mode === 'seek') {
      if (it.spot < 0) {
        if (!s.final && it.sure < 0 && it.roundT > RULE.seekFor(k, s.night)) { it.mode = 'return'; it.path = findPath(it.x, it.z, COUNT_AT.x, COUNT_AT.z); s.events.push({ t: 'giveup' }); }
        else { it.spot = chooseSpot(s); const q = SPOTS[it.spot]; it.path = findPath(it.x, it.z, q.sx, q.sz); }
      } else if (follow(it, it.path, RULE.seek(k, s.night) * (it.sure >= 0 ? 1.7 : 1) * dt)) {
        const q = SPOTS[it.spot];
        it.mode = 'check'; it.t = 0; it.heard = 0; it.face = Math.atan2(-q.fx, -q.fz); it.certain = it.sure === it.spot || !!s.used[it.spot];
        s.events.push({ t: 'check', spot: it.spot, certain: it.certain });
      }
    } else if (it.mode === 'check') {
      const inside = p.hidden === it.spot;
      if (inside && !p.holding && it.t > .5) it.heard += dt;
      const opens = it.certain ? it.t > 1.3 : it.heard > RULE.heardIn;
      if (opens && inside) return grab(s);
      if (opens || it.t > RULE.listen(k)) {
        if (opens) s.events.push({ t: 'slam', spot: it.spot });
        it.done[it.spot] = 1; if (it.sure === it.spot) it.sure = -1;
        it.spot = -1; it.mode = 'seek';
      }
    } else if (it.mode === 'return') {
      if (follow(it, it.path, RULE.seek(k, s.night) * 1.35 * dt)) {
        it.x = COUNT_AT.x; it.z = COUNT_AT.z;
        startCount(s);
      }
    }
  }
  const turn = Math.atan2(Math.sin(it.face - it.yaw), Math.cos(it.face - it.yaw));
  it.yaw += turn * Math.min(1, dt * 7);
  const openTo = it.mode === 'chase' ? 1 : it.mode === 'count' ? 0 : it.notice * .8;
  it.open += (openTo - it.open) * Math.min(1, dt * 6);
  it.stride += Math.hypot(it.x - ox, it.z - oz);
  if (it.stride > .85) { it.stride = 0; s.events.push({ t: 'itstep', x: it.x, z: it.z, fast: it.mode === 'chase' }); }
}

/* input: mx, mz (which way to walk, in the house's directions), run, sneak, hold, and act / candle for one step when pressed */
function step(s, inp, dt) { tick(s, inp, dt); const out = s.events; s.events = []; return out; }
function tick(s, inp, dt) {
  if (s.phase === 'caught') {
    s.caughtFor += dt; s.it.open = Math.min(1, s.it.open + dt * 5);
    if (s.caughtFor > 2.4) {
      if (s.matches <= 0) { s.phase = 'over'; s.events.push({ t: 'over' }); }
      else { s.phase = 'play'; place(s); if (s.final) startSeekFar(s); s.events.push({ t: 'again' }); }
    }
    return;
  }
  if (s.phase !== 'play') return;
  s.time += dt;
  stepPlayer(s, inp, dt);
  if (s.p.hidden >= 0) {
    s.usedNow[s.p.hidden] = 1; s.p.still += dt;
    // on the last run nobody may sit it out: stay too long and it works out where you are
    if (s.final && s.p.still > RULE.sitFor && !s.used[s.p.hidden]) { s.used[s.p.hidden] = 1; s.events.push({ t: 'known', spot: s.p.hidden }); hear(s, s.p.x, s.p.z, s.p.hidden); }
  } else s.p.still = 0;
  if (s.final && s.p.hidden < 0 && Math.hypot(s.p.x - CLOCK.x, s.p.z - CLOCK.z) < .95) { s.phase = 'won'; s.events.push({ t: 'won' }); return; }
  const round = s.round;
  stepIt(s, dt);
  if (s.round !== round || s.phase === 'caught') { // a round is over: every place used in it is known from now on
    for (const id in s.usedNow) s.used[id] = 1;
    s.usedNow = {};
  }
  return;
}
function startSeekFar(s) { // the last run home, tried again: you and it both start far from the clock, at opposite ends
  Object.assign(s.p, { x: 3.5, z: 16.5 }); Object.assign(s.it, { x: 21.5, z: 11, yaw: 0 });
  startSeek(s);
}

root.Sim = { W, D, H, ROOMS, PLAN, roomAt, DOORS, DIR, PIECES, WALLS, SPOTS, CLOCK, COUNT_AT, START, RULE, isWall, isDoor, isFree, canSee, findPath, follow, create, step };
if (typeof module !== 'undefined') module.exports = root.Sim;
})(typeof window !== 'undefined' ? window : globalThis);
