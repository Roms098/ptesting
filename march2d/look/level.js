// The level in metres, y up. The game walks on it and art/world.py builds the same places in Blender.
(root => {
  const LEVEL = {
    w: 216, start: [3, 0], low: -3.5, high: 12.5,
    // solid ground: each piece runs from point to point; between two pieces is a gap
    ground: [[[-4, 0], [18, 0], [24, 1], [30, 1]], [[32, 1], [44, 1], [47, 2], [58, 2], [66, 0], [128, 0], [134, 1.2], [139, 1.2]], [[152, 1.2], [192, 1.2], [194, 2], [220, 2]]],
    // things to stand on from above only
    plats: [[12.6, 1.05, 16.4, 1.15, 'trunk'], [34.4, 2.3, 35.8, 2.3, 'rock'], [36.6, 3.8, 40.4, 3.8, 'stand'],
      [67.2, 1.5, 69.2, 1.5, 'hay'], [69.7, 3.1, 74, 5.6, 'roof'], [74, 5.6, 78.3, 3.1, 'roof'], [80.7, 3.6, 84.6, 5.9, 'roof'], [84.6, 5.9, 88.5, 3.6, 'roof'], [90.2, 3.3, 94.4, 3.3, 'scaffold'], [96.4, 3.9, 101.5, 6.8, 'roof'], [101.5, 6.8, 106.6, 3.9, 'roof'], [108.4, 1.5, 110, 1.5, 'crates'], [115, 1.6, 119, 1.6, 'scaffold'],
      [139, 1.2, 143, 1.2, 'bridge'], [144.6, 1.2, 147.6, 1.2, 'bridge'], [149.2, 1.2, 152, 1.2, 'bridge'],
      [156.6, 2.8, 159.6, 2.8, 'scaffold'], [160, 4.4, 162.6, 4.4, 'scaffold'], [162.8, 5.9, 165.6, 5.9, 'scaffold'], [180.6, 2.8, 185, 2.8, 'scaffold']],
    solids: [[166, 4.6, 6, 2.8, 'wall'], [215, 2, 3, 12, 'wall']],
    bars: [ // things that shut the road. hit: break it with blows; gate: opened by the winch
      { id: 'wagon', kind: 'hit', x: 86.4, y: 0, w: 1.6, h: 3.4, hp: 90 }, { id: 'gate', kind: 'gate', x: 168.6, y: 1.2, w: .5, h: 3.4 }],
    winch: { x: 169.4, y: 7.4, bar: 'gate' },
    cages: [{ x: 79.4, y: 0, men: ['spear', 'bow'] }, { x: 95.2, y: 0, men: ['spear', 'spear'] }, { x: 186.6, y: 1.2, men: ['bow', 'spear'] }],
    shrines: [{ x: 62.6, y: .85 }, { x: 111.6, y: 0 }, { x: 154.4, y: 1.2 }, { x: 189.6, y: 1.2 }],
    army: ['spear', 'spear', 'bow'],
    // the enemy, in war bands. a band wakes together
    bands: [
      { at: 20, men: [['goblin', 21.5]] }, { at: 26, men: [['goblin', 27.4], ['goblin', 29]] }, { at: 37, men: [['rbow', 38.6, 3.8], ['goblin', 40], ['goblin', 42]] },
      { at: 52, name: 'The black road', men: [['raider', 53], ['goblin', 54.4], ['goblin', 55.6], ['raider', 57], ['rbow', 59.4]] },
      { at: 76, men: [['rbow', 84.6, 5.9], ['goblin', 82], ['goblin', 84.2]] },
      { at: 92, name: 'Sickle market', men: [['raider', 91], ['raider', 92.4], ['rbow', 92.6, 3.3], ['raider', 93.8], ['rbow', 101.5, 6.8], ['goblin', 98], ['goblin', 99.4], ['raider', 101]] },
      { at: 120, name: 'The orc of Sickle', men: [['raider', 118.4], ['raider', 119.8], ['rbow', 117, 1.6], ['orc', 122.6], ['goblin', 124.4], ['goblin', 125.6], ['rbow', 127]] },
      { at: 145, men: [['rbow', 146.6], ['raider', 150.6]] },
      { at: 160, name: 'Under the red wall', wall: 1, men: [['raider', 159.4], ['raider', 161], ['raider', 162.8], ['rbow', 167, 7.4], ['rbow', 168.2, 7.4], ['rbow', 171, 7.4]] },
      { at: 180, name: 'The yard', men: [['raider', 177], ['raider', 178.4], ['rbow', 182.6, 2.8], ['raider', 180], ['goblin', 181.6], ['goblin', 183], ['orc', 185]] },
      { at: 203, name: 'The Red Captain', boss: 1, men: [['raider', 200.4], ['raider', 202], ['captain', 207]] }],
    fires: [[60.8, .7, 1], [71.6, 4.4, 1.6], [76.2, 4.2, 1.2], [83.2, 5, 1.2], [87.2, 1.5, 1.7], [98.6, 5.1, 1.7], [104.2, 5.2, 1.3], [113.4, 0, 1.2], [121, 0, .8], [136.4, 1.2, .8], [153.2, 1.2, .8], [164.6, 3.4, .5], [173.4, 3.6, .5], [179, 1.2, .9], [196, 3.2, .9], [203, 3.2, .9], [210.4, 3.2, .9]],
  };
  if (typeof module !== 'undefined') module.exports = LEVEL; else root.LEVEL = LEVEL;
})(this);
