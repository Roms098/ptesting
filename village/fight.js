// STUDY: how a real person fights. No drawing here, only bodies in metres and seconds, and minds that can be wrong.
// Rules taken from reading: a person sees late (about .25 s), a cut lands in .25 to .35 s once it moves, so only the wind-up can be read;
// one action takes one "time", so whoever has just missed is open; most of a fight is waiting out of reach; the side that loses its nerve runs, and is struck running.
// Nothing here rolls dice for "dodged": a blow lands where it was aimed, and misses if the body has left.
const ARMS = { // reach from the middle of the body in m; wind, hit and back in s; line = half width of the blow
  axe: { move: 'chop', reach: 1.12, wind: .42, hit: .2, back: .58, line: .2, hurt: 1, cost: .1, step: .5 },
  club: { move: 'chop', reach: 1.08, wind: .4, hit: .2, back: .52, line: .2, hurt: .72, cost: .09, step: .5 },
  knife: { move: 'chop', reach: .82, wind: .24, hit: .13, back: .32, line: .18, hurt: .55, cost: .05, step: .7 },
  cleaver: { move: 'chop', reach: 1.18, wind: .5, hit: .2, back: .62, line: .22, hurt: 1.15, cost: .1, step: .5 },
  great: { move: 'chop', reach: 1.6, wind: .62, hit: .22, back: .74, line: .34, hurt: 1.3, cost: .09, step: .6, sweep: 1 },
  trunk: { move: 'chop', reach: 2.1, wind: .85, hit: .26, back: .95, line: .5, hurt: 1.3, cost: .06, step: .5, sweep: 1 },
  sword: { move: 'chop', reach: 1.2, wind: .34, hit: .17, back: .44, line: .2, hurt: .95, cost: .08, step: .5 },
  sickle: { move: 'chop', reach: .95, wind: .34, hit: .17, back: .42, line: .2, hurt: .7, cost: .07, step: .5 },
  hoe: { move: 'chop', reach: 1.45, wind: .52, hit: .24, back: .7, line: .18, hurt: .75, cost: .12, step: .4 },
  spear: { move: 'thrust', reach: 1.65, wind: .34, hit: .16, back: .46, line: .07, hurt: .95, cost: .08, step: .5 },
  bow: { move: 'shoot', reach: 9, wind: 1.15, hit: .05, back: .55, line: 0, hurt: .85, cost: .05, step: 0 },
  shovel: { move: 'chop', reach: 1.4, wind: .48, hit: .22, back: .64, line: .22, hurt: .75, cost: .11, step: .4 },
  fork: { move: 'thrust', reach: 1.7, wind: .36, hit: .17, back: .5, line: .11, hurt: .85, cost: .09, step: .5 },
};
// An empty bow is still a stick.
const STAVE = { move: 'shove', reach: .95, wind: .26, hit: .14, back: .42, line: .2, hurt: .4, cost: .07, step: .45 };
const PUSH = { move: 'shove', reach: .72, wind: .2, hit: .14, back: .42, line: .28, hurt: 0, cost: .1, step: .45 };
// Aura. It lives in the weapon and nowhere else. Most people never have it; one in a whole village may be chosen, and does not know it. It wakes only where courage would have ended.
// It is on or off (lit). On, it cuts deeper, can take a limb, and the weapon takes half of a blow from the front. It drains: 'well' is how many seconds one person
// can hold it, and each has their own. Off, it comes back with the breath. Who holds it to the last drop is empty for a while.
const AURA = { hurt: 1.9, guard: .4, blow: .05, step: .05, leap: .1, arrow: .14, back: .11 };
const LEAP = { move: 'chop', reach: 1.35, wind: .34, hit: .36, back: .6, line: .32, hurt: 1.05, cost: .08, step: 1.9, leap: 1 };
const EVADE = { dash: { T: .2, go: 1, cost: .03 }, back: { T: .4, go: .8, cost: .06 }, side: { T: .36, go: .66, cost: .07 }, block: { T: .5, go: 0, cost: .02 }, parry: { T: .42, go: 0, cost: .04 } };
const cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), turnTo = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)), smooth = t => t * t * (3 - 2 * t), DT = 1 / 60;

