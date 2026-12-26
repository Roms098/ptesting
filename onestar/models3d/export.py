"""python export.py NAME OUT_DIR : build, animate, then write NAME.glb (game file) and NAME.blend (anime shading, all clips)."""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, cast, sheet, build, anim, toon

name, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True); ch = {**sheet.CAST, **cast.CAST}[name](); rig, objs = build.make(ch); acts = anim.bake(rig, ch, None if 'hilt' in ch['J'] else ['idle', 'walk', 'run', 'hit', 'fall'])  # no sword, no sword moves
rig.animation_data.action = acts['idle']; bpy.context.scene.frame_set(0); bpy.ops.object.select_all(action='DESELECT'); [o.select_set(True) for o in [rig, *objs]]
bpy.ops.export_scene.gltf(filepath=f'{out}/{name}_raw.glb', export_format='GLB', use_selection=True, export_animation_mode='ACTIONS', export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_influence_nb=4, export_optimize_animation_size=True, export_force_sampling=True, export_def_bones=False, export_yup=True)
s = bpy.context.scene; toon.setup(s, (1080, 1440), 32, (.90, .925, .965)); toon.anime(objs); s.frame_start, s.frame_end = 0, 89
bpy.ops.wm.save_as_mainfile(filepath=f'{out}/{name}.blend', compress=True); print('done')
