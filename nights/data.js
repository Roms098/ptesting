// Lists, prices and words. Metres and seconds.
(root => {
  const RANKS = [ // renown needed, name, what it brings
    { at: 0, n: 'Farmhand', d: '', men: 0 }, { at: 30, n: 'Levy', d: 'Two spearmen follow you now. Give them orders.', men: 2 }, { at: 95, n: 'Soldier', d: 'Corin joins, and one more levy.', ally: 'corin', men: 3 },
    { at: 190, n: 'Veteran', d: 'You lead five levies, and carry one more bandage.', band: 1, men: 5 }, { at: 330, n: 'Sergeant', d: 'Old Oswin joins with his shield. Six levies.', ally: 'oswin', men: 6 }, { at: 700, n: 'Captain of Ashwick', d: 'Eight levies march behind you.', band: 1, men: 8 }];
  const MEN = [{ at: 0, n: 'Recruit' }, { at: 2, n: 'Soldier' }, { at: 5, n: 'Veteran' }, { at: 9, n: 'Sergeant' }]; // by their own kills
  const KIND = {
    wystan: { hp: 100, speed: 3.5, big: 1 },
    goblin: { hp: 52, dmg: 11, speed: 2.9, reach: 1.15, wind: .52, hit: .14, back: .6, big: .85, xp: 10, leap: 1, voice: 'goblin' },
    gobbow: { hp: 36, dmg: 11, speed: 2.3, bow: 1, wind: 1.05, hit: .06, back: 1.1, big: .85, xp: 12, voice: 'goblin' },
    raider: { hp: 100, dmg: 17, speed: 2.7, reach: 1.4, wind: .56, hit: .16, back: .62, big: 1, xp: 16, man: 1 },
    doorman: { hp: 115, dmg: 17, speed: 2.1, reach: 1.35, wind: .62, hit: .17, back: .75, big: 1.05, xp: 20, shield: 1, man: 1 },
    orclord: { hp: 1250, dmg: 24, speed: 2.1, reach: 2.1, wind: .8, hit: .2, back: .85, big: 1.35, xp: 90, boss: 'The Orc Lord', poise: 190, voice: 'roar' },
    captain: { hp: 1800, dmg: 25, speed: 2.7, reach: 1.95, wind: .6, hit: .18, back: .6, big: 1.2, xp: 180, boss: 'The Red Captain', poise: 230, man: 1 },
    hild: { hp: 90, dmg: 13, speed: 3.3, bow: 1, wind: .8, hit: .06, back: 1.0, big: 1, name: 'Hild' },
    corin: { hp: 110, dmg: 12, speed: 3.2, reach: 1.9, wind: .42, hit: .15, back: .8, big: 1, thrust: 1, name: 'Corin' },
    levy_spear: { hp: 70, dmg: 8, speed: 3.2, reach: 1.85, wind: .48, hit: .15, back: .9, big: 1, thrust: 1, levy: 1 },
    levy_bow: { hp: 50, dmg: 7, speed: 3.2, bow: 1, wind: .95, hit: .06, back: 1.2, big: 1, levy: 1 },
    oswin: { hp: 150, dmg: 12, speed: 2.9, reach: 1.6, wind: .46, hit: .16, back: .8, big: 1, thrust: 1, shield: 1, name: 'Oswin' } };
  const BOONS = [
    { id: 'edge', n: 'Whetted sword', d: 'Your blows hurt a fifth more.', ic: 'sword' }, { id: 'coat', n: 'Quilted coat', d: 'You take a fifth less harm.', ic: 'shield' }, { id: 'lungs', n: 'Long breath', d: 'Breath comes back much faster.', ic: 'roll' },
    { id: 'well', n: 'Deep aura', d: 'Aura burns half as long again.', ic: 'aura' }, { id: 'quiver', n: 'Full quiver', d: 'Six more arrows, and they hit harder.', ic: 'bow' }, { id: 'drill', n: 'Drilled soldiers', d: 'Your soldiers hit a third harder.', ic: 'men' }];
  // y falls as you walk up the picture. e: [kind, x from the road, y]
  const LEVELS = [
    { id: 'wood', name: 'The black wood', w: 12.4, h: 70, start: 56, half: 4.5, music: 'night', enc: [
      { y: 47, e: [['goblin', -1.4, 47], ['goblin', 1.6, 46], ['goblin', .2, 44.4]], tell: 'hild' },
      { y: 37.5, e: [['goblin', -2, 37.8], ['goblin', 2, 37.4], ['goblin', 0, 36], ['gobbow', -3, 34], ['gobbow', 3, 34.6], ['goblin', -1.2, 33.4], ['goblin', 1.3, 33]], gift: 1 },
      { y: 27.5, e: [['goblin', -1.6, 28], ['goblin', 1.4, 28.4], ['goblin', 0, 26], ['goblin', -2.8, 26], ['goblin', 2.8, 25.6], ['gobbow', -3.2, 24], ['goblin', -1.2, 23.6], ['goblin', 1.4, 23.2], ['goblin', 0, 22.4]] },
      { y: 18, e: [['goblin', -2.4, 18.4], ['goblin', 2.4, 18.4], ['goblin', -.8, 17], ['goblin', .9, 16.6], ['gobbow', -3.4, 14.8], ['gobbow', 3.4, 14.4], ['gobbow', 0, 13.8], ['goblin', -2, 15.2], ['goblin', 2, 15], ['goblin', 0, 15.4], ['goblin', 3.2, 16.6]], gift: 1 },
      { y: 8, boss: 1, e: [['orclord', 0, 7], ['goblin', -2.6, 8.6], ['goblin', 2.6, 8.6], ['goblin', -3.4, 6.6], ['goblin', 3.4, 6.6]], gift: 1 }] },
    { id: 'town', name: 'Ashwick burns', w: 14.6, h: 62, start: 48, half: 3.7, music: 'battle', enc: [
      { y: 39.5, e: [['raider', -1.6, 40], ['raider', 1.6, 39.4], ['raider', 0, 37.6], ['raider', -2.8, 37.4], ['raider', 2.8, 37.2], ['raider', -1.4, 36], ['raider', 1.4, 35.8], ['raider', 0, 35]] },
      { y: 29.5, e: [['doorman', -1, 30], ['doorman', 1.2, 29.8], ['raider', -2.6, 28.4], ['raider', 2.6, 28.4], ['raider', 0, 27.4], ['raider', -1.4, 26.4], ['raider', 1.4, 26.2], ['raider', -3, 26], ['raider', 3, 25.8], ['doorman', 0, 30.4]], gift: 1 },
      { y: 19.5, e: [['doorman', 0, 20], ['doorman', -2, 19.6], ['doorman', 2, 19.6], ['raider', -3, 17.8], ['raider', 3, 17.8], ['raider', -1, 17], ['raider', 1, 17], ['raider', -2, 16], ['raider', 2, 16], ['raider', 0, 15.4], ['raider', -3, 15.2], ['raider', 3, 15.2]], gift: 1, tell: 'captain' },
      { y: 9.5, boss: 1, e: [['captain', 0, 8.6], ['doorman', -2.4, 8], ['doorman', 2.4, 8], ['raider', -3.2, 6.8], ['raider', 3.2, 6.8]] }] }];
  const road = (lv, y) => lv.w / 2 + (lv.id === 'wood' ? Math.sin(y * .24) * .85 : Math.sin(y * .2) * .3); // middle of the road in metres
  const STORY = {
    start: [['wystan', 'They burned the grain. They took my brother. And tonight they come back for the rest of us.'], ['wystan', 'The black wood is the only way home. There are eyes between the trees.']],
    hild: [['hild', 'You swing that sword like a hay fork. But you are still standing.'], ['hild', 'I have a bow and no home left. I will walk with you.']],
    gate: [['wystan', 'I can see the roofs of Ashwick from here. They are burning.'], ['hild', 'Then stop looking, and run.']],
    captain: [['captain', 'One farmer with a sword. Is that all Ashwick has left to send me?'], ['wystan', 'No. I brought soldiers.']],
    end: [['captain', 'Hah. Killed... by a farmer.'], ['wystan', 'Put out the fires. Count the living. Tomorrow we build it again.']] };
  const out = { RANKS, MEN, KIND, BOONS, LEVELS, STORY, road }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
