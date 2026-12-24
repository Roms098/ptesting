const { test } = require('node:test'), assert = require('node:assert/strict'), R = require('./rules.js'), E = require('./engine.js');
const no = (f, code) => assert.throws(f, e => e.authorCode === code);

test('the server tables match rules.js (if not: node rules.js)', () => { for (const [k, v] of Object.entries(R.tables())) assert.deepEqual(require(`./logic/config/${k}.json`), JSON.parse(JSON.stringify(v)), k); });
test('every creature has one rarity and every pack adds up to 100%', () => {
  assert.deepEqual(Object.values(R.RARE).flat().sort(), E.CARDS.slice().sort()); for (const p of R.PACKS) assert.equal(p.odds.reduce((a, b) => a + b), 100);
});
test('level up pays once and needs the candy', () => {
  const me = R.fresh(); me.candy = 100; R.levelUp(me, 'sock', 2); R.levelUp(me, 'sock', 2); assert.deepEqual([me.candy, me.lv.sock], [40, 2]);
  no(() => R.levelUp(me, 'sock', 3), 'too_poor'); no(() => R.levelUp(me, 'sock', 9), 'bad_level'); no(() => R.levelUp(me, 'ted', 2), 'not_owned');
});
test('a pack takes the price, adds the cards and ends on a rare when it says so', () => {
  for (let i = 0; i < 300; i++) { const me = R.fresh(); me.candy = 480; const got = R.buyPack(me, 2); assert.equal(me.candy, 0); assert.equal(got.length, 4); assert.ok(!R.RARE.common.includes(got[3].k) && !R.RARE.uncommon.includes(got[3].k)); for (const c of got) assert.ok(me.own.includes(c.k)); }
  no(() => R.buyPack(R.fresh(), 0), 'too_poor');
});
test('a match pays the first win, the rematch and the loss, and hands over the gift', () => {
  const me = R.fresh(); assert.deepEqual(R.finish(me, 0, true), { gain: 70, first: true, gift: null }); assert.deepEqual(R.finish(me, 0, true), { gain: 35, first: false, gift: null });
  assert.deepEqual(R.finish(me, 1, false), { gain: 15, first: false, gift: null }); assert.deepEqual(R.finish(me, 1, true), { gain: 90, first: true, gift: 'hoover' });
  me.own.push('needle'); me.won = 3; assert.deepEqual(R.finish(me, 3, true), { gain: 230, first: true, gift: null });
});
test('a team is eight different creatures you own', () => { const me = R.fresh(); no(() => R.setTeam(me, Array(8).fill('sock')), 'bad_team'); no(() => R.setTeam(me, ['ted', ...R.START.slice(1, 8)]), 'bad_team'); R.setTeam(me, R.START.slice(1)); assert.equal(me.team.length, 8); });

test('missions: count, pay one pack, start over next day; points stop at the daily cap', () => {
  const R = require('./rules.js'), me = R.fresh(); assert.throws(() => R.claim(me, 0));
  for (let i = 0; i < 3; i++) R.finish(me, 0, i === 0); assert.equal(me.points, 14); assert.equal(R.progress(me, 0), 3);
  assert.equal(R.claim(me, 0).length, 1); assert.throws(() => R.claim(me, 0)); assert.equal(R.claim(me, 3).length, 1);
  R.today(me, Date.now() + 864e5); assert.deepEqual([me.q.fights, me.q.total, me.q.got], [0, 1, [3]]);
  const b = R.fresh(); for (let i = 0; i < 30; i++) R.finish(b, 0, false); assert.equal(b.points, 40);
});
