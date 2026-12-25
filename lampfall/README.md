# Lampfall

A cave survival game, separate from Dreadlings and DualDesk. You carry a lamp down a cave that swallowed an old post office, pick up lost parcels, and climb back out alive. Plain static files, no build step: open `index.html`.

## Design

Inspired by the fragile body of *Casualties: Unknown* and the layered pit of *Made in Abyss*. The name, story, creatures, art and sounds are original.

- **One trip:** 15 floors in three depths. Only parcels brought home to the lift count. Stamps buy gear that lasts.
- **Body:** six parts, each hurt and treated separately. The cave does not pause while you treat yourself.
- **The Drag:** climbing fast in depth 2 makes you sick; in depth 3 it makes you bleed and faint. Rest on the way.
- **One rule for danger:** walk softly and Listeners, loose rocks and glass thorns leave you alone.
- **You can always get home:** every cave is checked by tests, even with four broken limbs.
- **Not in this version:** online play, languages other than English, saving halfway through a trip.

## Files

- `body.js` injuries and treatment
- `cave.js` builds a cave from a number
- `world.js` movement, creatures, hazards
- `letters.js` what the parcels say
- `draw.js` all art and light, `sound.js` all sound, both made in code
- `main.js` screens and controls
- `pack.sh` makes `lampfall-web.zip` and runs Builda's bundle check

Tests: `node --test lampfall/*.test.js`. A robot plays 25 caves to the bottom and back.

Balance numbers worth knowing: bleeding is in `bleeding()` in `body.js`; bites are in `BRAIN.listener` and starting supplies are in `create()`, both in `world.js`.

Fonts: Londrina Solid, Atkinson Hyperlegible and Special Elite. Licences are in `fonts/`.
