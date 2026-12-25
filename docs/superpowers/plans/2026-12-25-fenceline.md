# Fenceline Implementation Plan

**Goal:** the first stage in `docs/superpowers/specs/2026-12-25-fenceline-design.md`.
**Architecture:** `map.js` is the place (data only). `sim.js` is every rule, with no graphics. `models.js` and `scene.js` draw it. `main.js` is controls and panels. `sound.js` makes sound.
**Tech:** three.js r160 (copied from `game/`), Node's test runner.

## Review focus
- Every searchable thing and both gates can be reached on foot.
- Zombies go round by an open gate, or break the fence when there is no way round.
- A save made at any moment loads and carries on; a broken save starts a new game instead of crashing.
- Losing touch focus (a call, switching apps) must not leave the player walking or firing.
- Repairing must not trap anyone inside a fence.

## Tasks
- [x] 1. `map.js`, `sim.js`, `sim.test.js`: `create(seed)`, `step(s, input, dt)`, `act`, `reload`, `shove`, `use`, `cycle`, `save`, `load`
- [x] 2. `models.js`, `scene.js`: `Scene.make(canvas)` gives `draw(s, dt, view)` and `ground(x, y)`
- [x] 3. `index.html`, `style.css`, `main.js`, `sound.js`: touch and keyboard, bag, map, radio, saving
- [x] 4. Look at it in a browser at phone size, play it, fix, write README and `pack.sh`, merge