class Fight {
  constructor(seed = 1) { let s = seed * 2654435761 >>> 0 || 1; this.r = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; this.f = []; this.t = 0; this.log = []; this.notes = []; this.n = {}; this.uid = 1; this.puffs = []; this.arrows = []; this.wide = 3.4; this.drops = []; this.blood = []; }
  // mind: bold 0..1, skill 0..1, wind (fitness) 0..1. Every person has their own.
  add(o) { const r = this.r, f = { id: this.f.length, x: 0, y: 0, face: 0, vx: 0, vy: 0, bold: .3 + r() * .5, skill: .2 + r() * .4, fit: .4 + r() * .5, held: 'axe', shield: null, hp: 1, stam: 1, well: 8, bleed: 0, leg: 1, arm: 1, a: null, read: 0, defended: 0, wait: r() * .8, go: 0, turn: r() < .5 ? -1 : 1, turnT: 1, step: r(), tgt: null, state: 'fight', chase: 0, ...o }; f.nerve = .55 + f.bold * .45; f.react = .31 - f.skill * .1; f.ki = f.ki || 0; f.kiMax = f.ki; f.flare = 0; f.spark = f.spark || 0; f.rank = f.rank || 1; this.f.push(f); return f; }
  note(k, a, b) { this.n[k] = (this.n[k] || 0) + 1; this.notes.push({ t: this.t, k, a: a.id, b: b && b.id }); }
  foes(f) { return this.f.filter(e => e.side !== f.side && e.state !== 'dead' && e.state !== 'gone' && e.state !== 'yield'); }
  // What f believes about e: the world as it was a moment ago. Nothing at all if e is behind and not close.
  see(f, e) { const late = f.react + (1 - f.stam) * .08, s = this.log[Math.max(0, this.log.length - 1 - Math.round(late / DT))]?.[e.id]; if (!s) return null; const d = Math.hypot(s.x - f.x, s.y - f.y), off = Math.abs(turnTo(f.face, Math.atan2(s.x - f.x, s.y - f.y))); return off < 1.75 || d < .8 ? { ...s, d, off } : null; }
  arm(f) { const w = f.held === 'bow' && f.shafts === 0 ? STAVE : ARMS[f.held]; if (w === STAVE) return w; return f.lit ? f.blade ||= { ...w, reach: w.reach + .2, line: w.line + .05 } : w; }
  start(f, n, o) { f.a = { n, t: 0, id: ++this.uid, ...o }; }
  strike(f, e, w = this.arm(f), feint = false, quick = 1) { const slow = (1.12 - f.skill * .2) * (1 + (1 - f.stam) * .3) * (f.arm < 1 ? 1.3 : 1) * quick; this.start(f, w.move, { w, wind: w.wind * slow, hit: w.hit * (1 + (1 - f.stam) * .2), back: w.back * slow, on: e.id, dir: f.face, feint, phase: 'wind' }); f.go = 0; f.stam = cl(f.stam - w.cost * (feint ? .4 : 1) * (1.3 - f.fit * .5)); this.note(feint ? 'feint' : 'attack', f, e); }

  step() {
    this.t += DT; this.log.push(this.f.map(f => ({ x: f.x, y: f.y, face: f.face, n: f.a && f.a.n, phase: f.a && f.a.phase, aid: f.a && f.a.id, at: f.a && f.a.t, on: f.a && f.a.on, w: f.a && f.a.w, state: f.state }))); if (this.log.length > 90) this.log.shift();
    for (const f of this.f) { if (f.kiMax) this.hold(f); const up = f.state !== 'fight' ? 0 : f.a && f.a.n === 'awaken' && f.a.t > .55 ? 1 : f.lit ? .8 : 0; f.flare += (up - f.flare) * cl(DT * (up > f.flare ? 9 : 5)); }
    this.fly(); this.bleedAll();
    for (const f of this.f) if (f.state === 'fight') this.think(f); else if (f.state === 'flee') this.flee(f); else { f.vx = f.vy = 0; if (f.a && f.a.n === 'fall') { f.a.t += DT; const k = Math.max(0, .5 - f.a.t); f.x += Math.sin(f.a.dir || 0) * k * 2.4 * DT; f.y += Math.cos(f.a.dir || 0) * k * 2.4 * DT; } if (f.state === 'yield') f.kneel = cl((f.kneel || 0) + DT / .7); }
    for (const f of this.f) { if (f.state === 'dead' || f.state === 'gone') continue; f.x += f.vx * DT; f.y += f.vy * DT; f.moved = Math.hypot(f.vx, f.vy); f.step += f.moved * DT / (f.state === 'flee' || f.chase > 0 ? 2.3 : 1.15); if (f.bleed && f.state !== 'yield') { f.hp -= f.bleed * DT; if (f.hp <= 0) this.die(f); } }
    for (const a of this.f) for (const b of this.f) if (a.id < b.id && ![a, b].some(q => q.state === 'dead' || q.state === 'gone')) { const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || .01, m = .31 * ((a.big || 1) + (b.big || 1)) - d; if (m > 0) { a.x -= dx / d * m / 2; a.y -= dy / d * m / 2; b.x += dx / d * m / 2; b.y += dy / d * m / 2; } }
  }

