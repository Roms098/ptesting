// Everything that decides progress: prices, odds, rewards, and what each action does to a save.
// Builda's server applies the same rules (logic/src/lib.rs) from tables written by `node rules.js`.
(function (root) {
  'use strict';
  const START = ['ticktock', 'sock', 'crumb', 'brolly', 'peeper', 'prickle', 'waxy', 'molar', 'jack'];
  const RARE = { common: ['ticktock', 'sock', 'crumb', 'brolly', 'molar', 'moth', 'knit', 'web', 'rat', 'sprout', 'dust', 'fish', 'fetch'], uncommon: ['peeper', 'prickle', 'waxy', 'jack', 'pins', 'ringer', 'sheet', 'doll', 'kettle', 'coat', 'hop', 'tut', 'nag'], rare: ['hoover', 'needle', 'chill', 'plug', 'snip', 'nell', 'manor', 'cuckoo', 'toast', 'bin', 'tv', 'hat', 'snow', 'grub', 'rider', 'tome'], 'ultra rare': ['tub', 'ted', 'bed', 'piano', 'washer', 'sheep', 'closet'] };
  const ODDS = Object.keys(RARE), CARDS = Object.values(RARE);
  // Percent per rarity. sure: the last card is always rare or better.
  const PACKS = [{ price: 90, n: 1, odds: [70, 25, 5, 0] }, { price: 240, n: 3, odds: [60, 28, 10, 2] }, { price: 480, n: 4, odds: [40, 35, 18, 7], sure: true }];
  const GIFTS = [null, 'hoover', null, 'needle', 'chill', 'tub', null, 'ted', null]; // creature each rival hands over, first win only
  // minMs: no real match ends faster, so the server refuses a result that arrives sooner.
  const NUM = { candy: 60, team: 8, maxLv: 10, lvBase: 30, lvStep: 30, full: 60, dupGift: 100, first: 70, firstStep: 20, again: 35, againStep: 5, lose: 15, minMs: 20000, duelWin: 50, duelLose: 10, duelCap: 10, ptWin: 10, ptStep: 2, ptLose: 2, ptDuel: 30, ptDuelLose: 5, ptCap: 20 };
  // stat: what counts. fights, wins and duels (online wins) start over every day; total and won (rivals beaten) never do.
  const MISSIONS = [
    { text: 'Fight 3 battles', stat: 'fights', need: 3, pack: 0, daily: true }, { text: 'Win 2 battles', stat: 'wins', need: 2, pack: 0, daily: true }, { text: 'Win an online battle', stat: 'duels', need: 1, pack: 1, daily: true },
    { text: 'Beat Nibs', stat: 'won', need: 1, pack: 0, daily: false }, { text: 'Win 10 battles', stat: 'total', need: 10, pack: 1, daily: false }, { text: 'Beat Count Drizzle', stat: 'won', need: 6, pack: 1, daily: false }, { text: 'Beat the Bedtime King', stat: 'won', need: 9, pack: 2, daily: false }
  ];
  const price = lv => NUM.lvBase + NUM.lvStep * lv;

  // The save: own = creatures in the album, lv = their levels (missing means 1), won = rivals beaten.
  const fresh = () => ({ v: 1, candy: NUM.candy, won: 0, team: START.slice(0, NUM.team), own: START.slice(), lv: {}, points: 0, q: { day: 0, fights: 0, wins: 0, duels: 0, total: 0, got: [] } });
  const no = code => { throw Object.assign(new Error(code), { code: 'rejected', authorCode: code }); };
  const levelUp = (me, k, to) => {
    const lv = me.lv[k] || 1; if (!me.own.includes(k)) no('not_owned'); if (lv >= to) return; // already done
    if (to !== lv + 1 || to > NUM.maxLv) no('bad_level'); if (me.candy < price(lv)) no('too_poor');
    me.candy -= price(lv); me.lv[k] = to;
  };
  const setTeam = (me, team) => { if (team.length !== NUM.team || new Set(team).size !== NUM.team || !team.every(k => me.own.includes(k))) no('bad_team'); me.team = team.slice(); };
  function pull(p, last, rnd) {
    const o = last && p.sure ? [0, 0, p.odds[2], p.odds[3]] : p.odds; let r = Math.floor(rnd() * o.reduce((a, b) => a + b)), i = 0; while (r >= o[i]) r -= o[i++];
    return CARDS[i][Math.floor(rnd() * CARDS[i].length)];
  }
  // Each card: from 0 = new, from === to = already at the top level and paid out in candy.
  function buyPack(me, i, rnd = Math.random) {
    const p = PACKS[i]; if (!p) no('bad_pack'); if (me.candy < p.price) no('too_poor'); me.candy -= p.price; return deal(me, p, rnd);
  }
  function deal(me, p, rnd) {
    return Array.from({ length: p.n }, (_, j) => {
      const k = pull(p, j === p.n - 1, rnd), from = me.own.includes(k) ? me.lv[k] || 1 : 0, to = Math.min(from + 1, NUM.maxLv);
      if (!from) me.own.push(k); else if (from === to) me.candy += NUM.full; else me.lv[k] = to;
      return { k, from, to };
    });
  }
  // A new day clears the daily counts and the daily rewards taken (got lists mission numbers).
  function today(me, now = Date.now()) { const day = Math.floor(now / 864e5), q = me.q; if (q.day !== day) Object.assign(q, { day, fights: 0, wins: 0, duels: 0, got: q.got.filter(i => !MISSIONS[i].daily) }); return q; }
  // Ranking points only ever go up. The first ptCap battles a day count.
  function tally(me, win, points) { const q = today(me); if (q.fights++ < NUM.ptCap) me.points += points; if (win) { q.wins++; q.total++; } }
  const progress = (me, i) => { const m = MISSIONS[i]; return Math.min(m.need, m.stat === 'won' ? me.won : me.q[m.stat]); };
  function claim(me, i, rnd = Math.random) {
    const m = MISSIONS[i]; if (!m) no('bad_mission'); const q = today(me); if (q.got.includes(i)) no('claimed'); if (progress(me, i) < m.need) no('not_done');
    q.got.push(i); return deal(me, PACKS[m.pack], rnd);
  }
  function finish(me, n, win) {
    tally(me, win, win ? NUM.ptWin + n * NUM.ptStep : NUM.ptLose);
    const first = win && n === me.won, gift = first && GIFTS[n] || null, isNew = !!gift && !me.own.includes(gift);
    const gain = (win ? (first ? NUM.first + n * NUM.firstStep : NUM.again + n * NUM.againStep) : NUM.lose) + (gift && !isNew ? NUM.dupGift : 0);
    me.candy += gain; if (first) me.won++; if (isNew) me.own.push(gift);
    return { gain, first, gift: isNew ? gift : null };
  }
  const rows = l => Object.fromEntries(l.map((v, i) => [i, v]));
  const tables = () => ({ num: { all: { ...NUM, start: START } }, packs: rows(PACKS.map(p => ({ sure: false, ...p }))), missions: rows(MISSIONS), rivals: rows(GIFTS.map(gift => ({ gift }))), cards: rows(CARDS) });

  const api = { MISSIONS, today, progress, claim, START, RARE, ODDS, PACKS, GIFTS, NUM, price, fresh, levelUp, setTeam, buyPack, finish, tables };
  if (typeof module !== 'undefined') {
    module.exports = api;
    if (require.main === module) { const fs = require('fs'), dir = __dirname + '/logic/config/', t = tables(); fs.mkdirSync(dir, { recursive: true }); for (const k in t) fs.writeFileSync(dir + k + '.json', JSON.stringify(t[k], null, 2) + '\n'); }
  } else root.Rules = api;
})(this);
