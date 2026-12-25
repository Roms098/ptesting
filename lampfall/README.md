# Lampfall

A cave survival game, separate from Dreadlings and DualDesk. You carry a lamp down the Fall, the deepest hole in the world, collect strange relics, follow your lost teacher's journal, and climb back out alive. Plain static files, no build step: open `index.html`.

## Design

Inspired by the fragile body of *Casualties: Unknown* and the layered pit of *Made in Abyss*. The name, story, creatures, art and sounds are original.

- **One trip:** 15 floors in five layers (three steps of danger). Only relics brought home to the lift count. Coins buy gear that lasts.
- **Adventure:** 21 relics (four in each of four grades, and one from each giant) fill a relic book. One journal page hides in each layer and is kept even if you die. Ranks come from the deepest floor you returned from and add starting supplies. Wick the moth turns red when a creature is near.
- **Giants:** one on the last floor of each layer, with one sense and one trick each: Mossback (asleep, wakes to noise), Hall Keeper (blind, follows noise), Pale Stag (charges bright light), Watcher (sees movement while its eye is open), Night Mother (hunts in the dark). Nothing hurts them. Rules are in `GIANTS` in `world.js`.
- **Body:** 15 parts, each with skin, muscle, cuts, breaks and infection. A live monitor shows pulse, blood, pressure, breath, heat and mind. Poison spreads until it is cured. The cave does not pause while you treat yourself.
- **The look:** drawn at 16 pixels a tile, lit pixel by pixel with grain, then enlarged. Badly hurt explorers see blur, split colours and a closing dark edge.
- **The Drag:** climbing fast in the middle floors makes you sick; in the lowest five or so it makes you bleed and faint. Rest on the way.
- **A danger for each layer:** grabweed (jump it, or feed it a pebble), the tide (get high or swim), the white wind (stand behind rock), hanging glass (walk softly), the Hush (dim the lamp). Three of them come and go with a warning first: see `ZONE` in `world.js`.
- **Pym:** a trader in up to three warm, safe rooms. Relics buy medicine. Prices are in `PRICE` in `world.js`.
- **Making:** plant fibre, wood and glowcaps become bandages, splints and cleaner. Recipes are in `MAKE` in `body.js`.
- **Skills:** climbing, toughness and healing grow with use and are kept between trips.
- **World maker:** a world is a name plus four choices (shape, relics, creatures, dangers). The same name and choices always give the same world. Harder worlds pay more.
- **One rule for danger:** walk softly and Listeners, Quillbacks, loose rocks and glass thorns leave you alone.
- **You can always get home:** every cave is checked by tests, even with four broken limbs.
- **Not in this version:** online play, languages other than English, saving halfway through a trip.

## Files

- `body.js` injuries and treatment
- `cave.js` builds a cave from a number
- `world.js` movement, creatures, hazards, trading, skills
- `lore.js` relics, journal, ranks and what the explorer says
- `sprites.js` the giants, the delver and Pym, as pictures. Made by `node art/build.js`; change the art in `art/`, not here. Drawn with the [Codixel](https://github.com/mankidev/codixel) skill (MIT)
- `draw.js` the rest of the art and the light, `sound.js` all sound, both made in code
- `main.js` screens and controls
- `pack.sh` makes `lampfall-web.zip` and runs Builda's bundle check

Tests: `node --test lampfall/*.test.js`. A robot plays 25 caves to the bottom and back.

Balance numbers worth knowing: bleeding is in `leak()` in `body.js`; bites are in `BRAIN.listener` and starting supplies are in `create()`, both in `world.js`.

Fonts: Pixelify Sans, VT323 and Special Elite. Licences are in `fonts/`.
