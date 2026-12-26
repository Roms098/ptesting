// Command mode's injuries: people jerk when shot, limp, are knocked down by explosions, dive from grenades, and when shot down
// they bleed and crawl until a mate or a medic drags them behind something and gets them up again.
// X is filled in by cmd.js, as for cmd-heavy.js.
(function (root) {
  'use strict';
  const BLEED = 38, SAVES = 2, dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), human = u => !u.car && (!u.kind || u.kind === 'raider');

  root.CWounds = function (X) {
    const pace = u => u.leg > 0 ? 0.62 : 1, steady = u => u.arm > 0 ? 0.7 : 1, busy = u => u.down > 0 || u.help || u.patch;
    // Shot and still standing: a jerk, and sometimes a wound that slows him or spoils his aim until it heals.
    function shot(s, u, dx, dz) { if (!human(u)) return; u.flinch = 0.28; u.jolt = Math.atan2(dx || 0, dz || 0); const k = X.rnd(s); if (k < 0.2) u.leg = 50; else if (k < 0.36) u.arm = 50; }
    // Thrown by a blast. k: how hard, 0 to 1. blow is where he was, for the drawing.
    function knock(s, u, dx, dz, k, dive) {
      if (!human(u) || u.ride) return; const far = dive ? 1 : u.dead ? 1 + k * 2.2 : 0.4 + k * 1.3, ex = X.G(s).ex.man, x0 = u.x, z0 = u.z; if (!u.in) for (let i = 1; i <= 6; i++) { const x = x0 + dx * far * i / 6, z = z0 + dz * far * i / 6, c = X.cell(x, z); if (Math.abs(x) > 88 || Math.abs(z) > 88 || !(ex[c] >= 0)) break; u.x = x; u.z = z; }
      u.blow = { x: u.x - x0, z: u.z - z0, t: s.t, k: dive ? 0 : k }; u.v = 0; u.path = null; u.patch = 0; if (dive) u.dir = Math.atan2(dx, dz); u.dive = dive ? 1 : 0; if (!u.dead) u.down = Math.max(u.down || 0, dive || 1 + k * 1.2 + X.rnd(s) * 0.4); else u.fall = Math.atan2(dx, dz);
    }
    function dives(s, p, side, T) { for (const o of side === 1 ? s.foes : s.men_) { if (o.dead || !human(o) || o.in || o.ride || o.bleed || o.down > 0) continue; const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz); if (d < 3.7 && X.rnd(s) < 0.6) knock(s, o, d > 0.1 ? dx / d : 1, d > 0.1 ? dz / d : 0, 0, T + 0.9); } }
    // Would he die? Most who are shot go down instead and can still be saved, a few times.
    function saved(s, u, how) {
      if (u.kind || u.car || u.hp < -30 || how === 'crash' || (u.downs || 0) >= SAVES || X.rnd(s) > (how === 'blast' ? 0.4 : 0.8)) return false; fall(s, u); return true;
    }
    function fall(s, u) { u.hp = 8; u.bleed = BLEED - (u.downs || 0) * 8; u.hurt = true; u.down = 0; u.path = null; u.bed = null; u.aim = 0; u.help = u.patch = 0; u.fallen = s.t; const m = X.men(s, X.squad(s, u.sq) || {}).filter(o => !o.hurt); if (!s.cry || s.t - s.cry > 5) { s.cry = s.t; X.V.call(s, 'help', u); } if (m.length) X.V.near(s, 'down', 1, m[0], X.V.nameOf(u)); }
    const foesNear = (s, p, r) => s.foes.some(f => !f.dead && dist(f, p) < r && X.sight(s, f, p));
    // The nearest place that is behind something or out of sight.
    function shelter(s, p) { const t = X.threat(s, p.x, p.z), ex = X.G(s).ex.man; let b = null, m = 1e9; for (const [i, j, r] of X.RINGS) { if (r > 9 || r < 1.5) continue; const x = p.x + i, z = p.z + j, c = X.cell(x, z); if (!(ex[c] >= 0 && ex[c] < 5)) continue; const v = r - X.cover(s, x, z, t) * 5 - (i * t.x + j * t.z < 0 ? 1 : -2); if (v < m && X.clear(ex, p, x, z, 5) && (v < 0 || !foesNear(s, { x, z }, 34))) { m = v; b = { x, z }; } } return b; }
    // Medics from far away, else a mate who is close. One helper each.
    function helper(s, p) { let b = null, m = 1e9; for (const u of s.men_) { if (u.dead || u.car || u.hurt || u.ride || u.help || u.down > 0 || (u.in || 0) !== (p.in || 0) || (u.in && Math.round(u.up || 0) !== Math.round(p.up || 0))) continue; const q = X.squad(s, u.sq); if (!q || q.ride) continue; const med = q.role === 'med', d = dist(u, p); if (d > (med ? 45 : 13)) continue; const v = med ? d * 0.45 : d; if (v < m) { m = v; b = u; } } return b; }
    function free(s, u, p) { u.help = u.patch = 0; u.path = null; u.haven = null; if (p) { p.drag = 0; p.nurse = 0; } }
    function care(s, u, p, dt) { // u helps p: go there, drag him if they are in the open, then patch him up
      const med = (X.squad(s, u.sq) || {}).role === 'med', d = dist(u, p), go = (to, v) => { if (!u.in) return X.travel(s, u, to, v, dt, {}); const k = dist(u, to); if (k < 0.2) return true; const l = Math.min(k, v * dt); u.x += (to.x - u.x) / k * l; u.z += (to.z - u.z) / k * l; u.dir = Math.atan2(to.x - u.x, to.z - u.z); u.v = v; return false; };
      if (u.haven) { // walking backwards, the wounded man by the collar
        const k = dist(u, u.haven); if (k < 0.4 || (u.tug = (u.tug || 0) + dt) > 12) { u.haven = null; u.calm = 1; p.drag = 0; return; } go(u.haven, 1.7); if (dist(u, u.haven) < 0.4) u.v = 0; const a = Math.atan2(p.x - u.x, p.z - u.z); p.x = u.x + Math.sin(a) * 1.15; p.z = u.z + Math.cos(a) * 1.15; p.dir = u.dir = a; p.drag = u.id; return;
      }
      if (d > 1.15) { u.patch = 0; go(p, 3.9); return; } u.v = 0; u.dir = Math.atan2(p.x - u.x, p.z - u.z); if (!u.calm && !u.in) { u.calm = 1; if (foesNear(s, p, 36)) { u.haven = shelter(s, p); u.tug = 0; if (u.haven) { X.V.call(s, 'drag', u, X.V.nameOf(p)); return; } } }
      u.patch = p.id; p.nurse = (p.nurse || 0) + dt / (med ? 3.2 : 6.4); if (p.nurse >= 1) { p.bleed = 0; p.downs = (p.downs || 0) + 1; p.hp = med ? 62 : 40; p.down = 0.9; p.fallen = 0; p.leg = 40; p.hurt = s.builds.some(b => b.type === 'medic' && b.done >= 1); const q = X.squad(s, p.sq); if (q && q.to) p.to = { x: q.to.x + X.rnd(s) * 2 - 1, z: q.to.z + X.rnd(s) * 2 - 1 }; X.V.call(s, 'saved', u, X.V.nameOf(p)); X.ev(s, 'fix', { x: p.x, z: p.z }); free(s, u, p); }
    }
    // Smoke: thrown between the squad and whoever threatens it. Nobody sees through, both sides alike.
    const COVER = 4.2, LASTS = 20;
    function smoke(s, ids) { let why = 'No soldiers to throw it', n = 0; for (const id of ids) { const q = X.squad(s, id), l = q && !X.ROLES[q.role].car ? X.men(s, q).filter(u => !u.hurt && !u.in && !u.fly && !(u.down > 0)) : []; if (!l.length) { if (q && q.house) why = 'Not from inside a house'; continue; } if (q.smk > s.t) { why = 'Smoke ready in ' + Math.ceil(q.smk - s.t) + ' s'; continue; } q.smk = s.t + 45; n++; const m = X.middle(s, q), t = X.threat(s, m.x, m.z); X.V.call(s, 'smoke', l[0]); (s.smokes = s.smokes || []); for (const k of [-1, 1]) { const p = { x: m.x + t.x * 8.5 - t.z * 3 * k, z: m.z + t.z * 8.5 + t.x * 3 * k, t: 0 }; s.smokes.push(p); X.ev(s, 'smoke', { x: p.x, z: p.z, fx: l[0].x, fz: l[0].z }); } } return n ? '' : why; }
    function hidden(s, a, b) { const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz || 1; if (l < 9) return false; for (const p of s.smokes) { if (p.t < 1.2 || p.t > LASTS - 2) continue; const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l)), x = a.x + dx * k - p.x, z = a.z + dz * k - p.z; if (x * x + z * z < COVER * COVER * 0.75) return true; } return false; }
    function tick(s, dt) {
      if (s.smokes && s.smokes.length) { for (const p of s.smokes) { p.t += dt; p.x += dt * 0.06; } s.smokes = s.smokes.filter(p => p.t < LASTS); }
      for (const u of s.men_.concat(s.army ? s.foes : [])) { if (u.dead || !human(u)) continue; if (u.down > 0) u.down -= dt; if (!u.kind) u.flinch = Math.max(0, (u.flinch || 0) - dt); if (u.hp > 85) u.leg = u.arm = 0; else { if (u.leg > 0) u.leg -= dt; if (u.arm > 0) u.arm -= dt; } }
      for (const p of s.men_) {
        if (p.dead || !(p.bleed > 0)) continue; const h = s.men_.find(u => u.help === p.id && !u.dead); p.v = 0; if (!h || !h.patch) p.bleed -= dt; if (p.bleed <= 0) { if (h) free(s, h, p); X.die(s, p); continue; }
        if (!h) { p.drag = 0; if (s.t - p.fallen > 1.3) { const u = helper(s, p); if (u) { u.help = p.id; u.calm = 0; u.haven = null; u.path = null; u.aim = 0; } else if (!p.in && foesNear(s, p, 40) || p.crawled === undefined || p.crawled < 3) crawl(s, p, dt); } }
        else if (p.drag && (p.cool -= dt) <= 0) { const f = s.foes.filter(f => !f.dead && dist(f, p) < 20 && X.sight(s, p, f))[0]; p.cool = 1.1; if (f) X.shoot(s, p, f, 'carbine', 0.4, p.id); } // he goes on shooting while he is pulled along
      }
      for (const u of s.men_) if (u.help && !u.dead) { const p = s.men_.find(o => o.id === u.help); if (!p || p.dead || !(p.bleed > 0) || u.hurt || u.ride || u.in !== p.in && (u.in || p.in)) free(s, u, p); else if (!(u.down > 0)) care(s, u, p, dt); }
    }
    function crawl(s, p, dt) { const t = X.threat(s, p.x, p.z), ex = X.G(s).ex.man, v = 0.35 * dt, x = p.x - t.x * v, z = p.z - t.z * v; if (p.in || !(ex[X.cell(x, z)] >= 0)) return; p.x = x; p.z = z; p.dir = Math.atan2(-t.x, -t.z); p.v = 0.35; p.crawled = (p.crawled || 0) + v; }
    return { smoke, hidden, pace, steady, busy, shot, knock, dives, saved, fall, tick };
  };
  if (typeof module === 'object') module.exports = root.CWounds;
})(typeof window === 'object' ? window : globalThis);
