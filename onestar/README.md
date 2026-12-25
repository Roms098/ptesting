# One Star

A sample of an open-world action game: you are a one-star hero in somebody else's summoning game. Plain static files, no build step: open `index.html`.

- `sim.js` is the map, fighting and rules, with no drawing. `node sim.test.js` plays the whole map with a bot and checks the rules.
- `models.js`, `portrait.js`, `view.js` draw everything in code. There are no image or model files.
- The scene is drawn at about 300 lines and enlarged for a pixel-art look (Pause, Pixel look turns it off). Menus stay sharp.
- `main.js` is input, menus and saving (on the device). `sound.js` makes every sound.
- `./pack.sh` makes `onestar-web.zip` for Builda and `dist/one-file.html`, the same game in one page.

The story, names and characters are original. `three.min.js` is three.js r160 (MIT); Teko and Barlow Condensed are under the SIL Open Font License.

## Pixel art sample

`pixel/` is a separate style test: fighters painted pixel by pixel in code, no 3D. Open `pixel/index.html`, or run `python3 pack-pixel.py` for a single page at `dist/pixel.html`. The game does not use it yet.
