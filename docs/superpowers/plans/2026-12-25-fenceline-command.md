# Fenceline Command Implementation Plan

> Executed natively in this session. Spec: `docs/superpowers/specs/2026-12-25-fenceline-command-design.md`

**Goal:** an RTS mode against zombie waves at `fenceline/command.html`.

**Architecture:** `cmd-map.js` (place, 180x180 m, 1 m cells) → `cmd.js` (all rules, no graphics) → `cmd-scene.js` (draws state, never changes it) → `cmd-main.js` (controls, HUD, saving). `scene.js` exports its people, dirt shader and ground painter for reuse.

## Global constraints
- No build step; `models.js`, `sound.js`, fonts shared. Survivor game behaviour unchanged (its 14 tests stay green).
- Max 110 zombies alive. Every walk uses a shared distance field, never a path per person.

## Review focus (each has a test)
1. An order onto a house, pond or off the map goes to the nearest reachable ground.
2. Building across the supply road is refused when trucks could no longer pass.
3. A building finished on top of soldiers does not trap them.
4. A save from another version or a broken save starts a new game.
5. Losing every truck does not end the economy.

## Tasks
- [x] 1 Map: cells, props, flags, supply road. Tests: HQ, flags and all four edges connected.
- [x] 2 Rules: fields, squads, orders, cover, shooting, ammunition, wounded, medics.
- [x] 3 Rules: supply, trucks, flags, training, building, repair, taking down.
- [x] 4 Rules: zombies, waves, spitters, losing, save and load.
- [x] 5 Drawing: terrain, soldiers, zombies, structures, effects, rings, placement preview.
- [x] 6 Controls and HUD: touch, mouse, keys, minimap, build menu, help, title link.
- [x] 7 Robot balance, screenshots, touch play-through, sizes, README, pack, merge.
