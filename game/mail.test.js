// Run: node --test game/mail.test.js
const test = require('node:test'), assert = require('node:assert'), E = require('./engine.js'), Mail = require('./mail.js');
test('real battles pass the check and strange letters do not', () => {
  for (let g = 0; g < 30; g++) {
    const team = () => E.CARDS.slice().sort(() => Math.random() - 0.5).slice(0, 8), s = E.create({ map: Mail.map('x' + g), players: [0, 1].map(() => ({ name: 'Zed <b>', team: team(), lv: {} })) }); let evs = [];
    while (!s.over && s.turn < 80) { const e = E.act(s, E.think(s, 0)); evs.push(...e); const back = Mail.board(Mail.pack(s)); assert.ok(back, Mail.pack(s)); if (e.some(x => x.t === 'turn')) { assert.ok(Mail.moves(JSON.stringify(evs)), JSON.stringify(evs)); evs = []; } }
  }
  const good = JSON.parse(Mail.pack(E.create({ players: [0, 1].map(() => ({ name: '', team: E.CARDS.slice(0, 8) })) }))), bad = f => { const s = JSON.parse(JSON.stringify(good)); f(s); return Mail.board(JSON.stringify(s)); };
  assert.ok(bad(() => {})); for (const f of [s => (s.map = 'constructor'), s => (s.P[0].hand[0] = '<img src=x>'), s => (s.P[0].face = 'nobody'), s => (s.P[1].name = '<b>hi</b>'), s => (s.units = [{ id: 1, k: 'sock', p: 5, at: 3, hp: 1, atk: 1 }]), s => (s.over = { win: 7 }), s => (s.cur = '0')]) assert.equal(bad(f), null);
  assert.equal(Mail.board('{"__proto__":{"a":1}}'), null); assert.equal(Mail.board('nope'), null); assert.equal(Mail.moves('[{"t":"summon","u":{"k":"<svg>"}}]'), null);
});
