// What grows with the years: the hero's own craft, the soldiers a place can send, and Ashwick itself, from a village to a city. Plain data in, plain data out.
(function (root) {
  const node = typeof module !== 'undefined', { BODIES, PLACES, personOf } = node ? require('./folk.js') : root, { Kin } = node ? require('./kin.js') : root, cl = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), num = Number.isFinite;

  // ---- the hero ----
  const STEPS = [15, 40, 75, 120, 175, 240, 315, 400], PERKS = {
    edge: { name: 'Sharper edge', say: 'Your blows go deeper.' }, hide: { name: 'Hard to kill', say: 'Wounds take less from you.' }, stride: { name: 'Long stride', say: 'You walk, run and dodge faster.' }, lungs: { name: 'Deep breath', say: 'You run twice as far and tire later in a fight.' },
    banner: { name: 'Voice of command', say: 'Nobody loses heart so fast where you lead.' }, teacher: { name: 'Teacher', say: 'Everyone learns a quarter faster.' }, host: { name: 'Captain of many', say: 'Two more soldiers can serve.' }, siege: { name: 'Siege craft', say: 'Gates fall twice as fast.' },
  };
  const hero = s => s.hero ||= { xp: 0, perks: [] }, perk = (s, k) => !!s.hero?.perks.includes(k), level = s => STEPS.filter(n => hero(s).xp >= n).length, unspent = s => level(s) - hero(s).perks.length, nextStep = s => STEPS[level(s)] ?? null;
  function learnt(s, n) { const was = level(s); hero(s).xp += Math.max(0, Math.round(n)); return level(s) - was; }
  function choose(s, k) { if (!Object.hasOwn(PERKS, k) || perk(s, k) || unspent(s) < 1) return false; hero(s).perks.push(k); return true; }

  // ---- from a village to a city ----
  const RANKS = [
    { name: 'Village', say: 'A hall, some straw roofs and a fire.' },
    { name: 'Market town', people: 10, builds: 2, places: 2, wood: 14, iron: 0, gives: 3, say: 'Traders come. Stalls stand by the fire and the ground around it is paved.' },
    { name: 'Walled town', people: 13, builds: 4, places: 4, wood: 26, iron: 4, gives: 6, say: 'A palisade with towers goes round it, and houses get a second floor. No thief gets in any more.' },
    { name: 'City', people: 16, builds: 6, places: 6, wood: 40, iron: 10, gives: 10, say: 'Stone houses, slate roofs, a stone wall. Nobody calls it a village now.' },
  ];
  const rank = s => s.rank || 0, folk = s => s.folk.filter(p => p.state === 'well').length + (s.kids?.length || 0);
  // What is still missing for the next step: [what, have, need].
  function needs(s) { const R = RANKS[rank(s) + 1]; return R ? [['people', folk(s), R.people], ['builds', Math.max(s.raised || 0, s.built.length), R.builds], ['places', s.held.length, R.places], ['wood', s.wood, R.wood], ...(R.iron ? [['iron', Math.floor(s.work), R.iron]] : [])] : []; }
  const canGrow = s => rank(s) < RANKS.length - 1 && needs(s).every(([, a, b]) => a >= b);
  function grow(s) { if (!canGrow(s)) return false; s.rank = rank(s) + 1; s.wood -= RANKS[s.rank].wood; s.work -= RANKS[s.rank].iron; s.heart = cl(s.heart + 12, 0, 100); return true; }

  // ---- soldiers: men who serve while they are fed, and go home when we send them ----
  const LEVY = {
    fork: { name: 'Pitchfork man', look: 'levy_fork', cost: { food: 2 }, skill: .2, bold: .42, fit: .72, say: 'All that a farm can give.' },
    spear: { name: 'Spearman', look: 'levy_spear', cost: { food: 2, work: 2 }, yard: 1, skill: .3, bold: .5, fit: .68, say: 'A spear, a shield, and someone who showed him how.' },
    bow: { name: 'Bowman', look: 'levy_bow', cost: { food: 2, wood: 3 }, yard: 1, skill: .32, bold: .4, fit: .62, say: 'Shoots over the others. Keep him behind them.' },
    horse: { name: 'Horseman', look: 'levy_spear', cost: { food: 5, work: 3 }, yard: 1, rank: 1, skill: .4, bold: .6, fit: .7, say: 'Brings his own horse. On Charge he rides them down behind you.' },
  }, MEN = ['Hodge', 'Will', 'Dickon', 'Rolf', 'Ned', 'Jankin', 'Piers', 'Gib', 'Cob', 'Hal', 'Stig', 'Ulf', 'Ranulf', 'Adkin', 'Tobin', 'Watkin'];
  const isLevy = id => !!personOf(id)?.levy, levies = s => s.folk.filter(p => p.state === 'well' && isLevy(p.id)), most = s => Math.min(12, 1 + s.held.length + rank(s) * 2 + (perk(s, 'host') ? 2 : 0)), room = s => Math.max(0, most(s) - s.folk.filter(p => p.state !== 'dead' && isLevy(p.id)).length);
  // Three tiers of anyone who fights. Each asks for a town that can make such a soldier, and for battles lived through.
  const TIERS = [null, { name: 'Recruit', say: 'Knows which end to hold.' }, { name: 'Soldier', wars: 1, rank: 1, work: 2, wood: 1, say: 'Strikes surer and does not run so soon.' }, { name: 'Veteran', wars: 3, rank: 2, built: 'workshop', work: 5, wood: 2, say: 'The one the others look at when it goes badly.' }], HOUSES = { yard: 'Training yard', workshop: 'Workshop' }, has = (s, k) => s.built.includes(k);
  const lacks = (s, k) => [...(LEVY[k].yard && !has(s, 'yard') ? [HOUSES.yard] : []), ...(LEVY[k].rank > rank(s) ? [RANKS[LEVY[k].rank].name] : [])], tier = (s, id) => { const p = s.folk.find(q => q.id === id), n = p && p.tier; return n === 2 || n === 3 ? n : 1; };
  // What the next tier asks for: [{what, have, need, ok}]. Nothing for the leader, or at the top.
  function rises(s, id) { const p = s.folk.find(q => q.id === id), t = TIERS[tier(s, id) + 1]; if (!p || !t || id === 'wystan') return []; const L = [{ what: t.wars > 1 ? 'Battles lived through' : 'Battle lived through', have: Math.min(p.wars || 0, t.wars), need: t.wars }, { what: RANKS[t.rank].name, have: rank(s) >= t.rank ? 1 : 0, need: 1 }]; if (t.built) L.push({ what: HOUSES[t.built], have: has(s, t.built) ? 1 : 0, need: 1 }); L.push({ what: 'Iron', have: Math.floor(s.work), need: t.work }, { what: 'Wood', have: s.wood, need: t.wood }); return L.map(q => ({ ...q, ok: q.have >= q.need })); }
  function promote(s, id) { const L = rises(s, id), p = s.folk.find(q => q.id === id); if (!L.length || p.state !== 'well' || p.lost || !L.every(q => q.ok)) return false; p.tier = tier(s, id) + 1; s.work -= TIERS[p.tier].work; s.wood -= TIERS[p.tier].wood; return true; }
  const afford = (s, k) => Math.floor(Math.min(...Object.entries(LEVY[k].cost).map(([w, n]) => Math.floor(s[w]) / n)));
  function raise(s, k, n = 1) {
    const L = []; if (!Object.hasOwn(LEVY, k)) return L; if (lacks(s, k).length) return L; const q = LEVY[k]; for (; n > 0 && room(s) > 0 && afford(s, k) > 0; n--) { for (const w in q.cost) s[w] -= q.cost[w]; s.sent = (s.sent || 0) + 1; const id = 'l' + s.sent, used = levies(s).map(p => personOf(p.id).name), r = Kin.dice(s, 100 + s.sent), free = MEN.filter(m => !used.includes(m)), b = BODIES[q.look];
      Kin.add(s, id, { name: Kin.pick(free.length ? free : MEN, r), age: 18 + Math.floor(r() * 26), look: q.look, held: b.held, shield: b.shield, levy: k, gifts: r() < .25 ? [Kin.pick(['strong', 'quick', 'hardy', 'calm', 'keen'], r)] : [], skill: +(q.skill + (r() - .5) * .08).toFixed(2), bold: +(q.bold + (r() - .5) * .16).toFixed(2), fit: +(q.fit + (r() - .5) * .16).toFixed(2), says: q.say });
      s.folk.push({ id, hp: 1, leg: 1, arm: 1, skill: personOf(id).skill, nerve: 0, job: 'march', state: 'well' }); L.push(id); } return L;
  }
  function dismiss(s, id) { const p = s.folk.find(q => q.id === id); if (!p || p.state !== 'well' || !isLevy(id)) return false; s.folk.splice(s.folk.indexOf(p), 1); delete s.kin[id]; Kin.meet(s); return p; }

  function tidy(s) { const h = s.hero; s.hero = h && num(h.xp) && Array.isArray(h.perks) ? { xp: Math.max(0, h.xp), perks: [...new Set(h.perks)].filter(k => Object.hasOwn(PERKS, k)) } : { xp: 0, perks: [] }; s.rank = num(s.rank) ? cl(Math.floor(s.rank), 0, 3) : 0; s.gen = num(s.gen) ? Math.max(0, Math.floor(s.gen)) : 0; s.sent = num(s.sent) ? s.sent : 0; s.raised = num(s.raised) ? s.raised : 0; s.past = Array.isArray(s.past) ? s.past.filter(x => typeof x === 'string') : []; s.ram = s.ram ? 1 : 0; return s; }
  const out = { Realm: { PERKS, STEPS, hero, perk, level, unspent, nextStep, learnt, choose, RANKS, rank, needs, canGrow, grow, LEVY, TIERS, lacks, tier, rises, promote, isLevy, levies, most, room, afford, raise, dismiss, tidy } }; if (node) module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
