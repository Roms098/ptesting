// Command mode's riding: soldiers on tanks and jeeps and in helicopters. They walk there, climb on, shoot from it, get off, or go down with it.
// X is filled in by cmd.js, as for cmd-heavy.js.
(function (root) {
  'use strict';
  const O = Math.PI / 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // Seats in the vehicle's own directions: z is forwards, y the height of the seat, dir where the man looks. hid: inside, not seen.
  const SEATS = {
    tank: [{ x: 1.3, y: 1.12, z: -1.75, dir: O }, { x: -1.3, y: 1.12, z: -1.75, dir: -O }, { x: 0.45, y: 1.4, z: -2.35, dir: 2 * O }, { x: -0.45, y: 1.4, z: -2.35, dir: 2 * O }, { x: 1.3, y: 1.12, z: 1.5, dir: O }],
    jeep: [{ x: 0.62, y: 1.12, z: -0.75, dir: O }, { x: -0.62, y: 1.12, z: -0.75, dir: -O }, { x: 0.62, y: 1.12, z: -1.65, dir: O }, { x: -0.62, y: 1.12, z: -1.65, dir: -O }, { x: -0.45, y: 0.95, z: 0.55, dir: 0 }],
    heli: [{ x: 0.98, y: 1.1, z: 0.5, dir: O }, { x: -0.98, y: 1.1, z: 0.5, dir: -O }, { x: 0.3, y: 1.1, z: 0, dir: O, hid: 1 }, { x: -0.3, y: 1.1, z: 0, dir: -O, hid: 1 }, { x: 0, y: 1.1, z: -0.4, dir: 0, hid: 1 }]
  };
  const NAME = { tank: 'tank', jeep: 'jeep', heli: 'helicopter' };

  root.CRide = function (X) {
    const carOf = (s, id) => s.men_.find(u => u.id === id && u.car && !u.dead), isCar = q => !!X.ROLES[q.role].car, down = (s, c) => c.car !== 'heli' || X.landed(s, c) || (c.low || 0) >= 1;
    const taken = (s, id) => s.squads.reduce((n, q) => n + (q.ride === id ? X.men(s, q).length : 0), 0), room = (s, id) => 5 - taken(s, id);
    // A helicopter comes down where a tank could stand.
    function setDown(s, c) { c.land = 1; if (X.landed(s, c)) return; const p = X.flat(s, c.x, c.z) || c, q = X.squad(s, c.sq); c.to = { x: p.x, z: p.z }; if (q) { q.to = c.to; q.back = null; } }
    function board(s, ids, car) {
      const v = X.squad(s, car), c = v && isCar(v) && X.men(s, v)[0]; if (!c) return 'That is gone'; const l = ids.map(id => X.squad(s, id)).filter(q => q && q.ride !== c.id); if (l.some(isCar)) return 'Only soldiers can get on'; if (!l.length) return 'They are on it already';
      if (l.reduce((n, q) => n + X.men(s, q).length, 0) > room(s, c.id)) return 'No room. The ' + NAME[c.car] + ' takes 5';
      X.order(s, l.map(q => q.id), c.x, c.z); if (l.some(q => q.off)) return 'Land first'; for (const q of l) { q.ride = c.id; q.hold = true; } if (c.car === 'heli') setDown(s, c); else { c.to = v.to = { x: c.x, z: c.z }; c.path = null; } return '';
    }
    function drop(s, u, c) { const k = u.seat % 2 ? -1 : 1, a = c.dir, p = X.snap(s, c.x + Math.cos(a) * 2.7 * k - Math.sin(a) * (u.seat - 2) * 0.8, c.z - Math.sin(a) * 2.7 * k - Math.cos(a) * (u.seat - 2) * 0.8) || { x: c.x, z: c.z }; u.x = p.x; u.z = p.z; u.ride = 0; u.fly = 0; u.path = null; u.to = { x: p.x, z: p.z }; u.face2 = Math.atan2(u.x - c.x, u.z - c.z); }
    function leave(s, q) { const c = carOf(s, q.ride); for (const u of X.men(s, q)) if (u.ride && c) drop(s, u, c); q.ride = 0; q.off = null; if (c) q.to = { x: q.x, z: q.z }; }
    // ids: vehicles to empty, or riders. In the air this starts the landing.
    function alight(s, ids) {
      let n = 0; for (const id of ids) { const v = X.squad(s, id); if (!v) continue; const c = isCar(v) && X.men(s, v)[0], l = c ? s.squads.filter(q => q.ride === c.id) : v.ride ? [v] : []; for (const q of l) { n++; const o = carOf(s, q.ride); if (o && !down(s, o) && X.men(s, q).some(u => u.ride)) { setDown(s, o); q.off = { stay: 1 }; } else leave(s, q); } } return n ? '' : 'Nobody is on board';
    }
    // What an order means for people who are riding: kept on if their vehicle goes too, else off, after a landing if need be.
    function orders(s, l, x, z) {
      const cars = new Set(); for (const q of l) if (isCar(q)) for (const u of X.men(s, q)) { cars.add(u.id); u.land = 0; } return l.filter(q => { if (isCar(q) || !q.ride) return true; if (cars.has(q.ride)) { q.off = null; return false; } const c = carOf(s, q.ride); if (c && !down(s, c) && X.men(s, q).some(u => u.ride)) { setDown(s, c); q.off = { x, z }; return false; } leave(s, q); return true; });
    }
    function lower(s, u, dt) { const at = !u.to || dist(u, u.to) < 0.7; u.low = clamp((u.low || 0) + (u.land && at && !X.landed(s, u) ? dt : -dt) / 2, 0, 1); }
    function crash(s, c, l) { const air = c.car === 'heli' && !X.landed(s, c) && (c.low || 0) < 0.5; for (const u of l) { drop(s, u, c); const q = X.squad(s, u.sq); if (q) { q.ride = 0; q.off = null; q.to = { x: u.x, z: u.z }; } const dx = u.x - c.x, dz = u.z - c.z, d = Math.hypot(dx, dz) || 1, dead = air && X.rnd(s) < 0.7; X.harm(s, u, dead ? 999 : air ? 75 : 25 + X.rnd(s) * (c.car === 'tank' ? 45 : 55), dx / d, dz / d, dead ? 'crash' : 'blast'); X.W.knock(s, u, dx / d, dz / d, 0.8); } }
    function tick(s, dt) {
      const by = new Map(); for (const u of s.men_) if (u.ride && !u.dead) { const c = s.men_.find(o => o.id === u.ride && o.car); if (!c) { u.ride = u.fly = 0; continue; } if (c.dead) { by.set(c, (by.get(c) || []).concat(u)); continue; } const p = SEATS[c.car][u.seat], a = c.dir, sn = Math.sin(a), cs = Math.cos(a); u.x = c.x + cs * p.x + sn * p.z; u.z = c.z - sn * p.x + cs * p.z; u.v = 0; u.cov = 0; u.face2 = a + p.dir; if (c.v > 0.5) { u.still = 0; if (!u.aim) u.dir = u.face2; } } for (const [c, l] of by) crash(s, c, l);
      for (const q of s.squads) {
        if (!q.ride) continue; const c = carOf(s, q.ride), l = X.men(s, q).filter(u => !u.hurt); if (!c) { q.ride = 0; q.off = null; for (const u of l) if (!u.ride) u.to = { x: u.x, z: u.z }; q.to = { x: q.x, z: q.z }; continue; }
        if (q.off && down(s, c)) { const p = q.off; leave(s, q); if (!p.stay) X.order(s, [q.id], p.x, p.z); continue; } const wait = l.filter(u => !u.ride); if (!wait.length || q.off) continue; const ok = down(s, c), come = ok || c.land; q.seek = (q.seek || 0) - dt; const look = q.seek <= 0; if (look) q.seek = 0.6;
        for (const u of wait) {
          if (u.in || u.help || u.down > 0) continue; if (ok && c.v < 0.5 && dist(u, c) < 3.9) { const used = s.men_.filter(o => o.ride === c.id && !o.dead).map(o => o.seat); let k = 0; while (used.includes(k)) k++; if (k > 4) continue; u.ride = c.id; u.seat = k; u.fly = c.car === 'heli' ? 1 : 0; u.path = null; u.aim = 0; if (wait.length === 1) X.V.call(s, 'aboard', u); continue; }
          if (look && come) { const a = Math.atan2(u.x - c.x, u.z - c.z), p = X.snap(s, c.x + Math.sin(a) * 2.6, c.z + Math.cos(a) * 2.6); if (p) { u.to = p; q.to = p; } } else if (look && !come) u.to = { x: u.x, z: u.z };
        }
      }
    }
    return { SEATS, board, alight, orders, leave, drop, lower, down, room, tick, carOf };
  };
  if (typeof module === 'object') module.exports = root.CRide;
})(typeof window === 'object' ? window : globalThis);
