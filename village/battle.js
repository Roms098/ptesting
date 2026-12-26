// One night at the gateway. Metres: (0, 0) is the middle of the gateway, y grows towards the village, the raiders come from y = -19.
// fight.js knows how people fight. This file adds the ground, what each side wants, the player, and what a sharp edge can take off.
(function (root) {
  const M = typeof module !== 'undefined' ? { ...require('./fight.js'), ...require('./folk.js') } : root, { Fight, ARMS, PUSH, AURA, LEAP, DT, cl, turnTo, FOLK, RAIDERS, NIGHTS } = M;
  const GAP = [6, 4.4, 3], EDGE_X = 4.1, NORTH = -19, HOME = 13, BARN = { x: -1.5, y: 10.4 }, SHARP = { axe: 1, sickle: 1 }, DAWN = 200, SAFE = 4.5, OPEN = .004;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  class Battle extends Fight {
    // folk: [{id, x, y, hp, skill, nerve, leg, arm, woke, hungry}], from town.js
    constructor(o) {
      super(o.seed); Object.assign(this, { night: o.night, wall: o.wall || 0, gap: GAP[o.wall || 0], wide: EDGE_X, order: 'hold', input: { x: 0, y: 0 }, looted: 0, food: o.food ?? 99, mercy: o.mercy || 0, bits: [], barn: BARN, waiting: NIGHTS[o.night - 1].come.map(w => [w[0] + 1, ...w.slice(1)]), total: 0, said: [] });
      this.total = this.waiting.reduce((n, w) => n + w.length - 1, 0);
      for (const p of o.folk) { const d = FOLK.find(q => q.id === p.id), me = p.id === 'wystan', f = this.add({ side: 0, who: p.id, name: d.name, x: p.x, y: p.y, post: { x: p.x, y: p.y }, face: Math.PI, held: d.held, shield: d.shield || null, skill: p.skill ?? d.skill, bold: d.bold, fit: d.fit * (p.hungry ? .6 : 1), hp: p.hp ?? 1, leg: p.leg ?? 1, arm: p.arm ?? 1, tough: (1 - .14 * (o.coats || 0)) * (me ? .4 : 1), iron: 1 + .13 * (o.iron || 0), home: [0, 1], start: p.hp ?? 1, cloth: me ? 2 : 1 });
        f.nerve = cl(f.nerve + (p.nerve || 0) - (p.hungry ? .12 : 0), .3, 1.1); if (p.hungry) f.stam = .6;
        if (me) { f.player = 1; f.rank = Math.max(1, o.ki || 1); const well = [10, 10, 15, 21][o.ki || 0]; if (o.ki) { f.ki = f.kiMax = 1; f.well = well; } else f.spark = well; f.woke = 1; } else if (p.woke) { f.ki = f.kiMax = 1; f.well = d.spark || 5; f.rank = 2; } else if (p.chosen && d.spark) { f.spark = d.spark; f.rank = 2; }
        if (me) this.me = f; }
    }
    foes(f) { const over = f.held === 'bow'; return super.foes(f).filter(e => over || !this.walled(f, e)); }
    // Is the wall between them?
    walled(a, b) { if (a.y < 0 === b.y < 0) return false; const t = a.y / (a.y - b.y); return Math.abs(a.x + (b.x - a.x) * t) > this.gap / 2 - .1; }
    hedge(f, want) { want[0] -= Math.max(0, f.x - this.wide) * 3 + Math.min(0, f.x + this.wide) * 3; }

    step() {
      while (this.waiting.length && this.t >= this.waiting[0][0]) { const w = this.waiting.shift(); w.slice(1).forEach((k, i, a) => { const R = RAIDERS[k], f = this.add({ ...R, side: 1, cloth: 1, kind: k, x: (i - (a.length - 1) / 2) * 1.5 + (this.r() - .5) * .5, y: NORTH + (i % 2) * 1.2 + this.r() * .6, face: 0, home: [0, -1], skill: cl(R.skill + this.night * .012 + (this.r() - .5) * .16), bold: cl(R.bold + (this.r() - .5) * .24), lane: (i - (a.length - 1) / 2) * 1.1 }); f.nerve = cl(f.nerve + .04 + this.night * .022, 0, 1.15); f.iron = 1 + this.night * .022; if (k === 'captain') this.boss = f; }); this.note('horn', this.f.at(-1)); }
      const was = this.f.map(f => f.y); super.step();
      for (const [i, f] of this.f.entries()) { if (i >= was.length || f.state === 'dead' || f.state === 'gone') continue; f.x = cl(f.x, -4.4, 4.4); const y0 = was[i]; if (Math.abs(f.x) > this.gap / 2 - .28) { if (y0 < 0 && f.y > -.32) f.y = -.32; else if (y0 >= 0 && f.y < .32) f.y = .32; } }
      for (const b of this.bits) if (b.t < 5) { b.t += DT; if (b.z > 0 || b.vz > 0) { b.vz -= 9.8 * DT; b.x += b.vx * DT; b.y += b.vy * DT; b.z += b.vz * DT; b.turn += b.spin * DT; if (b.z <= 0) { b.z = 0; b.vz = b.vz < -1.4 ? -b.vz * .3 : 0; b.vx *= .5; b.vy *= .5; b.spin *= .4; this.spill(b, 1); } } }
      const me = this.me; if (me && me.spark && me.state === 'fight' && !me.a && (me.hp < .55 || (this.night === 1 && this.gone(1) * 3 >= this.total && this.f.some(e => e.side && e.state === 'fight' && dist(e, me) < 5)))) this.wake(me);
      if (me && me.state === 'fight' && me.kiMax && !me.bleedT) { me.bleed = Math.max(0, me.bleed - DT * .002); if (me.hp < .6 && me.bleed < .004) me.hp += DT * .008; }
      for (const f of this.f) if (f.state === 'yield' && f.lost !== 'foot') { f.left = this.foes(f).some(e => e.state === 'fight' && dist(e, f) < 5.5) ? 0 : (f.left || 0) + DT; if (f.left > 3.5) { f.state = 'flee'; f.ran = 0; f.kneel = 0; f.left = 0; f.why = 'chance'; this.note('slips away', f); } } // nobody watches him any more
      if (this.t > DAWN && !this.morning) { this.morning = 1; this.waiting = []; this.note('light', this.f[0]); for (const f of this.f) if (f.side && f.state === 'fight') { f.a = null; f.state = 'flee'; } }
    }
    gone(side) { return this.f.filter(f => f.side === side && f.state !== 'fight').length; }

    think(f) {
      if (f.a && f.a.n === 'bind') return this.binding(f);
      if (f.player) return this.drive(f);
      if (f.a) return super.think(f);
      const foes = this.foes(f); let T = null, d = 99; for (const e of foes) { const q = dist(e, f) + (e.state === 'flee' ? 3 : 0); if (q < d) { d = q; T = e; } }
      if (d > SAFE && this.tend(f)) return;
      const bow = f.held === 'bow', near = bow ? 8.6 : 3.8;
      if (f.side) { if (T && (d < near || (f.busy && !bow && d < near + 1))) { f.busy = 1; if (bow && f.y > -2 && d > 3) f.shy = 0; return super.think(f); } f.busy = 0; return this.march(f); }
      const post = this.postOf(f), away = Math.hypot(f.x - post.x, f.y - post.y), push = this.order === 'push', back = this.order === 'back';
      const reach = push ? 14 : bow ? near : back && away > 1.4 ? 1.7 : near;
      if (!T || d > reach || (!push && !bow && T && Math.hypot(T.x - post.x, T.y - post.y) > 4.6 && d > 2)) { f.stam = cl(f.stam + DT * .1); f.go = 0; if (push && T) return this.walk(f, this.through(f, T), 1.9); if (away > .25) return this.walk(f, this.through(f, post), away > 2 ? 2.6 : 1.2); this.move(f, [0, 0], 8); this.face(f, T ? Math.atan2(T.x - f.x, T.y - f.y) : Math.PI, 4); return; }
      super.think(f);
      if (!push && !f.a && f.state === 'fight' && away > 2.4) { const p = this.through(f, post), q = dist(p, f) || 1; f.vx += (p.x - f.x) / q * .16; f.vy += (p.y - f.y) / q * .16; }
    }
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
    postOf(f) { return this.order === 'back' ? { x: cl(f.post.x * .75, -this.gap / 2 - .6, this.gap / 2 + .6), y: Math.max(f.post.y + 2, f.held === 'bow' ? 5 : 2.6) } : f.post; }
    // the next point to walk to, so that the gateway is used
    through(f, p) { if (f.y < 0 === p.y < 0) return p; const g = this.gap / 2 - .55, x = cl(f.x, -g, g), s = Math.sign(f.y || -1); return Math.abs(f.x) > g + .05 && Math.abs(f.y) < 1.1 ? { x, y: s * .8 } : Math.abs(f.y) > 1.1 ? { x: cl(p.x + (f.x - p.x) * .5, -g, g), y: s * .9 } : { x, y: -s * 1.2 }; }
    walk(f, p, v) { const dx = p.x - f.x, dy = p.y - f.y, d = Math.hypot(dx, dy) || .01, k = v * f.leg * Math.min(1, d * 1.6 + .2), want = [dx / d * k, dy / d * k]; for (const m of this.f) if (m !== f && m.state === 'fight') { const ax = f.x - m.x, ay = f.y - m.y, q = Math.hypot(ax, ay) || .01; if (q < .9) { want[0] += ax / q * (.9 - q) * 2; want[1] += ay / q * (.9 - q) * 2; } } this.hedge(f, want); this.move(f, want, 7); this.face(f, Math.atan2(f.vx, f.vy), 7); }
    // what raiders want: down the road, through the gateway, into the barn, and home with the food
    march(f) {
      f.stam = cl(f.stam + DT * .06); const v = f.kind === 'captain' ? 1.25 : f.kind === 'bowman' ? 1.5 : 1.75;
      if (f.y < -4) return this.walk(f, { x: cl(f.lane, -3.4, 3.4), y: f.y + 3 }, v);
      if (dist(f, BARN) < .75) { this.move(f, [0, 0], 8); this.face(f, Math.PI * 1.5, 6); f.grab = (f.grab || 0) + DT; if (f.grab > 2.4) { f.a = null; if (this.looted < this.food) { this.looted++; f.loot = 1; this.note('looted', f); } f.state = 'flee'; f.ran = 0; } return; }
      this.walk(f, this.through(f, BARN), f.y > 0 ? 2.5 : v);
    }
    flee(f) {
      const out = f.side ? { x: cl(f.x, -3, 3), y: NORTH - 1 } : { x: cl(f.x, -1.5, 1.5), y: HOME + 1 }, p = this.through(f, out), foes = super.foes(f).filter(e => e.state === 'fight'); let x = p.x - f.x, y = p.y - f.y; const d = Math.hypot(x, y) || 1; x /= d; y /= d;
      for (const e of foes) { const dx = f.x - e.x, dy = f.y - e.y, q = Math.hypot(dx, dy) || .1; if (q < 2.2) { x += dx / q / q * .8; y += dy / q / q * .5; } }
      this.face(f, Math.atan2(x, y), 8); const v = (f.loot ? 2.9 : 3.9) * f.leg * (.8 + f.fit * .25) * (f.lost ? .8 : 1); this.move(f, [Math.sin(f.face) * v, Math.cos(f.face) * v], 6); f.ran = (f.ran || 0) + DT;
      if ((f.side ? f.y < NORTH - .4 : f.y > HOME) || f.ran > 26) { f.state = 'gone'; f.vx = f.vy = 0; }
    }

    // ---- the player ----
    drive(f) {
      const i = this.input, foes = this.foes(f), m = Math.hypot(i.x, i.y); let T = null, d = 99; for (const e of foes) { const q = dist(e, f) - (e.state === 'fight' ? 0 : -1) - (m > .2 ? ((e.x - f.x) * i.x + (e.y - f.y) * i.y) / m * .25 : 0); if (q < d) { d = q; T = e; } }
      f.stam = cl(f.stam + DT * (f.a ? 0 : .13)); f.shy = 0; f.rest = 0;
      if (f.a) { this.act(f); if (f.a) { const a = f.a; if (i.dodge && a.w && a.phase === 'back' && a.t > .1) f.a = null; else { if (a.w && a.phase !== 'hit' && m > .2) { f.vx += i.x * .1; f.vy += i.y * .1; } return; } } }
      if (i.dodge) { i.dodge = 0; if (f.stam > .08) { if (m > .25) { f.stam = cl(f.stam - .09); if (f.lit && f.ki > .12) { f.ki -= AURA.step; const g = [i.x / m * 2.1, i.y / m * 2.1]; this.start(f, 'dash', { T: .22, go: 1, g, q: 0, q0: [f.x, f.y], from: T ? T.id : f.id }); this.dust(f.x, f.y, .8); } else this.start(f, 'back', { T: .32, go: 1.25 * f.leg, g: [i.x / m, i.y / m], from: T ? T.id : undefined }); this.note('dodge', f); } else { f.stam = cl(f.stam - .04); if (T && d < 3) f.face = Math.atan2(T.x - f.x, T.y - f.y); this.start(f, 'parry', { T: .46, go: 0, g: [0, 0], from: T && d < 3 ? T.id : undefined }); f.a.t = .1; this.note('parry', f); } return; } }
      if (i.bind) { i.bind = 0; const q = this.toBind(f); if (q) return this.bind(f, q); }
      if (i.ki) { i.ki = 0; this.light(f, !f.lit); }
      if (i.cut) { i.cut = 0; if (f.stam > .1) { const at = T && d < 3.2 ? T : null; if (at) f.face = Math.atan2(at.x - f.x, at.y - f.y); else if (m > .2) f.face = Math.atan2(i.x, i.y); if (at && f.lit && f.rank > 1 && d > 1.9 && f.ki > AURA.leap) { f.ki -= AURA.leap; this.note('leap', f, at); this.strike(f, at, LEAP, false, .7); } else this.strike(f, at || f, this.arm(f), false, .7); return; } }
      const v = 2.9 * f.leg * (.8 + f.stam * .2), want = m > .12 ? [i.x * v, i.y * v] : [0, 0]; this.hedge(f, want); this.move(f, want, 12);
      if (T && d < 2.8) this.face(f, Math.atan2(T.x - f.x, T.y - f.y), 11); else if (m > .12) this.face(f, Math.atan2(i.x, i.y), 11);
    }
    see(f, e) { return e === f ? null : super.see(f, e); }
// Heart is gone. What now? It depends on where he stands, who is near, and what he has heard about this village.
    lose(f, near) {
      if (f.player) return; if (f.spark) return this.wake(f); if (f.kind === 'captain') { f.nerve = .6; return; }
      const foes = this.foes(f).filter(e => e.state === 'fight'), close = foes.filter(e => dist(e, f) < 3.2), out = this.through(f, { x: f.x * .6, y: f.side ? NORTH : HOME }), L = dist(out, f) || 1, ux = (out.x - f.x) / L, uy = (out.y - f.y) / L;
      const shut = close.some(e => { const dx = e.x - f.x, dy = e.y - f.y, al = dx * ux + dy * uy; return al > 0 && al < 2.6 && Math.abs(dx * uy - dy * ux) < .9; }), lame = f.leg < .8, bad = f.hp < .35, blown = f.stam < .25, led = f.side && this.f.some(m => m.side === f.side && (m.kind === 'reaver' || m.kind === 'captain') && m.state === 'dead');
      const why = [[shut && close.length > 1, 'surrounded', .4], [shut, 'cornered', .3], [lame, 'lame', .32], [bad, 'hurt', .2], [blown, 'blown', .14], [led, 'leader', .16]].filter(w => w[0]);
      let p = why.reduce((n, w) => n + w[2], 0) + (f.side ? Math.min(.25, this.mercy * .03) : 0); if (!close.length) p = 0; // nobody to kneel to
      if (shut && !f.last && !lame && f.bold > .55 && this.r() < f.bold * .7) { f.last = 1; f.why = 'last'; f.nerve = .55; f.stam = Math.max(f.stam, .5); this.note('last stand', f); return; }
      f.a = null; f.go = 0; if (this.r() < p) { f.state = 'yield'; f.vx = f.vy = 0; f.why = why.length ? why[0][1] : 'mercy'; this.note('yield', f); } else { f.state = 'flee'; f.ran = 0; f.why = bad ? 'hurt' : led ? 'leader' : 'fear'; this.note('flee', f); } this.shake(f, .09);
    }
    die(f, dir) {
      if (f.player && !this.risen) { this.risen = 1; f.hp = .6; f.bleed = 0; f.leg = f.arm = 1; f.stam = 1; if (f.spark) this.wake(f); else { f.ki = f.kiMax; f.empty = 0; this.start(f, 'awaken', { T: 1.5 }); } this.note('gets up again', f); return; } // once a night the dead man gets up
      const was = f.state; super.die(f, dir); if (was !== 'dead' && f.side && (f.kind === 'reaver' || f.kind === 'captain')) for (const m of this.f) if (m.side === f.side && m.state === 'fight') m.nerve -= f.kind === 'captain' ? .5 : .2 * (1.3 - m.bold); }

    // ---- what a sharp edge can take ----
    wound(q, f, sev, dir, edge, part) {
      const k = this.r(); part = part || (k < .16 ? 'head' : k < .42 ? 'arm' : k < .62 ? 'leg' : 'body'); sev *= (f.iron || 1) * (q.tough || 1);
      const keen = SHARP[f.held] && !edge || (f.lit && f.held !== 'bow'), was = q.state, luck = this.r(), k2 = f.lit ? .34 : .4;
      super.wound(q, f, sev, dir, edge, part);
      if (!keen || q.player || q.kind === 'captain' || q.lost || q.spark) return;
      if (q.state === 'dead') { if (was !== 'dead' && (part === 'head' ? luck < .8 : part === 'body' && f.lit && luck < .18)) this.cutOff(q, 'head', dir); else if (part === 'arm' && luck < .5) this.cutOff(q, 'hand', dir); return; }
      if ((part === 'arm' || part === 'leg') && sev > k2 && was !== 'yield') { this.cutOff(q, part === 'arm' ? 'hand' : 'foot', dir); q.bleed += .022; q.nerve = Math.min(q.nerve, .05); if (part === 'leg') { q.leg = .3; q.state = 'yield'; q.why = 'foot'; q.a = null; q.vx = q.vy = 0; } else { q.arm = .3; q.a = null; q.state = 'flee'; q.ran = 0; q.why = 'hand'; } this.shake(q, .12); }
    }
    cutOff(q, what, dir) { q.lost = what; q.lostT = this.t; const v = 1.6 + this.r() * 1.4; this.bits.push({ what, of: q.id, x: q.x, y: q.y, z: what === 'head' ? 1.5 : what === 'hand' ? .95 : .15, vx: Math.sin(dir || 0) * v + (this.r() - .5), vy: Math.cos(dir || 0) * v, vz: what === 'foot' ? 1 : 2.6 + this.r(), turn: 0, spin: 7 + this.r() * 6, t: 0 }); this.note('cut off ' + what, q); this.spill(q, what === 'head' ? 26 : 16, dir, 2.2); }

    over() { return !!this.result(); }
    result() {
      const up = s => this.f.some(f => f.side === s && (f.state === 'fight' || (s && f.state === 'flee' && f.loot))), dead = this.me && this.me.state === 'dead';
      if (!dead && (this.waiting.length || up(1))) return null;
      const R = this.f.filter(f => f.side), n = p => R.filter(p).length;
      return { won: !dead, night: this.night, killed: n(f => f.state === 'dead'), spared: n(f => f.state === 'yield'), fled: n(f => f.state === 'flee' || f.state === 'gone'), looted: R.filter(f => f.loot && f.state !== 'dead' && f.state !== 'yield').length, woke: !!(this.me && this.me.kiMax),
        folk: this.f.filter(f => !f.side).map(f => ({ id: f.who, hp: cl(f.hp, 0, 1), leg: f.leg, arm: f.arm, lost: f.lost && f.state !== 'dead' ? f.lost : undefined, headless: f.lost === 'head', fate: f.state === 'dead' ? 'fell' : f.state === 'flee' || f.state === 'gone' ? 'ran' : f.state === 'yield' ? 'knelt' : 'stood', woke: !!f.kiMax && !f.player, hurt: f.start - f.hp > .08 })) };
    }
  }
  const out = { Battle, GAP, BARN, NORTH, HOME }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
