// The people of Ashwick, the raiders, and the ten nights. Only facts here.
// One weapon for life each, so one set of pictures each. spark: could be the chosen one (town.js picks one a village); the number is how many seconds that person can hold an aura.
const FOLK = [
  { id: 'wystan', name: 'Wystan', age: 22, held: 'sickle', skill: .55, bold: .85, fit: .8, says: 'You. The gravedigger\'s son. You were dead for an hour.' },
  { id: 'garrick', name: 'Garrick', age: 44, held: 'axe', skill: .42, bold: .72, fit: .7, says: 'Smith. Talks little, hits once.' },
  { id: 'hild', name: 'Hild', age: 26, held: 'bow', skill: .5, bold: .55, fit: .7, spark: 6, says: 'Hunts the east wood. Counts her arrows twice.' },
  { id: 'tam', name: 'Tam', age: 19, held: 'fork', skill: .26, bold: .48, fit: .85, spark: 5, says: 'Garrick\'s son. Says he is not afraid.' },
  { id: 'marta', name: 'Marta', age: 31, held: 'spear', shield: 'round', skill: .38, bold: .62, fit: .65, spark: 7, says: 'Buried her husband on the first night. Took his shield.' },
  { id: 'oswin', name: 'Oswin', age: 52, held: 'spear', shield: 'round', skill: .5, bold: .66, fit: .45, says: 'Was a soldier once. His knees remember it.' },
  { id: 'bram', name: 'Bram', age: 35, held: 'axe', shield: 'round', skill: .36, bold: .6, fit: .6, says: 'Woodcutter. Sings when it goes badly.' },
  { id: 'joss', name: 'Joss', age: 18, held: 'bow', skill: .3, bold: .42, fit: .8, says: 'Shoots well at pears.' },
  { id: 'edda', name: 'Edda', age: 40, held: 'shovel', skill: .3, bold: .7, fit: .6, says: 'Walked here with a shovel. Will not say from where.' },
  { id: 'corin', name: 'Corin', age: 28, held: 'spear', skill: .46, bold: .58, fit: .7, says: 'Left another village too early. Will not do it twice.' },
  { id: 'sib', name: 'Sib', age: 23, held: 'fork', skill: .3, bold: .64, fit: .8, says: 'Laughs at bad times.' },
  { id: 'dunstan', name: 'Dunstan', age: 47, held: 'hoe', skill: .32, bold: .56, fit: .55, says: 'Can make anything grow, even here.' },
  { id: 'rafe', name: 'Rafe', age: 30, held: 'spear', shield: 'round', skill: .44, bold: .5, fit: .7, says: 'Was with the raiders for one week. Tells everyone.' },
  { id: 'nell', name: 'Nell', age: 36, held: 'bow', skill: .46, bold: .52, fit: .6, says: 'Poacher. The lord who wanted her hand is dead.' },
];
const START = 8; // Wystan and the first seven; the others come down the road
const RAIDERS = {
  raider: { held: 'axe', skill: .3, bold: .45, fit: .6 },
  spearman: { held: 'spear', skill: .34, bold: .45, fit: .6 },
  doorman: { held: 'club', shield: 'door', skill: .32, bold: .46, fit: .5 },
  bowman: { held: 'bow', skill: .34, bold: .36, fit: .5 },
  reaver: { held: 'axe', shield: 'round', skill: .55, bold: .8, fit: .75, hp: 1.35, tough: .8 },
  captain: { held: 'axe', shield: 'round', skill: .74, bold: 1, fit: .9, hp: 2.2, tough: .62, ki: 1, kiMax: 1, well: 14, rank: 3 },
};
// [second they come out of the wood, who]
const NIGHTS = [
  { say: 'Three men on the road. They think we are finished.', come: [[0, 'raider', 'raider', 'raider']] },
  { say: 'Five. One has a door for a shield.', come: [[0, 'raider', 'doorman', 'raider'], [14, 'raider', 'raider']] },
  { say: 'They bring a bow tonight.', come: [[0, 'raider', 'spearman', 'raider'], [12, 'doorman', 'bowman', 'raider']] },
  { say: 'Eight, in two bands.', come: [[0, 'doorman', 'raider', 'spearman', 'raider'], [16, 'raider', 'bowman', 'raider', 'doorman']] },
  { say: 'A reaver walks in front. Iron from head to knee.', come: [[0, 'raider', 'reaver', 'raider', 'raider'], [15, 'spearman', 'bowman', 'raider']] },
  { say: 'Ten. They are done with being careful.', come: [[0, 'doorman', 'doorman', 'raider', 'spearman'], [12, 'raider', 'bowman', 'raider'], [26, 'raider', 'raider', 'bowman']] },
  { say: 'Two reavers, one after the other.', come: [[0, 'raider', 'reaver', 'spearman', 'raider'], [18, 'raider', 'reaver', 'bowman', 'raider']] },
  { say: 'They bring many bows. Stay near the wall.', come: [[0, 'doorman', 'doorman', 'raider', 'bowman', 'bowman'], [16, 'raider', 'spearman', 'doorman', 'raider', 'bowman']] },
  { say: 'His whole band, without him. He wants to see how we do it.', come: [[0, 'raider', 'reaver', 'doorman', 'spearman', 'raider'], [15, 'raider', 'bowman', 'raider', 'bowman'], [30, 'reaver', 'raider', 'spearman']] },
  { say: 'The Red Captain comes himself.', come: [[0, 'raider', 'doorman', 'spearman', 'raider'], [12, 'bowman', 'raider', 'reaver', 'bowman'], [26, 'raider', 'captain', 'raider', 'spearman']] },
];
if (typeof module !== 'undefined') module.exports = { FOLK, START, RAIDERS, NIGHTS }; else Object.assign(window, { FOLK, START, RAIDERS, NIGHTS });
