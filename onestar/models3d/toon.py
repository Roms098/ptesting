"""Anime look: two-tone cel shading, rim light, stepped metal shine and ink outlines."""
import bpy
import numpy as np
from mathutils import Vector

LIGHT = Vector((-.45, -.75, .62)).normalized()


def cel(mat, light=LIGHT, shadow=(.62, .54, .76), rim=(.80, .88, 1.0), soft=.035, painted=False):
    """Swap the lit surface for cel shading that uses the same painted maps. The PBR node stays in the file."""
    nt = mat.node_tree; N, L = nt.nodes, nt.links; b = next(n for n in N if n.type == 'BSDF_PRINCIPLED'); out = next(n for n in N if n.type == 'OUTPUT_MATERIAL')
    src = lambda k: (b.inputs[k].links[0].from_socket if b.inputs[k].links else None)
    def math(op, a, c=None, clamp=False):
        m = N.new('ShaderNodeMath'); m.operation = op; m.use_clamp = clamp
        for i, x in enumerate((a, c)):
            if x is None: continue
            if isinstance(x, (int, float)): m.inputs[i].default_value = x
            else: L.new(x, m.inputs[i])
        return m.outputs[0]
    def vec(op, a, c):
        m = N.new('ShaderNodeVectorMath'); m.operation = op
        for i, x in enumerate((a, c)):
            if isinstance(x, (tuple, list, Vector)): m.inputs[i].default_value = tuple(x)
            else: L.new(x, m.inputs[i])
        return m.outputs['Value' if op == 'DOT_PRODUCT' else 'Vector']
    def mix(f, a, c, mode='MIX'):
        m = N.new('ShaderNodeMix'); m.data_type = 'RGBA'; m.blend_type = mode; m.clamp_result = False
        for i, x in ((0, f), (6, a), (7, c)):
            if isinstance(x, (int, float)): m.inputs[i].default_value = x
            elif isinstance(x, (tuple, list)): m.inputs[i].default_value = (*x, 1)
            else: L.new(x, m.inputs[i])
        return m.outputs[2]
    def step(x, e, w=soft): m = N.new('ShaderNodeMapRange'); m.interpolation_type = 'SMOOTHSTEP'; L.new(x, m.inputs[0]); m.inputs[1].default_value = e - w; m.inputs[2].default_value = e + w; return m.outputs[0]
    base = src('Base Color'); nrm = src('Normal'); geo = N.new('ShaderNodeNewGeometry'); view = geo.outputs['Incoming']; face = mat.name.endswith('_face'); hair = mat.name.endswith('_hair')
    if painted: shadow, soft, light = (.64, .62, .80), .55, Vector((-.30, -.80, .52)).normalized()
    lv = N.new('ShaderNodeCombineXYZ'); lv.name = 'KEY'; [setattr(lv.inputs[i], 'default_value', light[i]) for i in range(3)]; key = lv.outputs[0]
    nl = vec('DOT_PRODUCT', nrm, key); lit = 1.0 if face and not painted else step(nl, -.02 if face else .10);                                    # the face carries drawn shadows only
    c = mix(lit, mix(1.0, base, shadow if not face else ((.80, .64, .70) if not painted else (.985, .945, .95)), 'MULTIPLY'), base)
    deep = 1.0 if face else step(nl, -.45); c = c if painted else mix(deep, mix(1.0, c, (.80, .78, .90), 'MULTIPLY'), c)
    met, rough = src('Metallic'), src('Roughness'); half = vec('NORMALIZE', vec('ADD', key, view), (0, 0, 0)); nh = vec('DOT_PRODUCT', nrm, half); th = math('SUBTRACT', .995 , math('MULTIPLY', rough, .10)); sp = 0.0 if hair else math('MULTIPLY', step(math('SUBTRACT', nh, th), .0, .006), math('SUBTRACT', 1.0, step(rough, .42, .16)), True); c = mix(math('MULTIPLY', sp, .0 if face else .50), c, (1, 1, 1))
    sep = N.new('ShaderNodeSeparateXYZ'); rf = vec('REFLECT', vec('SCALE', view, (0, 0, 0)), nrm) if False else nrm; L.new(rf, sep.inputs[0]); z = sep.outputs[2]                     # metal: dark horizon, bright sky band
    hor = math('MULTIPLY', math('SUBTRACT', step(z, -.30, .06), step(z, .16, .05)), met); c = mix(math('MULTIPLY', hor, .42), c, mix(1.0, c, (.42, .44, .62), 'MULTIPLY')); c = mix(math('MULTIPLY', math('MULTIPLY', math('SUBTRACT', step(z, .42, .04), step(z, .66, .04)), met), .55), c, (1, 1, 1))
    fr = math('SUBTRACT', 1.0, vec('DOT_PRODUCT', nrm, view)); back = step(vec('DOT_PRODUCT', nrm, (.55, .45, .35)), .15, .1); rm = math('MULTIPLY', math('MULTIPLY', step(fr, .72, .05), back), 0.0 if hair else (.05 if painted else .0) if face else .16 if painted else .24); c = mix(rm, c, rim, 'ADD')
    if hair:                                                                                         # the shine ring: a band round the smooth hair volume that follows the camera
        zz = math('ADD', math('MULTIPLY', math('SUBTRACT', rough, .5), .10), z); ring = math('MULTIPLY', math('SUBTRACT', step(zz, .50, .015), step(zz, .60, .02)), step(vec('DOT_PRODUCT', nrm, view), .45, .20)); c = mix(ring, c, tuple(mat.get('shine', (.075, .080, .135))), 'ADD')
    e = N.new('ShaderNodeEmission'); L.new(c, e.inputs[0]); sh = e.outputs[0]; g = src('Emission Color')
    if g: e2 = N.new('ShaderNodeEmission'); L.new(g, e2.inputs[0]); e2.inputs[1].default_value = 1.1; a = N.new('ShaderNodeAddShader'); L.new(sh, a.inputs[0]); L.new(e2.outputs[0], a.inputs[1]); sh = a.outputs[0]
    al = b.inputs['Alpha'].default_value
    if al < 1: t = N.new('ShaderNodeBsdfTransparent'); m = N.new('ShaderNodeMixShader'); m.inputs[0].default_value = al; L.new(t.outputs[0], m.inputs[1]); L.new(sh, m.inputs[2]); sh = m.outputs[0]
    L.new(sh, out.inputs[0]); return mat


