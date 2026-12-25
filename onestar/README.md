# One Star

A sample of an open-world action game: you are a one-star hero in somebody else's summoning game. Plain static files, no build step: open `index.html`.

- `sim.js` is the map, fighting and rules, with no drawing. `node sim.test.js` plays the whole map with a bot and checks the rules.
- `sprites.js` paints every person, goblin and animal pixel by pixel in code. People and animals are posed from the spine outwards: pelvis, back, ribs and neck, with the limbs hung from it.
- `crowd.js` draws those sprites in the world; `view.js` draws the land, sea, light and effects; `models.js` holds machines and buildings; `portrait.js` crops faces from the same figures.
- `art/world.js` holds trees, rocks, fire and building textures. `node art/bake.js` makes it with [Codixel](https://github.com/mankidev/codixel) (MIT); see the top of that file. Codixel itself is not shipped.
- The view is isometric and moves in whole pixels. Pixel look can be turned off in Pause.
- `main.js` is input, menus and saving (on the device). `sound.js` makes every sound.
- `./pack.sh` makes `onestar-web.zip` for Builda and `dist/one-file.html`, the same game in one page.

The story, names and characters are original. `three.min.js` is three.js r160 (MIT); Teko and Barlow Condensed are under the SIL Open Font License.

## Pixel art sample

`pixel/` is a separate style test: fighters painted pixel by pixel in code, no 3D. Open `pixel/index.html`, or run `python3 pack-pixel.py` for a single page at `dist/pixel.html`. It uses the game's own `sprites.js`.
