# Ashwick: the burning night

A dark medieval fantasy action RPG in pixel art, for a phone. A separate game next to `village/` (Ashwick Marches); it uses the same painted people. Two maps, eight group fights, two big enemies, five story scenes.

- `data.js` lists, prices, maps and words; `sim.js` the rules (no drawing, 60 steps a second); `sim.test.js` their tests (`node --test sim.test.js`); `bot.js` a robot player for tuning (`SLOW=1 node bot.js <runs> <skill 0-1>`)
- `view.js` drawing; `main.js` screens, touch and keys, story, saving; `sound.js` sound; `moves.js` which picture shows which moment (from `village/`)
- `art/map.html` paints the maps with the village painter (`node art/shot.js 'map.html?0' <folder>`); `art/pack.py <folder>` writes `pics/` and `sound/`
- `art/play.js <folder> <check>` plays the page with two thumbs; the checks are in `art/checks.js`
- `pack.sh` collects the game into `dist/`

Ranks: your own come from renown (Farmhand to Captain of Ashwick) and bring health, harder blows and soldiers. Each soldier has a rank from their own kills (Recruit to Sergeant). From Levy up you also lead levies with spears and bows (2 to 8); they fall in a fight and get up after it.

Orders: With me (they follow and guard you), Charge (they run at the enemy, and can start a fight early), Spear wall (one row of shields where you stand, archers behind, hurt less). Soldiers near you hit harder and are hurt less. The bar at the bottom shows how strong each side is.

Pictures: `python3 -I art/pack.py <folder with map0.png, map1.png>` takes the painted people from `../village`. Page checks: `node art/play.js <folder> <check> [width height]`, checks are in `art/checks.js` (`orders` taps the three orders).

Saved in the browser after each fight. No network calls.

## Credits

IM Fell English (OFL, `fonts/`). Sound files in `sound/` were made with ElevenLabs on a free plan, which does not allow commercial use: replace them before selling the game. The three faces in `pics/` started as ElevenLabs pictures and were redrawn as pixels: the same limit counts. All other art and sounds are made in code. Story and names are original.
