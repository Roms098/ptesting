// One attack on a camp. Metres: (0, 0) is the middle of its gateway, y grows to the south. We come from the south, they stand at their posts.
// With 'open' the camp stands in the land: a fence with a gate before and one behind, the land's own ground (shut) all round, and people who can join late. Without it the field is a narrow lane, as in the studies.
// fight.js knows how people fight. This file adds the ground, what each side wants, the player, and what a sharp edge can take off.
(function (root) {
  const M = typeof module !== 'undefined' ? { ...require('./fight.js'), ...require('./folk.js') } : root, { Fight, ARMS, PUSH, AURA, LEAP, DT, cl, turnTo, personOf, RAIDERS } = M;
  const GAP = [6, 4.4, 3], EDGE_X = 4.1, NORTH = -19, HOME = 13, BOSS = { captain: 1, marshal: 1 }, LEAD = { ...BOSS, reaver: 1, knight: 1 }, ROAR = { orclord: 1, troll: 1 }, QUIVER = { player: 18, ours: 12, goblin: 7 }, SHARP = { axe: 1, sickle: 1, sword: 1, cleaver: 1, great: 1 }, DARK = 420, AWAY = 25, SAFE = 4.5, OPEN = .004, ROAM = 26;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  class Battle extends Fight {
    // folk: [{id, x, y, hp, skill, nerve, leg, arm, woke, hungry}], men: who stands there, both from town.js
    constructor(o) {
      super(o.seed); Object.assign(this, { level: o.level || 1, gap: GAP[o.fort || 0], wide: EDGE_X, order: 'follow', input: { x: 0, y: 0 }, mercy: o.mercy || 0, bits: [], open: o.open || null, shut: o.shut || null, ki0: o.ki || 0, raid: o.raid || null, siege: o.siege ? 2 : 1, ram: o.ram ? { x: 0, y: 6, t: 0, on: 0 } : null, vol: [0, 0] }); if (this.raid) { this.open = { hw: 0, d: 0, gap: 0, back: 0 }; this.order = this.raid.wild ? 'follow' : 'push'; if (this.raid.wild) this.alarm = 1; } if (this.open) this.wide = 99;
      this.gate = this.open && o.fort === 2 ? { hp: 1, t: -9 } : null; if (this.gate) { const land = this.shut; this.shut = (x, y) => land(x, y) || this.barred && Math.abs(y) < .4 && Math.abs(x) < this.gap / 2 + .2; }
      for (const p of o.folk) this.recruit(p);
      for (const f of this.f) this.slot(f);
      this.garrison(o.men || []);
    }
    get barred() { return !!this.gate && this.gate.hp > 0; }
    // One of ours comes into the fight, now or later.
    enlist(p) { const f = this.recruit(p); this.slot(f); if (f === this.me) for (const m of this.f) if (!m.side) this.slot(m); return f; }
    slot(f) { f.start0 = f.post; f.off = this.me ? { x: f.x - this.me.x, y: f.y - this.me.y } : { x: 0, y: 0 }; const d = Math.hypot(f.off.x, f.off.y); if (this.open && d > 3.2) { f.off.x *= 3.2 / d; f.off.y *= 3.2 / d; } }
    recruit(p) {
      const o = { ki: this.ki0 }, d = personOf(p.id), me = p.id === 'wystan', G = p.gear || [], K = { iron: G.includes('blade') ? 1.3 : 1, tough: G.includes('mail') ? .72 : 1, swift: 1, calm: 0, lungs: 1, ...p.mod }, old = !p.mod || (d.gifts || [d.gift]).includes('aura'), f = this.add({ side: 0, who: p.id, name: d.name, x: p.x, y: p.y, post: { x: p.x, y: p.y }, face: Math.PI, held: p.held || d.held, shield: p.held && p.held !== 'sword' ? null : d.shield || null, skill: p.skill ?? d.skill, bold: d.bold, fit: d.fit * (p.hungry ? .6 : 1), hp: p.hp ?? 1, leg: (p.leg ?? 1) * K.swift, arm: p.arm ?? 1, tough: K.tough * (me ? .4 : 1), helm: G.includes('helm'), iron: K.iron, lungs: K.lungs, look: d.look || p.id, woman: d.woman, home: [0, 1], start: p.hp ?? 1, cloth: me ? 2 : 1 }); if (f.held === 'bow') f.shafts = me ? QUIVER.player : QUIVER.ours; if (d.levy === 'horse') { f.horse = 1; f.mount = p.mount ? 1 : 0; }
        f.nerve = cl(f.nerve + (p.nerve || 0) + K.calm - (p.hungry ? .12 : 0), .3, 1.1); if (p.hungry) f.stam = .6;
        if (me) { f.player = 1; f.rank = Math.max(1, o.ki || 1); const well = [10, 10, 15, 21][o.ki || 0]; if (o.ki) { f.ki = f.kiMax = 1; f.well = well; } else if (old) f.spark = well; f.woke = 1; } else if (p.woke) { f.ki = f.kiMax = 1; f.well = d.spark || 5; f.rank = 2; } else if (p.chosen && d.spark) { f.spark = d.spark; f.rank = 2; }
        if (me) this.me = f; return f;
    }
    // A third before the gateway, a third behind it, a third deep in the camp with the leader. Bows stand behind the fence.
    garrison(men) {
      if (this.raid && this.raid.wild) return this.brood(men); if (this.raid) { const F = this.raid.froms || [this.raid.from], S = F.length; men.forEach((k, j) => { const { x, y } = F[j % S], i = j / S | 0, R = RAIDERS[k], f = this.add({ ...R, side: 1, cloth: 0, kind: k, x: x + (i % 4 - 1.5) * .9, y: y + (i >> 2) * 1, home: [0, 1], skill: cl(R.skill + this.level * .012 + (this.r() - .5) * .16), bold: cl(R.bold + .1 + (this.r() - .5) * .2) }); f.post = { x: f.x, y: f.y }; f.awake = 1; f.nerve = cl(f.nerve + .1 + this.level * .015, 0, 1.1); f.iron = 1 + this.level * .015; f.mount = this.raid.riders && !R.wild && j % 3 === 0 ? 1 : 0; f.burns = j % 3 !== 1 && !R.beast; if (f.held === 'bow') f.shafts = R.wild ? QUIVER.goblin : QUIVER.ours; if (ROAR[k]) this.boss = f; }); this.total = men.length; return; }
      const M0 = men.filter(k => !BOSS[k] && RAIDERS[k].held !== 'bow'), B0 = men.filter(k => RAIDERS[k].held === 'bow'), third = Math.ceil(M0.length / 3), rows = [[this.gate ? -1.8 : 1.7, 0], [-3.4, 0], [-9, 0]], place = [];
      M0.forEach((k, i) => { const row = Math.min(2, Math.floor(i / third)), n = Math.min(third, M0.length - row * third), c = n > 1 ? (i - row * third) / (n - 1) * 2 - 1 : 0; place.push([k, c * Math.min(3.2, n * .8) + (row === 1 ? .4 : 0), rows[row][0] + (i % 2) * .5]); });
      B0.forEach((k, i) => { const e = this.gap / 2 + .5; place.push([k, (i % 2 ? 1 : -1) * Math.min(3.7, e + (i >> 1) * .7), -1.3 - (i >> 1) * 1.4]); });
      men.filter(k => BOSS[k]).forEach(k => place.push([k, 0, -11.5]));
      for (const [k, x, y] of place) { const R = RAIDERS[k], f = this.add({ ...R, side: 1, cloth: 1, kind: k, x: x + (this.r() - .5) * .3, y, face: 0, home: [0, -1], skill: cl(R.skill + this.level * .012 + (this.r() - .5) * .16), bold: cl(R.bold + (this.r() - .5) * .24) }); f.post = { x: f.x, y: f.y }; f.nerve = cl(f.nerve + .16 + this.level * .02, 0, 1.15); f.iron = 1 + this.level * .02; if (BOSS[k]) this.boss = f; }
      this.total = men.length;
    }
    // A lair: no fence, no posts. They sit round their fire until they hear somebody.
    brood(men) { const { x, y } = this.raid.from; men.forEach((k, i) => { const R = RAIDERS[k], a = i * 2.4 + 1, r = R.beast ? .6 + i * .5 : 1.7 + i * .33, f = this.add({ ...R, side: 1, cloth: 0, kind: k, x: x + Math.cos(a) * r, y: y + Math.sin(a) * r * .8, face: this.r() * 6.28, home: [0, -1], skill: cl(R.skill + this.level * .01 + (this.r() - .5) * .16), bold: cl(R.bold + (this.r() - .5) * .16) }); f.post = { x: f.x, y: f.y }; f.full = f.hp; f.iron = 1 + this.level * .015; f.awake = 0; if (f.held === 'bow') f.shafts = QUIVER.goblin; if (ROAR[k] && !this.boss) this.boss = f; }); this.total = men.length; }
    prowl(f, T, d) {
      if (!f.awake && (T && d < 10 || f.hp < f.full)) this.stir(f); const home = this.raid.from; if (f.awake && T && dist(T, home) < ROAM && dist(f, home) < ROAM) return this.walk(f, this.through(f, T), f.big > 1.5 ? 2 : f.big > 1 ? 2.5 : 3.1); f.stam = cl(f.stam + DT * .12);
      if (f.awake) { if (!T || dist(f, f.post) < 1) f.awake = 0; return this.walk(f, this.through(f, f.post), 1.8); }
      if ((f.idle = (f.idle || this.r() * 5) - DT) < 0) { f.idle = 3 + this.r() * 5; f.roam = { x: f.post.x + (this.r() - .5) * 2.4, y: f.post.y + (this.r() - .5) * 2 }; } if (f.roam && dist(f, f.roam) > .4 && f.idle > 1.5) return this.walk(f, f.roam, .9); this.move(f, [0, 0], 8);
    }
    // One wakes, all wake. The big ones roar, and whoever hears it for the first time wants to be somewhere else.
    stir(f) { for (const m of this.f) if (m.side && m.state === 'fight' && !m.awake && dist(m, f) < 14) { m.awake = 1; if (ROAR[m.kind]) this.roar(m); } }
    roar(f) { f.roared = 1; this.note('roar', f); for (const e of this.foes(f)) if (dist(e, f) < 16 && !e.player) e.nerve -= .1 * (1.4 - e.bold); for (const m of this.f) if (m.wild && m !== f && m.state === 'fight') m.go = .9; }
    // One squad gets its own word: a place to go to, or one of the orders. A word to all takes it back.
    sort(f) { return f.horse ? 'riders' : f.held === 'bow' ? 'bows' : f.held === 'spear' ? 'spears' : f.held === 'fork' || f.held === 'hoe' ? 'forks' : 'blades'; }
    squad(k) { return this.f.filter(f => !f.side && !f.player && f.state === 'fight' && this.sort(f) === k); }
    send(k, x, y) { const L = this.squad(k); if (!L.length) return 0; const mx = L.reduce((n, f) => n + f.x, 0) / L.length, my = L.reduce((n, f) => n + f.y, 0) / L.length, E = this.f.filter(f => f.side && f.state === 'fight').sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0], a = E ? Math.atan2(E.x - x, E.y - y) : Math.atan2(x - mx, y - my), ux = Math.cos(a), uy = -Math.sin(a), W = Math.min(L.length, 6); L.map(f => [f, (f.x - mx) * ux + (f.y - my) * uy]).sort((p, q) => p[1] - q[1]).forEach(([f], i) => { const s = (i % W - (Math.min(W, L.length) - 1) / 2) * .95, row = (i / W | 0) * 1.1; f.own = { o: 'hold', x: x + ux * s - Math.sin(a) * row, y: y + uy * s - Math.cos(a) * row, at: this.t }; }); this.note('sent', L[0]); return L.length; }
    tell(k, o) { const L = this.squad(k); for (const f of L) f.own = o === this.order ? null : { o }; return L.length; }
    // Behind a wall, a tree or a cart most arrows go into the wood.
    covered(q, o) { if (!this.shut) return false; const x = q.x - Math.sin(o.dir) * .9, y = q.y - Math.cos(o.dir) * .9; return this.shut(x, y); }
    command(o) { this.order = o; for (const f of this.f) f.own = null; if (o === 'hold') this.close(); }
    // Hold line: shoulder to shoulder just before Wystan, everyone in the order he stands in, bows a step behind.
    close() {
      const me = this.me, L = this.f.filter(f => !f.side && f !== me && f.state === 'fight').sort((a, b) => a.x - b.x), S = L.filter(f => f.held !== 'bow'), A = L.filter(f => f.held === 'bow'), D = .8; if (!me || !L.length) return;
      const row = (Q, y) => { const w = (Q.length - 1) * D, x0 = this.open ? me.x - w / 2 : cl(me.x - w / 2, -3.8, Math.max(-3.8, 3.8 - w)); if (Math.abs(y) < .8) y = me.y < 0 ? -.8 : .8; Q.forEach((f, i) => { f.post = { x: x0 + i * D, y }; }); };
      const n = S.length > 9 ? Math.ceil(S.length / 2) : S.length; row(S.slice(0, n), me.y - .7); if (n < S.length) row(S.slice(n), me.y + .1); row(A, me.y + 1.1);
    }
    bound(q) { return this.order === 'hold' && !q.side && q.state === 'fight' && this.f.some(m => m !== q && !m.side && m.state === 'fight' && dist(m, q) < 1.2); }
    // Where Wystan stands, people do not lose heart so fast; in a closed line even less.
    steady() { for (const f of this.f) if (!f.side && f !== this.me) { const lost = (f.calm ?? f.nerve) - f.nerve; if (lost > 0 && f.state === 'fight') f.nerve += lost * ((this.me && this.me.state === 'fight' && dist(this.me, f) < 3.5 ? .4 : 0) + (this.bound(f) ? .2 : 0)); f.calm = f.nerve; } }
    leave() { this.left = 1; }
    foes(f) { const over = f.held === 'bow'; return super.foes(f).filter(e => over || !this.walled(f, e)); }
    // Is the wall between them?
    walled(a, b) {
      if (this.raid) return false; if (this.open) { const { hw, d, back } = this.open, S = (y, g) => { if (a.y < y === b.y < y) return false; const x = a.x + (b.x - a.x) * (y - a.y) / (b.y - a.y); return Math.abs(x) < hw && Math.abs(x) > g / 2 - .1; }, E = x => { if (a.x < x === b.x < x) return false; const y = a.y + (b.y - a.y) * (x - a.x) / (b.x - a.x); return y < 0 && y > -d; }; return S(0, this.barred ? 0 : this.gap) || S(-d, back) || E(-hw) || E(hw); }
      if (a.y < 0 === b.y < 0) return false; const t = a.y / (a.y - b.y); return Math.abs(a.x + (b.x - a.x) * t) > this.gap / 2 - .1; }
    // how far outside the fence
    outside(p) { const c = this.open; return Math.hypot(Math.max(0, Math.abs(p.x) - c.hw), Math.max(0, p.y, -c.d - p.y)); }
    within(p) { const c = this.open; return !this.raid && Math.abs(p.x) < c.hw && p.y < 0 && p.y > -c.d; }
    hedge(f, want) { if (!this.open) want[0] -= Math.max(0, f.x - this.wide) * 3 + Math.min(0, f.x + this.wide) * 3; }
    // Trees, houses and fences stop a body; it slides along them.
    slide(f, x, y) {
      if (!this.shut(f.x, f.y) || this.shut(x, y)) return; const dx = f.x - x, dy = f.y - y, v = Math.hypot(dx, dy); if (Math.abs(dy) > v * .3 && !this.shut(x, f.y)) { f.x = x; return; } if (Math.abs(dx) > v * .3 && !this.shut(f.x, y)) { f.y = y; return; } f.x = x; f.y = y; if (v < .004) return;
      const a = dx / v, b = dy / v, S = f.veer && this.t - f.veer.t < .5 ? [f.veer.s] : [1, -1]; // straight into something small: round it
      for (const d of [.4, .8, 1.2]) for (const s of S) { const X = x - b * s * d, Y = y + a * s * d; if (!this.shut(X, Y) && !this.shut(X + a * .5, Y + b * .5) && !this.shut(x - b * s * v, y + a * s * v)) { f.x = x - b * s * v; f.y = y + a * s * v; f.veer = { s, t: this.t }; return; } }
    }

    step() {
      if (!this.alarm && this.gone(1) * 2 >= this.total && this.total > 2) { this.alarm = 1; const e = this.f.find(f => f.side && f.state === 'fight'); if (e) this.note('horn', this.boss && this.boss.state === 'fight' ? this.boss : e); }
      const was = this.f.map(f => f.y), wasX = this.f.map(f => f.x); this.steady(); super.step(); this.steady();
      for (const [i, f] of this.f.entries()) { if (i >= was.length || f.state === 'dead' || f.state === 'gone') continue; if (this.open) { this.slide(f, wasX[i], was[i]); continue; } f.x = cl(f.x, -4.4, 4.4); const y0 = was[i]; if (Math.abs(f.x) > this.gap / 2 - .28) { if (y0 < 0 && f.y > -.32) f.y = -.32; else if (y0 >= 0 && f.y < .32) f.y = .32; } }
      if (this.gate) this.siegework(); if (this.raid) this.sack(); this.gallop();
      for (const b of this.bits) if (b.t < 5) { b.t += DT; if (b.z > 0 || b.vz > 0) { b.vz -= 9.8 * DT; b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT; b.turn += b.spin * DT; if (b.z <= 0) { b.z = 0; b.vz = b.vz < -1.4 ? -b.vz * .3 : 0; b.vx *= .5; b.vy *= .5; b.spin *= .4; this.spill(b, 1); } } }
      const me = this.me; if (me && me.spark && me.state === 'fight' && !me.a && (me.hp < .55 || (this.level === 1 && this.gone(1) * 3 >= this.total && this.f.some(e => e.side && e.state === 'fight' && dist(e, me) < 5)))) this.wake(me);
      if (me && me.state === 'fight' && me.kiMax && !me.bleedT) { me.bleed = Math.max(0, me.bleed - DT * .002); if (me.hp < .6 && me.bleed < .004) me.hp += DT * .008; }
      for (const f of this.f) if (f.state === 'yield' && f.lost !== 'foot') { f.left = this.foes(f).some(e => e.state === 'fight' && dist(e, f) < 5.5) ? 0 : (f.left || 0) + DT; if (f.left > 3.5) { f.state = 'flee'; f.ran = 0; f.kneel = 0; f.left = 0; f.why = 'chance'; this.note('slips away', f); } } // nobody watches him any more
      if (me && me.state === 'fight' && (this.open ? this.outside(me) > AWAY && !this.foes(me).some(e => e.state === 'fight' && dist(e, me) < 6) : me.y > HOME - .3 && this.t > 2)) this.leave();
      if (this.t > DARK && !this.left && !this.open) { this.note('dark', this.f[0]); this.leave(); }
    }
    // ---- the gate of a castle ----
    // Whoever strikes at it takes something off it: axes most, a lit blade more, the ram far more.
    siegework() {
      const g = this.gate, m = this.ram; if (g.hp <= 0) return; const at = f => !f.side && f.state === 'fight' && f.y > .2 && f.y < 1.7 && Math.abs(f.x) < this.gap / 2 + .5;
      for (const f of this.f) if (at(f) && f.a && f.a.w && f.a.phase === 'hit' && f.a.gate !== 1 && f.a.w.move !== 'shoot' && Math.abs(turnTo(f.face, Math.PI)) < 1) { f.a.gate = 1; this.batter((f.held === 'axe' || f.held === 'shovel' ? .02 : .011) * (f.iron || 1) * (f.lit ? 2.5 : 1), f); }
      if (!m) return; const C = this.f.filter(f => !f.side && !f.player && f.state === 'fight' && dist(f, m) < 2 && !f.busy2); m.on = Math.min(4, C.length); if (m.on > 1 && this.order !== 'back') { if (m.y > 1.15) m.y -= DT * .5 * m.on * .5; else if ((m.t += DT) > 1.5) { m.t = 0; this.batter(.028 * m.on, C[0]); } }
    }
    batter(k, f) { const g = this.gate; g.hp -= k * this.siege; g.t = this.t; this.note(g.hp > 0 ? 'gate' : 'gate falls', f); this.dust(f.x, .2, .7); if (g.hp <= 0) { g.hp = 0; this.alarm = 1; for (const e of this.f) if (e.side) { e.awake = 1; e.nerve -= .08; } } }
    // Those outside a barred gate go and break it.
    breach(f, d) {
      if (!this.barred || f.side || f.held === 'bow' || this.ord(f) === 'back' || this.ord(f) === 'hold' || this.within(f) || dist(f, { x: 0, y: 0 }) > 13 || d < 2.6 || f.a || this.ord(f) === 'follow' && this.me && Math.hypot(this.me.x, this.me.y) > 6) return false;
      const L = this.f.filter(q => !q.side && !q.player && q.held !== 'bow' && q.state === 'fight'), i = L.indexOf(f), m = this.ram, carry = m && i < 4, p = carry ? { x: (i % 2 ? .55 : -.55), y: m.y + .3 + (i >> 1) * .8 } : { x: ((i % 4) - 1.5) * .75, y: .95 + (i >> 2) * .9 }; f.go = 0; f.stam = cl(f.stam + DT * .09);
      if (dist(f, p) > .35) { this.walk(f, p, m && m.y > 1.2 && carry ? 1.5 : 2.4); return true; } this.move(f, [0, 0], 9); this.face(f, Math.PI, 6); if (!carry && p.y < 1.6 && f.stam > .3 && (f.wait -= DT) < 0) { f.wait = .5 + this.r() * .8; this.strike(f, f); } return true;
    }

    // ---- fire and plunder ----
    // They come for the houses, not for a fight. Two in three carry fire. When enough of it burns, or it takes too long, they are off with what they can carry.
    sack() { const R = this.raid, L = this.f.filter(f => f.side && f.state === 'fight'); if (!L.length || R.off || R.wild) return; if (R.who === 'wild' && this.t < 300 && L.some(f => this.foes(f).some(e => e.state === 'fight'))) return; if (R.targets.every(q => q.lit) && (R.linger = (R.linger || 0) + DT) > 7 || this.t > (R.limit || 95)) { R.off = 1; this.note('plunder', L[0]); for (const f of L) { f.a = null; f.state = 'flee'; f.why = 'loot'; f.loot = 1; f.ran = 0; } } }
    pillage(f, T, d) {
      const R = this.raid, near = q => dist(f, q); if (T && (d < 7 && !f.burns || d < 4.6)) return this.walk(f, this.through(f, T), 2.6);
      const q = f.burns && R.targets.filter(q => !q.lit).sort((a, b) => near(a) + (a.by && a.by !== f.id ? 9 : 0) - near(b) - (b.by && b.by !== f.id ? 9 : 0))[0]; if (!q) { if (T) return this.walk(f, this.through(f, T), 2.3); this.move(f, [0, 0], 8); return; }
      q.by = f.id; if (near(q) > 1.3) return this.walk(f, this.through(f, q), 2.7); f.mount = 0; this.move(f, [0, 0], 9); if ((f.torch = (f.torch || 0) + DT) > 1.7) { f.torch = 0; q.lit = 1; this.note('sets fire', f); }
    }

    // ---- horses ----
    // Whoever rides is fast and high; at full speed he rides people down. Close to a line of men a raider jumps off.
    gallop() {
      for (const f of this.f) { if (!f.mount) continue; f.hoof = (f.hoof || 0) + (f.moved || 0) / 60 / ((f.moved || 0) > 5.5 ? 3.4 : (f.moved || 0) > 2.4 ? 2.5 : 1.7); if (f.state === 'dead' || f.state === 'yield') { f.mount = 0; this.note('falls from the horse', f); continue; } if (f.side && f.state === 'fight') { const T = this.foes(f).find(e => dist(e, f) < 2.4); if (T && !(f.rode > 0)) { f.mount = 0; f.stam = cl(f.stam + .1); this.note('dismounts', f); continue; } }
        const v = Math.hypot(f.vx, f.vy); if (v > 4.2) this.brace(f); if (!f.mount) continue; f.rode = Math.max(0, (f.rode || 0) - DT); if (v < 4.2) continue; for (const e of this.foes(f)) if (e.state === 'fight' && !e.mount && e.big > 1.5 && dist(e, f) < 1.4) { if (!(e.down > this.t)) { e.down = this.t + 1.4; this.wound(e, f, f.held === 'spear' ? .4 : .15, Math.atan2(f.vx, f.vy), false, 'body'); } f.vx *= -.3; f.vy *= -.3; } else if (e.state === 'fight' && !e.mount && dist(e, f) < 1 + ((e.big || 1) - 1) * .4 && !(e.down > this.t)) { e.down = this.t + 1.4; e.a = null; this.start(e, 'hurt', { T: .7, soft: 1 }); const k = 3.2 / v; e.vx = f.vx * k; e.vy = f.vy * k; e.nerve -= .1; this.note('ridden down', e, f); this.wound(e, f, .13 + this.r() * .12 + (f.held === 'spear' ? .22 : 0), Math.atan2(f.vx, f.vy), true, 'body'); f.vx *= .8; f.vy *= .8; } }
    }
    // A spear with its foot in the ground, and someone behind it who does not step aside: no horse runs into that twice.
    brace(f) { for (const e of this.foes(f)) if (e.state === 'fight' && !e.mount && (e.held === 'spear' || e.held === 'fork') && !(e.a && e.a.n === 'hurt') && dist(e, f) < 1.9 && !(f.braced > this.t) && Math.abs(turnTo(e.face, Math.atan2(f.x - e.x, f.y - e.y))) < .6) { f.braced = this.t + 2; if (this.r() < (f.player ? .25 : .45) + e.skill * .2) { this.note('stops a horse', e, f); this.thrown(f, Math.atan2(f.x - e.x, f.y - e.y)); this.wound(f, e, .2 + this.r() * .15, Math.atan2(f.x - e.x, f.y - e.y), false, 'body'); return; } } }
    thrown(f, dir) { f.mount = 0; this.note('falls from the horse', f); this.start(f, 'hurt', { T: .7, soft: 1 }); f.vx = Math.sin(dir) * 2; f.vy = Math.cos(dir) * 2; }
    // Charge: down on them, through them, out on the other side, round and again.
    charge(f, T, d) {
      if (this.ord(f) !== 'push' || !T || f.a) return false; const R = f.run; if (!R || dist(f, R) < 1.4 || this.t > R.t) { const L = this.foes(f).filter(e => e.state === 'fight' && e.id !== f.last0), t = L.length ? L.reduce((m, e) => dist(e, f) < dist(m, f) ? e : m) : T, q = dist(t, f) || 1, ux = (t.x - f.x) / q, uy = (t.y - f.y) / q, near = q < 4; let p = null; for (const a of [0, .5, -.5, 1, -1, 1.6, -1.6]) { const c = Math.cos(a), s = Math.sin(a), k = near ? 8 : q + 6, x = f.x + (ux * c - uy * s) * k, y = f.y + (ux * s + uy * c) * k; if (!this.shut || !this.shut(x, y)) { p = { x, y }; break; } } f.run = { ...(p || t), t: this.t + 3.6 }; f.last0 = near ? null : t.id; if (!f.cried) { f.cried = 1; this.note('charge', f); } }
      this.walk(f, this.through(f, f.run), 3.1); return true;
    }
    // Nobody near: arrows that lie about are gathered again.
    glean(f, d) { if (f.held !== 'bow' || f.shafts === undefined || d < 9 && f.shafts > 0 || d < 4 || f.shafts >= QUIVER.ours) return false; let b = null, k = 7; for (const o of this.arrows) if (o.stuck) { const q = dist(o, f); if (q < k) { k = q; b = o; } } if (!b) return false; if (k > .6) this.walk(f, this.through(f, b), 2.3); else { this.arrows.splice(this.arrows.indexOf(b), 1); f.shafts++; } return true; }
    // ---- squads ----
    // Bows of a side loose together: the word is given every few seconds. Few bows do not wait for each other.
    loose(f, d, T) { const S = this.f.filter(m => m.side === f.side && m.held === 'bow' && m.shafts !== 0 && m.state === 'fight'); if (S.length < 3 || d < 4.5) return false; const V = this.vol; if (this.t > V[f.side]) { V[f.side] = this.t + 2.9; this.note('volley', f); } this.await(f, T); const near = d < 8.8 && Math.abs(turnTo(f.face, Math.atan2(T.x - f.x, T.y - f.y))) < .3; if (near && f.stam > .2 && V[f.side] - this.t > 2.5 && f.shot !== V[f.side]) { f.shot = V[f.side]; this.strike(f, T); } return true; }
    // A line goes at the pace of its slowest: who is ahead of the others waits a little, who is behind hurries.
    pace(f, T, v) { if (this.raid || !this.open || !T || f.mount) return v; const L = this.f.filter(m => m.side === f.side && m.state === 'fight' && m.held !== 'bow' && !m.player && dist(m, f) < 6); if (L.length < 3) return v; const ux = (T.x - f.x) / (dist(T, f) || 1), uy = (T.y - f.y) / (dist(T, f) || 1), mid = L.reduce((n, m) => n + m.x * ux + m.y * uy, 0) / L.length, lead = f.x * ux + f.y * uy - mid; return v * cl(1 - lead * .35, .55, 1.3); }
    squads(side) { const G = { spears: [], blades: [], forks: [], bows: [], riders: [] }; for (const f of this.f) if (f.side === side && !f.player && !BOSS[f.kind]) G[this.sort(f)].push(f); return Object.entries(G).map(([k, L]) => { const up = L.filter(f => f.state === 'fight'); return { k, n: up.length, all: L.length, hp: up.reduce((n, f) => n + cl(f.hp), 0) / (L.length || 1), nerve: up.reduce((n, f) => n + cl(f.nerve), 0) / (up.length || 1), shafts: up.reduce((n, f) => n + (f.shafts || 0), 0), x: up.reduce((n, f) => n + f.x, 0) / (up.length || 1), y: Math.min(...up.map(f => f.y)) }; }).filter(q => q.n); }
    gone(side) { return this.f.filter(f => f.side === side && f.state !== 'fight').length; }

    think(f) {
      if (f.a && f.a.n === 'bind') return this.binding(f);
      if (f.player) return this.drive(f);
      if (f.a) return super.think(f);
      const foes = this.foes(f); let T = null, d = 99; for (const e of foes) { const q = dist(e, f) + (e.state === 'flee' ? 3 : 0); if (q < d) { d = q; T = e; } }
      if (d > SAFE && this.tend(f)) return; if (!f.side && this.glean(f, d)) return; if (f.horse && f.mount && this.charge(f, T, d)) return;
      const bow = f.held === 'bow' && f.shafts !== 0, near = bow ? 8.6 : f.big > 1.5 ? 4.6 : 3.8;
      if (f.side) { if (T && (d < near || (f.busy && !bow && d < near + 1))) { if (this.raid && this.raid.wild && !f.awake) this.stir(f); if (ROAR[f.kind] && !f.roared) this.roar(f); f.busy = f.awake = 1; if (bow && d > 3) f.shy = 0; if (bow && this.loose(f, d, T)) return; return super.think(f); } f.busy = 0; return this.raid ? this.raid.wild ? this.prowl(f, T, d) : this.pillage(f, T, d) : this.guard(f, T, d); }
      if (this.breach(f, d)) return;
      const post = this.postOf(f), away = Math.hypot(f.x - post.x, f.y - post.y), ord = this.ord(f), push = ord === 'push', back = ord === 'back';
      const follow = ord === 'follow', reach = push ? 40 : bow ? near : back && away > 1.4 ? 1.7 : near;
      if (ord === 'hold' && away > .5 && d > 2.6) return this.walk(f, this.through(f, post), 2.4); // first the line, then the fight
      if (!T || d > reach || (!push && !bow && T && Math.hypot(T.x - post.x, T.y - post.y) > 4.6 && d > 2)) { f.stam = cl(f.stam + DT * .1); f.go = 0; if (push && T) return this.walk(f, this.through(f, T), this.raid ? 3 : this.open ? this.pace(f, T, d < 7 ? 2.9 : 2.3) : 1.9); if (away > .25) return this.walk(f, this.through(f, post), away > 2 ? (follow ? 3.1 : 2.6) : 1.2 + (follow ? away * .8 : 0)); this.move(f, [0, 0], 8); this.face(f, T ? Math.atan2(T.x - f.x, T.y - f.y) : Math.PI, 4); return; }
      if (bow && this.loose(f, d, T)) return;
      super.think(f);
      if (!push && !f.a && f.state === 'fight' && away > 2.4) { const p = this.through(f, post), q = dist(p, f) || 1; f.vx += (p.x - f.x) / q * .16; f.vy += (p.y - f.y) / q * .16; }
    }
    await(f, T) { f.stam = cl(f.stam + DT * .12); f.go = 0; this.move(f, [0, 0], 8); this.face(f, Math.atan2(T.x - f.x, T.y - f.y), 6); }
    // ---- cloth on a wound ----
    // It takes both hands and some seconds, so nobody does it with a raider near. Each person carries little cloth.
    safe(f, r = SAFE) { return !this.foes(f).some(e => e.state === 'fight' && dist(e, f) < r); }
    canBind(f, q) { return f.state === 'fight' && !f.a && f.cloth > 0 && q.bleed > OPEN && (q === f ? 1 : q.side === f.side && (q.state === 'fight' || q.state === 'yield') && !(q.a && q.a.w)) && !this.f.some(m => m !== f && m.a && m.a.n === 'bind' && m.a.on === q.id) && this.safe(f) && this.safe(q); }
    worst(f, reach) { let T = null, b = 0; for (const q of this.f) { if (dist(q, f) > reach || !this.canBind(f, q)) continue; const v = q.bleed + (q.state === 'yield' ? .01 : 0) + (1 - q.hp) * .01 - dist(q, f) * .001; if (v > b) { b = v; T = q; } } return T; }
    toBind(f) { return this.worst(f, 1.3); }
    tend(f) { const q = this.worst(f, f.side ? 0 : 6); if (!q) return false; if (dist(q, f) > 1) this.walk(f, this.through(f, q), 2.4); else this.bind(f, q); return true; }
    bind(f, q) { this.light(f, false); this.start(f, 'bind', { T: (q === f ? 2.4 : 1.9) * (f.arm < 1 ? 1.6 : 1), on: q.id }); this.note('binds', f, q); }
    binding(f) {
      const q = this.f[f.a.on], i = this.input; this.move(f, [0, 0], 12); if (q !== f) { this.face(f, Math.atan2(q.x - f.x, q.y - f.y), 9); if (q.state === 'fight' && !q.player && !q.a) q.vx = q.vy = 0; }
      if (!this.safe(f, 2.8) || !this.safe(q, 2.8) || q.state === 'dead' || q.state === 'gone' || dist(q, f) > 1.7 || (f.player && (Math.hypot(i.x, i.y) > .3 || i.cut || i.dodge))) { f.a = null; this.note('bind broken', f); return; }
      if ((f.a.t += DT) < f.a.T) return;
      f.a = null; f.cloth--; q.bleed = 0; q.hp = Math.min(q.start ?? 1, q.hp + .06); if (q.leg < .75 && !q.lost) q.leg = .75; for (const c of q.cuts || []) c.bound = 1; this.note('bound', q, f);
    }
    ord(f) { return f.own ? f.own.o : this.order; }
    postOf(f) { if (f.own && f.own.x !== undefined) return f.own; const o = this.ord(f); if (o === 'back') return f.start0; if (o === 'follow' && this.me && this.me.state === 'fight') return { x: this.open ? this.me.x + f.off.x : cl(this.me.x + f.off.x, -3.7, 3.7), y: this.me.y + f.off.y }; return f.post; }
    // the next point to walk to, so that the gateway is used
    through(f, p) {
      if (this.open) return this.round(f, p);
      if (f.y < 0 === p.y < 0) return p; const g = this.gap / 2 - .55, x = cl(f.x, -g, g), s = Math.sign(f.y || -1); return Math.abs(f.x) > g + .05 && Math.abs(f.y) < 1.1 ? { x, y: s * .8 } : Math.abs(f.y) > 1.1 ? { x: cl(p.x + (f.x - p.x) * .5, -g, g), y: s * .9 } : { x, y: -s * 1.2 }; }
    // In a village: round the houses, by the ways of the land.
    trail(f, p) { if (dist(f, p) < 2.2 || !this.raid.way) return p; const w = f.trail; if (!w || this.t > w.t || Math.hypot(w.to.x - p.x, w.to.y - p.y) > 2) f.trail = { t: this.t + 1.4 + this.r() * .6, to: { x: p.x, y: p.y }, L: this.raid.way(f.x, f.y, p.x, p.y) || [] }; const L = f.trail.L; while (L.length && Math.hypot(L[0][0] - f.x, L[0][1] - f.y) < .55) L.shift(); return L.length ? { x: L[0][0], y: L[0][1] } : p; }
    // The next point on the way round a fence or through one of its gates.
    round(f, p) {
      if (this.raid) return this.trail(f, p);
      if (!this.walled(f, p)) return p; const { hw, d, back } = this.open, a = this.within(f), b = this.within(p), M = 1, best = (L, of) => L.reduce((m, q) => of(q) < of(m) ? q : m);
      if (a === b) { if (a) return p; const C = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => ({ x: x * (hw + M), y: y > 0 ? M : -d - M })), see = C.filter(c => !this.walled(f, c) && dist(c, f) > .6); return see.length ? best(see, c => dist(c, f) + dist(c, p)) : p; }
      const G = [{ y: 0, s: 1, w: this.gap }, { y: -d, s: -1, w: back }].map(g => ({ ...g, out: { x: 0, y: g.y + g.s * M }, inn: { x: 0, y: g.y - g.s * M } })), o = a ? p : f, g = best(G, g => dist(g.out, a ? f : p) + dist(g.out, o) + (this.walled(o, g.out) ? 2 * hw : 0) + (this.barred && !g.y && (a || f.side) ? 99 : 0)), from = a ? g.inn : g.out, to = a ? g.out : g.inn, lim = g.w / 2 - .5, x = cl(f.x, -lim, lim);
      if (Math.abs(f.y - g.y) < 1.4 && Math.abs(f.x) < g.w / 2 + .1) return { x, y: to.y + (a ? g.s : -g.s) * .4 }; const at = { x: cl(p.x + (f.x - p.x) * .5, -lim, lim), y: from.y }; return this.walled(f, at) ? this.round(f, from) : at;
    }
    walk(f, p, v) {
      if (this.open) { const w = f.wasAt, q = Math.hypot(p.x - f.x, p.y - f.y); if (w && this.t - w.t > .5) { f.side0 = q > .8 && Math.hypot(w.x - f.x, w.y - f.y) < .25 ? { t: this.t + .7, k: this.r() < .5 ? 1 : -1 } : f.side0; f.wasAt = null; } f.wasAt ||= { x: f.x, y: f.y, t: this.t }; if (f.side0 && this.t < f.side0.t && q > .8) p = { x: f.x + (-(p.y - f.y) * f.side0.k + (p.x - f.x) * .3) / q * 2, y: f.y + ((p.x - f.x) * f.side0.k + (p.y - f.y) * .3) / q * 2 }; } // stuck on something: a step to the side
      if (f.mount) v *= 2.3; const dx = p.x - f.x, dy = p.y - f.y, d = Math.hypot(dx, dy) || .01, k = v * f.leg * Math.min(1, d * 1.6 + .2), want = [dx / d * k, dy / d * k]; for (const m of this.f) if (m !== f && m.state === 'fight') { const ax = f.x - m.x, ay = f.y - m.y, q = Math.hypot(ax, ay) || .01; if (q < .9) { want[0] += ax / q * (.9 - q) * 2; want[1] += ay / q * (.9 - q) * 2; } } this.hedge(f, want); this.move(f, want, 7); this.face(f, Math.atan2(f.vx, f.vy), 7); }
    // A man at his post wakes when someone comes near, when a mate beside him fights or bleeds, or at the horn. He does not run far from his post unless the horn has sounded.
    guard(f, T, d) {
      if (this.barred && !this.within(f)) return this.walk(f, this.through(f, f.post), 2.4); if (this.barred && f.awake && f.held !== 'bow') { const p = { x: f.post.x, y: Math.min(f.post.y, -1.6) }; if (dist(f, p) > .4) this.walk(f, p, 2.2); else { this.move(f, [0, 0], 8); this.face(f, 0, 3); } return; } if (this.alarm || (T && d < 5.2) || f.hp < 1 || this.f.some(m => m.side && m !== f && m.busy && m.state === 'fight' && dist(m, f) < 3.6)) f.awake = 1;
      const from = dist(f, f.post); if (f.awake && T && (this.alarm || (d < 9 && from < 6))) return this.walk(f, this.through(f, T), BOSS[f.kind] ? 1.7 : this.pace(f, T, 2.3));
      if (from > .3) { this.walk(f, this.through(f, f.post), 1.7); return; } f.awake = 0; f.stam = cl(f.stam + DT * .1); this.move(f, [0, 0], 8); this.face(f, T && d < 12 ? Math.atan2(T.x - f.x, T.y - f.y) : Math.sin(this.t * .3 + f.id * 2) * .7, 2);
    }
    // where one runs to
    exit(f) { const c = this.open; if (this.raid && f.side) return this.raid.from; if (!c) return { x: f.x * .6, y: f.side ? NORTH : HOME }; if (this.within(f)) return f.side ? { x: 0, y: -c.d - 9 } : { x: 0, y: 9 }; const me = this.foes(f).filter(e => e.state === 'fight').sort((a, b) => dist(a, f) - dist(b, f))[0], q = me ? dist(me, f) || 1 : 1; return me ? { x: f.x + (f.x - me.x) / q * 9, y: f.y + (f.y - me.y) / q * 9 + (f.side ? 0 : 4) } : { x: f.x, y: f.y + (f.side ? -9 : 9) }; }
    flee(f) {
      const out = this.open ? this.exit(f) : f.side ? { x: cl(f.x, -3, 3), y: NORTH - 1 } : { x: cl(f.x, -1.5, 1.5), y: HOME + 1 }, p = this.through(f, out), foes = super.foes(f).filter(e => e.state === 'fight'); let x = p.x - f.x, y = p.y - f.y; const d = Math.hypot(x, y) || 1; x /= d; y /= d;
      for (const e of foes) { const dx = f.x - e.x, dy = f.y - e.y, q = Math.hypot(dx, dy) || .1; if (q < 2.2) { x += dx / q / q * .8; y += dy / q / q * .5; } }
      this.face(f, Math.atan2(x, y), 8); const v = 3.9 * f.leg * (.8 + f.fit * .25) * (f.lost ? .8 : 1); this.move(f, [Math.sin(f.face) * v, Math.cos(f.face) * v], 6); f.ran = (f.ran || 0) + DT;
      if (this.open ? this.outside(f) > AWAY || f.ran > 16 : (f.side ? f.y < NORTH - .4 : f.y > HOME) || f.ran > 26) { f.state = 'gone'; f.vx = f.vy = 0; }
    }

    // ---- the player ----
    drive(f) {
      const i = this.input, foes = this.foes(f), m = Math.hypot(i.x, i.y); let T = null, d = 99; for (const e of foes) { const q = dist(e, f) - (e.state === 'fight' ? 0 : -1) - (m > .2 ? ((e.x - f.x) * i.x + (e.y - f.y) * i.y) / m * .25 : 0); if (q < d) { d = q; T = e; } }
      f.stam = cl(f.stam + DT * (f.a ? 0 : .13 * (f.lungs || 1))); f.shy = 0; f.rest = 0;
      if (f.a) { this.act(f); if (f.a) { const a = f.a; if (i.dodge && a.w && a.phase === 'back' && a.t > .1) f.a = null; else { if (a.w && a.phase !== 'hit' && m > .2) { f.vx += i.x * .1; f.vy += i.y * .1; } return; } } }
      if (i.dodge && f.mount) { i.dodge = 0; f.mount = 0; this.note('dismounts', f); return; }
      if (i.dodge) { i.dodge = 0; if (f.stam > .08) { if (m > .25) { f.stam = cl(f.stam - .09); if (f.lit && f.ki > .12) { f.ki -= AURA.step; const g = [i.x / m * 2.1, i.y / m * 2.1]; this.start(f, 'dash', { T: .22, go: 1, g, q: 0, q0: [f.x, f.y], from: T ? T.id : f.id }); this.dust(f.x, f.y, .8); } else this.start(f, 'back', { T: .32, go: 1.25 * f.leg, g: [i.x / m, i.y / m], from: T ? T.id : undefined }); this.note('dodge', f); } else { f.stam = cl(f.stam - .04); if (T && d < 3) f.face = Math.atan2(T.x - f.x, T.y - f.y); this.start(f, 'parry', { T: .46, go: 0, g: [0, 0], from: T && d < 3 ? T.id : undefined }); f.a.t = .1; this.note('parry', f); } return; } }
      if (i.bind) { i.bind = 0; const q = this.toBind(f); if (q) return this.bind(f, q); }
      if (i.ki) { i.ki = 0; this.light(f, !f.lit); }
      if (i.cut) { i.cut = 0; if (f.stam > .1) { const at = T && d < (this.arm(f).move === 'shoot' ? 11 : 3.2) ? T : null; if (at) f.face = Math.atan2(at.x - f.x, at.y - f.y); else if (m > .2) f.face = Math.atan2(i.x, i.y); if (at && f.lit && f.rank > 1 && d > 1.9 && f.ki > AURA.leap) { f.ki -= AURA.leap; this.note('leap', f, at); this.strike(f, at, LEAP, false, .7); } else this.strike(f, at || f, this.arm(f), false, .7); return; } }
      const v = (f.mount ? 6.6 : 2.9) * f.leg * (.8 + f.stam * .2), want = m > .12 ? [i.x * v, i.y * v] : [0, 0]; this.hedge(f, want); this.move(f, want, f.mount ? 3.4 : 12); if (f.mount) f.rode = 1;
      if (T && d < 2.8) this.face(f, Math.atan2(T.x - f.x, T.y - f.y), 11); else if (m > .12) this.face(f, Math.atan2(i.x, i.y), 11);
    }
    see(f, e) { return e === f ? null : super.see(f, e); }
// Heart is gone. What now? It depends on where he stands, who is near, and what he has heard about this village.
    lose(f, near) {
      if (f.player) return; if (f.wild) { f.nerve = .8; if (!f.last && f.hp < (f.full || 1) * .5) { f.last = 1; f.stam = Math.max(f.stam, .7); this.note('rage', f); } return; } if (f.spark) return this.wake(f); if (BOSS[f.kind]) { f.nerve = .6; return; }
      const foes = this.foes(f).filter(e => e.state === 'fight'), close = foes.filter(e => dist(e, f) < 3.2), out = this.through(f, this.exit(f)), L = dist(out, f) || 1, ux = (out.x - f.x) / L, uy = (out.y - f.y) / L;
      const shut = close.some(e => { const dx = e.x - f.x, dy = e.y - f.y, al = dx * ux + dy * uy; return al > 0 && al < 2.6 && Math.abs(dx * uy - dy * ux) < .9; }), lame = f.leg < .8, bad = f.hp < .35, blown = f.stam < .25, led = f.side && this.f.some(m => m.side === f.side && LEAD[m.kind] && m.state === 'dead');
      const why = [[shut && close.length > 1, 'surrounded', .4], [shut, 'cornered', .3], [lame, 'lame', .32], [bad, 'hurt', .2], [blown, 'blown', .14], [led, 'leader', .16]].filter(w => w[0]);
      let p = why.reduce((n, w) => n + w[2], 0) + (f.side ? Math.min(.25, this.mercy * .03) : 0); if (!close.length || close.some(e => e.wild)) p = 0; // nobody to kneel to: a monster takes no prisoners
      if (shut && !f.last && !lame && f.bold > .55 && this.r() < f.bold * .7) { f.last = 1; f.why = 'last'; f.nerve = .55; f.stam = Math.max(f.stam, .5); this.note('last stand', f); return; }
      f.a = null; f.go = 0; if (this.r() < p) { f.state = 'yield'; f.vx = f.vy = 0; f.why = why.length ? why[0][1] : 'mercy'; this.note('yield', f); } else { f.state = 'flee'; f.ran = 0; f.why = bad ? 'hurt' : led ? 'leader' : 'fear'; this.note('flee', f); } this.shake(f, .09);
    }
    die(f, dir) {
      if (f.player && !this.risen) { this.risen = 1; f.hp = .6; f.bleed = 0; f.leg = f.arm = 1; f.stam = 1; if (f.spark) this.wake(f); else { f.ki = f.kiMax || 0; f.empty = 0; this.start(f, 'awaken', { T: 1.5 }); } this.note('gets up again', f); return; } // once a battle the dead man gets up
      const was = f.state; super.die(f, dir); if (was !== 'dead' && f.side && LEAD[f.kind]) for (const m of this.f) if (m.side === f.side && m.state === 'fight') m.nerve -= BOSS[f.kind] ? .5 : .2 * (1.3 - m.bold); }

    // ---- what a sharp edge can take ----
    wound(q, f, sev, dir, edge, part) {
      const k = this.r(); part = part || (k < .16 ? 'head' : k < .42 ? 'arm' : k < .62 ? 'leg' : 'body'); sev *= (f.iron || 1) * (q.tough || 1) * (this.bound(q) ? .75 : 1) * (part === 'head' && q.helm ? .55 : 1);
      const keen = SHARP[f.held] && !edge || (f.lit && f.held !== 'bow'), was = q.state, blow = q.a && q.a.w ? q.a : null, luck = this.r(), k2 = f.lit ? .34 : .4;
      super.wound(q, f, sev, dir, edge, part);
      if (q.big > 1.1 && q.state === 'fight') { const m = 1 / q.big ** 2; q.vx *= m; q.vy *= m; q.shy *= q.beast ? 0 : .3; if (blow && sev < (q.beast ? .9 : .3)) q.a = blow; } // it takes more than that to stop something so heavy
      if (q.horse && q.mount && q.state === 'fight' && sev > .3) this.thrown(q, dir);
      if (q.wild) { if (q.beast || q.lost || !keen) return; if (q.state === 'dead') { if (was !== 'dead' && part === 'head' && luck < .8) this.cutOff(q, 'head', dir); return; } if ((part === 'arm' || part === 'leg') && sev > k2) { this.cutOff(q, part === 'arm' ? 'hand' : 'foot', dir); q.bleed += .022; if (part === 'leg') q.leg = .4; else q.arm = .4; } return; } // it looks at the stump, and comes on
      if (!keen || q.player || BOSS[q.kind] || q.lost || q.spark) return;
      if (q.state === 'dead') { if (was !== 'dead' && (part === 'head' ? luck < .8 : part === 'body' && f.lit && luck < .18)) this.cutOff(q, 'head', dir); else if (part === 'arm' && luck < .5) this.cutOff(q, 'hand', dir); return; }
      if ((part === 'arm' || part === 'leg') && sev > k2 && was !== 'yield') { this.cutOff(q, part === 'arm' ? 'hand' : 'foot', dir); q.bleed += .022; q.nerve = Math.min(q.nerve, .05); if (part === 'leg') { q.leg = .3; q.state = 'yield'; q.why = 'foot'; q.a = null; q.vx = q.vy = 0; } else { q.arm = .3; q.a = null; q.state = 'flee'; q.ran = 0; q.why = 'hand'; } this.shake(q, .12); }
    }
    cutOff(q, what, dir) { q.lost = what; q.lostT = this.t; const v = 1.6 + this.r() * 1.4; this.bits.push({ what, of: q.id, x: q.x, y: q.y, z: what === 'head' ? 1.5 : what === 'hand' ? .95 : .15, vx: Math.sin(dir || 0) * v + (this.r() - .5), vy: Math.cos(dir || 0) * v, vz: what === 'foot' ? 1 : 2.6 + this.r(), turn: 0, spin: 7 + this.r() * 6, t: 0 }); this.note('cut off ' + what, q); this.spill(q, what === 'head' ? 26 : 16, dir, 2.2); }

    over() { return !!this.result(); }
    result() {
      const R = this.f.filter(f => f.side), n = p => R.filter(p).length, dead = this.me && this.me.state === 'dead', won = !dead && (!!this.me || !!this.raid) && !n(f => f.state === 'fight');
      if (!dead && !won && (!this.left || this.raid && !this.raid.wild)) return null;
      return { won, left: !won && !dead, men: R.filter(f => f.state === 'fight').map(f => f.kind), killed: n(f => f.state === 'dead'), spared: won ? n(f => f.state === 'yield') : 0, fled: n(f => (f.state === 'flee' || f.state === 'gone') && !f.loot), looted: n(f => f.loot && f.state !== 'dead'), lit: this.raid ? this.raid.targets.filter(q => q.lit).map(q => q.i) : [], woke: !!(this.me && this.me.kiMax),
        folk: this.f.filter(f => !f.side).map(f => ({ id: f.who, hp: cl(f.hp, 0, 1), leg: Math.min(1, f.leg), arm: f.arm, lost: f.lost && f.state !== 'dead' ? f.lost : undefined, headless: f.lost === 'head', fate: f.state === 'dead' ? 'fell' : f.state === 'flee' || f.state === 'gone' ? 'ran' : f.state === 'yield' ? 'knelt' : 'stood', woke: !!f.kiMax && !f.player, hurt: f.start - f.hp > .08 })) };
    }
  }
  const out = { Battle, GAP, NORTH, HOME, BOSS }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
