// Every rule of the game, with no graphics. The state is plain data, so saving is JSON.
(function (root) {
  'use strict';
  const M = typeof module === 'object' ? require('./map.js') : root.FMap;
  const { HALF, SIZE, BASE, GATE, POND, TOWER } = M, TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), hyp = Math.hypot;
  const HOURS = 24 / 600; // game hours in one real second: a day lasts ten minutes

  const ITEMS = {
    food: { name: 'Canned food', kg: 0.5, use: 'Eat', note: 'Fills 35 food.' }, water: { name: 'Water bottle', kg: 0.6, use: 'Drink', note: 'Fills 40 water.' },
    medkit: { name: 'Medkit', kg: 0.8, use: 'Heal', note: 'Heals 50 and stops bleeding.' }, ammo: { name: 'Rifle rounds', kg: 0.013, note: 'For the assault rifle.' },
    shells: { name: 'Pistol rounds', kg: 0.01, note: 'For the pistol.' }, plank: { name: 'Planks', kg: 1.6, note: 'Repair the fence, or feed the stove.' },
  };
  const GUNS = {
    rifle: { name: 'Assault Rifle', kind: 'Firearm', dmg: 21, rate: 0.12, mag: 30, ammo: 'ammo', range: 26, noise: 38, spread: 0.075, reload: 1.9, auto: true },
    pistol: { name: 'Pistol', kind: 'Firearm', dmg: 25, rate: 0.27, mag: 12, ammo: 'shells', range: 18, noise: 24, spread: 0.05, reload: 1.3 },
    bat: { name: 'Nail Bat', kind: 'Melee', dmg: 42, rate: 0.62, range: 2, noise: 6, auto: true },
  };
  const FOES = {
    walker: { hp: 62, speed: 1.6, dmg: 8, wall: 7 }, runner: { hp: 46, speed: 4, dmg: 8, wall: 5 }, brute: { hp: 320, speed: 1.35, dmg: 20, wall: 22 },
  };
  const LOOT = { // [item, chance, least, most]
    house: [['food', 0.8, 1, 3], ['water', 0.7, 1, 3], ['medkit', 0.25, 1, 1], ['shells', 0.4, 6, 14], ['plank', 0.3, 1, 2]],
    shed: [['plank', 1, 3, 6], ['shells', 0.35, 4, 10], ['food', 0.2, 1, 1]], barn: [['plank', 1, 4, 7], ['food', 0.7, 1, 4], ['water', 0.5, 1, 2]],
    car: [['water', 0.45, 1, 1], ['food', 0.35, 1, 1], ['shells', 0.35, 4, 9], ['ammo', 0.25, 8, 20]], army: [['ammo', 1, 25, 50], ['medkit', 0.4, 1, 1], ['food', 0.4, 1, 2]],
    medical: [['medkit', 1, 1, 2]], wood: [['plank', 1, 3, 5]], camp: [['food', 0.8, 1, 2], ['water', 0.8, 1, 2], ['ammo', 0.3, 10, 20]],
    drop: [['ammo', 1, 60, 90], ['medkit', 1, 1, 2], ['food', 1, 3, 4], ['water', 1, 3, 4], ['shells', 1, 12, 24], ['plank', 1, 3, 5]],
  };
  const KG = 18, SEARCH = 1.3;

  // ---------- the fixed part of the world ----------
  const idx = (x, z) => { const i = Math.floor(x + HALF), j = Math.floor(z + HALF); return i < 0 || j < 0 || i >= SIZE || j >= SIZE ? -1 : j * SIZE + i; };
  const solid = new Uint8Array(SIZE * SIZE), tall = new Uint8Array(SIZE * SIZE), towerCell = new Uint8Array(SIZE * SIZE), wallAt = new Int16Array(SIZE * SIZE).fill(-1);
  const buckets = new Map(), BK = 6, key = (x, z) => Math.floor((x + HALF) / BK) + Math.floor((z + HALF) / BK) * 100;
  const shapes = [];
  function addShape(s) {
    shapes.push(s); const rx = (s.hw || s.r) + 1, rz = (s.hd || s.r) + 1, seen = new Set();
    for (let x = s.x - rx; x < s.x + rx + BK; x += BK) for (let z = s.z - rz; z < s.z + rz + BK; z += BK) seen.add(key(Math.min(x, s.x + rx), Math.min(z, s.z + rz)));
    for (const k of seen) { if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(s); }
    for (let z = Math.floor(s.z - rz); z <= s.z + rz; z++) for (let x = Math.floor(s.x - rx); x <= s.x + rx; x++) {
      const c = idx(x + 0.5, z + 0.5); if (c < 0) continue;
      const near = s.r ? hyp(x + 0.5 - s.x, z + 0.5 - s.z) < s.r + 0.25 : Math.abs(x + 0.5 - s.x) < s.hw + 0.25 && Math.abs(z + 0.5 - s.z) < s.hd + 0.25;
      if (near) { if (s.tower) towerCell[c] = 1; else solid[c] = 1; if (s.tall) tall[c] = 1; }
    }
  }
  for (const p of M.props) { if (p.round) p.round.forEach(([dx, dz, r]) => addShape({ x: p.x + dx, z: p.z + dz, r, tall: p.type === 'truck' })); else if (p.hw) addShape({ x: p.x, z: p.z, hw: p.hw, hd: p.hd, tall: p.tall }); }
  for (const t of M.trees) addShape({ x: t.x, z: t.z, r: 0.35 * t.s });
  for (const [dx, dz, r] of [[0, 0, 4.1], [1.6, 0, 3.6], [-1.6, 0, 3.6]]) addShape({ x: POND.x + dx, z: POND.z + dz, r });
  addShape({ x: TOWER.x, z: TOWER.z, hw: TOWER.half, hd: TOWER.half, tower: 1 });

  // The fence, in 2 m pieces, and two gates.
  const WALLS = [];
  function wall(x, z, axis, half, gate) { const n = WALLS.length, w = { x, z, axis, half, gate, hw: axis === 'x' ? half : 0.15, hd: axis === 'x' ? 0.15 : half }; WALLS.push(w); w.cells = []; for (let k = -half + 0.5; k < half; k++) { const c = idx(axis === 'x' ? x + k : x, axis === 'x' ? z : z + k); w.cells.push(c); wallAt[c] = n; } }
  for (const x of [BASE.x0, BASE.x1]) for (let z = -18; z <= 18; z += 2) wall(x, z, 'z', 1);
  for (const z of [BASE.z0, BASE.z1]) { for (let x = -15; x <= 1; x += 2) wall(x, z, 'x', 1); wall(GATE.x, z, 'x', GATE.w / 2, true); for (let x = 9; x <= 11; x += 2) wall(x, z, 'x', 1); }
  const shut = (s, n) => s.walls[n] > 0 && !(WALLS[n].gate && s.open[n]);

  // ---------- state ----------
  function create(seed) {
    const s = { v: 1, seed: (seed >>> 0) || 1, day: 1, hour: 7.8, kills: 0, over: false, sleeping: false, p: { x: 1.5, z: -1, dir: 0.8, hp: 100, breath: 100, food: 80, water: 80, sleep: 85, warm: 100, bleed: 0, light: false, up: false, moving: 0, sneak: false },
      bag: { food: 3, water: 3, medkit: 2, ammo: 60, shells: 24, plank: 4 }, store: { food: 2, water: 2, medkit: 0, ammo: 30, shells: 0, plank: 6 }, gun: 'rifle', mags: { rifle: 30, pistol: 12 },
      walls: WALLS.map(w => w.gate ? 160 : 100), open: {}, tower: 400, foes: [], nid: 1, searched: {}, drop: null, stove: 0, rain: 4, horde: 0, waves: 0, cool: 0, load: 0, shoveT: 0, search: null, idle: 0, tick: 0, spawnT: 0 };
    s.open[WALLS.findIndex(w => w.gate && w.z < 0)] = true;
    for (let i = 0; i < 9; i++) spawn(s, 'walker', 24);
    wake(s); return s;
  }
  // Things that are not saved.
  function wake(s) { hide(s, 'events', []); hide(s, 'field', null); hide(s, 'fieldT', 0); hide(s, 'target', null); }
  const hide = (s, k, v) => Object.defineProperty(s, k, { value: v, writable: true, enumerable: false, configurable: true });
  const save = s => JSON.stringify(s);
  function load(text) {
    try {
      const s = JSON.parse(text), f = create(1); if (!s || s.v !== 1 || s.over || s.walls.length !== WALLS.length || !Array.isArray(s.foes)) return null;
      for (const k in f) if (typeof s[k] !== typeof f[k] && f[k] !== null) return null;
      for (const k in f.p) if (typeof s.p[k] !== typeof f.p[k]) return null;
      if (![s.p.x, s.p.z, s.p.hp, s.hour].every(Number.isFinite) || !GUNS[s.gun]) return null;
      wake(s); s.search = null; return s;
    } catch (e) { return null; }
  }
  const rnd = s => { s.seed = (s.seed + 0x6d2b79f5) | 0; let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const say = (s, type, o) => { if (s.events.length < 200) s.events.push(Object.assign({ type }, o)); };
  const tell = (s, text, bad) => say(s, 'say', { text, bad });

  const dark = s => { const h = s.hour; return h < 4.5 || h > 20.5 ? 1 : h < 6.5 ? (6.5 - h) / 2 : h > 18.5 ? (h - 18.5) / 2 : 0; };
  const temp = s => Math.round(14 + 8 * Math.sin((s.hour - 9) / 24 * TAU) + 3 * Math.sin(s.day * 1.7));
  const kg = s => Object.entries(s.bag).reduce((a, [k, n]) => a + ITEMS[k].kg * n, 0);
  const hordeSize = day => Math.min(44, 5 + day * 3);

  // ---------- moving and bumping ----------
  function bump(s, o, r, isPlayer) {
    for (const b of buckets.get(key(o.x, o.z)) || []) {
      if (b.tower && isPlayer && s.p.up) continue;
      if (b.r) { const dx = o.x - b.x, dz = o.z - b.z, d = hyp(dx, dz), m = b.r + r; if (d < m) { if (d < 1e-4) o.x += m; else { o.x = b.x + dx / d * m; o.z = b.z + dz / d * m; } } } else box(o, r, b);
    }
    for (let n = 0; n < WALLS.length; n++) { const w = WALLS[n]; if (Math.abs(o.x - w.x) < w.hw + r && Math.abs(o.z - w.z) < w.hd + r && shut(s, n)) box(o, r, w); }
    o.x = clamp(o.x, -HALF + 1, HALF - 1); o.z = clamp(o.z, -HALF + 1, HALF - 1);
  }
  function box(o, r, b) {
    const dx = o.x - b.x, dz = o.z - b.z, px = b.hw + r - Math.abs(dx), pz = b.hd + r - Math.abs(dz); if (px <= 0 || pz <= 0) return;
    const cx = clamp(dx, -b.hw, b.hw), cz = clamp(dz, -b.hd, b.hd), ex = dx - cx, ez = dz - cz, d = hyp(ex, ez);
    if (d > 1e-6) { if (d < r) { o.x = b.x + cx + ex / d * r; o.z = b.z + cz + ez / d * r; } } else if (px < pz) o.x += dx < 0 ? -px : px; else o.z += dz < 0 ? -pz : pz;
  }
  const free = (x, z) => { const c = idx(x, z); return c >= 0 && !solid[c] && !towerCell[c] && wallAt[c] < 0; };

  // How far every square is from the player, on foot. Fences cost extra, so an open gate is preferred.
  const RING = 512, pails = Array.from({ length: RING }, () => []);
  function field(s) {
    const f = s.field || (s.field = new Int32Array(SIZE * SIZE)); f.fill(1 << 28); const start = idx(s.p.x, s.p.z); f[start] = 0; pails[0].push(start); let left = 1;
    for (let d = 0; left > 0; d++) {
      const q = pails[d % RING];
      while (q.length) {
        const c = q.pop(); left--; if (f[c] < d) continue; const cx = c % SIZE, cz = (c / SIZE) | 0;
        for (let k = 0; k < 8; k++) {
          const ax = AX[k], az = AZ[k], x = cx + ax, z = cz + az; if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) continue;
          const n = z * SIZE + x; if (solid[n] || (towerCell[n] && !s.p.up)) continue;
          let cost = k < 4 ? 10 : 14; const w = wallAt[n];
          if (k > 3) { const a = cz * SIZE + x, b = z * SIZE + cx; if (solid[a] || solid[b] || (wallAt[a] >= 0 && shut(s, wallAt[a])) || (wallAt[b] >= 0 && shut(s, wallAt[b]))) continue; }
          if (w >= 0 && shut(s, w)) { if (k > 3) continue; cost += 120 + Math.min(200, s.walls[w]); }
          const v = d + cost; if (v < f[n]) { f[n] = v; pails[v % RING].push(n); left++; }
        }
      }
    }
    return f;
  }
  const AX = [1, -1, 0, 0, 1, 1, -1, -1], AZ = [0, 0, 1, -1, 1, -1, 1, -1];
  function downhill(s, o) {
    const c = idx(o.x, o.z), f = s.field; if (c < 0 || !f) return null; const cx = c % SIZE, cz = (c / SIZE) | 0; let best = f[c], to = -1;
    for (let k = 0; k < 8; k++) { const x = cx + AX[k], z = cz + AZ[k]; if (x < 0 || z < 0 || x >= SIZE || z >= SIZE) continue; const n = z * SIZE + x; if (k > 3 && (f[cz * SIZE + x] >= 1 << 28 || f[z * SIZE + cx] >= 1 << 28 || (wallAt[n] >= 0) || wallAt[cz * SIZE + x] >= 0 || wallAt[z * SIZE + cx] >= 0)) continue; if (f[n] < best) { best = f[n]; to = n; } }
    return to < 0 ? null : { x: to % SIZE - HALF + 0.5, z: ((to / SIZE) | 0) - HALF + 0.5, cell: to };
  }
  // Walks a straight line. Buildings stop it; a fence is only noted.
  function look(s, x0, z0, x1, z1) {
    const d = hyp(x1 - x0, z1 - z0), n = Math.ceil(d / 0.4); let fence = -1;
    for (let i = 1; i < n; i++) { const c = idx(x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n); if (c < 0 || tall[c]) return { clear: false, at: d * i / n, fence }; if (wallAt[c] >= 0 && shut(s, wallAt[c])) fence = wallAt[c]; }
    return { clear: true, at: d, fence };
  }

  // ---------- zombies ----------
  function spawn(s, kind, away, hunt, side) {
    for (let i = 0; i < 60; i++) {
      let x = (rnd(s) * 2 - 1) * (HALF - 2), z = (rnd(s) * 2 - 1) * (HALF - 2); if (hunt) { const k = side === undefined ? Math.floor(rnd(s) * 4) : side; if (k < 2) { x = (k ? 1 : -1) * (HALF - 2); z *= 0.5; } else { z = (k > 2 ? 1 : -1) * (HALF - 2); x *= 0.5; } }
      if (!free(x, z) || M.inBase(x, z, 3) || hyp(x - s.p.x, z - s.p.z) < away) continue;
      const f = { id: s.nid++, kind, x, z, dir: rnd(s) * TAU, hp: FOES[kind].hp * (1 + Math.min(1, s.day * 0.02)), alert: hunt ? 99 : 0, hunt: !!hunt, goal: null, wait: rnd(s) * 4, hit: 0, stun: 0, pace: 0.85 + rnd(s) * 0.3, look: Math.floor(rnd(s) * 1000), moving: 0, dead: 0 };
      s.foes.push(f); return f;
    }
    return null;
  }
  const kindFor = s => { const r = rnd(s); return s.day > 3 && r < Math.min(0.12, s.day * 0.012) ? 'brute' : s.day > 1 && r < 0.12 + Math.min(0.28, s.day * 0.03) ? 'runner' : 'walker'; };
  function noise(s, x, z, range) { for (const f of s.foes) { if (f.dead) continue; const d = hyp(f.x - x, f.z - z); if (d < range) { if (d < range * 0.6) f.alert = Math.max(f.alert, 9); else f.goal = { x: x + (rnd(s) - 0.5) * 8, z: z + (rnd(s) - 0.5) * 8 }; f.wait = 0; } } }
  function hurtFoe(s, f, dmg, dx, dz, push) {
    f.hp -= dmg; f.alert = Math.max(f.alert, 12); f.x += dx * push; f.z += dz * push; f.flinch = 0.18; say(s, 'hit', { x: f.x, z: f.z, dx, dz, id: f.id });
    if (f.hp <= 0) { f.dead = 0.001; f.fall = Math.atan2(dx, dz); s.kills++; say(s, 'kill', { x: f.x, z: f.z, kind: f.kind }); }
  }
  function foes(s, dt) {
    const p = s.p, night = dark(s), step = p.sneak ? 1.6 : p.moving > 4 ? 10 : p.moving > 0.2 ? 5 : 0, eye = (p.sneak ? 6 : 13) * (1 - night * 0.45) + (p.light && night > 0.3 ? 6 : 0);
    let any = false;
    for (const f of s.foes) {
      if (f.dead) { f.dead += dt; continue; }
      const k = FOES[f.kind], dx = p.x - f.x, dz = p.z - f.z, d = hyp(dx, dz); f.hit = Math.max(0, f.hit - dt); f.flinch = Math.max(0, (f.flinch || 0) - dt); f.moving = 0;
      if (f.stun > 0) { f.stun -= dt; bump(s, f, 0.35); continue; }
      if (d < eye + (f.alert ? 5 : 0)) { const ahead = Math.cos(Math.atan2(dx, dz) - f.dir) > 0.25; if (ahead || d < 2.2 || f.alert) { const l = look(s, f.x, f.z, p.x, p.z); if (l.clear && (l.fence < 0 || p.up || f.alert)) { if (!f.alert) say(s, 'spot', { x: f.x, z: f.z }); f.alert = Math.max(f.alert, 7); } } }
      if (d < step && !p.up) f.alert = Math.max(f.alert, 5);
      let tx = null, tz = 0, sp = 0;
      if (f.alert > 0) {
        any = true; if (!f.hunt) f.alert = Math.max(0, f.alert - dt); sp = k.speed * f.pace;
        const near = p.up ? Math.max(Math.abs(f.x - TOWER.x), Math.abs(f.z - TOWER.z)) < TOWER.half + 0.75 : d < 0.95;
        if (near) { f.dir = p.up ? Math.atan2(TOWER.x - f.x, TOWER.z - f.z) : Math.atan2(dx, dz);
          if (f.hit <= 0) { f.hit = 1.1; f.swing = 0.45; if (p.up) { s.tower = Math.max(0, s.tower - k.wall); say(s, 'thud', { x: f.x, z: f.z }); if (!s.tower) { p.up = false; p.x = TOWER.x - 2.6; p.z = TOWER.z + 1; bump(s, p, 0.35, true); hurt(s, 25, false); tell(s, 'The tower gave way!', true); } } else if (d < 1.2) hurt(s, k.dmg, true); }
          sp = 0;
        } else {
          const to = d < 2.4 && look(s, f.x, f.z, p.x, p.z).fence < 0 && !p.up ? p : downhill(s, f); if (to) { tx = to.x; tz = to.z; const w = to.cell === undefined ? -1 : wallAt[to.cell];
            if (w >= 0 && shut(s, w)) { const W = WALLS[w], gx = Math.abs(f.x - W.x) - W.hw, gz = Math.abs(f.z - W.z) - W.hd;
              if (gx < 0.7 && gz < 0.7) { sp = 0; f.dir = Math.atan2(tx - f.x, tz - f.z); if (f.hit <= 0) { f.hit = 1.1; f.swing = 0.45; s.walls[w] = Math.max(0, s.walls[w] - k.wall); say(s, s.walls[w] ? 'thud' : 'break', { x: W.x, z: W.z, wall: w }); if (s.sleeping) rouse(s, 'Something is hitting the fence!'); } } } }
        }
      } else if (f.goal) { tx = f.goal.x; tz = f.goal.z; sp = k.speed * 0.6 * f.pace; f.wait += dt; if (hyp(tx - f.x, tz - f.z) < 0.8 || f.wait > 14) { f.goal = null; f.wait = 2 + rnd(s) * 6; } }
      else if ((f.wait -= dt) <= 0) { f.wait = 0; const a = rnd(s) * TAU, r = 3 + rnd(s) * 9; f.goal = { x: clamp(f.x + Math.sin(a) * r, -57, 57), z: clamp(f.z + Math.cos(a) * r, -57, 57) }; if (M.inBase(f.goal.x, f.goal.z, 2) && !M.inBase(f.x, f.z)) f.goal = null; }
      if (tx !== null && sp > 0) { const a = Math.atan2(tx - f.x, tz - f.z); let da = ((a - f.dir + Math.PI * 3) % TAU) - Math.PI; f.dir += clamp(da, -6 * dt, 6 * dt); f.x += Math.sin(a) * sp * dt; f.z += Math.cos(a) * sp * dt; f.moving = sp; }
      if (f.swing > 0) f.swing -= dt;
      if (f.moving && rnd(s) < dt * 0.05 && d < 22) say(s, 'growl', { x: f.x, z: f.z, kind: f.kind });
      bump(s, f, 0.35);
    }
    const a = s.foes; for (let i = 0; i < a.length; i++) if (!a[i].dead) for (let j = i + 1; j < a.length; j++) if (!a[j].dead) { const dx = a[j].x - a[i].x, dz = a[j].z - a[i].z, d = hyp(dx, dz); if (d < 0.7 && d > 1e-5) { const m = (0.7 - d) * 0.25 / d; a[i].x -= dx * m; a[i].z -= dz * m; a[j].x += dx * m; a[j].z += dz * m; } }
    s.foes = a.filter(f => f.dead < 25);
    s.fieldT -= dt; if (any && s.fieldT <= 0) { field(s); s.fieldT = s.sleeping ? 1.2 : 0.4; }
  }
  function hurt(s, dmg, bite) {
    const p = s.p; if (s.over) return; p.hp -= dmg; if (bite && rnd(s) < 0.3) { if (!p.bleed) tell(s, 'You are bleeding. Use a medkit.', true); p.bleed = 30; }
    s.search = null; say(s, 'hurt', { dmg }); if (s.sleeping) rouse(s, 'You were attacked in your sleep!'); if (p.hp <= 0) die(s, bite ? 'The dead got you.' : 'You fell.');
  }
  function die(s, why) { if (s.over) return; s.p.hp = 0; s.over = true; s.sleeping = false; say(s, 'dead', { why }); }

  // ---------- what the player can do ----------
  function aimAt(s) { // the best target in front, or nearest
    const g = GUNS[s.gun], p = s.p, range = (g.range + (p.up && g.mag ? 8 : 0)) * (g.mag ? 1 : 1.3); let best = null, score = 1e9;
    for (const f of s.foes) { if (f.dead) continue; const dx = f.x - p.x, dz = f.z - p.z, d = hyp(dx, dz); if (d > range) continue; const turn = Math.abs(((Math.atan2(dx, dz) - p.dir + Math.PI * 3) % TAU) - Math.PI), v = d + turn * 2.5 - (f.alert ? 3 : 0); if (v < score && look(s, p.x, p.z, f.x, f.z).clear) { score = v; best = f; } }
    return best;
  }
  function fire(s, aim) {
    const g = GUNS[s.gun], p = s.p; if (s.cool > 0 || s.load > 0 || s.shoveT > 0 || s.search) return;
    if (!g.mag) { s.cool = g.rate; if (p.up) { tell(s, 'You cannot reach them from up here.'); return; } say(s, 'swing'); noise(s, p.x, p.z, g.noise); const tired = p.breath < 10 ? 0.5 : 1; p.breath = Math.max(0, p.breath - 7);
      for (const f of s.foes) { if (f.dead) continue; const dx = f.x - p.x, dz = f.z - p.z, d = hyp(dx, dz); if (d < g.range && (d < 0.8 || Math.cos(Math.atan2(dx, dz) - p.dir) > 0.45) && look(s, p.x, p.z, f.x, f.z).fence < 0) hurtFoe(s, f, g.dmg * tired, dx / (d || 1), dz / (d || 1), 0.35); } return; }
    if (s.mags[s.gun] <= 0) { s.cool = 0.4; if (s.bag[g.ammo] > 0) reload(s); else { say(s, 'click'); tell(s, 'No ' + ITEMS[g.ammo].name.toLowerCase() + ' left.', true); } return; }
    s.cool = g.rate; s.mags[s.gun]--; noise(s, p.x, p.z, g.noise);
    const a = p.dir + (rnd(s) + rnd(s) - 1) * g.spread * (p.moving > 1 ? 2.2 : 1), dx = Math.sin(a), dz = Math.cos(a), far = g.range + (p.up ? 8 : 0), l = look(s, p.x, p.z, p.x + dx * far, p.z + dz * far); let hit = null, at = l.at;
    for (const f of s.foes) { if (f.dead) continue; const ex = f.x - p.x, ez = f.z - p.z, t = ex * dx + ez * dz; if (t > 0 && t < at && Math.abs(ex * dz - ez * dx) < (f.kind === 'brute' ? 0.65 : 0.48)) { hit = f; at = t; } }
    say(s, 'shot', { x: p.x, z: p.z, dx, dz, at, gun: s.gun, up: p.up, hit: !!hit });
    if (hit) { const through = !p.up && look(s, p.x, p.z, hit.x, hit.z).fence >= 0; hurtFoe(s, hit, g.dmg * (rnd(s) < 0.15 ? 2.5 : 1) * (through ? 0.6 : 1), dx, dz, 0.12); }
  }
  function reload(s) { const g = GUNS[s.gun]; if (!g.mag || s.load > 0 || s.mags[s.gun] >= g.mag || s.over) return false; if (!(s.bag[g.ammo] > 0)) { tell(s, 'No ' + ITEMS[g.ammo].name.toLowerCase() + ' left.', true); return false; } s.load = g.reload; say(s, 'reload'); return true; }
  function shove(s) {
    const p = s.p; if (s.shoveT > 0 || s.over || p.up || s.sleeping) return; if (p.breath < 8) { tell(s, 'Out of breath.'); return; } p.breath -= 8; s.shoveT = 0.45; s.load = 0; say(s, 'shove'); let near = null, nd = 2;
    for (const f of s.foes) if (!f.dead) { const d = hyp(f.x - p.x, f.z - p.z); if (d < nd) { nd = d; near = f; } } if (near) p.dir = Math.atan2(near.x - p.x, near.z - p.z);
    for (const f of s.foes) { if (f.dead) continue; const dx = f.x - p.x, dz = f.z - p.z, d = hyp(dx, dz) || 1; if (d < 1.8 && Math.cos(Math.atan2(dx, dz) - p.dir) > 0.2 && look(s, p.x, p.z, f.x, f.z).fence < 0) { const b = f.kind === 'brute' ? 0.3 : 1; f.x += dx / d * 1.2 * b; f.z += dz / d * 1.2 * b; f.stun = 0.9 * b; f.alert = Math.max(f.alert, 6); f.hp -= 4; if (f.hp <= 0) f.hp = 1; bump(s, f, 0.35); } }
  }
  function cycle(s) { if (s.over) return; const k = Object.keys(GUNS); s.gun = k[(k.indexOf(s.gun) + 1) % k.length]; s.load = 0; s.cool = 0.25; say(s, 'swap'); }
  function use(s, item) {
    const p = s.p; if (s.over || s.sleeping || !(s.bag[item] > 0) || !ITEMS[item].use) return false;
    if (item === 'medkit' && p.hp > 95 && !p.bleed) { tell(s, 'You are not hurt.'); return false; } if (item === 'food' && p.food > 92) { tell(s, 'You are full.'); return false; } if (item === 'water' && p.water > 92) { tell(s, 'You are not thirsty.'); return false; }
    s.bag[item]--; if (item === 'food') p.food = Math.min(100, p.food + 35); if (item === 'water') p.water = Math.min(100, p.water + 40); if (item === 'medkit') { p.hp = Math.min(100, p.hp + 50); p.bleed = 0; } say(s, 'use', { item }); return true;
  }
  // What the action button would do here. The nearest useful thing wins.
  const REACH = 1.5;
  function gap(o, p) { if (p.round) return Math.min(...p.round.map(([dx, dz, r]) => hyp(o.x - p.x - dx, o.z - p.z - dz) - r)); return hyp(Math.max(0, Math.abs(o.x - p.x) - p.hw), Math.max(0, Math.abs(o.z - p.z) - p.hd)); }
  const doorOf = q => ({ x: q.x + q.door[0] * (q.hw + 0.6), z: q.z + q.door[1] * (q.hd + 0.6) });
  const emptied = (s, id) => s.searched[id] !== undefined && s.day * 24 + s.hour < s.searched[id];
  function option(s) {
    const p = s.p; if (s.over || s.sleeping) return null; if (p.up) return { kind: 'down', label: 'Climb down', x: TOWER.x, z: TOWER.z }; const list = [], put = (d, o) => { if (d < REACH) list.push([d, o]); };
    for (const q of M.props) { if (Math.abs(q.x - p.x) > 10 || Math.abs(q.z - p.z) > 10) continue;
      if (q.loot && !emptied(s, q.id)) { const at = q.door ? doorOf(q) : q, d = q.door ? hyp(at.x - p.x, at.z - p.z) - 0.6 : gap(p, q); put(d, { kind: 'search', id: q.id, label: 'Search ' + q.name, x: at.x, z: at.z }); }
      else if (q.use) { const d = gap(p, q); if (q.use === 'store') put(d, { kind: 'store', label: 'Storage', x: q.x, z: q.z }); if (q.use === 'bed') put(d, { kind: 'bed', label: 'Sleep', x: q.x, z: q.z }); if (q.use === 'rain') put(d, { kind: 'rain', label: s.rain >= 1 ? 'Fill bottle (' + Math.floor(s.rain) + ')' : 'Barrel is empty', x: q.x, z: q.z }); if (q.use === 'stove') put(d, { kind: 'stove', label: s.stove > 0 ? 'Stove is lit' : 'Light stove (1 plank)', x: q.x, z: q.z }); } }
    if (s.drop) put(hyp(s.drop.x - p.x, s.drop.z - p.z) - 1, { kind: 'search', id: 'drop', label: 'Open supply drop', x: s.drop.x, z: s.drop.z });
    { const d = gap(p, { x: TOWER.x, z: TOWER.z, hw: TOWER.half, hd: TOWER.half }); if (s.tower > 0) put(d + 0.1, { kind: 'up', label: 'Climb tower', x: TOWER.x, z: TOWER.z }); if (s.tower < 340) put(d + (s.tower > 0 ? 0.2 : 0), { kind: 'fixTower', label: 'Repair tower (1 plank)', x: TOWER.x, z: TOWER.z }); }
    for (let n = 0; n < WALLS.length; n++) { const w = WALLS[n]; if (Math.abs(w.x - p.x) > 6 || Math.abs(w.z - p.z) > 6) continue; const d = gap(p, w), max = w.gate ? 160 : 100;
      if (s.walls[n] < max * 0.8) put(d - 0.3, { kind: 'fix', id: n, label: s.walls[n] > 0 ? 'Repair ' + (w.gate ? 'gate' : 'fence') + ' (1 plank)' : 'Rebuild ' + (w.gate ? 'gate' : 'fence') + ' (1 plank)', x: w.x, z: w.z }); else if (w.gate) put(d, { kind: 'gate', id: n, label: s.open[n] ? 'Close gate' : 'Open gate', x: w.x, z: w.z }); }
    list.sort((a, b) => a[0] - b[0]); return list.length ? list[0][1] : null;
  }
  const blockedBy = (s, n) => { const w = WALLS[n], in_ = o => Math.abs(o.x - w.x) < w.hw + 0.36 && Math.abs(o.z - w.z) < w.hd + 0.36; return in_(s.p) || s.foes.some(f => !f.dead && in_(f)); };
  function act(s) {
    const o = option(s), p = s.p; if (!o || s.search) return null;
    const plank = () => { if (s.bag.plank > 0) { s.bag.plank--; return true; } if (M.inBase(p.x, p.z, 2) && s.store.plank > 0) { s.store.plank--; return true; } tell(s, 'You need a plank. Search sheds and log piles.', true); return false; };
    if (o.kind === 'search') { s.search = { id: o.id, t: 0, x: p.x, z: p.z }; say(s, 'rummage'); }
    else if (o.kind === 'gate') { if (s.open[o.id] && blockedBy(s, o.id)) tell(s, 'Something is in the way.'); else { s.open[o.id] = !s.open[o.id]; s.fieldT = 0; say(s, 'gate'); } }
    else if (o.kind === 'fix') { if (s.walls[o.id] <= 0 && blockedBy(s, o.id)) tell(s, 'Something is in the way.'); else if (plank()) { const max = WALLS[o.id].gate ? 160 : 100; if (s.walls[o.id] <= 0) s.open[o.id] = false; s.walls[o.id] = Math.min(max, s.walls[o.id] + 50); s.cool = 0.4; noise(s, p.x, p.z, 9); say(s, 'fix', { x: o.x, z: o.z }); } }
    else if (o.kind === 'fixTower') { if (plank()) { s.tower = Math.min(400, s.tower + 100); say(s, 'fix', { x: o.x, z: o.z }); } }
    else if (o.kind === 'up') { p.up = true; p.x = TOWER.x; p.z = TOWER.z; say(s, 'climb'); }
    else if (o.kind === 'down') { p.up = false; p.x = TOWER.x - TOWER.half - 0.6; p.z = TOWER.z; bump(s, p, 0.35, true); say(s, 'climb'); }
    else if (o.kind === 'rain') { if (s.rain >= 1) { s.rain--; if (p.water < 60) { p.water = Math.min(100, p.water + 40); say(s, 'use', { item: 'water' }); } else { s.bag.water++; say(s, 'loot', { got: { water: 1 } }); } } else tell(s, 'It fills up slowly. Come back tomorrow.'); }
    else if (o.kind === 'stove') { if (s.stove <= 0 && plank()) { s.stove = 8; say(s, 'fire'); } }
    else if (o.kind === 'bed') { if (p.sleep > 80 && dark(s) < 0.5) tell(s, 'You are not tired yet.'); else if (s.foes.some(f => !f.dead && f.alert && hyp(f.x - p.x, f.z - p.z) < 25)) tell(s, 'You cannot sleep with the dead this close.', true); else { s.sleeping = true; say(s, 'sleep'); } }
    return o.kind;
  }
  function rouse(s, why) { s.sleeping = false; tell(s, why, true); say(s, 'wake'); }
  function finish(s) {
    const id = s.search.id, kind = id === 'drop' ? 'drop' : M.props[id].loot, got = {}; s.search = null;
    for (const [item, chance, a, b] of LOOT[kind]) if (rnd(s) < chance) got[item] = a + Math.floor(rnd(s) * (b - a + 1));
    for (const k in got) s.bag[k] = (s.bag[k] || 0) + got[k]; if (id === 'drop') s.drop = null; else s.searched[id] = s.day * 24 + s.hour + 40 + rnd(s) * 30; say(s, 'loot', { got });
  }
  function move(s, item, n, toStore) { if (!ITEMS[item]) return; const a = toStore ? s.bag : s.store, b = toStore ? s.store : s.bag, k = Math.min(n, a[item] || 0); a[item] -= k; b[item] = (b[item] || 0) + k; }
  function drop(s, item, n) { s.bag[item] = Math.max(0, (s.bag[item] || 0) - n); }

  // ---------- one small step of time ----------
  function step(s, input, dt) {
    if (s.over) return; const p = s.p, slow = s.sleeping ? 0.35 : 1, hours = HOURS * dt; dt = Math.min(dt, 0.1);
    s.cool = Math.max(0, s.cool - dt); s.shoveT = Math.max(0, s.shoveT - dt); s.stove = Math.max(0, s.stove - hours); s.rain = Math.min(6, s.rain + hours / 5);
    if (s.load > 0) { s.load -= dt; if (s.load <= 0) { const g = GUNS[s.gun], n = Math.min(g.mag - s.mags[s.gun], s.bag[g.ammo]); s.mags[s.gun] += n; s.bag[g.ammo] -= n; s.load = 0; say(s, 'loaded'); } }
    // body
    const w = kg(s), heavy = w > KG, stove = M.props.find(q => q.use === 'stove'), cosy = s.sleeping || (s.stove > 0 && hyp(p.x - stove.x, p.z - stove.z) < 7), cold = temp(s) < 9 && !cosy;
    p.food = Math.max(0, p.food - hours * 2.6 * slow * (cold ? 1.3 : 1)); p.water = Math.max(0, p.water - hours * 3.4 * slow); p.sleep = clamp(p.sleep + (s.sleeping ? hours * 13 : -hours * 3.6), 0, 100); p.warm = clamp(p.warm + (cold ? -hours * 9 : hours * 40), 0, 100);
    const loss = (p.food <= 0 ? 0.35 : 0) + (p.water <= 0 ? 0.6 : 0) + (p.warm <= 0 ? 0.3 : 0) + (p.bleed > 0 ? 0.45 : 0); p.bleed = Math.max(0, p.bleed - dt);
    if (loss) { p.hp -= loss * dt; if (p.hp <= 0) { die(s, p.bleed > 0 ? 'You bled out.' : p.water <= 0 ? 'You died of thirst.' : p.food <= 0 ? 'You starved.' : 'You froze.'); return; } } else if (p.food > 30 && p.water > 30) p.hp = Math.min(100, p.hp + dt * (s.sleeping ? 0.5 : 0.22));
    // moving
    let mx = input.mx || 0, mz = input.mz || 0; const m = Math.min(1, hyp(mx, mz)); p.sneak = !!input.sneak && !p.up; p.moving = 0; const ox = p.x, oz = p.z;
    if (s.sleeping && (m > 0.3 || input.fire)) s.sleeping = false;
    if (m > 0.12 && !p.up && !s.sleeping) {
      if (s.search && m > 0.4) s.search = null; mx /= hyp(input.mx, input.mz); mz /= hyp(input.mx, input.mz); const run = input.run && !p.sneak && p.breath > 1 && !heavy && !s.winded;
      let v = p.sneak ? 1.7 : run ? 5.3 : 3.4 * Math.max(0.45, m); if (heavy) v *= w > KG * 1.6 ? 0.45 : 0.72; if (p.sleep < 15) v *= 0.82; if (p.hp < 25) v *= 0.85; if (s.shoveT > 0.2) v *= 0.3; if (s.load > 0) v *= 0.75;
      if (!s.search) { p.x += mx * v * dt; p.z += mz * v * dt; p.moving = v; if (!input.fire && !input.aim) turn(p, Math.atan2(mx, mz), dt * 12); } if (run) { p.breath = Math.max(0, p.breath - dt * 11); if (p.breath <= 1) s.winded = 1; }
      s.idle += v * dt; if (s.idle > (run ? 2.1 : 1.5)) { s.idle = 0; say(s, 'step', { run, sneak: p.sneak }); }
    }
    if (p.moving < 4.5) { p.breath = Math.min(100, p.breath + dt * (p.moving ? 7 : 13) * (p.sleep < 15 ? 0.6 : 1)); if (p.breath > 25) s.winded = 0; }
    if (!p.up) { bump(s, p, 0.35, true); bump(s, p, 0.35, true); if (p.moving && hyp(p.x - ox, p.z - oz) < 0.2 * p.moving * dt) p.moving = 0.3; }
    // hands
    s.target = aimAt(s); if (input.aim) turn(p, Math.atan2(input.aim.x, input.aim.z), dt * 25); else if (input.fire && s.target) p.dir = Math.atan2(s.target.x - p.x, s.target.z - p.z);
    if (input.fire && !s.sleeping && (GUNS[s.gun].auto || !s.held)) fire(s); s.held = input.fire ? 1 : 0;
    if (s.search) { s.search.t += dt; if (s.search.t >= SEARCH) finish(s); }
    foes(s, dt); if (s.over) return;
    // clock
    const before = s.hour; s.hour += hours; if (s.hour >= 24) { s.hour -= 24; s.day++; s.waves = 0; say(s, 'day', { day: s.day }); }
    const passed = h => before < h && s.hour >= h;
    if (passed(20)) { s.horde = s.waves = hordeSize(s.day); tell(s, 'Night is coming. Shut the gates.', true); say(s, 'horde'); }
    if (s.horde > 0 && (s.hour > 21 || s.hour < 4)) { s.spawnT -= dt; if (s.spawnT <= 0) { s.spawnT = 24; const side = Math.floor(rnd(s) * 4); for (let i = 0, n = Math.ceil(s.waves / 4); i < n && s.horde > 0 && s.foes.filter(f => !f.dead).length < 44; i++) if (spawn(s, kindFor(s), 26, true, side)) s.horde--; } }
    if (passed(5.5)) { s.horde = 0; for (const f of s.foes) { f.hunt = false; f.alert = Math.min(f.alert, 6); } tell(s, 'Dawn. You made it through the night.'); say(s, 'dawn'); }
    if (passed(9) && s.day % 3 === 2) { const [x, z] = M.DROPS[Math.floor(rnd(s) * M.DROPS.length)], q = [[0, 0], [2, 0], [0, 2], [-2, 0], [0, -2], [3, 3]].find(([a, b]) => free(x + a, z + b)) || [0, 0]; s.drop = { x: x + q[0], z: z + q[1] }; tell(s, 'A supply drop has landed. Check your map.'); say(s, 'drop'); }
    if (passed(8 + ((s.day * 5) % 9)) || passed(6.2)) { const alive = s.foes.filter(f => !f.dead).length; for (let i = alive; i < Math.min(20, 8 + s.day); i++) spawn(s, kindFor(s), 30); }
    if (s.sleeping && p.sleep >= 100 && dark(s) < 0.6) { s.sleeping = false; tell(s, 'You feel rested.'); say(s, 'wake'); }
  }
  function turn(o, a, max) { const d = ((a - o.dir + Math.PI * 3) % TAU) - Math.PI; o.dir += clamp(d, -max, max); if (o.dir > Math.PI) o.dir -= TAU; if (o.dir < -Math.PI) o.dir += TAU; }
  function moods(s) {
    const p = s.p, l = [], add = (id, text, bad, tip) => l.push({ id, text, bad, tip });
    if (p.bleed > 0) add('blood', 'Bleeding', 1, 'You lose health until it stops. Use a medkit.'); if (p.hp < 35) add('hurt', 'Badly hurt', 1, 'Use a medkit, or eat, drink and rest to heal slowly.');
    if (p.water < 25) add('water', p.water <= 0 ? 'Dying of thirst' : 'Thirsty', p.water < 8, 'Drink. The rain barrel by the north fence fills slowly.'); if (p.food < 25) add('food', p.food <= 0 ? 'Starving' : 'Hungry', p.food < 8, 'Eat. Houses usually have cans.');
    if (p.sleep < 30) add('sleep', p.sleep < 15 ? 'Very tired' : 'Tired', p.sleep < 15, 'Sleep in the tent by the pond. Very tired people are slow.'); if (kg(s) > KG) add('load', 'Heavy load', 0, 'You carry over ' + KG + ' kg and cannot run. Put things in storage.');
    if (p.warm < 45) add('cold', 'Cold', p.warm < 15, 'Light the stove by the west fence, or sleep in the tent.'); return l;
  }
  const S = { ITEMS, GUNS, FOES, WALLS, KG, SEARCH, LOOT, create, step, act, option, reload, shove, cycle, use, move, drop, save, load, moods, dark, temp, kg, hordeSize, shut, emptied, spawn, noise, field, downhill, free, idx, doorOf };
  if (typeof module === 'object') module.exports = S; else root.Sim = S;
})(this);
