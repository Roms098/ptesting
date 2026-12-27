from kit import *; random.seed(4)
import sys; RUN='run' in sys.argv; FEM='f' in sys.argv; NAME='hero'+('-run' if RUN else '')+('-f' if FEM else ''); reset(); m='macrodetails/'
def pose(f):
    h=Human([(m+'asian-female-young',.55),(m+'caucasian-female-young',.45),(m+'universal-female-young-averagemuscle-averageweight',1.),('cheek/l-cheek-bones-incr',.4),('cheek/r-cheek-bones-incr',.4)] if FEM else [(m+'caucasian-male-old',1.),(m+'universal-male-old-averagemuscle-averageweight',1.),('nose/nose-hump-incr',.6),('nose/nose-scale-vert-incr',.4),('nose/nose-scale-depth-incr',.35),('cheek/l-cheek-inner-decr',.7),('cheek/r-cheek-inner-decr',.7),('head/head-age-incr',.8)])
    r0,h_aim=h.rot,h.aim
    def aim(b,to):
        d=h.dir(b); t=np.array(to,float); t/=np.linalg.norm(t); ax=np.cross(d,t); n=np.linalg.norm(ax); h.rot(b,ax,f*np.degrees(np.arctan2(n,d@t)))
    R=lambda b,ax,d: h.rot(b,ax,d*f)
    R('spine03',[1,0,0],7); R('spine01',[1,0,0],7); R('neck01',[1,0,0],-8); R('head',[1,0,0],-13); R('head',[0,1,0],12); R('spine03',[0,1,0],8)
    aim('upperarm01.L',[.5,-.42,.72]); aim('lowerarm01.L',[.1,.5,.86]); R('clavicle.L',[0,0,1],8)
    aim('upperarm01.R',[-.42,-.9,-.12]); aim('lowerarm01.R',[-.18,-.62,.76])
    aim('upperleg01.L',[.1,-1,.2]); aim('lowerleg01.L',[.06,-1,-.08]); aim('upperleg01.R',[-.14,-1,-.08]); aim('lowerleg01.R',[-.1,-1,-.32]); R('foot.R',[0,1,0],-24)
    if RUN:
        aim('upperarm01.L',[.45,-.35,.82]); aim('lowerarm01.L',[-.05,.35,.93]); aim('upperarm01.R',[-.5,-.62,-.6]); aim('lowerarm01.R',[-.25,-.75,.6])
        aim('upperleg01.L',[.06,-.62,.78]); aim('lowerleg01.L',[.02,-.93,-.36]); aim('upperleg01.R',[-.06,-.90,-.42]); aim('lowerleg01.R',[-.02,-.55,-.83]); R('foot.R',[1,0,0],38); R('foot.L',[1,0,0],-14); R('foot.R',[0,1,0],24); R('spine04',[1,0,0],12); R('head',[1,0,0],-8); R('head',[0,1,0],-34); R('jaw',[1,0,0],16)
    for s,k in (('L',1),('R',1)):
        ax=h.R['wrist.'+s]@(h.H['finger5-1.'+s]-h.H['finger2-1.'+s]); ax=ax*(1 if s=='L' else -1)
        for i in (2,3,4,5):
            for j,a in ((1,62),(2,78),(3,46)): h.rot(f'finger{i}-{j}.{s}',ax,a*f)
        for j,a in ((2,30),(3,40)): h.rot(f'finger1-{j}.{s}',ax,a*f)
    X=h.solve().copy(); names=h.names
    def grow(root,k):
        w=h.W[:,[names.index(b) for b in h.sub(root)]].sum(1); c=h.at(root); g=w[:,None]*(k-1); X[:]=X+(X-c)*g
    # eyes, teeth and lashes ride on the head
    for g in ('helper-l-eye','helper-r-eye'): pass
    grow('head',1.3); grow('wrist.L',1.22); grow('wrist.R',1.22); h.X=X; return h
