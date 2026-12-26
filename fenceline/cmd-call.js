// Command mode's fire from outside: mortars, an air strike and exploding drones. You call them, and so do the raiders.
// X is filled in by cmd.js, as for cmd-heavy.js.
(function (root) {
  'use strict';
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  // wait: seconds until the first one lands. cool: until you may call again. wide: how far off the spot they fall.
  const CALLS = {
    mortar: { name: 'Mortar fire', short: 'Mortars', cost: 110, n: 7, wait: 4.5, every: 0.55, wide: 5.5, cool: 55, load: 'mortar', need: 'barracks', note: 'Seven bombs around a spot. Good against people who stay put' },
    strike: { name: 'Air strike', short: 'Air strike', cost: 230, n: 7, wait: 6, every: 0.16, wide: 1, cool: 120, load: 'bomb', need: 'pad', note: 'A line of big bombs. Flattens houses' },
    drone: { name: 'Attack drone', short: 'Drone', cost: 75, n: 1, wait: 0, cool: 22, load: 'drone', need: 'barracks', note: 'Flies there and dives on a vehicle or a soldier. Can be shot down' }
  };
  const PACE = [0, 105, 62], SPEED = 13, SEES = 15; // how often raiders call, by level

  root.CCall = function (X) {
    const others = (s, side) => (side === 1 ? s.foes : s.men_).filter(o => !o.dead && !o.fly && !(o.bleed > 0));
    function why(s, kind) {
      const t = CALLS[kind], c = (s.calls || {})[kind] || 0; if (!s.builds.some(b => b.type === t.need && b.done >= 1)) return 'Needs a ' + X.BUILDS[t.need].name.toLowerCase();
      return X.truce(s) ? 'Not during the ceasefire' : c > s.t ? 'Ready in ' + Math.ceil(c - s.t) + ' s' : s.supply < t.cost ? 'Not enough supply' : '';
    }
    function launch(s, kind, x, z, side) {
      const t = CALLS[kind]; if (kind === 'drone') { const from = side === 1 ? X.home1 : X.home2; (s.drones = s.drones || []).push({ x: from.x, z: from.z, y: 5, tx: x, tz: z, side, t: 0, foe: 0, dir: Math.atan2(x - from.x, z - from.z), id: Math.floor(X.rnd(s) * 1e6) }); return; }
      const a = X.rnd(s) * 6.283, n = side === 1 ? t.n : 5, dx = Math.sin(a), dz = Math.cos(a); (s.falls = s.falls || []).push({ kind, x, z, dx, dz, side, n, left: n, t: t.wait });
    }
    function call(s, kind, x, z) { const w = why(s, kind); if (w) return w; const t = CALLS[kind]; s.supply -= t.cost; (s.calls = s.calls || {})[kind] = s.t + t.cool; launch(s, kind, x, z, 1); return ''; }
    // Raiders look for people who have stayed close together in one place, or for a vehicle, and shell them.
    function raiders(s) {
      const A = s.army, gap = PACE[A.level || 0]; if (!gap || X.truce(s)) return; if (A.calls === undefined) A.calls = 300; if (s.t < A.calls) return; A.calls = s.t + gap * (0.8 + X.rnd(s) * 0.4);
      const l = s.men_.filter(u => !u.dead && !u.fly && !u.in && !(u.bleed > 0)); let b = null, m = 0; for (const u of l) { const c = l.filter(o => dist(u, o) < 5), k = c.length + c.filter(o => !(o.v > 0.5)).length * 0.7 + (u.car ? 4 : 0); if (k > m) { m = k; b = u; } } if (!b || m < 5) return;
      const kind = b.car || X.rnd(s) < 0.35 ? 'drone' : 'mortar', q = X.squad(s, b.sq); launch(s, kind, b.x, b.z, 2); X.say(s, kind === 'drone' ? 'Raider drone coming in.' : 'Incoming mortars. Move.', true, { x: b.x, z: b.z }); if (q) X.V.call(s, 'incoming', b);
    }
    function land(s, f) { // the next bomb of a mortar or a strike
      const t = CALLS[f.kind], i = f.n - f.left; let x = f.x, z = f.z; if (f.kind === 'strike') { const k = (i - (f.n - 1) / 2) * 3.4; x += f.dx * k + (X.rnd(s) - 0.5) * t.wide; z += f.dz * k + (X.rnd(s) - 0.5) * t.wide; } else { const a = X.rnd(s) * 6.283, r = Math.sqrt(X.rnd(s)) * t.wide; x += Math.sin(a) * r; z += Math.cos(a) * r; }
      if (!i) X.W.dives(s, { x, z }, f.side, 1); X.blast(s, { x, z, fl: 9 }, t.load, f.side);
    }
    function fly(s, d, dt) {
      d.t += dt; const l = others(s, d.side); let to = { x: d.tx, z: d.tz }; let o = l.find(o => o.id === d.foe); if (!o && dist(d, to) < SEES) { let m = 1e9; for (const f of l) { if (f.in || dist(f, to) > SEES || !X.sight(s, d, f)) continue; const k = dist(f, d) + (f.car ? -30 : 0); if (k < m) { m = k; o = f; } } if (o) d.foe = o.id; } if (o) to = o;
      const g = dist(d, to), v = Math.min(g, SPEED * (o ? 1.15 : 1) * dt); if (g > 0.01) { d.x += (to.x - d.x) / g * v; d.z += (to.z - d.z) / g * v; d.dir = Math.atan2(to.x - d.x, to.z - d.z); } d.y = Math.min(5, 0.9 + Math.max(0, g - 0.6) * (o ? 0.45 : 1));
      // Anyone near with a rifle may bring it down.
      for (const u of l) { if (u.car || u.type || u.down > 0 || u.hurt || dist(u, d) > 17 || X.rnd(s) > 0.028 * dt * 1.6) continue; X.ev(s, 'shot', { x: u.x, z: u.z, tx: d.x, tz: d.z, gun: 'rifle', who: u.id, y: d.y }); X.ev(s, 'downed', { x: d.x, z: d.z, y: d.y }); return false; }
      if (g < 0.7 || d.t > 25) { X.blast(s, { x: d.x, z: d.z }, 'drone', d.side, o ? o.id : 0); return false; } return true;
    }
    function tick(s, dt) {
      if (s.army) raiders(s); if (X.truce(s)) { s.falls = s.drones = null; return; }
      if (s.falls && s.falls.length) { for (const f of s.falls) { const was = f.t; f.t -= dt; if (f.kind === 'strike' && was > 1.6 && f.t <= 1.6) X.ev(s, 'jet', { x: f.x, z: f.z, dx: f.dx, dz: f.dz }); if (f.kind === 'mortar' && was > 1.1 && f.t <= 1.1) X.ev(s, 'whistle', { x: f.x, z: f.z }); while (f.left && f.t <= 0) { land(s, f); f.left--; f.t += CALLS[f.kind].every; } } s.falls = s.falls.filter(f => f.left); }
      if (s.drones && s.drones.length) s.drones = s.drones.filter(d => fly(s, d, dt));
    }
    return { CALLS, call, why, tick };
  };
  if (typeof module === 'object') module.exports = root.CCall;
})(typeof window === 'object' ? window : globalThis);
