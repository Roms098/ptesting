// node sim.test.js : a simple bot plays the whole map, then a few rules are checked directly.
const assert = require('assert'), S = require('./sim.js');
const none = { mx: 0, mz: 0 };
function play(w, seconds, until) {
  let peak = 0, slow = 0, falls = 0; const n = seconds * 60;
  for (let i = 0; i < n; i++) {
    const y = w.you, foe = w.nearest(y, 9, q => !q.shield), g = w.goal(), tx = foe || g, d = Math.hypot(tx.x - y.x, tx.z - y.z) || 1;
    const threat = w.ents.some(e => e.side && e.st === 'wind' && e.tgt === y && e.t > e.K.wind * .5 && Math.hypot(e.x - y.x, e.z - y.z) < e.K.reach + 2) || w.lobs.some(l => l.by.side && l.T - l.t < .3 && Math.hypot(l.x1 - y.x, l.z1 - y.z) < l.r);
    const flee = threat && i % 3 === 0, k = flee ? -1 : 1, side = Math.sin(i / 90) * .5; // a wobble gets it round walls
    const inp = { mx: k * ((tx.x - y.x) / d + side * (tx.z - y.z) / d), mz: k * ((tx.z - y.z) / d - side * (tx.x - y.x) / d), attack: !!foe && d < 4.5, dodge: flee, spin: foe && d < 3, rally: w.party.some(p => p.panic), gift: !!foe };
    const t = process.hrtime.bigint(); w.step(1 / 60, inp); slow = Math.max(slow, Number(process.hrtime.bigint() - t) / 1e6);
    for (const e of w.events) if (e.t === 'fallen') falls++; w.events.length = 0; peak = Math.max(peak, w.ents.length);
    if (Math.hypot(y.x, y.z - 95) < 22) { while (w.s.party.length < 4 && !w.summon().err); while (w.forge()); }
    for (const e of w.ents) assert(Number.isFinite(e.x + e.z + e.hp), 'broken numbers in ' + e.kind);
    if (until && until()) return { t: i / 60, peak, slow, falls };
  }
  return { t: seconds, peak, slow, falls };
}
const w = new S.World();
for (const id of ['grass', 'wood', 'village', 'war', 'gate']) { const r = play(w, 900, () => w.s.cleared[id]); console.log(id, w.s.cleared[id] ? 'cleared' : 'NOT cleared', JSON.stringify(r), 'lv', w.s.lv, 'gold', w.s.gold, 'lost', w.s.fallen.length); assert(w.s.cleared[id], id + ' can be won'); }

{ const w = new S.World(); assert(w.summon().hero.stars === 1); for (let i = 0; i < 3; i++) assert(w.summon().hero); assert(w.summon().err, 'party stops at four'); assert.equal(w.party.length, 4);
  const h = w.s.party[0], atk = w.you.atk; h.stars = 2; const r = w.synth(h.key); assert(r.up && w.s.stars === 2 && w.you.atk > atk && w.s.gift === h.cls); assert.equal(w.party.length, 3); assert(w.party.every(p => p.fear > 0), 'the others are shaken'); }
{ const w = new S.World(); w.summon(); const p = w.party[0]; w.hurt(p, 9999, null, 0); assert(!w.s.party.length && w.s.fallen.length === 1, 'death is permanent'); const again = new S.World(JSON.parse(JSON.stringify(w.s))); assert.equal(again.party.length, 0); assert.equal(again.s.fallen.length, 1); }
{ const w = new S.World(); w.you.st = 'roll'; const hp = w.you.hp; w.hurt(w.you, 50, null, 0); assert.equal(w.you.hp, hp, 'a roll cannot be hit'); }
{ const w = new S.World(); w.hurt(w.you, 9999, null, 0); for (let i = 0; i < 60 * 6; i++) w.step(1 / 60, none); assert(w.you.alive && w.you.hp > 0, 'you wake at camp'); }
{ const w = new S.World(), foe = () => w.spawn('brute', w.you.x, w.you.z - 1.6, 1, 1); w.mp = 10; const e = foe(); w.step(1 / 60, { ...none, spin: 1 }); assert(w.you.st !== 'spin', 'no mana, no whirl'); w.mp = 100; w.step(1 / 60, { ...none, spin: 1 }); assert(w.you.st === 'spin' && w.mp < 80);
  const deal = () => { const h = e.hp = 1e6; for (let i = 0; i < 200; i++) w.hurt(e, 10, w.you, 0); return h - e.hp; }; w.dread = 0; const full = deal(); w.dread = 5; const weak = deal(); assert(Math.abs(weak / full - .7) < .04, 'dread takes 30%'); w.you.st = 'idle'; w.step(1 / 60, { ...none, rally: 1 }); assert.equal(w.dread, 0, 'rally lifts it'); const g = w.s.gold; w.retreat(); assert.equal(w.s.gold, g, 'retreat is free'); }
{ const n = 2e5, c = Array(8).fill(0); for (let i = 0; i < n; i++) c[S.pull().stars]++; assert(Math.abs(S.ODDS.reduce((a, b) => a + b) - 100) < 1e-9); S.ODDS.forEach((o, i) => assert(Math.abs(c[i + 1] / n * 100 - o) < .6, 'odds match')); }
console.log('ok');