def ink(src, tint=(.36, .22, .25)):
    """Outline in a darker version of the colour it surrounds, never plain black."""
    k = 'ink_' + src.name; m = bpy.data.materials.get(k)
    if m: return m
    img = next(n.image for n in src.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image.name.split('.')[0].endswith('color'))
    m = bpy.data.materials.new(k); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; N.clear()
    g = N.new('ShaderNodeNewGeometry'); i = N.new('ShaderNodeTexImage'); i.image = img; c = N.new('ShaderNodeMix'); c.data_type = 'RGBA'; c.blend_type = 'MULTIPLY'; c.inputs[0].default_value = 1; c.inputs[7].default_value = (*tint, 1); L.new(i.outputs[0], c.inputs[6])
    e = N.new('ShaderNodeEmission'); L.new(c.outputs[2], e.inputs[0]); t = N.new('ShaderNodeBsdfTransparent'); x = N.new('ShaderNodeMixShader'); o = N.new('ShaderNodeOutputMaterial')
    L.new(g.outputs['Backfacing'], x.inputs[0]); L.new(e.outputs[0], x.inputs[1]); L.new(t.outputs[0], x.inputs[2]); L.new(x.outputs[0], o.inputs[0]); m.use_backface_culling = True; return m


def anime(objs, line=.0015, painted=False):
    done = set()
    for o in objs:
        ms = o.data.materials
        for m in list(ms):
            if m.name not in done: done.add(m.name); cel(m, painted=painted)
        if painted or o.name.endswith('_wing'): continue                                                            # clear wings get no outline
        n = len(ms); [ms.append(ink(m)) for m in list(ms)]; s = o.modifiers.new('ink', 'SOLIDIFY'); s.thickness = line * (.45 if o.name.endswith('_fur') else .6 if o.name.endswith('_hair') else 1); s.offset = 1; s.use_flip_normals = True; s.use_rim = False; s.material_offset = n; s.use_quality_normals = False


def setup(scene, res, samples=8, bg=(.80, .85, .93)):
    scene.render.engine = 'CYCLES'; c = scene.cycles; c.samples = samples; c.use_denoising = False; c.max_bounces = 0; c.transparent_max_bounces = 24; c.use_adaptive_sampling = False; c.pixel_filter_type = 'BLACKMAN_HARRIS'
    scene.view_settings.view_transform = 'Standard'; scene.render.resolution_x, scene.render.resolution_y = res; scene.render.use_persistent_data = True
    w = bpy.data.worlds.new('bg'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (*[x ** 2.2 for x in bg], 1)
