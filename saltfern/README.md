# Saltfern

A dinosaur survival game seen from behind the dinosaur. You hatch as big as a hen, eat, drink, hide, fight and grow through four ages. It runs in the browser, on phones and computers.

- **Growing.** Hatchling, juvenile, young adult, adult. Each kind needs three foods; every one still in the body makes growth faster. Starving or thirsty animals do not grow. Each new age gives a choice of one gift out of three.
- **Ten to play,** in five coats: Dryosaurus, Ornitholestes, Utahraptor, Ceratosaurus, Spinosaurus, Stegosaurus, Triceratops, Ankylosaurus, Allosaurus and Tyrannosaurus rex, each with its own attack. Camarasaurus herds, lizards and fish live there too. All are real animals in their real sizes, from the Late Jurassic, except Utahraptor, Spinosaurus, Triceratops, Ankylosaurus and the rex, guests from the Cretaceous.
- **Others think.** They hunt, flee, stand their ground, drink, graze, follow a call and lose you when you lie low in ferns higher than your back.
- **Water** is clear and gets deep in the lake. Who swims fast, who can dive, for how long, and how far one sees below depends on the kind (`water` in `kinds.js`).
- **Defence** is different for every kind: armour, a frill, spikes, quick feet (`guard` in `kinds.js`).
- **Death is final,** unless there is a nest: then one of the young goes on with one gift of the parent.
- **The old tunnel** in the north-west woods has a tenant.

## Files

`isle.js` the island, `kinds.js` the animals, `sim.js` the rules (no pictures), `dino.js` the bodies and their poses, `plants.js` everything that grows or was built, `view.js` the 3D picture and the ink, `sound.js`, `main.js` fingers, words and screens.

    node --test isle.test.js sim.test.js   # rules
    node robot.js allo 6                   # six whole lives by a simple robot
    ./pack.sh                              # collects the game in dist/
    node art/play.js out                   # every screen in a real browser (after pack.sh)
    node art/soak.js stego 40 out          # random play, with timings
    art/go.sh out 'k=allo&g=1&go=1'        # pictures of the world

## Credits

3D by [three.js](https://threejs.org) (MIT, `lib/LICENSE-three.txt`). Noise and colour helpers in `num.js` are from [Codixel](https://github.com/mankidev/codixel) (MIT, © 2026 mankidev). Font: IM Fell English (OFL, `fonts/`). The files in `sound/` were made with [ElevenLabs](https://elevenlabs.io) on a free plan, which asks for this credit and is not for commercial use. Names, story, island, bodies and code are our own.
