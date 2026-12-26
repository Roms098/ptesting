# Village art

The art for a village game: a dying village, one reborn villager with a System, raiders by night. It is painted in code with [Codixel](https://github.com/mankidev/codixel) (MIT, not shipped here). Names, people and buildings are original. Templar's Oath was studied for technique only.

- `people.js` is a skeleton with real proportions, dressed in cloth and seen from any side. `DO` holds the movements (walk, sit, hoe, chop, thrust, brace, fall and more). `someone(7)` is always the same villager: name, age, body, clothes, stance and walk.
- `world.js` is ground, wheat, houses (`house`), open houses with furniture (`room`, `ROOM`), small things (`PROPS`) and light (`light`). One painting serves day, dusk and night.
- `ink.js` holds helpers for small drawn things.
- Pictures: `node shot.js scene.html out`, and the same with `'scene.html?later'`, `cast.html`, `inside.html` and `move.html`. Needs Codixel in `~/.claude/skills/codixel`, or its path in `CODIXEL`.

Rules of the look: cold light belongs to the System only. Bright spots are cloth and fire. A door is as tall as a man.
