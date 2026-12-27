// Every move and weapon, as data. Times in seconds, lengths in metres.
// A hit: t when, r reach, arc how wide, k what it does to a standing body: hurt, launch, knock (away and down), spike (straight down).
(function (root) {
  const hit = (t, dmg, o = {}) => ({ t, dmg, r: 2.1, arc: 2.2, k: 'hurt', stun: .46, push: 2, stop: .06, w: .07, ...o });
  const flurry = (n, t0, gap, dmg, o) => Array.from({ length: n }, (_, i) => hit(t0 + gap * i, dmg, o));
  // on: from when a landed move may turn into the next one; off: the same after a miss; go: [from, to, metres] forward
  const MOVES = {
    cutL: { an: 'cutL', dur: .5, on: .2, off: .34, go: [.03, .15, 1], hits: [hit(.14, 170)] },
    cutR: { an: 'cutR', dur: .5, on: .2, off: .34, go: [.03, .15, 1], hits: [hit(.14, 180)] },
    thrust: { an: 'thrust', dur: .52, on: .23, off: .36, go: [.05, .17, 1.3], hits: [hit(.16, 200, { r: 2.4, arc: 1.1, push: 2.4 })] },
    chop: { an: 'chop', dur: .78, on: .42, off: .6, go: [.08, .28, 1.4], hits: [hit(.28, 330, { k: 'knock', push: 7, stop: .11, arc: 1.7 })] },
    jabL: { an: 'jabL', dur: .34, on: .14, off: .24, go: [.02, .1, .8], hits: [hit(.1, 95, { r: 1.7, push: 1.4, stop: .04 })] },
    jabR: { an: 'cutL', dur: .34, on: .14, off: .24, go: [.02, .1, .8], hits: [hit(.1, 95, { r: 1.7, push: 1.4, stop: .04 })] },
    cross: { an: 'cross', dur: .62, on: .34, off: .5, go: [.05, .2, 1.4], hits: [hit(.2, 120, { r: 1.9, push: .6 }), hit(.27, 190, { r: 1.9, k: 'knock', push: 6, stop: .1 })] },
    heave: { an: 'cutL', dur: .86, on: .44, off: .64, go: [.1, .32, 1.1], armor: [.12, .4], hits: [hit(.32, 330, { arc: 2.7, push: 4, stun: .62, stop: .1 })] },
    heaveR: { an: 'cutR', dur: .86, on: .44, off: .64, go: [.1, .32, 1.1], armor: [.12, .4], hits: [hit(.32, 330, { arc: 2.7, push: 4, stun: .62, stop: .1 })] },
    drop: { an: 'chop', dur: 1.05, on: .62, off: .84, go: [.12, .42, 1.2], armor: [.12, .5], hits: [hit(.44, 520, { k: 'knock', push: 6, stop: .14, arc: 1.7 })] },
    sweep: { an: 'cutR', dur: .66, on: .36, off: .5, go: [.05, .2, .8], hits: [hit(.22, 260, { arc: 3.2, k: 'knock', push: 6, stop: .1 })] },
    // in the air, after a rise that landed
    air1: { an: 'air1', dur: .46, on: .2, off: .4, air: 1, hits: [hit(.13, 150, { push: .3 })] },
    air2: { an: 'air2', dur: .46, on: .2, off: .4, air: 1, hits: [hit(.13, 160, { push: .3 })] },
    air3: { an: 'air3', dur: .62, on: .36, off: .6, air: 1, hits: [hit(.24, 330, { k: 'spike', stop: .13 })] },
    // skills
    rise: { n: 'Rise', say: 'Lifts them. Tap Attack to follow into the air.', an: 'rise', cd: 6, dur: .72, on: .26, off: .62, go: [.04, .2, 1.8], armor: [0, .2], hits: [hit(.19, 220, { k: 'launch', stop: .1, arc: 1.8, up: 11 })] },
    bash: { n: 'Shoulder', say: 'A rush that stuns, even through a guard.', an: 'bash', cd: 8, dur: .66, on: .32, off: .56, go: [.08, .3, 4.2], armor: [.04, .3], rush: 1, hits: [hit(.12, 190, { r: 1.4, arc: 1.8, k: 'stun', stun: .95, push: 3, stop: .1, w: .2, crush: 1 })] },
    kick: { n: 'Side kick', say: 'Throws them flat. At a wall they stick: keep hitting.', an: 'kick', cd: 5, dur: .6, on: .3, off: .52, go: [.05, .2, 2.4], hits: [hit(.17, 210, { r: 1.75, arc: 1.7, k: 'fling', push: 14, stop: .12, crush: 1 })] },
    whirl: { n: 'Whirl', say: 'Six cuts all round. Hard to stop.', an: 'whirl', cd: 10, dur: 1.16, on: .98, off: 1.06, go: [.1, .95, 2.4], armor: [.08, .95], hits: [...flurry(5, .2, .14, 95, { arc: 6.3, push: .5, stop: .03, stun: .4, up: 3.6 }), hit(.9, 240, { arc: 6.3, k: 'knock', push: 8, stop: .1 })] },
    sky: { n: 'Skybreak', say: 'Leaps on them. Lifts bodies off the ground.', an: 'sky', cd: 12, dur: 1.06, on: .69, off: .96, leap: [.14, .56, 2.3, 6], armor: [.14, .6], hits: [hit(.57, 430, { r: 3, arc: 6.3, k: 'launch', up: 8.2, stop: .15, ground: 1, crush: 1 })] },
    lunge: { n: 'Lunge', say: 'Crosses the yard in one thrust.', an: 'lunge', cd: 7, dur: .7, on: .36, off: .62, go: [.14, .34, 5.6], rush: 1, hits: [hit(.17, 300, { r: 2, arc: 1.2, k: 'hurt', stun: .7, push: 5, stop: .1, w: .2 })] },
    quake: { n: 'Quake', say: 'Strikes the floor. Everyone near falls.', an: 'chop', cd: 9, dur: 1.1, on: .66, off: .95, armor: [.1, .5], hits: [hit(.46, 400, { r: 4.2, arc: 6.3, k: 'launch', up: 7, stop: .14, ground: 1 })] },
    ult: { n: 'Nine Strokes', say: 'Needs full spirit.', an: 'ult', dur: 1.95, on: 1.9, off: 1.9, go: [.24, .36, 3], armor: [0, 1.9], ult: 1, hits: [hit(.36, 160, { r: 2.6, arc: 2.6, k: 'hold', push: 0, crush: 1, stop: .16 }), ...flurry(7, .56, .1, 110, { r: 6, arc: 6.3, k: 'hold', push: 0, stop: .02, crush: 1 }), hit(1.5, 620, { r: 6, arc: 6.3, k: 'knock', push: 10, stop: .2, crush: 1 })] },
  };
  for (const id in MOVES) MOVES[id].id = id;
  // len: blade length for the eye; reach is added to every hit; sp speeds every swing; two: both hands on it
  const WEAPONS = {
    sword: { n: 'Sword', len: 1.15, reach: 0, sp: 1, dmg: 1, chain: ['cutL', 'cutR', 'thrust', 'chop'], skills: ['rise', 'kick', 'whirl', 'sky'], say: 'Does everything well. Four cuts, the last throws them.' },
    spear: { n: 'Spear', len: 1.75, reach: .75, sp: .95, dmg: .95, two: .55, chain: ['thrust', 'thrust', 'sweep'], skills: ['rise', 'lunge', 'whirl', 'sky'], say: 'Longest reach. Keep them at the point.' },
    twin: { n: 'Twin knives', len: .55, reach: -.15, sp: 1.08, dmg: 1, pair: 1, chain: ['jabR', 'jabL', 'jabR', 'jabL', 'cross'], skills: ['rise', 'lunge', 'whirl', 'kick'], say: 'Fastest hands and the longest chains. Short reach.' },
    hammer: { n: 'Maul', len: 1.2, reach: .1, sp: .92, dmg: .94, two: .4, chain: ['heave', 'heaveR', 'drop'], skills: ['rise', 'bash', 'quake', 'sky'], say: 'Slow, but light cuts will not stop it.' },
    great: { n: 'Great blade', len: 1.6, reach: .45, sp: .95, dmg: 1.05, two: .3, chain: ['cutL', 'heaveR', 'drop'], skills: ['rise', 'lunge', 'whirl', 'sky'], say: 'Wide, heavy, and longer than your sword.' },
  };
  // the ladder; lv 0 to 1 is how fast and clever they are
  const RIVALS = [
    { id: 'reed', n: 'Reed', w: 'sword', lv: .12, hp: .8, col: '#f0533a', say: 'Swings first, thinks later.' },
    { id: 'pike', n: 'Pike', w: 'spear', lv: .28, hp: .85, col: '#e08a1e', say: 'Will not let you near.' },
    { id: 'snip', n: 'Snip', w: 'twin', lv: .42, hp: .9, col: '#c23bd0', say: 'Two knives and no patience.' },
    { id: 'boulder', n: 'Boulder', w: 'hammer', lv: .44, hp: .82, col: '#8a6a4a', say: 'Nothing makes Boulder flinch.' },
    { id: 'umber', n: 'Old Umber', w: 'great', lv: .62, hp: .85, col: '#d3202f', say: 'Has never lost in this yard.' },
  ];
  // the combo school: hits that must follow one another without letting the dummy recover
  const LESSONS = [
    { n: 'Four cuts', say: 'Tap Attack four times.', steps: ['cutL', 'cutR', 'thrust', 'chop'] },
    { n: 'Up and down', say: 'Lift them, then follow into the air.', steps: ['rise', 'air1', 'air2', 'air3'] },
    { n: 'Against the wall', say: 'Kick them flat and run after them.', wall: 1, steps: ['kick', 'cutL', 'cutR', 'thrust', 'chop'] },
    { n: 'Cut and lift', say: 'A cut that lands turns into a skill at once.', steps: ['cutL', 'cutR', 'rise', 'air1', 'air2', 'air3', 'sky'] },
    { n: 'Wall and sky', say: 'Do not finish the chain. Lift them off the wall.', wall: 1, steps: ['kick', 'cutL', 'cutR', 'thrust', 'rise', 'air1', 'air2', 'air3', 'sky'] },
    { n: 'The long one', say: 'Everything you have, in one breath.', wall: 1, steps: ['cutL', 'cutR', 'kick', 'cutL', 'cutR', 'whirl', 'cutL', 'rise', 'air1', 'air2', 'air3', 'sky', 'kick', 'cutL', 'cutR', 'thrust', 'chop'] },
  ];
  root.LESSONS = LESSONS; root.MOVES = MOVES; root.WEAPONS = WEAPONS; root.RIVALS = RIVALS; if (typeof module !== 'undefined') module.exports = { MOVES, WEAPONS, RIVALS, LESSONS };
})(typeof window === 'undefined' ? globalThis : window);
