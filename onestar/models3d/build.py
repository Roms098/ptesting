"""Turn a character from cast.py into a rigged, textured Blender mesh."""
import os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from kit import *

ATLAS = 2048


def image(name, a, data=False):
    h, w = a.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=False)
    if data: im.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(a, 0, 1); im.pixels.foreach_set(px.ravel()); im.update(); im.pack(); return im


def material(name, M, emit=False, two=True, alpha=1.0, normal=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; b = next(n for n in N if n.type == 'BSDF_PRINCIPLED')
    tex = lambda k, a, d: (lambda t: (setattr(t, 'image', image(f'{name}_{k}', a, d)), t)[1])(N.new('ShaderNodeTexImage'))
    c = tex('color', M['c'], False); vc = N.new('ShaderNodeVertexColor'); vc.layer_name = 'shade'
    mx = N.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; L.new(c.outputs[0], mx.inputs[6]); L.new(vc.outputs[0], mx.inputs[7]); L.new(mx.outputs[2], b.inputs['Base Color'])
    o = tex('orm', np.stack([np.ones_like(M['r']), M['r'], M['m']], -1), True); s = N.new('ShaderNodeSeparateColor'); L.new(o.outputs[0], s.inputs[0]); L.new(s.outputs[1], b.inputs['Roughness']); L.new(s.outputs[2], b.inputs['Metallic'])
    n = tex('normal', M['n'], True); nm = N.new('ShaderNodeNormalMap'); nm.inputs[0].default_value = normal; L.new(n.outputs[0], nm.inputs[1]); L.new(nm.outputs[0], b.inputs['Normal'])
    if emit: e = tex('glow', M['e'], False); L.new(e.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.6
    if alpha < 1: b.inputs['Alpha'].default_value = alpha; m.surface_render_method = 'BLENDED'
    m.use_backface_culling = not two; return m


def auto_weights(v, bones, J, power=5.0):
    """Closest-bone weights with a soft falloff, using only the bones a part is allowed."""
    D = []
    for b in bones:
        a, e, _ = J[b]; ab = e - a; t = np.clip(((v - a) @ ab) / max(ab @ ab, 1e-9), 0, 1); D.append(np.linalg.norm(v - a - t[:, None] * ab, axis=1))
    D = np.stack(D, 1); w = 1 / (D + .012) ** power; w = w / w.sum(1, keepdims=True); return w


def make(ch):
    """ch: dict(name, body, parts, tiles, J). Returns armature and mesh objects."""
    t0 = time.time(); name, parts, tiles, J = ch['name'], ch['parts'], ch['tiles'], ch['J']
    size = ch.get('atlas', ATLAS); M, rect, used = pack({k: t for k, t in tiles.items() if k != 'head'}, size)
    ht = tiles['head']; g = np.gradient(gaussian_filter(ht.z, .8)); hn = norm(np.stack([-g[1] * 260, -g[0] * 260, np.ones_like(ht.z)], -1)) * .5 + .5
    glow = M['e'].max() > 0; mats = {'body': material(f'{name}_body', M, glow), 'face': material(f'{name}_face', dict(c=ht.c, r=ht.r, m=ht.m, e=ht.e, n=hn), ht.e.max() > 0)}
    if any(p.mat == 'hair' for p in parts): mats['hair'] = mats['body'].copy(); mats['hair'].name = f'{name}_hair'; mats['hair']['shine'] = ch.get('shine', (.075, .080, .135))
    if any(p.mat == 'wing' for p in parts): mats['wing'] = material(f'{name}_wing', M, glow, alpha=ch.get('wing', .5))
    # armature
    ar = bpy.data.armatures.new(name + '_rig'); rig = bpy.data.objects.new(name + '_rig', ar); bpy.context.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for n, (a, b, p) in J.items():
        e = ar.edit_bones.new(n); e.head, e.tail = Vector(a), Vector(b); e.roll = 0
    for n, (a, b, p) in J.items():
        if p: ar.edit_bones[n].parent = ar.edit_bones[p]
    bpy.ops.object.mode_set(mode='OBJECT'); ar.display_type = 'STICK'
    objs = []
    for group in dict.fromkeys(p.group for p in parts):
        ps = [p for p in parts if p.group == group]; V, F, UV, MI = [], [], [], []; off = 0; W = []; keys = [k for k in mats if any(p.mat == k for p in ps)]
        for p in ps:
            r = rect.get(p.tile, (0, 0, 1, 1)); uv = np.clip(p.uv, 0, 1) * [r[2], r[3]] + [r[0], r[1]] if p.tile != 'head' else p.uv
            V.append(p.v); UV.append(uv); F += [tuple(i + off for i in f) for f in p.f]; MI += [keys.index(p.mat)] * len(p.f); off += len(p.v)
            W.append((p.w[0], p.w[1]) if p.w else (p.bones, auto_weights(p.v, p.bones, J) if len(p.bones) > 1 else np.ones((len(p.v), 1))))
        V = np.concatenate(V); UV = np.concatenate(UV); me = bpy.data.meshes.new(f'{name}_{group}'); me.from_pydata(V.tolist(), [], F); ob = bpy.data.objects.new(f'{name}_{group}', me); bpy.context.collection.objects.link(ob)
        for k in keys: me.materials.append(mats[k])
        me.polygons.foreach_set('material_index', MI); me.polygons.foreach_set('use_smooth', [True] * len(F))
        li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li); me.uv_layers.new(name='UVMap').data.foreach_set('uv', UV[li].ravel()); soft = any(p.n is not None for p in ps)
        if soft: me.attributes.new('soft', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.concatenate([np.zeros_like(p.v) if p.n is None else p.n for p in ps]).astype(np.float32).ravel())
        vg = {}; off = 0
        for p, (bn, w) in zip(ps, W):
            w = np.where(w < .02, 0, w); top = np.sort(w, 1)[:, -min(4, w.shape[1])][:, None]; w = np.where(w >= top, w, 0); w = w / w.sum(1, keepdims=True)
            for j, b in enumerate(bn):
                g_ = vg.get(b) or vg.setdefault(b, ob.vertex_groups.new(name=b))
                q = np.round(w[:, j], 3)
                for val in np.unique(q[q > 0]): g_.add((np.nonzero(q == val)[0] + off).tolist(), float(val), 'REPLACE')
            off += len(p.v)
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-6); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bm.to_mesh(me); bm.free()
        if soft:                                                                                             # shade hair and fur as one smooth mass
            q = np.zeros(len(me.vertices) * 3, np.float32); me.attributes['soft'].data.foreach_get('vector', q); me.normals_split_custom_set_from_vertices(q.reshape(-1, 3).tolist()); me.attributes.remove(me.attributes['soft'])
        md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig; ob.parent = rig; objs.append(ob)
    occlusion(objs, ch.get('ao', ('#5b4a78', .75)), ch.get('drawn'))
    n = sum(len(o.data.loop_triangles) or (o.data.calc_loop_triangles() or len(o.data.loop_triangles)) for o in objs)
    print(f'{name}: {n} tris, {len(J)} bones, atlas {used:.0%}, {time.time() - t0:.0f}s', flush=True); return rig, objs


