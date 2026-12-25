# Fenceline: design

**Why:** the user sent a screenshot of an angled-view 3D zombie survival game and asked for one like it. Approved in chat on 2026-12-25 ("Go").

**Goal (first stage):** one playable piece. A fenced base with a watchtower, pond, dirt road, ambulance, army truck, crates and solar panels, plus nearby houses and wrecks to search. Walk, loot, shoot, reload, shove, sneak. Health, breath, food, water, sleep, warmth and load matter. Bigger groups come at night and break the fence; planks repair it. Survive as many days as possible. Progress is saved on the device.

**Later stages, not now:** building, driving, a bigger map, going inside houses, online play.

**Must not:** copy the other game's name, logo, models or code.

**Approaches:** (1) three.js with models made in code, chosen: no downloads, already used by Dreadlings, runs from a plain file. (2) Pre-drawn flat sprites: faster on weak phones, but no turning light or shadows. (3) A game engine such as Godot: heavier download and a build step.

**Constraints:** plain static files, no build step, no network. Touch first, in landscape or portrait; keyboard and mouse too. Rules are separate from graphics so they can be tested in Node.
