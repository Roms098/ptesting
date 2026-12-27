import bpy,sys,json; from mathutils import Vector
glb,out,shots=sys.argv[1],sys.argv[2],json.loads(sys.argv[3]); bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=glb); sc=bpy.context.scene; sc.render.engine='CYCLES'; sc.cycles.samples=14; sc.render.resolution_x=480; sc.render.resolution_y=640; sc.view_settings.exposure=.6
R={'metal':(.35,1),'steel':(.3,1),'eye':(.1,0),'leather':(.5,0),'skin':(.55,0)}
for m in bpy.data.materials:
    m.use_nodes=True; n=m.node_tree; b=n.nodes.get('Principled BSDF')
    a=n.nodes.new('ShaderNodeVertexColor'); [n.links.remove(l) for l in list(b.inputs['Base Color'].links)]; n.links.new(a.outputs[0],b.inputs['Base Color']); r,k=R.get(m.name.split('.')[0],(.85,0)); b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=k
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.32,.36,.42,1)
l=bpy.data.lights.new('l','SUN'); l.energy=3.5; lo=bpy.data.objects.new('l',l); lo.rotation_euler=(.9,.2,.7); sc.collection.objects.link(lo); c=bpy.data.cameras.new('c'); co=bpy.data.objects.new('c',c); sc.collection.objects.link(co); sc.camera=co
for i,(p,t,f) in enumerate(shots): c.lens=f; co.location=p; co.rotation_euler=(Vector(t)-Vector(p)).to_track_quat('-Z','Y').to_euler(); sc.render.filepath=f'{out}{i}.png'; bpy.ops.render.render(write_still=True)
from PIL import Image
o=Image.new('RGB',(480*len(shots),640))
for i in range(len(shots)): o.paste(Image.open(f'{out}{i}.png').convert('RGB'),(480*i,0))
o.save(out+'.jpg')