  // a cut that leaves the blade and flies on, low over the ground
  fly() {
    for (const o of this.arrows) { o.t += DT; if (o.stuck) continue; const L = o.v * DT, sx = Math.sin(o.dir), sy = Math.cos(o.dir); let hit = null; for (const q of this.f) { if (q.side === o.side || q.id === o.last || ['dead', 'gone', 'yield'].includes(q.state)) continue; const dx = q.x - o.x, dy = q.y - o.y, al = dx * sx + dy * sy, off = Math.abs(dx * sy - dy * sx); if (al > -.1 && al < L + .1 && off < .27 * (q.big || 1)) { hit = q; break; } } if (hit && this.covered && this.covered(hit, o) && this.r() < .65) { this.note('cover', hit); o.stuck = 1; o.t = 0; continue; }
      o.x += sx * L; o.y += sy * L; if (!hit) { if (o.t > .32) { o.stuck = 1; if (o.ki) this.dust(o.x, o.y, .6); } continue; }
      const front = Math.abs(turnTo(hit.face, o.dir + Math.PI)) < 1.1, cover = hit.shield && front && (hit.a && hit.a.n === 'block' ? 1 : .55) > this.r(), was = o.t; o.t = 9; if (o.ki) { this.dust(hit.x, hit.y, .8); }
      if (cover) { this.note('shield takes arrow', hit, this.f[o.by]); hit.vx = sx * (o.ki ? 4 : .8); hit.vy = sy * (o.ki ? 4 : .8); if (o.ki) this.start(hit, 'hurt', { T: .5, soft: 1 }); } else { this.note('arrow hits', hit, this.f[o.by]); this.wound(hit, this.f[o.by], ((o.ki ? .24 : .1) + this.r() * .26) * (o.last === undefined ? 1 : .7), o.dir, false); if (o.last !== undefined) this.note('two with one', hit, this.f[o.by]); if (o.power > 0 && !((hit.big || 1) > 1.1) && this.r() < o.power) { o.t = was; o.last = hit.id; o.power -= .6; } } }
    this.arrows = this.arrows.filter(o => o.t < (o.stuck ? 45 : 1));
    for (const o of this.puffs) o.t += DT; this.puffs = this.puffs.filter(o => o.t < 1.1);
  }
  // blood falls like any drop of water, and stays where it lands
  spill(f, n, dir = 0, sp = 0) { for (let i = 0; i < n; i++) { const a = dir + (this.r() - .5) * 1.3, v = sp * (.3 + this.r()); this.drops.push({ x: f.x, y: f.y, z: f.state === 'flee' ? .8 : 1.05 - this.r() * .3, vx: Math.sin(a) * v, vy: Math.cos(a) * v, vz: sp ? this.r() * 1.6 : 0 }); } }
  bleedAll() { for (const o of this.drops) { o.vz -= 9.8 * DT; o.x += o.vx * DT; o.y += o.vy * DT; o.z += o.vz * DT; if (o.z <= 0) this.blood.push({ x: o.x, y: o.y, r: .02 + this.r() * .035 }); } this.drops = this.drops.filter(o => o.z > 0);
    for (const f of this.f) { if (f.state === 'gone') continue; if (f.bleed && f.state !== 'dead' && this.r() < f.bleed * 130 * DT) this.spill(f, 1); if (f.state === 'dead') { f.pool = Math.min(1, (f.pool || 0) + DT * .22); } else f.stam = Math.min(f.stam, .45 + .55 * cl(f.hp + .15)); } }
  // ---- aura: on, off, and how long ----
  light(f, on) { if (!!f.lit === on || on && (!f.kiMax || f.empty || f.ki < .08 || f.state !== 'fight')) return false; f.lit = on ? 1 : 0; if (on) for (const e of this.foes(f)) if (!e.kiMax && !(e.saw ||= []).includes(f.id) && Math.hypot(e.x - f.x, e.y - f.y) < 7) { e.saw.push(f.id); e.nerve -= .12 * (1.3 - e.bold); e.shy = Math.max(e.shy || 0, .6); } /* most have never seen one */ this.note(on ? 'aura on' : 'aura off', f); return true; }
  hold(f) {
    if (f.state !== 'fight') { f.lit = 0; return; }
    if (f.lit) { f.ki -= DT / f.well; if (f.ki <= 0) { f.ki = 0; f.lit = 0; f.empty = 1; f.stam = Math.min(f.stam, .35); this.note('empty', f); } } else { f.ki = cl(f.ki + DT * AURA.back * (.3 + f.stam)); if (f.ki > .4) f.empty = 0; }
    if (f.player) return; let d = 99; for (const e of this.foes(f)) if (e.state === 'fight') d = Math.min(d, Math.hypot(e.x - f.x, e.y - f.y)); const far = f.held === 'bow' ? 16 : 2.6; if (!f.lit && d < far && f.ki > .45) this.light(f, true); else if (f.lit && d > far + 2) this.light(f, false); // nobody wastes it on an empty road
  }
  burst(f) { this.dust(f.x, f.y, 1.7); this.note('burst', f); for (const e of this.foes(f)) { const dx = e.x - f.x, dy = e.y - f.y, d = Math.hypot(dx, dy) || .1; if (d < 7 && !e.kiMax) e.nerve -= .14 * (1.3 - e.bold); if (d < 1.9 && e.state === 'fight') { this.start(e, 'hurt', { T: .45, soft: 1 }); e.vx = dx / d * 3.4; e.vy = dy / d * 3.4; } } }

