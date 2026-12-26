// Binding wounds: who does it, when, and what stops it.
const test = require('node:test'), assert = require('node:assert'), { Battle } = require('./battle.js');
// a quiet moment: the first raider stands far up the road and does not move
const quiet = (extra = [{ id: 'garrick', x: 0, y: 2 }]) => { const B = new Battle({ seed: 4, level: 1, men: ['raider', 'raider', 'raider'], ki: 1, folk: [{ id: 'wystan', x: 0, y: 1 }, ...extra] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.filter(f => f.side); e.forEach(q => { q.y = -18; }); B.waiting = []; const th = B.think; B.think = f => { if (f.side) { f.vx = f.vy = 0; f.a = null; } else th.call(B, f); }; return [B, B.me, B.f[1], e[0]]; };
const go = (B, s) => { for (let i = 0; i < s * 60; i++) B.step(); };

test('a bleeding villager binds the wound when nobody is near', () => { const [B, , g] = quiet(); g.hp = .6; g.bleed = .01; go(B, 5); assert.equal(g.bleed, 0); assert.equal(g.cloth, 0); assert.ok(g.hp > .58); });
test('nobody binds with a raider close', () => { const [B, , g, e] = quiet(); e.x = 0; e.y = 0; e.hp = 9; g.bleed = .01; for (let i = 0; i < 240; i++) { e.x = g.x; e.y = g.y - 2.2; B.step(); assert.ok(!g.a || g.a.n !== 'bind'); } assert.ok(g.bleed >= .01); });
test('a raider who comes near breaks it off, and the cloth is kept', () => { const [B, , g, e] = quiet(); g.bleed = .01; while (!(g.a && g.a.n === 'bind')) { B.step(); assert.ok(B.t < 60); } e.x = g.x; e.y = g.y - 2; B.step(); assert.ok(!g.a || g.a.n !== 'bind'); assert.equal(g.cloth, 1); assert.ok(g.bleed > 0); });
test('a comrade is helped, the worst wound first', () => { const [B, , g] = quiet([{ id: 'garrick', x: 0, y: 2 }, { id: 'bram', x: 1.5, y: 2 }]), b = B.f[2]; b.state = 'yield'; b.lost = 'foot'; b.bleed = .03; b.hp = .4; go(B, 6); assert.equal(b.bleed, 0); assert.ok(b.hp > .4); assert.equal(g.cloth, 0); });
test('a hurt arm makes it slower', () => { const time = arm => { const [B, , g] = quiet(); g.arm = arm; g.bleed = .01; const t = B.t; while (g.bleed) { B.step(); assert.ok(B.t < 60); } return B.t - t; }; assert.ok(time(.6) > time(1) + .8); });
test('without cloth nobody binds', () => { const [B, , g] = quiet(); g.cloth = 0; g.bleed = .01; B.me.cloth = 0; go(B, 4); assert.ok(g.bleed > 0); });
test('the player binds when he asks to, himself or a comrade', () => {
  let [B, me] = quiet([]); me.bleed = .02; go(B, 1); assert.ok(!me.a); assert.equal(B.toBind(me), me); B.input.bind = 1; go(B, 4); assert.equal(me.bleed, 0); assert.equal(me.cloth, 1);
  let g; [B, me, g] = quiet(); g.cloth = 0; g.bleed = .02; g.x = me.x; g.y = me.y + 1; assert.equal(B.toBind(me), g); B.input.bind = 1; go(B, 4); assert.equal(g.bleed, 0);
});
test('the player walks off and the binding stops', () => { const [B, me] = quiet([]); me.bleed = .02; B.input.bind = 1; go(B, .5); assert.equal(me.a.n, 'bind'); B.input.x = 1; B.step(); assert.ok(!me.a); assert.equal(me.cloth, 2); });
test('raiders bind their own wounds too', () => { const B = new Battle({ seed: 4, level: 1, men: ['raider', 'raider', 'raider'], folk: [{ id: 'wystan', x: 0, y: 12 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side); e.bleed = .012; go(B, 5); assert.equal(e.bleed, 0); });
test('a bound wound shows cloth, a new one is open again', () => { const [B, me] = quiet([]); me.bleed = .02; me.cuts = [{ part: 'arm', sev: .3, t: 0 }]; B.input.bind = 1; go(B, 4); assert.ok(me.cuts[0].bound); B.wound(me, B.f[1], .3, 0, false, 'arm'); assert.ok(!me.cuts.at(-1).bound); });
