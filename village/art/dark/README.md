# Dark Ashwick: three samples

Three still samples for a dark medieval action RPG version of Ashwick Marches. Nothing here is part of the game yet.

- `?mode=a` The Red Captain: a duel seen from behind Wystan, in the burning village.
- `?mode=b` The black wood: many small enemies, seen from high up.
- `?mode=c` The Toll Troll: one giant with weak spots.
- `?mode=cast&who=w1,cap,orc` shows the bodies.

To rebuild: `ash.py w1|w2|w3|cap|gob1|gob2|orc|troll` and `land.py a|b|c` need Blender's `bpy` and a clone of MakeHuman (path in `human.py`, body data CC0), and write models to `web/`. `post.py` joins the shader part of `underlight/art/game.js` with `scene.js` into `ash.js`. `node shot.js 2 'a,b,c'` makes the pictures. The surface pictures come from `tex.py` of Underlight; `mail.png` was drawn with a short numpy script. Models and pictures are not kept here.

## The pixel version

`X=-raw node shot.js 2 'a,b,c' '&nohud=1'` and `X=-mask node shot.js 2 'a,b,c' '&nohud=1&mask=1'` give the scenes and a mask of the figures. `node pix.js a|b|c` turns them into 260 by 520 pixel art with the Codixel core, and `PG=pix X=-px node shot.js 2 'a,b,c'` adds the buttons.

## The look that was picked: flat pixel art and story pictures

- `../dark2d.html?a`, `?b`, `?c` paint the three fights with the painter of the night village (`node shot.js "dark2d.html?a" <folder>` in `art/`). `flat.html` adds the buttons.
- `story.html?mode=wystan|hild|captain` is a story scene: a person up close with a face, a name and a line of text. The pictures in `story/` are original people made with ElevenLabs on a free plan: they need a credit and are not for sale.
- The faces looked made by AI, so `story/face.py` (scratches out, features less perfect, surfaces flat, ink lines kept) and `story/face.js` (Codixel, 195 pixels wide, 36 colours) turn them into pixel art: `story/*-face.png`. Both read the full-size `wystan.png`, `hild.png` and `captain.png`, which are not kept here.
