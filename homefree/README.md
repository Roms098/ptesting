# Home Free

First-person horror hide and seek. It counts at the grandfather clock with its hands over its face; you search the house for five lost children by candlelight, hide when it comes looking, and run back to the clock. Plain static files, no build step: open `index.html`.

- `sim.js` is the house plan, the rules and the seeker, with no drawing. `RULE` holds the numbers to tune. `node sim.test.js` checks the rules, then a bot plays whole games (`node sim.test.js 1` plays one night only).
- `view.js` draws everything in code. There are no image or model files. `sound.js` makes every sound.
- `main.js` is input, screens and saving (on the device).
- `./pack.sh` makes `homefree-web.zip` for Builda and `dist/one-file.html`, the same game in one page.

To add a hiding place, give a piece of `FURNITURE` a name in `sim.js`; the test fails if it cannot be reached.

`three.min.js` is three.js r160 (MIT); Playwrite US Trad and Andika are under the SIL Open Font License.