steps=[pose(ease(i/7)) for i in range(8)]; h=steps[-1]; low=min(B(h.X)[[v for f in h.F['body'] for v,_ in f],2]); print('floor',low)
body,ids=blender('body',h.X,h.F['body']); K=[B(s.X[ids]) for s in steps]; setV(body,K[0]); hw=h.W[ids]; nm=h.names
grp=lambda *r: hw[:,sorted({nm.index(b) for x in r for b in h.sub(x)})].sum(1)
Hd=grp('head'); Ha=grp('wrist.L')+grp('wrist.R'); Ft=grp('foot.L','foot.R'); Lg=grp('lowerleg01.L','lowerleg01.R')
# ---- cloak and coat skirt, really simulated
neck=B(steps[0].at('neck02')); n1,n2=84,38; o0=math.radians(52)
vs=[];fs=[]
for j in range(n2):
    t=j/(n2-1); r=.105+t*1.02; 
    for i in range(n1):
        a=o0+(2*math.pi-2*o0)*i/(n1-1)-math.pi/2; rr=r*(1+.0*t); vs.append((neck[0]+math.cos(a)*rr*1.05,neck[1]+.02+math.sin(a)*rr,neck[2]+.05-t*.55-.0*t+.03*math.sin(a*9)*t))
fs=[(j*n1+i,j*n1+i+1,(j+1)*n1+i+1,(j+1)*n1+i) for j in range(n2-1) for i in range(n1-1)]
cape=mk('cape',vs,fs); 
waist=B(steps[0].at('spine04')); sk=[];s1,s2=80,26
for j in range(s2):
    t=j/(s2-1)
    for i in range(s1): a=i/s1*2*math.pi; r=.185+.2*t; sk.append((waist[0]+math.cos(a)*r*1.02,waist[1]+math.sin(a)*r*.92+.0,waist[2]+.03-t*.72))
skirt=mk('skirt',sk,[(j*s1+i,j*s1+(i+1)%s1,(j+1)*s1+(i+1)%s1,(j+1)*s1+i) for j in range(s2-1) for i in range(s1)])
# inflated collision body, so clothes sit outside the coat
col=body.copy(); col.data=body.data.copy(); bpy.context.collection.objects.link(col); setV(col,K[0]); fat=[]
for k in K: setV(col,k); fat.append(k+Nrm(col)*(.018*(1-Ha)*(1-Hd))[:,None])
setV(col,fat[0]); 
if RUN:
    bpy.ops.object.effector_add(type='WIND',location=(0,-2,1),rotation=(-math.radians(80),0,0)); bpy.context.object.field.strength=9; bpy.context.object.field.noise=2.5
import os; CC=NAME+'-cloth.npz'
if os.path.exists(CC) and 'new' not in sys.argv: z_=np.load(CC); setV(skirt,z_['s']); setV(cape,z_['c']); bpy.data.objects.remove(col); piv=[(B(s.at('neck02'))-neck) for s in steps]
else:
    import time; t=time.time(); cloth(skirt,[(col,fat)],60,[(i,1.) for i in range(s1*2)],mass=.3,bend=.5); print('skirt',time.time()-t)
    col2=body.copy(); col2.data=body.data.copy(); bpy.context.collection.objects.link(col2); setV(col2,fat[0]); bpy.data.objects.remove(col); 
    sh=steps; piv=[(B(s.at('neck02'))-neck) for s in steps]
    cloth(cape,[(col2,fat)],60,[(i,1.) for i in range(n1)]+[(n1+i,.6) for i in range(n1)],mass=.45,bend=1.2); bpy.data.objects.remove(col2); print('cape',time.time()-t)
    np.savez(CC,s=V(skirt),c=V(cape))
c=V(cape); w=np.clip((c[:,2]-(neck[2]-.12))/.17,0,1)[:,None]; c=c+piv[-1]*w*.6; sv=V(skirt); wc=np.array(B(h.at('spine04')))[:2]; sa=np.arctan2(*(sv[:,:2]-wc).T[::-1]); sr=np.linalg.norm(sv[:,:2]-wc,axis=1)
for i,q in enumerate(c):
    if q[2]<waist[2]+.08:
        a=math.atan2(q[1]-wc[1],q[0]-wc[0]); dd=np.abs((sa-a+math.pi)%(2*math.pi)-math.pi); near=(dd<.16)&(np.abs(sv[:,2]-max(q[2],sv[:,2].min()+.02))<.05)
        if near.any():
            k=sr[near].max()+.035+.012*math.sin(a*13); l=np.linalg.norm(q[:2]-wc)
            if l<k: c[i,:2]=wc+(q[:2]-wc)/l*(k*.8+.2*k)
