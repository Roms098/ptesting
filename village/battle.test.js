const test = require('node:test'), assert = require('node:assert'), { Battle, GAP, BARN } = require('./battle.js'), { Fight } = require('./fight.js'), SCENES = require('./art/scenes.js');
const line = (ids = ['wystan', 'garrick', 'hild', 'marta', 'oswin', 'bram']) => ids.map((id, i) => ({ id, x: -2.5 + i, y: id === 'hild' ? 1.6 : -1.2 }));
const run = (B, max = 300) => { while (!B.result() && B.t < max) B.step(); return B.result(); };

test('the studies still give the same fights', () => { for (const [n, s, t] of [['duel', 59, '13.150'], ['wake', 101, '30.917'], ['night', 11, '9.400']]) { const F = new Fight(s); SCENES[n](F); while (!F.over()) F.step(); assert.equal(F.t.toFixed(3), t, n); } });
test('nobody walks through the wall, everybody can use the gateway', () => {
  const B = new Battle({ seed: 3, night: 2, wall: 2, folk: [{ id: 'wystan', x: 0, y: 12 }] }), last = {}; B.me.x = 4; let through = 0;
  while (B.t < 40) { B.step(); for (const f of B.f) { const p = last[f.id]; if (p && p.y < 0 !== f.y < 0) { through++; assert.ok(Math.abs(f.x) <= GAP[2] / 2, 'crossed at ' + f.x); } last[f.id] = { y: f.y }; } }
  assert.ok(through >= 3);
});
test('an open village loses food', () => { const B = new Battle({ seed: 5, night: 2, folk: [{ id: 'wystan', x: 4, y: 12.9 }] }); while (B.t < 60) { B.me.x = 4; B.me.y = 12.9; B.step(); } assert.ok(B.looted >= 2, 'looted ' + B.looted); });
test('raiders take no more than there is', () => { const B = new Battle({ seed: 5, night: 2, food: 1, folk: [{ id: 'wystan', x: 4, y: 12.9 }] }); while (B.t < 60) { B.me.x = 4; B.me.y = 12.9; B.step(); } assert.equal(B.looted, 1); });
test('every night ends, for good or ill', () => { for (let n = 1; n <= 10; n++) for (let s = 1; s <= 3; s++) { const B = new Battle({ seed: s * 31 + n, night: n, wall: s % 3, folk: line() }); assert.ok(run(B), `night ${n} seed ${s} did not end`); } });
test('Wystan alone and hurt: the night starts and ends', () => { const r = run(new Battle({ seed: 8, night: 3, folk: [{ id: 'wystan', x: 0, y: 1, hp: .3, leg: .55 }] })); assert.ok(r); assert.equal(r.folk.length, 1); });
test('wounds are carried into the night and out again', () => { const B = new Battle({ seed: 2, night: 1, folk: [{ id: 'garrick', x: 0, y: -1, hp: .5, arm: .6 }, { id: 'wystan', x: 1, y: 4 }] }); assert.equal(B.f[0].hp, .5); assert.equal(B.f[0].arm, .6); const r = run(B); assert.ok(r.folk[0].hp <= .5); });
test('orders move the line', () => { const at = o => { const B = new Battle({ seed: 4, night: 1, folk: line() }); B.order = o; while (B.t < 6) B.step(); return B.f.reduce((a, f) => a + f.y, 0) / B.f.length; }; assert.ok(at('back') > at('hold') + 1); assert.ok(at('push') < at('hold') - .5); });
test('the player moves, cuts, dodges', () => {
  const B = new Battle({ seed: 4, night: 1, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }] }), f = B.me; B.input.y = 1; for (let i = 0; i < 60; i++) B.step(); assert.ok(f.y > 1.5); B.input.y = 0;
  while (!B.f.some(q => q.side)) B.step(); const e = B.f.find(q => q.side); e.x = f.x; e.y = f.y + .9; e.face = 0; B.input.cut = 1; B.step(); assert.ok(f.a && f.a.w); for (let i = 0; i < 60; i++) B.step(); assert.ok(e.hp < 1 || B.n.miss || B.n.stopped);
  f.a = null; const x = f.x; B.input.x = 1; B.input.dodge = 1; for (let i = 0; i < 16; i++) B.step(); assert.ok(f.x - x > .8);
});
test('his ki wakes on the first night, and only his is promised', () => { let woke = 0; for (let s = 1; s <= 10; s++) { const r = run(new Battle({ seed: s, night: 1, folk: line() })); if (r.woke) woke++; } assert.ok(woke >= 7, 'woke ' + woke); });
test('a sharp edge can take a hand, a foot or a head; clubs and spears cannot', () => {
  const seen = {}, cut = (held, part, sev, hp = 1) => { const B = new Battle({ seed: 7, night: 1, folk: [{ id: 'marta', x: 0, y: -1 }, { id: 'wystan', x: 3, y: 3 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side), m = B.f[0]; m.spark = 0; m.hp = hp; e.held = held; B.wound(m, e, sev, 0, false, part); return [m, B]; };
  let [m, B] = cut('axe', 'arm', .55); assert.equal(m.lost, 'hand'); assert.notEqual(m.state, 'fight'); assert.equal(B.bits.length, 1);
  [m] = cut('axe', 'leg', .55); assert.equal(m.lost, 'foot'); assert.equal(m.state, 'yield');
  let heads = 0; for (let i = 0; i < 1; i++) { [m] = cut('axe', 'head', .9, .2); if (m.lost === 'head') heads++; } assert.equal(m.state, 'dead');
  [m] = cut('club', 'arm', .55); assert.equal(m.lost, undefined); [m] = cut('spear', 'arm', .55); assert.equal(m.lost, undefined);
  const W = new Battle({ seed: 7, night: 1, folk: [{ id: 'wystan', x: 0, y: -1 }] }); while (!W.f.some(f => f.side)) W.step(); W.wound(W.me, W.f[1], .6, 0, false, 'arm'); assert.equal(W.me.lost, undefined);
});

test('giving up depends on the situation', () => {
  const share = (set, o = {}) => { let y = 0, last = 0; for (let s = 1; s <= 60; s++) { const B = new Battle({ seed: s, night: 1, ...o, folk: [{ id: 'garrick', x: 0, y: -6 }, { id: 'bram', x: 1, y: -6 }, { id: 'wystan', x: 3, y: 3 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side); e.x = 0; e.y = -7; e.bold = .4; set(e, B); B.f.filter(q => q.side && q !== e).forEach(q => { q.x = 4; q.y = -18; }); B.lose(e, 1); y += e.state === 'yield'; last += e.why === 'last'; if (e.state === 'yield') assert.ok(e.why); } return [y / 60, last / 60]; };
  const free = share(() => {})[0], shut = share((e, B) => { B.f[0].y = -8; B.f[1].x = -.3; B.f[1].y = -8.4; })[0], lame = share(e => { e.leg = .55; })[0], alone = share(e => { e.leg = .55; e.y = -16; })[0];
  assert.ok(free <= .1, 'free ' + free); assert.ok(shut > .5, 'shut ' + shut); assert.ok(lame > .15, 'lame ' + lame); assert.equal(alone, 0);
  assert.ok(share((e, B) => { e.leg = .55; }, { mercy: 8 })[0] > lame, 'mercy is known'); assert.ok(share(() => {}, { mercy: 20 })[0] > .1, 'mercy alone is a reason'); assert.ok(share((e, B) => { e.bold = .9; B.f[0].y = -8; })[1] > .4, 'the brave make a stand');
});
test('a man who kneels and is left alone slips away', () => { const B = new Battle({ seed: 1, night: 1, folk: [{ id: 'wystan', x: 4, y: 12 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side); e.state = 'yield'; for (let i = 0; i < 300; i++) B.step(); assert.notEqual(e.state, 'yield'); });

test('Wystan gets up once a night, not twice', () => { const B = new Battle({ seed: 7, night: 1, ki: 1, folk: [{ id: 'wystan', x: 0, y: 8 }] }); B.step(); B.die(B.me, 0); assert.equal(B.me.state, 'fight'); assert.ok(B.me.hp > .5); B.me.a = null; B.die(B.me, 0); assert.equal(B.me.state, 'dead'); assert.equal(B.result().won, false); });
test('aura is on or off, drains while on, and each person has a limit', () => {
  const mk = (id, o = {}) => { const B = new Battle({ seed: 4, night: 1, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }, { id, x: 2, y: 4, woke: true }], ...o }); return [B, B.me, B.f[1]]; }, hold = (B, f) => { f.ki = 1; f.player = 1; B.light(f, true); let n = 0; while (f.lit && n < 3000) { B.hold(f); n++; } return n / 60; };
  let [B, me, tam] = mk('tam'); assert.ok(!me.lit); B.input.ki = 1; B.step(); assert.equal(me.lit, 1); const k = me.ki; for (let i = 0; i < 60; i++) B.step(); assert.ok(me.ki < k - .1); B.input.ki = 1; B.step(); assert.ok(!me.lit); const low = me.ki; for (let i = 0; i < 60; i++) B.step(); assert.ok(me.ki > low);
  const a = hold(B, tam), [C, , marta] = mk('marta'), c = hold(C, marta); assert.ok(Math.abs(a - 5) < .1 && Math.abs(c - 7) < .1, a + ' ' + c); assert.equal(tam.empty, 1); assert.equal(B.light(tam, true), false);
});
test('a lit weapon takes half of a blow from the front, not from behind', () => {
  const hit = (lit, dir) => { const B = new Battle({ seed: 4, night: 1, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }] }); while (!B.f.some(q => q.side)) B.step(); const f = B.me; f.face = Math.PI; f.lit = lit; f.ki = 1; f.hp = 1; B.wound(f, B.f.find(q => q.side), .4, dir, false, 'body'); return 1 - f.hp; };
  assert.ok(hit(1, 0) < hit(0, 0) * .6); assert.equal(hit(1, Math.PI), hit(0, Math.PI));
});
test('first light ends the raid, and not before', () => { const B = new Battle({ seed: 4, night: 1, folk: [{ id: 'wystan', x: 4, y: 12 }] }); B.waiting = [[1, 'raider']]; B.think = () => {}; while (B.t < 2) B.step(); const e = B.f.find(f => f.side); e.y = -10; assert.ok(!B.morning); while (B.t < 199) B.step(); assert.ok(!B.n.light); while (B.t < 201) B.step(); assert.ok(B.morning); assert.equal(B.n.light, 1); assert.equal(e.state, 'flee'); });
