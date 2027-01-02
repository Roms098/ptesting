const test = require('node:test'), assert = require('node:assert');
const T = require('./engine.js');
const run = (s, n, inp = {}) => { const ev = []; for (let i = 0; i < n; i++) { T.step(s, typeof inp === 'function' ? inp(i) : inp); ev.push(...s.events); } return ev; };
const close = () => { const s = T.create(); s.p.x = 1070; return s; };
const did = (ev, m) => ev.some(e => e.e === 'did' && e.m === m);

test('holding light plays the five-hit flurry and launches', () => {
  const s = close(), ev = run(s, 90, i => ({ light: i < 60 }));
  assert.ok(did(ev, 'flurry')); assert.ok(ev.filter(e => e.e === 'hit').length >= 5);
});
test('smash, vanish, smash again', () => {
  const s = close(); let ev = [];
  for (let i = 0; i < 60 && !did(ev, 'smash'); i++) ev.push(...run(s, 1, { heavy: i === 0 }));
  ev = run(s, 14, i => ({ dash: i > 10 })); assert.ok(did(ev, 'vanish'));
  assert.ok(s.p.x > s.d.x && s.p.dir === -1, 'behind the target, facing it');
  ev = run(s, 40, i => ({ heavy: i > 0 && i < 4 })); assert.ok(did(ev, 'smash')); assert.ok(s.d.vx < 0 || s.d.x < s.p.x);
});
test('vanish needs a flying target; otherwise it is a dash', () => {
  const s = T.create(), ev = run(s, 5, { dash: true }); assert.ok(!did(ev, 'vanish')); assert.ok(ev.some(e => e.e === 'dash'));
});
test('second jump press flies, and flight holds height', () => {
  const s = T.create(); run(s, 12, { jump: true }); run(s, 2); const ev = run(s, 4, { jump: true }); assert.ok(did(ev, 'fly'));
  run(s, 60); const y = s.p.y; run(s, 60); assert.equal(s.p.y, y); assert.ok(!s.p.ground);
});
test('tap fires a bolt, hold fires a beam, both hurt', () => {
  let s = T.create(), ev = run(s, 60, i => ({ blast: i < 4 })); assert.ok(did(ev, 'bolt')); assert.ok(s.d.hp < 600);
  s = T.create(); ev = run(s, 200, i => ({ blast: i < 80 })); assert.ok(did(ev, 'beam')); assert.ok(s.d.hp < 500); assert.equal(s.beam, null); assert.equal(s.p.act, null);
});
test('pressing on the beat gains four times the Resonance', () => {
  const at = off => { const s = close(); run(s, 29 + off); run(s, 12, i => ({ light: i === 0 })); return s.p.res; };
  assert.equal(at(0), 12); assert.equal(at(15), 3);
});
test('brace fills the meter; Second Voice lasts 12 s, then 4 s without blasts', () => {
  const s = T.create(); run(s, 240, { brace: true }); assert.equal(s.p.res, 100); run(s, 5);
  assert.ok(did(run(s, 3, { voice: true }), 'voice')); run(s, T.VOICE + T.CINE); assert.equal(s.p.voice, 0); assert.ok(s.p.mute > 0);
  run(s, 10); assert.ok(!did(run(s, 20, i => ({ blast: i < 4 })), 'bolt')); run(s, T.MUTE); assert.ok(did(run(s, 20, i => ({ blast: i < 4 })), 'bolt'));
});
test('down and jump drops through a platform, not the main floor', () => {
  const s = T.create(); s.p.x = 1000; s.p.y = 470; run(s, 3); assert.ok(s.p.ground); run(s, 50, i => ({ down: true, jump: i < 3 })); assert.equal(s.p.y, 760);
  run(s, 30); run(s, 70, i => ({ down: true, jump: i < 3 })); assert.equal(s.p.y, 760);
});
test('sparring dummy hits, and bracing softens it', () => {
  for (const [brace, hp] of [[false, 552], [true, 588]]) { const s = close(); s.spar = true; s.d.wait = 0; const ev = []; while (!ev.some(e => e.e === 'hurt') && s.tick < 200) ev.push(...run(s, 1, { brace })); assert.equal(s.p.hp, hp); }
});
test('ten minutes of random buttons never breaks the state', () => {
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; const s = T.create(); s.spar = true; let inp = {}, stuck = 0;
  for (let i = 0; i < 36000; i++) {
    if (i % 5 === 0) { inp = {}; for (const k of ['left', 'right', 'up', 'down', 'jump', 'light', 'heavy', 'blast', 'dash', 'voice', 'brace']) inp[k] = rnd() < 0.25; }
    T.step(s, inp);
    for (const o of [s.p, s.d]) assert.ok([o.x, o.y, o.vx, o.vy, o.hp].every(Number.isFinite) && o.x >= 50 && o.x <= T.W - 50);
    stuck = s.p.act && s.p.act !== 'brace' ? stuck + 1 : 0; assert.ok(stuck < 1500);
  }
});

