# Ashwick Marches

A small county, four seasons a year. You are Wystan, the gravedigger's son. The Red Captain killed you and you got up again. Bandits hold the woods, the Empire holds the bridge, the iron and Caer Varn, and free villages follow whoever feeds them. Take Caer Varn and the county is yours. For the phone, sideways or upright, and for the computer. Plain static files, no build step: serve this folder and open `index.html`.

## The game

- **The village** is open land in real time. Wystan walks under your left thumb; one big button does what fits the spot (Chop, Harvest, Build, Look, Talk), Run costs breath, Call brings everyone near along. Tap people or hold and drag a box to choose them, then tap a tree, field or house. A season is one day of two minutes: work, supper at the fire, sleep. The fog lifts where people walk, and seven things lie hidden. Keys: WASD, Shift, E, C, M, P.
- **On the screen:** health, breath and stores on the left with the next task under them; hour, people, building, speed, pause and stores on the right with a round map; what Wystan holds at the bottom.
- **The map:** ten places. You can march on any enemy place next to one you hold, give food to a free village, or let the season pass.
- **Work:** field, wood, forge, train, rest or march. Everybody eats, and whoever marches eats double and brings nothing in. Autumn gives most, winter gives nothing and burns wood. Bandits next door steal, and the Empire takes a tax every autumn until you hold Stoneford.
- **Hearts:** half food, enough or a feast; nothing, fair or hard dues from your places. Low hearts mean slow work and people who run early, high hearts the reverse.
- **Building:** you choose the place and people build it. Houses, storehouses and fields as many as you like; granary, training yard, healer's house, workshop and longhouse once.
- **The armoury:** iron from the forge and from beaten camps becomes a blade, a helmet or mail for one person. The Iron Pit doubles the forge.
- **Before the attack:** drag people into place, or use Line, Wings or Wedge.
- **The battle:** walk with the left thumb; Cut, Dodge and Aura on the right; Follow, Charge, Hold line or Fall back for the others. In a closed line blows do less, and near Wystan people keep their nerve. The enemy stands at his posts and wakes when you come near, so draw him out a few at a time. When half are gone, a horn calls the rest. Walk south off the field, or use the pause menu, to retreat. Keys: WASD or arrows, J or space, K, L, B, 1 2 3 4, Escape.
- **After it:** whoever kneels in a lost battle is a prisoner until you take that place. Beaten camps get one man back each season.
- **The Ledger:** a cold blue page only Wystan sees. Lives, beaten men, spared men and places are points. Points buy aura, linen, grain, people who join, and, for a high price, the last of the dead.
- **Aura:** a flame on the weapon, nowhere else. It is rare: Wystan, the Red Captain, the Marshal, and one hidden chosen person in each village, a different one each game. It is strong: it cuts deep, beats plain guards aside and frightens men. Turn it on and off. It drains while on. Each person can hold it for a different time (`spark` in `folk.js`, in seconds).
- **Wounds** stay. An axe or a lit blade can take a hand, a foot or a head. Blood can be hidden on the title page.
- **Giving up** depends on where a man stands: surrounded, cornered, lame, bleeding, out of breath, his leader dead, or your name for mercy.
- Once a battle Wystan gets up again. If he dies twice, you can try the same battle again.

## Files

- `fight.js` how one person fights, `battle.js` one attack on a camp, `town.js` seasons, map, points and the saved game, `folk.js` people, enemies and places
- `land.js` the valley (trees, roads, finding a way), `village.js` the village in real time, `view.js` its picture, `icons.js` the signs on the buttons
- `draw.js` the picture of map, camp and battle, `sound.js` sound, `main.js` screens and hands
- `pics/` pictures made by the tools in `art/`, `sound/` recorded sounds, `fonts/` IM Fell English and VT323 with licences
- `pack.sh` puts the game files into `dist/`

Tests: `node --test` in this folder. `node robot.js 6 sensible 1` plays whole games. In 16 test games a plain player took Caer Varn every time, in 8 to 16 seasons, often after a retreat or two.

The sounds in `sound/` were made with [ElevenLabs](https://elevenlabs.io) on a free plan, which asks for this credit and is not for commercial use. Everything else you hear is made in code, and the game also runs without the files. Art made with the [Codixel](https://github.com/mankidev/codixel) skill (MIT).

## Binding wounds

Open wounds bleed until someone ties cloth round them. It takes two seconds or more (longer with a hurt arm), so nobody starts with an enemy within 4.5 m, and one who comes within 2.8 m breaks it off. Villagers go to the worst wound near them, their own or a comrade's; a person who lost a foot needs help. Enemies bind only their own. Wystan carries two strips a battle, everyone else one. The player gets a Bind button (key B) when it is possible; moving stops it.
