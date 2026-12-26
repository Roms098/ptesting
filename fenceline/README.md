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
- **Not in the survivor game:** building, driving, going inside houses, online play, languages other than English.

## Command mode

`command.html` is a second game on a bigger map around the same yard: a real-time strategy game against zombie waves or an enemy army, inspired by Defilade, with its own names and art. Design: `docs/superpowers/specs/2026-12-25-fenceline-command-design.md`.

- **Orders come first.** Soldiers pick cover within about four metres of where they are sent.
- **Supply** comes from trucks that must reach the headquarters. **Men** come from the three flags.
- **Waves** come every couple of minutes from one or two sides, `9 + 8w + 0.8w²` strong. Losing the headquarters ends the battle.
- **Enemy army:** raiders from a camp in the east fight for the flags. Each side has 220 strength, lost by deaths and by holding fewer countries. Easy, Normal and Hard are `LEVELS` in `cmd.js`. Design: `docs/superpowers/specs/2026-12-25-fenceline-army-design.md`.
- **Vehicles, houses, countries, talk:** tanks and helicopters on both sides; houses of one to three floors to fight from, which take damage where they are hit, burn and fall; three countries with leaders to negotiate with; soldiers who talk to each other. Design: `docs/superpowers/specs/2026-12-26-fenceline-heavy-design.md`.
- **Riding:** five men fit on a jeep, tank or helicopter and shoot from it. A helicopter lands to let them off.
- **Wounds:** people limp, are thrown by blasts, dive from grenades, and bleed when shot down until a mate or a medic drags them to cover and gets them up.
- **Fire from outside:** smoke, mortars, an air strike and attack drones (`CALLS` in `cmd-call.js`). Raiders use mortars and drones too, except on Easy.
- **Not in this version:** online play, raider supply trucks, anti-air guns, snipers, playable factions.

Files: `cmd-map.js` the land, `cmd.js` every rule (squads in `ROLES`, guns in `GUNS`, zombies in `FOES`, buildings in `BUILDS`), `cmd-heavy.js` houses, vehicles and explosions, `cmd-talk.js` countries, `cmd-voice.js` soldiers' lines, `cmd-ride.js` riding, `cmd-wounds.js` wounds, medics and smoke cover, `cmd-call.js` mortars, strikes and drones, `cmd-smoke.js` drawn smoke and fire, `cmd-trees.js` trees and bushes, `cmd-lands.js` flags and faces, `cmd-house.js` houses inside, outside and damaged, `cmd-models.js`, `cmd-scene.js` drawing, `cmd-main.js` screens and controls, `command.css`.

## Files

- `map.js` where everything stands
- `sim.js` every rule, no graphics. Weapons are in `GUNS`, zombies in `FOES`, finds in `LOOT`
- `models.js` all models, built in code
- `scene.js` drawing, light, animation. Lowers its own resolution if the device is slow
- `sound.js` all sound, made in code
- `main.js` screens, controls, saving (on the device only)
- `three.min.js` three.js r160 (MIT)
- `pack.sh` makes `fenceline-web.zip` and runs Builda's bundle check if it is installed

Tests: `node --test fenceline/*.test.js`

Font: Barlow Condensed (OFL, licence in `fonts/`).