  think(f) {
    const r = this.r, foes = this.foes(f); let want = [0, 0], face = f.face;
    // breath comes back slowly, faster when he is left alone
    const near = foes.reduce((m, e) => Math.min(m, Math.hypot(e.x - f.x, e.y - f.y)), 99); f.stam = cl(f.stam + DT * (f.a ? 0 : near > 2.6 ? .1 : .035) * (.6 + f.fit * .7));
    if (f.a) { this.act(f); if (f.a) return; }
    if (!foes.length) { f.vx *= .9; f.vy *= .9; f.done = (f.done || 0) + DT; f.chase = 0; return; }
    // courage: his wounds, his breath, and who still stands beside him
    const mates = this.f.filter(m => m.side === f.side && m !== f && m.state === 'fight' && Math.hypot(m.x - f.x, m.y - f.y) < 4).length, them = foes.filter(e => e.state === 'fight' && Math.hypot(e.x - f.x, e.y - f.y) < 4).length;
    f.heart = f.nerve + cl(.1 * (mates + 1 - them), -.3, .2) - (1 - f.stam) * .12;
    if (f.heart < .16) return this.lose(f, near);
    // whom he fights: near, open, and not already crowded
    let best = 1e9, T = null; for (const e of foes) { const d = Math.hypot(e.x - f.x, e.y - f.y), crowd = this.f.filter(m => m !== f && m.side === f.side && m.state === 'fight' && m.tgt === e.id).length, v = d + crowd * 1.1 - (f.tgt === e.id ? .7 : 0) + (e.state === 'flee' ? 2.2 : 0); if (v < best) { best = v; T = e; } } f.tgt = T.id;
    // is a blow coming? He judges by what he saw a moment ago
    for (const e of foes) { const s = this.see(f, e); if (!s || !s.w || s.on !== f.id || s.phase !== 'wind' || f.read === s.aid || s.d > s.w.reach + s.w.step + .45 || (s.w.wave && s.at < .22) || (s.w.move === 'shoot' && s.at < .75)) continue; f.read = s.aid; if (r() > .52 + f.skill * .5 - (1 - f.stam) * .3 - (e.id === T.id ? 0 : .25)) { this.note('frozen', f, e); continue; } return this.defend(f, e, s); }
    const s = this.see(f, T); if (!s) { f.face += cl(turnTo(f.face, Math.atan2(T.x - f.x, T.y - f.y)), -4 * DT, 4 * DT); f.vx *= .9; f.vy *= .9; return; }
    const dx = s.x - f.x, dy = s.y - f.y, d = Math.hypot(dx, dy) || .01, u = [dx / d, dy / d], w = this.arm(f), his = this.arm(T), mine = w.reach + w.step * .75, safe = w.move === 'shoot' ? 6 : Math.max(his.move === 'shoot' ? 1 : his.reach + his.step, mine) + .35; face = Math.atan2(dx, dy); f.d = d;
    const cramped = w.move === 'thrust' && d < 1 || w.move === 'shoot' && d < 1.3, aimed = Math.abs(turnTo(f.face, face)) < .3 && !cramped, blocked = this.f.some(m => m !== f && m.side === f.side && m.state === 'fight' && (() => { const ax = m.x - f.x, ay = m.y - f.y, q = ax * u[0] + ay * u[1]; return q > 0 && q < d && Math.abs(ax * u[1] - ay * u[0]) < .35; })());
    if (f.kiMax && !f.woke && d < 5.5) { f.woke = 1; return this.start(f, 'charge', { T: 1.1 }); }
    if (f.kiMax && f.hp < .5 && !f.again) { f.again = 1; f.ki = f.kiMax; f.nerve += .25; return this.start(f, 'charge', { T: .7 }); }
    if (f.rank > 1 && f.held !== 'bow' && f.lit && f.ki > AURA.leap + .1 && d > 2 && d < 3.3 && aimed && !blocked && T.state === 'fight' && r() < DT * .9) { f.ki -= AURA.leap; this.note('leap', f, T); return this.strike(f, T, LEAP); }
    f.turnT -= DT; if (f.turnT < 0) { f.turnT = .9 + r() * 1.8; f.turn = r() < .3 ? -f.turn : f.turn; if (r() < .25) f.turn = -f.turn; }
    const mate = this.f.find(m => m !== f && m.side === f.side && m.state === 'fight' && m.tgt === T.id); if (mate) f.turn = (mate.x - f.x) * u[1] - (mate.y - f.y) * u[0] > 0 ? -1 : 1; // spread around him
    const side = [u[1] * f.turn, -u[0] * f.turn], leg = f.leg * (.75 + f.stam * .25);
    if (T.state === 'flee') { f.chase += DT; if (f.chase > 1.2 + f.bold * 2.4 || f.bold < .5) { f.vx *= .92; f.vy *= .92; if (foes.length > 1) f.tgt = null; this.face(f, face, 5); return; } want = [u[0] * 4 * leg, u[1] * 4 * leg]; if (d < mine && aimed) return this.strike(f, T); }
    else {
      f.chase = 0;
      if (f.shy > 0) { f.shy -= DT; f.go = 0; f.wait = Math.max(f.wait, .2); want = [-u[0] * 1.7 * leg + side[0] * .4, -u[1] * 1.7 * leg + side[1] * .4]; this.move(f, want, 9); this.face(f, face, 6); return; }
      const open = s.phase === 'back' || s.n === 'hurt' || Math.abs(turnTo(s.face, Math.atan2(-dx, -dy))) > 1.1 || (s.n === 'back' && w.reach > 1.4), tired = f.stam < .26 || (f.rest && f.stam < .62);
      f.rest = tired; f.wait -= DT;
      if (tired) { f.go = 0; if (d < 3) want = [-u[0] * 1.1, -u[1] * 1.1]; if (d < his.reach + .3 && aimed && r() < DT * 1.2) return this.strike(f, T); }
      else if (open && d < mine + .3 && aimed && !blocked && f.stam > .3 && r() < DT * (1.6 + f.skill * 6 + f.bold * 1.5) * (s.n === 'hurt' ? .45 : 1)) { this.note('counter', f, T); return this.strike(f, T, w, false, .88); }
      else if (w.move === 'shoot' && !cramped) { want = [side[0] * .3, side[1] * .3]; if (d < 3) want = [-u[0] * 2, -u[1] * 2]; if (d < mine && aimed && !blocked && f.stam > .3 && r() < DT * .9) return this.strike(f, T); }
      else if (cramped) { if (r() < DT * 3) return this.strike(f, T, PUSH); want = [-u[0] * 1.6, -u[1] * 1.6]; } // a long weapon is useless chest to chest
      else if (f.shield && d < 1.15 && aimed && r() < DT * 2.4) return this.strike(f, T, PUSH);
      else if (f.go > 0) { f.go -= DT; want = [u[0] * 1.9 + side[0] * .2, u[1] * 1.9 + side[1] * .2]; if (d < mine - .08 && aimed && !blocked) return this.strike(f, T, w, r() < f.skill * .45 && !f.feinted ? (f.feinted = 1) : (f.feinted = 0)); }
      else { // the long part: both wait, circle, look for the moment
        const gap = d - safe; want = [side[0] * .42, side[1] * .42]; const k = cl(gap * 1.6, -1.25, d > safe + 1.5 ? 1.7 : .9); want = [want[0] + u[0] * k, want[1] + u[1] * k];
        if (f.wait < 0 && d < safe + .7) { f.wait = .25 + r() * .5; if (r() < (f.wild ? 1.8 : 1) * (.07 + f.bold * .24) * (.4 + f.stam * .6) * (mate ? 1.5 : 1)) f.go = .9; }
      }
      const m = leg; want = [want[0] * m, want[1] * m];
    }
    for (const m of this.f) if (m !== f && m.side === f.side && m.state === 'fight') { const ax = f.x - m.x, ay = f.y - m.y, q = Math.hypot(ax, ay) || .01; if (q < 1.35) { want[0] += ax / q * (1.35 - q) * 1.8; want[1] += ay / q * (1.35 - q) * 1.8; } }
    this.hedge(f, want);
    this.move(f, want, 9); this.face(f, face, 6);
  }
  hedge(f, want) { want[1] -= Math.max(0, f.y - 2) * 2.2 + Math.min(0, f.y + 1.6) * 2.2; want[0] -= Math.max(0, f.x - this.wide) * 2 + Math.min(0, f.x + this.wide) * 2; } // hedge and wall on each side of the lane
  move(f, v, k) { const a = cl(k * DT); f.vx += (v[0] - f.vx) * a; f.vy += (v[1] - f.vy) * a; }
  face(f, a, sp) { f.face += cl(turnTo(f.face, a), -sp * DT, sp * DT); }

