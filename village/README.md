# Ashwick Marches

A small county, four seasons a year. You are Wystan, the gravedigger's son. The Red Captain killed you and you got up again. Bandits hold the woods, the Empire holds the bridge, the iron and Caer Varn, and free villages follow whoever feeds them. Take Caer Varn and the county is yours. For the phone, sideways or upright, and for the computer. Plain static files, no build step: serve this folder and open `index.html`.

## The game

- **The county** is one open land, 236 by 370 metres, in real time. Ashwick lies in the south, Caer Varn in the north, with roads, a river, bridges, camps and free villages between them. Nothing opens another screen: you walk to a place and fight there.
- **The village:** Wystan walks under your left thumb; one big button does what fits the spot (Chop, Harvest, Build, Look, Talk), Run costs breath, Call brings everyone near along. Tap people or hold and drag a box to choose them, then tap a tree, field or house. A season is one day of two minutes: work, supper at the fire, sleep. The fog lifts where people walk, and seventeen things lie hidden, seven of them near home. Keys: WASD, Shift, E, C, M, P.
- **On the screen:** health, breath and stores on the left with the next task under them; hour, people, building, speed, pause and stores on the right with a round map; what Wystan holds at the bottom.
- **The map:** ten places. Choose one and press March: everyone with the work March follows Wystan along the road, and he walks by himself until you touch the stick. Every place can be reached from the start, but the far ones are strong. In a free village, give food at the fire and it joins you.
- **Work:** field, wood, forge, train, rest or march. Everybody eats, and whoever is on the road at dawn eats double and brings nothing in. Autumn gives most, winter gives nothing and burns wood. Bandits next door steal, and the Empire takes a tax every autumn until you hold Stoneford.
- **Hearts:** half food, enough or a feast; nothing, fair or hard dues from your places. Low hearts mean slow work and people who run early, high hearts the reverse.
- **Building:** you choose the place and people build it. Houses, storehouses and fields as many as you like; granary, training yard, healer's house, workshop and longhouse once.
- **Building takes time.** A house needs 80 seconds from one pair of hands, a longhouse 140; more hands make it shorter. Stones, posts, beams, scaffold, walls, rafters and roof go up one after the other, and a sign shows how long it still takes.
- **The smithy** makes blades, helmets, mail, boots, a sword, an axe, a spear, a bow and a battering ram, each from its own iron, wood and hides. Wystan can carry what was made for him.
- **The army:** pitchfork men, spearmen and bowmen can be hired. Spears and bows need a training yard. Everyone who fights is a recruit, a soldier or a veteran. The next tier asks for battles lived through, a bigger town, iron and wood (`TIERS` in `realm.js`).
- **Squads:** in a fight, tap Spears, Blades, Forks or Bows and then the ground. They go there and hold it. The four orders go to the chosen squad, or to everyone. Forts with a strong wall have a gate that must be broken.
- **Monsters** live off the roads: goblins, goblin bowmen, orcs, an orc chief and trolls, in seven lairs (`NESTS` in `folk.js`, `LAIR` in `county.js`). They fight to the death: they never kneel and never run, not even with a hand or foot gone. Nobody kneels to them either. A troll's trunk throws several people at once and he does not stop for a scratch. A cleared lair pays iron, hides and food and fills again after six seasons.
- **The chief's raid:** from the second year the wild comes to Ashwick too. While the chief lives he may lead it, and splits his band over up to four sides.
- **Arrows** are counted: 12 for a bowman, 18 for Wystan. At five they call out, at none they hit with the bow and gather arrows from the ground when it is quiet. A strong shot goes through one body into the next.
- **Horsemen** can be hired from the market town on. On Charge they ride through the enemy, turn and come again. A braced spear can stop them.
- **The horse** comes when Wystan whistles. On it he is almost three times as fast, and can ride people down.
- **Raids** come to Ashwick at any hour from the third season on. The bell rings, they plunder and set roofs on fire. Press Douse beside a burning house; a burnt one can be mended.
- **From village to city:** market town, walled town, city. Each step asks for people, buildings, places, wood and iron, and changes what Ashwick looks like: paving and stalls, a palisade, stone.
- **The family:** Wystan can marry. Children take a talent from a parent or are born with another one, and grow up in six seasons. If he falls, a grown heir can lead. After Caer Varn falls, an heir can go on eighteen years later.
- **The battle** begins about 20 metres from an enemy camp, where you stand. The sun waits while an enemy is awake. Walk with the left thumb; Cut, Dodge and Aura on the right; Follow, Charge, Hold line or Fall back for the others. In a closed line blows do less, and near Wystan people keep their nerve. The enemy stands at his posts and wakes when you come near, so draw him out a few at a time. When half are gone, a horn calls the rest. Every camp has a gate in the south and one at the back, for whoever walks round. Walk 25 metres away, or use the pause menu, to retreat. Keys: WASD or arrows, J or space, K, L, B, 1 2 3 4, Escape.
- **After it:** whoever kneels in a lost battle is a prisoner until you take that place. Beaten camps get one man back each season.
- **The Ledger:** a cold blue page only Wystan sees. Lives, beaten men, spared men and places are points. Points buy aura, linen, grain, people who join, and, for a high price, the last of the dead.
- **Aura:** a flame on the weapon, nowhere else. It is rare: Wystan, the Red Captain, the Marshal, and one hidden chosen person in each village, a different one each game. It is strong: it cuts deep, beats plain guards aside and frightens men. Turn it on and off. It drains while on. Each person can hold it for a different time (`spark` in `folk.js`, in seconds).
- **Wounds** stay. An axe or a lit blade can take a hand, a foot or a head. Blood can be hidden on the title page.
- **Giving up** depends on where a man stands: surrounded, cornered, lame, bleeding, out of breath, his leader dead, or your name for mercy.
- Once a battle Wystan gets up again. If he dies twice, you can try the same battle again. People who are on the road at dawn eat double and do not heal.

