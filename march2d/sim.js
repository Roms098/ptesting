// The rules of the game, without any drawing. 60 steps a second, the same every time for the same seed.
(root => {
  const node = typeof module !== 'undefined', L = node ? require('./level.js') : root.LEVEL, D = node ? require('./data.js') : root, { RANKS, MEN, KIND, CUTS } = D;
  const DT = 1 / 60, GRAV = 25, JUMP = 10.8, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), sign = v => v < 0 ? -1 : 1;
  const lerpY = (a, b, x) => a[0] === b[0] ? a[1] : a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
  const ground = x => { for (const g of L.ground) if (x >= g[0][0] && x <= g[g.length - 1][0]) for (let i = 1; i < g.length; i++) if (x <= g[i][0]) return lerpY(g[i - 1], g[i], x); return null; };
  const surfaces = x => { const o = [], g = ground(x); if (g !== null) o.push([g, 0]); for (const p of L.plats) if (x >= p[0] && x <= p[2]) o.push([lerpY([p[0], p[1]], [p[2], p[3]], x), 1]); for (const s of L.solids) if (x >= s[0] && x <= s[0] + s[2]) o.push([s[1] + s[3], 0]); return o; };
  const under = (x, y, up = .35) => { let b = null; for (const [s] of surfaces(x)) if (s <= y + up && (b === null || s > b)) b = s; return b; }; // highest thing below the feet
  function create(o = {}) {
    const G = { t: 0, seed: o.seed || 7, ev: [], units: [], arrows: [], order: 'follow', anchor: 0, side: 1, dead: [0, 0], foes: 0, bar: {}, cage: {}, woke: {}, gone: {}, shrine: o.shrine ?? -1, renown: o.renown || 0, rank: 0, aura: 0, awake: !!o.awake, over: 0, won: 0, easy: o.easy || 0, volley: [0, 0], charge: 0, boss: null, shake: 0, battle: null, id: 1, lost: o.lost || 0, kills: o.kills || 0 };
    G.rnd = () => { G.seed = (G.seed * 1664525 + 1013904223) % 4294967296; return G.seed / 4294967296; };
    const s = G.shrine >= 0 ? L.shrines[G.shrine] : null, x = s ? s.x : L.start[0]; while (G.rank < RANKS.length - 1 && G.renown >= RANKS[G.rank + 1].at) G.rank++;
    let hp = 100; for (let i = 1; i <= G.rank; i++) hp += RANKS[i].hp || 0;
    const h = G.hero = unit(G, 'hero', 0, x, s ? s.y : L.start[1]); Object.assign(h, { hp, max: hp, breath: 100, face: 1, coyote: 0, buf: 0, cutBuf: 0, st: 'idle', safe: [h.x, h.y] });
    for (const b of L.bars) if (b.x < x) G.bar[b.id] = 1; else G.bar[b.id] = 0; for (const b of L.bars) b.id === 'gate' || G.bar[b.id] || (G['hp_' + b.id] = b.hp);
    L.cages.forEach((c, i) => G.cage[i] = c.x < x ? 1 : 0); L.bands.forEach((b, i) => { if (b.at < x) { G.woke[i] = G.gone[i] = 1; } else for (const [k, ex, ey] of b.men) { const u = unit(G, k, 1, ex, ey ?? under(ex, 20)); u.band = i; u.post = ey !== undefined; u.face = -1; u.home = ex; } });
    const list = o.men && o.men.length ? o.men : L.army.map(k => ({ k, kills: 0 })); list.forEach((m, i) => { const u = unit(G, m.k, 0, x - 1.4 - i * .7, under(x - 1.4 - i * .7, h.y + 2, 0) ?? h.y); u.kills = m.kills || 0; u.band = -1; grade(u); }); return G;
  }
  function unit(G, k, side, x, y) { const K = KIND[k], u = { id: G.id++, k, K, side, x, y, vx: 0, vy: 0, on: true, face: side ? -1 : 1, hp: K.hp, max: K.hp, st: 'idle', at: 0, cool: G.rnd() * .8, nerve: 70 + G.rnd() * 30, kills: 0, z: G.rnd(), poise: K.poise || 0, stun: 0, wall: 0, walk: 0 }; G.units.push(u); return u; }
  const grade = u => { u.grade = 0; for (let i = 0; i < MEN.length; i++) if (u.kills >= MEN[i].at) u.grade = i; }, alive = u => u.hp > 0 && !u.away;
  const men = G => G.units.filter(u => u.side === 0 && u.k !== 'hero' && alive(u)), foes = G => G.units.filter(u => u.side === 1 && alive(u));
  const ev = (G, t, u, more) => G.ev.push({ t, x: u.x, y: u.y, k: u.k, side: u.side, ...more });
  const barAt = (G, x, y, h) => L.bars.find(b => !G.bar[b.id] && Math.abs(x - b.x) < b.w / 2 && y < b.y + b.h && y + h > b.y);
  function move(G, u, dt) { // walls, ground, falling
    const K = u.K, ox = u.x, oy = u.y; let nx = clamp(u.x + u.vx * dt, .4, L.w - .5); const d = sign(nx - ox), lead = nx + d * K.w;
    if (nx !== ox) { const g0 = ground(ox), g1 = ground(lead); if (g1 !== null && u.y < g1 - .4 && (g0 === null || u.y < g0 - .4)) nx = ox; for (const s of L.solids) if (lead > s[0] && lead < s[0] + s[2] && u.y < s[1] + s[3] - .3 && u.y + K.h > s[1] && !(ox + d * K.w > s[0] && ox + d * K.w < s[0] + s[2])) nx = ox; const b = barAt(G, lead, u.y, K.h); if (b && Math.abs(lead - b.x) < Math.abs(ox + d * K.w - b.x)) { nx = ox; u.stuck = b.id; } }
    u.x = nx;
    if (u.on && u.vy <= 0) { const f = u.drop > 0 ? null : under(u.x, oy, .4); if (f !== null && f > oy - .28) { u.y = f; u.vy = 0; return; } u.on = false; u.coyote = .09; }
    u.vy = Math.max(-17, u.vy - GRAV * dt); let ny = u.y + u.vy * dt; if (u.drop > 0) u.drop -= dt;
    if (u.vy > 0) for (const s of L.solids) if (u.x > s[0] && u.x < s[0] + s[2] && u.y + K.h <= s[1] + .05 && ny + K.h > s[1]) { ny = s[1] - K.h; u.vy = 0; }
    if (u.vy <= 0) for (const [s, thin] of surfaces(u.x)) if (oy >= s - .06 && ny <= s && !(thin && u.drop > 0)) { ny = s; u.fell = -u.vy; u.vy = 0; u.on = true; if (u.fell > 5) ev(G, 'land', u, { v: u.fell }); break; }
    u.y = ny;
    if (u.y < L.low) { if (u.k === 'hero') { const [sx, sy] = u.safe; u.x = sx; u.y = sy; u.vx = u.vy = 0; u.on = true; harm(G, u, 14, null, { raw: 1 }); } else { u.hp = 0; die(G, u, null); } }
  }
  const act = (u, st) => { u.st = st; u.at = 0; u.done = 0; };
  function harm(G, u, d, by, o = {}) {
    if (!alive(u) || G.won) return 0; const hero = u.k === 'hero', dir = by ? sign(u.x - by.x) : -u.face; if (hero && !o.raw && (u.safeT > 0)) return 0;
    if (hero && u.st === 'guard' && !o.raw && dir === -u.face) { const perfect = u.at < .2; ev(G, perfect ? 'parry' : 'block', u, {}); if (perfect) { if (by && !o.arrow) { by.stun = Math.max(by.stun, by.K.poise ? .5 : 1.1); act(by, 'hurt'); } G.aura = Math.min(100, G.aura + (G.awake ? 10 : 0)); return 0; } u.breath -= d * 1.1; u.vx = dir * 2.4; if (u.breath > 0) return 0; u.breath = 0; d *= .5; }
    let k = 1; const front = dir === -u.face; if (u.K.shield && front && u.stun <= 0 && !o.heavy) { const up = u.st === 'wall' || u.st === 'block'; if (up || o.arrow) k = up ? .25 : u.K.shield; if (k < 1) ev(G, 'block', u, {}); }
    if (u.side === 0 && !hero) k *= 1 - .1 * (u.grade || 0); if (hero && G.easy) k *= .6; d *= k; u.hp -= d; G.shake = Math.max(G.shake, hero ? .5 : o.heavy ? .3 : 0); ev(G, 'hit', u, { d: Math.round(d), dir, blocked: k < .6, heavy: !!o.heavy, by: by ? by.k : '' });
    if (u.hp <= 0) { u.hp = 0; die(G, u, by); return d; }
    if (hero) { if (u.st !== 'hurt' && d > 3) { act(u, 'hurt'); u.vx = dir * 3.2; u.safeT = .55; } }
    else if (u.K.poise) { u.poise -= d * (o.heavy ? 1.6 : 1); if (u.poise <= 0) { u.poise = u.K.poise; u.stun = 1.7; act(u, 'hurt'); ev(G, 'break', u, {}); } }
    else if (k > .6) { u.stun = o.heavy ? .55 : .26; act(u, 'hurt'); u.vx = dir * (o.heavy ? 5 : 2.6); u.nerve -= 8; }
    else if (o.heavy) u.vx = dir * 3; wake(G, u.band); return d;
  }
  function die(G, u, by) {
    act(u, 'die'); u.vx *= .4; ev(G, 'die', u, {}); if (u.k === 'hero') { G.over = .01; return; } G.dead[u.side]++;
    if (by && by.side === 0) { if (by.k !== 'hero') { by.kills++; const g = by.grade; grade(by); if (by.grade > g) { by.max += 10; by.hp += 10; ev(G, 'grade', by, { n: MEN[by.grade].n }); } } }
    if (u.side === 1) { G.kills++; G.renown += Math.round((u.K.xp || 0) * (by && by.k !== 'hero' ? .6 : 1)); if (G.awake) G.aura = Math.min(100, G.aura + 7); const R = RANKS[G.rank + 1]; if (R && G.renown >= R.at) { G.rank++; if (R.hp) { G.hero.max += R.hp; G.hero.hp += R.hp; } ev(G, 'rank', G.hero, { n: R.n, d: R.d }); reinforce(G, 1); } }
    for (const o of G.units) if (o !== u && o.side === u.side && alive(o) && o.K.man && Math.abs(o.x - u.x) < 6) o.nerve -= u.K.boss ? 90 : u.K.poise ? 45 : 15; if (u.k === 'captain') { G.won = .01; for (const o of foes(G)) if (o.K.man) run(G, o); else { o.hp = 0; act(o, 'die'); } }
  }
  function run(G, u) { if (u.flee > 0) return; u.flee = u.side ? 99 : 4.5; u.st = 'run'; ev(G, 'flee', u, {}); }
  function wake(G, i) { if (i === undefined || i < 0 || G.woke[i]) return; G.woke[i] = 1; const b = L.bands[i]; G.battle = b.name ? i : G.battle; ev(G, 'wake', G.hero, { name: b.name || '', boss: !!b.boss, band: i, wall: !!b.wall }); if (b.boss) G.boss = G.units.find(u => u.k === 'captain'); }
  function reinforce(G, n, kinds = ['spear', 'bow']) { const have = men(G).length, room = RANKS[G.rank].men - have; for (let i = 0; i < Math.min(n, room); i++) { const x = Math.max(1, G.hero.x - 9 - i), y = under(x, 20) ?? G.hero.y, u = unit(G, kinds[i % kinds.length], 0, x, y); u.band = -1; u.kills = 0; grade(u); } }
  function order(G, o) { const h = G.hero; if (o === 'charge' && G.charge > 0) return false; G.order = o; G.anchor = h.x + h.face * 1.5; G.side = h.face; if (o === 'charge') { G.charge = 9; G.rush = 4; for (const u of men(G)) { u.nerve = Math.min(100, u.nerve + 25); u.flee = 0; } } ev(G, 'order', h, { o }); if (h.on && (h.st === 'idle' || h.st === 'run')) { act(h, 'order'); } return true; }
  function strike(G, u, d, r, o = {}) { let n = 0; for (const f of G.units) if (f.side !== u.side && alive(f) && !(f.k !== 'hero' && f.flee > 90 && !f.K)) { const dx = (f.x - u.x) * u.face, dy = f.y - u.y; if (dx > -.35 && dx < r + f.K.w && dy > -1.5 && dy < (o.tall || 1.9)) { if (harm(G, f, d * (n && !o.wide ? .6 : 1), u, o) || f.k === 'hero') n++; if (o.one && n) break; } } return n; }
  function hero(G, I, dt) {
    const h = G.hero; if (!alive(h)) { if (G.over) G.over += dt; h.vx *= .9; h.at += dt; move(G, h, dt); return; } h.at += dt; h.buf = Math.max(0, h.buf - dt); h.cutBuf = Math.max(0, h.cutBuf - dt); h.coyote = h.on ? .1 : Math.max(0, h.coyote - dt); h.safeT = Math.max(0, (h.safeT || 0) - dt); h.stun = 0;
    if (I.jump) h.buf = .13; if (I.cut) h.cutBuf = .22; if (I.roll) h.rollBuf = .15; else h.rollBuf = Math.max(0, (h.rollBuf || 0) - dt); if (I.order) order(G, I.order);
    if (I.aura && G.awake) { if (h.lit) { h.lit = 0; ev(G, 'dark', h, {}); } else if (G.aura >= 20) { h.lit = 1; ev(G, 'aura', h, {}); } } if (h.lit) { G.aura -= 11 * dt; if (G.aura <= 0) { G.aura = 0; h.lit = 0; ev(G, 'dark', h, {}); } }
    const C = CUTS[h.st], busy = !!C || h.st === 'roll' || h.st === 'hurt', mx = Math.abs(I.x || 0) > .25 ? clamp(I.x * 1.25, -1, 1) : 0; h.breath = Math.min(100, h.breath + (h.st === 'guard' ? 9 : h.st === 'roll' ? 0 : 26) * dt);
    if (C) { if (h.at >= C.a && !h.done) { h.done = 1; const lit = h.lit, r = C.r + (lit ? .35 : 0), n = strike(G, h, C.d * (lit ? 1.6 : 1) * (1 + G.rank * .06), r, { heavy: C.heavy || (lit && h.st !== 'cut1'), wide: lit, one: 0 }); ev(G, 'swing', h, { n, lit, st: h.st }); if (n) { G.stop = C.heavy ? .07 : .035; if (G.awake && !lit) G.aura = Math.min(100, G.aura + 3 * n); } things(G, h, r, C.d); }
      if (h.on) h.vx = h.at < C.a + .06 ? h.face * C.go * (h.at < C.a * .5 ? .3 : 1) : h.vx * .8; else if (mx) h.vx += (mx * 4.6 - h.vx) * .06;
      if (h.at > C.a + .08 && h.cutBuf > 0 && h.on && h.breath > 6) { const nx = { cut1: 'cut2', cut2: 'cut3' }[h.st]; if (nx && h.at > C.t * .72) { h.cutBuf = 0; if (mx) h.face = sign(mx); h.breath -= 8; act(h, nx); } } if (h.at >= C.t || (h.st === 'air' && h.on)) act(h, 'idle'); if (h.at > C.a && h.rollBuf > 0 && h.on) roll(G, h, mx); }
    else if (h.st === 'roll') { h.vx = h.face * 7.6 * (h.at < .32 ? 1 : .55); if (h.at > .46) act(h, 'idle'); }
    else if (h.st === 'hurt') { h.vx *= .9; if (h.at > .3) act(h, 'idle'); }
    else {
      const slow = h.st === 'guard'; h.vx += (mx * (slow ? 0 : KIND.hero.speed) - h.vx) * (h.on ? .28 : .13); if (mx && !slow) h.face = sign(mx); if (slow && mx) h.face = sign(mx);
      if (I.guard && h.on && h.breath > 4) { if (h.st !== 'guard') act(h, 'guard'); } else if (h.st === 'guard') act(h, 'idle');
      if (h.rollBuf > 0 && h.on) roll(G, h, mx); else if (h.cutBuf > 0 && h.breath > 6) { h.cutBuf = 0; h.breath -= 8; if (mx) h.face = sign(mx); act(h, h.on ? 'cut1' : 'air'); }
      else if (h.st !== 'guard' && !(h.st === 'order' && h.at < .35 && !mx) && !(h.st === 'land' && h.at < .12 && !mx)) { const s = !h.on ? (h.vy > 0 ? 'jump' : 'fall') : Math.abs(h.vx) > .7 ? 'run' : (h.st === 'fall' ? 'land' : 'idle'); if (s !== h.st) act(h, s); }
    }
    if (h.buf > 0 && (h.on || h.coyote > 0) && !busy) { if (I.down && surfaces(h.x).some(s => s[1] && Math.abs(s[0] - h.y) < .1)) { h.drop = .22; h.on = false; h.y -= .02; h.vy = -1; } else { h.vy = JUMP; h.on = false; h.coyote = 0; act(h, 'jump'); ev(G, 'jump', h, {}); } h.buf = 0; }
    if (!I.hold && h.vy > 4.5 && !h.on) h.vy -= 40 * dt; move(G, h, dt); if (h.on && ground(h.x - .7) !== null && ground(h.x + .7) !== null && Math.abs(ground(h.x) - h.y) < .1) h.safe = [h.x, h.y];
    L.shrines.forEach((s, i) => { if (i > G.shrine && Math.abs(h.x - s.x) < .9 && Math.abs(h.y - s.y) < 1.2) { G.shrine = i; h.hp = h.max; for (const m of men(G)) { m.hp = m.max; m.nerve = 100; } const need = Math.max(0, 4 + i - men(G).length); reinforce(G, need, ['spear', 'spear', 'bow']); if (!G.awake) { G.awake = true; G.aura = 60; } else G.aura = Math.min(100, G.aura + 40); ev(G, 'shrine', h, { i }); } });
    const w = L.winch; if (!G.bar[w.bar] && Math.abs(h.x - w.x) < .8 && Math.abs(h.y - w.y) < .6 && h.on) { G.turn = (G.turn || 0) + dt; if (G.turn > .9) { G.bar[w.bar] = 1; G.order = 'charge'; G.rush = 4; ev(G, 'gate', h, {}); } }
    L.bands.forEach((b, i) => { if (!G.woke[i] && h.x > b.at - 6.5) wake(G, i); });
  }
  function roll(G, h, mx) { h.rollBuf = 0; if (h.breath < 14) { ev(G, 'no', h, {}); return; } h.breath -= 20; if (mx) h.face = sign(mx); act(h, 'roll'); h.safeT = .34; ev(G, 'roll', h, {}); }
  function things(G, h, r, d) { // cages and wagons break under the sword
    L.cages.forEach((c, i) => { const dx = (c.x - h.x) * h.face; if (!G.cage[i] && dx > -.7 && dx < r + .6 && Math.abs(c.y - h.y) < 1.5) { G.cage[i] = 1; const room = RANKS[G.rank].men + 2 - men(G).length; c.men.slice(0, Math.max(0, room)).forEach((k, j) => { const u = unit(G, k, 0, c.x + (j - .5) * .6, c.y); u.band = -1; grade(u); u.nerve = 100; }); G.renown += 12; ev(G, 'free', { ...h, x: c.x, y: c.y }, { n: Math.min(room, c.men.length) }); } });
    for (const b of L.bars) if (b.kind === 'hit' && !G.bar[b.id]) { const dx = (b.x - h.x) * h.face; if (dx > 0 && dx < r + b.w / 2 && h.y < b.y + b.h) { G['hp_' + b.id] -= d; ev(G, 'wood', { ...h, x: b.x, y: b.y + 1 }, {}); if (G['hp_' + b.id] <= 0) { G.bar[b.id] = 1; ev(G, 'broke', { ...h, x: b.x, y: b.y }, {}); } } }
  }
  function walk(G, u, gx, sp, dt) { // to a place, jumping over holes
    const d = gx - u.x; if (Math.abs(d) < .12) { u.vx *= .7; return true; } const dir = sign(d); u.face = dir; if (!u.on) return false; const f = under(u.x + dir * .55, u.y, .7); if (f === null || f < u.y - 1.6) { let to = 0; for (let k = 1; k <= 3.6; k += .2) { const g = under(u.x + dir * k, u.y + .6, .4); if (g !== null && g > u.y - 1.7) { to = k; break; } } if (!to || u.post) { u.vx = 0; return true; } u.vy = 8.6; u.vx = dir * clamp((to + .7) / .66, 2.5, 6.5); u.on = false; return false; } u.vx += (dir * sp - u.vx) * .2; return false;
  }
  function think(G, u, dt, A, B) {
    const K = u.K, h = G.hero, foesOf = u.side ? A : B; u.at += dt; u.cool -= dt; u.stun = Math.max(0, u.stun - dt); u.stuck = 0;
    if (u.stun > 0) { u.vx *= .9; if (u.st !== 'hurt') act(u, 'hurt'); return; } if (u.st === 'hurt') act(u, 'idle');
    if (u.side && !G.woke[u.band]) { if (foesOf.some(f => Math.abs(f.x - u.x) < 7 && Math.abs(f.y - u.y) < 5)) wake(G, u.band); u.vx = 0; return; }
    if (K.man && u.nerve <= 0 && !(u.flee > 0) && !(u.side === 0 && Math.abs(h.x - u.x) < 6 && alive(h))) run(G, u);
    if (u.flee > 0) { u.flee -= dt; const dir = u.side ? 1 : -1; walk(G, u, u.x + dir * 5, K.speed * 1.25, dt); u.st = 'run'; if (u.side && (u.x > h.x + 13 || u.x > L.w - 2 || Math.abs(u.vx) < .1 && u.flee < 95)) { u.away = 1; G.dead[1]++; } if (u.side === 0 && u.flee <= 0) { u.nerve = 45; act(u, 'idle'); } return; }
    u.nerve = Math.min(100, u.nerve + dt * (u.side === 0 && Math.abs(h.x - u.x) < 6 ? 14 : 3));
    if (u.st === 'hit' || u.st === 'sweep' || u.st === 'leap' || u.st === 'call') return blow(G, u, dt, foesOf);
    let T = null, best = 1e9; for (const f of foesOf) { if (f.away || !alive(f)) continue; const dx = Math.abs(f.x - u.x), dy = Math.abs(f.y - u.y); if (!K.range && dy > 1.7) continue; const c = dx + dy * .8 + (f.k === 'hero' && u.side ? -.8 : 0) + (f.flee > 0 ? 6 : 0); if (c < best) { best = c; T = f; } }
    const R = u.side ? 0 : G.rush > 0 ? 1.25 : 1, boost = u.side ? 1 : (G.rush > 0 ? 1.35 : 1) * (1 + .12 * (u.grade || 0));
    if (K.range) { // archers stand back and loose together
      const near = T && Math.abs(T.x - u.x), can = T && near < K.range && near > 1; if (can) u.face = sign(T.x - u.x);
      if (can && G.volley[u.side] <= 0 && u.cool <= 0 && u.on) { u.T = T.id; act(u, 'hit'); u.vx = 0; u.loosed = 1; return; }
      if (u.side) { if (u.post) { u.vx = 0; pose(u); return; } if (T && near < 4) walk(G, u, u.x + sign(u.x - T.x) * 2, K.speed, dt); else if (T && near > 10) walk(G, u, T.x, K.speed, dt); else u.vx *= .7; if (can) u.face = sign(T.x - u.x); pose(u); return; }
      const b = G.order === 'wall' ? G.anchor - G.side * (1.9 + u.slot * .45) : h.x - h.face * (2.6 + u.slot * .5); if (!(can && G.volley[0] < .5 && Math.abs(b - u.x) < 6)) walk(G, u, b, speed(G, u, b), dt); else u.vx *= .7; if (can && Math.abs(u.vx) < .5) u.face = sign(T.x - u.x); pose(u); return; }
    const dx = T ? T.x - u.x : 0, ad = Math.abs(dx), reach = K.reach + (T ? T.K.w : 0);
    const free = u.side ? true : G.order === 'charge' ? T && ad < 17 : G.order === 'wall' ? T && ad < reach + .1 : T && (ad < 2.6 || Math.abs(T.x - h.x) < 4.2);
    if (T && free && ad < reach && u.on) {
      u.face = sign(dx); u.vx *= .6; if (u.cool <= 0 && turn(G, u, T)) { let st = 'hit'; if (K.sweep) { const n = foesOf.filter(f => Math.abs(f.x - u.x) < K.reach + .4).length, r = G.rnd(); if (n > 1 && r < .55 || r < .3) st = 'sweep'; } act(u, st); u.boost = boost; u.T = T.id; return; }
      const guard = K.shield && (u.side ? T.k === 'hero' && CUTS[T.st] && T.at < .2 && u.z * .9 + G.rnd() * .1 > .45 : G.order === 'wall'); if (u.side === 0 && G.order === 'wall') u.st = 'wall'; else if (guard) act(u, 'block'); else if (u.st !== 'block' || u.at > .45) pose(u); return; }
    if (u.k === 'captain' && T && u.cool <= 0 && u.on) { const p = u.hp / u.max; if (p < (u.calls ? .34 : .67) && (u.calls || 0) < 2) { u.calls = (u.calls || 0) + 1; act(u, 'call'); return; } if (ad > 3.4 && ad < 7.5 && G.rnd() < .03) { act(u, 'leap'); u.T = T.id; u.lx = T.x - sign(dx) * 1.2; return; } }
    if (T && free) { if (u.side && ad < 1.2 + reach && u.cool > .5 && !K.poise) { u.vx *= .8; u.face = sign(dx); } else walk(G, u, T.x - sign(dx) * (reach - .15), K.speed * (R || 1), dt); pose(u); return; }
    if (u.side) { if (Math.abs(h.x - u.x) > .8) walk(G, u, h.x + (u.z - .5) * 3, K.speed * .7, dt); pose(u); return; }
    const to = G.order === 'wall' ? G.anchor + G.side * u.slot * -.42 : h.x - h.face * (.9 + u.slot * .55), there = walk(G, u, to, speed(G, u, to), dt); if (there || Math.abs(to - u.x) < .2) u.face = G.order === 'wall' ? G.side : h.face; if (G.order === 'wall' && Math.abs(to - u.x) < .35) { if (u.st !== 'wall') act(u, 'wall'); u.vx *= .5; } else pose(u);
  }
  const speed = (G, u, x) => { const d = Math.abs(x - u.x); return u.K.speed * (d > 5 ? 1.55 : d > 1.5 ? 1.25 : .7); }, pose = u => { const v = Math.abs(u.vx), s = v > 2.4 && !u.K.poise ? 'run' : v > .35 ? 'walk' : 'idle'; if (u.st !== s) act(u, s); };
  function turn(G, u, T) { if (T.k !== 'hero') return true; let n = 0; for (const f of G.units) if (f !== u && f.side === 1 && alive(f) && f.T === T.id && (f.st === 'hit' || f.st === 'sweep') && !f.K.range) n++; return n < (G.easy ? 1 : 2); } // no more than two at once on the hero
  function blow(G, u, dt, F) {
    const K = u.K, wind = (u.st === 'sweep' ? 1.15 : u.st === 'leap' ? 1.25 : 1) * K.wind; u.vx *= .8;
    if (u.st === 'call') { if (!u.done && u.at > .7) { u.done = 1; for (let i = 0; i < 2 + u.calls; i++) { const n = unit(G, i === 1 ? 'goblin' : 'raider', 1, Math.min(L.w - 4, G.hero.x + 9 + i * .9), 2); n.y = under(n.x, 9) ?? 2; n.band = u.band; } ev(G, 'call', u, {}); } if (u.at > 1.4) { act(u, 'idle'); u.cool = .6; } return; }
    if (u.st === 'leap' && u.at > wind * .4 && !u.up) { u.up = 1; u.vy = 7.4; u.on = false; } if (u.st === 'leap' && u.up && !u.on) u.vx = clamp((u.lx - u.x) * 3.2, -8, 8);
    if (!u.done && u.at >= wind && (u.st !== 'leap' || u.on)) { u.done = 1; u.hitAt = u.at;
      if (K.range) { const T = G.units.find(f => f.id === u.T); if (T) loose(G, u, T); }
      else { const b = u.boost || 1; if (u.st === 'leap') { for (const f of F) if (Math.abs(f.x - u.x) < 3.1 && f.on && Math.abs(f.y - u.y) < 1) harm(G, f, K.dmg * 1.15, u, { heavy: 1 }); ev(G, 'slam', u, {}); G.shake = .7; } else { const wall = u.side === 0 && G.order === 'wall'; strike(G, u, K.dmg * b * (wall ? 1.35 : 1) * (.9 + G.rnd() * .2), u.st === 'sweep' ? K.reach + .25 : K.reach + .1, { one: !K.poise, heavy: !!K.poise, wide: 1 }); ev(G, 'foeswing', u, { big: !!K.poise }); } } }
    if (u.done && u.at > u.hitAt + K.back) { act(u, 'idle'); u.up = 0; u.cool = u.side === 0 ? .35 + G.rnd() * .6 : (K.poise ? .5 : .7) + G.rnd() * (K.poise ? .7 : 1.1); if (K.range) { u.cool = .4; if (u.loosed) G.volley[u.side] = 1.5; u.loosed = 0; } }
  }
  function loose(G, u, T) { const x0 = u.x + u.face * .5, y0 = u.y + 1.35, dx = T.x + T.vx * .3 - x0, d = Math.abs(dx), g = 12, t = clamp(d / 15, .22, 1), dy = T.y + T.K.h * (.45 + G.rnd() * .3) - y0; G.arrows.push({ x: x0, y: y0, vx: dx / t * (.97 + G.rnd() * .06), vy: dy / t + g * t / 2, g, side: u.side, d: u.K.dmg * (1 + .12 * (u.grade || 0)), by: u, t: 0 }); ev(G, 'loose', u, {}); }
  function arrows(G, dt) { for (const a of G.arrows) { if (a.stuck) { a.stuck -= dt; continue; } a.t += dt; const oy = a.y; a.x += a.vx * dt; a.vy -= a.g * dt; a.y += a.vy * dt; for (const u of G.units) if (u.side !== a.side && alive(u) && Math.abs(u.x - a.x) < u.K.w + .12 && a.y > u.y && a.y < u.y + u.K.h && !(u.k === 'hero' && u.safeT > 0)) { harm(G, u, a.d, { x: a.x - a.vx, side: a.side, k: a.by.k, K: a.by.K, stun: 0, kills: 0 }, { arrow: 1 }); if (!alive(u) && a.by.side === 0) { a.by.kills++; grade(a.by); } a.dead = 1; break; } if (a.dead) continue; const f = under(a.x, oy, .02), s = L.solids.some(s => a.x > s[0] && a.x < s[0] + s[2] && a.y > s[1] && a.y < s[1] + s[3]) || barAt(G, a.x, a.y, .05); if (s || f !== null && a.y <= f) { if (!s) a.y = f; a.stuck = 5; } if (a.t > 4) a.dead = 1; } G.arrows = G.arrows.filter(a => !a.dead && !(a.stuck <= 0)); }
  function step(G, I = {}, dt = DT) {
    if (G.stop > 0) { G.stop -= dt; const h = G.hero; if (I.jump) h.buf = .13; if (I.cut) h.cutBuf = .22; if (I.roll) h.rollBuf = .15; if (I.order) order(G, I.order); return; }
    G.t += dt; G.shake = Math.max(0, G.shake - dt * 1.6); G.charge = Math.max(0, G.charge - dt); G.rush = Math.max(0, (G.rush || 0) - dt); G.volley[0] -= dt; G.volley[1] -= dt; if (G.won) G.won += dt; hero(G, I, dt);
    const A = G.units.filter(u => u.side === 0 && alive(u)), B = G.units.filter(u => u.side === 1 && alive(u)); let sp = 0, bw = 0; for (const u of A) if (u.k === 'spear') u.slot = sp++; else if (u.k === 'bow') u.slot = bw++;
    for (const u of G.units) { if (u === G.hero || u.away) continue; if (!alive(u)) { u.at += dt; u.vx *= .9; if (!u.on || Math.abs(u.vx) > .02) move(G, u, dt); continue; } if (Math.abs(u.x - G.hero.x) > 30 && u.side) continue; think(G, u, dt, A, B); if (alive(u) || u.st === 'die') move(G, u, dt); }
    const all = [...A, ...B].sort((p, q) => p.x - q.x); for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length && all[j].x - all[i].x < 1.2; j++) { const p = all[i], q = all[j]; if (Math.abs(p.y - q.y) > 1 || !alive(p) || !alive(q) || p.flee > 0 || q.flee > 0) continue; const same = p.side === q.side, hr = p.k === 'hero' || q.k === 'hero'; if (same && hr) continue; if (hr && G.hero.st === 'roll') continue; const need = same ? .34 : p.K.w + q.K.w + .05, gap = need - (q.x - p.x); if (gap > 0) { const m = Math.min(gap / 2, same ? .015 : .05), wp = p.K.poise ? .2 : 1, wq = q.K.poise ? .2 : 1; push(G, p, -m * wp); push(G, q, m * wq); } }
    arrows(G, dt); G.foes = B.filter(u => G.woke[u.band] && alive(u)).length; L.bands.forEach((b, i) => { if (G.woke[i] && !G.gone[i] && !G.units.some(u => u.band === i && alive(u))) { G.gone[i] = 1; for (const m of men(G)) if (Math.abs(m.x - G.hero.x) < 14) { m.nerve = 100; if (m.st !== 'die') m.cheer = 1.3; } ev(G, 'clear', G.hero, { band: i, name: b.name || '' }); if (G.battle === i) G.battle = null; } }); if (G.order === 'charge' && !G.foes && !G.rush) G.order = 'follow';
    for (const u of G.units) if (u.cheer > 0) u.cheer -= dt; G.units = G.units.filter(u => !u.away && (alive(u) || u === G.hero || u.at < 14));
  }
  const push = (G, u, d) => { const x = u.x + d; if (!u.on || u.post && Math.abs(x - u.home) > .5) return; const f = under(x, u.y, .3); if (f !== null && f > u.y - .3 && !barAt(G, x + sign(d) * u.K.w, u.y, u.K.h)) u.x = x; };
  const keep = G => ({ shrine: G.shrine, renown: G.renown, awake: G.awake, men: men(G).map(m => ({ k: m.k, kills: m.kills })), kills: G.kills, lost: G.lost + G.dead[0], easy: G.easy });
  const out = { create, step, order, keep, men, foes, ground, surfaces, under, alive, DT, GRAV, JUMP }; if (node) module.exports = out; else root.Sim = out;
})(this);
