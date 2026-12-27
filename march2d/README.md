# Ashwick Marches, side view

An art sample first, then a platform game about small medieval war bands. Names, people and places are our own.

- `pixel/` is the sample to open: flat 2D pixel art in 30 colours, drawn straight in pixels with no 3D models. `pixel/art/build.sh <codixel pixel.js>` draws it all, `pixel/look.js` makes check pictures.
- `look/` is the sample before it: Blender land and people as pixels, by night or dusk, lit by torches. `look/look.js` draws check pictures.
- `ink/` is an earlier sample in pen lines. Its walking code comes from line-art-animation (MIT, see `ink/lib/LICENSE`).
- `level.js`, `sim.js` and `data.js` hold the rules of the game. They are not joined to the art yet, and have no tests yet.
- `art/` makes the pictures: `body.py`, `people.py` and `world.py` run in Blender, `draw.sh` draws the land, `build.sh` turns it all into pixels with codixel.
