// The three tutorials: small set pieces where every step names the one thing to do next. Hexes are [column, row].
(function (root) {
  'use strict';
  const E = root.Engine || require('./engine.js'), hex = (c, r) => r * E.W + c;
  // Steps: next (just read), card (hand place), hole, unit, go, hit (a hex), skill (the Skill button), end (End turn).
  const LESSONS = [
    { title: 'Summon and fight', map: 'pillow', heart: 350, keys: 2, hand: ['sock', 'crumb', 'moth'], units: [['molar', 1, 5, 1, { hp: 300, max: 300, atk: 70 }]], rival: [{ go: [5, 1, 5, 2], hit: [4, 3] }],
      steps: [
        { say: 'This is the enemy\u2019s dream shard. Break it and you win.', next: hex(8, 3) },
        { say: 'Tap Odd Sock to summon it. The number is its price in puzzle pieces.', card: 0 },
        { say: 'Tap the glowing mouse hole. Odd Sock climbs out of it.', hole: hex(1, 1) },
        { say: 'Now tap Odd Sock to pick it.', unit: hex(1, 1) },
        { say: 'Tap the blue hex to walk there. Every creature has 2 actions a turn.', go: hex(3, 2) },
        { say: 'Use the second action to stop on the puzzle gap. It hurts the enemy shard and brings you extra pieces.', go: hex(4, 3) },
        { say: 'Both actions are used. Tap End turn.', end: 1 },
        { say: 'An enemy came close! Tap Odd Sock.', unit: hex(4, 3) },
        { say: 'Tap the red enemy to attack it.', hit: hex(5, 2) },
        { say: 'Hit it once more with the second action.', hit: hex(5, 2) },
        { say: 'Beaten! Tap End turn.', end: 1 },
        { say: 'The way is free. Tap Odd Sock.', unit: hex(4, 3) },
        { say: 'Tap the red shard. Odd Sock walks up to it and strikes.', hit: hex(8, 3) }
      ] },
    { title: 'Range and skills', map: 'edge', heart: 3000, keys: 5, hand: ['kite'], units: [['peeper', 0, 3, 3], ['hoover', 0, 5, 5], ['sock', 1, 6, 3, { hp: 180 }], ['crumb', 1, 6, 5], ['molar', 1, 3, 1, { hp: 460, max: 460, atk: 60 }]], rival: [{}],
      steps: [
        { say: 'Peeper has Range 3: it hits enemies 3 hexes away. Tap Peeper.', unit: hex(3, 3) },
        { say: 'Tap the enemy. It can\u2019t hit back from there.', hit: hex(6, 3) },
        { say: 'Hoovermaw pushes what it hits. Tap Hoovermaw.', unit: hex(5, 5) },
        { say: 'There is an abyss behind this enemy. Push it in!', hit: hex(6, 5) },
        { say: 'Gone for good, whatever its health. Now tap Kite Wyrm to summon it.', card: 0 },
        { say: 'Tap the glowing mouse hole.', hole: hex(0, 0) },
        { say: 'Kite Wyrm has a strong skill. Tap it.', unit: hex(0, 0) },
        { say: 'Here you choose between Attack and Skill. Tap Skill.', skill: 1 },
        { say: 'Tap the enemy to breathe fire. The hex under it burns too.', hit: hex(3, 1) },
        { say: 'The skill rests now. The number over Kite Wyrm counts the turns. Tap End turn.', end: 1 },
        { say: 'While the skill rests, a normal attack still works. Tap Kite Wyrm.', unit: 'kite' },
        { say: 'Finish the last enemy. A rival with no creatures left loses!', hit: hex(3, 1) }
      ] },
    { title: 'Gaps and lava', map: 'hearth', heart: 500, keys: 1, hand: ['moth', 'crumb'], units: [['sock', 0, 3, 3], ['brolly', 0, 3, 2], ['molar', 1, 7, 1, { atk: 60 }]], locks: [[7, 1, 1]], rival: [{}],
      steps: [
        { say: 'Lava burns whoever stops on it or starts a turn there: 100 damage. Walk around it.', next: hex(4, 1) },
        { say: 'The enemy holds one puzzle gap. Take one too. Tap Odd Sock.', unit: hex(3, 3) },
        { say: 'Stop on the gap.', go: hex(4, 3) },
        { say: 'Now it is 1 against 1, so no shard is hurt. Take the lead! Tap Brolly.', unit: hex(3, 2) },
        { say: 'Brolly flies over lava and furniture. Land on the second gap.', go: hex(5, 3) },
        { say: 'You lead 2 to 1, and the enemy shard is hurt. It is hurt again every turn while you lead. Tap End turn.', end: 1 },
        { say: 'Every gap also brings an extra puzzle piece each turn. Summon Mothilda.', card: 0 },
        { say: 'Tap the glowing mouse hole.', hole: hex(0, 0) },
        { say: 'Tap Mothilda.', unit: hex(0, 0) },
        { say: 'Fly to the third gap for an even bigger lead.', go: hex(2, 1) },
        { say: 'Tap End turn and watch the shard. Your lead breaks it.', end: 1 }
      ] }
  ];
  function board(n) {
    const L = LESSONS[n], s = E.create({ map: L.map, rnd: () => 0.5, players: [0, 1].map(() => ({ name: '', face: 'sock', team: E.CARDS.slice(0, 8) })) });
    Object.assign(s.P[0], { hand: L.hand.slice(), deck: [], keys: L.keys }); Object.assign(s.P[1], { hand: n === 1 ? [] : ['bed'], deck: [], keys: 0, reserve: n === 1 ? 0 : 20, heart: L.heart });
    for (const [k, p, c, r, x] of L.units) { const st = E.stat(k, 1); s.units.push({ id: s.nid++, k, p, at: hex(c, r), hp: st.hp, max: st.hp, atk: st.atk, lv: 1, moved: false, acted: false, fresh: false, frozen: 0, poison: 0, ...x }); }
    for (const [c, r, p] of L.locks || []) s.locks[hex(c, r)] = p; return s;
  }
  // The rival plays by the book too: one step, one hit, then the turn is over.
  function reply(n, s) { const m = LESSONS[n].rival[s.turn - 1] || {}, ev = []; if (m.go) { const u = E.unitAt(s, hex(m.go[0], m.go[1])); if (u) { ev.push(...E.move(s, u.id, hex(m.go[2], m.go[3])) || []); ev.push(...E.attack(s, u.id, hex(...m.hit)) || []); } } return s.over ? ev : ev.concat(E.endTurn(s)); }
  const spot = (s, t) => { if (typeof t !== 'string') return t; const u = s.units.find(x => x.k === t && !x.p); return u ? u.at : -1; };
  const api = { LESSONS, board, reply, spot }; if (typeof module !== 'undefined') module.exports = api; else root.Lesson = api;
})(typeof window === 'undefined' ? globalThis : window);
