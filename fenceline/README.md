# Fenceline

A 3D zombie survival game seen from above at an angle, separate from Dreadlings, Lampfall and DualDesk. You hold a fenced yard: search by day, mend the fence, last the night. Plain static files, no build step: open `index.html`.

## Design

The user asked for a game like one in a screenshot they sent. The name, story, models and code here are original. The full design is in `docs/superpowers/specs/2026-12-25-fenceline-design.md`.

- **A day lasts ten minutes.** At 20:00 the night group is announced. It comes in four waves between 21:00 and 04:00, each from one side, and grows every night (`hordeSize` in `sim.js`).
- **The fence** is 2 m pieces with health. Zombies take an open gate if there is one, or break through where it is quickest. A plank repairs half a piece.
- **The tower** lets you shoot further and over the fence at full strength. They attack its legs. Shots through the fence do 60%.
- **Noise:** a rifle is heard 38 m away, a pistol 24 m, a bat 6 m.
- **Body:** health, breath, food, water, sleep, warmth, bleeding and load (18 kg before you slow down).
- **Searching:** places fill up again after about two to three days. A supply drop lands on days 2, 5, 8 and so on at 09:00.
- **Not in this version:** building, driving, going inside houses, online play, languages other than English.

## Files

- `map.js` where everything stands
- `sim.js` every rule, no graphics. Weapons are in `GUNS`, zombies in `FOES`, finds in `LOOT`
- `models.js` all models, built in code
- `scene.js` drawing, light, animation. Lowers its own resolution if the device is slow
- `sound.js` all sound, made in code
- `main.js` screens, controls, saving (on the device only)
- `three.min.js` three.js r160 (MIT)
- `pack.sh` makes `fenceline-web.zip` and runs Builda's bundle check if it is installed

Tests: `node --test fenceline/sim.test.js`

Font: Barlow Condensed (OFL, licence in `fonts/`).
