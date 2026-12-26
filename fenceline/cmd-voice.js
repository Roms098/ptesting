// Command mode's talk between soldiers: one calls, another answers. Both sides do it, about what is really happening to them.
// X is filled in by cmd.js, as for cmd-heavy.js.
(function (root) {
  'use strict';
  const M = typeof module === 'object' ? require('./cmd-map.js') : root.CMap;
  const NAMES = ['Vega', 'Okoro', 'Lindt', 'Mori', 'Haddad', 'Kowal', 'Reyes', 'Brandt', 'Tanaka', 'Osei', 'Petrov', 'Marsh', 'Duarte', 'Novak', 'Singh', 'Falk', 'Ibarra', 'Quinn', 'Sato', 'Weiss', 'Amari', 'Cole', 'Bauer', 'Nkemi'], RAID = ['Rook', 'Scab', 'Dutch', 'Moth', 'Crow', 'Pike', 'Ash', 'Grit', 'Viper', 'Tully', 'Knox', 'Burr'];
  const nameOf = u => u.kind ? RAID[u.id % RAID.length] : NAMES[u.id % NAMES.length];
  // Each talk is lines said in turn by A, B, A... {a} and {b} are their names, {n} someone or something they speak of.
  const OURS = {
    contact: [['Contact!', 'I see them. Firing!'], ['Enemy, {n}!', 'Got them, {a}.'], ['Shooters, {n}! Get down!', 'Down! Covering you.'], ['Eyes on raiders, {n}.', 'Wait for it... now!', 'Pour it on!']],
    dead: [['Here they come!', 'Aim for the heads.'], ['Walkers, {n}!', 'Hold the line, {a}.'], ['So many of them...', 'Then don’t miss.']],
    tank: [['Tank! {n}!', 'Where are the rockets?', 'Just keep your head down!'], ['Armour coming, {n}!', 'Rifles won’t touch it. Fall in close!']],
    heli: [['Helicopter! {n}!', 'Get under something!'], ['Hear that? Rotors.', 'Off the road, move!']],
    house: [['They’re in the house!', 'Watch the windows.'], ['Muzzle flash, that window!', 'I need a grenade in there.']],
    nade: [['Grenade out!', 'Heads down!'], ['Throwing!', 'Go on, {a}, make it count.']], rocket: [['Rocket away!', 'Clear behind!'], ['Eat this!', 'Reloading. Cover us!']],
    down: [['{n} is down!', 'Somebody get to him!'], ['Man down! It’s {n}!', 'Cover me, I’m going.'], ['{n}’s hit bad!', 'Keep their heads down!']],
    lost: [['We lost {n}!', 'I know. Stay with me, {a}.'], ['{n}! No!', 'Eyes front, {a}!'], ['{n} is gone.', 'We’ll come back for him.']],
    help: [['Medic!', 'Hold on, {a}!'], ['I’m down! I’m down!', 'Coming for you, {a}!'], ['Medic! Over here!', 'Stay awake, {a}!']], drag: [['Got you, {n}. Pulling you back!', 'Covering you!'], ['Come on, {n}, we’re moving!', 'Go, {a}, go!']],
    incoming: [['Incoming!', 'Get down!'], ['Hear that whistle?', 'Run!'], ['Mortars! Move, move!', 'Moving!']], smoke: [['Smoke out!', 'Wait for it... go!'], ['Popping smoke!', 'Can’t see a thing. Good.']], saved: [['On your feet, {n}.', 'Good to have him back.'], ['You’ll live, {n}.', 'Nice work, {a}.'], ['That’ll hold, {n}. Don’t do it again.', 'He always does it again.']], aboard: [['All aboard!', 'Hold on to something.'], ['Everybody on? Go!', 'I hate this part.']],
    hurt: [['I’m hit!', 'Get to the medic, {a}. I’ve got your spot.'], ['They got me!', 'You’re all right, {a}. Go!'], ['Aah, my leg!', 'Fall back, we’ll cover you.']],
    blast: [['That was close!', 'Too close. You whole?', 'I think so.'], ['My ears...', 'What?', 'My EARS!'], ['Incoming!', 'Stay down!']],
    fire: [['It’s burning in here!', 'Out, everybody out!'], ['Smoke! I can’t see!', 'Follow my voice, {a}!']],
    inside: [['We’re inside.', 'Take a window each.'], ['Clear!', 'Clear here too.'], ['Door’s open. Go, go.', 'Check the stairs, {a}.']],
    move: [['Moving!', 'Right behind you.'], ['On me!', 'Go, {a}.'], ['New orders. Let’s go.', 'Never a quiet minute.']], dry: [['I’m nearly out!', 'Make them count, {a}.'], ['Last magazine!', 'Where’s that truck?']]
  };
  const THEIRS = {
    contact: [['There, {n}!', 'Light them up!'], ['Found them!', 'Go round the side, {a}!'], ['Soldiers, {n}!', 'About time.'], ['Shoot, shoot!', 'I am shooting!']],
    tank: [['They’ve got a tank!', 'Nobody said tank!'], ['Tank, {n}!', 'Scatter!']], heli: [['Chopper!', 'Hide, you fool!']], house: [['They’re holed up in there!', 'Then bring the house down.'], ['Rats in the house!', 'Smoke them out!']],
    nade: [['Catch!', 'Ha!'], ['Frag out!', 'Move in after it!']], rocket: [['Say goodnight!', 'Load me another!']], down: [['{n}’s dead!', 'More for us, then.'], ['They got {n}!', 'Make them pay, {a}.']], blast: [['Whoa!', 'Keep going, {a}!'], ['What was that?', 'Ours, I hope.']],
    fire: [['We’re on fire!', 'So get out!']], inside: [['Nice place.', 'Cover the door, {a}.'], ['Mine now.', 'Watch the street.']], dry: [['I’m out!', 'Use your teeth.']]
  };
  // Small talk, chosen by where they are. The first that fits is tried half the time, so it stays mixed.
  const IDLE = {
    kitchen: [['Fridge still works.', 'Don’t open it, {a}.', '...I opened it.'], ['Is that a washing machine?', 'You could use one.'], ['Think the stove works?', 'We’re not cooking in a war, {a}.'], ['My mother had this same table.', 'Keep your head below it, then.']],
    bedroom: [['A real bed.', 'You’ve got the window, {a}. Not the bed.'], ['There’s a bath up here!', 'No.', 'I didn’t say anything!'], ['Whose room was this?', 'Someone who got out in time, I hope.']],
    top: [['You can see the whole valley from here.', 'So they can see us.'], ['Third floor. My knees.', 'Better than a trench, {a}.'], ['Does that radio work?', 'Only plays bad news.']],
    trench: [['There’s water in this trench.', 'There’s water in every trench.'], ['Who dug this?', 'Engineers. Be nice.']],
    night: [['I can’t see a thing.', 'Good. Neither can they.'], ['Quiet tonight.', 'Don’t say that, {a}.']],
    pact: [['Think the peace will last?', 'Clean your rifle, {a}.'], ['They’re just standing there.', 'So are we.']],
    up: [['I think we’re winning.', 'Say that when it’s over.'], ['They’re running out of men.', 'So stay sharp, {a}.']], low: [['We can’t keep this up.', 'We can. We have to.'], ['How many of us are left?', 'Enough. Watch your side.']],
    norvale: [['Norvale makes good boots.', 'Not in my size.']], brannock: [['Brannock folk left bread out for us.', 'Save me some, {a}.']], orlenia: [['Orlenia charged me for water.', 'Sounds like Orlenia.']],
    any: [['Got any water, {b}?', 'Half a bottle. Don’t finish it.'], ['How long have you been out here, {b}?', 'Long enough to stop counting.'], ['You ever miss home?', 'Every day. Watch your side, {a}.'], ['My rifle’s jamming again.', 'Clean it, {a}.', 'I did clean it!'], ['When this is over I’m opening a bar.', 'I’ll be your first customer.'], ['You snore, you know.', 'Everyone snores in a war.'], ['Did you hear something?', 'That was my stomach.'], ['You owe me ten, {b}.', 'Ask me tomorrow.']]
  };
  const THEIR_IDLE = [['When do we eat?', 'When we take their food.'], ['I had a shop once.', 'And now?', 'Now I have this.'], ['Rusk says one more push.', 'Rusk always says that.'], ['My boots are full of mud.', 'Take theirs.'], ['Think they’d pay us to go home?', 'Don’t tell Rusk that.'], ['Keep your eyes open, {b}.', 'They are open.']];
  const URGENT = { tank: 3, down: 3, lost: 3, help: 4, drag: 3, saved: 2, aboard: 1, smoke: 2, incoming: 3, fire: 3, blast: 2, hurt: 2, heli: 3, contact: 2, dead: 2, nade: 2, rocket: 2, house: 2, inside: 1, dry: 1, move: 1 }, REST = { contact: 25, dead: 30, house: 25, tank: 30, heli: 30, nade: 9, rocket: 9, down: 12, lost: 10, help: 7, drag: 8, saved: 5, aboard: 5, smoke: 3, incoming: 8, hurt: 14, blast: 14, fire: 14, inside: 6, move: 14, dry: 40 };

  root.CVoice = function (X) {
    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), fresh = () => ({ r: 991, next: 12, last: {}, on: [null, null, null] });
    const roll = s => { const v = s.voice; v.r = (v.r * 16807) % 2147483647; return v.r / 2147483647; }, pick = (s, l) => l[Math.floor(roll(s) * l.length)]; // its own dice, so talking never changes how a fight goes
    const sideOf = u => u.kind ? 2 : 1, folk = (s, side) => side === 1 ? s.men_ : s.army ? s.foes : [], mate = (s, u) => { let b = null, m = 13; for (const o of folk(s, sideOf(u))) { if (o === u || o.dead || o.car || o.hurt) continue; const d = dist(o, u) + (o.sq === u.sq ? 0 : 5); if (d < m) { m = d; b = o; } } return b; };
    const WAY = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'], way = (a, b) => WAY[(Math.round(Math.atan2(b.z - a.z, b.x - a.x) / Math.PI * 4) + 8) % 8];
    function begin(s, a, lines, rank, n) { const b = mate(s, a), v = s.voice, side = sideOf(a); if (!b && !rank) return false; const fill = t => t.replace(/\{a\}/g, nameOf(a)).replace(/\{b\}/g, b ? nameOf(b) : 'friend').replace(/\{n\}/g, n || ''); v.on[side] = { rank, i: 0, t: 0, who: [a.id, b ? b.id : 0], lines: (b ? lines : lines.slice(0, 1)).map(fill) }; return true; }
    // Something happened to or near u. More urgent things cut in on what was being said.
    function call(s, kind, u, at) {
      if (!u || u.dead || u.car) return; const v = s.voice, side = sideOf(u), set = side === 1 ? OURS : THEIRS; if (!set[kind]) return; const k = side + kind, on = v.on[side], rank = URGENT[kind]; if (s.t - (v.last[k] === undefined ? -99 : v.last[k]) < REST[kind] || (on && on.rank >= rank)) return;
      if (begin(s, u, pick(s, set[kind]), rank, typeof at === 'string' ? at : at ? way(u, at) : '')) v.last[k] = s.t;
    }
    // The nearest man on that side to a spot says it.
    function near(s, kind, side, p, n, reach) { let b = null, m = reach || 11; for (const o of folk(s, side)) { if (o.dead || o.car) continue; const d = dist(o, p); if (d < m) { m = d; b = o; } } if (b) call(s, kind, b, n); }
    function topics(s, u) {
      const l = [], w = X.wins(s); if (u.in) { const h = M.homes[u.in - 1]; l.push(h.barn ? 'any' : ['kitchen', 'bedroom', 'top'][Math.min(2, u.fl || 0)]); } else if (X.dug(s, u)) l.push('trench'); if (X.truce(s)) l.push('pact'); if (X.dark(s) > 0.5) l.push('night'); if (w > 40) l.push('up'); if (w < -40) l.push('low'); const c = M.landAt(u.x, u.z); if (c && s.flags[c - 1].own === 1) l.push(['norvale', 'brannock', 'orlenia'][c - 1]); return l;
    }
    function chat(s) {
      const v = s.voice, side = s.army && roll(s) < 0.3 ? 2 : 1; v.next = s.t + 9 + roll(s) * 11; if (v.on[side]) return; const l = folk(s, side).filter(u => !u.dead && !u.car && !u.hurt && !u.aim && !(u.v > 1) && (side === 1 || u.sq)); if (l.length < 2) return; const a = pick(s, l);
      if (side === 2) { begin(s, a, pick(s, THEIR_IDLE), 0); return; } const t = topics(s, a); let set = IDLE.any; for (const k of t) if (IDLE[k] && roll(s) < 0.5) { set = IDLE[k]; break; } let q = pick(s, set); if (q[0] === v.was) q = pick(s, IDLE.any); v.was = q[0]; begin(s, a, q, 0);
    }
    function tick(s, dt) {
      const v = s.voice; for (const side of [1, 2]) { const c = v.on[side]; if (!c || (c.t -= dt) > 0) continue; const text = c.lines[c.i], u = text && folk(s, side).find(u => u.id === c.who[c.i % 2] && !u.dead); if (!u) { v.on[side] = null; continue; } X.ev(s, 'bark', { id: u.id, name: nameOf(u), text, foe: side === 2, x: u.x, z: u.z, calm: !c.rank }); c.i++; c.t = 1.1 + text.length * (c.rank ? 0.02 : 0.045); }
      if (s.t >= v.next) chat(s);
    }
    return { fresh, call, near, tick, nameOf };
  };
  if (typeof module === 'object') module.exports = root.CVoice;
})(typeof window === 'object' ? window : globalThis);
