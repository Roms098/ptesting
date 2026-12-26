# 3D characters

Characters built by code in Blender 5.3 (`bpy`), with anime shading, a skeleton and animation.

| File | What it does |
|---|---|
| `kit.py`, `human.py` | shapes, painted tiles, body, face, hands |
| `cast.py`, `sheet.py` | the characters (`cloak` is the finished one) |
| `build.py` | mesh, atlas, skeleton and weights |
| `anim.py` | idle, walk, run, draw, guard, slash, hit, fall, plus cape and coat springs |
| `toon.py` | drawn face shadows, coloured outlines, hair shine ring |
| `export.py`, `pack-web.sh` | write the `.glb` and `.blend`, then shrink the `.glb` for phones |
| `tripo.py` | optional Tripo route, not tested |
| `viewer/` | web viewer and the packed model |

```sh
python export.py cloak out
sh pack-web.sh out/cloak_raw.glb viewer/hero.glb
```

`cloak` is fan art based on the *Pick Me Up!* cover. Change the design before you publish or sell it.