  defend(f, e, s) {
    const r = this.r, u = [(s.x - f.x) / s.d, (s.y - f.y) / s.d], clear = (x, y) => !this.f.some(m => m !== f && m.state !== 'dead' && m.state !== 'gone' && Math.hypot(m.x - f.x - x, m.y - f.y - y) < .6), o = [];
    const front = Math.abs(turnTo(f.face, Math.atan2(u[0], u[1]))) < 1; if (f.shield && front) o.push(['block', 3.2]); if (!f.shield && front && f.arm === 1) o.push(['parry', .5 + f.skill * 1.3]);
    if (clear(-u[0] * .8, -u[1] * .8)) o.push(['back', s.w.move === 'thrust' ? .8 : 1.5]); for (const q of [-1, 1]) if (clear(u[1] * q * .66, -u[0] * q * .66)) o.push(['side', (s.w.move === 'thrust' ? 1 : .6) + f.skill * .5, q]);
    if (f.lit && f.ki > .16) for (const q of [-1, 1]) { const g = s.d + .75, x = u[0] * g + u[1] * q * .5, y = u[1] * g - u[0] * q * .5; if (s.d < 2.4 && clear(x, y)) o.push(['dash', 1.6, q, [x, y]]); }
    if (!o.length) o.push(['parry', 1]); let k = r() * o.reduce((a, b) => a + b[1], 0), c = o[0]; for (const q of o) { k -= q[1]; if (k <= 0) { c = q; break; } }
    const E = EVADE[c[0]], g = c[3] ? c[3] : c[0] === 'back' ? [-u[0], -u[1]] : c[0] === 'side' ? [u[1] * c[2], -u[0] * c[2]] : [0, 0]; f.go = 0;
    this.start(f, c[0], { T: E.T * (1.1 - f.skill * .15), go: E.go * f.leg * (.7 + f.stam * .3), g, q: c[2] || 0, from: e.id, aid: s.aid }); if (c[0] === 'dash') { f.a.T = E.T; f.a.go = 1; f.a.q0 = [f.x, f.y]; this.dust(f.x, f.y, .8); f.ki -= AURA.step; } f.stam = cl(f.stam - E.cost); this.note(c[0], f, e);
  }

