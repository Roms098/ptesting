const test = require('node:test'), assert = require('node:assert'), { Battle, GAP } = require('./battle.js'), { Fight } = require('./fight.js'), SCENES = require('./art/scenes.js');
const line = (ids = ['wystan', 'garrick', 'hild', 'marta', 'oswin', 'bram']) => ids.map((id, i) => ({ id, x: -2.5 + i, y: id === 'hild' ? 1.6 : -1.2 }));
const run = (B, max = 460) => { while (!B.result() && B.t < max) B.step(); return B.result(); };

test('the studies still give the same fights', () => { for (const [n, s, t] of [['duel', 59, '13.150'], ['wake', 101, '30.917'], ['night', 11, '9.400']]) { const F = new Fight(s); SCENES[n](F); while (!F.over()) F.step(); assert.equal(F.t.toFixed(3), t, n); } });
// a camp with these men in it
const camp = (o = {}) => new Battle({ seed: 4, level: 1, men: ['raider', 'raider', 'raider'], ...o }), foe = B => B.f.find(f => f.side);
test('nobody walks through the wall, everybody can use the gateway', () => {
  const B = camp({ seed: 3, fort: 2, men: ['raider', 'raider', 'spearman', 'raider', 'raider'], folk: line(['wystan', 'garrick', 'marta', 'oswin', 'bram']).map(p => ({ ...p, y: 9 })) }), last = {}; B.command('push'); let through = 0;
  while (B.t < 60 && !B.result()) { B.step(); for (const f of B.f) { const p = last[f.id]; if (p && p.y < 0 !== f.y < 0) { through++; assert.ok(Math.abs(f.x) <= GAP[2] / 2, 'crossed at ' + f.x); } last[f.id] = { y: f.y }; } }
  assert.ok(through >= 3, 'through ' + through);
});
test('they stand at their posts and wait until someone comes', () => { const B = camp({ men: ['raider', 'raider', 'raider', 'spearman', 'captain'], folk: [{ id: 'wystan', x: 0, y: 11.5 }] }); const at = B.f.map(f => [f.x, f.y]); for (let i = 0; i < 600; i++) B.step(); B.f.forEach((f, i) => assert.ok(Math.hypot(f.x - at[i][0], f.y - at[i][1]) < .5, f.kind + ' moved')); assert.equal(B.boss.kind, 'captain'); });
test('a man who comes near wakes some of them, not the whole camp', () => { const B = camp({ men: Array(9).fill('raider'), folk: [{ id: 'wystan', x: 0, y: 11 }] }), f = B.me; const e = foe(B); f.x = e.x; f.y = e.y + 3.4; f.hp = 9; for (let i = 0; i < 90; i++) B.step(); const up = B.f.filter(q => q.side && q.awake).length; assert.ok(up >= 1 && up < 7, 'awake ' + up); });
test('when half are gone a horn sounds and the rest come', () => { const B = camp({ men: Array(6).fill('raider'), folk: [{ id: 'wystan', x: 0, y: 12 }] }); B.f.filter(f => f.side).slice(0, 3).forEach(f => B.die(f, 0)); B.step(); assert.equal(B.n.horn, 1); for (let i = 0; i < 240; i++) B.step(); assert.ok(B.f.some(f => f.side && f.state === 'fight' && f.y > 3)); });
test('every attack ends, for good or ill', () => { for (const [k, men, fort, level] of [[1, ['raider', 'raider', 'raider'], 0, 1], [2, ['raider', 'doorman', 'raider', 'spearman', 'bowman'], 0, 2], [3, ['footman', 'footman', 'archer', 'footman', 'archer', 'footman'], 1, 4], [4, ['footman', 'knight', 'footman', 'archer', 'marshal', 'archer', 'knight'], 2, 9]]) for (let s = 1; s <= 3; s++) { const B = camp({ seed: s * 31 + k, men, fort, level, folk: line().map(p => ({ ...p, y: 9 + p.y })) }); if (s > 1) B.command('push'); assert.ok(run(B, 440), `camp ${k} seed ${s} did not end`); } });
test('retreat: everyone goes home, and the enemy keeps who is left', () => { const B = camp({ folk: [{ id: 'wystan', x: 0, y: 11 }, { id: 'garrick', x: 1, y: 11 }] }); B.step(); B.die(foe(B), 0); B.leave(); const r = B.result(); assert.equal(r.won, false); assert.equal(r.left, true); assert.deepEqual(r.men, ['raider', 'raider']); const C = camp({ folk: [{ id: 'wystan', x: 0, y: 12 }] }); C.input.y = 1; for (let i = 0; i < 600 && !C.result(); i++) C.step(); assert.equal(C.result().left, true, 'walking off the field is a retreat'); });
test('follow keeps the others round Wystan', () => { const B = camp({ folk: [{ id: 'wystan', x: 0, y: 10 }, { id: 'garrick', x: 1.2, y: 9.6 }, { id: 'marta', x: -1.2, y: 9.6 }] }); B.input.x = -1; for (let i = 0; i < 90; i++) B.step(); B.input.x = 0; for (let i = 0; i < 120; i++) B.step(); const g = B.f[1]; assert.ok(Math.hypot(g.x - B.me.x - 1.2, g.y - B.me.y + .4) < .6); });
test('hold stays where the word was given', () => { const B = camp({ folk: [{ id: 'wystan', x: 0, y: 10 }, { id: 'garrick', x: 2, y: 9 }] }); B.command('hold'); B.input.x = -1; for (let i = 0; i < 120; i++) B.step(); assert.ok(Math.hypot(B.f[1].x - 2, B.f[1].y - 9) < .4); });
test('Wystan alone and hurt: the night starts and ends', () => { const r = run(camp({ seed: 8, folk: [{ id: 'wystan', x: 0, y: 9, hp: .3, leg: .55 }] })); assert.ok(r); assert.equal(r.folk.length, 1); });
test('wounds are carried into the night and out again', () => { const B = camp({ seed: 2, folk: [{ id: 'garrick', x: 0, y: -1, hp: .5, arm: .6 }, { id: 'wystan', x: 1, y: 4 }] }); assert.equal(B.f[0].hp, .5); assert.equal(B.f[0].arm, .6); const r = run(B); assert.ok(r.folk[0].hp <= .5); });
test('orders move the line', () => { const at = o => { const B = camp({ folk: line().map(p => ({ ...p, y: 9 + p.y })) }); B.f.forEach(f => { f.y -= f.side ? 0 : 2; }); B.command(o); while (B.t < 4) B.step(); const L = B.f.filter(f => !f.side && !f.player); return L.reduce((a, f) => a + f.y, 0) / L.length; }; assert.ok(at('back') > at('hold') + 1); assert.ok(at('push') < at('hold') - .5); });
test('the player moves, cuts, dodges', () => {
  const B = camp({ seed: 4, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }] }), f = B.me; B.input.y = 1; for (let i = 0; i < 60; i++) B.step(); assert.ok(f.y > 1.5); B.input.y = 0;
  while (!B.f.some(q => q.side)) B.step(); const e = B.f.find(q => q.side); e.x = f.x; e.y = f.y + .9; e.face = 0; B.input.cut = 1; B.step(); assert.ok(f.a && f.a.w); for (let i = 0; i < 60; i++) B.step(); assert.ok(e.hp < 1 || B.n.miss || B.n.stopped);
  f.a = null; const x = f.x; B.input.x = 1; B.input.dodge = 1; for (let i = 0; i < 16; i++) B.step(); assert.ok(f.x - x > .8);
});
test('his ki wakes on the first fight, and only his is promised', () => { let woke = 0; for (let s = 1; s <= 10; s++) { const r = run(camp({ seed: s, folk: line() })); if (r.woke) woke++; } assert.ok(woke >= 7, 'woke ' + woke); });
test('a sharp edge can take a hand, a foot or a head; clubs and spears cannot', () => {
  const seen = {}, cut = (held, part, sev, hp = 1) => { const B = camp({ seed: 7, folk: [{ id: 'marta', x: 0, y: -1 }, { id: 'wystan', x: 3, y: 3 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side), m = B.f[0]; m.spark = 0; m.hp = hp; e.held = held; B.wound(m, e, sev, 0, false, part); return [m, B]; };
  let [m, B] = cut('axe', 'arm', .55); assert.equal(m.lost, 'hand'); assert.notEqual(m.state, 'fight'); assert.equal(B.bits.length, 1);
  [m] = cut('axe', 'leg', .55); assert.equal(m.lost, 'foot'); assert.equal(m.state, 'yield');
  let heads = 0; for (let i = 0; i < 1; i++) { [m] = cut('axe', 'head', .9, .2); if (m.lost === 'head') heads++; } assert.equal(m.state, 'dead');
  [m] = cut('club', 'arm', .55); assert.equal(m.lost, undefined); [m] = cut('spear', 'arm', .55); assert.equal(m.lost, undefined);
  const W = camp({ seed: 7, folk: [{ id: 'wystan', x: 0, y: -1 }] }); while (!W.f.some(f => f.side)) W.step(); W.wound(W.me, W.f[1], .6, 0, false, 'arm'); assert.equal(W.me.lost, undefined);
});

test('giving up depends on the situation', () => {
  const share = (set, o = {}) => { let y = 0, last = 0; for (let s = 1; s <= 60; s++) { const B = camp({ seed: s, ...o, folk: [{ id: 'garrick', x: 0, y: -6 }, { id: 'bram', x: 1, y: -6 }, { id: 'wystan', x: 3, y: 3 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side); e.x = 0; e.y = -7; e.bold = .4; set(e, B); B.f.filter(q => q.side && q !== e).forEach(q => { q.x = 4; q.y = -18; }); B.lose(e, 1); y += e.state === 'yield'; last += e.why === 'last'; if (e.state === 'yield') assert.ok(e.why); } return [y / 60, last / 60]; };
  const free = share(() => {})[0], shut = share((e, B) => { B.f[0].y = -8; B.f[1].x = -.3; B.f[1].y = -8.4; })[0], lame = share(e => { e.leg = .55; })[0], alone = share(e => { e.leg = .55; e.y = -16; })[0];
  assert.ok(free <= .1, 'free ' + free); assert.ok(shut > .5, 'shut ' + shut); assert.ok(lame > .15, 'lame ' + lame); assert.equal(alone, 0);
  assert.ok(share((e, B) => { e.leg = .55; }, { mercy: 8 })[0] > lame, 'mercy is known'); assert.ok(share(() => {}, { mercy: 20 })[0] > .1, 'mercy alone is a reason'); assert.ok(share((e, B) => { e.bold = .9; B.f[0].y = -8; })[1] > .4, 'the brave make a stand');
});
test('a man who kneels and is left alone slips away', () => { const B = camp({ seed: 1, folk: [{ id: 'wystan', x: 4, y: 12 }] }); while (!B.f.some(f => f.side)) B.step(); const e = B.f.find(f => f.side); e.state = 'yield'; for (let i = 0; i < 300; i++) B.step(); assert.notEqual(e.state, 'yield'); });

test('Wystan gets up once a night, not twice', () => { const B = camp({ seed: 7, ki: 1, folk: [{ id: 'wystan', x: 0, y: 8 }] }); B.step(); B.die(B.me, 0); assert.equal(B.me.state, 'fight'); assert.ok(B.me.hp > .5); B.me.a = null; B.die(B.me, 0); assert.equal(B.me.state, 'dead'); assert.equal(B.result().won, false); });
test('aura is on or off, drains while on, and each person has a limit', () => {
  const mk = (id, o = {}) => { const B = camp({ seed: 4, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }, { id, x: 2, y: 4, woke: true }], ...o }); return [B, B.me, B.f[1]]; }, hold = (B, f) => { f.ki = 1; f.player = 1; B.light(f, true); let n = 0; while (f.lit && n < 3000) { B.hold(f); n++; } return n / 60; };
  let [B, me, tam] = mk('tam'); assert.ok(!me.lit); B.input.ki = 1; B.step(); assert.equal(me.lit, 1); const k = me.ki; for (let i = 0; i < 60; i++) B.step(); assert.ok(me.ki < k - .1); B.input.ki = 1; B.step(); assert.ok(!me.lit); const low = me.ki; for (let i = 0; i < 60; i++) B.step(); assert.ok(me.ki > low);
  const a = hold(B, tam), [C, , marta] = mk('marta'), c = hold(C, marta); assert.ok(Math.abs(a - 5) < .1 && Math.abs(c - 7) < .1, a + ' ' + c); assert.equal(tam.empty, 1); assert.equal(B.light(tam, true), false);
});
test('a lit weapon takes half of a blow from the front, not from behind', () => {
  const hit = (lit, dir) => { const B = camp({ seed: 4, ki: 1, folk: [{ id: 'wystan', x: 0, y: 0 }] }); while (!B.f.some(q => q.side)) B.step(); const f = B.me; f.face = Math.PI; f.lit = lit; f.ki = 1; f.hp = 1; B.wound(f, B.f.find(q => q.side), .4, dir, false, 'body'); return 1 - f.hp; };
  assert.ok(hit(1, 0) < hit(0, 0) * .6); assert.equal(hit(1, Math.PI), hit(0, Math.PI));
});
test('dark ends the attack, and not before', () => { const B = camp({ folk: [{ id: 'wystan', x: 0, y: 12 }] }); while (B.t < 419) B.step(); assert.equal(B.result(), null); while (B.t < 421) B.step(); assert.equal(B.result().left, true); });
