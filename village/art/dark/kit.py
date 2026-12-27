import bpy, bmesh, math, random, numpy as np
from human import *
from mathutils import Vector, Matrix, noise
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.engine='CYCLES'
def B(v): v=np.asarray(v); return np.stack([v[...,0],-v[...,2],v[...,1]],-1)   # human space -> blender
def mk(name,verts,faces,smooth=True):
    m=bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts],[],faces); m.update(); o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o)
    if smooth: m.polygons.foreach_set('use_smooth',[True]*len(m.polygons))
    return o
def apply(o):
    dg=bpy.context.evaluated_depsgraph_get(); dg.update(); m=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); o.modifiers.clear(); o.shape_key_clear() if o.data.shape_keys else None; o.data=m; return o
def V(o): a=np.empty(len(o.data.vertices)*3,'f'); o.data.vertices.foreach_get('co',a); return a.reshape(-1,3)
def setV(o,a): o.data.vertices.foreach_set('co',np.asarray(a,'f').ravel()); o.data.update()
def Nrm(o): a=np.empty(len(o.data.vertices)*3,'f'); o.data.vertices.foreach_get('normal',a); return a.reshape(-1,3)
def lin(h): h=h.lstrip('#'); c=np.array([int(h[i:i+2],16)/255 for i in (0,2,4)]); return np.where(c<.04045,c/12.92,((c+.055)/1.055)**2.4)
def paint(o,c,mat,var=.0,seed=0):   # base colour per vertex, material name
    n=len(o.data.vertices); a=np.ones((n,4),'f'); a[:,:3]=lin(c) if isinstance(c,str) else c
    if var: a[:,:3]*=1+var*(np.random.default_rng(abs(seed)+len(bpy.data.objects)).random()*2-1)
    at=o.data.color_attributes.get('Col') or o.data.color_attributes.new('Col','FLOAT_COLOR','POINT'); at.data.foreach_set('color',a.ravel()); M=bpy.data.materials.get(mat) or bpy.data.materials.new(mat); o.data.materials.clear(); o.data.materials.append(M); o.data.polygons.foreach_set('material_index',[0]*len(o.data.polygons)); return o
def tube(name,pts,r,seg=8,sub=1):
    pts=[Vector(p) for p in pts]
    if sub>1:
        q=[]; P=[pts[0]]+pts+[pts[-1]]
        for i in range(1,len(P)-2):
            for k in range(sub):
                t=k/sub; a,b,c,d=P[i-1],P[i],P[i+1],P[i+2]; q.append(.5*((2*b)+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3))
        pts=q+[pts[-1]]
    n=len(pts); R=[r(i/(n-1)) if callable(r) else r for i in range(n)]; vs=[];fs=[]; up=Vector((.13,.21,.97))
    for i,p in enumerate(pts):
        d=(pts[min(i+1,n-1)]-pts[max(i-1,0)]).normalized(); x=d.cross(up).normalized(); up=x.cross(d); vs+=[p+(x*math.cos(a)+up*math.sin(a))*R[i] for a in [k/seg*2*math.pi for k in range(seg)]]
    for i in range(n-1): fs+=[(i*seg+k,i*seg+(k+1)%seg,(i+1)*seg+(k+1)%seg,(i+1)*seg+k) for k in range(seg)]
    return outw(mk(name,vs,fs+[tuple(range(seg))[::-1],tuple(range((n-1)*seg,n*seg))]))
def outw(o):
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(o.data); bm.free(); return o
def thin(o,tris):
    n=sum(len(p.vertices)-2 for p in o.data.polygons)
    if n>tris: m=o.modifiers.new('d','DECIMATE'); m.ratio=tris/n; apply(o)
    return o
def lathe(name,pr,seg=32,c=(0,0,0),f=None):
    vs=[]
    for r,z in pr: vs+=[Vector((c[0]+math.cos(a)*r,c[1]+math.sin(a)*r,c[2]+z)) for a in [k/seg*2*math.pi for k in range(seg)]]
    o=mk(name,[f(v) if f else v for v in vs],[(i*seg+k,i*seg+(k+1)%seg,(i+1)*seg+(k+1)%seg,(i+1)*seg+k) for i in range(len(pr)-1) for k in range(seg)]); return o
