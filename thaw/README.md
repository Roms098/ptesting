# Until the Thaw

A side-view survival game: keep a house of ordinary people alive for 15 days in a frozen city full of the dead. By day you cook, build, treat wounds and answer the door; by night one person goes out to search. Plain static files, no build step: open `index.html`.

- `sim.js` is all the rules: the house, the town (`TOWN`), building and making (`BUILD`, `CRAFT`), visitors (`EVENTS`), the night and the dead. No drawing. The whole game is one plain object, saved as JSON.
- `node sim.test.js` checks the rules and lets a bot play 40 games; `0` skips the bot, `2` plays 40 different ones. The bot should reach the boat in roughly half to three quarters of them.
- `view.js` draws everything in code on one canvas, `icons.js` holds the icons, `sound.js` makes every sound, `main.js` is screens, input and saving (on the device, every morning and evening).
- `./pack.sh` makes `thaw-web.zip` for Builda and `dist/one-file.html`, the same game in one page.

The story, people and places are original. Saira Stencil One, Barlow and Kalam are under the SIL Open Font License.
