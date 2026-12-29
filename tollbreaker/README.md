# Tollbreaker

An original 2D platform fighter in a fast, airborne anime style. Ondro Vale fights three rivals in the Long Toll: a practice bell, Sabine Quill and Cantor Oriel. Best of three rounds, with a practice mode. No build step: open `index.html`.

Transformations: a full meter gives Second Voice; filling it again gives Bronze Voice, which has one finisher, Last Toll. Difficulty is the `RIVALS` table in `engine.js`.

- `engine.js` rules, 60 steps a second, no graphics. Test with `node --test tollbreaker/engine.test.js`
- `hero.js` the skeleton, poses and all three fighters
- `view.js` arena, practice bell, effects, camera
- `sound.js` synthesised sound
- `main.js` tournament, menus, keyboard, touch and on-screen text
- `./pack.sh` makes `tollbreaker-web.zip` for Builda and `dist/single.html`

Characters, names and move names are our own. Do not add any from existing anime or games.

Fonts: Dela Gothic One and Familjen Grotesk, both SIL Open Font License 1.1 (licences in `fonts/`).
