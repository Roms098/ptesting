// The rules. No drawing. 60 steps a second; every random choice comes from one seed.
(root => {
  const D = typeof module !== 'undefined' ? require('./data.js') : root, { RANKS, MEN, KIND, BOONS, LEVELS, road } = D, DT = 1 / 60, TAU = Math.PI * 2;
  const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), turn = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), to = (a, b) => Math.atan2(b.x - a.x, b.y - a.y);
  const SWORD = [{ wind: .1, hit: .12, back: .17, dmg: 14, arc: 1.05, reach: 1.65 }, { wind: .09, hit: .12, back: .18, dmg: 15, arc: 1.05, reach: 1.65 }, { wind: .15, hit: .24, back: .28, dmg: 22, arc: 9, reach: 1.95, spin: 1 }];
  const DODGE = { T: .36, far: 2.7, safe: .27, cost: 20 }, PARRY = .2;
  class Game {
    constructor(o = {}) {
      let s = (o.seed || 1) * 2654435761 >>> 0; this.r = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const k = o.keep || {}; Object.assign(this, { li: o.level || 0, t: 0, freeze: 0, ev: [], f: [], arrows: [], blood: [], uid: 1, in: { x: 0, y: 0, block: 0 }, buf: {}, xp: k.xp || 0, boons: [...k.boons || []], men: JSON.parse(JSON.stringify(k.men || {})), band: k.band ?? 2, easy: o.easy || 0, hard: 1 + .3 * (o.round || 0), state: 'play', live: false, order: 'follow', wall: null });
      this.lv = LEVELS[this.li]; const from = this.cur = o.from || 0, y0 = from ? this.lv.enc[from - 1].y : this.lv.start; this.enc = this.lv.enc.map((e, i) => ({ ...e, done: i < from })); this.rank = this.rankOf(this.xp); const h = this.me = this.add('wystan', road(this.lv, y0), y0, 0); h.face = Math.PI; Object.assign(h, { max: 100 + this.rank * 10, breath: 100, tired: 0, aura: 60, lit: 0, combo: 0, comboT: 0, shafts: 0, inv: 0 }); h.hp = h.max; h.shafts = this.quiver();
      this.enc.forEach((e, i) => i >= from && e.e.forEach(([kind, x, y]) => { const f = this.add(kind, road(this.lv, y) + x, y, 1); f.enc = i; f.face = 0; f.sleep = 1; f.hp = f.max *= this.hard * (this.easy ? .8 : 1); if (!i && !this.li) f.soft = .55; }));
      for (const id in this.men) this.join(id, true); this.muster(true);
    }
    rankOf(x) { let n = 0; RANKS.forEach((r, i) => { if (x >= r.at) n = i; }); return n; }
    menRank(id) { const k = this.men[id]?.k || 0; let n = 0; MEN.forEach((r, i) => { if (k >= r.at) n = i; }); return n; }
    has(b) { return this.boons.filter(q => q === b).length; }
    quiver() { return 8 + 6 * this.has('quiver'); }
    say(k, o = {}) { this.ev.push({ k, ...o }); }
    add(kind, x, y, side) { const K = KIND[kind], f = { id: this.f.length, kind, K, side, x, y, face: 0, vx: 0, vy: 0, kx: 0, ky: 0, hp: K.hp, max: K.hp, big: K.big, a: null, state: 'fight', moved: 0, step: this.r(), stam: 1, wait: .4 + this.r() * 1.2, turn: this.r() < .5 ? -1 : 1, flash: 0, poise: K.poise || 0, guard: 0 }; this.f.push(f); return f; }
    join(id, quiet) { this.men[id] ||= { k: 0 }; const n = this.f.filter(f => f.side === 0).length, h = this.me, f = this.add(id, h.x + (n % 2 ? -1.3 : 1.3), h.y + 1.6 + n * .3, 0); f.face = h.face; f.slot = n; if (!quiet) this.say('join', { id, x: f.x, y: f.y }); return f; }
    // The nameless soldiers a rank brings. They fall, and get up again when the fight is over.
    muster(quiet) { const n = this.f.filter(f => f.K.levy).length; for (let i = n; i < RANKS[this.rank].men; i++) { const h = this.me, f = this.add(i % 3 === 2 ? 'levy_bow' : 'levy_spear', h.x + (i % 2 ? -1 : 1) * .6, h.y + 2 + (i >> 1) * .8, 0); f.face = h.face; f.slot = 3 + i; } if (!quiet && RANKS[this.rank].men > n) this.say('muster', { n: RANKS[this.rank].men }); }
    brave(f) { return this.me.state === 'fight' && dist(f, this.me) < 4; } // where you stand, the line holds
    strength() { let a = 0, b = 0; for (const f of this.f) if (f.state === 'fight') { if (!f.side) a++; else if (f.enc === this.cur) b++; } return [a, b]; }
    wake(e) { this.live = true; for (const f of this.f) if (f.enc === this.cur) f.sleep = 0; this.say('fight', { boss: e.boss && this.f.find(f => f.enc === this.cur && f.K.boss).K.boss, n: this.left() }); }
    command(o) { const far = this.enc[this.cur]; if (o === 'charge' && !this.live && far && this.me.y < far.y + 12) this.wake(far); this.order = o; const h = this.me, e = this.near(h, 14, null); this.wall = [h.x, h.y, e ? to(h, e) : h.face]; this.say('order', { o, x: h.x, y: h.y }); }
    keep() { return { xp: this.xp, boons: [...this.boons], men: JSON.parse(JSON.stringify(this.men)), band: Math.max(2, this.band) }; }
    foes(f) { return this.f.filter(e => e.side !== f.side && e.state === 'fight' && !e.sleep); }
    left() { return this.f.filter(e => e.side === 1 && e.enc === this.cur && e.state === 'fight').length; }
    boss() { return this.f.find(e => e.K.boss && !e.sleep && e.state === 'fight'); }
    press(k) { this.buf[k] = .24; }

    step() {
      for (const k in this.buf) this.buf[k] -= DT; if (this.freeze > 0) { this.freeze -= DT; for (const k in this.buf) this.buf[k] += DT; return; } if (this.state !== 'play') { this.motion(); return; }
      this.t += DT; const h = this.me, e = this.enc[this.cur];
      if (!this.live && e && h.y < e.y + (e.boss ? 8.5 : 7.5)) this.wake(e);
      if (h.state === 'fight') this.hero(h); for (const f of this.f) if (f !== h && f.state === 'fight' && !f.sleep) f.side ? this.enemy(f) : this.ally(f); else if (f.state === 'down' && !this.live) { f.down -= DT; if (f.down <= 0) { f.state = 'fight'; f.hp = f.max * .6; f.a = null; } }
      this.motion(); this.fly();
      if (this.live && !this.left()) { this.live = false; e.done = true; this.cur++; h.hp = Math.min(h.max, h.hp + h.max * .3); h.shafts = Math.max(h.shafts, this.quiver()); if (e.boss) this.band++; this.say('clear', { gift: e.gift, tell: e.tell, last: this.cur >= this.enc.length }); if (this.cur >= this.enc.length) this.state = 'won'; }
      if (h.hp <= 0 && h.state === 'fight') { h.state = 'dead'; h.a = { n: 'fall', t: 0, back: 1 }; h.lit = 0; this.state = 'lost'; this.say('lost'); }
    }
    motion() {
      const lv = this.lv, h = this.me, e = this.enc[this.cur];
      for (const f of this.f) {
        if (f.flash > 0) f.flash -= DT; if (f.state === 'dead' || f.state === 'yield' || f.state === 'down') { if (f.a) f.a.t += DT; if (f.state === 'yield') f.kneel = cl((f.kneel || 0) + DT / .6); f.kx *= .9; f.ky *= .9; f.x += f.kx * DT; f.y += f.ky * DT; f.moved = 0; continue; }
        f.x += (f.vx + f.kx) * DT; f.y += (f.vy + f.ky) * DT; const q = Math.exp(-7 * DT); f.kx *= q; f.ky *= q; f.moved = Math.hypot(f.vx, f.vy); f.step += f.moved * DT / (f.moved > 2.4 ? 2.3 : 1.15);
        const c = road(lv, f.y), top = f === h && e ? e.y - (e.boss ? 5.5 : 4.5) : 2.4; f.x = cl(f.x, c - lv.half, c + lv.half); f.y = cl(f.y, Math.max(2.4, top), lv.start + 3);
      }
      for (const a of this.f) for (const b of this.f) if (a.id < b.id && a.state === 'fight' && b.state === 'fight') { const m = .3 * (a.big + b.big) - dist(a, b); if (m > 0 && !(a.inv > 0 || b.inv > 0)) { const q = to(a, b), wa = b.K.boss ? 1 : a.K.boss ? 0 : .5; a.x -= Math.sin(q) * m * wa; a.y -= Math.cos(q) * m * wa; b.x += Math.sin(q) * m * (1 - wa); b.y += Math.cos(q) * m * (1 - wa); } }
    }

    // ---- you ----
    hero(h) {
      const I = this.in, L = Math.hypot(I.x, I.y), dir = L > .18 ? Math.atan2(I.x, I.y) : null, B = this.buf, take = k => { if (B[k] > 0) { B[k] = 0; return true; } }; h.inv -= DT; h.comboT -= DT; h.guard = 0;
      h.wait -= DT; if (h.wait <= 0) h.breath = Math.min(100, h.breath + DT * 34 * (1 + .5 * this.has('lungs')) * (h.a?.n === 'parry' ? .35 : 1)); if (h.breath > 35) h.tired = 0;
      if (h.lit) { h.aura -= DT * 11 / (1 + .5 * this.has('well')); if (h.aura <= 0) { h.aura = 0; h.lit = 0; this.say('auraoff'); } } else h.aura = Math.min(100, h.aura + DT * 1.2);
      if (take('aura')) { if (h.lit) { h.lit = 0; this.say('auraoff'); } else if (h.aura >= 25) { h.lit = 1; this.say('aura', { x: h.x, y: h.y }); } else this.say('no'); }
      if (take('band')) { if (this.band > 0 && h.hp < h.max) { this.band--; h.hp = Math.min(h.max, h.hp + 45); this.say('band', { x: h.x, y: h.y }); } else this.say('no'); }
      const a = h.a, free = !a || a.n === 'parry' || (a.w && a.phase === 'back');
      if (B.dodge > 0 && (free || (a.w && a.phase === 'wind') || a.w?.move === 'shoot') && a?.n !== 'hurt') { B.dodge = 0; if (!h.tired) { this.pay(h, DODGE.cost); const d = dir ?? h.face + Math.PI; h.a = { n: 'dash', t: 0, T: DODGE.T, dir: d }; h.face = dir ?? h.face; h.inv = DODGE.safe; h.combo = 0; this.say('dodge', { x: h.x, y: h.y }); return; } this.say('no'); }
      if (B.attack > 0 && free && a?.n !== 'hurt') { B.attack = 0; if (!h.tired) return this.cut(h, dir); this.say('no'); }
      if (B.bow > 0 && free) { B.bow = 0; if (h.shafts > 0) { h.a = { n: 'shoot', w: { move: 'shoot' }, phase: 'wind', t: 0, wind: .42, hit: .05, back: .28 }; this.aim(h, dir, 11); this.say('draw'); return; } this.say('no'); }
      if (!h.a && I.block) { h.a = { n: 'parry', t: 0, T: .4, held: 0 }; this.say('guard'); }
      const A = h.a, sp = 3.5; let v = L > .18 ? Math.min(1, L) * sp : 0;
      if (!A) { if (dir !== null) h.face += cl(turn(h.face, dir), -14 * DT, 14 * DT); this.go(h, dir ?? 0, v, 16); return; }
      A.t += DT;
      if (A.n === 'parry') { A.held += DT; A.t = Math.min(A.t, .2); h.guard = 1; const e = this.near(h, 4, null); if (e) h.face += cl(turn(h.face, to(h, e)), -12 * DT, 12 * DT); else if (dir !== null) h.face = dir; this.go(h, dir ?? 0, v * .38, 12); if (!I.block && A.held > .12) h.a = null; }
      else if (A.n === 'dash') { const p = A.t / A.T; this.go(h, A.dir, DODGE.far / A.T * 1.45 * (p < .65 ? 1 : .35), 60); if (p >= 1) { h.a = null; h.vx *= .4; h.vy *= .4; } }
      else if (A.n === 'hurt') { this.go(h, 0, 0, 12); if (A.t >= A.T) h.a = null; }
      else if (A.w.move === 'shoot') { this.go(h, dir ?? 0, v * .3, 12); if (A.phase === 'wind') { const e = this.near(h, 11, h.face, 1.2); if (e) h.face += cl(turn(h.face, to(h, e)), -7 * DT, 7 * DT); if (A.t >= A.wind) { h.shafts--; this.shoot(h, h.face, 20 * (1 + .35 * this.has('quiver')) * this.might()); A.phase = 'hit'; A.t = 0; } } else if (A.phase === 'hit') { if (A.t >= A.hit) { A.phase = 'back'; A.t = 0; } } else if (A.t >= A.back) h.a = null; }
      else this.swing(h, A, dir, v);
    }
    pay(h, n) { h.breath -= n; h.wait = .45; if (h.breath <= 0) { h.breath = 0; h.tired = 1; } }
    might() { return (1 + .06 * this.rank) * (1 + .2 * this.has('edge')); }
    near(h, far, dir, half = 9) { let b = null, m = far; for (const e of this.foes(h)) { const d = dist(h, e) - (e.big - 1) * .4, q = dir === null || dir === undefined ? 0 : Math.abs(turn(dir, to(h, e))); if (q > half) continue; const v = d + q * .7; if (v < m) { m = v; b = e; } } return b; }
    aim(h, dir, far) { const e = this.near(h, far, dir ?? h.face, dir === null ? 9 : 1.25); if (e) h.face = to(h, e); else if (dir !== null) h.face = dir; return e; }
    cut(h, dir) { const n = h.comboT > 0 ? h.combo % 3 : 0, W = SWORD[n], e = this.aim(h, dir, 3.4); this.pay(h, n === 2 ? 14 : 9); h.a = { n: 'chop', w: { move: 'chop' }, W, phase: 'wind', t: 0, wind: W.wind, hit: W.hit, back: W.back, dir: h.face, lunge: e ? cl(dist(h, e) - .95 * e.big, 0, 1.5) : .45 }; h.combo = n + 1; h.comboT = .75; this.say('swing', { x: h.x, y: h.y, big: W.spin }); }
    swing(h, A, dir, v) {
      const W = A.W;
      if (A.phase === 'wind') { this.go(h, A.dir, A.lunge / (A.wind + A.hit) * 1.15, 40); if (A.t >= A.wind) { A.phase = 'hit'; A.t = 0; A.got = []; } }
      else if (A.phase === 'hit') { this.go(h, A.dir, A.lunge / (A.wind + A.hit) * .8, 40); if (W.spin) h.face = A.dir + A.t / A.hit * TAU; if (A.t >= A.hit * (W.spin ? .15 : .4)) this.strike(h, A); if (A.t >= A.hit) { h.face = A.dir; A.phase = 'back'; A.t = 0; } }
      else { this.go(h, dir ?? 0, v * .5, 10); h.comboT = Math.max(h.comboT, .3); if (A.t >= A.back) h.a = null; }
    }
    strike(h, A) {
      const W = A.W; for (const e of this.foes(h)) { if (A.got.includes(e.id)) continue; const d = dist(h, e) - (e.big - 1) * .5; if (d > W.reach + (h.lit ? .2 : 0) || Math.abs(turn(A.dir, to(h, e))) > W.arc) continue; A.got.push(e.id);
        const facing = Math.abs(turn(e.face, to(e, h))) < 1.1, up = e.K.shield && facing && e.a?.n !== 'hurt' && !(e.a?.w && e.a.phase !== 'wind');
        if (up && !W.spin && !h.lit) { this.say('shield', { x: e.x, y: e.y }); e.a = { n: 'block', t: 0, T: .35 }; this.push(e, A.dir, 1.4); this.freeze = Math.max(this.freeze, .03); continue; }
        this.hurt(e, h, W.dmg * this.might() * (h.lit ? 1.7 : 1) * (.92 + this.r() * .16), A.dir, W.spin ? 34 : 12, W.spin || h.lit); if (!h.lit) h.aura = Math.min(100, h.aura + 4); }
    }

    // ---- wounds ----
    push(e, dir, v) { const k = e.K.boss ? .15 : 1; e.kx += Math.sin(dir) * v * k; e.ky += Math.cos(dir) * v * k; }
    hurt(e, by, dmg, dir, poise = 0, heavy = 0) {
      if (e.state !== 'fight') return; const h = this.me; if (e === h) dmg *= Math.pow(.8, this.has('coat')) * (h.lit ? .6 : 1) * (this.easy ? .6 : 1); e.hp -= dmg; e.flash = .1; this.push(e, dir, heavy ? 6 : 3.4); this.say('hit', { x: e.x, y: e.y, n: Math.round(dmg), me: e === h, by: by?.id, dir, heavy, kind: e.kind });
      for (let i = 0; i < 2 + dmg / 9; i++) { const a = dir + (this.r() - .5) * 1.1, d = .3 + this.r() * 1.1; this.blood.push([e.x + Math.sin(a) * d, e.y + Math.cos(a) * d, .6 + this.r() * 1.4]); } if (this.blood.length > 420) this.blood.splice(0, 60);
      if (e === h || by === h) this.freeze = Math.max(this.freeze, heavy ? .07 : .045);
      if (e.hp <= 0) { if (e === h) return; return this.fell(e, by, dir); }
      if (e.K.boss) { e.poise -= poise; if (e.poise <= 0) { e.poise = e.K.poise; e.a = { n: 'hurt', t: 0, T: 2 }; e.chain = 0; this.say('broken', { x: e.x, y: e.y }); } this.rage(e); return; }
      if (e.K.man && e.side && this.left() === 1 && e.hp < e.max * .35 && !this.enc[this.cur]?.boss) { e.state = 'yield'; e.a = null; this.credit(e, by); this.say('yield', { x: e.x, y: e.y }); return; } // the last one of a band knows when it is over. Monsters never do
      if (e === h && h.a?.n === 'dash') return; if (e !== h && e.a?.w && (e.a.phase === 'hit' || e.a.phase === 'wind' && !heavy && e.a.t > e.a.wind * .3)) return; /* a light cut does not stop a blow already on its way */ e.a = { n: 'hurt', t: 0, T: e === h ? .26 : heavy ? .55 : .34 }; if (e === h) h.combo = 0;
    }
    fell(e, by, dir) {
      e.hp = 0; const back = Math.abs(turn(e.face, dir)) > 1.6; if (e.side === 0) { e.state = 'down'; e.down = 1.5; e.a = { n: 'fall', t: 0, back }; this.say('down', { id: e.kind, x: e.x, y: e.y }); return; }
      e.state = 'dead'; e.a = { n: 'fall', t: 0, back }; this.push(e, dir, 2); this.credit(e, by); this.say('die', { x: e.x, y: e.y, kind: e.kind, boss: e.K.boss }); if (e.K.boss) { this.freeze = .14; for (const o of this.f) if (o.side && o.state === 'fight' && o.enc === e.enc) { if (o.K.man) { o.state = 'yield'; o.a = null; } else { o.hp = 1; } } }
    }
    credit(e, by) {
      const was = this.rank; this.xp += e.K.xp; if (by && by.side === 0 && by !== this.me && !by.K.levy) { const m = this.men[by.kind], r = this.menRank(by.kind); m.k++; if (this.menRank(by.kind) > r) this.say('manrank', { id: by.kind, r: this.menRank(by.kind), x: by.x, y: by.y }); }
      this.rank = this.rankOf(this.xp); for (let i = was + 1; i <= this.rank; i++) { const h = this.me; h.max += 10; h.hp = Math.min(h.max, h.hp + 30); if (RANKS[i].band) this.band++; this.say('rank', { r: i }); if (RANKS[i].ally && !this.men[RANKS[i].ally]) this.join(RANKS[i].ally); } if (this.rank > was) this.muster();
    }
    // A blow on its way to somebody: is it dodged, blocked, or turned aside at the last moment?
    blow(f, e, dmg, dir, o = {}) {
      if (e.state !== 'fight') return; if (e === this.me) {
        const h = e; if (h.inv > 0) { if (!h.saw || this.t - h.saw > .5) { h.saw = this.t; h.aura = Math.min(100, h.aura + 8); this.say('slip', { x: h.x, y: h.y }); } return; }
        if (h.a?.n === 'parry' && Math.abs(turn(h.face, f ? to(h, f) : dir + Math.PI)) < 1.5) {
          if (h.a.held < PARRY) { this.say('parry', { x: h.x, y: h.y }); this.freeze = .1; h.aura = Math.min(100, h.aura + 15); h.breath = Math.min(100, h.breath + 15); if (f && !o.arrow) { if (f.K.boss) { f.poise -= 45; if (f.poise <= 0) { f.poise = f.K.poise; f.a = { n: 'hurt', t: 0, T: 2 }; f.chain = 0; this.say('broken', { x: f.x, y: f.y }); } } else { f.a = { n: 'hurt', t: 0, T: 1.1 }; this.push(f, dir + Math.PI, 3); } } return; }
          this.pay(h, dmg * 1.5); this.push(h, dir, 2.4); this.say('block', { x: h.x, y: h.y }); this.freeze = Math.max(this.freeze, .03); if (h.tired) { h.a = { n: 'hurt', t: 0, T: .7 }; this.say('spent'); } h.hp -= dmg * .08; return; } }
      else if (e.K.shield && !o.big && this.r() < .6) { this.say('shield', { x: e.x, y: e.y }); e.a = { n: 'block', t: 0, T: .4 }; return; }
      this.hurt(e, f, dmg * (e !== this.me && e.side === 0 ? (this.order === 'wall' ? .38 : .6) * (this.brave(e) ? .8 : 1) : 1), dir, 0, o.big);
    }
    go(f, dir, v, k) { const a = cl(k * DT); f.vx += (Math.sin(dir) * v - f.vx) * a; f.vy += (Math.cos(dir) * v - f.vy) * a; }
    shoot(f, dir, dmg) { this.arrows.push({ x: f.x + Math.sin(dir) * .5, y: f.y + Math.cos(dir) * .5, dir, v: f.side ? 11 : 20, t: 0, side: f.side, dmg, by: f.id }); this.say('shoot', { x: f.x, y: f.y }); }
    fly() {
      for (const o of this.arrows) { o.t += DT; if (o.stuck) continue; o.x += Math.sin(o.dir) * o.v * DT; o.y += Math.cos(o.dir) * o.v * DT; for (const e of this.f) { if (e.side === o.side || e.state !== 'fight' || e.sleep || Math.hypot(e.x - o.x, e.y - o.y) > .38 * e.big) continue; const by = this.f[o.by]; if (e === this.me && e.inv > 0) { this.blow(by, e, 0, o.dir, { arrow: 1 }); continue; } o.t = 99; if (e.side) { const up = e.K.shield && Math.abs(turn(e.face, o.dir + Math.PI)) < 1; if (up) this.say('shield', { x: e.x, y: e.y }); else this.hurt(e, by, o.dmg, o.dir, 6); } else this.blow(by, e, o.dmg, o.dir, { arrow: 1 }); break; } if (o.t > 1.1 && o.t < 90) o.stuck = 1; }
      this.arrows = this.arrows.filter(o => o.t < 14);
    }

    // ---- the others ----
    seek(f) { let b = null, m = 99; for (const e of this.foes(f)) { const d = dist(f, e) - (e === this.me ? 1.2 : 0) + (f.side && !f.K.boss && e !== this.me ? this.f.filter(m => m !== f && m.mark === e.id && m.state === 'fight').length * .5 : 0); if (d < m) { m = d; b = e; } } return b; }
    act(f, T) { // a blow on its way; true while it lasts
      const a = f.a; if (!a) return false; a.t += DT; if (!a.w) { this.go(f, 0, 0, 10); if (a.t >= a.T) { f.a = null; f.wait = f.K.boss ? .2 : this.r() * .2; if (a.n === 'charge') this.called(f); } return true; }
      const K = f.K, dmg = K.dmg * (a.m || 1) * (f.side ? this.hard * (f.soft || 1) : (1 + .15 * (f.K.levy ? 0 : this.menRank(f.kind))) * (1 + .33 * this.has('drill')) * (this.brave(f) ? 1.25 : 1));
      if (a.phase === 'wind') { this.go(f, 0, 0, 12); if (T && a.t < a.wind * .72 && !a.leap) { f.face += cl(turn(f.face, to(f, T)), -5 * DT, 5 * DT); a.dir = f.face; } if (a.leap && a.t < a.wind * .75 && T) { a.at = [T.x, T.y]; f.face = to(f, T); a.dir = f.face; } if (a.t >= a.wind) { a.phase = 'hit'; a.t = 0; a.from = [f.x, f.y]; if (a.w.move === 'shoot') this.shoot(f, f.face + (this.r() - .5) * .08, dmg); else this.say(f.K.boss ? 'heavy' : 'swing', { x: f.x, y: f.y }); } }
      else if (a.phase === 'hit') {
        if (a.leap) { const p = cl(a.t / a.hit), d = Math.hypot(a.at[0] - a.from[0], a.at[1] - a.from[1]), k = Math.max(0, d - (a.r ? .3 : .8)) / (d || 1); f.vx = f.vy = 0; f.x = a.from[0] + (a.at[0] - a.from[0]) * k * p; f.y = a.from[1] + (a.at[1] - a.from[1]) * k * p; } else this.go(f, a.dir, a.w.move === 'shoot' || a.spin ? 0 : .9 / a.hit * .5, 30); if (a.spin) f.face = a.dir + a.t / a.hit * TAU;
        if (a.t >= a.hit * (a.spin ? .5 : 1) && !a.done && a.w.move !== 'shoot') { a.done = 1; if (a.r) this.say('slam', { x: f.x, y: f.y, r: a.r }); for (const e of this.foes(f)) { const d = dist(f, e) - (e.big - 1) * .4, q = Math.abs(turn(a.dir, to(f, e))); if (a.r ? d < a.r : d < K.reach + .15 && q < (a.half || .7)) { if (f.side) this.blow(f, e, dmg, to(f, e), { big: a.r || K.boss }); else { const up = e.K.shield && Math.abs(turn(e.face, to(e, f))) < 1 && e.a?.n !== 'hurt'; if (up) this.say('shield', { x: e.x, y: e.y }); else this.hurt(e, f, dmg, a.dir, 5); break; } } } } if (a.t >= a.hit) { a.phase = 'back'; a.t = 0; f.face = a.dir; } }
      else { this.go(f, 0, 0, 12); if (a.t >= a.back) { f.a = null; if (f.chain > 0) { f.chain--; this.begin(f, { wind: .36 }); } else f.wait = K.boss ? .35 + this.r() * .5 : .4 + this.r() * .8; } }
      return true;
    }
    begin(f, o = {}) { const K = f.K; f.a = { n: 'x', w: { move: K.bow ? 'shoot' : K.thrust ? 'thrust' : 'chop', leap: o.leap }, phase: 'wind', t: 0, wind: K.wind, hit: K.hit, back: K.back, dir: f.face, ...o }; if (f.side) this.say('wind', { x: f.x, y: f.y, kind: f.kind }); }
    rage(f) { if (f.kind === 'orclord' && f.called !== 2 && f.hp < f.max * (f.called ? .3 : .62)) f.call = 1; if (f.kind === 'captain' && !f.mad && f.hp < f.max * .5) { f.mad = 1; f.call = 1; } }
    called(f) { if (f.kind === 'orclord') { f.called = (f.called || 0) + 1; for (const s of [-1, 1]) { const g = this.add('goblin', road(this.lv, f.y) + s * 4, f.y - 1 + this.r(), 1); g.enc = this.cur; } } }
    enemy(f) {
      const T = this.seek(f), K = f.K; if (this.act(f, T)) return; if (!T) return this.go(f, 0, 0, 8); const d = dist(f, T) - (T.big - 1) * .3, u = to(f, T); f.wait -= DT; f.face += cl(turn(f.face, u), -6 * DT, 6 * DT);
      if (f.call) { f.call = 0; f.a = { n: 'charge', t: 0, T: 1.1 }; this.say('roar', { x: f.x, y: f.y, kind: f.kind }); return; }
      f.mark = T.id; const busy = this.f.filter(e => e.side && e !== f && e.mark === T.id && e.a?.w && e.a.phase !== 'back').length, sp = K.speed * (f.mad ? 1.25 : 1); let dir = u, v = 0;
      if (K.boss) return this.lord(f, T, d, u, sp);
      if (K.bow) { if (d < 3.6) { dir = u + Math.PI + f.turn * .4; v = sp; } else if (d > 7.5) v = sp * .8; else { dir = u + f.turn * 1.57; v = .5; } if (f.wait < 0 && d < 9 && d > 1.6 && busy < 4) return this.begin(f); }
      else {
        const ring = 2.4 + (f.id % 3) * .35, go = f.wait < 0 && busy < 3; if (go && d < K.reach) return this.begin(f); if (go && K.leap && d > 1.8 && d < 3 && this.r() < DT * 1.5) return this.begin(f, { leap: 1, wind: .55, hit: .34, m: 1.2, half: 1.2 });
        if (go) v = sp; else if (d > ring + .4) v = sp * .85; else if (d < ring - .5) { dir = u + Math.PI; v = 1.3; } else { dir = u + f.turn * 1.57; v = .8; if (this.r() < DT * .5) f.turn *= -1; } }
      let x = Math.sin(dir) * v, y = Math.cos(dir) * v; for (const m of this.f) if (m !== f && m.side === f.side && m.state === 'fight' && !m.sleep) { const q = dist(f, m); if (q < 1.1) { const z = to(m, f); x += Math.sin(z) * (1.1 - q) * 3; y += Math.cos(z) * (1.1 - q) * 3; } } this.go(f, Math.atan2(x, y), Math.hypot(x, y), 9);
    }
    lord(f, T, d, u, sp) {
      const K = f.K, m = f.mad; if (f.wait < 0) {
        if (d > 3.2 && d < 6.5 && this.r() < DT * (m ? 2.4 : 1.4)) return this.begin(f, { leap: 1, r: 1.7, wind: .75, hit: .5, back: 1, m: 1.25 });
        const crowd = this.foes(f).filter(e => dist(f, e) < 2.4).length; if (d < K.reach && f.kind === 'captain' && (crowd > 1 && this.r() < .45 || this.r() < .22)) return this.begin(f, { spin: 1, r: 2.3, wind: .85, hit: .36, back: .8, m: 1.15 });
        if (d < K.reach - .1) { f.chain = f.kind === 'captain' ? (m ? 2 : 1) : f.hp < f.max * .5 ? 1 : 0; return this.begin(f, { half: .75, wind: K.wind * (m ? .85 : 1) }); } }
      this.go(f, d < 1.4 ? u + Math.PI : f.wait > 0 && d < 3.2 ? u + f.turn * 1.57 : u, f.wait > 0 && d < 3.2 ? 1 : sp, 7);
    }
    // Where a soldier belongs: two files behind you, or a wall of spears with the bows behind it.
    post(f) {
      const h = this.me, M = this.f.filter(m => m.side === 0 && m !== h).sort((a, b) => a.slot - b.slot), side = (x, y, a, r, q) => [x + Math.sin(a) * r + Math.cos(a) * q, y + Math.cos(a) * r - Math.sin(a) * q];
      if (this.order === 'wall') { const row = M.filter(m => !!m.K.bow === !!f.K.bow), i = row.indexOf(f), w = this.wall; return [...side(w[0], w[1], w[2], f.K.bow ? -.9 : 1.1, (i - (row.length - 1) / 2) * .78), w[2]]; }
      const i = M.indexOf(f); return [...side(h.x, h.y, Math.PI, -1.5 - Math.floor(i / 3) * 1.3, (i % 3 - 1) * .95), null];
    }
    ally(f) {
      const T = this.live ? this.seek(f) : null, K = f.K, h = this.me; if (this.act(f, T)) return; f.wait -= DT; let v = 0, dir = 0; const [hx, hy, hf] = this.post(f), hd = Math.hypot(hx - f.x, hy - f.y), home = () => { v = Math.min(3.9, hd * 2.4); dir = Math.atan2(hx - f.x, hy - f.y); };
      if (T) {
        const d = dist(f, T) - (T.big - 1) * .3, u = to(f, T); f.face += cl(turn(f.face, u), -7 * DT, 7 * DT); if (f.wait < 0 && d < (K.bow ? 10 : K.reach)) return this.begin(f);
        if (this.order === 'wall') { if (hd > .2) home(); }
        else if (K.bow) { if (d < 3) { v = K.speed; dir = u + Math.PI; } else if (this.order === 'charge' ? d > 8 : hd > 3.5) { v = K.speed; dir = this.order === 'charge' ? u : Math.atan2(hx - f.x, hy - f.y); } }
        else if (this.order === 'follow' && dist(f, h) > 4.8) { v = K.speed; dir = to(f, h); } else if (this.order === 'follow' && d > 3.4) { if (hd > .3) home(); } else if (d > K.reach - .2) { v = f.wait < .3 ? K.speed : 1.4; dir = u; } else if (d < 1.1) { v = 1.5; dir = u + Math.PI; }
      } else if (hd > .15) { home(); f.face += cl(turn(f.face, dir), -9 * DT, 9 * DT); } else if (hf !== null) f.face = hf;
      if (!this.live) f.hp = Math.min(f.max, f.hp + DT * 12); let x = Math.sin(dir) * v, y = Math.cos(dir) * v; if (this.order !== 'wall') for (const m of this.f) if (m !== f && m.side === 0 && m.state === 'fight') { const q = dist(f, m); if (q < .9) { const z = to(m, f); x += Math.sin(z) * (.9 - q) * 3; y += Math.cos(z) * (.9 - q) * 3; } } this.go(f, Math.atan2(x, y), Math.hypot(x, y), 9);
    }
    save() { return { keep: this.keep(), level: this.li, from: this.cur }; }
  gifts() { const L = BOONS.filter(b => b.id !== 'drill' || Object.keys(this.men).length), out = []; while (out.length < 3) { const b = L.splice(Math.floor(this.r() * L.length), 1)[0]; out.push(b); } return out; }
    give(id) { this.boons.push(id); if (id === 'quiver') this.me.shafts = this.quiver(); }
  }
  const out = { Game, DT, turn, SWORD, DODGE, PARRY }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