c0=c.reshape(n2,n1,3)
for _ in range(3): c0[1:-1,1:-1]=c0[1:-1,1:-1]*.6+.1*(c0[2:,1:-1]+c0[:-2,1:-1]+c0[1:-1,2:]+c0[1:-1,:-2])
setV(cape,c0.reshape(-1,3))
# torn hems
def tear(o,z,amt):
    bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm,geom=[f for f in bm.faces if (lambda c:c.z<z+amt*(noise.noise(Vector((c.x*9,c.y*9,1)))+.3*noise.noise(Vector((c.x*31,c.y*31,1)))))(f.calc_center_median())],context='FACES'); bm.to_mesh(o.data); bm.free()
setV(body,K[-1])
def shell(name,mask,off,c,mat,wr=0,sub=1):
    o=body.copy(); o.data=body.data.copy(); bpy.context.collection.objects.link(o); o.name=name; n=Nrm(o); p=V(o)+n*off
    if wr: p+=n*np.array([wr*(1-abs(noise.noise(Vector(q)*Vector((9,9,22)) if False else Vector((q[0]*7,q[1]*7,q[2]*19))))*2.6) for q in p])[:,None]
    setV(o,p); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not mask[v.index]],context='VERTS'); bm.to_mesh(o.data); bm.free(); o.data.uv_layers.remove(o.data.uv_layers[0]); thicken(o,.008,sub); return paint(o,c,mat)
P=V(body); low=P[:,2].min(); O=[]
O.append(shell('coat',(Hd<.3)&(Ha<.35)&(P[:,2]>.93),.014,'#4d3a2a' if FEM else '#4a3d33','cloth',.007)); O.append(shell('legs',(Lg+Ft>.0)|((P[:,2]<1.02)&(Hd+Ha<.1)),.012,'#352e2a','cloth',.007)); O.append(shell('boots',(Ft>.02)|((Lg>.5)&(P[:,2]<.42)),.026,'#2a1d15','leather',.004))
b=O[-1]; q=V(b); vg=b.vertex_groups.new(name='toe'); [vg.add([i],float(np.clip((low+.17-z)/.05,0,1)),'REPLACE') for i,z in enumerate(q[:,2]) if z<low+.17]; mo=b.modifiers.new('sm','SMOOTH'); mo.factor=.8; mo.iterations=40; mo.vertex_group='toe'; apply(b); q=V(b); q+=Nrm(b)*(.016*np.clip((low+.17-q[:,2])/.05,0,1))[:,None]; q[:,2]=np.where(q[:,2]<low+.02,low-.02,q[:,2]); setV(b,q)
O.append(paint(thicken(skirt,.007),'#4d3a2a' if FEM else '#4a3d33','cloth')); O.append(paint(thicken(cape,.009),'#1f4a63' if FEM else '#7a2417','cloth'))
bpy.data.objects['coat'];  low-=.02
# skin: head and hands only
skin=body.copy(); skin.data=body.data.copy(); bpy.context.collection.objects.link(skin); bm=bmesh.new(); bm.from_mesh(skin.data); bm.verts.ensure_lookup_table(); keep=(Hd>.25)|(Ha>.2); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not keep[v.index]],context='VERTS'); bm.to_mesh(skin.data); bm.free(); mm=skin.modifiers.new('s','SUBSURF'); mm.levels=2; apply(skin); hz0=B(h.at('head'))
hc=B(h.at('head')); hc=np.array(hc); Rh=h.R['head']; ax=B(Rh.T); fx,up,fw=B(Rh[:,0]),B(Rh[:,1]),B(Rh[:,2])
sp=V(skin); d=sp-hc; lx,ly,lz=d@fx,d@up,d@fw; C=np.tile(lin('#a8755a' if not FEM else '#a06f50'),(len(sp),1)); ed=[(steps[-1].X[[v for f in h.F[g] for v,_ in f]].mean(0)) for g in ('helper-l-eye','helper-r-eye')]; E=[B(e) for e in ed]
nose=sp[(np.argmax(np.where(abs(lx)<.03,lz,-9)))]; blob=lambda c,r: np.exp(-((sp-c)**2).sum(1)/r**2)[:,None]
C=C*(1-.45*blob(nose,.035)*np.array([0,.5,.5])-.0); 
for e in E: C=C*(1-.5*blob(e,.036)*np.array([.75,.95,.8])); C=C*(1-.22*blob(e+fw*.02-up*.05+np.sign((e-hc)@fx)*fx*.02,.035)*np.array([0,1,1]))
paint(skin,C,'skin'); O.append(skin); print('eyes',E,'nose',nose,'head',hc,'handL',B(h.at('wrist.L')),'mid',B(h.at('finger3-2.L')),'handR',B(h.at('finger3-2.R')))
for e in E:
    g=[v for f in h.F['helper-l-eye' if e is E[0] else 'helper-r-eye'] for v,_ in f]; r=np.linalg.norm(B(h.X[g])-e,axis=1).mean(); bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=28,v_segments=20,radius=r); mm=bpy.data.meshes.new('eye'); bm.to_mesh(mm); bm.free(); o=bpy.data.objects.new('eye',mm); bpy.context.collection.objects.link(o); p=V(o); a=np.array([.12,0,.05]); look=fw*.98+fx*.12; look/=np.linalg.norm(look); g=p@look/r; setV(o,p+e); mm.polygons.foreach_set('use_smooth',[True]*len(mm.polygons)); C=np.where((g>.965)[:,None],lin('#0a0807'),np.where((g>.86)[:,None],lin('#58707a' if not FEM else '#3a2414'),lin('#b8aa98'))); paint(o,C,'eye'); O.append(o)
