// Run: node --test game/lesson.test.js
const test = require('node:test'), assert = require('node:assert'), E = require('./engine.js'), L = require('./lesson.js');
L.LESSONS.forEach((lesson, n) => test('tutorial ' + (n + 1) + ' can be played step by step and ends in a win', () => {
  const s = L.board(n); let card = -1, id = 0;
  lesson.steps.forEach((st, i) => {
    const at = `step ${i + 1}: ${st.say}`, u = s.units.find(x => x.id === id); assert.ok(!s.over, at);
    if ('card' in st) { assert.ok(E.CREATURES[s.P[0].hand[st.card]].cost <= s.P[0].keys, at); card = st.card; }
    if ('hole' in st) assert.ok(E.summon(s, card, st.hole), at);
    if ('unit' in st) { const x = E.unitAt(s, L.spot(s, st.unit)); assert.ok(x && x.p === 0, at); id = x.id; }
    if ('go' in st) assert.ok(E.stops(E.reach(s, u)).includes(st.go) && E.move(s, id, st.go), at);
    if ('hit' in st) { if (!E.targets(s, u).includes(st.hit)) { const from = E.stops(E.reach(s, u)).find(t => E.targets(s, u, t).includes(st.hit)); assert.ok(from !== undefined && E.left(u) > 1, at); E.move(s, id, from); } assert.ok(E.attack(s, id, st.hit), at); }
    if (process.env.SHOW) console.log(at, '| shard', s.P[1].heart, 'keys', s.P[0].keys, s.units.map(x => x.k + x.p + ':' + x.hp + '@' + x.at % 11 + ',' + (x.at / 11 | 0)).join(' '), JSON.stringify(s.over));
    if ('end' in st) { E.endTurn(s); if (!s.over) L.reply(n, s); if (process.env.SHOW) console.log('  after rival: shard', s.P[1].heart, 'keys', s.P[0].keys, s.units.map(x => x.k + x.p + ':' + x.hp).join(' '), JSON.stringify(s.over)); }
  });
  assert.equal(s.over && s.over.win, 0);
}));
