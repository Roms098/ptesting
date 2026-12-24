# Tollbreaker (player sample)

An original 2D platform fighter in a fast, airborne anime style. This sample has one hero, Ondro Vale, and a practice bell to hit. No build step: open `index.html`.

- `engine.js` rules, 60 steps a second, no graphics. Test with `node --test tollbreaker/engine.test.js`
- `hero.js` Ondro's skeleton, poses and drawing
- `view.js` arena, practice bell, effects, camera
- `sound.js` synthesised sound
- `main.js` keyboard, touch and on-screen text
- `./pack.sh` makes `tollbreaker-web.zip` for Builda and `dist/single.html`

Characters, names and move names are our own. Do not add any from existing anime or games.

Fonts: Dela Gothic One and Familjen Grotesk, both SIL Open Font License 1.1 (licences in `fonts/`).