// --- transformation stages ---
const voiced = () => { const s = close(); s.p.res = 100; run(s, 2, i => ({ voice: i === 0 })); return s; };
const bronze = () => { const s = voiced(); run(s, T.CINE + 5); s.p.res = 100; run(s, 2, i => ({ voice: i === 0 })); run(s, T.CINE + 5); return s; };
test('transforming stops the world, then blasts the enemy away', () => {
  const s = voiced(); assert.ok(s.cine > 0); const x = s.d.x; s.d.vx = 9; run(s, 20); assert.equal(s.d.x, x);
  run(s, T.CINE); assert.equal(s.cine, 0); assert.equal(s.p.stage, 1); assert.ok(s.d.x > x + 60);
});
test('a second full meter inside Second Voice gives Bronze Voice', () => {
  const s = bronze(); assert.equal(s.p.stage, 2); assert.ok(s.p.voice > T.VOICE - 60);
});
test('hits fill the meter during Second Voice', () => { const s = voiced(); run(s, T.CINE + 60); assert.equal(s.p.res, 0); s.p.x = s.d.x - 80; s.p.y = s.d.y; run(s, 20, { light: true }); assert.ok(s.p.res > 0); });
test('Bronze Voice keeps attacking through a hit', () => {
  const s = bronze(); s.p.inv = 0; s.p.act = 'aim'; const hp = s.p.hp; T.hurt(s, 40, 8, -4, 24); assert.ok(s.p.hp < hp); assert.equal(s.p.stun, 0); assert.equal(s.p.act, 'aim');
});
test('Last Toll hits hard once and spends the form', () => {
  const s = bronze(); s.d.hp = 600; s.d.x = s.p.x + 200; s.d.y = s.p.y; s.d.stun = 0; const ev = run(s, 90, i => ({ voice: i === 0 }));
  assert.equal(ev.filter(e => e.e === 'hit').length, 1); assert.ok(s.d.hp <= 300); assert.equal(s.p.stage, 0); assert.ok(s.p.mute > 0); assert.ok(did(ev, 'toll'));
});

