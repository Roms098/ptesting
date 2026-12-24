# Dreadlings

Turn-based hex tactics with creepy household creatures. Plain static files, no build step: open `index.html`.

## Upload to Builda

`./pack.sh` makes `dreadlings-web.zip` and runs Builda's own bundle check. The listing details are in `builda.publish.json`. To send a draft from the command line: `./.builda-agent/builda auth`, then `./.builda-agent/builda publish dreadlings-web.zip`. To try it in Builda's test shell: `./.builda-agent/builda dev --web dist`.

Progress is kept in localStorage. Builda recommends its own save service (Builda Logic) instead; that is not wired up yet.

## Files


- `engine.js` rules and AI, no graphics. Test with `node --test game/engine.test.js`
- `art.js` every creature, drawn as SVG in code
- `scene.js` 3D board, animation, taps
- `sound.js` synthesised sound effects
- `main.js` screens, saving (localStorage), match flow
- `three.min.js` three.js r160 (MIT)

To add a creature: an entry in `CREATURES` (engine.js), a drawing in `DRAW` (art.js), and a colour, rarity and ability name in main.js.
