# Ashwick Stands

A village by day, a gate by night. You are Wystan, the gravedigger's son. The raiders killed you on the first night and you got up again. Ten nights later the Red Captain comes himself. For the phone, upright. Plain static files, no build step: serve this folder and open `index.html`.

## The game

- **Day:** give each person work (field, wood, wall, train, rest). Everybody eats. The wall narrows the gate.
- **The Ledger:** a cold blue page only Wystan sees. Lives kept, raiders beaten and men spared are points. Points buy aura, iron, coats, linen, and people who join.
- **Dusk:** drag people into place, or use a ready line.
- **Night:** walk with the left thumb; Cut, Dodge and Aura on the right; Hold, Push or Fall back for the others, who think for themselves. Keys: WASD or arrows, J or space, K, L, 1 2 3, Escape.
- **Aura:** a flame on the weapon, nowhere else. It is rare: Wystan, the Red Captain, and one hidden chosen person in each village, a different one each game. It is strong: it cuts deep, beats plain guards aside and frightens men. Turn it on and off. It drains while on. Each person can hold it for a different time (`spark` in `folk.js`, in seconds).
- **Wounds** stay. An axe or a lit blade can take a hand, a foot or a head. Blood can be hidden on the title page.
- **Giving up** depends on where a man stands: surrounded, cornered, lame, bleeding, out of breath, his leader dead, or your name for mercy.
- Once a night Wystan gets up again. If he dies twice, you can try the night again.

## Files

- `fight.js` how one person fights, `battle.js` a whole night, `town.js` days, points and the saved game, `folk.js` people, raiders and the ten nights
- `draw.js` the picture, `sound.js` sound, `main.js` screens and hands
- `pics/` pictures made by the tools in `art/`, `sound/` recorded sounds, `fonts/` IM Fell English and VT323 with licences
- `pack.sh` puts the game files into `dist/`

Tests: `node --test` in this folder. `node robot.js 6 sensible 1` plays whole games: a plain player wins about two in three; one who does nothing dies on night 4 to 6.

The sounds in `sound/` were made with [ElevenLabs](https://elevenlabs.io) on a free plan, which asks for this credit and is not for commercial use. Everything else you hear is made in code, and the game also runs without the files. Art made with the [Codixel](https://github.com/mankidev/codixel) skill (MIT).

## Binding wounds

Open wounds bleed until someone ties cloth round them. It takes two seconds or more (longer with a hurt arm), so nobody starts with a raider within 4.5 m, and one who comes within 2.8 m breaks it off. Villagers go to the worst wound near them, their own or a comrade's; a person who lost a foot needs help. Raiders bind only their own. Wystan carries two strips a night, everyone else one. The player gets a Bind button (key B) when it is possible; moving stops it.
