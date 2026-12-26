// Every rule of Command mode. No graphics here, so it can run and be tested on its own.
(function (root) {
  'use strict';
  const M = typeof module === 'object' ? require('./cmd-map.js') : root.CMap, Heavy = typeof module === 'object' ? require('./cmd-heavy.js') : root.CHeavy, X = {}, Talk = typeof module === 'object' ? require('./cmd-talk.js') : root.CTalk, H = Heavy(X), P = Talk(X), Voice = typeof module === 'object' ? require('./cmd-voice.js') : root.CVoice, V = Voice(X), Ride = typeof module === 'object' ? require('./cmd-ride.js') : root.CRide, R = Ride(X), Wounds = typeof module === 'object' ? require('./cmd-wounds.js') : root.CWounds, W = Wounds(X), Call = typeof module === 'object' ? require('./cmd-call.js') : root.CCall, K = Call(X); // X: what the heavy rules need from here, filled in at the end
  const { SIZE, N, cell, cx, cz, HQ, BAY, DEPOT, CAMP, FLAGS, AREA } = M, VERSION = 1, CAP = 110, MAXSQUADS = 10, MAXCARS = 4, MAXTRUCKS = 4, LOAD = 32, MAXRAID = 8, STRENGTH = 220;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), hyp = Math.hypot;

  const ROLES = {
    rifle: { name: 'Rifle squad', short: 'Rifles', n: 5, cost: 110, time: 12, ammo: 450, gun: 'rifle', note: 'Good at everything' },
    mg: { name: 'Machine gun team', short: 'Gun team', n: 3, cost: 150, time: 16, ammo: 800, gun: 'carbine', need: 'barracks', note: 'Must stand still to fire' },
    eng: { name: 'Engineers', short: 'Engineers', n: 3, cost: 90, time: 10, ammo: 180, gun: 'carbine', note: 'Build and repair' },
    rocket: { name: 'Rocket team', short: 'Rockets', n: 2, cost: 140, time: 14, ammo: 240, gun: 'carbine', need: 'barracks', note: 'Rockets for tanks, helicopters and buildings' },
    med: { name: 'Medics', short: 'Medics', n: 2, cost: 80, time: 10, ammo: 90, gun: 'carbine', need: 'medic', note: 'Heal soldiers near them' },
    jeep: { name: 'Jeep', short: 'Jeep', n: 1, crew: 2, cost: 150, time: 16, ammo: 400, car: 'jeep', need: 'barracks', note: 'Fast. Carries 5 soldiers' },
    tank: { name: 'Tank', short: 'Tank', n: 1, crew: 3, cost: 320, time: 34, ammo: 300, car: 'tank', need: 'factory', note: 'Breaks walls and houses. Carries 5' },
    heli: { name: 'Helicopter', short: 'Helicopter', n: 1, crew: 2, cost: 360, time: 40, ammo: 320, car: 'heli', need: 'pad', note: 'Fast. Carries 5 soldiers' },
  };
  const GUNS = { rifle: { dmg: 20, every: 0.7, range: 25, acc: 0.72 }, carbine: { dmg: 15, every: 0.75, range: 20, acc: 0.72 }, mg: { dmg: 14, every: 0.14, range: 30, acc: 0.46 }, nest: { dmg: 14, every: 0.15, range: 29, acc: 0.46 }, tower: { dmg: 22, every: 0.8, range: 38, acc: 0.85 }, raid: { dmg: 18, every: 0.8, range: 25, acc: 0.7 }, rmg: { dmg: 12, every: 0.15, range: 29, acc: 0.44 }, coax: { dmg: 11, every: 0.24, range: 22, acc: 0.32 }, chin: { dmg: 11, every: 0.16, range: 25, acc: 0.34 } };
  const RAIDERS = { rifles: { name: 'Raiders', n: 5, cost: 100 }, guns: { name: 'Raider gun team', n: 3, cost: 130 }, rockets: { name: 'Raider rocket team', n: 3, cost: 130 }, tank: { name: 'Raider tank', n: 1, cost: 260, car: 'tank' }, heli: { name: 'Raider helicopter', n: 1, cost: 280, car: 'heli' } }, LEVELS = [{ name: 'Easy', pay: 50, motor: 7, mine: 120 }, { name: 'Normal', pay: 72, motor: 12, mine: 98 }, { name: 'Hard', pay: 120, motor: 20, mine: 65 }], levelOf = s => LEVELS[s.army.level] || LEVELS[1]; // supply a minute: theirs, for their vehicles, and yours without trucks // PAY: the raiders' supply each minute, before flags
  const FOES = { walker: { hp: 85, speed: 1.6, dmg: 12 }, runner: { hp: 60, speed: 4.1, dmg: 10 }, spitter: { hp: 70, speed: 1.5, dmg: 20 }, brute: { hp: 650, speed: 1.35, dmg: 45 } };
  // w and h in metres. work: seconds for one engineer. block: nobody walks through it.
  const BUILDS = {
    hq: { name: 'HQ', w: 5, h: 5, hp: 1600, block: 1 }, tower: { name: 'Watchtower', w: 3, h: 3, hp: 450, block: 1, gun: 'tower' }, fence: { name: 'Fence', w: 2, h: 1, hp: 170, block: 1, wall: 1 },
    barracks: { name: 'Barracks', w: 6, h: 4, hp: 700, block: 1, cost: 170, work: 42, note: 'Trains twice as fast. Unlocks gun teams.' },
    medic: { name: 'Medic tent', w: 4, h: 4, hp: 350, block: 1, cost: 120, work: 30, note: 'Wounded walk here to heal. Unlocks medics.' },
    outpost: { name: 'Outpost', w: 3, h: 3, hp: 450, block: 1, cost: 100, work: 27, note: 'Refills ammunition nearby.' },
    nest: { name: 'Gun nest', w: 2, h: 2, hp: 300, block: 1, cost: 110, men: 1, work: 21, gun: 'nest', ammo: 400, note: 'Fires by itself. Needs an HQ or outpost close by for ammunition.' },
    factory: { name: 'Factory', w: 6, h: 5, hp: 800, block: 1, cost: 220, work: 48, need: 'barracks', note: 'Builds tanks and mends vehicles beside it.' },
    pad: { name: 'Helipad', w: 5, h: 5, hp: 400, block: 1, cost: 180, work: 36, need: 'factory', note: 'Builds, mends and rearms helicopters.' },
    mine: { name: 'Mines', w: 1, h: 1, hp: 30, wall: 1, cost: 14, work: 4, line: 1, note: 'Blow up under the enemy. Your own side is safe.' },
    sand: { name: 'Sandbags', w: 1, h: 1, hp: 140, block: 1, wall: 1, cost: 5, work: 3, line: 1, note: 'Cover. Soldiers climb over, the dead cannot.' },
    wire: { name: 'Wire', w: 1, h: 1, hp: 90, wall: 1, cost: 3, work: 2, line: 1, note: 'Slows and cuts them. Trucks and soldiers pass.' },
    trench: { name: 'Trench', w: 1, h: 1, hp: 200, wall: 1, cost: 0, work: 5, line: 1, note: 'Free, slow to dig. The best cover.' },
  };
  Object.assign(BUILDS, { camp: { name: 'Raider camp', w: 5, h: 5, hp: 1500, block: 1 } });
  const TRUCK = { cost: 100, hp: 240, speed: 8 };

  // ---------- small things ----------
  const rnd = s => { s.r = (s.r + 0x6d2b79f5) | 0; let t = Math.imul(s.r ^ (s.r >>> 15), 1 | s.r); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const say = (s, text, bad, at) => s.events.push({ type: 'say', text, bad: !!bad, at }), ev = (s, type, o) => s.events.push(Object.assign({ type }, o));
  const hour = s => (9 + s.t / 60) % 24, dark = s => { const h = hour(s); return clamp(h > 12 ? (h - 19) / 2 : (6.5 - h) / 1.5, 0, 1); };
  const squad = (s, id) => s.squads.find(q => q.id === id), men = (s, q) => s.men_.filter(u => u.sq === q.id && !u.dead), fit = (s, q) => men(s, q).filter(u => !u.hurt);
  function middle(s, q) { let l = fit(s, q); if (!l.length) l = men(s, q); if (!l.length) return { x: q.x, z: q.z }; const o = { x: 0, z: 0 }; for (const u of l) { o.x += u.x / l.length; o.z += u.z / l.length; } return o; }
  const done = (s, type) => s.builds.some(b => b.type === type && b.done >= 1), byId = (s, id) => s.builds.find(b => b.id === id);
  const gap = (b, u) => hyp(Math.max(0, Math.abs(u.x - b.x) - b.w / 2), Math.max(0, Math.abs(u.z - b.z) - b.h / 2)); // from a person to a building's edge
  const cellsOf = b => { const out = [], x0 = Math.round(b.x - b.w / 2), z0 = Math.round(b.z - b.h / 2); for (let j = 0; j < b.h; j++) for (let i = 0; i < b.w; i++) out.push(cell(x0 + i + 0.5, z0 + j + 0.5)); return out; };

  // ---------- the ground as a grid ----------
  const grids = new WeakMap(); // worked out from the state, never saved
  function G(s) { let g = grids.get(s); if (!g) { g = { ver: 1, made: 0, at: new Map(), ex: {}, fields: new Map(), wait: 0 }; grids.set(s, g); } if (g.made !== g.ver) remake(s, g); return g; }
  const touch = s => { const g = grids.get(s); if (g) g.ver++; };
  function remake(s, g) {
    g.made = g.ver; g.at = new Map(); const man = new Int16Array(N), foe = new Int16Array(N), shut = new Uint8Array(N), hard = new Uint8Array(N), ruin = H.ruins(s); g.tall = M.tall;
    if (ruin.size) { g.tall = M.tall.slice(); for (const c of ruin) g.tall[c] = 0; }
    for (let c = 0; c < N; c++) if (ruin.has(c)) { man[c] = 3; foe[c] = 6; shut[c] = hard[c] = 1; } else if (M.solid[c]) { hard[c] = 1; man[c] = foe[c] = -1; shut[c] = 1; }
    for (const b of s.builds) { if (b.done < 1) continue; const t = BUILDS[b.type]; for (const c of cellsOf(b)) { g.at.set(c, b); if (b.type === 'sand') { man[c] = 40; shut[c] = 1; } else if (b.type === 'wire') { man[c] = 25; foe[c] = 12; } else if (b.type === 'trench') { man[c] = 2; foe[c] = 8; } else if (b.type !== 'mine') { man[c] = -1; shut[c] = hard[c] = 1; } if (t.block) foe[c] = 20 + Math.min(400, b.hp * 0.55) | 0; } }
    const tank = truckGrid(hard); for (let c = 0; c < N; c++) if (tank[c] > 0) tank[c] = 0; for (const [c, b] of g.at) if (tank[c] >= 0 && (b.type === 'sand' || b.type === 'wire')) tank[c] = b.foe ? 10 : 60; g.ex = { man, foe, tank, truck: truckGrid(shut) };
  }
  function truckGrid(shut) { const t = new Int16Array(N).fill(-1); for (let z = 1; z < SIZE - 1; z++) for (let x = 1; x < SIZE - 1; x++) { const c = z * SIZE + x; if (!(shut[c] | shut[c - 1] | shut[c + 1] | shut[c - SIZE] | shut[c + SIZE] | shut[c - SIZE - 1] | shut[c - SIZE + 1] | shut[c + SIZE - 1] | shut[c + SIZE + 1])) t[c] = M.road[c] ? 0 : 18; } return t; }
  // Distance from every cell to the nearest source, so a whole crowd can share one answer.
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], FAR = 1e9, B = 1024, buckets = Array.from({ length: B }, () => []);
  function spread(ex, src) {
    const d = new Int32Array(N).fill(FAR); let left = 0; for (const [c, v] of src) if (v < d[c]) { d[c] = v; buckets[v % B].push(c); left++; }
    for (let v = 0; left > 0; v++) { const q = buckets[v % B]; for (let i = 0; i < q.length; i++) { const c = q[i]; left--; if (d[c] !== v) continue; const x = c % SIZE, z = (c / SIZE) | 0; for (let k = 0; k < 8; k++) { const nx = x + DIRS[k][0], nz = z + DIRS[k][1]; if (nx < 0 || nz < 0 || nx >= SIZE || nz >= SIZE) continue; const n = nz * SIZE + nx; if (ex[n] < 0) continue; if (k > 3 && (ex[z * SIZE + nx] !== 0 || ex[nz * SIZE + x] !== 0)) continue; const w = v + (k > 3 ? 14 : 10) + ex[n]; if (w < d[n]) { d[n] = w; buckets[w % B].push(n); left++; } } } q.length = 0; }
    return d;
  }
  // now: an order must be right at once. Otherwise at most one old answer is refreshed each step.
  function field(s, key, kind, src, now) { const g = G(s); let f = g.fields.get(key); if (f && f.ver !== g.ver && !now && g.wait) return f.d; if (!f || f.ver !== g.ver) { f = { ver: g.ver, d: spread(g.ex[kind], src()) }; g.wait = 1; g.fields.delete(key); g.fields.set(key, f); if (g.fields.size > 40) g.fields.delete(g.fields.keys().next().value); } return f.d; }
  const toPoint = (s, kind, c, now) => field(s, kind + c, kind, () => [[c, 0]], now), home = s => toPoint(s, 'man', cell(BAY.x, BAY.z), true);
  function clear(ex, a, x, z, max) { const n = Math.ceil(hyp(x - a.x, z - a.z) * 2), c0 = cell(a.x, a.z); for (let i = 1; i <= n; i++) { const c = cell(a.x + (x - a.x) * i / n, a.z + (z - a.z) * i / n); if (c !== c0 && (ex[c] < 0 || ex[c] > max)) return false; } return true; }
  // Houses block a shot, except the one the shooter or the target is in, and lower ones when either is upstairs. Helicopters see and are seen over everything.
  function sight(s, a, b) { if (s.smokes && s.smokes.length && W.hidden(s, a, b)) return false; if (a.car === 'heli' || b.car === 'heli' || a.fly || b.fly) return true; const T = G(s).tall, top = Math.max(a.in && a.fl || 0, b.in && b.fl || 0), n = Math.ceil(dist(a, b)); for (let i = 1; i < n; i++) { const c = cell(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n); if (T[c] && !(top && M.homeAt[c] && M.homes[M.homeAt[c] - 1].floors <= top) && !(a.in && M.homeAt[c] === a.in) && !(b.in && M.homeAt[c] === b.in)) return false; } return true; }
  // The furthest point down the slope that can be walked to in a straight line.
  function downhill(d, ex, u, block) {
    let c = cell(u.x, u.z), out = null, hit = null; for (let i = 0; i < 6; i++) { const x = c % SIZE, z = (c / SIZE) | 0; let best = -1, low = d[c]; for (let k = 0; k < 8; k++) { const nx = x + DIRS[k][0], nz = z + DIRS[k][1]; if (nx < 0 || nz < 0 || nx >= SIZE || nz >= SIZE) continue; const n = nz * SIZE + nx; if (d[n] >= low || ex[n] < 0) continue; if (k > 3 && (ex[z * SIZE + nx] !== 0 || ex[nz * SIZE + x] !== 0)) continue; low = d[n]; best = n; } if (best < 0) break; const b = block && block.get(best); if (b && BUILDS[b.type].block) { if (!out) hit = b; break; } if (out && !clear(ex, u, cx(best), cz(best), 4)) break; out = { x: cx(best), z: cz(best) }; c = best; }
    return { to: out, hit };
  }
  const RINGS = (() => { const l = []; for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) l.push([i, j, hyp(i, j)]); return l.sort((a, b) => a[2] - b[2]); })();
  function snap(s, x, z, ok) { x = clamp(x, -87, 87); z = clamp(z, -87, 87); const ex = G(s).ex.man, d = home(s); for (const [i, j] of RINGS) { const px = x + i, pz = z + j; if (Math.abs(px) > 88 || Math.abs(pz) > 88) continue; const c = cell(px, pz); if (ex[c] >= 0 && ex[c] < 5 && d[c] < FAR && (!ok || ok(c))) return { x: cx(c), z: cz(c) }; } return null; }

  // ---------- starting, saving ----------
  function create(seed, mode, level) {
    const s = { v: VERSION, r: seed | 0, t: 0, supply: 320, men: 12, wave: 0, next: 150, side: 0, sides: [0], queue: [], squads: [], men_: [], foes: [], builds: [], trucks: [], flags: FLAGS.map(() => ({ own: 0, p: 0 })), train: [], spits: [], kills: 0, lost: 0, over: false, id: 1, events: [], trained: 0, army: null, won: false, houses: M.homes.map(h => ({ hp: h.hp })), shells: [], talk: P.fresh(), voice: V.fresh() };
    const put = (type, x, z, rot) => { const b = blue(s, type, x, z, rot); b.done = 1; b.hp = b.max; s.builds.push(b); return b; }; put('hq', HQ.x, HQ.z); put('tower', M.TOWER.x, M.TOWER.z);
    const y = M.BASE, wall = (from, to, make) => { for (let v = from; v < to;) { const n = Math.min(2, to - v); make(v + n / 2, n); v += n; } }, piece = (x, z, n, rot) => { const b = put('fence', x, z); b.x = x; b.z = z; b.w = rot ? 1 : n; b.h = rot ? n : 1; b.rot = rot ? 1 : 0; };
    for (const z of [y.z0, y.z1]) { wall(y.x0 - 0.5, 2, (v, n) => piece(v, z, n)); wall(8, y.x1 + 0.5, (v, n) => piece(v, z, n)); } for (const x of [y.x0, y.x1]) wall(y.z0 + 0.5, y.z1 - 0.5, (v, n) => piece(x, v, n, 1));
    s.trucks.push(truck(s, 0), truck(s, 0.5)); for (const [role, x, z] of [['rifle', 4.5, -14], ['rifle', 5, 14], ['eng', 5.5, 0]]) muster(s, role, x, z); if (mode === 'army') enlist(s, put, level); else pickSides(s); return s;
  }
  function blue(s, type, x, z, rot) { const t = BUILDS[type], w = rot ? t.h : t.w, h = rot ? t.w : t.h; return { id: s.id++, type, x: Math.round(x - w / 2) + w / 2, z: Math.round(z - h / 2) + h / 2, w, h, rot: rot ? 1 : 0, hp: 1, max: t.hp, done: 0, cool: 0, ammo: t.ammo || 0 }; }
  const truck = (s, at) => ({ id: s.id++, x: DEPOT.x + at * 60, z: DEPOT.z, dir: Math.PI / 2, hp: TRUCK.hp, load: 1, st: 'go', wait: 0, v: 0 });
  function soldier(s, q, x, z) { const u = { id: s.id++, sq: q.id, x, z, hp: 100, dir: 0, cool: rnd(s), look: rnd(s) * 0.4, still: 0, hurt: false, dead: 0, v: 0, face: Math.floor(rnd(s) * 1000) }; s.men_.push(u); return u; }
  function muster(s, role, x, z) { let n = 1; while (s.squads.some(q => q.n === n)) n++; const t = ROLES[role], q = { id: s.id++, n, role, ammo: t.ammo, x, z, to: null, hold: false, focus: 0, job: 0, back: null, warned: 0 }; s.squads.push(q); if (t.car) { const u = soldier(s, q, x, z); H.outfit(s, u, t.car, x, z); place(s, q, u.x, u.z); return q; } for (let i = 0; i < t.n; i++) { const a = i / t.n * 6.28, p = snap(s, x + Math.cos(a) * 1.5, z + Math.sin(a) * 1.5) || { x, z }; soldier(s, q, p.x, p.z); } place(s, q, x, z); return q; }
  function save(s) { return JSON.stringify(Object.assign({}, s, { events: [] })); }
  function load(text) { try { const s = JSON.parse(text); if (!s || s.v !== VERSION || s.over || !Array.isArray(s.men_) || !Array.isArray(s.builds) || !s.builds.some(b => b.type === 'hq') || !isFinite(s.supply)) return null; s.events = []; s.army = s.army || null; s.houses = s.houses || M.homes.map(h => ({ hp: h.hp })); s.shells = s.shells || []; s.talk = s.talk || P.fresh(); s.voice = s.voice || V.fresh(); G(s); return s; } catch (e) { return null; } }

  // ---------- orders ----------
  const SIDE = [{ name: 'north', x: 0, z: -1 }, { name: 'east', x: 1, z: 0 }, { name: 'south', x: 0, z: 1 }, { name: 'west', x: -1, z: 0 }];
  function threat(s, x, z) { let b = null, m = 45; for (const f of s.foes) { if (f.dead) continue; const d = hyp(f.x - x, f.z - z); if (d < m) { m = d; b = f; } } if (b && m > 1) return { x: (b.x - x) / m, z: (b.z - z) / m }; let dx = x - BAY.x, dz = z - BAY.z; const d = hyp(dx, dz); if (d < 6) { const k = SIDE[s.sides[0]]; return { x: k.x, z: k.z }; } return { x: dx / d, z: dz / d }; }
  // Everyone gets a spot near the goal, behind something if there is anything to be behind.
  function place(s, q, x, z) {
    if (ROLES[q.role].car) { const p = H.spot(s, ROLES[q.role].car, x, z); if (!p) return false; q.to = p; for (const u of men(s, q)) { u.to = { x: p.x, z: p.z }; u.path = null; } return true; } const to = snap(s, x, z); if (!to) return false; q.to = to; const t = threat(s, to.x, to.z), used = s.men_.filter(u => !u.dead && u.sq !== q.id && u.to).map(u => u.to); seat(s, fit(s, q), to, t, used); return true;
  }
  function seat(s, l, to, t, used) {
    const ex = G(s).ex.man, spots = [];
    for (const [i, j, r] of RINGS) { if (r > 4.2) break; const px = to.x + i, pz = to.z + j, c = cell(px, pz); if (ex[c] < 0 || ex[c] > 4 || !clear(ex, to, px, pz, 4)) continue; const k = cover(s, px, pz, t); spots.push({ x: px, z: pz, k, v: r - k * 4.6 + ((i + j) & 1) * 0.4 }); }
    spots.sort((a, b) => a.v - b.v); const mine = []; l.sort((a, b) => a.id - b.id); for (const u of l) { const p = spots.find(p => !mine.some(m => hyp(m.x - p.x, m.z - p.z) < 1.3) && !used.some(m => hyp(m.x - p.x, m.z - p.z) < 1)) || to; mine.push(p); u.to = { x: p.x, z: p.z }; u.face2 = Math.atan2(t.x, t.z); }
  }
  // 0 none, 1 behind something low, 1.4 in a trench
  function cover(s, x, z, t) { const g = G(s), b = g.at.get(cell(x, z)); if (b && b.type === 'trench') return 1.4; for (const a of [0, 0.7, -0.7]) { const dx = t.x * Math.cos(a) - t.z * Math.sin(a), dz = t.x * Math.sin(a) + t.z * Math.cos(a), c = cell(x + dx * 1.15, z + dz * 1.15), k = g.at.get(c); if (M.low[c] || (k && (k.type === 'sand' || k.type === 'fence' || k.type === 'nest'))) return 1; } return 0; }
  function order(s, ids, x, z) { const all = ids.map(id => squad(s, id)).filter(Boolean); if (!all.length) return null; const l = R.orders(s, all, x, z); if (!l.length) return { x, z }; { const u = men(s, l[0]).find(u => !u.hurt); if (u) V.call(s, 'move', u); } const t = threat(s, x, z), px = -t.z, pz = t.x, at = l.map(q => ({ q, m: middle(s, q) })).sort((a, b) => (a.m.x - b.m.x) * px + (a.m.z - b.m.z) * pz); let first = null; at.forEach(({ q }, i) => { const o = (i - (at.length - 1) / 2) * 6; q.focus = 0; q.job = 0; q.back = null; q.house = 0; q.hold = true; if (place(s, q, x + px * o, z + pz * o) || place(s, q, x, z)) first = first || q.to; }); return first; }
  const truce = s => s.army && s.talk.truce > 0;
  function focus(s, ids, foe) { if (truce(s)) P.broken(s); for (const id of ids) { const q = squad(s, id); if (q) q.focus = foe; } }
  const depots = s => s.builds.filter(b => b.done >= 1 && (b.type === 'hq' || b.type === 'outpost'));
  const nearest = (l, p) => l.reduce((a, b) => !a || dist(b, p) < dist(a, p) ? b : a, null);
  const depotsFor = (s, q) => { const l = ROLES[q.role].car === 'heli' ? s.builds.filter(b => b.type === 'pad' && b.done >= 1) : []; return l.length ? l : depots(s); };
  function rearm(s, ids) { for (const id of ids) { const q = squad(s, id); if (!q || q.ride) continue; const m = middle(s, q), d = nearest(depotsFor(s, q), m), back = q.to && dist(q.to, m) > 5 ? q.to : m; if (!d) continue; if (gap(d, m) < 9) continue; order(s, [id], d.x + (d.type === 'hq' ? 6 : 0), d.z + (d.type === 'outpost' ? 4 : 0)); q.back = { x: back.x, z: back.z }; } }
  function halt(s, ids) { for (const id of ids) { const q = squad(s, id); if (q && !q.ride) { if (q.house && !men(s, q).some(u => !u.in)) continue; const m = middle(s, q); order(s, [id], m.x, m.z); } } }
  const missing = (s, q) => ROLES[q.role].n - men(s, q).length;
  function reinforce(s, ids) { let n = 0, why = ''; for (const id of ids) { const q = squad(s, id); if (!q) continue; while (missing(s, q) > 0) { if (s.men < 1) { why = 'No men left. Hold flags to get more.'; break; } if (s.supply < 12) { why = 'Not enough supply.'; break; } s.men--; s.supply -= 12; const d = nearest(depots(s), middle(s, q)), p = snap(s, d.x + (d.type === 'hq' ? 5 : 3), d.z); const u = soldier(s, q, p.x, p.z); n++; if (q.to) { u.to = q.house ? { x: q.to.x, z: q.to.z } : { x: q.to.x + rnd(s) * 2 - 1, z: q.to.z + rnd(s) * 2 - 1 }; } } } return { n, why }; }

  // ---------- buying and building ----------
  function canTrain(s, role) { const t = ROLES[role]; if (t.need && !done(s, t.need)) return 'Needs a ' + BUILDS[t.need].name.toLowerCase(); const cars = l => l.filter(q => ROLES[q.role].car).length, n = cars(s.squads) + cars(s.train); if (t.car && n >= MAXCARS) return 'You have ' + MAXCARS + ' vehicles, the most you can lead'; if (!t.car && s.squads.length + s.train.length - n >= MAXSQUADS) return 'You have ' + MAXSQUADS + ' squads, the most you can lead'; if (s.supply < t.cost) return 'Not enough supply'; if (s.men < (t.crew || t.n)) return 'Not enough men. Hold flags to get more'; return ''; }
  function train(s, role) { const why = canTrain(s, role); if (why) return why; const t = ROLES[role]; s.supply -= t.cost; s.men -= t.crew || t.n; s.train.push({ role, left: t.time }); return ''; }
  function canTruck(s) { return s.trucks.length >= MAXTRUCKS ? 'You have ' + MAXTRUCKS + ' trucks, the most the road takes' : s.supply < TRUCK.cost ? 'Not enough supply' : ''; }
  function buyTruck(s) { const why = canTruck(s); if (why) return why; s.supply -= TRUCK.cost; s.trucks.push(truck(s, 0)); return ''; }
  function fits(s, b) {
    const g = G(s), cs = cellsOf(b), t = BUILDS[b.type]; if (Math.abs(b.x) > 84 || Math.abs(b.z) > 84) return 'Too close to the edge';
    const taken = new Set(); for (const o of s.builds) if (o.done < 1) for (const c of cellsOf(o)) taken.add(c); for (const c of cs) if (M.solid[c] || g.at.has(c) || taken.has(c)) return 'Something is in the way';
    if (s.flags.some((f, i) => gap(b, FLAGS[i]) < 1.5 && t.block)) return 'Too close to the flag'; return t.block && !roadOpen(s, cs) ? 'That would block the supply road' : '';
  }
  // Would trucks still get from the west road to the HQ, counting everything planned?
  function roadOpen(s, more) { const cs = new Set(more), shut = new Uint8Array(N); for (const b of s.builds) if (BUILDS[b.type].block) for (const c of cellsOf(b)) cs.add(c); for (let c = 0; c < N; c++) shut[c] = M.solid[c]; for (const c of cs) shut[c] = 1; const ex = truckGrid(shut), end = cell(DEPOT.x, DEPOT.z), start = cell(BAY.x, BAY.z); if (ex[start] < 0) return false; const seen = new Uint8Array(N), q = [start]; seen[start] = 1; while (q.length) { const c = q.pop(); if (c === end) return true; for (const n of [c + 1, c - 1, c + SIZE, c - SIZE]) if (n >= 0 && n < N && !seen[n] && ex[n] >= 0) { seen[n] = 1; q.push(n); } } return false; }
  function check(s, type, x, z, rot) { const t = BUILDS[type]; if (t.need && !done(s, t.need)) return 'Needs a ' + BUILDS[t.need].name.toLowerCase(); if (s.supply < t.cost) return 'Not enough supply'; if (t.men && s.men < t.men) return 'Needs one man'; const id = s.id, b = blue(s, type, x, z, rot); s.id = id; return fits(s, b); }
  function build(s, type, x, z, rot) { const why = check(s, type, x, z, rot); if (why) return why; const t = BUILDS[type]; s.supply -= t.cost; s.men -= t.men || 0; const b = blue(s, type, x, z, rot); s.builds.push(b); callEngineers(s, b); return ''; }
  function lineCells(x0, z0, x1, z1) { let x = Math.floor(x0), z = Math.floor(z0); const ex = Math.floor(x1), ez = Math.floor(z1), dx = Math.abs(ex - x), dz = Math.abs(ez - z), sx = ex > x ? 1 : -1, sz = ez > z ? 1 : -1, out = [[x + 0.5, z + 0.5]]; let i = 0, j = 0; while ((i < dx || j < dz) && out.length < 40) { if ((i + 0.5) * dz < (j + 0.5) * dx || j >= dz) { i++; x += sx; } else { j++; z += sz; } out.push([x + 0.5, z + 0.5]); } return out; }
  function buildLine(s, type, x0, z0, x1, z1) { let n = 0, why = ''; for (const [x, z] of lineCells(x0, z0, x1, z1)) { const w = check(s, type, x, z); if (w) { why = w; if (w === 'Not enough supply') break; continue; } const t = BUILDS[type]; s.supply -= t.cost; const b = blue(s, type, x, z); s.builds.push(b); n++; if (n === 1) callEngineers(s, b); } return { n, why }; }
  function callEngineers(s, b) { const l = s.squads.filter(q => q.role === 'eng'); if (!l.length) { say(s, 'You need engineers to build this.', true); return; } const q = nearest(l.map(q => Object.assign(middle(s, q), { q })), b).q; q.hold = false; }
  function scrap(s, id) { const b = byId(s, id); if (!b || b.foe || !BUILDS[b.type].cost && b.type !== 'trench' && b.type !== 'fence') return 0; const t = BUILDS[b.type], back = Math.floor((t.cost || 0) * (b.done < 1 ? 1 - b.done : 0.5)); s.supply += back; if (t.men) s.men += t.men; s.builds = s.builds.filter(o => o !== b); if (b.done >= 1) touch(s); return back; }
  function eject(s, b) { for (const u of s.men_.concat(s.foes, s.trucks)) if (!u.dead && !u.ride && u.car !== 'heli' && gap(b, u) === 0) { const p = snap(s, u.x, u.z); if (p) { u.x = p.x; u.z = p.z; } } for (const q of s.squads) if (q.to && ROLES[q.role].car !== 'heli' && gap(b, q.to) === 0) place(s, q, q.to.x, q.to.z); for (const u of s.men_) if (u.to && u.car !== 'heli' && gap(b, u.to) === 0) { const p = snap(s, u.to.x, u.to.z); if (p) u.to = p; } }

  // ---------- moving ----------
  function walk(s, u, to, speed, dt, kind) { // slides along anything it touches
    const dx = to.x - u.x, dz = to.z - u.z, d = hyp(dx, dz); u.v = 0; if (d < 0.05) return true; const g = G(s), ex = g.ex[kind], at = cell(u.x, u.z), b = g.at.get(at), k = b ? (kind === 'man' ? { sand: 0.35, wire: 0.4, trench: 0.8 }[b.type] : { wire: 0.32, trench: 0.55 }[b.type]) || 1 : 1, l = Math.min(d, speed * k * dt), mx = dx / d * l, mz = dz / d * l;
    const ok = (x, z) => { const c = cell(x, z); if (c === at) return true; if (ex[c] < 0) return ex[at] < 0; const o = g.at.get(c); return !(kind === 'foe' && o && BUILDS[o.type].block); }; let moved = 0; if (ok(u.x + mx, u.z)) { u.x += mx; moved += Math.abs(mx); } if (ok(u.x, u.z + mz)) { u.z += mz; moved += Math.abs(mz); }
    if (moved > l * 0.2) u.v = moved / dt; const a = Math.atan2(dx, dz); let e = a - u.dir; e = Math.atan2(Math.sin(e), Math.cos(e)); u.dir += clamp(e, -dt * 9, dt * 9); return d <= l + 0.05;
  }
  function travel(s, u, to, speed, dt, own) { // a soldier's way to a spot: straight if possible, else by the shared field
    if (u.in) return H.indoors(s, u, own || squad(s, u.sq), speed, dt); const g = G(s), ex = g.ex.man, d = dist(u, to); if (H.arrive(s, u, own || squad(s, u.sq))) return false; if (d < 0.15) { u.v = 0; return true; } if (d < 9 && clear(ex, u, to.x, to.z, 4)) return walk(s, u, to, speed, dt, 'man') && dist(u, to) < 0.2;
    const q = own || squad(s, u.sq), goal = !u.hurt && q && q.to && dist(q.to, to) < 9 ? q.to : to; if (!u.path || (u.path.t -= dt) <= 0 || dist(u, u.path.to) < 0.4) { const r = downhill(toPoint(s, 'man', cell(goal.x, goal.z)), ex, u).to; u.path = { t: 0.35, to: r || to }; } walk(s, u, u.path.to, speed, dt, 'man'); return false;
  }

  // ---------- fighting ----------
  function aim(s, u, range, q) { if (truce(s)) return 0; let best = null, m = range; if (q && q.focus) { const f = target(s, q.focus); if (!f) q.focus = 0; else if (dist(f, u) < range && sight(s, u, f)) return f.id; } for (const f of s.foes) { if (f.dead) continue; const d = hyp(f.x - u.x, f.z - u.z) + (f.car === 'tank' ? 14 : 0) - (f.kind === 'spitter' && dist(f, u) < range ? 3 : 0); if (d < m && sight(s, u, f)) { m = d; best = f; } } if (!best && s.army) for (const b of s.builds) if (b.foe && !BUILDS[b.type].wall) { const d = dist(b, u); if (d < m && sight(s, u, b)) { m = d; best = b; } } return best ? best.id : 0; }
  const target = (s, id) => s.foes.find(f => f.id === id && !f.dead) || (s.army && s.builds.find(b => b.id === id && b.foe)) || undefined;
  function shoot(s, u, f, gun, acc, who) { if (truce(s)) return; const g = GUNS[gun], d = dist(u, f), dx = (f.x - u.x) / (d || 1), dz = (f.z - u.z) / (d || 1), hit = rnd(s) < g.acc * acc * (f.in ? 0.26 - (f.fl || 0) * 0.04 : f.cov === undefined || !s.army ? 1 : f.cov ? 0.42 : 0.7) * (f.down > 0 || f.bleed > 0 ? 0.55 : 1) * (1 - d / g.range * 0.5); ev(s, 'shot', { x: u.x, z: u.z, dx, dz, at: hit ? d : d + rnd(s) * 4, hit, gun, who }); if (!hit) return; const dmg = g.dmg * (0.85 + rnd(s) * 0.3) * (f.car === 'tank' ? 0.04 : f.car ? 0.32 : 1); if (f.type) smash(s, f, dmg * 0.6); else if (f.load !== undefined) { f.hp -= dmg; ev(s, 'thud', { x: f.x, z: f.z }); } else if (f.kind) wound(s, f, dmg, dx, dz, gun === 'mg' || gun === 'nest' ? 0.25 : 0.1); else harm(s, f, dmg, dx, dz); }
  function wound(s, f, dmg, dx, dz, stun) { f.hp -= dmg; f.flinch = 0.12; if (f.kind === 'raider' && s.army) W.shot(s, f, dx, dz); if (f.kind !== 'brute' && !f.car) f.stun = Math.max(f.stun, stun); if (rnd(s) < 0.4) ev(s, 'hit', { x: f.x, z: f.z, dx, dz }); if (f.hp <= 0 && !f.dead) { f.dead = 0.001; f.fall = Math.atan2(dx, dz); s.kills++; if (s.army) s.army.left -= f.car ? 4 : 1; ev(s, f.car ? 'wreck' : 'kill', { x: f.x, z: f.z }); if (s.army && !f.car) V.near(s, 'down', 2, f, V.nameOf(f)); } }
  function harm(s, u, dmg, dx, dz, how) { // how: 'blast', 'crash', or shot
    if (u.dead) return; const b = G(s).at.get(cell(u.x, u.z)); if (b && b.type === 'trench' && !u.car) dmg *= 0.5; ev(s, u.car ? 'thud' : 'ouch', { x: u.x, z: u.z, dx: dx || 0, dz: dz || 0 }); if (u.bleed > 0) { u.bleed -= dmg * 0.25; if (u.bleed <= 0) die(s, u, dx, dz); return; }
    u.hp -= dmg; if (u.hp > 0) { if (!how) W.shot(s, u, dx, dz); } else if (!W.saved(s, u, how)) die(s, u, dx, dz);
  }
  function die(s, u, dx, dz) { u.hp = 0; if (dx || dz) u.fall = Math.atan2(dx, dz); u.bleed = 0;  u.dead = 0.001; s.lost++; if (s.army) s.army.mine -= u.car ? 4 : 1; ev(s, u.car ? 'wreck' : 'fallen', { x: u.x, z: u.z }); if (!u.car) V.near(s, 'lost', 1, u, V.nameOf(u)); const q = squad(s, u.sq); if (q && !men(s, q).length) { say(s, ROLES[q.role].name + ' ' + q.n + (u.car ? ' is destroyed.' : ' is gone.'), true, { x: u.x, z: u.z }); s.squads = s.squads.filter(o => o !== q); } }
  function finish(s, won) { if (s.over) return; s.over = true; s.won = won; ev(s, won ? 'dawn' : 'dead'); }
  function smash(s, b, dmg) { b.hp -= dmg; if (rnd(s) < 0.3) ev(s, 'thud', { x: b.x, z: b.z }); if (b.type === 'hq' && s.t - (s.warned || -99) > 12) { s.warned = s.t; say(s, 'They are at the HQ!', true, HQ); } if (b.hp <= 0 && s.builds.includes(b)) { s.builds = s.builds.filter(o => o !== b); touch(s); ev(s, 'break', { x: b.x, z: b.z, big: b.w > 2 }); if (b.type === 'hq') finish(s, false); else if (b.type === 'camp') finish(s, true); else if (b.foe) say(s, 'Raider ' + BUILDS[b.type].name.toLowerCase() + ' destroyed.', false, { x: b.x, z: b.z }); else if (!BUILDS[b.type].wall) say(s, BUILDS[b.type].name + ' lost.', true, { x: b.x, z: b.z }); } }

  const gone = u => u.dead > (u.car ? 45 : u.kind && u.kind !== 'raider' ? 9 : 24);
  function squads(s, dt) {
    const deps = depots(s), tent = s.builds.filter(b => b.type === 'medic' && b.done >= 1);
    for (const q of s.squads.slice()) {
      const t = ROLES[q.role], l = fit(s, q), m = middle(s, q); q.x = m.x; q.z = m.z; if (!l.length) continue; q.nade = (q.nade || 0) - dt; if (t.car) { H.service(s, q, l[0], dt); for (const u of l) H.drive(s, u, q, dt); if (q.back && q.ammo >= t.ammo && l[0].hp > l[0].max * 0.9) { const b = q.back; order(s, [q.id], b.x, b.z); } continue; } const dep = deps.find(d => gap(d, m) < (d.type === 'hq' ? 14 : 12));
      if (dep && q.ammo < t.ammo) q.ammo = Math.min(t.ammo, q.ammo + dt * t.ammo / 9); if (q.ammo < t.ammo * 0.2 && !q.warned) { q.warned = 1; V.near(s, 'dry', 1, m); say(s, t.name + ' ' + q.n + ' is low on ammunition.', true, m); } if (q.ammo > t.ammo * 0.5) q.warned = 0;
      if (q.back && q.ammo >= t.ammo) { const b = q.back; order(s, [q.id], b.x, b.z); }
      if (q.role === 'eng' && !q.ride) engineers(s, q, l, m, dt); let gunner = q.role === 'mg' ? l.reduce((a, u) => !a || u.id < a.id ? u : a, null) : null;
      for (const u of l) {
        if (W.busy(u)) { u.still = 0; if (u.down > 0) u.v = 0; u.cool = Math.max(u.cool, 0.2); u.work = 0; continue; } const there = u.ride ? true : u.to ? travel(s, u, u.to, 3.7 * W.pace(u), dt) : true, gun = u === gunner ? 'mg' : t.gun, g = GUNS[gun]; u.gun = gun; u.still = u.v > 0.3 ? 0 : u.still + dt; u.cool -= dt; u.look -= dt; if (u.look <= 0) { u.look = 0.3 + rnd(s) * 0.15; u.aim = aim(s, u, g.range + H.high(u), q); u.cov = u.in ? 1 : there ? cover(s, u.x, u.z, threat(s, u.x, u.z)) : 0; if (u.aim) H.call(s, q, u, target(s, u.aim)); if (s.army && u.aim && !u.fly) H.toss(s, q, u, 1); }
        if (q.role === 'rocket' && !u.fly && H.rocketeer(s, q, u, 1, dt)) continue;
        const f = u.aim && target(s, u.aim); if (f) { if (u.still > 0.05) u.dir = Math.atan2(f.x - u.x, f.z - u.z); if (u.cool <= 0 && !u.work) { if (!f.type && dist(u, f) < 1.7 && (q.ammo < 1 || gun === 'mg')) { u.cool = 0.9; wound(s, f, 14, Math.sin(u.dir), Math.cos(u.dir), 0.5); ev(s, 'swing'); } else if (q.ammo >= 1 && (gun !== 'mg' || u.still > 0.8)) { u.cool = g.every * (0.85 + rnd(s) * 0.3); q.ammo--; shoot(s, u, f, gun, (u.still > 0.4 ? 1 : 0.45) * W.steady(u) * (u.cov ? 1.18 : 1) * (1 - dark(s) * 0.15), u.id); } } }
        else if (there && u.still > 0.3 && !u.work && u.face2 !== undefined) { let e = u.face2 - u.dir; e = Math.atan2(Math.sin(e), Math.cos(e)); u.dir += clamp(e, -dt * 4, dt * 4); }
        if (q.role === 'med' && u.v < 0.3) { let p = null; for (const o of s.men_) if (!o.dead && !o.car && !o.bleed && o.hp < 99 && o !== u && dist(o, u) < 7 && (!p || o.hp < p.hp)) p = o; u.heals = p ? p.id : 0; if (p) p.hp = Math.min(100, p.hp + dt * 9); }
      }
    }
    for (const u of s.men_) {
      if (u.dead) { u.dead += dt; continue; } if (u.car || u.bleed > 0) continue; if (u.hp < 16) { if (u.ride && !u.fly) R.drop(s, u, R.carOf(s, u.ride) || u); if (!u.fly) { W.fall(s, u); continue; } } if (!u.hurt && u.hp < 32) { V.call(s, 'hurt', u); u.hurt = true; u.down = 1.3; u.path = null; if (u.ride && !u.fly) R.drop(s, u, R.carOf(s, u.ride) || u); } if (u.ride || u.down > 0) { u.v = 0; continue; } if (!u.hurt) continue; u.v = 0; const b = nearest(tent, u) || s.builds.find(b => b.type === 'hq'); if (!b) continue;
      if (gap(b, u) < 3 && !u.in) { u.hp += dt * (b.type === 'medic' ? 13 : 5); } else { if (!u.bed || dist(u.bed, b) > 6) u.bed = snap(s, b.x + b.w / 2 + 1.5 + rnd(s), b.z + rnd(s) * 3 - 1.5); if (u.bed) travel(s, u, u.bed, 1.9, dt); }
      if (u.hp >= 90) { u.hurt = false; u.hp = Math.min(100, u.hp); u.path = null; u.bed = null; const q = squad(s, u.sq); if (q && q.to) u.to = q.house ? { x: q.to.x, z: q.to.z } : { x: q.to.x + rnd(s) * 2 - 1, z: q.to.z + rnd(s) * 2 - 1 }; }
    }
    if (s.men_.some(gone)) s.men_ = s.men_.filter(u => !gone(u));
  }
  function engineers(s, q, l, m, dt) { // plans first, then mending. After an order they only take work close by.
    for (const u of l) u.work = 0; if (H.mend(s, q, l, m, dt)) return; if (q.hold && q.to && dist(m, q.to) > 4) return; let b = byId(s, q.job); const need = b => !b.foe && (b.done < 1 || b.hp < b.max * 0.97);
    if (!b || !need(b)) { q.job = 0; const free = s.builds.filter(b => need(b) && (b.done < 1 ? dist(b, m) < (q.hold ? 18 : 400) : dist(b, q.hold && q.to ? q.to : m) < (q.hold ? 12 : 24)) && !s.squads.some(o => o !== q && o.job === b.id)); b = nearest(free.filter(b => b.done < 1), m) || nearest(free, m); if (!b) return; const side = snap(s, b.x + clamp(m.x - b.x, -b.w / 2 - 1, b.w / 2 + 1), b.z + clamp(m.z - b.z, -b.h / 2 - 1, b.h / 2 + 1)); if (!side || gap(b, side) > 2.6) { b.stuck = 1; return; } q.job = b.id; q.to = side; l.forEach((u, i) => { u.to = { x: side.x, z: side.z }; }); }
    const danger = s.foes.some(f => !f.dead && dist(f, m) < 9); if (danger) return;
    for (const u of l) if (gap(b, u) < 2.6) { u.to = { x: u.x, z: u.z }; u.dir = Math.atan2(b.x - u.x, b.z - u.z); u.work = 1; const t = BUILDS[b.type]; if (b.done < 1) { b.done += dt / t.work; b.hp = Math.max(1, Math.min(1, b.done) * b.max); if (b.done >= 1) { b.done = 1; b.hp = b.max; touch(s); if (t.block) eject(s, b); ev(s, 'fix', { x: b.x, z: b.z }); if (!t.wall) say(s, t.name + ' is ready.', false, { x: b.x, z: b.z }); q.job = 0; break; } } else { b.hp = Math.min(b.max, b.hp + dt * 14); } if (rnd(s) < dt * 1.2) ev(s, 'fix', { x: b.x, z: b.z }); }
  }
  function posts(s, dt) { // gun nests, the tower
    const deps = depots(s); for (const b of s.builds) { const t = BUILDS[b.type]; if (!t.gun || b.done < 1) continue; b.cool -= dt; b.look = (b.look || 0) - dt; if (t.ammo && !b.foe && b.ammo < t.ammo && deps.some(d => dist(d, b) < 32)) b.ammo = Math.min(t.ammo, b.ammo + dt * 14); if (b.look <= 0) { b.look = 0.3; b.aim = b.foe ? prey(s, b, GUNS.rmg.range) : aim(s, b, GUNS[t.gun].range); } const f = b.aim && (b.foe ? mark : target)(s, b.aim); if (f) { b.dir = Math.atan2(f.x - b.x, f.z - b.z); if (b.foe) { if (b.cool <= 0) { b.cool = GUNS.rmg.every; shoot(s, b, f, 'rmg', 1, b.id); } } else if (b.cool <= 0 && (!t.ammo || b.ammo >= 1)) { b.cool = GUNS[t.gun].every; if (t.ammo) b.ammo--; shoot(s, b, f, t.gun, 1, b.id); } } }
  }

  // ---------- supply ----------
  const held = s => s.flags.filter(f => f.own === 1).length, lostFlags = s => s.flags.filter(f => f.own === 2).length, bonus = s => 1 + held(s) * 0.2, menRate = s => (s.army ? 5 : 2) + held(s) * 2.5;
  const income = s => s.army ? levelOf(s).mine : 30; // comes in without trucks
  function supply(s, dt) {
    s.supply += dt * income(s) / 60; s.men += dt * menRate(s) / 60;
    for (const t of s.trucks) {
      if (t.wait > 0) { t.wait -= dt; t.v = 0; if (t.wait <= 0) { if (t.st === 'go') { t.st = 'back'; t.load = 0; const n = Math.round(LOAD * bonus(s)); s.supply += n; ev(s, 'supply', { x: t.x, z: t.z, n }); } else { t.st = 'go'; t.load = 1; } } continue; }
      const end = t.st === 'go' ? BAY : DEPOT; if (dist(t, end) < 1.8) { t.wait = t.st === 'go' ? 3 : 5; continue; } const g = G(s), d = toPoint(s, 'truck', cell(end.x, end.z)); if (!t.path || (t.path.t -= dt) <= 0) { let r = downhill(d, g.ex.truck, t).to; if (!r && d[cell(t.x, t.z)] >= FAR) { for (const [i, j] of RINGS) { const c = cell(t.x + i, t.z + j); if (d[c] < FAR) { r = { x: cx(c), z: cz(c) }; break; } } if (r) { t.x += (r.x - t.x) * 0.5; t.z += (r.z - t.z) * 0.5; } } t.path = { t: 0.3, to: r || end }; }
      const a = Math.atan2(t.path.to.x - t.x, t.path.to.z - t.z); let e = a - t.dir; e = Math.atan2(Math.sin(e), Math.cos(e)); t.dir += clamp(e, -dt * 2.6, dt * 2.6); const v = TRUCK.speed * (Math.abs(e) > 0.7 ? 0.45 : 1); t.v = t.v + clamp(v - t.v, -dt * 9, dt * 5); const l = Math.min(dist(t, t.path.to), t.v * dt), k = dist(t, t.path.to) || 1; t.x += (t.path.to.x - t.x) / k * l; t.z += (t.path.to.z - t.z) / k * l;
    }
    for (const t of s.trucks) if (t.hp <= 0) { ev(s, 'break', { x: t.x, z: t.z, big: 1, fire: 1 }); say(s, 'A supply truck was lost.', true, { x: t.x, z: t.z }); } if (s.trucks.some(t => t.hp <= 0)) s.trucks = s.trucks.filter(t => t.hp > 0);
    s.flags.forEach((f, i) => { const at = FLAGS[i], n = s.men_.filter(u => !u.dead && !u.hurt && !u.car && !u.ride && dist(u, at) < AREA).length, z = s.foes.filter(o => !o.dead && !o.car && dist(o, at) < (s.army ? AREA : 5)).length; if (s.army) contest(s, f, at, n, z); else if (n && !z) { f.p = Math.min(1, f.p + dt / 9 * Math.min(1.6, 0.6 + n * 0.2)); if (f.p >= 1 && !f.own) { f.own = 1; ev(s, 'dawn'); say(s, at.name + ' is yours. More men and supply.', false, at); } } else if (z && !n) { f.p = Math.max(0, f.p - dt / 14); if (f.p <= 0 && f.own) { f.own = 0; say(s, at.name + ' was lost.', true, at); } } });
    if (s.train.length) { const t = s.train[0]; t.left -= dt * (done(s, 'barracks') ? 2 : 1); if (t.left <= 0 && ROLES[t.role].car) { s.train.shift(); const b = s.builds.find(b => b.type === ROLES[t.role].need && b.done >= 1) || HQ, q = muster(s, t.role, b.x, b.z + (t.role === 'tank' ? 4 : 0)); say(s, ROLES[t.role].name + ' ' + q.n + ' is ready.', false, middle(s, q)); } else if (t.left <= 0) { s.train.shift(); const k = s.trained++ % 4, q = muster(s, t.role, 5.5, 9 + k * 1.5); order(s, [q.id], 4 - (k % 2) * 6, 12.5 - k * 0.6); q.hold = false; say(s, ROLES[t.role].name + ' ' + q.n + ' is ready.', false, middle(s, q)); } }
  }

  // ---------- the dead ----------
  const waveSize = w => Math.round(9 + w * 8 + w * w * 0.8);
  function pickSides(s) { const n = s.wave < 3 ? 1 : s.wave < 8 ? 2 : 3, l = [0, 1, 2, 3]; s.sides = []; while (s.sides.length < n) { const k = Math.floor(rnd(s) * l.length); s.sides.push(l.splice(k, 1)[0]); } }
  const compass = s => s.sides.map(i => SIDE[i].name).join(' and ');
  function callWave(s) {
    s.wave++; s.next = 85 + Math.min(35, s.wave * 3); const n = waveSize(s.wave), w = s.wave; for (let i = 0; i < n; i++) { const r = rnd(s), kind = w >= 4 && i % Math.max(6, 16 - w) === 5 ? 'brute' : w >= 3 && r < 0.12 ? 'spitter' : w >= 2 && r < 0.12 + Math.min(0.3, w * 0.04) ? 'runner' : 'walker'; s.queue.push({ kind, side: s.sides[i % s.sides.length], flag: rnd(s) < 0.22 ? 1 + Math.floor(rnd(s) * 3) : 0 }); }
    say(s, 'Wave ' + w + ': ' + n + ' from the ' + compass(s) + '.', true); ev(s, 'horde'); pickSides(s);
  }
  function spawn(s, kind, x, z, flag) { const t = FOES[kind], k = 1 + Math.max(0, s.wave - 6) * 0.07, f = { id: s.id++, kind, x, z, hp: t.hp * k, dir: 0, stun: 0, flinch: 0, dead: 0, fall: 0, swing: 0, cool: rnd(s), look: Math.floor(rnd(s) * 1000), v: 0, flag: flag || 0, seek: rnd(s) * 0.5, pace: 0.88 + rnd(s) * 0.24 }; s.foes.push(f); return f; }
  function foes(s, dt) {
    s.next -= dt; if (s.next <= 0) callWave(s); s.drip = (s.drip || 0) - dt; if (s.queue.length && s.drip <= 0 && s.foes.filter(f => !f.dead).length < CAP) { s.drip = 0.16; const q = s.queue.shift(), k = SIDE[q.side], o = (rnd(s) - 0.5) * 60, p = snap(s, k.x * 86 + (k.x ? 0 : o), k.z * 86 + (k.z ? 0 : o)); if (p) spawn(s, q.kind, p.x, p.z, q.flag); }
    const g = G(s), ex = g.ex.foe, mesh = new Map(), key = (x, z) => Math.floor(x / 2) * 4096 + Math.floor(z / 2);
    for (const f of s.foes) if (!f.dead) { const k = key(f.x, f.z), l = mesh.get(k); l ? l.push(f) : mesh.set(k, [f]); }
    const main = field(s, 'main', 'foe', () => s.builds.filter(b => b.done >= 1 && !BUILDS[b.type].wall).flatMap(b => cellsOf(b).map(c => [c, b.type === 'hq' ? 0 : 260])));
    for (const f of s.foes) {
      if (f.dead) { f.dead += dt; continue; } const t = FOES[f.kind]; f.stun = Math.max(0, f.stun - dt); f.flinch = Math.max(0, f.flinch - dt); f.swing = Math.max(0, f.swing - dt); f.cool -= dt; f.seek -= dt; f.v = 0;
      const under = g.at.get(cell(f.x, f.z)); if (under && under.type === 'wire') { f.hp -= dt * 5; under.hp -= dt * 4; if (under.hp <= 0) smash(s, under, 1); if (f.hp <= 0) { wound(s, f, 1, 0, 1, 0); continue; } }
      if (f.seek <= 0) { f.seek = 0.4 + rnd(s) * 0.3; const r = f.kind === 'spitter' ? 13 : 10; let m = r; f.prey = 0; for (const u of s.men_) if (!u.dead && u.car !== 'heli' && !u.fly) { const d = (u.bleed ? 4 : 0) + hyp(u.x - f.x, u.z - f.z); if (d < m && (f.kind !== 'spitter' || sight(s, f, u))) { m = d; f.prey = u.id; } } for (const u of s.trucks) { const d = hyp(u.x - f.x, u.z - f.z); if (d < Math.min(m, 7)) { m = d; f.prey = u.id; } } }
      if (f.stun > 0) continue; const u = f.prey && (s.men_.find(u => u.id === f.prey && !u.dead) || s.trucks.find(u => u.id === f.prey)); let hit = null, to = null; if (u && u.in) { const h = M.homes[u.in - 1]; if (gap(h, f) < 1.1) { f.dir = Math.atan2(h.x - f.x, h.z - f.z); if (f.cool <= 0) { f.cool = 1.05; f.swing = 0.45; H.batter(s, u.in - 1, t.dmg); ev(s, 'thud', { x: f.x, z: f.z }); } } else { const p = H.doorOf(s, u.in - 1); if (!f.path || (f.path.t -= dt) <= 0 || dist(f, f.path.to) < 0.5) { const r = p && downhill(toPoint(s, 'foe', cell(p.x, p.z)), ex, f, g.at); f.path = { t: 0.4, to: r && r.to || p || h }; } walk(s, f, f.path.to, t.speed * f.pace, dt, 'foe'); } continue; } const isTruck = u && u.load !== undefined && !u.car, reach = (isTruck || u && u.car ? 2.3 : 1.15) + (f.kind === 'brute' ? 0.4 : 0);
      if (u) { const d = dist(u, f); if (f.kind === 'spitter' && d < 12.5 && !isTruck) { f.dir = Math.atan2(u.x - f.x, u.z - f.z); if (f.cool <= 0) { f.cool = 2.8; f.swing = 0.45; s.spits.push({ x: f.x, z: f.z, tx: u.x, tz: u.z, t: 0, T: 0.35 + d * 0.05, dmg: t.dmg }); ev(s, 'spit', { x: f.x, z: f.z }); } continue; } if (d < reach) { f.dir = Math.atan2(u.x - f.x, u.z - f.z); if (f.cool <= 0) { f.cool = 1.05; f.swing = 0.45; isTruck ? (u.hp -= t.dmg * 1.4, ev(s, 'thud', { x: u.x, z: u.z })) : harm(s, u, t.dmg * (u.car ? 0.4 : 1)); } continue; } if (clear(ex, f, u.x, u.z, 14)) to = u; }
      if (!to) { if (f.flag && !s.flags[f.flag - 1].p) f.flag = 0; let d = main; if (f.flag) { const a = FLAGS[f.flag - 1]; if (dist(f, a) < 2.5) { f.dir += dt * 0.4; continue; } d = toPoint(s, 'foe', cell(a.x, a.z)); } if (!f.path || (f.path.t -= dt) <= 0 || dist(f, f.path.to) < 0.5) { const r = downhill(d, ex, f, g.at); hit = r.hit; f.path = { t: hit ? 0 : 0.4, to: r.to || (hit ? { x: hit.x, z: hit.z } : f) }; } to = f.path.to; }
      if (hit && byId(s, hit.id)) { f.dir = Math.atan2(clamp(f.x, hit.x - hit.w / 2, hit.x + hit.w / 2) - f.x || hit.x - f.x, clamp(f.z, hit.z - hit.h / 2, hit.z + hit.h / 2) - f.z || hit.z - f.z); if (gap(hit, f) > 0.55) walk(s, f, hit, t.speed * f.pace, dt, 'foe'); if (f.cool <= 0 && gap(hit, f) < 1.1) { f.cool = 1.05; f.swing = 0.45; smash(s, hit, t.dmg); } } else walk(s, f, to, t.speed * f.pace, dt, 'foe');
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = mesh.get(key(f.x + i * 2, f.z + j * 2)); if (l) for (const o of l) { if (o === f || o.dead) continue; const dx = f.x - o.x, dz = f.z - o.z, d = hyp(dx, dz), w = f.kind === 'brute' || o.kind === 'brute' ? 0.95 : 0.66; if (d < w) { const p = (w - d) * 0.25, k = d || 1, nx = f.x + (d ? dx / k : 1) * p, nz = f.z + (d ? dz / k : 0) * p, c = cell(nx, nz), b = g.at.get(c); if (ex[c] >= 0 && !(b && BUILDS[b.type].block)) { f.x = nx; f.z = nz; } } } }
    }
    if (s.foes.some(f => f.dead > 7)) s.foes = s.foes.filter(f => !(f.dead > 7));
    for (const p of s.spits) { p.t += dt; if (p.t >= p.T) { ev(s, 'splash', { x: p.tx, z: p.tz }); for (const u of s.men_) if (!u.dead && hyp(u.x - p.tx, u.z - p.tz) < 1.4) harm(s, u, p.dmg * (u.cov ? 0.4 : 1)); } } if (s.spits.length) s.spits = s.spits.filter(p => p.t < p.T);
  }

  // ---------- the raiders: an army with the same guns, cover and flags as yours ----------
  const raiders = (s, role, x, z, team) => { const t = RAIDERS[role], q = { id: s.id++, role, to: null, goal: null, team: team || s.id, flag: -1, back: false, pause: 0, brave: 0 }; s.army.squads.push(q); if (t.car) { recruit(s, q, x, z); const u = s.foes[s.foes.length - 1]; H.outfit(s, u, t.car, x, z); q.to = q.goal = null; return q; } for (let i = 0; i < t.n; i++) recruit(s, q, x + Math.cos(i / t.n * 6.28) * 1.5, z + Math.sin(i / t.n * 6.28) * 1.5); march(s, q, x, z); return q; };
  function recruit(s, q, x, z) { const p = snap(s, x, z) || CAMP; s.foes.push({ id: s.id++, kind: 'raider', sq: q.id, x: p.x, z: p.z, hp: 115, dir: 0, stun: 0, flinch: 0, dead: 0, fall: 0, swing: 0, cool: rnd(s), look: rnd(s) * 0.4, still: 0, v: 0, cov: 0, face: Math.floor(rnd(s) * 1000) }); }
  function enlist(s, put, level) { s.sides = [1]; s.men = 24; s.supply = 380; s.next = 0; s.army = { left: STRENGTH, mine: STRENGTH, supply: 60, squads: [], think: 0, pair: 0, push: 390, rush: 0, level: level === undefined ? 1 : level }; put('camp', CAMP.x, CAMP.z).foe = 1; for (const b of s.builds) if (b.type === 'hq' || b.type === 'camp') b.hp = b.max = 2800; for (const z of [-7, 7]) put('nest', CAMP.x - 6, CAMP.z + z).foe = 1; touch(s); for (const [role, z, team] of [['rifles', -5, 1], ['guns', 0, 1], ['rifles', 5, 2], ['rifles', 9, 2]]) raiders(s, role, CAMP.x - 7, CAMP.z + z, team); }
  const crew = (s, q) => s.foes.filter(f => f.sq === q.id && !f.dead), centre = l => ({ x: l.reduce((n, u) => n + u.x, 0) / l.length, z: l.reduce((n, u) => n + u.z, 0) / l.length });
  const mark = (s, id) => s.men_.find(u => u.id === id && !u.dead && !u.fly) || s.trucks.find(t => t.id === id && t.hp > 0) || s.builds.find(b => b.id === id && !b.foe);
  // What a raider shoots at: men first, then trucks, then buildings.
  function prey(s, u, range) { if (truce(s)) return 0; let best = 0, m = range; for (const o of s.men_) { if (o.dead || o.fly) continue; const d = dist(o, u) + (o.bleed > 0 ? 28 : o.hurt ? 5 : 0) + (o.car === 'tank' ? 14 : 0); if (d < m && sight(s, u, o)) { m = d; best = o.id; } } if (best) return best; for (const o of s.trucks) { const d = dist(o, u); if (d < m && sight(s, u, o)) { m = d; best = o.id; } } if (best) return best; for (const b of s.builds) { if (b.foe || b.done < 1 || BUILDS[b.type].wall) continue; const d = dist(b, u); if (d < m && sight(s, u, b)) { m = d; best = b.id; } } return best; }
  function facing(s, p) { const o = nearest(s.men_.filter(u => !u.dead && dist(u, p) < 45), p) || HQ, d = dist(o, p) || 1; return { x: (o.x - p.x) / d, z: (o.z - p.z) / d }; }
  function march(s, q, x, z) { q.house = 0; if (RAIDERS[q.role].car) { const p = H.spot(s, RAIDERS[q.role].car, x, z); if (p) { q.to = p; for (const u of crew(s, q)) { u.to = { x: p.x, z: p.z }; u.path = null; } } return; } const to = snap(s, x, z); if (!to) return; q.to = to; seat(s, crew(s, q), to, facing(s, to), s.foes.filter(f => !f.dead && f.sq !== q.id && f.to).map(f => f.to)); }
  function send(s, q, x, z) { if (q.goal && q.goal.x === x && q.goal.z === z) return; q.goal = { x, z }; q.pause = 0; march(s, q, x, z); }
  function command(s) { // the raiders' commander: guard and take flags, now and then go for the HQ
    const A = s.army, others = (q, k) => new Set(A.squads.filter(o => o.team !== q.team && o.flag === k && !o.back).map(o => o.team)).size;
    if (truce(s)) { for (const q of A.squads) if (!q.house) { q.flag = -1; send(s, q, CAMP.x - 8, CAMP.z); } return; } // a ceasefire: go home
    if (A.push <= 0 && A.squads.length >= 4) { A.push = 230; A.rush = 100; say(s, 'Raiders are coming for the HQ!', true, CAMP); ev(s, 'horde'); }
    A.squads.forEach((q, i) => {
      const l = crew(s, q); if (!l.length) return; const m = centre(l), t = RAIDERS[q.role], close = dist(m, CAMP) < 14; if (t.car) { const u = l[0]; if (q.back ? u.hp < u.max * 0.95 : u.hp < u.max * 0.35) { q.back = true; if (!close) send(s, q, CAMP.x - 9, CAMP.z + (t.car === 'tank' ? 0 : 6)); return; } if (q.back) { q.back = false; q.goal = null; } }
      if (q.back || l.length < t.n * 0.5) { q.back = true; if (!close) { send(s, q, CAMP.x - 7, CAMP.z); return; } while (crew(s, q).length < t.n && A.supply >= 12) { A.supply -= 12; recruit(s, q, CAMP.x - 7, CAMP.z + rnd(s) * 6 - 3); } if (crew(s, q).length < t.n) return; q.back = false; q.goal = null; }
      if (A.rush > 0 && i >= 2) { q.flag = -1; send(s, q, BAY.x + (i % 3 - 1) * 5, BAY.z + (i % 2) * 5); return; }
      let best = 0, low = 1e9; FLAGS.forEach((f, k) => { const near = s.men_.some(u => !u.dead && dist(u, f) < 18), v = (s.flags[k].own !== 2 ? 0 : near ? 5 : 45) + dist(m, f) * 0.5 + others(q, k) * 26 - (A.squads.some(o => o !== q && o.team === q.team && o.flag === k) ? 14 : 0) - (q.flag === k ? 12 : 0); if (v < low) { low = v; best = k; } });
      q.flag = best; if (q.house && s.flags[best].own !== 2) q.goal = null; send(s, q, FLAGS[best].x, FLAGS[best].z); if (q.role === 'guns' && !q.house && s.flags[best].own === 2 && dist(m, FLAGS[best]) < 9) { const h = nearest(M.homes.filter(h => dist(h, FLAGS[best]) < 19 && s.houses[h.i].hp > 0 && !H.within(s, h.i).length && !A.squads.some(o => o.house === h.i + 1)), m); if (h) H.occupy(s, q, h.i); }
    });
  }
  function raid(s, dt) {
    const A = s.army; A.push -= dt; A.rush = Math.max(0, A.rush - dt); A.supply += dt * (levelOf(s).pay + lostFlags(s) * 30 + Math.min(60, s.t / 14)) / 60;
    H.motorPool(s); const foot = A.squads.filter(q => !RAIDERS[q.role].car).length, armed = s.men_.some(u => u.car && !u.dead) && A.squads.filter(q => q.role === 'rockets').length < 2, pair = armed ? ['rifles', 'rockets'] : A.pair % 2 ? ['rifles', 'rifles'] : ['rifles', 'guns'], cost = RAIDERS[pair[0]].cost + RAIDERS[pair[1]].cost; if (foot + 2 <= MAXRAID && A.supply >= cost) { A.supply -= cost; A.pair++; const team = s.id; pair.forEach((role, i) => raiders(s, role, CAMP.x - 7, CAMP.z + i * 6 - 3, team)); } // two squads at a time, so they arrive together
    if ((A.think -= dt) <= 0) { A.think = 2.5; command(s); }
    for (const q of A.squads) {
      const l = crew(s, q); if (!l.length) continue; const t = RAIDERS[q.role], m = centre(l), gunner = q.role === 'guns' ? l.reduce((a, u) => u.id < a.id ? u : a) : null; q.brave -= dt; q.nade = (q.nade || 0) - dt; if (t.car) { for (const u of l) { if (dist(u, CAMP) < 14) u.hp = Math.min(u.max, u.hp + dt * 14); H.drive(s, u, q, dt); } continue; }
      // On meeting someone they go to ground for a few seconds, then carry on.
      if (q.pause > 0) { if ((q.pause -= dt) <= 0) { q.brave = 4 + rnd(s) * 4; if (q.goal) march(s, q, q.goal.x, q.goal.z); } } else if (q.brave <= 0 && !q.house && !q.back && q.goal && dist(m, q.goal) > 7 && l.some(u => u.aim && s.men_.some(o => o.id === u.aim))) { q.pause = 5 + rnd(s) * 4; march(s, q, m.x, m.z); }
      for (const u of l) {
        if (u.down > 0) { u.v = 0; u.still = 0; u.aim = 0; u.flinch = Math.max(0, u.flinch - dt); continue; } const there = u.to ? travel(s, u, u.to, 3.4 * W.pace(u), dt, q) : true, gun = u === gunner ? 'rmg' : 'raid', g = GUNS[gun]; u.gun = gun === 'rmg' ? 'mg' : 'rifle'; u.flinch = Math.max(0, u.flinch - dt); u.still = u.v > 0.3 ? 0 : u.still + dt; u.cool -= dt; u.look -= dt;
        if (u.look <= 0) { u.look = 0.3 + rnd(s) * 0.15; u.aim = prey(s, u, g.range + H.high(u)); u.cov = u.in ? 1 : there ? cover(s, u.x, u.z, facing(s, u)) : 0; if (u.aim) { H.call(s, q, u, mark(s, u.aim)); H.toss(s, q, u, 2); } }
        if (q.role === 'rockets' && H.rocketeer(s, q, u, 2, dt)) continue;
        const f = u.aim && mark(s, u.aim); if (!f) { if (there && u.face2 !== undefined) u.dir = u.face2; continue; } if (u.still > 0.05) u.dir = Math.atan2(f.x - u.x, f.z - u.z); if (u.cool <= 0 && (gun !== 'rmg' || u.still > 0.8)) { u.cool = g.every * (0.85 + rnd(s) * 0.3); shoot(s, u, f, gun, (u.still > 0.4 ? 1 : 0.45) * W.steady(u), u.id); }
      }
    }
    A.squads = A.squads.filter(q => crew(s, q).length); for (const f of s.foes) if (f.dead) f.dead += dt; if (s.foes.some(gone)) s.foes = s.foes.filter(f => !gone(f));
    const d = truce(s) ? 0 : held(s) - lostFlags(s); if (d > 0) A.left -= dt * d / 12; else A.mine += dt * d / 12; if (A.left <= 0) finish(s, true); else if (A.mine <= 0) finish(s, false);
  }
  function contest(s, f, at, n, z) { // f.side: whose progress f.p is
    if (!n === !z || truce(s)) return; const who = n ? 1 : 2, v = 1 / 9 * Math.min(1.6, 0.6 + (n || z) * 0.2) * s.dt * (who === 2 && s.talk.land[s.flags.indexOf(f)].ally ? 0.5 : 1); if (f.side !== who && f.p > 0) { f.p = Math.max(0, f.p - v); if (!f.p && f.own) { if (f.own === 1) say(s, at.name + ' was lost.', true, at); f.own = 0; } return; }
    f.side = who; f.p = Math.min(1, f.p + v); if (f.p >= 1 && f.own !== who) { f.own = who; if (n) ev(s, 'dawn'); say(s, n ? at.name + ' is yours. More men and supply.' : 'Raiders took ' + at.name + '.', !n, at); }
  }

  function apart(s) { const l = s.men_.concat(s.army ? s.foes : []).filter(u => !u.dead && !u.work && !u.in && !u.ride && !u.bleed && !u.help && !(u.down > 0) && u.car !== 'heli'), ex = G(s).ex.man; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) { const a = l[i], b = l[j], dx = a.x - b.x, dz = a.z - b.z; const w = a.car && b.car ? 4 : a.car || b.car ? 1.9 : 0.6; if (Math.abs(dx) > w || Math.abs(dz) > w) continue; const d = hyp(dx, dz) || 0.01; if (d > w) continue; const p = Math.min(0.2, (w - d) * 0.12), nx = dx / d * p || p, nz = dz / d * p; for (const [u, k] of [[a, 1], [b, -1]]) { if (u.car && !(a.car && b.car)) continue; const c = cell(u.x + nx * k, u.z + nz * k); if (u.car ? G(s).ex.tank[c] >= 0 : ex[c] >= 0 && ex[c] < 5) { u.x += nx * k; u.z += nz * k; } } } }

  function step(s, dt) { if (s.over) return; s.t += dt; s.dt = dt; G(s).wait = 0; supply(s, dt); squads(s, dt); W.tick(s, dt); R.tick(s, dt); posts(s, dt); if (s.army) raid(s, dt); else foes(s, dt); K.tick(s, dt); H.fly(s, dt); H.fires(s, dt); H.mines(s); P.tick(s, dt); V.tick(s, dt); apart(s); }

  Object.assign(X, { V, W, R, blast: H.blast, home1: HQ, home2: CAMP, ROLES, die, order, travel, cover, landed: H.landed, flat: H.flat, wins: s => s.army ? s.army.mine - s.army.left : 0, dug: (s, u) => (G(s).at.get(cell(u.x, u.z)) || {}).type === 'trench', levelOf, truce, ruined: P.ruined, muster, G, BUILDS, RAIDERS, GUNS, FAR, RINGS, rnd, ev, say, squad, men, crew, gap, touch, cell, dist, clear, sight, downhill, toPoint, home, snap, walk, threat, facing, target, mark, wound, harm, smash, shoot, middle, raiders, nearest, depots, depotsFor, dark });
  const C = { CALLS: K.CALLS, call: K.call, callWhy: K.why, board: R.board, alight: R.alight, smoke: W.smoke, room: R.room, SEATS: R.SEATS, nameOf: V.nameOf, LEVELS, income, LEADERS: P.LEADERS, JOIN: P.JOIN, mood: P.mood, greet: P.greet, options: P.options, deal: P.deal, terms: P.terms, peace: P.peace, answer: P.answer, truce, enter: H.enter, occupy: H.occupy, doorOf: H.doorOf, blast: H.blast, within: H.within, CARS: H.CARS, MAXCARS, ROLES, GUNS, FOES, RAIDERS, MAXRAID, STRENGTH, raiders, lostFlags, centre, BUILDS, TRUCK, SIDE, MAXSQUADS, MAXTRUCKS, CAP, create, step, save, load, order, focus, rearm, halt, reinforce, missing, train, canTrain, buyTruck, canTruck, check, build, buildLine, lineCells, scrap, callWave, waveSize, compass, spawn, squad, men, fit, middle, byId, gap, hour, dark, held, bonus, menRate, snap, muster, home, roadOpen, cover, done };
  if (typeof module === 'object') module.exports = C; else root.Cmd = C;
})(this);
