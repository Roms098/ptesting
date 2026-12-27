# Mossback

A 3D survival game for phone and computer. You live on the back of a warm giant beast in a frozen world: gather by day, be aboard at dusk, guard the fire at night, then choose a gift and a road. The green valley is at night 15.

- `data.js` lists, prices and words; `sim.js` the rules (no drawing, 60 steps a second); `sim.test.js` their tests (`node --test sim.test.js`); `bot.js` a robot player for tuning (`node bot.js <runs> <skill 0-1>`)
- `parts.js`, `bodies.js`, `view.js` drawing with three.js; `sound.js` sound; `main.js` menus, touch and keys, saving
- `art/play.js <folder> [width height]` taps through every screen; `art/close.js <folder>` checks controls and speed; `art/look.js` draws one scene
- `pack.sh` collects the game into `dist/`

Saved in the browser each dawn. No network calls.

## Credits

three.js (MIT, `lib/`), Caprasimo and Figtree (OFL, `fonts/`). Sound files in `sound/` were made with ElevenLabs on a free plan, which does not allow commercial use: replace them before selling the game. All other sounds are made in code. Story, names and art are original.
