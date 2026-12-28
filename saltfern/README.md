# Saltfern

A dinosaur survival game with the camera behind your dinosaur, in a painted Jurassic wood with slanted light and mist. (There is also a view from high above: pause, then View.) You hatch as big as a hen, eat, drink, hide, fight and grow through four ages. It runs in the browser, on phones and computers.

- **Control.** Phone: put a thumb down anywhere and drag; the dinosaur goes that way. Computer: W A S D, or hold the mouse where you want to go; the wheel zooms. Up is always up. A red mark at the edge of the picture shows who hunts you.
- **Fighting.** Three bites in a row: the third is the strong one. Bite what has not noticed you for an ambush. A red shape on the ground shows where a blow will land and when; steer away and press Run to spring aside, and your answer hits harder. Every dinosaur has one power (the gold button, key L): Frenzy, Grip, Swarm, Pack, Whirl, Roar, Bolt, Rush, Quake, Plates. The others have theirs too. They circle, come from several sides, stand up for their herd, and go wild once when badly hurt. Now and then a hunter of your own strength picks up your trail, and rarely an old one turns up: bigger, harder, and beating it makes you grow.
- **Growing.** Hatchling, juvenile, young adult, adult. Each kind needs three foods; every one still in the body makes growth faster. Starving or thirsty animals do not grow. Each new age gives a choice of one gift out of three.
- **Ten to play,** in five coats: Dryosaurus, Ornitholestes, Utahraptor, Ceratosaurus, Spinosaurus, Stegosaurus, Triceratops, Ankylosaurus, Allosaurus and Tyrannosaurus rex, each with its own attack. Camarasaurus herds, lizards and fish live there too. All are real animals in their real sizes, from the Late Jurassic, except Utahraptor, Spinosaurus, Triceratops, Ankylosaurus and the rex, guests from the Cretaceous.
- **Others think.** They hunt, flee, stand their ground, drink, graze, follow a call and lose you when you lie low in ferns higher than your back.
- **Water** is clear and gets deep in the lake. Who swims fast, who can dive, for how long, and how far one sees below depends on the kind (`water` in `kinds.js`).
- **Defence** is different for every kind: armour, a frill, spikes, quick feet (`guard` in `kinds.js`).
- **Death is final,** unless there is a nest: then one of the young goes on with one gift of the parent.
- **The old tunnel** in the north-west woods has a tenant.

## Files

`isle.js` the island, `kinds.js` the animals, `sim.js` the rules (no pictures), `dino.js` the bodies and their poses, `skin.js` where each part of a body lies on its skin map, `plants.js` everything that grows or was built, `wood.js` the painted trees, ferns and rushes, `view.js` the picture: camera, ground tiles, light beams, mist and ink, `sound.js`, `main.js` fingers, words and screens.

    node --test isle.test.js sim.test.js   # rules
    node robot.js allo 6                   # six whole lives by a simple robot
    ./pack.sh                              # collects the game in dist/
    node art/play.js out                   # every screen in a real browser (after pack.sh)
    node art/soak.js stego 40 out          # random play, with timings
    art/go.sh out 'k=allo&g=1&go=1'        # pictures of the world
    node art/albedo.js allo rock           # paints the maps in pics/ anew (no names: all of them)

Every animal, the rock, bark, moss and leaf litter have an albedo map (`pics/skin-allo.webp`: colour only, no light in it) and a normal map (`skin-allo-n.webp`: red and green hold the slope, blue holds the roughness). `art/albedo.html` paints them. You can also repaint them by hand, but a change to the shape of a body in `dino.js` moves its parts on the map, so run `art/albedo.js` after it.

## Light and air

- `ferns.js`: 6000 ferns in two instanced draw calls. The shader curves, turns, sways and bends each one.
- `sun.js`: the shadow map (the world drawn once more as seen from the sun) and the ambient occlusion pass.
- `air.js`: atmospheric scattering for the sky and for far things, volumetric fog, the god rays (the fog asks the shadow map whether the sun gets there), light through leaves and skin (subsurface scattering), and the filmic tone curve.
- `spray.js`: water, blood, earth and leaves, 1800 at most, moved by the shader.

A phone that is too slow gets a light version by itself after a few seconds (`pace()` in `main.js`): 3000 ferns, a smaller shadow map drawn every second picture, fewer steps through the fog; if that is not enough, bigger pixels.

Playtest with [Ohmygame](https://github.com/WhiteTowerAI/ohmygame), on a copy of `dist/`: `omg init`, then for example `omg play --settle 9000 --step "click #hatch" --step "hold KeyD 2000" --step shot`. The game tells it where the dinosaur is through `window.__OHMYGAME_PLAYTEST__`.

The painted plants are of the time: tree ferns, araucarias and other conifers, cycads, a bennettite with its cones, ginkgos, ferns and horsetails, liverworts on the water. No flowers and no grass; what looks like grass is a rush-like horsetail.

`node art/fight.js <folder> rex trike` lets kinds fight a live Allosaurus on the real page; `node robot.js stego 12` plays whole lives and counts how they end.

## Credits

3D by [three.js](https://threejs.org) (MIT, `lib/LICENSE-three.txt`). Noise and colour helpers in `num.js` are from [Codixel](https://github.com/mankidev/codixel) (MIT, © 2026 mankidev). Font: IM Fell English (OFL, `fonts/`). The files in `sound/` were made with [ElevenLabs](https://elevenlabs.io) on a free plan, which asks for this credit and is not for commercial use. Names, story, island, bodies and code are our own.