  act(f) {
    const a = f.a; a.t += DT; const e = this.f[a.on ?? a.from];
    if (a.w) {
      const L = a.w.step * f.leg;
      if (a.phase === 'wind') { const s = this.see(f, e); if (s) { this.face(f, Math.atan2(s.x - f.x, s.y - f.y), 3); } a.dir = f.face; this.move(f, [Math.sin(f.face) * .35, Math.cos(f.face) * .35], 8); if (a.feint && a.t > a.wind * .8) { a.phase = 'draw'; a.t = 0; } else if (a.t >= a.wind) { a.phase = 'hit'; a.t = 0; } }
      else if (a.phase === 'draw') { this.move(f, [0, 0], 10); if (a.t > .14) { f.a = null; const s = this.see(f, e); if (s && ['back', 'side', 'block', 'parry'].includes(e.a?.n) && e.state === 'fight') { this.note('fooled', e, f); if (s.d < a.w.reach + a.w.step) this.strike(f, e, a.w, false, .72); } } }
      else if (a.phase === 'hit') { const v = L / a.hit; f.vx = Math.sin(a.dir) * v; f.vy = Math.cos(a.dir) * v; if (a.t >= a.hit) { this.land(f, e, a); if (f.a === a) { a.phase = 'back'; a.t = 0; } } }
      else { this.move(f, [0, 0], 12); if (a.t >= a.back * (a.miss ? 1.3 : 1)) f.a = null; }
    } else if (a.n === 'awaken') { this.move(f, [0, 0], 10); if (a.t > .95 && !a.b) { a.b = 1; this.burst(f); this.light(f, true); } if (a.t >= a.T) f.a = null; }
    else if (a.n === 'charge') { this.move(f, [0, 0], 10); if (a.t >= a.T) { f.a = null; this.light(f, true); } }
    else if (a.n === 'dash') { const p = smooth(cl(a.t / a.T)), side = a.q * Math.sin(p * Math.PI) * .7, L = Math.hypot(...a.g); f.vx = f.vy = 0; f.x = a.q0[0] + a.g[0] * p + a.g[1] / L * side; f.y = a.q0[1] + a.g[1] * p - a.g[0] / L * side; if (e) this.face(f, Math.atan2(e.x - f.x, e.y - f.y), 14); if (a.t >= a.T) f.a = null; }
    else if (a.n === 'hurt') { this.move(f, [0, 0], 7); if (a.t >= a.T) f.a = null; }
    else { const p = cl(a.t / a.T), v = a.go / a.T * 1.5 * (p < .7 ? 1.25 : .4); f.vx = a.g[0] * v; f.vy = a.g[1] * v; if (e) this.face(f, Math.atan2(e.x - f.x, e.y - f.y), 5); if (p >= 1) f.a = null; }
  }