def box(name,s,loc=(0,0,0),rot=(0,0,0),bev=.02,sub=0,rough=0,seed=0):
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=s,verts=bm.verts)
    if bev: bmesh.ops.bevel(bm,geom=bm.edges[:],offset=min(bev,min(s)*.4),segments=2,affect='EDGES',profile=.6)
    if sub:
        for _ in range(4):
            e=[e for e in bm.edges if e.calc_length()>sub]
            if not e: break
            bmesh.ops.subdivide_edges(bm,edges=e,cuts=1,use_grid_fill=True)
        bmesh.ops.triangulate(bm,faces=[f for f in bm.faces if len(f.verts)>4])
    if rough:
        o=Vector((seed*3.1,seed*7.7,seed*1.3)); bm.normal_update()
        for v in bm.verts: v.co+=v.normal*rough*(noise.noise(v.co*2.2+o)+.6*min(0,noise.noise(v.co*5.5+o)))+Vector((noise.noise(v.co*.8+o),noise.noise(v.co*.8-o),0))*rough
    ax=max(range(3),key=lambda i:s[i]); oth=[i for i in range(3) if i!=ax]; ul=bm.loops.layers.uv.new('UVMap'); of=(random.random()*9,random.random()*9)
    for f in bm.faces:
        for l in f.loops: l[ul].uv=(l.vert.co[ax]*.5+of[0],(l.vert.co[oth[0]]+l.vert.co[oth[1]])*.5+of[1])
    m=bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o); o.matrix_world=Matrix.Translation(loc)@__import__('mathutils').Euler(rot).to_matrix().to_4x4(); m.transform(o.matrix_world); o.matrix_world=Matrix(); m.polygons.foreach_set('use_smooth',[True]*len(m.polygons)); return o
def join(objs,name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]; bpy.ops.object.join(); o=objs[0]; o.name=name; return o
def finish(out,objs,samples=48,dist=.5,extra=None):
    """join per material, bake AO into the vertex colours, export glb"""
    by={}
    for o in objs: by.setdefault(o.data.materials[0].name,[]).append(o)
    J=[join(l,k) for k,l in by.items()]; sc=bpy.context.scene; sc.cycles.samples=samples; w=bpy.data.worlds.new('w'); sc.world=w; w.light_settings.distance=dist
    for o in J:
        for u in (list(o.data.uv_layers) if o.name not in ('wood','thatch') else []): o.data.uv_layers.remove(u)
        a=o.data.color_attributes.new('AO','FLOAT_COLOR','POINT'); o.data.attributes.active_color=a; M=o.data.materials[0]; M.use_nodes=True; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o; outw(o) if o.name=='cloth' else None; bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
        n=len(o.data.vertices); A=np.empty(n*4,'f'); o.data.color_attributes['AO'].data.foreach_get('color',A); C=np.empty(n*4,'f'); o.data.color_attributes['Col'].data.foreach_get('color',C); ao=np.clip(A.reshape(-1,4)[:,0],0,1); C=C.reshape(-1,4); fl={'hair':.42,'eye':.7,'flesh':.3,'mail':.25,'tooth':.4,'grass':.6,'skin':.34,'cloth':.2,'burnt':.45,'wet':.4,'muscle':.35,'hairb':.5,'ember':1.,'grease':.4,'oil':1.}.get(o.name,.14); C[:,:3]*=(fl+(1-fl)*ao**.9)[:,None]; o.data.color_attributes['Col'].data.foreach_set('color',np.clip(C,0,1).ravel()); o.data.color_attributes.remove(o.data.color_attributes['AO']); o.data.attributes.active_color=o.data.color_attributes['Col']; print(o.name,n,'verts, ao',ao.mean().round(2))
    bpy.ops.object.select_all(action='DESELECT')
    for o in J: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=out,export_format='GLB',use_selection=True,export_vertex_color='ACTIVE',export_all_vertex_colors=False,export_yup=True,export_animations=False)