// --- matches ---
const match = who => { const s = T.create({ rival: who }); run(s, T.READY + 1); return s; };
test('a match waits for the round to start', () => { const s = T.create({ rival: 'sabine' }), x = s.p.x; run(s, 20, { right: true }); assert.equal(s.p.x, x); assert.equal(s.phase, 'ready'); run(s, T.READY); assert.equal(s.phase, 'fight'); });
test('every rival attacks a player who stands still, and can win the match', () => {
  for (const who of ['bell', 'sabine', 'oriel']) { const s = match(who); for (let i = 0; i < 30000 && s.phase !== 'done'; i++) T.step(s, {}); assert.equal(s.phase, 'done', who); assert.equal(s.winner, 'd', who); assert.deepEqual(s.wins, [0, 2]); }
});
test('two knockouts win the match', () => {
  const s = match('sabine'); for (let n = 0; n < 2; n++) { for (let k = 0; k < 400 && s.phase !== 'fight'; k++) run(s, 1); s.d.hp = 1; s.d.inv = 0; s.d.brace = 0; s.d.stun = 20; s.p.x = 900; s.d.x = 980; s.p.y = s.d.y = 760; s.p.act = null; s.p.stun = 0; run(s, 30, i => ({ heavy: i === 1 })); assert.equal(s.phase, 'ko'); run(s, T.KO + 1); }
  assert.equal(s.phase, 'done'); assert.equal(s.winner, 'p');
});
test('a new round restores health and places, and keeps the meter', () => { const s = match('sabine'); s.p.res = 40; s.p.hp = 5; s.d.hp = 0; run(s, 1); assert.equal(s.phase, 'ko'); run(s, T.KO); assert.equal(s.phase, 'ready'); assert.equal(s.p.hp, s.p.max); assert.equal(s.d.hp, s.d.max); assert.equal(s.p.res, 40); assert.deepEqual(s.wins, [1, 0]); });
test('when time runs out the healthier fighter takes the round', () => { const s = match('sabine'); s.time = 1; s.d.hp = 100; run(s, 1); assert.deepEqual(s.wins, [1, 0]); });
test('a rival who braces takes little damage, but a smash breaks through', () => {
  const at = k => { const s = match('sabine'); s.p.x = 900; s.d.x = 970; s.d.brace = 60; const hp = s.d.hp; for (let i = 0; i < 40 && s.d.hp === hp; i++) run(s, 1, { [k]: i === 0 }); return [hp - s.d.hp, s.d.stun]; };
  const [l, ls] = at('light'), [h, hs] = at('heavy'); assert.ok(l > 0 && l < 8); assert.equal(ls, 0); assert.ok(h >= 70); assert.ok(hs > 0);
});
test('a rival slips out of an endless combo', () => { const s = match('sabine'); s.combo = T.RIVALS.sabine.escape; s.comboT = 80; s.d.stun = 30; const ev = run(s, 2); assert.ok(ev.some(e => e.e === 'escape')); assert.ok(s.d.inv > 0); assert.equal(s.d.stun, 0); });
test('Sabine fires needles that bounce off the floor', () => { const s = match('sabine'); s.needles = [{ x: 1000, y: 700, vx: 5, vy: 12, life: 60, who: 'd' }]; s.p.x = 400; run(s, 12); assert.ok(s.needles[0].vy < 0); });
test('Oriel changes form at half health', () => { const s = match('oriel'); s.d.hp = s.d.max / 2 - 1; const ev = run(s, 3); assert.ok(ev.some(e => e.e === 'rage')); assert.ok(s.d.rage); });
test('random play against each rival stays valid and always finishes', () => {
  for (const who of ['bell', 'sabine', 'oriel']) { let r = 11; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647; const s = T.create({ rival: who }); let inp = {}, i = 0;
    for (; i < 40000 && s.phase !== 'done'; i++) { if (i % 6 === 0) { inp = {}; for (const k of ['left', 'right', 'up', 'down', 'jump', 'light', 'heavy', 'blast', 'dash', 'voice', 'brace']) inp[k] = rnd() < 0.25; } T.step(s, inp); for (const o of [s.p, s.d]) assert.ok([o.x, o.y, o.vx, o.vy, o.hp].every(Number.isFinite)); }
    assert.equal(s.phase, 'done', who); }
});
test('fighters on the ground do not stand inside each other', () => {
  const s = match('sabine'); s.d.wait = 999; s.p.x = 1000; s.d.x = 1010; s.d.think = 999; run(s, 30); assert.ok(Math.abs(s.p.x - s.d.x) >= 50);
});
test('hits deep in a combo do less damage', () => {
  const dmg = combo => { const s = match('sabine'); s.p.x = 900; s.d.x = 970; s.d.think = 99; s.combo = combo; s.comboT = 80; const hp = s.d.hp; for (let i = 0; i < 20 && s.d.hp === hp; i++) run(s, 1, { light: i === 0 }); return hp - s.d.hp; };
  assert.ok(dmg(8) < dmg(0)); assert.ok(dmg(8) > 0);
});
test('a rival’s heavy wind-up is stopped by a smash but not by a punch', () => {
  const at = k => { const s = match('oriel'); s.p.x = 900; s.d.x = 970; Object.assign(s.d, { act: 'heavy', t: 0, move: { n: 'smash', s: 60, a: 4, r: 24, d: 92, reach: 128, launch: [17, -6] } }); const hp = s.d.hp; for (let i = 0; i < 40 && s.d.hp === hp; i++) run(s, 1, { [k]: i === 0 }); return s.d.act; };
  assert.equal(at('light'), 'heavy'); assert.equal(at('heavy'), null);
});

