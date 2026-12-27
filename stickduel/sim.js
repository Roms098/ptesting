// The rules of the fight, with no picture and no sound. Sim.tick moves the world one sixtieth of a second.
// s.f: fighters (the first is the player). s.ev: what happened in this tick, for the eye and the ear.
(function (root) {
  const D = typeof module !== 'undefined' ? require('./moves.js') : root, { MOVES, WEAPONS, LESSONS } = D;
  const R = 11, DT = 1 / 60, G = 24, HP = 6000, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), to = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);
  const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const alive = f => f.hp > 0, helpless = f => ['hurt', 'air', 'down', 'stun', 'hold', 'wall'].includes(f.st), KEYS = ['atk', 'dodge', 's0', 's1', 's2', 's3', 'ult'];
  let ids = 1;
  function fighter(o, team, x, z, a) { const w = WEAPONS[o.w], max = Math.round(HP * (o.hp || 1)); return { id: ids++, n: o.n || 'You', w: o.w, W: w, col: o.col, team, max, hp: max, x, z, y: 0, a, vx: 0, vy: 0, vz: 0, st: 'free', t: 0, mv: null, mt: 0, stop: 0, guard: 100, wind: 100, sp: 0, cd: {}, techCd: 0, inv: 0, jug: 0, otg: 0, pins: 0, walled: 0, chain: 0, combo: { n: 0, dmg: 0, t: 0 }, buf: null, input: {}, ai: o.lv === undefined ? null : brain(o.lv), flinch: 0, hitA: 0, wx: 0, wz: 0 }; }
  const brain = lv => ({ lv, wait: .6, side: 1, turn: 0, plan: null, seen: 0, cont: 0, token: 0 });
  function make(o) {
    const s = { mode: o.mode, r: rng(o.seed || 1), t: 0, pt: 0, phase: 'ready', time: 90, round: 1, score: [0, 0], wave: 0, kills: 0, ev: [], f: [], o, slow: 0, best: 0 };
    s.f.push(fighter({ w: o.me.w, col: '#35b6f2' }, 0, 0, -3.2, 0));
    if (o.mode === 'crowd') wave(s); else { const f = fighter(o.foe || { w: 'sword' }, 1, 0, 3.2, Math.PI); if (o.mode !== 'duel') { f.ai = null; f.dummy = 1; f.n = 'Dummy'; f.col = '#e9d9a8'; } s.f.push(f); if (o.mode === 'school') { s.L = LESSONS[o.lesson]; s.step = 0; place(s); } }
    return s;
  }
  // the button that makes a move
  const key = (f, id) => id === 'ult' ? id : f.W.skills.includes(id) ? 's' + f.W.skills.indexOf(id) : 'atk';
  function place(s) { const [a, b] = s.f, z = s.L.wall ? R - 2.8 : 1.2; s.step = 0; for (const f of s.f) { set(f, 'free'); f.x = f.y = f.vx = f.vy = f.vz = 0; f.cd = {}; f.hp = f.max; f.combo.n = 0; } a.z = z - 1.6; a.a = 0; b.z = z; b.a = Math.PI; }
  function lesson(s) { const [a, b] = s.f, L = s.L; if (s.wait) { if (s.t > s.wait) { s.wait = 0; place(s); say(s, 'placed', {}); } return; }
    for (const e of s.ev) if (e.n === 'hit' && e.a === a.id && s.serial !== a.serial && s.step < L.steps.length) { s.serial = a.serial; if (e.m === L.steps[s.step] && (s.step || e.combo === 1)) { s.step++; if (s.step === L.steps.length) { s.wait = s.t + 2.6; s.ev.push({ n: 'learnt' }); return; } s.ev.push({ n: 'step', v: s.step }); } else if (s.step) return fail(s, 'other'); }
    if (s.step && !a.combo.n || !s.step && Math.hypot(a.x, a.z - b.z) > 7) fail(s, 'dropped'); }
  function fail(s, why) { s.ev.push({ n: 'again', why, v: s.step }); s.step = 0; s.wait = s.t + .9; }
  function wave(s) { s.wave++; const n = Math.min(5, 1 + s.wave), kinds = ['sword', 'sword', 'twin', 'spear', 'hammer', 'great'], cols = { sword: '#f0533a', spear: '#e08a1e', twin: '#c23bd0', hammer: '#8a6a4a', great: '#d3202f' }, me = s.f[0], a0 = s.r() * 6.28; s.f = s.f.filter(f => !f.team); for (let i = 0; i < n; i++) { const w = kinds[Math.floor(s.r() * Math.min(kinds.length, 1 + s.wave))], a = a0 + i / n * 6.28, big = s.wave % 4 === 0 && i === 0; s.f.push(fighter({ n: big ? 'Captain' : WEAPONS[w].n, w: big ? 'great' : w, col: big ? '#d3202f' : cols[w], hp: big ? .5 : .13 + s.wave * .015, lv: cl(.05 + s.wave * .07 + (big ? .2 : 0), 0, .9) }, 1, Math.sin(a) * 8.5, Math.cos(a) * 8.5, a + Math.PI)); } s.pt = 0; s.ev.push({ n: 'wave', v: s.wave }); }
  const say = (s, n, o) => s.ev.push({ n, ...o });
  function set(f, st) { f.st = st; f.t = 0; if (st !== 'atk') { f.mv = null; } if (st === 'free') { f.jug = 0; f.otg = 0; f.walled = 0; f.pins = 0; } }
  function target(s, f) { let best = null, v = 1e9; const m = f.input, stick = Math.hypot(m.mx || 0, m.mz || 0) > .4 ? Math.atan2(m.mx, m.mz) : null; for (const o of s.f) if (o.team !== f.team && alive(o)) { let d = dist(f, o); if (!f.ai && s.f.length > 2) { if (stick !== null) d += Math.abs(wrap(to(f, o) - stick)) * 1.6; if (o === f.tgt) d -= 1.2; } if (o.st === 'down') d += 1.5; if (d < v) { v = d; best = o; } } return best; }
  function start(s, f, id) {
    const m = MOVES[id], t = f.tgt; if (m.cd) f.cd[id] = f.cdMax = m.cd; if (m.ult) f.sp = 0;
    set(f, 'atk'); f.mv = m; f.mt = 0; f.done = m.hits.map(() => new Set()); f.conn = 0; f.moved = 0; f.far = m.go ? m.go[2] : 0; if (m.go && !m.cd && t && helpless(t)) f.far = Math.max(f.far, Math.min(3.6, dist(f, t) - 1)); f.serial = (f.serial || 0) + 1;
    const mx = f.input.mx || 0, mz = f.input.mz || 0; if (!f.noturn) { if (t && dist(f, t) < 7.5) f.a = to(f, t); else if (Math.hypot(mx, mz) > .3) f.a = Math.atan2(mx, mz); }
    f.y0 = f.y; if (m.leap) { const d = t ? cl(dist(f, t) - 1.2, 0, m.leap[3]) : 2.5; f.lx = Math.sin(f.a) * d; f.lz = Math.cos(f.a) * d; }
    say(s, 'move', { a: f.id, m: id }); }
  const ready = (f, id) => !(f.cd[id] > 0);
  // what a fighter may do now; "open" is the moment a swing may turn into something else
  function act(s, f) {
    const b = f.buf, m = f.mv, i = f.input; if (f.st === 'guard' && !i.guard && f.t > .12) set(f, 'free');
    const free = f.st === 'free' || f.st === 'guard', open = f.st === 'atk' && f.mt >= (f.conn ? m.on : m.off);
    if (b && b.k === 'dodge' && !free && !open) { if (f.st === 'air' && f.t > .28 && f.techCd <= 0) { f.buf = null; f.techCd = 12; set(f, 'tech'); f.inv = .55; f.vy = 4; const a = Math.atan2(i.mx || -Math.sin(f.a), i.mz || -Math.cos(f.a)); f.vx = Math.sin(a) * 4; f.vz = Math.cos(a) * 4; return say(s, 'tech', { a: f.id }); } return; }
    if (!free && !open) return; if (b) {
      if (b.k === 'dodge') { if (f.wind < 30 || f.y > .3) return; f.buf = null; f.wind -= 34; const mx = i.mx || 0, mz = i.mz || 0; f.da = Math.hypot(mx, mz) > .3 ? Math.atan2(mx, mz) : f.a + Math.PI; set(f, 'dodge'); return say(s, 'dodge', { a: f.id }); }
      if (b.k === 'atk') { if (free) { f.chain = 0; f.buf = null; return start(s, f, f.W.chain[0]); } const t = f.tgt, up = { rise: 'air1', air1: 'air2', air2: 'air3' }[m.id]; if (up) { if (f.conn && t && t.st === 'air') { f.buf = null; return start(s, f, up); } return; } if (m.air) return; const c = f.W.chain; if (!m.cd && f.chain < c.length - 1) { f.chain++; f.buf = null; return start(s, f, c[f.chain]); } return; }
      if (f.y > .4 && f.W.skills[+b.k[1]] !== 'sky') return; if (b.k === 'ult') { if (f.sp >= 100) { f.buf = null; return start(s, f, 'ult'); } }
      else { const id = f.W.skills[+b.k[1]]; if (ready(f, id)) { f.buf = null; f.chain = 0; return start(s, f, id); } f.buf = null; say(s, 'notyet', { a: f.id }); } }
    if (i.guard && f.st !== 'guard' && f.y < .1 && (free || f.mt > m.off)) set(f, 'guard');
  }
  function wound(s, a, b, dmg) { b.hp = Math.max(0, b.hp - dmg); if (b.dummy) b.hp = Math.max(1, b.hp); a.sp = Math.min(100, a.sp + dmg / 62); b.sp = Math.min(100, b.sp + dmg / 90); if (!alive(b) && !b.dead) { b.dead = 1; if (b.team) s.kills++; if (b.st !== 'air') { set(b, 'air'); b.vy = Math.max(b.vy, 4.5); b.vx = Math.sin(to(a, b)) * 4; b.vz = Math.cos(to(a, b)) * 4; } say(s, 'ko', { a: a.id, b: b.id }); } }
  function strike(s, a, b, h, i) {
    const m = a.mv, dir = m.ult || h.ground && dist(a, b) > .3 || h.arc > 6 ? to(a, b) : a.a, at = { a: a.id, b: b.id, m: m.id, x: b.x, y: b.y + (b.st === 'down' ? .3 : 1.15), z: b.z, dir };
    if (b.inv > 0 || b.st === 'tech') return; if (b.st === 'dodge' && b.t > .02 && b.t < .32) { if (b.t < .2 && !b.perfect) { b.perfect = 1; b.sp = Math.min(100, b.sp + 12); b.wind = Math.min(100, b.wind + 34); say(s, 'perfect', at); } return; }
    if (b.st === 'down') { if (b.otg >= 2 || b.t < .05) return; b.otg++; }
    const front = Math.abs(wrap(to(b, a) - b.a)) < 1.5;
    if (b.st === 'guard' && front && !h.crush) {
      if (b.t < .17) { b.sp = Math.min(100, b.sp + 15); b.guard = Math.min(100, b.guard + 25); b.stop = .1; a.stop = .16; set(a, 'stun'); a.dur = 1; a.vx = a.vz = 0; set(b, 'free'); return say(s, 'parry', { ...at, a: b.id, b: a.id }); }
      b.guard -= h.dmg * a.W.dmg * .085; b.gt = 1; b.vx = Math.sin(dir) * h.push * .9; b.vz = Math.cos(dir) * h.push * .9; b.stop = a.stop = h.stop * .7; a.conn = 1; wound(s, a, b, Math.round(h.dmg * .05)); if (b.guard <= 0) { b.guard = 60; set(b, 'stun'); b.dur = 1.5; return say(s, 'break', at); } return say(s, 'guard', at);
    }
    const armored = b.st === 'atk' && b.mv.armor && b.mt >= b.mv.armor[0] && b.mt < b.mv.armor[1] && !h.crush && !m.cd, counter = b.st === 'atk' && !armored && b.mt < b.mv.hits[0].t, c = a.combo; if (!helpless(b)) { c.n = 0; c.dmg = 0; }
    c.n++; c.t = .9; c.on = b.id; const back = !front && !helpless(b) && b.st !== 'atk', dmg = Math.round(h.dmg * a.W.dmg * Math.max(.16, 1 - .05 * (c.n - 1)) * (counter ? 1.3 : 1) * (back ? 1.15 : 1) * (armored ? .7 : 1) * (.96 + s.r() * .08)); c.dmg += dmg; s.best = a.team ? s.best : Math.max(s.best, c.n);
    a.conn = 1; a.stop = Math.max(a.stop, h.stop); b.stop = Math.max(b.stop, h.stop); b.flinch++; b.hitA = dir; b.guard = Math.min(100, b.guard + 2);
    say(s, 'hit', { ...at, dmg, k: h.k, combo: c.n, sum: c.dmg, counter, back, big: h.stop >= .1, armor: armored });
    const was = b.st, px = Math.sin(dir) * h.push, pz = Math.cos(dir) * h.push; if (armored) { say(s, 'armor', at); return wound(s, a, b, dmg); }
    const lifted = was === 'air' || was === 'down' || b.y > .05; let k = h.k; if (lifted && (k === 'hurt' || k === 'stun')) k = 'juggle';
    if (k === 'hold') { set(b, 'hold'); b.vx = b.vz = b.vy = 0; }
    else if (was === 'wall' && (k === 'hurt' || k === 'juggle' || k === 'stun') && ++b.pins < 14) { set(b, 'wall'); b.dur = .46; }
    else if (k === 'hurt' || k === 'stun') { set(b, k); b.dur = h.stun * (k === 'stun' ? 1 : 1 - Math.min(.3, c.n * .012)); b.vx = px * 2.4; b.vz = pz * 2.4; }
    else { b.jug++; const tired = Math.max(.25, 1 - .055 * (b.jug - 1)); set(b, 'air'); if (k === 'juggle') { b.vy = (h.up || (m.air ? 4 : 4.6)) * tired * (was === 'down' ? .7 : 1); b.vx = px * (m.air ? .3 : 1.1); b.vz = pz * (m.air ? .3 : 1.1); } else if (k === 'launch') { b.vy = h.up * Math.max(.72, tired); b.vx = px * .35; b.vz = pz * .35; } else if (k === 'fling') { b.vy = 3.6; b.vx = Math.sin(dir) * h.push; b.vz = Math.cos(dir) * h.push; } else if (k === 'spike') { b.vy = -17; b.spiked = 1; b.vx = px; b.vz = pz; } else { b.vy = 4.6 * tired; b.vx = px * 1.25; b.vz = pz * 1.25; } }
    wound(s, a, b, dmg);
  }
  function swing(s, f) {
    const m = f.mv, sp = f.W.sp, was = f.mt; f.mt += DT * (m.ult ? 1 : sp); const t = f.tgt;
    if (m.go && f.mt > m.go[0] && was < m.go[1]) { const p = cl((f.mt - m.go[0]) / (m.go[1] - m.go[0])), d = f.far * (1 - (1 - p) * (1 - p)) - f.moved, room = t && t.y < 2.5 && Math.abs(wrap(to(f, t) - f.a)) < .9 ? Math.max(0, dist(f, t) - (m.id === 'whirl' ? .9 : 1.05)) : 9; f.moved += d; const go = Math.min(d, room); f.x += Math.sin(f.a) * go; f.z += Math.cos(f.a) * go; }
    if (m.go && t && !f.noturn && f.mt < m.hits[0].t && dist(f, t) < 6) f.a += cl(wrap(to(f, t) - f.a), -.07, .07);
    if (m.leap) { const [a, b, hi] = m.leap; if (f.mt > a) { const p = cl((f.mt - a) / (b - a)), q = cl((was - a) / (b - a)); f.y = f.y0 * (1 - p) + hi * 4 * p * (1 - p); f.x += f.lx * (p - q); f.z += f.lz * (p - q); } }
    if (m.air) { f.vy = 0; if (t && t.st === 'air') { f.y += (Math.max(.5, t.y + .1) - f.y) * .25; const d = dist(f, t); if (d > 1.1) { f.x += Math.sin(f.a) * (d - 1.05) * .3; f.z += Math.cos(f.a) * (d - 1.05) * .3; } } }
    m.hits.forEach((h, i) => { if (f.mt < h.t || was > h.t + h.w) return; if (!f.done[i].size && was < h.t) { say(s, 'swing', { a: f.id, m: m.id, i, big: h.stop >= .1 }); if (h.ground) say(s, 'slam', { a: f.id, x: f.x, z: f.z, r: h.r }); }
      if (m.ult && i && was < h.t && f.held) { const o = f.held, a = f.a + 2.4 + (i % 2) * .5; if (i < 8) { f.a = a + Math.PI; f.x = o.x + Math.sin(a) * 1.5; f.z = o.z + Math.cos(a) * 1.5; } keep(f); }
      for (const b of s.f) { if (b.team === f.team || !alive(b) || f.done[i].has(b.id) || f.st !== 'atk') continue; const d = dist(f, b), reach = h.r + (m.cd && !h.crush || !m.cd && !m.ult ? f.W.reach : 0) + .3; if (d > reach || d > .5 && h.arc < 6 && Math.abs(wrap(to(f, b) - f.a)) > h.arc / 2 + .15) continue; if (Math.abs(b.y - (h.ground ? 0 : f.y)) > (h.ground ? 1.2 : 2.3)) continue; if (m.ult && i && b.st !== 'hold' && i < 8) continue; f.done[i].add(b.id); strike(s, f, b, h, i); if (m.ult && b.st === 'hold') f.held = b; } });
    if (f.st !== 'atk') return; if (m.rush && f.conn && f.mt < m.go[1]) f.moved = f.far;
    if (m.ult && !f.conn && f.mt > .5) f.mt = m.dur; if (f.mt >= m.dur) { set(f, f.y > .05 ? 'fall' : 'free'); f.vy = 0; f.held = null; }
  }
  function keep(f) { const d = Math.hypot(f.x, f.z); if (d > R) { f.x *= R / d; f.z *= R / d; return true; } return false; }
  function body(s, f) {
    const i = f.input, drag = k => { f.vx *= k; f.vz *= k; }; f.t += DT; f.x += f.vx * DT; f.z += f.vz * DT; f.wx = f.wz = 0;
    if (f.st === 'free' || f.st === 'guard') { drag(.8); const t = f.tgt; let mx = i.mx || 0, mz = i.mz || 0; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; } const near = t && dist(f, t) < 9; let v = f.st === 'guard' ? 1.7 : 5.6; if (near && l > .1) v *= .82 + .18 * Math.cos(Math.atan2(mx, mz) - f.a); f.wx = mx * v; f.wz = mz * v; f.x += f.wx * DT; f.z += f.wz * DT; const want = near ? to(f, t) : l > .1 ? Math.atan2(mx, mz) : f.a; if (!f.noturn) f.a += cl(wrap(want - f.a), -13 * DT, 13 * DT); if (f.st === 'guard') { if (f.t > .3) f.guard = Math.max(1, f.guard - 5 * DT); } }
    else if (f.st === 'dodge') { const p = f.t / .44, v = 9.4 * Math.max(0, 1 - p * .75); f.x += Math.sin(f.da) * v * DT; f.z += Math.cos(f.da) * v * DT; if (f.t > .44) { f.perfect = 0; set(f, 'free'); } }
    else if (f.st === 'hurt' || f.st === 'stun') { drag(.84); if (f.t > f.dur) set(f, 'free'); }
    else if (f.st === 'wall') { drag(0); f.y *= .9; if (f.t > f.dur) { set(f, 'air'); f.vy = 1.5; f.y += .05; } }
    else if (f.st === 'hold') { f.y += (1.25 - f.y) * .2; if (f.t > .9) { set(f, 'air'); f.vy = 0; } }
    else if (f.st === 'air' || f.st === 'tech' || f.st === 'fall') {
      f.vy -= G * (f.st === 'fall' ? 1.7 : f.st === 'air' ? 1 + .06 * Math.max(0, f.jug - 3) : 1) * DT * (f.vy < 0 && f.st === 'air' && f.vy > -3 ? .72 : 1); f.y += f.vy * DT;
      if (f.y <= 0) { f.y = 0; if (f.st === 'tech' || f.st === 'fall') { f.vx = f.vz = f.vy = 0; set(f, 'free'); } else if (f.vy < -13 || f.spiked) { f.spiked = 0; say(s, 'slam', { a: f.id, x: f.x, z: f.z, r: 1.6, soft: 1 }); f.vy = f.jug > 24 ? 2 : 7.4; f.t = 0; } else { say(s, 'land', { a: f.id, x: f.x, z: f.z, v: -f.vy }); f.vy = 0; set(f, 'down'); } } }
    else if (f.st === 'down') { drag(.86); if (alive(f)) { if (f.t > .62) { set(f, 'up'); f.inv = .5; } } }
    else if (f.st === 'up' && f.t > .42) set(f, 'free');
    if (keep(f) && f.st === 'air' && Math.hypot(f.vx, f.vz) > 4.5 && f.walled < 5) { f.walled++; const d = Math.hypot(f.x, f.z), nx = f.x / d, nz = f.z / d; f.vx = f.vz = f.vy = 0; f.stop = .1; if (alive(f)) { set(f, 'wall'); f.dur = 1.05 - f.walled * .1; f.y = Math.min(f.y, 1); f.a = Math.atan2(-nx, -nz); } else { f.vx = -nx * 3; f.vz = -nz * 3; f.vy = 4; } say(s, 'wall', { a: f.id, x: f.x, y: f.y + 1, z: f.z, dir: Math.atan2(nx, nz) }); if (alive(f)) { const o = s.f.find(q => q.team !== f.team && q.combo.on === f.id); if (o) { o.combo.t = .9; wound(s, o, f, 60); } } }
  }
  function tick(s, input) {
    s.ev = []; s.t += DT; s.pt += DT;
    if (s.phase === 'ready' && s.pt > 1.5) { s.phase = 'fight'; s.pt = 0; say(s, 'go', {}); }
    if (input) s.f[0].input = input; const live = s.phase === 'fight';
    for (const f of s.f) { f.tgt = target(s, f); if (f.ai && (f !== s.f[0] || !input)) f.input = live && alive(f) ? think(s, f) : {}; const i = f.input; if (live && alive(f)) for (const k of KEYS) if (i[k]) f.buf = { k, t: .24 };
      for (const k in f.cd) if (f.cd[k] > 0) f.cd[k] -= DT; f.techCd -= DT; f.inv -= DT; f.wind = Math.min(100, f.wind + 24 * DT); f.gt = (f.gt || 0) - DT; if (f.st !== 'guard' && f.gt <= 0) f.guard = Math.min(100, f.guard + 14 * DT);
      if (f.stop > 0) { f.stop -= DT; continue; }
      if (f.buf) { f.buf.t -= DT; if (f.buf.t <= 0) f.buf = null; }
      if (alive(f) && (live || f.st === 'atk')) { if (live) act(s, f); if (f.st === 'atk' && f.mv) swing(s, f); } else if (f.st === 'atk' || f.st === 'guard') set(f, 'free');
      body(s, f); if (f.st === 'atk') keep(f); }
    for (const a of s.f) { const c = a.combo, b = s.f.find(f => f.id === c.on); if (c.n && (!b || !helpless(b))) { c.t -= DT * 3; if (c.t <= 0) { if (c.n > 1) say(s, 'end', { a: a.id, v: c.n, sum: c.dmg }); c.n = 0; c.dmg = 0; if (b && b.dummy) { b.hp = b.max; if (s.mode === 'practice') a.cd = {}; } } } }
    for (let i = 0; i < s.f.length; i++) for (let j = i + 1; j < s.f.length; j++) { const a = s.f[i], b = s.f[j]; if ([a, b].some(f => ['down', 'dodge', 'hold'].includes(f.st) || !alive(f)) || Math.abs(a.y - b.y) > 1.2) continue; const d = dist(a, b) || .01, m = .86; if (d < m) { const p = (m - d) / 2, x = (b.x - a.x) / d || .7, z = (b.z - a.z) / d || .7; a.x -= x * p; a.z -= z * p; b.x += x * p; b.z += z * p; keep(a); keep(b); } }
    phase(s);
  }
  function phase(s) {
    const me = s.f[0], foes = s.f.filter(f => f.team);
    if (s.phase === 'fight') {
      if (s.mode === 'crowd') { if (!alive(me)) { s.phase = 'ko'; s.pt = 0; s.won = false; } else if (!foes.some(alive) && !s.rest) s.rest = s.t; if (s.rest && s.t - s.rest > 2) { s.rest = 0; me.hp = Math.min(me.max, me.hp + me.max * .22); wave(s); } return; }
      if (s.mode === 'school') return lesson(s); if (s.mode === 'practice') { if (!alive(me)) me.hp = me.max; return; }
      s.time -= DT; const out = s.time <= 0, dead = !alive(me) || !alive(foes[0]); if (out || dead) { const win = alive(me) && (!alive(foes[0]) || me.hp / me.max >= foes[0].hp / foes[0].max); s.score[win ? 0 : 1]++; s.last = win; s.phase = 'ko'; s.pt = 0; if (out && !dead) say(s, 'time', {}); }
    } else if (s.phase === 'ko' && s.pt > 3) { if (s.mode === 'crowd' || Math.max(...s.score) >= 2) { s.phase = 'over'; if (s.mode === 'duel') s.won = s.score[0] >= 2; say(s, 'over', {}); } else { s.round++; s.time = 90; s.phase = 'ready'; s.pt = 0; const sp = s.f.map(f => f.sp), ai = me.ai; s.f = [fighter({ w: me.w, col: me.col }, 0, 0, -3.2, 0), fighter(s.o.foe, 1, 0, 3.2, Math.PI)]; s.f[0].ai = ai; s.f.forEach((f, i) => { f.sp = sp[i]; }); say(s, 'round', { v: s.round }); } }
  }
  // Rivals: they see a swing only after their reaction time, then guard, parry, dodge or eat it.
  function think(s, f) {
    const A = f.ai, t = f.tgt, i = {}, r = s.r; if (!t) return i; const d = dist(f, t), a = to(f, t), lv = A.lv, reach = 1.9 + f.W.reach, move = (ang, k) => { i.mx = Math.sin(ang) * k; i.mz = Math.cos(ang) * k; }; A.wait -= DT;
    if (f.st === 'air') { if (f.t > .32 && f.jug > 2 && r() < lv * .02) i.dodge = 1; return i; }
    const mates = s.f.filter(o => o !== f && o.team === f.team && o.st === 'atk').length;
    if (t.st === 'atk' && A.seen !== t.serial && t.mt > (A.read === undefined ? (A.read = r() < .15 + lv * .75 ? .02 : .28 - lv * .15) : A.read)) { A.read = undefined; A.seen = t.serial; const m = t.mv, danger = d < 3.4 + t.W.reach + (m.go ? m.go[2] * .6 : 0) + (m.leap ? 4 : 0); if (danger) { const q = r(), save = .14 + lv * .42; if (q < save * .3 && f.wind > 35) A.plan = { k: 'dodge', t: Math.max(0, m.hits[0].t - t.mt - .12), a: a + (r() < .5 ? 1.4 : -1.4) }; else if (q < save) { const parry = r() < lv * .34; A.plan = { k: 'guard', t: parry ? Math.max(0, m.hits[0].t - t.mt - .08) : 0, hold: m.dur - t.mt + .1 }; } } }
    if (A.plan) { const p = A.plan; p.t -= DT; if (p.t <= 0) { if (p.k === 'dodge') { move(p.a, 1); i.dodge = 1; A.plan = null; A.wait = Math.min(A.wait, .15); return i; } p.hold -= DT; if (t.st === 'atk' && d < reach + 2) p.hold = Math.max(p.hold, .12); i.guard = 1; if (p.hold <= 0) { A.plan = null; if (r() < .35 + lv * .5) A.wait = 0; } return i; } }
    if (f.st === 'atk') { // carry on what landed
      if (f.conn && A.did !== f.serial && f.mt >= f.mv.on - .03) { A.did = f.serial; const more = r() < (f.combo.n > 6 + lv * 14 ? .25 : .42 + lv * .55); if (more) { const last = f.chain >= f.W.chain.length - 1 || f.mv.cd, sk = pick(s, f, d, true); if (f.mv.id === 'rise' || f.mv.air) i.atk = 1; else if (!last && r() > lv * .3) i.atk = 1; else if (sk && r() < .3 + lv * .65) i[sk] = 1; else i.atk = 1; } } else if (!f.conn && f.mt > f.mv.off && f.chain < 2 && !f.mv.cd && A.did !== f.serial) { A.did = f.serial; if (r() < .45 - lv * .3) i.atk = 1; } return i; }
    if (f.st !== 'free' && f.st !== 'guard') return i;
    const openUp = t.st === 'stun' || t.st === 'wall' || t.st === 'atk' && t.mt > t.mv.hits[t.mv.hits.length - 1].t + .1 && !t.conn; if (openUp && d < reach + 1.4 && r() < .05 + lv * .25) A.wait = 0;
    if (t.st === 'down' || t.st === 'up' || t.inv > 0) { if (d < 2.4) move(a + Math.PI, .6); A.wait = Math.max(A.wait, .15 + (1 - lv) * .3); return i; }
    if (s.mode === 'crowd' && mates >= 2) A.wait = Math.max(A.wait, .3);
    if (A.wait <= 0) { if (f.sp >= 100 && d < 3 && r() < .06 + lv * .1) { i.ult = 1; A.wait = 1; return i; } const sk = pick(s, f, d, false); if (sk && r() < .012 + lv * .03) { i[sk] = 1; A.wait = .7 + r() * (1.3 - lv); return i; } if (d < reach) { i.atk = 1; A.wait = .3 + r() * 1.5 * (1.15 - lv); return i; } move(a, 1); return i; }
    A.turn -= DT; if (A.turn <= 0) { A.turn = .5 + r() * 1.1; A.side = r() < .5 ? -1 : 1; A.gap = reach + .5 + r() * 1.5; } const far = d - (A.gap || 3); move(a + A.side * (far > 1.5 ? .25 : far < -.5 ? 2.5 : 1.35), far > 1.5 ? 1 : .5); return i;
  }
  const t2 = f => f.tgt || f;
  function pick(s, f, d, combo) { const u = { rise: combo || d < 2.4, bash: d < 4 && !combo || combo && f.chain > 1, kick: d < 2.5 && (combo || Math.hypot(t2(f).x, t2(f).z) > R - 4), whirl: d < 2.4, sky: combo ? f.mv && f.mv.id !== 'rise' : d > 3 && d < 6.5, lunge: combo || d > 3 && d < 6.5, quake: d < 3.4 }; const L = f.W.skills.map((id, i) => [id, 's' + i]).filter(([id]) => ready(f, id) && u[id]); return L.length ? L[Math.floor(s.r() * L.length)][1] : null; }
  root.Sim = { key, make, tick, brain, wound, R, DT, HP, helpless, alive, MOVES, WEAPONS }; if (typeof module !== 'undefined') module.exports = root.Sim;
})(typeof window === 'undefined' ? globalThis : window);
