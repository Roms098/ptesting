# Village art

The art for a village game: a dying village, one reborn villager with a System, raiders by night. It is painted in code with [Codixel](https://github.com/mankidev/codixel) (MIT, not shipped here). Names, people and buildings are original. Templar's Oath was studied for technique only, and the houses are built to look different from it.

- `people.js` is a skeleton with real proportions, dressed in cloth and seen from any side. `DO` holds the movements (walk, sit, hoe, chop, thrust, brace, fall and more). `someone(7)` is always the same villager: name, age, body, clothes, stance and walk.
- `world.js` is ground, wheat, houses (`house`), open houses with furniture (`room`, `ROOM`), small things (`PROPS`) and light (`light`). One painting serves day, dusk and night.
- `ink.js` holds helpers for small drawn things.
- Pictures: `node shot.js scene.html out`, and the same with `'scene.html?later'`, `cast.html`, `inside.html` and `move.html`. Needs Codixel in `~/.claude/skills/codixel`, or its path in `CODIXEL`.

Rules of the look: cold light belongs to the System only. Bright spots are cloth and fire. A door is as tall as a man.

## Pictures for the game

- `node art/bakeall.js <folder>` paints everybody in every movement and direction (about 25 s a person; which moments it paints stands in `../moves.js`). `node art/shot.js art/land.html <folder>` paints ground, houses and small things.
- `python3 -I art/pack.py <people folder> pics <land folder>` packs them into `pics/`. Use `-` for the people folder to renew only the land.
- `node art/shot.js art/rooms.html <folder>` paints the rooms from `../rooms.js` and everybody asleep; `python3 -I art/pack.py - pics - <folder>` packs only those.

## The fight

- `../fight.js` is the mind and the body, with no drawing. People see about a quarter second late, so only the wind-up of a blow can be read. A blow misses because the body has moved, never by a dice roll. Breath, fear, wounds and friends nearby decide who attacks, backs off, gives up or runs.
- Wounds: arm (weaker, slower), leg (limps), body (holds it), head. Blood loss lowers breath.
- Aura: most people have none. A `spark` wakes when a person would have broken. It sits on the weapon, is on or off, and lasts as many seconds as that person can hold it.
- `scenes.js` says who meets whom, `stage.js` draws it, `ki.js` paints the older aura studies.
- Films: `./film.sh duel 59 15 out '&w=230&h=150'`, `./film.sh wake 101 21 out '&w=290&h=190'`, `./film.sh night 11 14 out '&w=330&h=170'`. Sheets: `duel.html?s=sheet`, `clothes`, `injuries`, `ki`.
