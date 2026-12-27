# Underlight: art sample

Not a game yet. These scripts make the sample pictures: the lamp keeper, six enemies and the sunken hall.

- `hero.py [run] [f]` (running pose, female keeper), `foe.py a|b|c|d|e|f|g` (g is the new Lamp Eater, c the first one), `env.py` build the models with Blender (`pip install bpy`, Python 3.13) and write `.glb` files. `tex.py` (numpy, scipy, pillow) writes the surface textures into `web/`.
- `human.py` reads the MakeHuman base body, shapes and bones (CC0) from a clone of `makehumancommunity/makehuman`; the path is at the top of the file.
- `index.html` and `game.js` go in `web/` with the models, textures, fonts and three.js r170, and draw the scene: `?mode=title`, `?mode=game`, `?mode=foe&foe=a|b|c`, `?mode=run&foe=d|e|f|g` (add `&fem=1` for the female keeper), `?mode=pair`.
- The models are far too heavy for a phone as they are (about 3 million triangles drawn a frame, shadows included). They need lighter versions before a game is built.
