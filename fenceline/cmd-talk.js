// Command mode's talks: three countries with leaders, what they think of you, deals and offers, and a ceasefire with the raiders.
// X is filled in by cmd.js, as for cmd-heavy.js.
(function (root) {
  'use strict';
  const M = typeof module === 'object' ? require('./cmd-map.js') : root.CMap, { FLAGS, homes, land, cell } = M, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const LEADERS = [
    { name: 'Marshal Varn', of: 'Norvale', wants: 'Respects strength. Likes you more when you are winning.', like: 0, pay: 30, hi: ['Norvale does not follow the weak. Show me you can win.', 'You fight well. Norvale is watching.', 'Say the word, and Norvale marches with you.'], no: 'Not yet. Prove yourself first.' },
    { name: 'Elder Orrin', of: 'Brannock', wants: 'Wants the houses left standing. Each one you wreck costs goodwill.', like: 8, pay: 30, hi: ['Your war is breaking our homes. What do you want?', 'Leave our roofs on and we will get along.', 'You have been good to us. We would stand with you.'], no: 'Our people do not trust you enough for that.' },
    { name: 'Consul Sole', of: 'Orlenia', wants: 'Loves business. Trade pays more and warms them quickly.', like: 4, pay: 45, hi: ['Orlenia sells to whoever pays. So far, that is not you.', 'Good day. Shall we do business?', 'Our best customer. Perhaps it is time to make this official.'], no: 'I see no profit in that yet.' }];
  const GIFT = 60, TRADE = 180, JOIN = 50, TRUCE = 60;

  root.CTalk = function (X) {
    const fresh = () => ({ r: 77, land: LEADERS.map(l => ({ like: l.like, gifts: 0, trade: 0, ally: false, sent: false, tax: 0, was: 0 })), offer: null, next: 70, bribe: 130, truce: 0, wait: 0 });
    const roll = s => { const t = s.talk; t.r = (t.r * 16807) % 2147483647; return t.r / 2147483647; }; // its own dice, so talking never changes how a fight goes
    const warm = (s, i, by) => { const l = s.talk.land[i]; l.like = clamp(l.like + by, -100, 100); };
    // What they think of you: what you did, plus what this leader cares about.
    function mood(s, i) { const l = s.talk.land[i]; let v = l.like; if (i === 0 && s.army) v += clamp((s.army.mine - s.army.left) / 4, -20, 20); v = Math.round(clamp(v, -100, 100)); return { v, word: l.ally ? 'Ally' : v < -30 ? 'Hostile' : v < 5 ? 'Wary' : v < 25 ? 'Fair' : v < JOIN ? 'Friendly' : 'Ready to join' }; }
    function greet(s, i) { const l = s.talk.land[i], q = LEADERS[i]; if (s.flags[i].own === 2) return 'Raiders are in our streets. Drive them out and we will talk.'; if (l.ally) return 'Our men are with yours. What do you need?'; const v = mood(s, i).v; return q.hi[v < 5 ? 0 : v < 35 ? 1 : 2]; }
    function options(s, i) {
      const l = s.talk.land[i], v = mood(s, i).v, lost = s.flags[i].own === 2, poor = s.supply < GIFT ? 'Not enough supply' : '';
      return [
        { id: 'gift', label: 'Send a gift', cost: GIFT, note: 'They like you more', why: poor },
        { id: 'trade', label: 'Trade', note: '+' + LEADERS[i].pay + ' supply a minute for 3 minutes', why: lost ? 'Raiders hold their land' : l.trade > 0 ? 'Trading, ' + Math.ceil(l.trade) + ' s left' : v < 5 ? 'They need to like you more' : '' },
        { id: 'ally', label: 'Ask them to join you', note: 'You get their land and a squad', why: l.ally ? 'Already your ally' : lost ? 'Raiders hold their land' : l.hurt > 0 ? 'They need ' + Math.ceil(l.hurt) + ' s to recover' : gates(s, i) ? 'Raiders are at their gates' : v < JOIN ? 'They need to like you more' : '' },
        { id: 'demand', label: 'Demand tribute', note: '+90 supply. They will not forget it', why: lost ? 'Raiders hold their land' : l.ally ? 'Not from an ally' : l.tax > 0 ? 'They have nothing left to give' : '' }];
    }
    const gates = (s, i) => !!s.army && s.foes.some(f => !f.dead && f.car !== 'heli' && Math.hypot(f.x - FLAGS[i].x, f.z - FLAGS[i].z) < M.AREA);
    function join(s, i) {
      const l = s.talk.land[i], f = s.flags[i], at = FLAGS[i]; l.ally = true; l.was = 1; Object.assign(f, { own: 1, p: 1 }); if (s.army) f.side = 1; X.ev(s, 'dawn'); if (!l.sent && s.squads.length < 14) { l.sent = true; X.muster(s, 'rifle', at.x, at.z); } X.say(s, at.name + ' has joined you.', false, at);
    }
    function deal(s, i, id) {
      const o = options(s, i).find(o => o.id === id), l = s.talk.land[i]; if (!o) return { ok: false, text: '' }; if (o.why) return { ok: false, text: id === 'ally' && !l.ally && /like you/.test(o.why) ? LEADERS[i].no : o.why + '.' };
      if (id === 'gift') { s.supply -= GIFT; warm(s, i, 17 * Math.pow(0.78, l.gifts)); l.gifts++; return { ok: true, text: l.gifts > 3 ? 'More gifts? You are too kind.' : 'We accept. This will be remembered.' }; }
      if (id === 'trade') { l.trade = TRADE; warm(s, i, 5); return { ok: true, text: 'A fair deal. The first carts are on the road.' }; }
      if (id === 'demand') { l.tax = 240; s.supply += 90; warm(s, i, -32); return { ok: true, text: 'Take it, then. We will remember this.' }; }
      join(s, i); return { ok: true, text: LEADERS[i].of + ' stands with you.' };
    }

    // ---------- the raiders ----------
    function terms(s) { const A = s.army, t = s.talk, lead = A ? A.left - A.mine : 0, cost = 110 + Math.max(0, Math.round(lead)) * 3; return { cost, secs: TRUCE, why: !A ? 'There is nobody to talk to' : t.truce > 0 ? 'Ceasefire, ' + Math.ceil(t.truce) + ' s left' : t.wait > 0 ? 'They will not talk for another ' + Math.ceil(t.wait) + ' s' : lead > 45 ? 'They are winning and will not stop' : s.supply < cost ? 'Not enough supply' : '' }; }
    function stop(s) { const t = s.talk; t.truce = TRUCE; t.wait = 240; s.shells = []; for (const q of s.squads) q.focus = 0; for (const u of s.men_.concat(s.foes)) u.aim = 0; if (s.army) s.army.think = 0; X.say(s, 'Ceasefire for ' + TRUCE + ' seconds.', false); }
    function peace(s) { const q = terms(s); if (q.why) return { ok: false, text: q.why + '.' }; s.supply -= q.cost; if (s.army.supply > 0) s.army.supply += q.cost * 0.5; stop(s); return { ok: true, text: 'Fine. One minute. Then we come back.' }; }
    function broken(s) { const t = s.talk; if (!(t.truce > 0)) return; t.truce = 0; for (let i = 0; i < 3; i++) warm(s, i, -14); X.say(s, 'You broke the ceasefire. The countries think less of you.', true); }

    // ---------- their offers ----------
    function propose(s) {
      const t = s.talk; if (s.army && !t.truce && !t.wait && s.army.mine - s.army.left > 30 && roll(s) < 0.45) return { from: -1, kind: 'peace', pay: 90, t: 28, text: 'You are hurting us. Stop shooting for a minute and we pay you 90 supply.' };
      const free = [0, 1, 2].filter(i => s.flags[i].own !== 2); if (!free.length) return null; const i = free[Math.floor(roll(s) * free.length)], l = t.land[i], v = mood(s, i).v, k = roll(s);
      if (v >= JOIN - 5 && !l.ally && !l.hurt && !gates(s, i)) return { from: i, kind: 'join', t: 28, text: 'We have talked it over. ' + LEADERS[i].of + ' wants to join you.' };
      if (v >= 0 && !(l.trade > 0) && k < 0.3) return { from: i, kind: 'trade', t: 28, text: 'Let our carts through and we both earn. ' + LEADERS[i].pay + ' supply a minute, for 3 minutes.' };
      if (k < 0.55) return { from: i, kind: 'sell', cost: 45, men: 5, t: 28, text: 'We have 5 men looking for work. 45 supply and they are yours.' };
      if (k < 0.8) return { from: i, kind: 'aid', cost: 50, t: 28, text: 'Our stores are low. Can you spare 50 supply? We will not forget it.' };
      return { from: i, kind: 'guard', men: 4, pay: 60, cost: 0, t: 28, text: 'Lend us 4 men to guard our roads. We pay 60 supply.' };
    }
    function answer(s, yes) {
      const t = s.talk, o = t.offer; if (!o) return null; const i = o.from; if (!yes) { t.offer = null; if (o.kind === 'aid') warm(s, i, -7); else if (i >= 0) warm(s, i, -2); return { ok: true, text: 'As you wish.' }; }
      if (o.cost && s.supply < o.cost) return { ok: false, text: 'Not enough supply.' }; if (o.kind === 'guard' && s.men < o.men) return { ok: false, text: 'You do not have 4 men to spare.' }; t.offer = null;
      if (o.kind === 'peace') { s.supply += o.pay; stop(s); return { ok: true, text: 'Agreed.' }; } if (s.flags[i].own === 2) return { ok: false, text: 'Raiders hold their land now.' };
      if (o.kind === 'join') { if (gates(s, i)) return { ok: false, text: 'Raiders are at their gates.' }; if (!t.land[i].ally) join(s, i); } else if (o.kind === 'trade') { t.land[i].trade = TRADE; warm(s, i, 7); } else if (o.kind === 'sell') { s.supply -= o.cost; s.men += o.men; warm(s, i, 5); } else if (o.kind === 'aid') { s.supply -= o.cost; warm(s, i, 19); } else { s.men -= o.men; s.supply += o.pay; warm(s, i, 9); } return { ok: true, text: 'Agreed.' };
    }

    function tick(s, dt) {
      const t = s.talk; if (t.truce > 0) { t.truce = Math.max(0, t.truce - dt); if (!t.truce) X.say(s, 'The ceasefire is over.', true); } t.wait = Math.max(0, t.wait - dt);
      t.land.forEach((l, i) => {
        const f = s.flags[i], at = FLAGS[i]; l.gifts = Math.max(0, l.gifts - dt / 100); l.tax = Math.max(0, l.tax - dt); l.hurt = Math.max(0, (l.hurt || 0) - dt);
        if (l.trade > 0) { l.trade = Math.max(0, l.trade - dt); s.supply += LEADERS[i].pay / 60 * dt; l.like = Math.min(100, l.like + dt * (i === 2 ? 0.09 : 0.04)); if (!l.trade) X.say(s, 'Trade with ' + at.name + ' has ended.', false, at); }
        if (f.own !== l.was) { if (f.own === 2 || (l.ally && !f.own)) { if (l.trade) l.trade = 0; if (l.ally) { l.hurt = 120; warm(s, i, -10); X.say(s, at.name + ' is out of the war. Your alliance is over.', true, at); } l.ally = false; } else if (f.own === 1 && l.was === 2) { warm(s, i, 18); } else if (f.own === 1 && !l.ally && mood(s, i).v < 25) warm(s, i, -6); if (f.own || l.was !== 2) l.was = f.own; }
      });
      if (t.offer && (t.offer.t -= dt) <= 0) t.offer = null; if ((t.next -= dt) <= 0) { t.next = 55 + roll(s) * 45; if (!t.offer) { t.offer = propose(s); if (t.offer) X.ev(s, 'offer'); } }
      if (s.army && (t.bribe -= dt) <= 0) { // the raiders have envoys too: they work on whoever likes you least
        t.bribe = 95 + roll(s) * 40; const l = [0, 1, 2].filter(i => !t.land[i].ally && s.flags[i].own === 0 || (s.flags[i].own === 1 && !t.land[i].ally)).sort((a, b) => mood(s, a).v - mood(s, b).v); if (l.length) { const i = l[0], at = FLAGS[i]; warm(s, i, -9); if (mood(s, i).v < -45 && s.flags[i].own === 0) { s.flags[i] = { own: 2, p: 1, side: 2 }; X.say(s, at.name + ' has sided with the raiders.', true, at); } else if (mood(s, i).v < -55 && s.flags[i].own === 1) { s.flags[i] = { own: 0, p: 0, side: 0 }; X.say(s, at.name + ' has risen against you.', true, at); } else X.say(s, 'Raiders are talking to ' + at.name + '. They like you less.', true, at); }
      }
    }
    // A house coming down costs goodwill where it stood, twice as much in Brannock.
    function ruined(s, h) { const i = land[cell(h.x, h.z)] - 1; if (i >= 0) warm(s, i, i === 1 ? -20 : -10); }
    return { LEADERS, JOIN, fresh, mood, greet, options, deal, terms, peace, broken, answer, tick, ruined };
  };
  if (typeof module === 'object') module.exports = root.CTalk;
})(typeof module === 'object' ? {} : this);