# beard, moustache, brows, hair: tapered locks grown from the skin
sn=Nrm(skin); jaw=(ly<nose@up-hc@up-.035)&(Hd[0]>=0); locks=[]
def lock(p,n,L,r,dirn,wav=.006):
    p=Vector(p); q=[p-Vector(n)*.004]; d=Vector(n)*.7+Vector(dirn); 
    for k in range(5): d=(d*.62+Vector(dirn)*.75+Vector([random.uniform(-1,1) for _ in range(3)])*.1).normalized(); q.append(q[-1]+d*L/5)
    return tube('l',q,lambda t:r*(1-t)**.7*(1 if t>.05 else .8)+.0006,4,1)
mouth=nose-up*.052-fw*.02; my=(mouth-hc)@up; down=-up*.95+fw*.22; rs=np.random.default_rng(3)
side=np.abs(lx); face=lz>.0; near=np.linalg.norm(sp-hc,axis=1)<.24
zone=near&(ly<my+.012+side*.75)&(sn@fw>-.35)&(ly>-.13)&(lz>-.005)&(sp[:,2]>hc[2]-.12)&~((side<.036)&(np.abs(ly-my)<.017)); idx=rs.permutation(np.where(zone&(lz>.02))[0])[:520]; print('beard',zone.sum(),len(idx))
for i in (idx if not FEM else []): locks.append(lock(sp[i],sn[i],.06+.13*math.exp(-(side[i]/.05)**2)*rs.uniform(.6,1.1)+.02*rs.random(),.0095*rs.uniform(.7,1.2),down))
z=np.where((np.abs(ly-my-.021)<.009)&(side<.05)&(sn@fw>.1))[0]
for i in (rs.permutation(z)[:80] if not FEM else []): locks.append(lock(sp[i],sn[i],.055,.0065,down*.6+fx*np.sign(lx[i])*.8))
for e in E:
    c=e+up*(.0235 if FEM else .031); z=np.where((np.abs((sp-c)@up+(.18*((sp-c)@fx*np.sign((e-hc)@fx))-.0 if FEM else 0)-(.004 if FEM else 0))<(.0035 if FEM else .009))&(np.abs((sp-c)@fx)<(.026 if FEM else .036))&(sn@fw>.2))[0]; s=np.sign((e-hc)@fx)
    for i in rs.permutation(z)[:(44 if FEM else 46)]: locks.append(lock(sp[i],sn[i],(.013 if FEM else .028),(.0021 if FEM else .0042),fx*s*1.+up*(-.12 if FEM else .1)))
