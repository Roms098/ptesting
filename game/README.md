# Dreadlings

Turn-based hex tactics with creepy household creatures. Plain static files, no build step: open `index.html`, or upload this folder to any static host.

- `engine.js` rules and AI, no graphics. Test with `node --test game/engine.test.js`
- `art.js` every creature, drawn as SVG in code
- `scene.js` 3D board, animation, taps
- `sound.js` synthesised sound effects
- `main.js` screens, saving (localStorage), match flow
- `three.min.js` three.js r160 (MIT)

To add a creature: an entry in `CREATURES` (engine.js), a drawing in `DRAW` (art.js), and a colour, rarity and ability name in main.js.