def occlusion(objs, spec, clean=False):
    """Shade each vertex by how boxed-in it is: soft painted shadows that travel with the mesh."""
    r = rng(1); d = norm(r.normal(size=(26, 3))); tint = hexc(spec[0]) ** 2.2
    body = [o for o in objs]; V, F, off = [], [], 0
    for o in body:
        if o.name.endswith('weapon') : continue
        V += [v.co.copy() for v in o.data.vertices]; F += [tuple(i + off for i in p.vertices) for p in o.data.polygons if o.data.materials[p.material_index].name[-4:] != 'wing']; off = len(V)
    tree = BVHTree.FromPolygons(V, F)
    for o in objs:
        me = o.data; n = len(me.vertices); a = np.zeros(n); co = np.array([v.co for v in me.vertices]); no = np.array([v.normal for v in me.vertices]); scale = max(co[:, 2].max(), 1) / 1.8 * .11
        for i in range(n):
            q = d * np.sign(d @ no[i])[:, None]; p = Vector(co[i] + no[i] * .0025); s = t = 0.
            for k in q:
                c = k @ no[i]; h = tree.ray_cast(p, Vector(k), scale); t += c; s += c * (0 if h[0] is None else 1 - h[3] / scale)
            a[i] = s / max(t, 1e-6)
        lid = o.vertex_groups.get('lids')                                                                  # eyelids hide inside the head at rest: no shadow on them
        if lid: skip = np.array([any(g.group == lid.index and g.weight > .5 for g in v.groups) for v in me.vertices])
        # relax over neighbours
        E = np.array([e.vertices[:] for e in me.edges])
        for _ in range(3): z = np.zeros(n); k = np.zeros(n); np.add.at(z, E[:, 0], a[E[:, 1]]); np.add.at(z, E[:, 1], a[E[:, 0]]); np.add.at(k, E.ravel(), 1); a = a * .5 + z / np.maximum(k, 1) * .5
        if lid: a[skip] = 0
        if clean:                                                                                          # a drawn face keeps its drawn shadows only
            for q in me.polygons:
                if me.materials[q.material_index].name.endswith('_face'): a[list(q.vertices)] = 0
        a = np.clip(a * spec[1] * 1.15, 0, .85)[:, None]; c = (1 - a) + tint * a; at = me.color_attributes.new('shade', 'BYTE_COLOR', 'CORNER'); li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li)
        at.data.foreach_set('color', np.concatenate([c, np.ones((n, 1))], 1)[li].ravel().astype(np.float32)); me.color_attributes.active_color = at; me.color_attributes.render_color_index = 0