z=np.where(near&((lz<.03)&(ly>-.02)&(ly<.10)&(side>.05)|((lz<-.03)&(ly>-.05)&(ly<.1))))[0]
if FEM:   # dark hair swept back, one long braid over the shoulder
    C=skin.data.color_attributes['Col']; pc=np.empty(len(sp)*4,'f'); C.data.foreach_get('color',pc); pc=pc.reshape(-1,4); lp=np.exp(-((ly-my)/.011)**2-(side/.03)**2)*(lz>.05); pc[:,:3]*=1-lp[:,None]*np.array([.2,.55,.5]); C.data.foreach_set('color',pc.ravel())
    ey_=(E[0]-hc)@up; hm=np.maximum((ly-ey_)-(.058-2.6*np.clip(side-.038,0,.024)),np.where(lz<-.005,ly+.045,-1)); hm=np.where(near,hm,-1)
    cap_=skin.copy(); cap_.data=skin.data.copy(); bpy.context.collection.objects.link(cap_); bm=bmesh.new(); bm.from_mesh(cap_.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if hm[v.index]<-.004],context='VERTS'); bm.to_mesh(cap_.data); bm.free(); q=V(cap_); qn=Nrm(cap_); w_=np.clip((hm[hm>=-.004]+.004)/.016,0,1); d_=q-hc; an=np.arctan2(d_@fx,(d_@up)-.02); gr_=np.array([noise.noise(Vector((a*15,b*7,3)))+.6*noise.noise(Vector((a*42,b*9,8))) for a,b in zip(an,d_@fw)]); setV(cap_,q+qn*(w_**.6*(.0115+.0035*gr_)-.001*(1-w_))[:,None]); paint(cap_,lin('#241610')*(1+.75*gr_)[:,None],'hair'); O.append(cap_)
    z=np.where(near&(lz<-.03)&(ly<.035)&(ly>-.05))[0]
    for i in rs.permutation(z)[:170]: locks.append(lock(sp[i],sn[i],.07*rs.uniform(.7,1.2),.007,-fw*.35-up*.9-fx*np.sign(lx[i])*.5))
    n0=hc-fw*.085-up*.035; pth=[n0+up*.05,n0-up*.02,n0-up*.07-fx*.07+fw*.005,n0-up*.10-fx*.135+fw*.075,n0-up*.17-fx*.150+fw*.175,n0-up*.28-fx*.125+fw*.215,n0-up*.40-fx*.115+fw*.215]; pp=[Vector(p) for p in pth]; from mathutils import geometry
    def at_(t): x=t*(len(pp)-1); i=min(int(x),len(pp)-2); u=x-i; a,b,c,d=pp[max(0,i-1)],pp[i],pp[i+1],pp[min(len(pp)-1,i+2)]; return .5*((2*b)+(c-a)*u+(2*a-5*b+4*c-d)*u*u+(3*b-a-3*c+d)*u**3)
    for s_ in range(3):
        q=[]
        for i in range(90):
            t=i/89; w=t*2*math.pi*6.5+s_*2*math.pi/3; tn=(at_(min(1,t+.01))-at_(max(0,t-.01))).normalized(); sx=tn.cross(Vector(tuple(fw))).normalized(); sy=tn.cross(sx); R_=.019*(1-.35*t); q.append(at_(t)+sx*math.sin(w)*R_*1.25+sy*math.sin(2*w)*R_*.55)
        locks.append(tube('l',q,lambda t:.0165*(1-.35*t),7,1))
    for i in range(26): e_=at_(1.); locks.append(lock(np.array(e_)+rs.normal(size=3)*.006,-up,.075*rs.uniform(.7,1.2),.007,-up*1.+rs.normal(size=3)*.12))
    O.append(paint(tube('tie',[at_(.955),at_(.985)],.0195,10),'#8a4a24','leather'))