  // The blow arrives: where is the body now?
  dust(x, y, k, dx = 0, dy = 0) { this.puffs.push({ x, y, k, dx, dy, t: 0, s: this.uid++ }); }
  land(f, e, a) {
    if (a.w.leap) this.dust(f.x, f.y, 1.2);
    if (a.w.move === 'shoot') { if (f.shafts > 0) { f.shafts--; if (f.shafts === 5) this.note('five arrows', f); if (!f.shafts) this.note('no arrows', f); } const ki = !!f.lit && f.ki > AURA.arrow; if (ki) f.ki -= AURA.arrow; this.note(ki ? 'ki arrow' : 'arrow', f, e); this.arrows.push({ x: f.x + Math.sin(a.dir) * .5, y: f.y + Math.cos(a.dir) * .5, dir: a.dir + (this.r() + this.r() - 1) * (1.05 - f.skill) * .09, t: 0, by: f.id, side: f.side, ki, v: ki ? 26 : 34, power: ki ? 1.5 : f.player ? .85 : f.skill * .55 }); return; }
    const cut = this.foes(f).map(q => { const dx = q.x - f.x, dy = q.y - f.y, d = Math.hypot(dx, dy), al = dx * Math.sin(a.dir) + dy * Math.cos(a.dir), off = Math.abs(dx * Math.cos(a.dir) - dy * Math.sin(a.dir)); return { q, d, al, off }; }).filter(h => h.al > .1 && h.d < a.w.reach + .16 + ((h.q.big || 1) - 1) * .3 && h.off < .2 * (h.q.big || 1) + a.w.line).sort((p, q) => p.d - q.d)[0];
    if (!cut) { a.miss = 1; f.stam = cl(f.stam - .03); this.note('miss', f, e); return; }
    // A tree trunk does not stop at the first man, nor at his shield: whoever is in the arc is thrown.
    if (a.w.sweep) { this.dust(f.x + Math.sin(a.dir) * a.w.reach * .8, f.y + Math.cos(a.dir) * a.w.reach * .8, 1.2); for (const m of this.foes(f)) { const dx = m.x - f.x, dy = m.y - f.y; if (m === cut.q || Math.hypot(dx, dy) > a.w.reach + .2 || Math.abs(turnTo(a.dir, Math.atan2(dx, dy))) > 1) continue; this.wound(m, f, (.1 + this.r() * .16) * a.w.hurt * (m.shield ? .6 : 1), a.dir, true); this.toss(m, a.dir); } }
    const q = cut.q, to = Math.atan2(f.x - q.x, f.y - q.y), front = Math.abs(turnTo(q.face, to)), g = q.a, up = g && g.t > .12, sh = q.shield && front < 1.1;
    if (a.w === PUSH) { this.note('push', f, q); if (q.shield && up && r2(this) < .5) return; this.start(q, 'hurt', { T: .5, soft: 1 }); q.vx = Math.sin(a.dir) * 2.2; q.vy = Math.cos(a.dir) * 2.2; q.stam = cl(q.stam - .05); return; }
    if (g && up && ((g.n === 'block' && sh) || (g.n === 'parry' && front < .8 && g.t < .4))) { a.miss = 0; a.stop = 1; a.back *= 1.15; if (a.w.blade || a.w.leap) { q.vx += Math.sin(a.dir) * 2.6; q.vy += Math.cos(a.dir) * 2.6; this.dust(q.x, q.y, .6); } q.stam = cl(q.stam - .07 * a.w.hurt); q.vx += Math.sin(a.dir) * .7; q.vy += Math.cos(a.dir) * .7; g.t = Math.max(g.t, g.T - .1); this.note('stopped', q, f); if (a.w.sweep) this.toss(q, a.dir); if (f.lit && !q.lit) { q.stam = cl(q.stam - .16); this.start(q, 'hurt', { T: .42, soft: 1 }); this.dust(q.x, q.y, .5); } return; } // plain iron does not hold a lit blade: the guard is beaten aside
    if (sh && this.r() < .42 && !(g && g.w)) { this.note('shield luck', q, f); q.stam = cl(q.stam - .06); return; } // a big shield covers a man who did nothing
    const edge = cut.off > .24 || cut.d > a.w.reach + .06, sev = (edge ? .06 + this.r() * .12 : .16 + this.r() * .42) * a.w.hurt * (f.arm < 1 ? .7 : 1) * (front > 2 ? 1.35 : 1), k = this.r(), part = k < .16 ? 'head' : k < .42 ? 'arm' : k < .62 ? 'leg' : 'body';
    if (a.w.blade || a.w.leap) for (const m of this.foes(f)) if (m !== q) { const dx = m.x - f.x, dy = m.y - f.y; if (Math.hypot(dx, dy) < a.w.reach + .2 && Math.abs(turnTo(a.dir, Math.atan2(dx, dy))) < .95 && !(m.a && m.a.n === 'block')) this.wound(m, f, .12 + this.r() * .2, a.dir, true); }
    this.wound(q, f, sev, a.dir, edge, part); if (a.w.sweep) this.toss(q, a.dir);
  }
  toss(q, dir) { if (q.state !== 'fight' || q.big > 1.5) return; this.start(q, 'hurt', { T: .85, soft: 1 }); q.vx = Math.sin(dir) * 4.6; q.vy = Math.cos(dir) * 4.6; q.go = 0; this.note('thrown', q); }
  wound(q, f, sev, dir, edge, part) {
    const k = this.r(); part = part || (k < .16 ? 'head' : k < .42 ? 'arm' : k < .62 ? 'leg' : 'body'); if (f.lit) sev *= AURA.hurt; if (q.lit && Math.abs(turnTo(q.face, dir + Math.PI)) < 1.2) { sev *= AURA.guard; q.ki = Math.max(.001, q.ki - AURA.blow); this.note('aura guards', q, f); }
    q.hp -= sev * (part === 'head' ? 1.7 : part === 'body' ? 1.15 : .7); q.nerve -= sev * (1.5 - q.bold * .7); q.bleed += sev * .012; if (part === 'leg' && sev > .2) q.leg = .55; if (part === 'arm' && sev > .2) q.arm = .6; this.note(edge ? 'graze' : 'wound', q, f); q.part = part; (q.cuts ||= []).push({ part, sev, t: this.t, behind: Math.abs(turnTo(q.face, dir)) < 1.2 ? 1 : 0 }); if (!edge || sev > .1) this.spill(q, 2 + Math.round(sev * 12), dir, 1.3 + sev);
    if (q.hp <= 0) return this.die(q, dir); if (q.state === 'flee') { q.leg = Math.min(q.leg, .7); return; }
    this.start(q, 'hurt', { T: .28 + sev * .4 }); const th = f.lit ? 3.6 : 2.4; if (th > 3) this.dust(q.x, q.y, .7, Math.sin(dir), Math.cos(dir)); q.vx = Math.sin(dir) * th; q.vy = Math.cos(dir) * th; q.go = 0; q.shy = .5 + (1 - q.bold) * 1.2 + sev;
  }
  die(f, dir) { if (f.state === 'dead') return; this.note(f.state === 'flee' ? 'killed running' : 'killed', f); f.state = 'dead'; f.vx = f.vy = 0; this.dust(f.x, f.y, .9, Math.sin(dir || 0), Math.cos(dir || 0)); f.a = { n: 'fall', t: 0, dir: dir ?? f.face, back: dir !== undefined && Math.abs(turnTo(f.face, dir)) > 1.6 && this.r() < .75 }; this.shake(f, .15); }
  // others see a friend go, and count
  shake(f, k) { if (k > .1) for (const m of this.f) if (m.spark && m.side === f.side && m !== f && m.state === 'fight' && Math.hypot(m.x - f.x, m.y - f.y) < 5) { this.wake(m); break; }
    for (const m of this.f) if (m.state === 'fight' && Math.hypot(m.x - f.x, m.y - f.y) < 6) m.nerve = cl(m.nerve + (m.side === f.side ? -k * (1.25 - m.bold) : k * .5), 0, 1.1); }
  wake(f) { f.kiMax = f.ki = 1; f.well = f.spark; f.spark = 0; f.empty = 0; f.woke = 1; f.shy = 0; f.nerve = Math.max(f.nerve, .5) + .4; f.stam = Math.max(f.stam, .7); f.hp = Math.max(f.hp, .35); f.bleed = 0; this.note('awaken', f); for (const e of this.foes(f)) if (Math.hypot(e.x - f.x, e.y - f.y) < 3) { e.shy = 1.6; if (e.a && !e.a.w) e.a = null; } this.start(f, 'awaken', { T: 1.7 }); }
  lose(f, near) {
    if (f.spark && f.will !== 0) return this.wake(f); f.a = null; f.go = 0; if (near < 2 && (f.leg < 1 || this.r() < .35)) { f.state = 'yield'; f.vx = f.vy = 0; this.note('yield', f); } else { f.state = 'flee'; this.note('flee', f); } this.shake(f, .09); }
  flee(f) { const foes = this.foes(f).filter(e => e.state === 'fight'); let x = 0, y = 0; for (const e of foes) { const dx = f.x - e.x, dy = f.y - e.y, d = Math.hypot(dx, dy) || .1; x += dx / d / d; y += dy / d / d; } if (f.home) { x += f.home[0] * .5; y += f.home[1] * .5; } const a = Math.atan2(x, y); this.face(f, a, 7); const v = 4.1 * f.leg * (.8 + f.fit * .25); this.move(f, [Math.sin(f.face) * v, Math.cos(f.face) * v], 5); f.ran = (f.ran || 0) + DT; if (f.ran > 5) f.state = 'gone'; }
  over() { const s = side => this.f.some(f => f.side === side && f.state === 'fight'); return !(s(0) && s(1)); }
}
const r2 = w => w.r();
if (typeof module !== 'undefined') module.exports = { Fight, ARMS, PUSH, AURA, LEAP, DT, cl, turnTo }; else Object.assign(window, { Fight, ARMS, PUSH, AURA, LEAP, DT, cl, turnTo });