## Files

- `fight.js` how one person fights, `battle.js` one attack on a camp, `town.js` seasons, map, points and the saved game, `folk.js` people, enemies and places
- `kin.js` families and talents, `realm.js` soldiers, tiers, the hero's skills and the town's steps, `raid.js` raids, fire, children and the horse
- `county.js` where everything in the county stands, `land.js` the land (trees, water, finding a way), `village.js` the village, the march and the fights in real time, `view.js` its picture, `icons.js` the signs on the buttons
- `rooms.js` the inside of every house: what stands where, what blocks the way, what can be done there. `art/rooms.html` paints from the same lists. Tap a house, press Enter beside it, or walk against its door to go in; people sleep in the beds at night
- `moves.js` which picture shows each moment of a body, and where bodies are drawn between two steps of the clock (60 a second in a fight). `art/bake.js` reads the same lists, so after changing them paint everybody again
- `draw.js` the picture of the county map and of fighters, `sound.js` sound, `main.js` screens and hands
- `pics/` pictures made by the tools in `art/`, `sound/` recorded sounds, `fonts/` IM Fell English and VT323 with licences
- `pack.sh` puts the game files into `dist/`

Tests: `node --test` in this folder. `node robot.js 6 sensible 1` plays whole games. In four test games of version 5 a plain player took Caer Varn four times, in 9 to 16 seasons (this player does not visit lairs, and monsters do not raid it).

The sounds in `sound/` were made with [ElevenLabs](https://elevenlabs.io) on a free plan, which asks for this credit and is not for commercial use. Everything else you hear is made in code, and the game also runs without the files. Art made with the [Codixel](https://github.com/mankidev/codixel) skill (MIT).

## Binding wounds

Open wounds bleed until someone ties cloth round them. It takes two seconds or more (longer with a hurt arm), so nobody starts with an enemy within 4.5 m, and one who comes within 2.8 m breaks it off. Villagers go to the worst wound near them, their own or a comrade's; a person who lost a foot needs help. Enemies bind only their own. Wystan carries two strips a battle, everyone else one. The player gets a Bind button (key B) when it is possible; moving stops it.