for i in (rs.permutation(z)[:260] if not FEM else []): locks.append(lock(sp[i],sn[i],.10*rs.uniform(.7,1.2),.0095,-up*.95-fw*.15))
g=join(locks,'beard'); n=len(g.data.vertices); paint(g,lin('#2a1a12' if FEM else '#b3aa9d')*np.repeat(rs.uniform(.6,1.15,n//4+1),4)[:n,None],'hair'); O.append(g)
# hat: wide, bent, worn
tl=math.radians(13); f2=fw*math.cos(tl)+up*math.sin(tl); u2=up*math.cos(tl)-fw*math.sin(tl); top=hc+up*.158-fw*.012; H=Matrix((tuple(fx),tuple(-f2),tuple(u2))).transposed()
def hv(v):
    r=math.hypot(v.x,v.y); a=math.atan2(v.y,v.x); z=v.z
    if r>.16: k=(r-.16)/.19; fr=max(0,-math.sin(a)); z+=.085*k*k*fr; v=Vector((v.x*(1-.0*fr),v.y*(1-.16*fr*k),v.z)); z+=-.075*k*k+.028*k*math.sin(a*2+.6)+.012*k*math.sin(a*5+2)+.02*noise.noise(Vector((v.x*6,v.y*6,2)))*k
    if v.z>.12: z-=.035*math.exp(-(v.x/.03)**2); v.x*=1.02
    return Vector(top)+H@Vector((v.x+.02*max(0,v.z-.08)*4,v.y+.12*max(0,v.z-.05),z))+Vector((noise.noise(v*7),noise.noise(v*7+Vector((3,3,3))),0))*.006
hat=lathe('hat',[(.345,-.006),(.35,.0),(.345,.006),(.30,.007),(.25,.007),(.20,.008),(.172,.014),(.165,.035),(.16,.07),(.152,.11),(.142,.15),(.125,.18),(.09,.195),(.045,.198),(.0,.198)],64,f=hv); under=lathe('hu',[(.345,-.006),(.30,-.004),(.25,-.003),(.2,-.002),(.15,.0),(.14,.06),(.0,.09)],64,f=hv); band=lathe('band',[(.171,.018),(.1745,.022),(.171,.05),(.166,.056)],64,f=hv)
O+= [paint(hat,'#2c2620','felt'),paint(under,'#1d1814','felt'),paint(band,'#7a4c22','leather')]
# scarf: two loose wraps
nk=np.array(B(h.at('neck02'))); sc=[]
for k,(r,z,tk) in enumerate([(.108,-.005,.037),(.122,-.05,.042)]):
    pts=[nk+np.array([math.cos(a)*r*1.12,math.sin(a)*r*1.0-.015,z+.02*math.sin(a*2+k)-.03*(-math.sin(a))]) for a in [i/20*2*math.pi for i in range(21)]]; o=tube('sc',pts,lambda t:tk*(1+.12*math.sin(t*31+k)),14,2); p=V(o); setV(o,p+Nrm(o)*np.array([.007*noise.noise(Vector(q)*26) for q in p])[:,None]); sc.append(paint(o,'#8a4a24' if FEM else '#8c7446','cloth'))
O+=sc
def bmid(x): return np.array(B(h.at(x)))
# lantern on a ring in the left hand; short sword in the right
def grip(s): 
    a,b=bmid('finger2-2.'+s),bmid('finger5-2.'+s); w=bmid('wrist.'+s); c=(a+b)/2; m=(np.array(B(h.at('finger3-1.'+s)))+np.array(B(h.tip('finger3-3.'+s))))/2; return c*.45+m*.55,(a-b)/np.linalg.norm(a-b)
gl,al=grip('L'); gr,ar=grip('R'); print('grip',gl,al,gr,ar)
ring=[gl+al*(.062*math.cos(a))+np.array([0,0,-.045+.05*math.sin(a)]) for a in [i/18*2*math.pi for i in range(19)]]; O.append(paint(tube('ring',ring,.0065,8,2),'#8a5a2a','metal')); L=gl+np.array([0,0,-.30])
def lt(pr,c,mat,seg=8): O.append(paint(lathe('la',pr,seg,L),c,mat))
br='#8a5a2a'; lt([(.0,-.155),(.098,-.155),(.104,-.14),(.098,-.125),(.078,-.115),(.074,-.10),(.0,-.10)],br,'metal',24); lt([(.09,.10),(.108,.105),(.108,.115),(.075,.14),(.05,.165),(.05,.185),(.062,.19),(.03,.205),(.0,.21)],br,'metal',24); lt([(.0,-.1),(.028,-.1),(.028,-.075),(.012,-.07),(.012,-.055),(0,-.055)],'#3a2a18','metal',12)
for i in range(6): a=i/6*2*math.pi; x,y=math.cos(a)*.083,math.sin(a)*.083; O.append(paint(tube('b',[L+np.array([x,y,-.12]),L+np.array([x*1.08,y*1.08,0]),L+np.array([x*1.05,y*1.05,.108])],.0055,6,3),br,'metal'))
O.append(paint(tube('hk',[L+np.array([0,0,.2]),L+np.array([.0,0,.235])],.01,8),br,'metal'))
sd=ar if ar[2]>0 else ar; sd=sd/np.linalg.norm(sd); 
sd=np.array([-.45,.35,-.75]) if RUN else np.array([-.32,-.62,-.72]); sd/=np.linalg.norm(sd); wd=np.cross(sd,[0.3,.2,1]); wd/=np.linalg.norm(wd); fl=np.cross(sd,wd)
O.append(paint(tube('gr',[gr-sd*.075,gr-sd*.03,gr+sd*.02,gr+sd*.062],lambda t:.0145+.002*math.sin(t*20),10,4),'#3a2416','leather')); O.append(paint(tube('po',[gr-sd*.105,gr-sd*.09,gr-sd*.075],lambda t:.012+.012*math.sin(t*3.1),10,3),br,'metal')); O.append(paint(tube('gu',[gr+sd*.07-wd*.08+sd*.012,gr+sd*.066,gr+sd*.07+wd*.08+sd*.012],.0095,8,5),br,'metal'))
vs=[];
for t in np.linspace(0,1,16): W=.024*(1-.25*t)*(1 if t<.86 else max(0,(1-t)/.14)**.7); c=gr+sd*(.07+.62*t); nk_=.0025*max(0,noise.noise(Vector((t*30,0,0)))); vs+=[c+wd*(W-nk_),c+fl*.0045,c-wd*(W-nk_*.5),c-fl*.0045]
bl=mk('blade',vs,[(i*4+k,i*4+(k+1)%4,i*4+4+(k+1)%4,i*4+4+k) for i in range(15) for k in range(4)],False); O.append(paint(bl,'#8c9294','steel'))
belt=[ (waist[0]+math.cos(a)*.2,waist[1]+math.sin(a)*.175-.01,waist[2]+.02) for a in [i/24*2*math.pi for i in range(25)]]; dw=np.array(B(h.at('spine04')))-waist; O.append(paint(tube('belt',[np.array(p)+dw for p in belt],.019,8,2),'#2f1f14','leather')); O.append(paint(box('bk',(.06,.02,.055),tuple(np.array(belt[18])+dw+np.array([0,-.018,0])),bev=.008),br,'metal'))
bpy.data.objects.remove(body); O=[o for o in O if o.name in bpy.data.objects]
thin(skin,16000)
for o in O:
    t={'coat':7000,'legs':4000,'boots':5000,'skirt':9000,'cape':20000}.get(o.name)
    if t: thin(o,t)
for o in O: setV(o,V(o)-np.array([0,0,low]))
L=L-np.array([0,0,low]); print('LANTERN',L); json.dump({'lamp':[float(L[0]),float(L[2]),float(-L[1])]},open(NAME+'.json','w'))
bpy.ops.wm.save_as_mainfile(filepath='/tmp/claude-0/s/564585517200/scratchpad/ul/%s.blend'%NAME); finish(NAME+'.glb',O,32)
