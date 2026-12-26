// The people of Ashwick, their enemies, and the places of the county. Only facts here.
// One weapon for life each, so one set of pictures each. spark: could be the chosen one (town.js picks one a village); the number is how many seconds that person can hold an aura.
const FOLK = [
  { id: 'wystan', name: 'Wystan', age: 22, gift: 'aura', held: 'sickle', skill: .55, bold: .85, fit: .8, says: 'You. The gravedigger\'s son. You were dead for an hour.' },
  { id: 'garrick', name: 'Garrick', age: 44, gift: 'smith', held: 'axe', skill: .42, bold: .72, fit: .7, says: 'Smith. Talks little, hits once.' },
  { id: 'hild', name: 'Hild', age: 26, woman: 1, gift: 'keen', held: 'bow', skill: .5, bold: .55, fit: .7, spark: 6, says: 'Hunts the east wood. Counts her arrows twice.' },
  { id: 'tam', name: 'Tam', age: 19, gift: 'strong', held: 'fork', skill: .26, bold: .48, fit: .85, spark: 5, says: 'Garrick\'s son. Says he is not afraid.' },
  { id: 'marta', name: 'Marta', age: 31, woman: 1, gift: 'calm', held: 'spear', shield: 'round', skill: .38, bold: .62, fit: .65, spark: 7, says: 'Buried her husband on the first night. Took his shield.' },
  { id: 'oswin', name: 'Oswin', age: 52, gift: 'hardy', held: 'spear', shield: 'round', skill: .5, bold: .66, fit: .45, says: 'Was a soldier once. His knees remember it.' },
  { id: 'bram', name: 'Bram', age: 35, gift: 'strong', held: 'axe', shield: 'round', skill: .36, bold: .6, fit: .6, says: 'Woodcutter. Sings when it goes badly.' },
  { id: 'joss', name: 'Joss', age: 18, gift: 'quick', held: 'bow', skill: .3, bold: .42, fit: .8, says: 'Shoots well at pears.' },
  { id: 'edda', name: 'Edda', age: 40, woman: 1, gift: 'hardy', held: 'shovel', skill: .3, bold: .7, fit: .6, says: 'Walked here with a shovel. Will not say from where.' },
  { id: 'corin', name: 'Corin', age: 28, gift: 'calm', held: 'spear', skill: .46, bold: .58, fit: .7, says: 'Left another village too early. Will not do it twice.' },
  { id: 'sib', name: 'Sib', age: 23, woman: 1, gift: 'quick', held: 'fork', skill: .3, bold: .64, fit: .8, says: 'Laughs at bad times.' },
  { id: 'dunstan', name: 'Dunstan', age: 47, gift: 'green', held: 'hoe', skill: .32, bold: .56, fit: .55, says: 'Can make anything grow, even here.' },
  { id: 'rafe', name: 'Rafe', age: 30, gift: 'keen', held: 'spear', shield: 'round', skill: .44, bold: .5, fit: .7, says: 'Was with the raiders for one week. Tells everyone.' },
  { id: 'nell', name: 'Nell', age: 36, woman: 1, gift: 'quick', held: 'bow', skill: .46, bold: .52, fit: .6, says: 'Poacher. The lord who wanted her hand is dead.' },
];
// More bodies: for those who are born here, and for the men a place sends us. People are made from them in kin.js and realm.js.
const BODIES = { heir_m1: { held: 'axe', shield: 'round' }, heir_m2: { held: 'spear' }, heir_w1: { held: 'bow', woman: 1 }, heir_w2: { held: 'spear', shield: 'round', woman: 1 }, child_m: { held: 'club', child: 1 }, child_w: { held: 'club', child: 1, woman: 1 }, levy_fork: { held: 'fork' }, levy_spear: { held: 'spear', shield: 'round' }, levy_bow: { held: 'bow' } };
// Whoever is not in the list above: the state of the game puts them here (Kin.meet), so that everybody can be asked for by id.
const BORN = {}, personOf = id => Object.hasOwn(BORN, id) ? BORN[id] : FOLK.find(p => p.id === id), lookOf = id => personOf(id)?.look || id;
const START = 8; // Wystan and the first seven; the others come down the road
const RAIDERS = {
  raider: { held: 'axe', skill: .3, bold: .45, fit: .6 },
  spearman: { held: 'spear', skill: .34, bold: .45, fit: .6 },
  doorman: { held: 'club', shield: 'door', skill: .32, bold: .46, fit: .5 },
  bowman: { held: 'bow', skill: .34, bold: .36, fit: .5 },
  reaver: { held: 'axe', shield: 'round', skill: .55, bold: .8, fit: .75, hp: 1.35, tough: .8 },
  captain: { held: 'axe', shield: 'round', skill: .74, bold: 1, fit: .9, hp: 2.2, tough: .62, ki: 1, kiMax: 1, well: 14, rank: 3 },
  // the Empire: paid, drilled, in iron
  footman: { held: 'spear', shield: 'round', skill: .46, bold: .55, fit: .65, tough: .9 },
  archer: { held: 'bow', skill: .46, bold: .45, fit: .6 },
  knight: { held: 'axe', shield: 'round', skill: .64, bold: .82, fit: .75, hp: 1.35, tough: .72 },
  // the wild: they hold no place and pay no tax. Out in the woods, away from every road. big: how much room a body takes; beast: never kneels
  goblin: { held: 'knife', skill: .44, bold: .4, fit: .9, hp: .7, big: .75, wild: 1 },
  gobbow: { held: 'bow', skill: .42, bold: .3, fit: .85, hp: .6, big: .75, wild: 1 },
  orc: { held: 'cleaver', skill: .56, bold: .85, fit: .8, hp: 1.8, tough: .74, big: 1.2, wild: 1 },
  orclord: { held: 'great', skill: .74, bold: 1, fit: .9, hp: 3, tough: .6, big: 1.3, wild: 1 },
  troll: { held: 'trunk', skill: .5, bold: 1, fit: .85, hp: 7.5, tough: .6, big: 2, wild: 1, beast: 1 },
  marshal: { held: 'axe', shield: 'round', skill: .8, bold: 1, fit: .92, hp: 2.4, tough: .56, ki: 1, kiMax: 1, well: 16, rank: 3 },
};
// The county. who: bandit, empire or free (a village that belongs to nobody). men: who stands there. fort: 0 broken stakes, 1 palisade, 2 strong wall. gives: food, wood, iron a season. join: this many people come to you.
const PLACES = {
  ashwick: { name: 'Ashwick', at: [150, 470], near: ['mill', 'fenwick'], who: 'ours', gives: {}, say: 'Home. Eight people and a bell.' },
  mill: { name: 'Low Mill', at: [66, 408], near: ['ashwick', 'harrow'], who: 'bandit', fort: 0, level: 1, men: ['raider', 'raider', 'raider'], gives: { food: 4 }, say: 'Bandits sleep in the mill and burn the sacks to keep warm.' },
  fenwick: { name: 'Fenwick', at: [244, 408], near: ['ashwick', 'saltreed', 'harrow'], who: 'free', price: 8, join: 1, gives: { food: 2 }, say: 'A free village. They will follow whoever feeds them.' },
  harrow: { name: 'Harrow Camp', at: [138, 336], near: ['mill', 'fenwick', 'ford', 'pit'], who: 'bandit', fort: 0, level: 2, men: ['raider', 'doorman', 'raider', 'spearman', 'bowman'], gives: { wood: 5 }, join: 1, say: 'Tents in the wood. They keep a prisoner.' },
  saltreed: { name: 'Saltreed', at: [280, 322], near: ['fenwick', 'ford', 'hollin'], who: 'free', price: 14, join: 1, gives: { food: 4 }, say: 'Fishers and salt burners. They have seen lords come and go.' },
  ford: { name: 'Stoneford', at: [208, 248], near: ['harrow', 'saltreed', 'hollin', 'crow'], who: 'empire', fort: 1, level: 4, men: ['footman', 'footman', 'archer', 'footman', 'archer', 'footman'], gives: { food: 3 }, say: 'The Empire takes toll at the bridge. Six men in iron hats.' },
  pit: { name: 'The Iron Pit', at: [54, 238], near: ['harrow', 'crow'], who: 'empire', fort: 1, level: 5, men: ['footman', 'footman', 'archer', 'knight', 'footman', 'footman', 'archer'], gives: { iron: 2 }, join: 1, say: 'Our people dig here for the Empire.' },
  crow: { name: 'Crow Tower', at: [118, 164], near: ['ford', 'pit', 'varn'], who: 'bandit', fort: 1, level: 7, men: ['doorman', 'raider', 'spearman', 'captain', 'raider', 'bowman', 'reaver', 'raider', 'bowman'], gives: { wood: 3, food: 3 }, join: 1, say: 'The Red Captain lives here. He killed you once.' },
  hollin: { name: 'Hollin', at: [264, 166], near: ['saltreed', 'ford', 'varn'], who: 'empire', fort: 2, level: 7, men: ['footman', 'footman', 'knight', 'archer', 'footman', 'archer', 'footman', 'knight'], gives: { food: 8 }, join: 1, say: 'A market town with full barns. The Empire counts every sack.' },
  varn: { name: 'Caer Varn', at: [180, 104], near: ['crow', 'hollin'], who: 'empire', fort: 2, level: 9, men: ['footman', 'knight', 'footman', 'archer', 'marshal', 'archer', 'footman', 'footman', 'knight', 'archer', 'footman'], gives: {}, say: 'The Marshal\'s castle. Whoever holds it holds the county.' },
};
// Lairs of the wild, off the roads. They are no places of the map: nobody holds them, they are only cleared, and after a time something moves in again. Where they lie is in county.js.
const NESTS = {
  hollow: { name: 'Goblin Hollow', level: 1, men: ['goblin', 'goblin', 'gobbow', 'goblin'], gives: { food: 4, iron: 2, hide: 2 }, say: 'Small eyes behind every stump. They steal hens, and once a child.' },
  foxes: { name: 'The Fox Holes', level: 2, men: ['goblin', 'goblin', 'gobbow', 'goblin', 'goblin', 'gobbow'], gives: { food: 6, iron: 2, hide: 2 }, say: 'Holes in a green bank. Something laughs in there.' },
  stones: { name: 'The Troll Stones', level: 3, men: ['troll'], gives: { food: 2, iron: 6, hide: 5 }, say: 'Old stones in a ring. One of them breathes.' },
  warren: { name: 'The Warren', level: 4, men: ['goblin', 'goblin', 'orc', 'gobbow', 'goblin', 'gobbow', 'goblin', 'orc'], gives: { food: 9, iron: 4, hide: 3 }, say: 'Two orcs keep a whole pack of goblins, with a whip.' },
  barrow: { name: 'Barrow Field', level: 5, men: ['orc', 'orc', 'gobbow', 'orc', 'orc', 'gobbow'], gives: { food: 5, iron: 8, hide: 3 }, say: 'Orcs dig in the graves of dead kings for iron.' },
  den: { name: 'The Chief\'s Fire', level: 6, men: ['orclord', 'orc', 'orc', 'gobbow', 'orc', 'goblin', 'orc', 'gobbow', 'orc'], gives: { food: 10, iron: 12, hide: 6 }, say: 'Their own orcs go quiet when the chief walks by.' },
  fell: { name: 'Black Fell', level: 8, men: ['troll', 'orc', 'orc', 'troll', 'gobbow', 'gobbow'], gives: { food: 6, iron: 14, hide: 9 }, say: 'Two trolls. The orcs throw them meat and keep away.' },
};
if (typeof module !== 'undefined') module.exports = { FOLK, BODIES, BORN, personOf, lookOf, START, RAIDERS, PLACES, NESTS }; else Object.assign(window, { FOLK, BODIES, BORN, personOf, lookOf, START, RAIDERS, PLACES, NESTS });
