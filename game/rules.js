// Everything that decides progress: prices, odds, rewards, and what each action does to a save.
// Builda's server applies the same rules (logic/src/lib.rs) from tables written by `node rules.js`.
(function (root) {
  'use strict';
  const START = ['ticktock', 'sock', 'crumb', 'brolly', 'peeper', 'prickle', 'waxy', 'molar', 'jack'];
  const RARE = { common: ['ticktock', 'sock', 'crumb', 'brolly', 'molar', 'moth', 'knit', 'web', 'rat', 'sprout', 'dust', 'fish', 'tin', 'gloop'], uncommon: ['peeper', 'prickle', 'waxy', 'jack', 'pins', 'ringer', 'sheet', 'doll', 'kettle', 'coat', 'fang', 'cat', 'scrap', 'slime', 'pilot', 'nag'], rare: ['hoover', 'needle', 'chill', 'plug', 'snip', 'nell', 'manor', 'cuckoo', 'toast', 'bin', 'tv', 'hat', 'snow', 'kite', 'icicle', 'rider', 'bolt', 'tense'], 'ultra rare': ['tub', 'ted', 'bed', 'piano', 'washer', 'rattle'], event: ['gift'] }; // event: only from an event, so packs have no odds for it
  const ODDS = Object.keys(RARE).slice(0, 4), CARDS = Object.values(RARE);
  // Percent per rarity. sure: the last card is always rare or better.
  // first: in the first one a player buys, the last card is at least this rarity (3 = ultra rare).
  // first: the least the last card of a player's first pack can be. The Rare pack came later and stands last here, because first draws are remembered by place; the shop shows it third.
  const PACKS = [{ price: 90, n: 1, odds: [70, 25, 5, 0], first: 0 }, { price: 240, n: 3, odds: [60, 28, 10, 2], first: 1 }, { price: 480, n: 4, odds: [40, 35, 18, 7], sure: true, first: 3 }, { price: 360, n: 3, odds: [50, 32, 14, 4], sure: true, first: 2 }];
  const GIFTS = [null, 'hoover', null, 'needle', 'chill', 'tub', null, 'ted', null]; // creature each rival hands over, first win only
  // minMs: no real match ends faster, so the server refuses a result that arrives sooner.
  const NUM = { candy: 60, welcome: 2000, daily: [50, 60, 80, 100, 120, 150], dailyPack: 1, team: 8, maxLv: 10, lvBase: 30, lvStep: 30, needStep: 1, copies: [5, 4, 3, 2], full: 60, dupGift: 100, first: 70, firstStep: 20, again: 35, againStep: 5, lose: 15, minMs: 20000, duelWin: 50, duelLose: 10, duelCap: 10, ptWin: 10, ptStep: 2, ptLose: 2, ptDuel: 30, ptDuelLose: 5, ptCap: 20, evWin: 30, evDuel: 50, evLose: 10, eventFrom: 1796032800000, eventTo: 1799409600000 };
  // stat: what counts. fights, wins and duels (online wins) start over every day; total and won (rivals beaten) never do.
  const MISSIONS = [
    { text: 'Fight 3 battles', stat: 'fights', need: 3, pack: 0, daily: true }, { text: 'Win 2 battles', stat: 'wins', need: 2, pack: 0, daily: true }, { text: 'Win an online battle', stat: 'duels', need: 1, pack: 1, daily: true },
    { text: 'Beat Nibs', stat: 'won', need: 1, pack: 0, daily: false }, { text: 'Win 10 battles', stat: 'total', need: 10, pack: 1, daily: false }, { text: 'Beat Count Drizzle', stat: 'won', need: 6, pack: 1, daily: false }, { text: 'Beat the Bedtime King', stat: 'won', need: 9, pack: 2, daily: false },
    // Tutorials run on the device, so the server takes the player's word that one is done. Each pays once, in coins if it has them, else a pack. Their order is LESSONS in lesson.js, then the one on the team screen.
    { text: 'Tutorial 1: Summon and fight', stat: 'lesson', need: 1, pack: 0, daily: false, coins: 50 }, { text: 'Tutorial 2: Range and skills', stat: 'lesson', need: 1, pack: 0, daily: false, coins: 75 }, { text: 'Tutorial 3: Gaps and lava', stat: 'lesson', need: 1, pack: 0, daily: false, coins: 100 }, { text: 'Tutorial 4: Build your team', stat: 'lesson', need: 1, pack: 0, daily: false },
    // The Christmas event: points from battles between NUM.eventFrom and eventTo (30 November 10:00 to 8 January 12:00 UTC, so it covers 1 December to 7 January everywhere). Another event needs its own count.
    // coins, else a card of its own, else a pack.
    { stat: 'gifts', need: 30, pack: 0, daily: false }, { stat: 'gifts', need: 120, pack: 0, daily: false, coins: 100 }, { stat: 'gifts', need: 180, pack: 0, daily: false, coins: 100 }, { stat: 'gifts', need: 240, pack: 0, daily: false, coins: 150 }, { stat: 'gifts', need: 300, pack: 1, daily: false }, { stat: 'gifts', need: 360, pack: 0, daily: false, coins: 150 }, { stat: 'gifts', need: 420, pack: 1, daily: false }, { stat: 'gifts', need: 480, pack: 0, daily: false, coins: 200 }, { stat: 'gifts', need: 540, pack: 1, daily: false }, { stat: 'gifts', need: 600, pack: 0, daily: false, coins: 200 }, { stat: 'gifts', need: 660, pack: 1, daily: false }, { stat: 'gifts', need: 720, pack: 0, daily: false, coins: 250 }, { stat: 'gifts', need: 780, pack: 3, daily: false }, { stat: 'gifts', need: 840, pack: 0, daily: false, coins: 250 }, { stat: 'gifts', need: 900, pack: 1, daily: false }, { stat: 'gifts', need: 960, pack: 0, daily: false, coins: 250 }, { stat: 'gifts', need: 1020, pack: 1, daily: false }, { stat: 'gifts', need: 1080, pack: 0, daily: false, coins: 300 }, { stat: 'gifts', need: 1140, pack: 1, daily: false }, { stat: 'gifts', need: 1200, pack: 0, daily: false, coins: 300 }, { stat: 'gifts', need: 1260, pack: 3, daily: false }, { stat: 'gifts', need: 1320, pack: 0, daily: false, coins: 350 }, { stat: 'gifts', need: 1380, pack: 3, daily: false }, { stat: 'gifts', need: 1440, pack: 0, daily: false, coins: 500 }, { stat: 'gifts', need: 1500, pack: 0, daily: false, card: 'gift' },
    // Ten more, in between. They stand at the end of the list because a claimed reward is remembered by its place in it.
    { stat: 'gifts', need: 75, pack: 0, daily: false }, { stat: 'gifts', need: 210, pack: 0, daily: false }, { stat: 'gifts', need: 330, pack: 3, daily: false }, { stat: 'gifts', need: 450, pack: 0, daily: false }, { stat: 'gifts', need: 570, pack: 0, daily: false }, { stat: 'gifts', need: 690, pack: 3, daily: false }, { stat: 'gifts', need: 870, pack: 0, daily: false }, { stat: 'gifts', need: 990, pack: 3, daily: false }, { stat: 'gifts', need: 1170, pack: 0, daily: false }, { stat: 'gifts', need: 1350, pack: 1, daily: false },
    // Joining the event: paid once, kept like any claimed reward. Points count before that, but no present opens.
    { stat: 'join', need: 0, pack: 0, daily: false, coins: -300 }
  ];
  const JOIN = NUM.evJoin = MISSIONS.length - 1, joined = me => me.q.got.includes(JOIN);
  // The next level takes coins and copies, and both grow with every level. A double brings copies, more for common cards.
  const price = lv => NUM.lvBase + NUM.lvStep * lv, need = (lv, k) => RARE.event.includes(k) ? 0 : NUM.needStep * lv; // an event card has no doubles, so it only takes coins

  // The save: own = creatures in the album, lv = their levels (missing means 1), won = rivals beaten.
  const fresh = () => ({ v: 1, welcomed: false, candy: NUM.candy, won: 0, team: START.slice(0, NUM.team), own: START.slice(), lv: {}, copies: {}, firsts: [], points: 0, q: { day: 0, fights: 0, wins: 0, duels: 0, total: 0, got: [], login_day: 0, logins: 0, gifts: 0 } });
  const no = code => { throw Object.assign(new Error(code), { code: 'rejected', authorCode: code }); };
  const levelUp = (me, k, to) => {
    const lv = me.lv[k] || 1; if (!me.own.includes(k)) no('not_owned'); if (lv >= to) return; // already done
    if (to !== lv + 1 || to > NUM.maxLv) no('bad_level'); if (me.candy < price(lv)) no('too_poor');
    if ((me.copies[k] || 0) < need(lv, k)) no('no_copies');
    me.candy -= price(lv); if (need(lv, k)) me.copies[k] -= need(lv, k); me.lv[k] = to;
  };
  // Saves from before the first set can hold creatures that are not in it: they are left out, and their places in the team go to others the player owns.
  const inSet = s => { const has = k => CARDS.some(l => l.includes(k)), own = s.own.filter(has), team = s.team.filter(has); for (const k of own) if (team.length < NUM.team && !team.includes(k)) team.push(k); return { ...s, own, team }; };
  const setTeam = (me, team) => { if (team.length !== NUM.team || new Set(team).size !== NUM.team || !team.every(k => me.own.includes(k))) no('bad_team'); me.team = team.slice(); };
  // A good eight from what the player owns: 2 cheap, 3 middling and 3 big ones, highest level first, then rarest.
  // This mix did best in simulated battles (64% against random teams). `cost` gives a creature's price.
  function bestTeam(me, cost) {
    const lv = k => me.lv[k] || 1, rare = k => CARDS.findIndex(l => l.includes(k)), rank = (a, b) => lv(b) - lv(a) || rare(b) - rare(a) || cost(a) - cost(b) || (a < b ? -1 : 1);
    const team = [], rest = []; for (const [lo, hi, n] of [[1, 2, 2], [3, 4, 3], [5, 99, 3]]) { const l = me.own.filter(k => cost(k) >= lo && cost(k) <= hi).sort(rank); team.push(...l.slice(0, n)); rest.push(...l.slice(n)); }
    return team.concat(rest.sort(rank).slice(0, NUM.team - team.length)).sort((a, b) => cost(a) - cost(b) || (a < b ? -1 : 1));
  }
  function pull(p, floor, rnd) {
    const o = p.odds.map((x, i) => (i < floor ? 0 : x)); let r = Math.floor(rnd() * o.reduce((a, b) => a + b)), i = 0; while (r >= o[i]) r -= o[i++];
    return CARDS[i][Math.floor(rnd() * CARDS[i].length)];
  }
  // Each card: from 0 = new; otherwise n copies were added, or n is 0 and a fully grown creature paid coins.
  function buyPack(me, i, rnd = Math.random) {
    const p = PACKS[i]; if (!p) no('bad_pack'); if (me.candy < p.price) no('too_poor'); me.candy -= p.price;
    const first = !me.firsts.includes(i); if (first) me.firsts.push(i); return deal(me, p, rnd, first ? p.first : 0);
  }
  function deal(me, p, rnd, least = 0) {
    return Array.from({ length: p.n }, (_, j) => {
      const k = pull(p, j === p.n - 1 ? Math.max(least, p.sure ? 2 : 0) : 0, rnd), from = me.own.includes(k) ? me.lv[k] || 1 : 0, to = from || 1;
      const n = from && from < NUM.maxLv ? NUM.copies[CARDS.findIndex(l => l.includes(k))] : 0;
      if (!from) me.own.push(k); else if (n) me.copies[k] = (me.copies[k] || 0) + n; else me.candy += NUM.full;
      return { k, from, to, n };
    });
  }
  // A new day clears the daily counts and the daily rewards taken (got lists mission numbers).
  function today(me, now = Date.now()) { const day = Math.floor(now / 864e5), q = me.q; if (q.day !== day) Object.assign(q, { day, fights: 0, wins: 0, duels: 0, got: q.got.filter(i => !MISSIONS[i].daily) }); return q; }
  // Ranking points only ever go up. The first ptCap battles a day count.
  function tally(me, win, points) { // the device only plays the computer: beating a real player (evDuel) is counted by the server
    const q = today(me); if (q.fights++ < NUM.ptCap) me.points += points; if (win) { q.wins++; q.total++; } if (event()) q.gifts += win ? NUM.evWin : NUM.evLose; }
  const event = (now = Date.now()) => now >= NUM.eventFrom && now < NUM.eventTo;
  const progress = (me, i) => { const m = MISSIONS[i]; return m.stat === 'lesson' ? +me.q.got.includes(i) : Math.min(m.need, m.stat === 'won' ? me.won : me.q[m.stat] || 0); };
  function claim(me, i, rnd = Math.random) {
    const m = MISSIONS[i]; if (!m) no('bad_mission'); const q = today(me); if (q.got.includes(i)) no('claimed'); if (m.stat !== 'lesson' && progress(me, i) < m.need) no('not_done');
    if (m.stat === 'gifts' && !joined(me)) no('not_joined'); if (me.candy + (m.coins || 0) < 0) no('too_poor');
    q.got.push(i); if (m.coins) { me.candy += m.coins; return []; }
    if (m.card) { if (me.own.includes(m.card)) { me.candy += NUM.dupGift; return []; } me.own.push(m.card); return [{ k: m.card, from: 0, to: 1, n: 0 }]; }
    return deal(me, PACKS[m.pack], rnd);
  }
  function finish(me, n, win) {
    tally(me, win, win ? NUM.ptWin + n * NUM.ptStep : NUM.ptLose);
    const first = win && n === me.won, gift = first && GIFTS[n] || null, isNew = !!gift && !me.own.includes(gift);
    const gain = (win ? (first ? NUM.first + n * NUM.firstStep : NUM.again + n * NUM.againStep) : NUM.lose) + (gift && !isNew ? NUM.dupGift : 0);
    me.candy += gain; if (first) me.won++; if (isNew) me.own.push(gift);
    return { gain, first, gift: isNew ? gift : null };
  }
  // A present for every player, new or old, handed over once.
  const welcome = me => { if (!me.welcomed) { me.welcomed = true; me.candy += NUM.welcome; } };
  // The present for opening the game today: six days of candy, then a pack, then round again. Missed days lose nothing.
  function daily(me, rnd = Math.random) {
    const q = today(me); if (q.login_day === q.day) return []; const pay = NUM.daily[q.logins % (NUM.daily.length + 1)];
    q.login_day = q.day; q.logins++; if (pay === undefined) return deal(me, PACKS[NUM.dailyPack], rnd); me.candy += pay; return [];
  }
  const rows = l => Object.fromEntries(l.map((v, i) => [i, v]));
  const tables = () => ({ num: { all: { ...NUM, start: START } }, packs: rows(PACKS.map(p => ({ sure: false, ...p }))), missions: rows(MISSIONS), rivals: rows(GIFTS.map(gift => ({ gift }))), cards: rows(CARDS) });

  const api = { JOIN, joined, inSet, welcome, daily, MISSIONS, event, today, progress, claim, START, RARE, ODDS, PACKS, GIFTS, NUM, price, need, fresh, levelUp, setTeam, bestTeam, buyPack, finish, tables };
  if (typeof module !== 'undefined') {
    module.exports = api;
    if (require.main === module) { const fs = require('fs'), dir = __dirname + '/logic/config/', t = tables(); fs.mkdirSync(dir, { recursive: true }); for (const k in t) fs.writeFileSync(dir + k + '.json', JSON.stringify(t[k], null, 2) + '\n'); }
  } else root.Rules = api;
})(this);
