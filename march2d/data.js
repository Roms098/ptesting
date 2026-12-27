// Numbers and words. Metres and seconds.
(root => {
  const RANKS = [ // renown needed, name, how many men you may lead
    { at: 0, n: 'Levy', men: 4, d: '' }, { at: 60, n: 'Soldier', men: 5, d: 'You may lead five men.' }, { at: 170, n: 'Veteran', men: 7, d: 'You may lead seven men.', hp: 15 },
    { at: 330, n: 'Sergeant', men: 9, d: 'You may lead nine men.', hp: 15 }, { at: 560, n: 'Captain of the Marches', men: 11, d: 'You may lead eleven men.', hp: 20 }];
  const MEN = [{ at: 0, n: 'Recruit' }, { at: 2, n: 'Soldier' }, { at: 4, n: 'Veteran' }, { at: 7, n: 'Sergeant' }]; // by their own kills
  // art: hit = picture in which the blow lands
  const KIND = {
    hero: { hp: 100, speed: 4.6, w: .28, h: 1.75 },
    spear: { hp: 62, dmg: 9, speed: 3.6, reach: 1.75, wind: .42, back: .75, w: .26, h: 1.75, hit: 4, shield: .55, man: 1 },
    bow: { hp: 42, dmg: 9, speed: 3.5, range: 13, wind: .9, back: .8, w: .26, h: 1.75, hit: 6, man: 1 },
    goblin: { hp: 34, dmg: 9, speed: 3.7, reach: 1.05, wind: .46, back: .7, w: .24, h: 1.3, hit: 5, xp: 6, voice: 'goblin' },
    raider: { hp: 62, dmg: 13, speed: 2.9, reach: 1.3, wind: .55, back: .75, w: .28, h: 1.8, hit: 5, shield: .5, man: 1, xp: 11 },
    rbow: { hp: 40, dmg: 10, speed: 2.8, range: 13, wind: 1.05, back: .9, w: .26, h: 1.75, hit: 6, man: 1, xp: 10 },
    orc: { hp: 300, dmg: 24, speed: 2.1, reach: 2.1, wind: .8, back: 1, w: .5, h: 2.3, hit: 7, poise: 110, xp: 50, voice: 'roar', sweep: 1 },
    captain: { hp: 820, dmg: 22, speed: 2.9, reach: 2.1, wind: .62, back: .7, w: .42, h: 2.2, hit: 7, poise: 170, xp: 160, boss: 'The Red Captain', sweep: 1, man: 0 } };
  // seconds until the blow lands, whole time, harm, reach, step forward, first picture with the blade down
  const CUTS = { cut1: { a: .13, t: .36, d: 14, r: 1.75, go: 2.2, f: 4, n: 7 }, cut2: { a: .11, t: .34, d: 15, r: 1.75, go: 2.2, f: 3, n: 6 }, cut3: { a: .24, t: .56, d: 27, r: 2.0, go: 3.4, f: 5, n: 8, heavy: 1 }, air: { a: .08, t: .34, d: 17, r: 1.7, go: 0, f: 2, n: 5 } };
  const STORY = {
    start: [['wystan', 'They burned Sickle village and took our people. The Red Captain holds the keep behind it.'], ['hild', 'Four of us followed you. Give us orders and we will hold. Stand near us and we will not run.']],
    shrine: [['wystan', 'The blade is cold, and still it shines. What is this?'], ['hild', 'Aura. One in a thousand wakes it. Use it well. It burns out fast.']],
    gate: [['hild', 'The gate is shut, and their archers have the wall. We cannot climb in mail.'], ['wystan', 'Then I climb. Hold here under your shields until the gate opens.']],
    captain: [['captain', 'A levy with a borrowed sword. Is that what Ashwick sends me?'], ['wystan', 'No. Ashwick is standing behind me.']],
    end: [['captain', 'Hah. You stood in front... every time.'], ['wystan', 'Open the cells. We take everyone home.']] };
  const out = { RANKS, MEN, KIND, CUTS, STORY }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
