// The world and everything alive in it. No drawing here: the view reads `ents`, `shots` and `events`.
(function (root) {
  'use strict';
  const TAU = Math.PI * 2, { sin, cos, sqrt, abs, min, max, atan2, hypot, random } = Math;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
  const turn = (a, b, k) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return a + d * k; };
  const seeded = s => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  // ---- the map (x east, z south, metres) ----
  const HALF = 150;
  const SITES = [
    { id: 'base', name: 'Last Camp', x: 0, z: 95, r: 20 },
    { id: 'grass', name: 'Cinder Field', x: -72, z: 52, r: 17, camp: { lv: 1, gob: 12, arch: 3 }, gold: 200 },
    { id: 'wood', name: 'Burnt Wood', x: 74, z: 40, r: 17, camp: { lv: 3, gob: 12, arch: 4, bomb: 4, brute: 1 }, gold: 300 },
    { id: 'village', name: 'Hollow Village', x: -84, z: -24, r: 22, camp: { lv: 4, gob: 15, arch: 5, brute: 2, bomb: 3 }, gold: 400 },
    { id: 'war', name: 'The White Front', x: 14, z: -48, r: 48, gold: 600 },
    { id: 'gate', name: 'Tower Gate', x: 10, z: -122, r: 22, gold: 1000 }
  ];
  const site = id => SITES.find(s => s.id === id);
  const WAR = site('war'), WAR_GOAL = 90, TOWER = { x: 10, z: -176 };
  const trenchZ = x => WAR.z + 3 * sin(x * 0.13) + 2 * sin(x * 0.31 + 2);
  const ROADS = [
    [[0, 95], [-6, 70], [2, 40], [8, 10], [14, -20], [14, -48], [12, -85], [10, -122]],
    [[-6, 70], [-34, 62], [-72, 52]], [[2, 40], [36, 46], [74, 40]], [[8, 10], [-30, 2], [-58, -14], [-84, -24]], [[-72, 52], [-88, 14], [-84, -24]]
  ];
  // How far inland a place is. Below zero is the sea, which runs along the south and up the west side.
  const SEA = -1, shore = (x, z) => { const s = 131 + 6 * sin(x * .045 + 1) + 3 * sin(x * .13) - z, w = x + 127 + 5 * sin(z * .05) + 2.5 * sin(z * .14 + 1) + max(0, -30 - z) * 1.2, k = clamp(.5 + (w - s) / 28, 0, 1); return w + (s - w) * k - 14 * k * (1 - k); };
  // Green country near the sea, scorched further in.
  const lushAt = (x, z) => smooth(.35, .65, smooth(78, 14, shore(x, z)) + .16 * sin(x * .07 + z * .03) + .1 * sin(z * .11 - x * .05)) * smooth(-2, 12, z) * smooth(24, 44, hypot(x - 74, z - 40));
  function height(x, z) {
    let h = 2.4 * sin(x * 0.031 + 1) * cos(z * 0.027) + 1.3 * sin(x * 0.067 + z * 0.049) + 0.35 * sin(x * 0.17 - z * 0.13);
    for (const s of SITES) { const d = hypot(x - s.x, z - s.z); if (d < s.r * 1.7) h *= 0.15 + 0.85 * smooth(s.r * 0.7, s.r * 1.7, d); }
    const e = max(abs(x), abs(z)); if (e > 138 && !(z < 0 && abs(x - 10) < 26)) { const k = (e - 138) / 40; h += (k * k * 34 + k * 5 * (1 + sin(x * 0.21) * cos(z * 0.19))) * smooth(4, 60, shore(x, z)); }
    const d = shore(x, z); if (d < 26) h = SEA + (h - SEA) * smooth(7, 26, d) + (d > 0 ? min(d, 14) * .075 * smooth(26, 14, d) : max(-3, d * .14));
    return h;
  }
  const snowAt = (x, z) => smooth(4, -14, z + 7 * sin(x * 0.05) + 3 * sin(x * 0.16 + z * 0.1));
  const roadAt = (x, z) => { let d = 99; for (const r of ROADS) for (let i = 1; i < r.length; i++) { const [ax, az] = r[i - 1], [bx, bz] = r[i], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1); d = min(d, hypot(x - ax - dx * t, z - az - dz * t)); } return d; };

  function buildProps() {
    const R = seeded(77), out = [], put = (k, x, z, r, o) => { const p = Object.assign({ k, x, z, r, rot: R() * TAU, s: 1, id: out.length, alive: true }, o); out.push(p); return p; };
    const free = (x, z, pad) => out.every(p => hypot(p.x - x, p.z - z) > p.r + pad);
    const b = site('base');
    put('stone', b.x, b.z - 6, 1.6, { rot: 0 });
    for (const [x, z, a] of [[-10, 2, 1], [-8, 10, .6], [9, 3, -1], [8, 11, -.5]]) put('tent', b.x + x, b.z + z, 1.9, { rot: a });
    put('fire', b.x, b.z + 5, .7);
    for (let i = 0; i < 26; i++) { const a = i / 26 * TAU; if (abs(sin(a - TAU * 0.75) ) < .22 && cos(a - TAU * .75) > 0) continue; put('pale', b.x + cos(a) * 18, b.z + sin(a) * 18, .9, { rot: -a }); }
    for (const id of ['grass', 'wood', 'village']) {
      const s = site(id);
      for (let i = 0; i < 5; i++) { const a = i / 5 * TAU + R(); put('hut', s.x + cos(a) * 11, s.z + sin(a) * 11, 1.8, { rot: a, hp: 70 }); }
      for (let i = 0; i < 7; i++) { const a = R() * TAU, d = 5 + R() * 11, x = s.x + cos(a) * d, z = s.z + sin(a) * d; if (free(x, z, 1)) put('barrel', x, z, .5, { hp: 1 }); }
      put('chest', s.x + 3.4, s.z + 2, .7, { site: id });
    }
    const v = site('village');
    for (let i = 0; i < 15; i++) for (let n = 0; n < 9; n++) { const a = R() * TAU, d = 8 + R() * 17, x = v.x + cos(a) * d, z = v.z + sin(a) * d; if (free(x, z, 3.4) && roadAt(x, z) > 4) { put('house', x, z, 2.7, { rot: Math.round(R() * 4) * Math.PI / 2 + R() * .3, hp: 130 }); break; } }
    for (let i = 0; i < 14; i++) for (let n = 0; n < 9; n++) { const x = WAR.x - 42 + R() * 84, z = WAR.z + (R() < .55 ? 9 + R() * 22 : -9 - R() * 24); if (free(x, z, 3) && roadAt(x, z) > 4) { put(R() < .55 ? 'house' : 'wreck', x, z, 2.4, { hp: 110 }); break; } }
    for (let x = WAR.x - 44; x < WAR.x + 44; x += 5.5) if (abs(x - WAR.x) > 5) put('spike', x + R(), trenchZ(x) + (R() < .5 ? -4 : 4), 1, { rot: R() * .6, hp: 40 });
    const g = site('gate');
    for (let i = 0; i < 12; i++) { const a = i / 12 * TAU + .26; put('pillar', g.x + cos(a) * 21, g.z + sin(a) * 21, 1.3, { s: .7 + R() * .7 }); }
    for (let i = 0; i < 10; i++) for (let n = 0; n < 20; n++) { const x = (R() * 2 - 1) * 128, z = (R() * 2 - 1) * 128; if (free(x, z, 3) && roadAt(x, z) > 9 && SITES.every(s => hypot(s.x - x, s.z - z) > s.r + 8)) { put('chest', x, z, .7, { gold: 60 }); break; } }
    for (let i = 0; i < 1900; i++) {
      const x = (R() * 2 - 1) * 172, z = (R() * 2 - 1) * 172; if (!free(x, z, 1.4) || roadAt(x, z) < 4 || (abs(x - 10) < 28 && z < -140) || shore(x, z) < 9) continue;
      if (SITES.some(s => hypot(s.x - x, s.z - z) < s.r * (s.id === 'war' ? .95 : 1.1))) continue;
      const wood = hypot(x - 74, z - 40) < 42, thick = wood ? .85 : (sin(x * .06 + 2) * cos(z * .07) > (lushAt(x, z) > .5 ? -.25 : .1) ? .72 : .1), rim = max(abs(x), abs(z)) > 142;
      if (R() < (rim ? .5 : thick)) put(wood || R() < .1 ? 'dead' : 'pine', x, z, .45, { s: .8 + R() * .8 });
      else if (R() < .1) put('rock', x, z, 1.1, { s: .5 + R() * 1.2 });
    }
    for (const p of out) if (p.k === 'rock') p.r = p.s;
    return out;
  }

  // ---- who fights ----
  const KIND = {
    gob: { hp: 44, atk: 11, spd: 4.7, r: .42, reach: 1.5, wind: .42, cd: 1.3, name: 'Goblin', xp: 6 },
    arch: { hp: 30, atk: 10, spd: 4, r: .4, reach: 12, wind: .6, cd: 2.2, name: 'Goblin Archer', xp: 7, shoots: 1 },
    bomb: { hp: 20, atk: 26, spd: 5.8, r: .45, reach: 1.7, wind: .6, cd: 9, name: 'Goblin Bomber', xp: 9 },
    brute: { hp: 240, atk: 32, spd: 3.1, r: .85, reach: 2.6, wind: .85, cd: 2.4, name: 'Goblin Brute', xp: 30, heavy: 1 },
    ogre: { hp: 3600, atk: 34, spd: 3.3, r: 2, reach: 5, wind: 1, cd: 1.6, name: 'Gatekeeper', xp: 400, heavy: 1, boss: 1 },
    cat: { hp: 62, atk: 13, spd: 7.6, r: .55, reach: 1.9, wind: .42, cd: 1.7, name: 'Ash Panther', xp: 12, beast: 1 },
    deer: { hp: 30, atk: 0, spd: 8.4, r: .5, reach: 0, wind: 1, cd: 9, name: 'Deer', xp: 0, beast: 1, tame: 1 },
    cata: { hp: 240, atk: 40, spd: 0, r: 1.7, reach: 60, wind: .5, cd: 4.5, name: 'Goblin Catapult', xp: 40, still: 1, heavy: 1 },
    totem: { hp: 170, atk: 0, spd: 0, r: .9, reach: 0, wind: 1, cd: 9, name: 'War Totem', xp: 40, still: 1, heavy: 1 },
    sold: { hp: 84, atk: 7, spd: 4.2, r: .42, reach: 1.7, wind: .4, cd: 1.2, name: 'Soldier' },
    solb: { hp: 60, atk: 7, spd: 4, r: .42, reach: 13, wind: .6, cd: 2, name: 'Crossbow', shoots: 1 },
    blade: { hp: 95, atk: 13, spd: 6.4, r: .42, reach: 1.9, wind: .28, cd: .75, name: 'Blade' },
    guard: { hp: 170, atk: 9, spd: 6, r: .46, reach: 1.8, wind: .34, cd: 1, name: 'Guard' },
    bow: { hp: 70, atk: 14, spd: 6.2, r: .42, reach: 13, wind: .45, cd: 1.1, name: 'Bow', shoots: 1 },
    staff: { hp: 64, atk: 22, spd: 6, r: .42, reach: 11, wind: .7, cd: 2.4, name: 'Staff', shoots: 1 },
    you: { hp: 120, atk: 15, spd: 6.6, r: .42, reach: 2.5, wind: 0, cd: 0, name: 'You' }
  };
  const COST = { spin: 22, gift: 34, rally: 20 };
  const ODDS = [58, 27, 10, 4, .8, .15, .05]; // chance in percent of 1 to 7 stars
  const NAMES = 'Bram,Odile,Tamsin,Garrick,Wren,Isolde,Pell,Hobb,Marta,Cass,Edric,Linnet,Jory,Sable,Orrin,Petra,Fenn,Greta,Lorcan,Ysolt,Dunstan,Mab,Corin,Hesper,Tobin,Agnes,Rurik,Vesna,Kit,Alder'.split(',');
  const GIFTS = {
    blade: { name: 'Wind Cut', cd: 5 }, guard: { name: 'Earthbreak', cd: 9 }, bow: { name: 'Arrow Rain', cd: 9 }, staff: { name: 'Fireburst', cd: 8 }
  };
  const starMul = s => 1 + .34 * (s - 1);
  function pull() {
    let r = random() * 100, stars = 1; for (let i = 0; i < 7; i++) { if (r < ODDS[i]) { stars = i + 1; break; } r -= ODDS[i]; }
    const cls = ['blade', 'guard', 'bow', 'staff'][random() * 4 | 0];
    return { name: NAMES[random() * NAMES.length | 0], stars, cls, look: random() * 1e9 | 0, key: random() * 1e9 | 0 };
  }

  class World {
    constructor(save) {
      this.props = buildProps(); this.ents = []; this.shots = []; this.lobs = []; this.events = []; this.time = 0; this.nid = 1;
      this.s = Object.assign({ lv: 1, xp: 0, gold: 1000, stars: 1, soul: 0, gift: null, blade: 0, cleared: {}, opened: {}, warKills: 0, party: [], fallen: [], summons: 0 }, save);
      for (const p of this.props) if (p.k === 'chest' && this.s.opened[p.id]) p.open = true;
      this.live = {}; this.mp = 100; this.dread = 0; this.quiet = 9; this.packT = 14; this.warT = 0; this.rallyT = 0; this.cd = { dodge: 0, spin: 0, rally: 0, gift: 0 };
      const b = site('base'); this.you = this.spawn('you', b.x, b.z + 1, 0, 1); this.you.face = Math.PI; this.fit(true);
      for (const h of this.s.party) this.join(h);
    }
    ev(t, o) { this.events.push(Object.assign({ t }, o)); }
    say(who, text) { this.ev('say', { who, text }); }
    needXp() { return 40 + this.s.lv * 30; }
    fit(full) { const y = this.you, s = this.s, m = 1 + .22 * (s.stars - 1), k = y.hp / y.max; y.max = Math.round((104 + s.lv * 16) * m); y.atk = (13 + s.lv * 2 + s.blade * 4) * m; y.hp = full ? y.max : y.max * k; y.stars = s.stars; y.lv = s.lv; }
    spawn(kind, x, z, side, lv, o) {
      const K = KIND[kind], hm = side ? 1 + .16 * (lv - 1) : 1, am = side ? 1 + .1 * (lv - 1) : 1;
      const e = Object.assign({ id: this.nid++, kind, K, side, lv, x, z, vx: 0, vz: 0, kx: 0, kz: 0, face: random() * TAU, hp: K.hp * hm, max: K.hp * hm, atk: K.atk * am, r: K.r, st: 'idle', t: 0, cd: random(), think: random() * .3, mp: random() * 40, tgt: null, fear: 0, run: 0, flash: 0, hx: x, hz: z, alive: true, n: 0 }, o);
      this.ents.push(e); return e;
    }
    join(h) {
      const y = this.you, a = random() * TAU, m = starMul(h.stars) * (1 + .05 * (this.s.lv - 1));
      const e = this.spawn(h.cls, y.x + cos(a) * 2.5, y.z + sin(a) * 2.5, 0, this.s.lv, { hero: h, party: true, stars: h.stars }); e.max = e.hp = e.K.hp * m; e.atk = e.K.atk * m; return e;
    }
    get party() { return this.ents.filter(e => e.party); }

    summon() {
      const free = this.s.summons === 0, cost = 100; if (this.s.party.length >= 4) return { err: 'Your party is full. Someone has to go first.' };
      if (!free && this.s.gold < cost) return { err: 'Not enough gold.' };
      if (!free) this.s.gold -= cost; const h = pull(); if (free) h.stars = 1; while (this.s.party.some(p => p.name === h.name)) h.name = NAMES[random() * NAMES.length | 0]; this.s.summons++;
      this.s.party.push(h); this.join(h); this.ev('summon', { hero: h }); return { hero: h };
    }
    // One hero is unmade to feed another. The rest saw it happen.
    synth(key) {
      const i = this.s.party.findIndex(h => h.key === key); if (i < 0) return null; const [h] = this.s.party.splice(i, 1), e = this.ents.find(q => q.hero === h);
      if (e) { this.ev('unmake', { x: e.x, z: e.z }); e.alive = false; this.ents.splice(this.ents.indexOf(e), 1); }
      this.s.soul += h.stars * h.stars; this.s.gift = h.cls; let up = false;
      while (this.s.stars < 7 && this.s.soul >= this.s.stars * 2) { this.s.soul -= this.s.stars * 2; this.s.stars++; up = true; }
      this.fit(true); for (const a of this.party) a.fear = 60; return { hero: h, up };
    }
    forge() { const c = 150 + this.s.blade * 100; if (this.s.gold < c) return false; this.s.gold -= c; this.s.blade++; this.fit(); return true; }

    // ---- damage ----
    hurt(e, dmg, from, push, o = {}) {
      if (!e.alive || e.gone) return; const y = this.you;
      if (e === y && (y.st === 'roll' || y.safe > 0)) { if (y.st === 'roll' && !y.near) { y.near = 1; this.ev('dodge', { x: y.x, z: y.z }); } return; }
      if (e.kind === 'totem' && e.shield) { this.ev('ward', { x: e.x, z: e.z }); return; }
      if (this.dread > 0 && from && (from === y || from.party)) dmg *= .7; dmg *= .9 + random() * .2; if (e.kind === 'guard') dmg *= .7; e.hp -= dmg; e.flash = .12;
      const a = from ? atan2(e.x - from.x, e.z - from.z) : random() * TAU, p = (push || 0) * (e.K.heavy ? e.K.boss || e.K.still ? 0 : .25 : 1);
      e.kx += sin(a) * p; e.kz += cos(a) * p; if (!e.K.heavy && p > 3 && e.st === 'wind') { e.st = 'idle'; e.cd = .5; }
      this.ev('hit', { x: e.x, z: e.z, e, dmg: Math.round(dmg), a, crit: o.crit, mine: from === y || o.mine });
      if (e === y) { this.quiet = 0; if (e.hp > 0) y.safe = .25; }
      if (e.side && from && from.side === 0) { this.wake(e, from); }
      if (e.hp <= 0) this.kill(e, a, from === y || o.mine);
    }
    wake(e, from) { if (!e.tgt) e.tgt = from; if (e.pack) for (const q of this.ents) if (q.pack === e.pack) q.awake = true; }
    kill(e, a, mine) {
      e.alive = false; this.ev('die', { e, a, mine }); const s = this.s, y = this.you;
      if (e === y) { this.down = 4.5; this.ev('fallen', {}); return; }
      if (e.party) {
        const i = s.party.indexOf(e.hero); if (i >= 0) s.party.splice(i, 1); s.fallen.push({ name: e.hero.name, stars: e.stars, cls: e.kind, look: e.hero.look }); this.ev('lost', { hero: e.hero });
        for (const q of this.party) if (q !== e) this.scare(q, 38 / (1 + .3 * (q.stars - 1))); return;
      }
      if (e.side) {
        const close = hypot(e.x - y.x, e.z - y.z) < 40; if (close && y.alive) { this.gain(e.K.xp * (1 + .15 * (e.lv - 1))); const g = Math.round(e.K.xp * .5 + random() * 3); s.gold += g; }
        if (mine) for (const q of this.party) q.fear = max(0, q.fear - 6);
        if (e.kind === 'bomb') this.boom(e.x, e.z, 3, 34, null, true);
        if (e.kind === 'cata') this.boom(e.x, e.z, 4, 20, null, true);
        if (e.war && close && !s.cleared.war) { s.warKills++; if (s.warKills === WAR_GOAL) this.clear('war'); }
        if (e.kind === 'totem') this.clear(e.pack); if (e.K.boss) this.clear('gate');
      }
    }
    gain(x) { const s = this.s; s.xp += x; while (s.xp >= this.needXp()) { s.xp -= this.needXp(); s.lv++; this.fit(true); for (const e of this.party) { e.max *= 1.05; e.atk *= 1.05; e.hp = e.max; } this.ev('level', { lv: s.lv }); } }
    clear(id) {
      if (this.s.cleared[id]) return; this.s.cleared[id] = 1; const S = site(id); this.s.gold += S.gold; this.ev('clear', { site: S });
      for (const e of this.ents) if (e.side && (e.pack === id || (id === 'war' && e.war))) e.rout = 6 + random() * 3; this.you.hp = this.you.max;
    }
    scare(e, n) { if (this.rallyT > 0) return; const was = e.fear; e.fear = min(100, e.fear + n); if (was < 70 && e.fear >= 70) this.ev('fear', { e }); }
    boom(x, z, r, dmg, by, both) {
      this.ev('boom', { x, z, r }); const side = by ? by.side : -1;
      for (const e of this.ents.slice()) { const d = hypot(e.x - x, e.z - z) - e.r; if (d < r && (both || e.side !== side)) this.hurt(e, dmg * (1 - .5 * max(0, d) / r) * (both && e.side ? 1.6 : 1), { x, z, side: both ? 0 : side }, 9, { mine: by === this.you }); }
      for (const p of this.props) if (p.hp && p.alive && hypot(p.x - x, p.z - z) < r + p.r * .6) this.smash(p, dmg * 1.6);
    }
    smash(p, dmg) { p.hp -= dmg; if (p.hp > 0) { this.ev('chip', { p }); return; } if (!p.alive) return; p.alive = false; this.ev('break', { p }); if (p.k === 'barrel') this.later = (this.later || []).concat({ t: .12, f: () => this.boom(p.x, p.z, 3.6, 34, null, true) }); }
    lob(x0, z0, x1, z1, T, r, dmg, by, kind) { this.lobs.push({ x0, z0, x1, z1, T, t: 0, r, dmg, by, kind }); if (by.side) this.ev('mark', { x: x1, z: z1, r, T }); }
    arc(e, reach, half, dmg, push, o) {
      let n = 0; for (const q of this.ents.slice()) { if (q.side === e.side || !q.alive) continue; const dx = q.x - e.x, dz = q.z - e.z, d = hypot(dx, dz); if (d - q.r > reach) continue; let da = abs((atan2(dx, dz) - e.face) % TAU); if (da > Math.PI) da = TAU - da; if (da < half || d < q.r + .6) { this.hurt(q, dmg, e, push, o); n++; } }
      for (const p of this.props) if (p.hp && p.alive) { const dx = p.x - e.x, dz = p.z - e.z, d = hypot(dx, dz); if (d - p.r < reach * .8 && (half > 2 || cos(atan2(dx, dz) - e.face) > .4)) { this.smash(p, dmg * (p.k === 'house' ? .4 : 1)); n++; } }
      return n;
    }
    nearest(e, R, f) { let b = null, bd = R; for (const q of this.ents) { if (q.side === e.side || !q.alive || q.rout || (f && !f(q))) continue; const d = hypot(q.x - e.x, q.z - e.z) - q.r; if (d < bd) { bd = d; b = q; } } return b; }

    // Skills cost mana. It comes back slowly, and faster with every blow you land.
  pay(n) { if (this.mp < n) { this.ev('dry', {}); return false; } this.mp -= n; return true; }
  // ---- the player's own body ----
    player(dt, inp) {
      const y = this.you, c = this.cd; for (const k in c) c[k] = max(0, c[k] - dt); y.safe = max(0, (y.safe || 0) - dt); y.t += dt; this.quiet += dt; this.mp = min(100, this.mp + dt * (this.quiet > 4 ? 16 : 4));
      if (this.quiet > 5) y.hp = min(y.max, y.hp + y.max * .07 * dt);
      const m = min(1, hypot(inp.mx, inp.mz)), dir = m > .1 ? atan2(inp.mx, inp.mz) : y.face;
      if (inp.dodge && !c.dodge && y.st !== 'roll') { y.st = 'roll'; y.t = 0; y.near = 0; y.face = dir; c.dodge = .75; this.ev('roll', { x: y.x, z: y.z }); }
      if (inp.attack) y.want = .25; else y.want = max(0, (y.want || 0) - dt);
      const ready = y.st === 'idle' || (y.st === 'swing' && y.t > y.T * .72);
      if (ready && inp.spin && !c.spin && this.pay(COST.spin)) { y.st = 'spin'; y.t = 0; y.done = 0; c.spin = 6; this.ev('spin', { e: y }); }
      else if (ready && inp.gift && !c.gift && this.s.gift && this.pay(COST.gift)) this.useGift(y);
      else if (ready && y.want > 0) {
        const t = this.nearest(y, 5, q => m < .1 || cos(atan2(q.x - y.x, q.z - y.z) - dir) > -.2); y.combo = y.st === 'swing' || y.last < .5 ? ((y.combo || 0) + 1) % 3 : 0;
        y.face = t ? atan2(t.x - y.x, t.z - y.z) : dir; const d = t ? hypot(t.x - y.x, t.z - y.z) - t.r : 3; y.dash = clamp((d - 1.1) / .16, 0, 17);
        y.st = 'swing'; y.t = 0; y.T = y.combo === 2 ? .52 : .36; y.done = 0; y.want = 0; this.ev('swing', { e: y, n: y.combo });
      }
      if (inp.rally && !c.rally && this.pay(COST.rally)) { c.rally = 14; this.dread = 0; this.rallyT = 7; for (const e of this.party) { e.fear = 0; e.hp = min(e.max, e.hp + e.max * .25); e.tgt = null; } this.ev('rally', { x: y.x, z: y.z }); }
      let sp = 0, a = dir; y.last = (y.last || 0) + dt;
      if (y.st === 'idle') { sp = m * y.K.spd * (this.quiet > 4 ? 1.45 : 1); if (m > .1) y.face = turn(y.face, dir, 1 - Math.exp(-14 * dt)); }
      else if (y.st === 'roll') { a = y.face; sp = 15 * (1 - y.t / .5); if (y.t > .4) y.st = 'idle'; }
      else if (y.st === 'swing') {
        a = y.face; sp = y.t < .16 ? y.dash : 0; const last = y.combo === 2;
        if (!y.done && y.t > (last ? .2 : .12)) { y.done = 1; const n = this.arc(y, last ? 3.1 : 2.5, last ? 1.5 : 1.15, y.atk * (last ? 1.8 : 1), last ? 10 : 4.5, { crit: last }); if (n) { this.mp = min(100, this.mp + 3 + n); this.ev('bite', { big: last }); } if (last) this.ev('slam', { x: y.x + sin(y.face) * 1.8, z: y.z + cos(y.face) * 1.8, r: 1.4 }); }
        if (y.t > y.T) { y.st = 'idle'; y.last = 0; }
      } else if (y.st === 'spin') { sp = m * 5; const n = y.t / .16 | 0; if (n > y.done - 1 && y.done < 4) { y.done++; if (this.arc(y, 3.5, 4, y.atk * .85, 7)) this.ev('bite', { big: y.done === 4 }); } if (y.t > .66) y.st = 'idle'; }
      else if (y.st === 'cast') { if (y.t > .4) y.st = 'idle'; }
      y.vx = sin(a) * sp; y.vz = cos(a) * sp;
      if (this.nearest(y, 13)) this.quiet = min(this.quiet, 3);
      for (const p of this.props) if (p.k === 'chest' && !p.open && hypot(p.x - y.x, p.z - y.z) < 2.2 && !(p.site && !this.s.cleared[p.site])) { p.open = true; this.s.opened[p.id] = 1; const g = p.gold || 150; this.s.gold += g; this.ev('chest', { p, g }); }
    }
    useGift(y) {
      const g = this.s.gift, G = GIFTS[g]; this.cd.gift = G.cd; y.st = 'cast'; y.t = 0; const t = this.nearest(y, 16); if (t) y.face = atan2(t.x - y.x, t.z - y.z); const s = sin(y.face), c = cos(y.face), tx = t ? t.x : y.x + s * 8, tz = t ? t.z : y.z + c * 8;
      this.ev('gift', { g, e: y });
      if (g === 'blade') this.shots.push({ k: 'wave', x: y.x + s, z: y.z + c, vx: s * 20, vz: c * 20, life: .8, side: 0, dmg: y.atk * 2, by: y, seen: new Set() });
      if (g === 'guard') for (let i = 1; i < 6; i++) (this.later = this.later || []).push({ t: i * .09, f: () => { const x = y.x + s * i * 2.1, z = y.z + c * i * 2.1; this.ev('slam', { x, z, r: 2 }); for (const q of this.ents.slice()) if (q.side && hypot(q.x - x, q.z - z) < 2.2 + q.r) this.hurt(q, y.atk * 1.2, y, 6); } });
      if (g === 'bow') for (let i = 0; i < 16; i++) { const a = random() * TAU, d = sqrt(random()) * 5; this.lob(y.x, y.z, tx + cos(a) * d, tz + sin(a) * d, .6 + i * .06, 1.3, y.atk * .7, y, 'arrow'); }
      if (g === 'staff') this.lob(y.x, y.z, tx, tz, .55, 4.4, y.atk * 3, y, 'fire');
    }

    // ---- everyone else ----
    mind(e, dt) {
      const K = e.K, y = this.you; e.t += dt; e.cd -= dt; e.think -= dt; let sp = 0, a = e.face;
      // Deer graze, wander, and bolt from anyone who comes close.
      if (K.tame) { if (e.think <= 0) { e.think = .3 + random() * .3; let f = null, m = 81; for (const q of this.ents) if (q !== e && q.kind !== 'deer' && q.alive) { const d = (q.x - e.x) ** 2 + (q.z - e.z) ** 2; if (d < m) { m = d; f = q; } } if (f) { e.bolt = 1.6; e.away = atan2(e.x - f.x, e.z - f.z) + (random() - .5) * .8; if (shore(e.x + sin(e.away) * 8, e.z + cos(e.away) * 8) < 6) e.away += 1.7; } else if (!e.bolt && random() < .12) e.stroll = random() < .5 ? 0 : 1 + random() * 2, e.away = random() * TAU; } e.bolt = max(0, (e.bolt || 0) - dt); e.stroll = max(0, (e.stroll || 0) - dt); sp = e.bolt ? K.spd : e.stroll ? 1.1 : 0; if (sp) e.face = turn(e.face, e.away, .12); e.vx += (sin(e.face) * sp - e.vx) * min(1, 6 * dt); e.vz += (cos(e.face) * sp - e.vz) * min(1, 6 * dt); return; }
      if (e.rout) { e.rout -= dt; const h = e.war ? 0 : atan2(e.x - y.x, e.z - y.z); if (e.rout <= 0) e.gone = true; if (K.still) return; e.st = 'idle'; e.face = turn(e.face, e.war ? Math.PI : h, .1); e.vx = sin(e.face) * K.spd * 1.3; e.vz = cos(e.face) * K.spd * 1.3; return; }
      if (e.party) {
        const hurtK = e.hp / e.max; e.fear = max(0, e.fear - dt * 6); if (hurtK < .3 && e.stars < 4) this.scare(e, dt * 14);
        if (this.quiet > 5) e.hp = min(e.max, e.hp + e.max * .06 * dt);
        if (hypot(e.x - y.x, e.z - y.z) > 42) { e.x = y.x - sin(y.face) * 2; e.z = y.z - cos(y.face) * 2; }
        if (e.fear >= 70) e.panic = true; if (e.fear < 35) e.panic = false;
        if (e.panic && e.st === 'idle') { const f = this.nearest(e, 11); if (f) { a = atan2(e.x - f.x, e.z - f.z) + sin(this.time * 2 + e.id) * .5; e.face = turn(e.face, a, .15); e.vx = sin(e.face) * K.spd; e.vz = cos(e.face) * K.spd; return; } }
      }
      if (e.think <= 0) {
        e.think = .25 + random() * .2; const sight = e.side ? e.war || e.K.boss ? 26 : e.awake || e.roam ? 24 : 13 : e.party ? 15 : 24;
        const ok = e.party ? q => hypot(q.x - y.x, q.z - y.z) < 17 && !(q.kind === 'totem' && q.shield) : K.still ? null : q => q.kind !== 'totem';
        e.tgt = this.nearest(e, sight, ok); if (e.tgt && !e.awake) { e.awake = true; if (e.pack) this.wake(e, e.tgt); }
        // A guard draws the crowd off the others.
        if (e.side && e.tgt && !K.shoots) { const g = this.party.find(q => q.kind === 'guard' && !q.panic && hypot(q.x - e.x, q.z - e.z) < 6); if (g && e.id % 3) e.tgt = g; }
      }
      let t = e.tgt; if (t && (!t.alive || t.gone)) t = e.tgt = null;
      if (K.boss) return this.boss(e, dt, t);
      if (K.still) { if (e.kind === 'cata' && t && e.cd <= 0) { e.cd = K.cd * (.8 + random() * .5); const q = random() * 5; e.face = atan2(t.x - e.x, t.z - e.z); e.st = 'throw'; e.t = 0; this.lob(e.x, e.z, t.x + cos(q) * random() * 5, t.z + sin(q) * random() * 5, 2, 3, e.atk, e, 'rock'); } if (e.st === 'throw' && e.t > 1) e.st = 'idle'; return; }
      if (e.st === 'wind') {
        e.vx = e.vz = 0; if (t && e.t < K.wind * .6) e.face = turn(e.face, atan2(t.x - e.x, t.z - e.z), .2);
        if (e.t >= K.wind * (e.party && this.rallyT > 0 ? .6 : 1)) { e.st = 'hit'; e.t = 0; e.cd = K.cd * (.8 + random() * .5) * (e.party && this.rallyT > 0 ? .5 : 1); this.strike(e, t); } return;
      }
      if (e.st === 'hit') { e.vx = e.vz = 0; if (e.t > .22) e.st = 'idle'; return; }
      if (t) {
        const dx = t.x - e.x, dz = t.z - e.z, d = hypot(dx, dz) - t.r, to = atan2(dx, dz); a = to; sp = K.spd;
        if (d < K.reach) {
          sp = 0; if (K.shoots && d < 4 && e.id % 2) { a = to + Math.PI; sp = K.spd * .7; }
          else if (e.cd <= 0) { if (t !== y || K.shoots || K.heavy || this.busy < 3) { e.st = 'wind'; e.t = 0; e.face = to; if (t === y) this.busy++; if (e.kind === 'brute') this.ev('mark', { x: e.x + sin(to) * 2, z: e.z + cos(to) * 2, r: 2.7, T: K.wind }); if (e.kind === 'bomb') this.ev('fuse', { e }); } else { a = to + 1.6; sp = K.spd * .35; } }
          else if (!K.shoots && e.side) { a = to + (e.id % 2 ? 1.5 : -1.5); sp = K.spd * .3; if (d < .5) { a = to + Math.PI; } }
        } else if (e.side && !K.shoots) a += sin(this.time * 1.7 + e.id * 2.1) * .5 * min(1, d / 6);
      } else if (e.party) {
        const i = this.party.indexOf(e), fa = y.face + Math.PI + (i - 1.5) * .75, gx = y.x + sin(fa) * 2.8, gz = y.z + cos(fa) * 2.8, d = hypot(gx - e.x, gz - e.z);
        if (d > .7) { a = atan2(gx - e.x, gz - e.z); sp = min(K.spd * (d > 4 ? 1.65 : 1.1), d * 4); }
      } else if (e.war) { a = e.side ? 0 : Math.PI; sp = K.spd * .6; if (!e.side && e.z < WAR.z - 8) sp = 0; }
      else { const d = hypot(e.hx - e.x, e.hz - e.z); if (d > 5) { a = atan2(e.hx - e.x, e.hz - e.z); sp = K.spd * .5; } else if (sin(this.time * .3 + e.id) > .6) { a = e.id + this.time * .2; sp = K.spd * .25; } }
      if (sp > .3) { const f = turn(e.face, a, 1 - Math.exp(-9 * dt)); if (t && sp < K.spd * .4) e.face = turn(e.face, atan2(t.x - e.x, t.z - e.z), .2); else e.face = f; } else if (t) e.face = turn(e.face, atan2(t.x - e.x, t.z - e.z), .15);
      e.vx += (sin(a) * sp - e.vx) * min(1, 9 * dt); e.vz += (cos(a) * sp - e.vz) * min(1, 9 * dt);
    }
    strike(e, t) {
      const K = e.K, s = sin(e.face), c = cos(e.face); this.ev('swing', { e, n: 0 }); let atk = e.atk; if (e.party) { e.mp += 13; if (e.mp >= 100) { e.mp = 0; atk *= 2.6; this.ev('burst', { e }); } }
      if (e.kind === 'bomb') { this.kill(e, 0); return; }
      if (e.kind === 'brute') { const x = e.x + s * 2, z = e.z + c * 2; this.ev('slam', { x, z, r: 2.7 }); for (const q of this.ents.slice()) if (q.side !== e.side && hypot(q.x - x, q.z - z) < 2.7 + q.r) this.hurt(q, e.atk, e, 10); for (const p of this.props) if (p.hp && p.alive && hypot(p.x - x, p.z - z) < 2.7 + p.r) this.smash(p, 60); return; }
      if (!t) return; const d = hypot(t.x - e.x, t.z - e.z);
      if (e.kind === 'staff') { this.lob(e.x, e.z, t.x, t.z, .5, 2.6, atk, e, 'fire'); return; }
      if (K.shoots) { const v = 24, l = d / v, a = atan2(t.x + t.vx * l * .5 - e.x, t.z + t.vz * l * .5 - e.z) + (random() - .5) * .08; this.shots.push({ k: 'arrow', x: e.x + sin(a) * .5, z: e.z + cos(a) * .5, vx: sin(a) * v, vz: cos(a) * v, life: 1, side: e.side, dmg: atk, by: e }); this.ev('shoot', { x: e.x, z: e.z }); return; }
      if (d - t.r < K.reach + .5) this.hurt(t, atk, e, 3);
    }
    boss(e, dt, t) {
      const half = e.hp < e.max * .5, rate = half ? 1.35 : 1; e.vx = e.vz = 0; if (!t) return; const y = this.you, to = atan2(t.x - e.x, t.z - e.z), d = hypot(t.x - e.x, t.z - e.z) - t.r - e.r;
      if (!e.roared || (half && !e.rage)) { if (e.roared) e.rage = true; e.roared = true; e.st = 'roar'; e.t = 0; this.dread = 16; this.ev('roar', { e, party: this.party.map(p => p.hero) }); for (const q of this.party) this.scare(q, 55 / (1 + .25 * (q.stars - 1))); for (let i = 0; i < (half ? 9 : 5); i++) { const a = random() * TAU; this.spawn('gob', e.x + cos(a) * 14, e.z + sin(a) * 14, 1, 6, { pack: 'gate', awake: true }); } return; }
      if (e.st === 'roar') { if (e.t > 1.7) e.st = 'idle'; return; }
      if (e.st === 'wind') { if (e.t > 1 / rate) { e.st = 'hit'; e.t = 0; const r = 5, x = e.x + sin(e.face) * 4, z = e.z + cos(e.face) * 4; this.ev('slam', { x, z, r, big: 1 }); for (const q of this.ents.slice()) if (q.side !== e.side && hypot(q.x - x, q.z - z) < r) this.hurt(q, e.atk, e, 13); } return; }
      if (e.st === 'throw') { if (e.t > .7 && !e.done) { e.done = 1; for (let i = 0; i < (half ? 5 : 3); i++) this.lob(e.x, e.z, t.x + (random() - .5) * i * 5, t.z + (random() - .5) * i * 5, 1.1 + i * .2, 3, e.atk * .8, e, 'rock'); } if (e.t > 1.3) { e.st = 'idle'; e.cd = 1.2 / rate; } return; }
      if (e.st === 'aim') { e.face = turn(e.face, to, .08); if (e.t > .9 / rate) { e.st = 'charge'; e.t = 0; e.seen = new Set(); } return; }
      if (e.st === 'charge') { e.vx = sin(e.face) * 17; e.vz = cos(e.face) * 17; for (const q of this.ents.slice()) if (q.side !== e.side && !e.seen.has(q) && hypot(q.x - e.x, q.z - e.z) < e.r + q.r + .5) { e.seen.add(q); this.hurt(q, e.atk * .9, e, 14); } this.ev('trample', { x: e.x, z: e.z }); if (e.t > 1.1) { e.st = 'idle'; e.cd = 1.8 / rate; } return; }
      if (e.st === 'hit') { if (e.t > .5) { e.st = 'idle'; e.cd = 1.1 / rate; } return; }
      e.face = turn(e.face, to, 1 - Math.exp(-5 * dt));
      if (e.cd <= 0) { const q = random(); if (d < 4) { e.st = 'wind'; e.t = 0; e.face = to; this.ev('mark', { x: e.x + sin(to) * 4, z: e.z + cos(to) * 4, r: 5, T: 1 / rate }); return; } if (d > 7 && q < .025) { e.st = 'aim'; e.t = 0; this.ev('aim', { e }); return; } if (d > 6 && q < .05) { e.st = 'throw'; e.t = 0; e.done = 0; return; } }
      if (d > 2) { e.vx = sin(to) * e.K.spd * rate; e.vz = cos(to) * e.K.spd * rate; }
    }

    // ---- the world fills up around you and empties behind you ----
    populate(dt) {
      const y = this.you, s = this.s;
      for (const S of SITES) {
        const d = hypot(S.x - y.x, S.z - y.z);
        if (S.camp && !s.cleared[S.id]) {
          if (d < 62 && !this.live[S.id]) {
            this.live[S.id] = 1; const c = S.camp; for (const k of ['gob', 'arch', 'bomb', 'brute']) for (let i = 0; i < (c[k] || 0); i++) { const a = random() * TAU, r = 3 + random() * S.r * .75; this.spawn(k, S.x + cos(a) * r, S.z + sin(a) * r, 1, c.lv + (random() * 2 | 0), { pack: S.id }); }
            this.spawn('totem', S.x, S.z, 1, c.lv, { pack: S.id, shield: true });
          }
          if (d > 92 && this.live[S.id]) { this.live[S.id] = 0; for (const e of this.ents) if (e.pack === S.id) e.gone = true; }
          if (this.live[S.id]) { const t = this.ents.find(e => e.kind === 'totem' && e.pack === S.id); if (t && t.shield) { const n = this.ents.reduce((n, e) => n + (e.side && e.pack === S.id && e !== t && e.alive), 0); if (n <= 2) { t.shield = false; this.ev('open', { e: t, site: S }); } } }
        }
        if (S.id === 'gate' && !s.cleared.gate && d < 60 && !this.live.gate) { this.live.gate = 1; this.spawn('ogre', S.x, S.z - 6, 1, 1, { pack: 'gate', face: 0 }); }
      }
      const wd = hypot(WAR.x - y.x, WAR.z - y.z);
      if (wd < 75 && !s.cleared.war) {
        if (!this.live.war) { this.live.war = 1; for (let i = 0; i < 26; i++) { this.soldier(true); this.horde(true); } for (const x of [-26, 2, 30]) this.spawn('cata', WAR.x + x, WAR.z - 27, 1, 3, { war: 1 }); }
        this.warT -= dt; if (this.warT <= 0) { this.warT = .55; let a = 0, b = 0; for (const e of this.ents) if (e.war) e.side ? b++ : a++; if (a < 30) this.soldier(); if (b < 44) { this.horde(); this.horde(); } }
      } else if (this.live.war && wd > 95) { this.live.war = 0; for (const e of this.ents) if (e.war) e.gone = true; }
      this.packT -= dt; if (this.packT <= 0) {
        this.packT = 16 + random() * 14; const n = this.ents.reduce((n, e) => n + (e.roam ? 1 : 0), 0), a = random() * TAU, x = y.x + sin(a) * 38, z = y.z + cos(a) * 38;
        if (n < 6 && abs(x) < 130 && abs(z) < 130 && SITES.every(S => hypot(S.x - x, S.z - z) > S.r + 6) && hypot(y.x, y.z - 95) > 30 && this.quiet > 4) { const c = 3 + (random() * 4 | 0), lv = max(1, s.lv - 1); if (shore(x, z) < 8) this.packT = 3; else if (random() < .25 + .4 * lushAt(x, z)) for (let i = 0; i < 2 + (lv > 3); i++) this.spawn('cat', x + random() * 6, z + random() * 6, 1, lv, { roam: 1, hx: y.x, hz: y.z }); else for (let i = 0; i < c; i++) this.spawn(random() < .75 ? 'gob' : 'arch', x + random() * 5, z + random() * 5, 1, lv, { roam: 1, hx: y.x, hz: y.z }); }
      }
      // A few deer keep to the green country.
      this.herdT = (this.herdT || 0) - dt; if (this.herdT <= 0) { this.herdT = 4; const n = this.ents.reduce((n, e) => n + (e.kind === 'deer' ? 1 : 0), 0), a = random() * TAU, d = this.time < 5 ? 15 : 27, x = y.x + sin(a) * d, z = y.z + cos(a) * d; if (n < 4 && lushAt(x, z) > .5 && shore(x, z) > 10 && hypot(x, z - 95) > 21) for (let i = 0; i < 3; i++) this.spawn('deer', x + random() * 5, z + random() * 5, 0, 1, { wild: 1 }); }
      for (const e of this.ents) if (e.wild && hypot(e.x - y.x, e.z - y.z) > 48) e.gone = true;
      for (const e of this.ents) if (e.roam && hypot(e.x - y.x, e.z - y.z) > 70) e.gone = true;
    }
    soldier(first) { const x = WAR.x + (random() * 2 - 1) * 38, z = WAR.z + (first ? 4 + random() * 14 : 32); this.spawn(random() < .7 ? 'sold' : 'solb', x, z, 0, 1, { war: 1, face: Math.PI }); }
    horde(first) { const q = random(), x = WAR.x + (random() * 2 - 1) * 40, z = WAR.z - (first ? 5 + random() * 16 : 38); this.spawn(q < .66 ? 'gob' : q < .82 ? 'arch' : q < .94 ? 'bomb' : 'brute', x, z, 1, 3 + (random() * 3 | 0), { war: 1, face: 0 }); }

    step(dt, inp) {
      this.time += dt; this.dread = max(0, this.dread - dt); this.rallyT = max(0, this.rallyT - dt); const y = this.you;
      if (this.later) { const L = this.later; this.later = null; const keep = []; for (const q of L) (q.t -= dt) <= 0 ? q.f() : keep.push(q); this.later = (this.later || []).concat(keep); if (!this.later.length) this.later = null; }
      if (y.alive) this.player(dt, inp); else { y.vx = y.vz = 0; this.down -= dt; if (this.down <= 0) this.wakeUp(); }
      this.populate(dt); this.busy = 0; for (const e of this.ents) if (e.side && e.st === 'wind' && e.tgt === y && !e.K.shoots) this.busy++;
      for (const e of this.ents.slice()) if (e !== y && e.alive) this.mind(e, dt);
      const E = this.ents = this.ents.filter(e => (e.alive || e === y) && !e.gone);
      for (const e of E) { e.flash = max(0, e.flash - dt); if (e.K.still) continue; e.x += (e.vx + e.kx) * dt; e.z += (e.vz + e.kz) * dt; const k = Math.exp(-7 * dt); e.kx *= k; e.kz *= k; e.run = hypot(e.vx, e.vz); }
      for (let i = 0; i < E.length; i++) for (let j = i + 1, a = E[i]; j < E.length; j++) { const b = E[j], dx = b.x - a.x, dz = b.z - a.z, r = a.r + b.r + .1; if (dx > r || dx < -r || dz > r || dz < -r) continue; const d = sqrt(dx * dx + dz * dz) || .01; if (d >= r) continue; const am = a.K.still ? 0 : 1 / (a.r * a.r), bm = b.K.still ? 0 : 1 / (b.r * b.r), q = (r - d) / d * .5 / (am + bm || 1); a.x -= dx * q * am; a.z -= dz * q * am; b.x += dx * q * bm; b.z += dz * q * bm; }
      const near = this.props.filter(p => p.alive && abs(p.x - y.x) < 75 && abs(p.z - y.z) < 75);
      for (const e of E) { for (const p of near) { const dx = e.x - p.x, dz = e.z - p.z, r = p.r + e.r * .8; if (dx > r || dx < -r || dz > r || dz < -r) continue; const d = hypot(dx, dz) || .01; if (d < r) { if (e.st === 'charge' && p.hp) { this.smash(p, 200); continue; } e.x = p.x + dx / d * r; e.z = p.z + dz / d * r; } } e.x = clamp(e.x, -HALF + 8, HALF - 8); e.z = clamp(e.z, -HALF + 4, HALF - 8); let d = shore(e.x, e.z); for (let i = 0; d < -1.5 && i < 4; i++) { const a = shore(e.x + .5, e.z) - d, b = shore(e.x, e.z + .5) - d, l = hypot(a, b) || 1; e.x += a / l * (-1.5 - d); e.z += b / l * (-1.5 - d); d = shore(e.x, e.z); } }
      for (const s of this.shots) {
        s.x += s.vx * dt; s.z += s.vz * dt; s.life -= dt;
        for (const e of E) if (e.side !== s.side && e.alive && hypot(e.x - s.x, e.z - s.z) < e.r + (s.k === 'wave' ? 1.6 : .35)) { if (s.k === 'wave') { if (!s.seen.has(e)) { s.seen.add(e); this.hurt(e, s.dmg, s.by, 6); } } else { this.hurt(e, s.dmg, s.by, 1.5); s.life = 0; break; } }
        if (s.k === 'arrow' && s.life > 0) for (const p of near) if (p.r > .6 && p.alive && hypot(p.x - s.x, p.z - s.z) < p.r) { s.life = 0; break; }
      }
      this.shots = this.shots.filter(s => s.life > 0);
      const L = this.lobs; this.lobs = []; for (const l of L) { l.t += dt; if (l.t < l.T) { this.lobs.push(l); continue; } if (l.kind === 'arrow') { this.ev('stick', { x: l.x1, z: l.z1 }); for (const e of E) if (e.side !== l.by.side && hypot(e.x - l.x1, e.z - l.z1) < l.r + e.r) this.hurt(e, l.dmg, l.by, 1); } else this.boom(l.x1, l.z1, l.r, l.dmg, l.by); }
    }
    // Leaving on your own feet costs nothing, but the boss heals.
  retreat() { const g = this.s.gold; this.wakeUp(); this.s.gold = g; }
  wakeUp() { const y = this.you, b = site('base'); this.s.gold = Math.floor(this.s.gold * .8); y.alive = true; y.x = b.x; y.z = b.z + 1; y.hp = y.max; y.st = 'idle'; y.kx = y.kz = 0; this.quiet = 9; this.mp = 100; this.dread = 0; for (const e of this.party) { e.x = b.x + random() * 4 - 2; e.z = b.z + 3; e.hp = e.max; e.fear = 0; } for (const e of this.ents) if (e.side) e.gone = true; this.live = {}; this.shots = []; this.lobs = []; this.ev('awake', {}); }
    goal() {
      const s = this.s, c = s.cleared; if (!s.party.length && !s.summons) return { text: 'Go to the summoning stone', x: 0, z: 89 };
      for (const id of ['grass', 'wood', 'village']) if (!c[id]) { const S = site(id), t = this.live[id] && this.ents.find(e => e.kind === 'totem' && e.pack === id); return { text: t && !t.shield ? 'Break the war totem' : 'Clear ' + S.name, x: S.x, z: S.z, lv: S.camp.lv }; }
      if (!c.war) return { text: `Break the goblin line  ${s.warKills}/${WAR_GOAL}`, x: WAR.x, z: WAR.z, lv: 4 };
      if (!c.gate) return { text: 'Defeat the Gatekeeper', x: 10, z: -122, lv: 7 }; return { text: 'The first floor is open', x: 10, z: -140 };
    }
  }
  const api = { World, SITES, ROADS, KIND, GIFTS, COST, ODDS, TOWER, HALF, WAR_GOAL, height, shore, lushAt, SEA, snowAt, roadAt, trenchZ, site, seeded, smooth, clamp, turn, pull };
  if (typeof module !== 'undefined') module.exports = api; else root.Sim = api;
})(this);
