const { test } = require('node:test'), assert = require('node:assert/strict'), R = require('./rules.js'), E = require('./engine.js');
const no = (f, code) => assert.throws(f, e => e.authorCode === code);

test('the server tables match rules.js (if not: node rules.js)', () => { for (const [k, v] of Object.entries(R.tables())) assert.deepEqual(require(`./logic/config/${k}.json`), JSON.parse(JSON.stringify(v)), k); });
test('every creature has one rarity and every pack adds up to 100%', () => {
  assert.deepEqual(Object.values(R.RARE).flat().sort(), E.CARDS.slice().sort()); for (const p of R.PACKS) assert.equal(p.odds.reduce((a, b) => a + b), 100);
});
test('level up pays once and needs the candy', () => {
  const me = R.fresh(); me.candy = 100; me.copies.sock = 1; R.levelUp(me, 'sock', 2); R.levelUp(me, 'sock', 2); assert.deepEqual([me.candy, me.lv.sock], [40, 2]);
  no(() => R.levelUp(me, 'sock', 3), 'too_poor'); no(() => R.levelUp(me, 'sock', 9), 'bad_level'); no(() => R.levelUp(me, 'ted', 2), 'not_owned');
  me.candy = 1000; no(() => R.levelUp(me, 'sock', 3), 'no_copies'); me.copies.sock = 3; R.levelUp(me, 'sock', 3); assert.deepEqual([me.candy, me.copies.sock], [910, 1]);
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
test('the present comes once and the daily one once a day, a pack on day seven', () => {
  const me = R.fresh(); R.welcome(me); R.welcome(me); assert.equal(me.candy, 2060);
  for (let d = 0; d < 7; d++) { me.q.login_day = -1; const got = R.daily(me); assert.equal(got.length, d === 6 ? 3 : 0); assert.deepEqual(R.daily(me), []); }
  assert.equal(me.q.logins, 7); assert.ok(me.candy >= 2060 + 560);
});
test('the first pack of each kind guarantees a good card, once', () => {
  const rarity = k => R.ODDS.findIndex(r => R.RARE[r].includes(k)); let low = 0;
  for (let i = 0; i < 300; i++) for (const [p, least] of [[1, 1], [3, 2], [2, 3]]) { const me = R.fresh(); me.candy = 1000; assert.ok(rarity(R.buyPack(me, p).at(-1).k) >= least); assert.deepEqual(me.firsts, [p]); if (rarity(R.buyPack(me, p).at(-1).k) < least) low++; }
  assert.ok(low > 100);
});
test('saves from before the first set lose only what is not in it, and keep a full team', () => {
  const s = { ...R.fresh(), own: ['moon', ...R.START, 'penny'], team: ['moon', 'penny', ...R.START.slice(0, 6)] }, m = R.inSet(s);
  assert.deepEqual(m.own, R.START); assert.equal(new Set(m.team).size, R.NUM.team); assert.ok(m.team.every(k => m.own.includes(k))); assert.deepEqual(m.team.slice(0, 6), R.START.slice(0, 6));
});
test('every creature in the set has its picture, its line and only it', () => {
  const Ink = require('./ink.js'); globalThis.window = globalThis.window || {}; require('./lore.js');
  assert.deepEqual(Object.keys(Ink.I).sort(), [...E.CARDS, 'nod', 'egg', 'whelp'].sort()); assert.deepEqual(Object.keys(window.Lore).sort(), E.CARDS.slice().sort());
});
test('the picked team is eight different creatures the player owns, a mix of prices, best levels first', () => {
  const cost = k => E.CREATURES[k].cost, me = R.fresh(); R.setTeam(me, R.bestTeam(me, cost));
  me.own = E.CARDS.slice(); me.lv = { rat: 5 }; const t = R.bestTeam(me, cost); R.setTeam(me, t);
  assert.ok(t.includes('rat')); assert.deepEqual([t.filter(k => cost(k) < 3).length, t.filter(k => cost(k) > 4).length], [2, 3]); assert.deepEqual(R.bestTeam(me, cost), t);
});

test('tutorials pay coins and only the team one gives a pack, each once', () => {
  const R = require('./rules.js'), me = R.fresh(), l = R.MISSIONS.map((m, i) => (m.stat === 'lesson' ? i : -1)).filter(i => i >= 0), had = me.candy;
  assert.equal(l.length, require('./lesson.js').LESSONS.length + 1);
  assert.deepEqual(l.map(i => R.claim(me, i).length), [0, 0, 0, 1]); assert.ok(me.candy >= had + 225); for (const i of l) assert.throws(() => R.claim(me, i));
});

test('the Christmas event counts points only while it runs, over many days, and pays each present once', () => {
  const R = require('./rules.js'), real = Date.now, l = R.MISSIONS.map((m, i) => (m.stat === 'gifts' ? i : -1)).filter(i => i >= 0).sort((a, b) => R.MISSIONS[a].need - R.MISSIONS[b].need); let now = R.NUM.eventFrom - 1; Date.now = () => now;
  assert.equal(l.length, 35); assert.equal(new Set(l.map(i => R.MISSIONS[i].need)).size, 35); assert.equal(l[34], 35, 'claimed presents are remembered by place, so the old ones never move'); assert.ok(l.every(i => R.MISSIONS[i].pack !== 2), 'no Cursed pack');
  try {
    const me = R.fresh(); R.finish(me, 0, true); assert.equal(me.q.gifts, 0); assert.throws(() => R.claim(me, l[0]));
    now = R.NUM.eventFrom; R.finish(me, 0, false); assert.equal(me.q.gifts, 10); for (let i = 0; i < 50; i++) { now += 6e7; R.finish(me, 0, true); } assert.equal(me.q.gifts, 1510);
    now = R.NUM.eventTo; R.finish(me, 0, true); assert.equal(me.q.gifts, 1510);
    assert.throws(() => R.claim(me, l[0]), /not_joined/); me.candy = 299; assert.throws(() => R.claim(me, R.JOIN), /too_poor/); me.candy = 300; assert.deepEqual(R.claim(me, R.JOIN), []); assert.equal(me.candy, 0); assert.throws(() => R.claim(me, R.JOIN), /claimed/);
    const got = l.map(i => R.claim(me, i)); assert.deepEqual(got[34], [{ k: 'gift', from: 0, to: 1, n: 0 }]); assert.ok(me.own.includes('gift') && l.every(i => R.MISSIONS[i].card !== 'bolt')); for (const i of l) assert.throws(() => R.claim(me, i));
    me.candy = R.price(1); R.levelUp(me, 'gift', 2); assert.equal(me.lv.gift, 2); assert.equal(me.candy, 0);
  } finally { Date.now = real; }
});

test('no pack holds the event card', () => {
  const R = require('./rules.js'), me = R.fresh(); for (let i = 0; i < 1500; i++) { me.candy = 999; R.buyPack(me, i % 3); } assert.ok(!me.own.includes('gift')); assert.equal(me.own.length, 53);
});