// --- third form ---
const giant = () => { const s = bronze(); s.p.res = 100; run(s, 2, i => ({ voice: i === 0 })); run(s, T.CINE + 5); return s; };
test('hits keep filling the meter in Bronze Voice', () => { const s = bronze(); s.d.stun = 0; s.d.vx = s.d.vy = 0; s.p.x = s.d.x - 80; s.p.y = s.d.y; run(s, 20, { light: true }); assert.ok(s.p.res > 0); });
test('a full meter in Bronze Voice gives the third form, which is shorter', () => { const s = giant(); assert.equal(s.p.stage, 3); assert.ok(s.p.voice > 0 && s.p.voice <= T.GIANT); });
test('the third form’s finisher hits harder than Last Toll', () => {
  const dmg = s => { s.d.hp = s.d.max = 5000; s.d.x = s.p.x + 200; s.d.y = s.p.y; s.d.stun = 0; run(s, 90, i => ({ voice: i === 0 })); assert.equal(s.p.stage, 0); return 5000 - s.d.hp; };
  assert.ok(dmg(giant()) > dmg(bronze()) * 1.4);
});

// --- Bram ---
test('Bram runs faster than Ondro and hits lighter', () => {
  const go = hero => { let s = T.create({ hero }); const x = s.p.x; s.d.x = 1600; run(s, 40, { right: true }); const far = s.p.x - x; s = T.create({ hero }); s.p.x = 1070; run(s, 12, i => ({ light: i === 0 })); return [far, 600 - s.d.hp]; };
  const [of, od] = go('ondro'), [bf, bd] = go('bram'); assert.ok(bf > of * 1.1); assert.ok(bd < od && bd > 0);
});
test('Bram’s tap blast fires a pair', () => { const s = T.create({ hero: 'bram' }); s.p.x = 400; run(s, 6, i => ({ blast: i < 3 })); assert.equal(s.bolts.length, 2); });

// --- beam clash ---
const clash = () => { const s = match('oriel'); s.p.x = 700; s.d.x = 1300; T.startClash(s); return s; };
test('a rival can answer a charged beam with their own', () => {
  let n = 0; for (let k = 1; k <= 20; k++) { const s = match('oriel'); s.seed = k * 99999989 % 2147483647; s.p.x = 600; s.d.x = 1400; Object.assign(s.p, { act: 'aim', aim: 60 }); s.d.act = null; s.d.think = 99; run(s, 1); if (s.clash) n++; } assert.ok(n > 4 && n < 20, String(n));
});
test('tapping fast wins the clash and hurts the rival', () => { const s = clash(), hp = s.d.hp; const ev = run(s, 260, i => ({ blast: i % 6 < 3 })); assert.ok(ev.some(e => e.e === 'clashend' && e.won)); assert.ok(s.d.hp < hp - 100); assert.equal(s.clash, null); });
test('doing nothing, or holding the button, loses the clash', () => { for (const inp of [{}, { blast: true }]) { const s = clash(), hp = s.p.hp; const ev = []; for (let i = 0; i < 260 && s.clash; i++) ev.push(...run(s, 1, inp)); assert.ok(ev.some(e => e.e === 'clashend' && !e.won)); assert.ok(s.p.hp < hp); assert.ok(s.p.stun > 0); } });
test('a clash always ends', () => { const s = clash(); run(s, T.CLASH + 5, i => ({ light: i % 14 < 5 })); assert.equal(s.clash, null); });