def ease(t): t=max(0,min(1,t)); return t*t*(3-2*t)
def cloth(o,body_keys,frames,pin,mass=.35,bend=.6,quality=7,selfc=True,thick=.012):
    """body_keys: list of (object,[vertex arrays]) that move while the cloth settles"""
    sc=bpy.context.scene; sc.frame_start=1; sc.frame_end=frames
    for b,ks in body_keys:
        b.shape_key_add(name='Basis')
        for i,k in enumerate(ks[1:]):
            s=b.shape_key_add(name=f'k{i}'); s.data.foreach_set('co',np.asarray(k,'f').ravel())
        T=len(ks)-1; t0,t1=frames*.3,frames*.72
        for i in range(T):
            s=b.data.shape_keys.key_blocks[f'k{i}']; s.slider_max=1; tt=lambda j:t0+(t1-t0)*j/T
            for j,v in ((i,0),(i+1,1),(i+2,0)):
                if j<=T: s.value=v; s.keyframe_insert('value',frame=tt(j))
        m=b.modifiers.new('c','COLLISION'); b.collision.thickness_outer=thick; b.collision.cloth_friction=12
    g=o.vertex_groups.new(name='pin')
    for i,w in pin: g.add([i],w,'REPLACE')
    m=o.modifiers.new('cl','CLOTH'); s=m.settings; s.quality=quality; s.mass=mass; s.tension_stiffness=s.compression_stiffness=25; s.shear_stiffness=12; s.bending_stiffness=bend; s.air_damping=2; s.vertex_group_mass='pin'; c=m.collision_settings; c.collision_quality=4; c.distance_min=.008; c.use_self_collision=selfc; c.self_distance_min=.008; m.point_cache.frame_start=1; m.point_cache.frame_end=frames
    for f in range(1,frames+1): sc.frame_set(f)
    apply(o); sc.frame_set(frames)
    for b,_ in body_keys: b.modifiers.clear()
def thicken(o,t,sub=1):
    if sub: m=o.modifiers.new('s','SUBSURF'); m.levels=m.render_levels=sub
    m=o.modifiers.new('t','SOLIDIFY'); m.thickness=t; m.offset=1; return apply(o)

def skull(c,sc,lx=.85):   # a human skull with real holes
    pr=[(0,-.9),(.42,-.86),(.55,-.5),(.62,-.1),(.95,.1),(1.05,.5),(.9,.95),(.5,1.25),(0,1.35)]; z=np.linspace(0,8,49); R=np.interp(z,range(9),[p[0] for p in pr]); Z=np.interp(z,range(9),[p[1] for p in pr])
    for _ in range(3): R[1:-1]=(R[:-2]+R[1:-1]*2+R[2:])/4; Z[1:-1]=(Z[:-2]+Z[1:-1]*2+Z[2:])/4
    o=lathe('sk',list(zip(R,Z)),56); p=V(o); C=np.tile(lin('#8a7e5e'),(len(p),1)); fr=np.clip(-p[:,1],0,1)
    for x,zz,rx,rz,dp in ((-.36,.30,.24,.21,.38),(.36,.30,.24,.21,.38),(0,-.10,.11,.17,.25)): g=np.exp(-(((p[:,0]-x)/rx)**2+((p[:,2]-zz)/rz)**2)**2)*(p[:,1]<0); C*=1-.985*np.minimum(1,1.4*g)[:,None]; p[:,1]+=dp*g
    g=(np.abs(p[:,2]+.52)<.20)*(p[:,1]<-.1)*(np.sin(p[:,0]*26)>.55)+(np.abs(p[:,2]+.52)<.035)*(p[:,1]<-.1); C*=1-.8*np.clip(g,0,1)[:,None]; p[:,0]*=lx; setV(o,p*sc+np.array(c)); return paint(o,C,'tooth')
