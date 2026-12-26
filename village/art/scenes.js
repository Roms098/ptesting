// Who meets whom. Used by the page and by the seed finder, so both see the same fight.
const SCENES = {
  duel: F => { F.wide = 1.9; F.add({ side: 0, x: -2.1, y: 0, face: 1.57, held: 'fork', who: 301, skill: .5, bold: .6, home: [-1, 0] }); F.add({ side: 1, x: 2.1, y: .2, face: -1.57, held: 'axe', kind: 'raider', skill: .5, bold: .62, home: [1, 0] }); },
  night: F => { F.night = 1; F.wide = 4.4;
    F.add({ side: 0, x: -3.5, y: .1, face: 1.57, held: 'bow', kind: 'archer', skill: .8, bold: .7, fit: .8, ki: 1, rank: 2, home: [-1, 0] });
    F.add({ side: 0, x: -2.2, y: 1.5, face: 1.57, held: 'spear', shield: 'round', kind: 'shield', skill: .5, bold: .6, home: [-1, 0] });
    F.add({ side: 1, x: 4.4, y: -.6, face: -1.57, held: 'axe', kind: 'raider', skill: .4, bold: .5, home: [1, 0] });
    F.add({ side: 1, x: 5.3, y: .5, face: -1.57, held: 'club', shield: 'door', kind: 'doorman', skill: .4, bold: .5, home: [1, 0] });
    F.add({ side: 1, x: 5, y: 1.8, face: -1.57, held: 'axe', kind: 'raider', skill: .4, bold: .55, home: [1, 0] });
  },
  wake: F => {
    F.add({ side: 0, x: -2.2, y: .2, face: 1.57, held: 'sickle', kind: 'hero', skill: .62, bold: .85, fit: .8, spark: 10, rank: 3, home: [-1, 0] });
    F.add({ side: 0, x: -1.5, y: 1.9, face: 1.57, held: 'shovel', who: 406, age: 44, skill: .35, bold: .5, home: [-1, 0] });
    F.add({ side: 0, x: -1.7, y: -1.6, face: 1.57, held: 'spear', shield: 'round', who: 203, age: 38, skill: .4, bold: .55, home: [-1, 0] });
    F.add({ side: 1, x: 3.1, y: .1, face: -1.57, held: 'axe', shield: 'round', kind: 'reaver', skill: .72, bold: .9, fit: .8, ki: .8, rank: 2, home: [1, 0] });
    F.add({ side: 1, x: 2.1, y: -1.8, face: -1.57, held: 'club', shield: 'door', kind: 'doorman', skill: .35, bold: .45, home: [1, 0] });
    F.add({ side: 1, x: 2.2, y: 1.8, face: -1.57, held: 'axe', kind: 'raider', skill: .4, bold: .5, home: [1, 0] });
  },
};
if (typeof module !== 'undefined') module.exports = SCENES;
