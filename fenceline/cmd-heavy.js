// Command mode's heavier rules: houses soldiers go into, tanks and helicopters, everything that explodes.
// X holds what these need from cmd.js, which fills it in after both files are read.
(function (root) {
  'use strict';
  const M = typeof module === 'object' ? require('./cmd-map.js') : root.CMap, { SIZE, homes, HQ, CAMP } = M;
  const hyp = Math.hypot, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), dist = (a, b) => hyp(a.x - b.x, a.z - b.z);
  const CARS = { tank: { hp: 900, speed: 4.6, turn: 1.5, range: 32, every: 6, load: 'shell', acc: 0.8, gun: 'coax' }, heli: { hp: 420, speed: 11, turn: 2.6, range: 27, every: 3.2, load: 'pod', acc: 0.7, gun: 'chin' } };
  // man: hurt to a person in the middle. armour: to a vehicle. build: to a building. r: how far it reaches. v: metres a second.
  const LOADS = { shell: { man: 70, armour: 190, build: 125, r: 2.8, v: 48 }, rocket: { man: 45, armour: 180, build: 90, r: 2.2, v: 30 }, pod: { man: 60, armour: 95, build: 65, r: 2.4, v: 34 }, nade: { man: 85, armour: 130, build: 45, r: 2.7, v: 11 }, mine: { man: 160, armour: 330, build: 0, r: 2.6, v: 1 } };
  const ROCKET = { range: 27, every: 5.5, acc: 0.72 };

  root.CHeavy = function (X) {
    const sideOf = u => u.kind === 'raider' || u.foe ? 2 : 1, enemies = (s, side) => side === 1 ? s.foes : s.men_, find = (s, side, id) => (side === 1 ? X.target : X.mark)(s, id), hurt = (s, side, o, dmg, dx, dz) => side === 1 ? X.wound(s, o, dmg, dx || 0, dz || 1, 0.6) : X.harm(s, o, dmg);
    // One soldier shouts at a time, and no squad talks over itself.
    const chat = (s, kind, u, at) => X.V.call(s, kind, u, at);
    function call(s, q, u, f) { if (!f || f.type || s.t - (q.met === undefined ? -99 : q.met) < 25) return; q.met = s.t; chat(s, f.car || (f.in ? 'house' : s.army ? 'contact' : 'dead'), u, f); }

    // ---------- houses ----------
    const ruins = s => { const out = new Set(); (s.houses || []).forEach((h, i) => { if (h.hp <= 0) for (const c of homes[i].cells) out.add(c); }); return out; };
    const within = (s, i) => s.men_.concat(s.army ? s.foes : []).filter(u => u.in === i + 1 && !u.dead), doorOf = (s, i) => X.snap(s, homes[i].out.x, homes[i].out.z);
    // Everyone in a house takes a window on the side the enemy is on.
    const goal = (s, u) => { const q = squadOf(s, u); return q && q.house === u.in && !u.hurt ? Math.min(q.fl || 0, homes[u.in - 1].floors - 1) : 0; }, squadOf = (s, u) => (sideOf(u) === 1 ? s.squads : s.army ? s.army.squads : []).find(q => q.id === u.sq), high = u => (u.in && u.fl || 0) * 4;
    function stations(s, i, side) { const h = homes[i], t = (side === 1 ? X.threat(s, h.x, h.z) : X.facing(s, h)), w = M.slots(h).map(p => ({ p, k: p.dx * t.x + p.dz * t.z + (p.x * t.x + p.z * t.z) * 0.05 })).sort((a, b) => b.k - a.k), n = [0, 0, 0]; within(s, i).sort((a, b) => a.id - b.id).forEach(u => { const p = w[n[goal(s, u)]++ % w.length].p; u.slot = { x: h.x + p.x, z: h.z + p.z }; u.face2 = Math.atan2(p.dx, p.dz); }); }
    // floor: which one to take, from 0. Left out, each squad takes the highest with room for it.
    function enter(s, ids, i, floor) {
      const h = homes[i], l = ids.map(id => X.squad(s, id)).filter(q => q && !X.men(s, q).some(u => u.car)); if (!l.length) return 'Vehicles cannot go in'; if (s.houses[i].hp <= 0) return 'That house is a ruin'; if (within(s, i).some(u => sideOf(u) === 2)) return 'Raiders are inside. Clear them out first'; const p = doorOf(s, i); if (!p) return 'They cannot get there';
      const room = Array(h.floors).fill(h.room); for (const q of s.squads) if (q.house === i + 1 && !l.includes(q)) room[Math.min(q.fl || 0, h.floors - 1)] -= X.men(s, q).length;
      let n = 0; for (const q of l) { const m = X.men(s, q); let fl = floor === undefined ? h.floors - 1 : Math.min(floor, h.floors - 1); if (floor === undefined) while (fl >= 0 && room[fl] < m.length) fl--; if (fl < 0 || room[fl] < m.length) continue; room[fl] -= m.length; n++; Object.assign(q, { to: { x: p.x, z: p.z }, house: i + 1, fl, focus: 0, job: 0, back: null, hold: true }); for (const u of m) { if (u.in === i + 1) u.shift = 0; else { u.to = { x: p.x, z: p.z }; u.path = null; } } } return n ? '' : 'There is no room left ' + (floor === undefined ? 'inside' : 'on that floor');
    }
    function occupy(s, q, i) { const p = doorOf(s, i); if (!p || s.houses[i].hp <= 0) return; q.house = i + 1; q.fl = Math.min(1, homes[i].floors - 1); q.to = { x: p.x, z: p.z }; q.pause = 0; for (const u of X.crew(s, q)) { u.to = { x: p.x, z: p.z }; u.path = null; } }
    // Near the right door: step inside.
    function arrive(s, u, q) { if (!q || !q.house || u.hurt || dist(u, q.to) > 1.7) return false; const i = q.house - 1; if (s.houses[i].hp <= 0 || within(s, i).some(o => sideOf(o) !== sideOf(u))) { q.house = 0; return false; } u.in = q.house; u.fl = u.up = 0; u.via = 0; u.path = null; stations(s, i, sideOf(u)); if (within(s, i).length === 1) chat(s, 'inside', u); return true; }
    function indoors(s, u, q, speed, dt) {
      const h = homes[u.in - 1], stay = q && q.house === u.in && !u.hurt; if (stay) { u.shift = (u.shift || 0) - dt; if (u.shift <= 0) { u.shift = 3; stations(s, u.in - 1, sideOf(u)); } if (u.out) { u.out = 0; u.via = 0; } } else if (!u.out) { u.out = 1; u.via = 0; }
      const speedIn = speed * 0.8, go = (x, z) => { const dx = x - u.x, dz = z - u.z, d = hyp(dx, dz), l = Math.min(d, speedIn * dt); if (d > 0.05) { u.x += dx / d * l; u.z += dz / d * l; u.dir += clamp(turnTo(u.dir, Math.atan2(dx, dz)), -dt * 9, dt * 9); u.v = l / dt; } else u.v = 0; return d; };
      const want = goal(s, u), fl = u.fl || 0; if (u.climb || (fl !== want && (u.via || u.out))) { // up or down one flight at a time; a new order waits for the landing
        if (!u.climb) { const up = want > fl, f = M.steps(up ? fl : fl - 1); if (go(h.x + (up ? f.foot : f.head), h.z + f.z) < 0.3) u.climb = { to: up ? fl + 1 : fl - 1, t: 0 }; return false; }
        const c = u.climb, up = c.to > fl, f = M.steps(up ? fl : c.to), a = up ? f.foot : f.head, b = up ? f.head : f.foot; c.t = Math.min(1, c.t + dt * speedIn / 4.2); u.x = h.x + a + (b - a) * c.t; u.z = h.z + f.z; u.up = fl + (c.to - fl) * c.t; u.v = speedIn; u.dir = Math.atan2(b - a, 0); if (c.t >= 1) { u.fl = u.up = c.to; u.climb = null; } return false;
      }
      if (fl && !u.out) u.via = 1; const to = !u.via ? h.step : u.out ? h.out : u.slot || h, d = go(to.x, to.z);
      if (d > 0.3) return false; if (!u.via) { u.via = 1; return false; } if (!u.out) return true; const p = doorOf(s, h.i) || u; u.in = 0; u.out = 0; u.fl = u.up = 0; u.climb = null; u.x = p.x; u.z = p.z; u.path = null; return false;
    }
    function batter(s, i, dmg, side) {
      const b = s.houses[i], h = homes[i]; if (b.hp <= 0) return; b.hp -= dmg; if (b.hp > 0) return; b.hp = 0; X.touch(s); if (side === 1) X.ruined(s, h); X.ev(s, 'ruin', { x: h.x, z: h.z, i }); const l = within(s, i), fell = {}; for (const u of l) fell[u.id] = u.fl || 0; for (const q of s.squads.concat(s.army ? s.army.squads : [])) if (q.house === i + 1) q.house = 0;
      for (const u of l) { u.in = 0; u.out = 0; u.fl = u.up = 0; u.climb = null; u.path = null; u.to = { x: u.x, z: u.z }; if (sideOf(u) === 1) X.harm(s, u, 40 + X.rnd(s) * 50 + (fell[u.id] || 0) * 12); else X.wound(s, u, 40 + X.rnd(s) * 50 + (fell[u.id] || 0) * 12, 0, 1, 0); } if (l.length) X.say(s, 'A house came down on ' + (sideOf(l[0]) === 1 ? 'your men.' : 'the raiders.'), sideOf(l[0]) === 1, { x: h.x, z: h.z });
    }

    // ---------- explosions ----------
    function blast(s, p, kind, side, hit) { // side: who set it off. Their own people are spared.
      const L = LOADS[kind], home = homes.find(h => s.houses[h.i].hp > 0 && X.gap(h, p) < 0.7), fl = home ? Math.min(p.fl || 0, home.floors - 1) : 0; if (!home) X.V.near(s, 'blast', 3 - side, p, '', 9); X.ev(s, 'boom', { x: p.x, z: p.z, kind, r: L.r, fl, home: home ? home.i + 1 : 0 });
      for (const o of enemies(s, side).slice()) { if (o.dead) continue; if (o.car === 'heli' && o.id !== hit) continue; const d = dist(o, p) - (o.car ? 1.2 : 0); if (d > L.r || (o.in && L.man)) continue; const k = 1 - Math.max(0, d) / L.r * 0.75; hurt(s, side, o, o.car ? L.armour * (o.id === hit || d < 0.6 ? 1 : 0.4 * k) : L.man * k * (o.cov ? 0.7 : 1), o.x - p.x, o.z - p.z); }
      if (side === 2) for (const t of s.trucks) if (dist(t, p) < L.r + 1) t.hp -= L.armour * 0.7;
      if (home) { // it goes off inside: people on that floor get the worst of it, a grenade reaches no other
        const b = s.houses[home.i]; for (const o of within(s, home.i)) if (sideOf(o) !== side && !(kind === 'nade' && Math.round(o.up || 0) !== fl)) hurt(s, side, o, L.man * (dist(o, p) < L.r && Math.round(o.up || 0) === fl ? 0.45 : 0.12));
        X.V.near(s, 'blast', 3 - side, p, '', 14); if (L.build) { b.n = (b.n || 0) + 1; (b.marks = b.marks || []).push({ x: clamp(p.x - home.x, -home.hw, home.hw), z: clamp(p.z - home.z, -home.hd, home.hd), fl, r: kind === 'nade' ? 0.8 : 1.25 }); if (b.marks.length > 8) b.marks.shift(); }
        batter(s, home.i, L.build, side); if (b.hp > 0 && b.hp < home.hp / 2 && L.build && !(b.fire > 0)) { b.fire = 18; if (within(s, home.i).some(o => sideOf(o) === 1)) X.say(s, 'The house is on fire. Get them out.', true, home); }
      }
      for (const b of s.builds.slice()) if ((side === 1) === !!b.foe && b.done > 0) { const g = X.gap(b, p); if (g < L.r * 0.55) X.smash(s, b, L.build * (1 - g / L.r) * (b.type === 'hq' || b.type === 'camp' ? 0.2 : 1)); }
    }
    function launch(s, u, f, kind, side, acc, spread) { // at a vehicle a hit follows it; otherwise it lands close by
      if (X.truce(s)) return; const L = LOADS[kind], d = dist(u, f), sure = !!f.car && X.rnd(s) < acc, off = sure ? 0 : f.car ? 1.6 + X.rnd(s) * 2 : spread * (0.3 + d / 30) * X.rnd(s), a = X.rnd(s) * 6.28; s.shells.push({ k: kind, side, x: u.x, z: u.z, tx: f.x + Math.cos(a) * off, tz: f.z + Math.sin(a) * off, t: 0, T: Math.max(0.12, d / L.v), hit: sure ? f.id : 0, up: u.car === 'heli' ? 1 : 0, fl: f.in && f.fl || 0, air: f.car === 'heli' ? 1 : 0 }); X.ev(s, 'launch', { x: u.x, z: u.z, kind, who: u.id, dx: (f.x - u.x) / (d || 1), dz: (f.z - u.z) / (d || 1) });
    }
    // Once a second a burning house loses some of itself and hurts whoever is in it.
    function fires(s, dt) { s.houses.forEach((b, i) => { if (!(b.fire > 0)) return; const was = Math.ceil(b.fire); b.fire -= dt; if (b.hp <= 0) { b.fire = 0; return; } if (Math.ceil(b.fire) === was) return; const l = within(s, i); if (l[0]) chat(s, 'fire', l[0]); for (const o of l) hurt(s, 3 - sideOf(o), o, 2.5); batter(s, i, 4, 0); }); }
    function fly(s, dt) { if (!s.shells.length) return; for (const p of s.shells.slice()) { p.t += dt; const f = p.hit && enemies(s, p.side).find(o => o.id === p.hit && !o.dead); if (f) { p.tx = f.x; p.tz = f.z; } if (p.t >= p.T) { p.done = 1; if (p.air && !f) { X.ev(s, 'puff', { x: p.tx, z: p.tz }); continue; } blast(s, { x: p.tx, z: p.tz, fl: p.fl }, p.k, p.side, p.hit); } } s.shells = s.shells.filter(p => !p.done); }
    function mines(s) { if (X.truce(s)) return; for (const b of s.builds) if (b.type === 'mine' && b.done >= 1) { const f = s.foes.find(f => !f.dead && f.car !== 'heli' && !f.in && dist(f, b) < (f.car ? 1.7 : 0.9)); if (!f) continue; s.builds = s.builds.filter(o => o !== b); X.touch(s); blast(s, b, 'mine', 1, f.id); return; } }
    // A grenade for people behind something. The squad then has to wait a while.
    function toss(s, q, u, side) { if (X.truce(s) || q.nade > 0 || u.v > 1) return; let f = null, m = 15; for (const o of enemies(s, side)) { if (o.dead || o.car === 'heli' || !(o.cov || o.in || o.car)) continue; if (o.in && o.fl) continue; const d = dist(o, u); if (d > (o.car ? 2 : 5) && d < m && X.sight(s, u, o)) { m = d; f = o; } } if (!f) return; q.nade = 15 + X.rnd(s) * 8; launch(s, u, f, 'nade', side, 0.7, 1.6); chat(s, 'nade', u); }
    function rocketeer(s, q, u, side, dt) { // true while a rocket is the right weapon
      if (u.hurt || X.truce(s)) return false; u.rkt = Math.max(0, (u.rkt || 0) - dt); if ((u.scan = (u.scan || 0) - dt) <= 0) { u.scan = 0.4; u.big = 0; let m = ROCKET.range; const t = q.focus && find(s, side, q.focus); if (t && (t.car || t.type || t.in) && dist(t, u) < m && X.sight(s, u, t)) u.big = t.id; if (!u.big) for (const o of enemies(s, side)) { if (o.dead || !(o.car || o.in)) continue; const d = dist(o, u) + (o.car ? 0 : 8); if (d < m && X.sight(s, u, o)) { m = d; u.big = o.id; } } if (!u.big) for (const b of s.builds) { if ((side === 1) !== !!b.foe || X.BUILDS[b.type].wall || b.done < 1) continue; const d = dist(b, u) + 6; if (d < m && X.sight(s, u, b)) { m = d; u.big = b.id; } } }
      const f = u.big && find(s, side, u.big); if (!f || (side === 1 && q.ammo < 20)) return false; if (u.v < 0.3) u.dir = Math.atan2(f.x - u.x, f.z - u.z); u.gun = 'rocket'; if (u.rkt > 0 || u.v > 0.3 || u.still < 0.5 || dist(u, f) < 4) return true; u.rkt = ROCKET.every * (0.85 + X.rnd(s) * 0.3); if (side === 1) { q.ammo -= 20; } chat(s, 'rocket', u); launch(s, u, f, 'rocket', side, ROCKET.acc, 1.4); return true;
    }

    // ---------- tanks and helicopters ----------
    const ringFind = (x, z, ok) => { for (const [i, j] of X.RINGS) { const px = clamp(x + i, -87, 87), pz = clamp(z + j, -87, 87), c = M.cell(px, pz); if (ok(c)) return { x: M.cx(c), z: M.cz(c) }; } return null; };
    function spot(s, car, x, z) { x = clamp(x, -86, 86); z = clamp(z, -86, 86); if (car === 'heli') return { x, z }; const ex = X.G(s).ex.tank, d = X.toPoint(s, 'tank', M.cell(M.BAY.x, M.BAY.z), true); return ringFind(x, z, c => ex[c] >= 0 && ex[c] < 5 && d[c] < X.FAR); }
    function outfit(s, u, car, x, z) { const t = CARS[car], p = spot(s, car, x, z) || { x, z }; const hp = Math.round(t.hp * (sideOf(u) === 2 ? 0.7 : 1)); Object.assign(u, { car, hp, max: hp, x: p.x, z: p.z, to: null, dir: sideOf(u) === 1 ? Math.PI : -Math.PI / 2, gunDir: 0, load: 1.5, v: 0 }); u.gunDir = u.dir; delete u.cov; }
    function roll(s, u, dt) { // a tank's way there: turn on the spot, then drive
      const t = CARS.tank, ex = X.G(s).ex.tank, to = u.to; if (!to || dist(u, to) < 1) { u.v = Math.max(0, u.v - dt * 7); return; } const here = M.cell(u.x, u.z), direct = dist(u, to) < 14 && X.clear(ex, u, to.x, to.z, 4);
      if (!u.path || (u.path.t -= dt) <= 0) { const d = X.toPoint(s, 'tank', M.cell(to.x, to.z)); let r = direct ? to : X.downhill(d, ex, u).to; if (!r && d[here] >= X.FAR) { r = ringFind(u.x, u.z, c => d[c] < X.FAR); if (r) { u.x += (r.x - u.x) * 0.5; u.z += (r.z - u.z) * 0.5; } } u.path = { t: 0.3, to: r || u }; }
      const p = u.path.to, k = dist(u, p); if (k < 0.05) { u.v = 0; u.path = null; return; } const e = turnTo(u.dir, Math.atan2(p.x - u.x, p.z - u.z)); u.dir += clamp(e, -dt * t.turn, dt * t.turn); const want = Math.abs(e) > 0.6 ? 0 : t.speed * (Math.abs(e) > 0.25 ? 0.6 : 1); u.v += clamp(want - u.v, -dt * 8, dt * 3); const l = Math.min(k, u.v * dt), nx = u.x + (p.x - u.x) / k * l, nz = u.z + (p.z - u.z) / k * l; const ok = (x, z) => ex[here] < 0 || ex[M.cell(x, z)] >= 0; if (ok(nx, nz)) { u.x = nx; u.z = nz; } else if (ok(nx, u.z) && Math.abs(nx - u.x) > 0.001) u.x = nx; else if (ok(u.x, nz) && Math.abs(nz - u.z) > 0.001) u.z = nz; else { u.v = 0; u.path = null; }
      if (u.v > 1) { const b = X.G(s).at.get(M.cell(u.x, u.z)); if (b && (b.type === 'sand' || b.type === 'wire')) X.smash(s, b, 999); if (!X.truce(s)) for (const o of enemies(s, sideOf(u))) if (!o.dead && !o.car && !o.in && dist(o, u) < 1.5) hurt(s, sideOf(u), o, 260 * dt, Math.sin(u.dir), Math.cos(u.dir)); }
    }
    function hover(s, u, dt) { const t = CARS.heli, to = u.to, d = to ? dist(u, to) : 0; if (d > 0.6) { const e = turnTo(u.dir, Math.atan2(to.x - u.x, to.z - u.z)); u.dir += clamp(e, -dt * t.turn, dt * t.turn); u.v += clamp(Math.min(t.speed * (Math.abs(e) > 1 ? 0.35 : 1), 1 + d * 1.1) - u.v, -dt * 9, dt * 6); const l = Math.min(d, u.v * dt); u.x += (to.x - u.x) / d * l; u.z += (to.z - u.z) / d * l; } else u.v = 0; }
    const landed = (s, u) => u.v < 0.3 && s.builds.some(b => b.type === 'pad' && b.done >= 1 && X.gap(b, u) === 0);
    function drive(s, u, q, dt) {
      const t = CARS[u.car], side = sideOf(u), rounds = side === 1 ? q.ammo : 1e9; u.car === 'tank' ? roll(s, u, dt) : hover(s, u, dt); u.flinch = Math.max(0, (u.flinch || 0) - dt); u.load -= dt; u.cool -= dt; u.look -= dt; if (X.truce(s)) { u.aim = 0; u.gunDir += clamp(turnTo(u.gunDir, u.dir), -dt * 1.9, dt * 1.9); return; } if (u.car === 'heli' && landed(s, u)) return;
      if (u.look <= 0) { // vehicles first, then people, then buildings
        u.look = 0.35; let m = 1e9; u.aim = 0; const f = q.focus && find(s, side, q.focus); if (q.focus && !f) q.focus = 0; if (f && dist(f, u) < t.range && X.sight(s, u, f)) u.aim = f.id; else { for (const o of enemies(s, side)) { if (o.dead) continue; const d = dist(o, u); if (d > t.range) continue; const v = d - (o.car ? 14 : 0) + (o.hurt ? 6 : 0); if (v < m && X.sight(s, u, o)) { m = v; u.aim = o.id; } } if (!u.aim) for (const b of s.builds) { if ((side === 1) !== !!b.foe || X.BUILDS[b.type].wall || b.done < 1) continue; const d = dist(b, u); if (d < (b.type === 'hq' || b.type === 'camp' ? 22 : t.range) && d < m && X.sight(s, u, b)) { m = d; u.aim = b.id; } } } if (u.aim && side === 1) call(s, q, u, find(s, side, u.aim));
      }
      const f = u.aim && find(s, side, u.aim), want = f ? Math.atan2(f.x - u.x, f.z - u.z) : u.dir, e = turnTo(u.gunDir, want); u.gunDir += clamp(e, -dt * 1.9, dt * 1.9); if (u.car === 'heli') { u.gunDir = f ? want : u.dir; if (f && u.v < 3) u.dir += clamp(turnTo(u.dir, want), -dt * 2, dt * 2); } if (!f || Math.abs(e) > 0.2 && u.car === 'tank') return;
      const big = !!(f.car || f.type || f.in || f.load !== undefined); if (u.load <= 0 && rounds >= 8 && (u.car === 'tank' || big || X.rnd(s) < dt * 0.4) && !(u.car === 'tank' && f.car === 'heli')) { u.load = t.every * (0.9 + X.rnd(s) * 0.2); if (side === 1) q.ammo -= 8; launch(s, u, f, t.load, side, t.acc, 2); }
      if (!f.type && f.car !== 'tank' && u.cool <= 0 && rounds >= 1 && dist(u, f) < X.GUNS[t.gun].range) { u.cool = X.GUNS[t.gun].every * (0.85 + X.rnd(s) * 0.3); if (side === 1) q.ammo--; X.shoot(s, u, f, t.gun, u.v > 2 ? 0.7 : 1, u.id); }
    }
    function service(s, q, u, dt) { // rounds and repairs at the right place
      const full = u.car === 'tank' ? 300 : 320, d = X.depotsFor(s, q).find(d => X.gap(d, u) < (d.type === 'pad' ? 0.5 : d.type === 'hq' ? 14 : 12)), home = u.car === 'heli' ? landed(s, u) || (d && d.type === 'hq' && u.v < 0.3) : u.v < 0.5 && s.builds.some(b => b.done >= 1 && !b.foe && (b.type === 'factory' || b.type === 'hq') && X.gap(b, u) < 9);
      if (d && (u.car === 'tank' || u.v < 0.3) && q.ammo < full) q.ammo = Math.min(full, q.ammo + dt * full / 11); if (home) u.hp = Math.min(u.max, u.hp + dt * 22); if (q.ammo > full * 0.5) q.warned = 0; if (q.ammo < 30 && !q.back) { if (!q.warned) { q.warned = 1; X.say(s, (u.car === 'tank' ? 'Tank ' : 'Helicopter ') + q.n + (u.car === 'tank' ? ' is low on ammunition.' : ' is flying home to rearm.'), u.car === 'tank', u); } if (u.car === 'heli') { const p = X.nearest(X.depotsFor(s, q), u), b = q.to || u; if (p) { q.back = { x: b.x, z: b.z }; q.to = { x: p.x, z: p.z }; u.to = { x: p.x, z: p.z }; } } }
    }
    function mend(s, q, l, m, dt) { const u = s.men_.find(u => u.car && !u.dead && u.hp < u.max * 0.98 && u.v < 0.5 && dist(u, m) < 6.5 && (u.car === 'tank' || landed(s, u))); if (!u || s.foes.some(f => !f.dead && dist(f, m) < 9)) return false; for (const o of l) if (o.v < 0.3) { o.dir = Math.atan2(u.x - o.x, u.z - o.z); o.work = 1; u.hp = Math.min(u.max, u.hp + dt * 9); if (X.rnd(s) < dt * 0.8) X.ev(s, 'fix', { x: u.x, z: u.z }); } return l.every(o => dist(o, o.to || o) < 1); }
    // The raiders' tanks come after a few minutes, their helicopter later. They have a fund of their own, filled each time the commander thinks.
    function motorPool(s) { const A = s.army, n = role => A.squads.filter(q => q.role === role).length, want = s.t > 600 && n('heli') < 1 && (A.flown || 0) < s.t / 600 ? 'heli' : s.t > 400 && n('tank') < (s.t > 780 ? 2 : 1) ? 'tank' : ''; const cost = want ? X.RAIDERS[want].cost : 0; A.motor = Math.min(400, (A.motor === undefined ? 215 : A.motor) + 2.5 / 60 * X.levelOf(s).motor); if (!want || A.motor + Math.max(0, A.supply - 400) < cost) return; const from = Math.min(A.motor, cost); A.motor -= from; A.supply -= cost - from; if (want === 'heli') A.flown = (A.flown || 0) + 1; X.raiders(s, want, CAMP.x - 9, CAMP.z + (want === 'tank' ? 0 : 6)); X.say(s, want === 'tank' ? 'The raiders have a tank.' : 'The raiders have a helicopter.', true, CAMP); }

    return { CARS, LOADS, ruins, within, doorOf, high, enter, occupy, arrive, indoors, batter, blast, fires, fly, mines, toss, rocketeer, call, spot, outfit, drive, service, mend, motorPool };
  };
  if (typeof module === 'object') module.exports = root.CHeavy;
})(typeof module === 'object' ? {} : this);
