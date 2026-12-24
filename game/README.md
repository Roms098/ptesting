# Dreadlings

Turn-based hex tactics with creepy household creatures. Plain static files, no build step: open `index.html`.

## Upload to Builda

`./pack.sh` makes `dreadlings-web.zip` and runs Builda's own bundle check. The listing details are in `builda.publish.json`. To send a draft from the command line: `./.builda-agent/builda auth`, then `./.builda-agent/builda publish dreadlings-web.zip`. To try it in Builda's test shell: `./.builda-agent/builda dev --web dist`.

## Where progress is saved

In the published Builda game, on Builda's server (Builda Logic). In a Builda draft or on a plain web page, on the device: Builda does not connect drafts to the server. `bank.js` picks one; the rest of the game does not know which.

The server decides pack contents, prices, level-ups and rewards. Matches are played on the device, so who won is the client's word; the server pays each match once, only for unlocked rivals, and not before 20 seconds have passed. Sound, the turn timer switch, the avatar and the match on the board stay on the device.

- Prices, odds and rewards: change `rules.js`, then run `node rules.js` to rewrite the server's tables in `logic/config/`. `rules.test.js` fails if they differ.
- Server tests: `./.builda-agent/builda logic test`. Whole game against a local server: `./pack.sh`, then `./.builda-agent/builda logic dev --web dist`.
- Release order: upload the draft once (this links the game), `./.builda-agent/builda logic publish`, then submit the game for release. A game released before `logic publish` cannot load anyone's save.
- Stored fields in `logic/src/lib.rs` can only be added to after release, never renamed or removed.

## Files


- `engine.js` rules and AI, no graphics. Test with `node --test game/engine.test.js`
- `art.js` every creature, drawn as SVG in code
- `scene.js` 3D board, animation, taps
- `sound.js` synthesised sound effects
- `rules.js` prices, odds, rewards, and what each action does to a save
- `bank.js` saving: Builda's server or this device
- `logic/` the server side, in Rust
- `vendor/cysj-logic/` Builda's client for it (installed by `builda logic init`, do not edit)
- `main.js` screens, match flow
- `three.min.js` three.js r160 (MIT)

To add a creature: an entry in `CREATURES` (engine.js), a drawing in `DRAW` (art.js), and a rarity in `rules.js` (then `node rules.js`), and a colour and ability name in main.js.

Battle rules worth knowing when adding cards: each card is used once per battle; `cd` makes a creature rest that many turns after its ability; `pair` names two cards that merge into a `made` card (one that never appears in packs). Give each creature its own attack in `OWN` (scene.js); Legendary ones also need a `FINISH` entry.

Online battles have their own notes in `docs/multiplayer-integration.md`. Grounds (lava, swamp, poison, abyss) are the letters `^ ~ % @` in `MAPS` in `engine.js`.

Missions and ranking points are in `rules.js` (device) and `logic/src/lib.rs` (Builda). The ranking is one Game Data sorted index named `points`; it holds 10,000 players and needs splitting before that.
