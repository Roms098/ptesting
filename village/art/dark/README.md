# Dark Ashwick: three samples

Three still samples for a dark medieval action RPG version of Ashwick Marches. Nothing here is part of the game yet.

- `?mode=a` The Red Captain: a duel seen from behind Wystan, in the burning village.
- `?mode=b` The black wood: many small enemies, seen from high up.
- `?mode=c` The Toll Troll: one giant with weak spots.
- `?mode=cast&who=w1,cap,orc` shows the bodies.

To rebuild: `ash.py w1|w2|w3|cap|gob1|gob2|orc|troll` and `land.py a|b|c` need Blender's `bpy` and a clone of MakeHuman (path in `human.py`, body data CC0), and write models to `web/`. `post.py` joins the shader part of `underlight/art/game.js` with `scene.js` into `ash.js`. `node shot.js 2 'a,b,c'` makes the pictures. The surface pictures come from `tex.py` of Underlight; `mail.png` was drawn with a short numpy script. Models and pictures are not kept here.
