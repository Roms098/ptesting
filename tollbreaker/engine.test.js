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
  assert.ok(did(run(s, 3, { voice: true }), 'voice')); run(s, T.VOICE); assert.equal(s.p.voice, 0); assert.ok(s.p.mute > 0);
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
