from kit import *; import sys; KIND=sys.argv[1]; random.seed(9); reset(); m='macrodetails/'
TG={'a':[(m+'caucasian-female-old',1.),(m+'universal-female-old-minmuscle-minweight',1.),('cheek/l-cheek-inner-decr',1),('cheek/r-cheek-inner-decr',1)],
'b':[(m+'caucasian-male-old',1.),(m+'universal-male-old-minmuscle-minweight',1.),('cheek/l-cheek-inner-decr',1),('cheek/r-cheek-inner-decr',1),('head/head-age-incr',1)],
'c':[(m+'caucasian-male-old',1.),(m+'universal-male-old-averagemuscle-maxweight',1.05)],'d':[(m+'caucasian-male-old',1.),(m+'universal-male-old-minmuscle-minweight',1.),('cheek/l-cheek-inner-decr',1),('cheek/r-cheek-inner-decr',1)]}
TG['e']=TG['f']=TG['d']; TG['g']=[(m+'caucasian-male-old',1.),(m+'universal-male-old-averagemuscle-maxweight',1.05),('head/head-age-incr',1.),('cheek/l-cheek-inner-decr',1),('cheek/r-cheek-inner-decr',1)]; TG=TG[KIND]; AIM=None
def pose(f,var=None):
    h=Human(TG)
    def R(b,ax,d): h.rot(b,ax,d*f)
    def aim(b,to):
        d=h.dir(b); t=np.array(to,float); t/=np.linalg.norm(t); ax=np.cross(d,t); n=np.linalg.norm(ax); h.rot(b,ax,f*np.degrees(np.arctan2(n,d@t)))
    R('jaw',[1,0,0],{'a':44,'b':42,'c':44,'d':50,'e':52,'f':50,'g':54}[KIND])
    if KIND not in 'cg':
        for b,k in (('upperarm01',1.45),('upperarm02',1.45),('lowerarm01',1.5),('lowerarm02',1.5)):
            for s in 'LR': h.S[f'{b}.{s}']=k
        for b in ('neck01','neck02','neck03'): h.S[b]=1.7
        for s in 'LR':
            for i in range(2,6):
                for j in (1,2,3): h.S[f'finger{i}-{j}.{s}']=1.75
            for j in (1,2,3): h.S[f'finger1-{j}.{s}']=1.5
    if KIND=='a':
        for b,d in (('spine05',8),('spine04',14),('spine03',16),('spine02',14),('spine01',14)): R(b,[1,0,0],d)
        for b in ('neck01','neck02','neck03'): R(b,[1,0,0],6)
        R('head',[1,0,0],-46); R('head',[0,0,1],17); R('neck01',[0,1,0],-6); R('clavicle.L',[0,1,0],-14); R('clavicle.R',[0,1,0],14)
        aim('upperarm01.L',[.55,-.35,.7]); aim('lowerarm01.L',[-.28,-.80,.62]); aim('wrist.L',[-.1,-.45,.9]); aim('upperarm01.R',[-.75,.15,.45]); aim('lowerarm01.R',[-.1,-.55,.8]); aim('wrist.R',[.05,-.75,.6])
    if KIND=='b':
        for b in ('upperleg01','upperleg02','lowerleg01','lowerleg02'):
            for s in 'LR': h.S[f'{b}.{s}']=1.3
        R('root',[1,0,0],68)
        for b,d in (('spine04',10),('spine03',12),('spine02',10)): R(b,[1,0,0],d)
        for b in ('neck01','neck02','neck03'): R(b,[1,0,0],-16)
        R('head',[1,0,0],-46); R('head',[0,0,1],-38); R('neck02',[0,1,0],10)
        aim('upperarm01.L',[.78,.42,.30]); aim('lowerarm01.L',[.12,-.96,.42]); aim('wrist.L',[.1,-.42,.9]); aim('upperarm01.R',[-.80,.30,.62]); aim('lowerarm01.R',[-.02,-.86,.66]); aim('wrist.R',[-.1,-.4,.9])
        aim('upperleg01.L',[.80,.45,.25]); aim('lowerleg01.L',[.22,-.95,-.18]); aim('upperleg01.R',[-.80,.50,-.05]); aim('lowerleg01.R',[-.26,-.93,-.24])
    if KIND=='c':
        for b,k in (('upperarm01',1.2),('upperarm02',1.2),('lowerarm01',1.3),('lowerarm02',1.3)):
            for s in 'LR': h.S[f'{b}.{s}']=k
        for b,d in (('spine04',5),('spine03',9),('spine02',9),('spine01',9)): R(b,[1,0,0],d)
        R('neck01',[1,0,0],12); R('head',[1,0,0],-18); R('head',[0,0,1],-15)
        aim('upperarm01.L',[.50,-.80,.28]); aim('lowerarm01.L',[.02,-.78,.62]); aim('wrist.L',[-.12,-.7,.7]); aim('upperarm01.R',[-.62,-.70,.20]); aim('lowerarm01.R',[-.02,-.92,.36]); aim('wrist.R',[.0,-.95,.3]); aim('upperleg01.L',[.16,-1,.14]); aim('upperleg01.R',[-.18,-1,-.1])
    def arms(L1,L2,R1,R2): aim('upperarm01.L',L1); aim('lowerarm01.L',L2); aim('upperarm01.R',R1); aim('lowerarm01.R',R2); aim('wrist.L',np.array(L2)*.6+np.array([0,.25,.5])); aim('wrist.R',np.array(R2)*.6+np.array([0,.25,.5]))
    if KIND=='d':   # sprinting, both arms out
        for b,d in (('spine05',9),('spine04',13),('spine03',14),('spine02',13),('spine01',12)): R(b,[1,0,0],d)
        R('neck01',[1,0,0],8); R('head',[1,0,0],-60); R('head',[0,0,1],16); R('spine03',[0,1,0],-14)
        arms([.60,-.38,.70],[-.22,-.42,.88],[-.72,.10,.68],[.10,-.52,.85]); aim('upperleg01.L',[.1,-.55,.80]); aim('lowerleg01.L',[.04,-.96,-.22]); aim('upperleg01.R',[-.12,-.86,-.50]); aim('lowerleg01.R',[-.05,-.62,-.78]); R('foot.R',[1,0,0],42)
    if KIND=='e' and var is None:
        for b,d in (('spine05',5),('spine04',9),('spine03',12),('spine02',14),('spine01',14)): R(b,[1,0,0],d)
        R('neck01',[1,0,0],10); R('neck02',[1,0,0],8); R('head',[1,0,0],-52); R('head',[0,0,1],-24); arms([.62,-.30,.72],[-.10,-.72,.68],[-.70,.50,.45],[-.15,.05,.98])
    if KIND=='e' and var is not None: arms(*var)
    if KIND=='g':   # a heavy charge, one hand out, the cleaver up
        for b,k in (('upperarm01',1.25),('upperarm02',1.25),('lowerarm01',1.35),('lowerarm02',1.35)):
            for q in 'LR': h.S[f'{b}.{q}']=k
        for b in ('neck01','neck02','neck03'): h.S[b]=1.5
        for q in 'LR':
            for i in range(2,6):
                for j in (1,2,3): h.S[f'finger{i}-{j}.{q}']=1.35
        for b,d in (('spine04',5),('spine03',8),('spine02',9),('spine01',9)): R(b,[1,0,0],d)
        R('neck01',[1,0,0],10); R('head',[1,0,0],-38); R('head',[0,0,1],15); R('spine03',[0,1,0],-10)
        arms([.66,-.20,.70],[-.16,-.30,.93],[-.93,.02,.30],[-.10,.86,.42]); aim('upperleg01.L',[.26,-.75,.60]); aim('lowerleg01.L',[.06,-1,-.10]); aim('upperleg01.R',[-.30,-.93,-.22]); aim('lowerleg01.R',[-.12,-.80,-.55]); R('foot.R',[1,0,0],24); R('foot.R',[0,1,0],-14)
    if KIND=='f':   # leaping, claws first
        R('root',[1,0,0],62)
        for b,d in (('spine04',4),('spine03',4)): R(b,[1,0,0],d)
        R('neck01',[1,0,0],-8); R('head',[1,0,0],-56); R('head',[0,0,1],21); arms([.74,-.15,.66],[-.18,-.66,.72],[-.76,.34,.55],[.02,-.42,.90]); aim('upperleg01.L',[.55,-.35,.50]); aim('lowerleg01.L',[.10,-.85,-.35]); aim('upperleg01.R',[-.42,-.45,-.75]); aim('lowerleg01.R',[-.10,-.60,-.78]); R('foot.R',[1,0,0],40); R('foot.L',[1,0,0],30)
    for s in 'LR':
        ax=h.R['wrist.'+s]@(h.H['finger5-1.'+s]-h.H['finger2-1.'+s])*(1 if s=='L' else -1); C=(-14,34,26); 
        if KIND=='b': C=(-24,40,14)
        if KIND in 'def': C=(-30,52,30)
        if KIND=='g': C=(62,76,44) if s=='R' else (-22,46,30)
        if KIND=='c': C=(62,76,44) if s=='R' else (18,34,26)
        for i,sp in zip((2,3,4,5),(-9,-2,5,13)):
            nn=np.cross(ax,h.dir('finger3-1.'+s)); h.rot(f'finger{i}-1.{s}',nn*(1 if s=='L' else -1),-sp*f*(0 if KIND=='c' else 1.2))
            for j,a in zip((1,2,3),C): h.rot(f'finger{i}-{j}.{s}',ax,a*f)
    X=h.solve().copy()
    if 1:   # the jaw hangs far too low
        w=h.W[:,[h.names.index(b) for b in h.sub('jaw')]].sum(1); d=-h.R['jaw'][:,1]; q=np.maximum(0,(X-h.at('jaw'))@d); X+=(w*q*{'a':.95,'b':.6,'c':.7,'d':.75,'e':.85,'f':.8,'g':.95}[KIND])[:,None]*d
    for root,k in (('head',{'a':1.12,'b':1.18,'c':1.42,'d':1.16,'e':1.32,'f':1.3,'g':1.62}[KIND]),('wrist.L',{'a':1.5,'b':1.55,'c':1.5,'d':1.5,'e':1.5,'f':1.55,'g':1.6}[KIND]),('wrist.R',{'a':1.5,'b':1.55,'c':1.5,'d':1.5,'e':1.5,'f':1.55,'g':1.6}[KIND])):
        w=h.W[:,[h.names.index(b) for b in h.sub(root)]].sum(1); X+=(X-h.at(root))*w[:,None]*(k-1)
    if KIND in 'cg': X+=h.W[:,[h.names.index(b) for b in h.sub('head')]].sum(1)[:,None]*(h.R['head'][:,1]*(.20 if KIND=='g' else .12)+h.R['head'][:,2]*(.06 if KIND=='g' else .03))
    h.X=X; return h
steps=[pose(1)]; h=steps[-1]; body,ids=blender('body',h.X,h.F['body']); K=[B(s.X[ids]) for s in steps]; setV(body,K[-1]); hw=h.W[ids]; nm=h.names
if KIND in 'cg':
    g=lambda *r: hw[:,sorted({nm.index(b) for x in r for b in h.sub(x)})].sum(1)
    a_=g('upperarm01.L','upperarm01.R'); h_=g('wrist.L')+g('wrist.R'); d_=g('head'); l_=g('upperleg01.L','upperleg01.R'); P0=V(body); N0=Nrm(body)
    for _ in range(4): P0=P0+N0*((.034*(1-a_)*(1-d_)*(1-.6*l_)+.012*a_*(1-h_))[:,None]); setV(body,P0); N0=Nrm(body)
    if KIND=='g':   # the belly: stretched around everything he swallowed
        bc=np.array(B(h.at('spine04')))+np.array([0,-.13,-.02]); br=np.array([.37,.36,.36]); d=(P0-bc)/br; l=np.linalg.norm(d,axis=1); w=np.exp(-np.maximum(0,l-.55)**2/.16)*(1-a_)*(1-d_)*np.clip(1-l_*.9,0,1)*np.clip((.22-(P0[:,1]-bc[1]))/.25,0,1); tgt=bc+d/np.maximum(l,1e-6)[:,None]*br; P0=P0+(tgt-P0)*(w*np.where(l<1.02,1,.25))[:,None]; setV(body,P0)
        ed=np.array([e.vertices[:] for e in body.data.edges]); dg_=np.bincount(ed.ravel(),minlength=len(P0))[:,None]
        for _ in range(14): S_=np.zeros_like(P0); np.add.at(S_,ed[:,0],P0[ed[:,1]]); np.add.at(S_,ed[:,1],P0[ed[:,0]]); P0=P0+(S_/dg_-P0)*(.6*np.clip(w*1.5,0,1))[:,None]
        setV(body,P0)
    K=[P0]
grp=lambda *r: hw[:,sorted({nm.index(b) for x in r for b in h.sub(x)})].sum(1)
Hd=grp('head'); Ha=grp('wrist.L')+grp('wrist.R'); Ar=grp('upperarm01.L')+grp('upperarm01.R'); O=[]; hd=lambda s:np.array(B(s.at('head'))); h0=steps[-1]; fx,up,fw=[B(h0.R['head'][:,i]) for i in range(3)]
skinK=KIND; hk={'a':1.12,'b':1.18,'c':1.42,'d':1.16,'e':1.32,'f':1.3,'g':1.62}[KIND]
def shellof(mask,off,c,mat='cloth',wr=.0,sub=0):
    o=body.copy(); o.data=body.data.copy(); bpy.context.collection.objects.link(o); n=Nrm(o); p=V(o)+n*off
    if wr: p+=n*np.array([wr*(1-abs(noise.noise(Vector((q[0]*5,q[1]*5,q[2]*13))))*2.6) for q in p])[:,None]
    setV(o,p); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not mask[v.index]],context='VERTS'); bm.to_mesh(o.data); bm.free(); thicken(o,.008,1); return paint(o,c,mat)
def mouth_and_eyes(eyes=True):
    ut=B(h.X[sorted({v for f in h.F['helper-upper-teeth'] for v,_ in f})]); lt=B(h.X[sorted({v for f in h.F['helper-lower-teeth'] for v,_ in f})]); ju=B(h.R['jaw'][:,1]); rs=np.random.default_rng(6)
    for T,dn,L0 in ((ut,-up,.034),(lt,ju,.026)):
        x=T@fx; mid=(x.max()+x.min())/2; hw_=(x.max()-x.min())/2
        for u in np.linspace(-.94,.94,15):
            near=np.abs((x-mid)/hw_-u)<.16; c=T[near]; 
            if not len(c): continue
            fr=c[np.argmax(c@fw)]; L=L0*rs.uniform(.65,1.45)*(1.1-.35*abs(u))*{'b':1.5,'d':1.25,'e':1.9,'f':1.75,'g':2.1}.get(KIND,1.1); p=fr-dn*.004; O.append(paint(tube('to',[p,p+dn*L*.5+fw*.003,p+dn*L+fx*rs.uniform(-.004,.004)-fw*.002],lambda t:.0062*(1-t)**.65+.0005,6,2),lin('#a59a72')*rs.uniform(.4,.85)*(.45 if KIND in 'de' else .8),'mask'))
    E=[]
    for g in ('helper-l-eye','helper-r-eye'):
        q=B(h.X[sorted({v for f in h.F[g] for v,_ in f})]); E.append(q.mean(0)); 
        if eyes: r=np.linalg.norm(q-q.mean(0),axis=1).mean(); bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=20,v_segments=14,radius=r*1.0); mm=bpy.data.meshes.new('e'); bm.to_mesh(mm); bm.free(); o=bpy.data.objects.new('e',mm); bpy.context.collection.objects.link(o); setV(o,V(o)+q.mean(0)); mm.polygons.foreach_set('use_smooth',[True]*len(mm.polygons)); O.append(paint(o,'#050404','eye'))
    return E
def flesh(tint,socket):
    sk=body.copy(); sk.data=body.data.copy(); bpy.context.collection.objects.link(sk); sk.vertex_groups.clear(); mm=sk.modifiers.new('s','SUBSURF'); mm.levels=1; apply(sk); p=V(sk); nn=Nrm(sk); p+=nn*np.array([.004*noise.noise(Vector(q)*22)+.007*min(0,noise.noise(Vector(q)*9)) for q in p])[:,None]; C=np.array([lin(tint)*(1+.4*noise.noise(Vector(q)*6)) for q in p])
    for e in E:
        g=np.exp(-((p-e)**2).sum(1)/(.034*hk)**2)[:,None]; p-=fw*g*.010*socket; C*=1-.93*np.minimum(1,g*1.35)*np.array([.93,1,1])
    q=(B(h.X[sorted({v for f in h.F['helper-tongue'] for v,_ in f})])).mean(0); g=np.exp(-((p-q)**2).sum(1)/(.045*hk)**2)[:,None]; C=C*(1-g)+g*lin('#1c0606'); vn=np.array([max(0,1-abs(noise.noise(Vector(z)*7+Vector((5,5,5))))/.035) for z in p])[:,None]; C*=1-.4*vn*np.array([.9,.6,.35]); setV(sk,p); paint(sk,C,'skin'); O.append(thin(sk,34000)); return sk
if KIND=='a':
    # shroud: a big ragged cloth thrown over head, back and shoulders, open at the face
    h0=steps[-1]; top=np.array(B(h0.tip('head'))); top=K[-1][Hd>.9]; top=top[np.argmax(top[:,2])]; fx,up,fw=[B(h0.R['head'][:,i]) for i in range(3)]
    n=92; ss=1.75; vs=[]; 
    for j in range(n):
        for i in range(n):
            u=(i/(n-1)*2-1)*ss*.72; v=(j/(n-1)*2-1); v=(v*.5+.5)*ss*1.18-.10; vs.append((top[0]+u,top[1]+v,top[2]+.05+.02*math.sin(u*14)*math.sin(v*9)))
    cl=mk('shroud',vs,[(j*n+i,j*n+i+1,(j+1)*n+i+1,(j+1)*n+i) for j in range(n-1) for i in range(n-1)]); col=body.copy(); col.data=body.data.copy(); bpy.context.collection.objects.link(col); setV(col,K[-1]+Nrm(col)*.012)
    pin=[(i,1.) for i,v in enumerate(vs) if abs(v[0]-top[0])<.07 and v[1]-top[1]<.10]; cloth(cl,[(col,[V(col)])],64,pin,mass=.5,bend=.9,quality=6); bpy.data.objects.remove(col)
    bm=bmesh.new(); bm.from_mesh(cl.data); lowz=min(v.co.z for v in bm.verts); bmesh.ops.delete(bm,geom=[f for f in bm.faces if noise.noise(Vector(f.calc_center_median())*4.5+Vector((3,1,2)))>.42 and f.calc_center_median().z<top[2]-.55],context='FACES'); bm.to_mesh(cl.data); bm.free()
    O.append(paint(thin(thicken(cl,.006,1),30000),'#3b3a3c','cloth'))
    # a rag dress under the shroud
    ds=[];q1,q2=72,34; wa=np.array(B(h.at('spine02'))); wb=np.array(B(h.at('spine05')))
    for j in range(q2):
        t=j/(q2-1); cc=wa*(1-min(1,t*2.2))+wb*min(1,t*2.2) if t<.45 else wb+np.array([0,0,-(t-.45)*1.35]); 
        for i in range(q1): a=i/q1*2*math.pi; rd=.15+.03*t+.24*max(0,t-.4); ds.append((cc[0]+math.cos(a)*rd*1.1,cc[1]+math.sin(a)*rd,cc[2]))
    dr=mk('dress',ds,[(j*q1+i,j*q1+(i+1)%q1,(j+1)*q1+(i+1)%q1,(j+1)*q1+i) for j in range(q2-1) for i in range(q1)]); col=body.copy(); col.data=body.data.copy(); bpy.context.collection.objects.link(col); setV(col,K[-1]); cloth(dr,[(col,[V(col)])],26,[(i,1.) for i in range(q1*2)],mass=.4,bend=.6,quality=5,selfc=False); bpy.data.objects.remove(col); O.append(paint(outw(thicken(dr,.007,1)),'#2b2726','cloth'))
    E=mouth_and_eyes(False); flesh('#8d8880',1.2)
    # porcelain face
    hc=hd(h); fc=hc+up*.105+fw*.125; U,W=140,96; vs=[]; cols=[]
    eye=[(-.052,.028),(.052,.028)]
    for j in range(W):
        for i in range(U):
            th=(j/(W-1))*math.pi*.5; a=i/U*2*math.pi; x=math.sin(th)*math.cos(a); y=math.sin(th)*math.sin(a); z=math.cos(th); X=x*.125*(1-.14*max(0,-y)); Y=y*.18; Z=z*.085
            c=lin('#cfc5b0').copy()
            for ex,ey in eye: d=math.hypot((X-ex)/.028,(Y-ey)/.022); g=math.exp(-d*d*d*d); Z-=.05*g; c=c*(1-.985*min(1,math.exp(-(d*.93)**6)*1.05)); Z+=.007*math.exp(-((d-1.5)/.4)**2)*(1 if Y>ey else .4)
            Z+=.030*math.exp(-(X/.016)**2-((Y+.018)/.042)**2)+.016*math.exp(-(X/.026)**2-((Y+.038)/.016)**2); Z+=.012*(math.exp(-((abs(X)-.066)/.028)**2-((Y+.035)/.03)**2)); 
            mt=math.exp(-((X/.042)**4)-((Y+.082-.10*X*X/.04)/.0055)**2);  Z+=.009*math.exp(-(X/.036)**2-((Y+.071)/.009)**2)+.010*math.exp(-(X/.03)**2-((Y+.094)/.010)**2); c=c; lp=math.exp(-(X/.032)**2-((Y+.082)/.015)**2); c=c*(1-lp*np.array([.35,.75,.75]))
            for ex,_ in eye: c=c*(1-.35*math.exp(-((abs(X)-.066)/.03)**2-((Y+.035)/.03)**2)*np.array([.1,.45,.4]))
            ck=noise.noise(Vector((X*17,Y*17,4)))+.5*noise.noise(Vector((X*41,Y*41,8))); 
            ck=noise.noise(Vector((X*13,Y*13,4)))+.25*noise.noise(Vector((X*50,Y*50,8))); q_=max(0,min(1,(X+.3*Y+.0)/.05))*math.exp(-(ck/.028)**2); c=c*(1-.85*q_); Z-=.002*q_
            c=c*(.82+.3*noise.noise(Vector((X*9,Y*9,1)))+.12); vs.append(Vector(fc+fx*X+up*Y+fw*Z)); cols.append(c)
    f=mk('mask',vs,[(j*U+i,(j+1)*U+i,(j+1)*U+(i+1)%U,j*U+(i+1)%U) for j in range(W-1) for i in range(U)]); paint(f,np.array(cols),'mask'); apply(f); outw(f)
    bm=bmesh.new(); bm.from_mesh(f.data); bmesh.ops.delete(bm,geom=[g for g in bm.faces if (lambda c: (c-fc)@up< -.012+.030*noise.noise(Vector((((c-fc)@fx)*22,2,3)))+.018*noise.noise(Vector((((c-fc)@fx)*60,5,1)))-.35*((c-fc)@fx))(np.array(g.calc_center_median()))],context='FACES'); bm.to_mesh(f.data); bm.free(); f=thicken(f,.004,0)
    if False and (Nrm(f)@fw).mean()<0: f.data.flip_normals()
    O.append(f); ep=[fc+fx*ex+up*(ey-.002)+fw*.046 for ex,ey in eye]
    k=3.7

if KIND=='b':
    E=mouth_and_eyes(); sk=flesh('#8a8378',1.6); ep=[e+fw*.012 for e in E]; fc=(E[0]+E[1])/2
    # spine and ribs push at the skin, and filthy bandages hang from it
    for nme in ('spine05','spine04','spine03','spine02','spine01'):
        for t in (.25,.75):
            c=np.array(B(h.at(nme)))*(1-t)+np.array(B(h.tip(nme)))*t; bk=-B(h.R[nme][:,2]); q=K[-1][np.argsort(((K[-1]-c)@bk)*-1+4*np.linalg.norm(np.cross(K[-1]-c,bk),axis=1))[0]]; O.append(paint(outw(tube('v',[q-bk*.03,q+bk*.022,q+bk*.045],lambda u:.026*(1-u*.75),8,3)),'#7d766a','skin'))
    O.append(shellof((Ar+Hd+Ha<.12)&(grp('lowerleg01.L')+grp('lowerleg01.R')<.05)&(grp('spine03')<.5),.012,'#2b2521','cloth',.010))
    rs=np.random.default_rng(4); FL=K[-1][:,2].min()
    for i in rs.permutation(np.where((Ar>.8)&(Ha<.1)|(Hd+Ha+Ar<.1))[0])[:46]:
        p=K[-1][i]; L=rs.uniform(.12,.42); L=min(L,max(.03,p[2]-FL-.03)); w=rs.uniform(.012,.03); a=rs.uniform(0,3.1); d=np.array([math.cos(a),math.sin(a),0]); vs=[]
        for j in range(9): t=j/8; c=p+np.array([.03*math.sin(t*5+i),.03*math.cos(t*4+i),-.02-L*t]); ww=w*(1-.55*t)*(1+.3*math.sin(t*17+i)); vs+=[c-d*ww,c+d*ww]
        o=mk('rag',vs,[(2*j,2*j+1,2*j+3,2*j+2) for j in range(8)]); O.append(paint(thicken(o,.004,0),'#4a4034','cloth',.4,int(i)))
    k=3.8
if KIND=='c':
    E=mouth_and_eyes(); sk=flesh('#94806c',1.7); P=K[-1]
    O.append(shellof((Hd<.35)&(Ha<.3)&(grp('lowerarm01.L')+grp('lowerarm01.R')<.55),.016,'#4d453a','cloth',.014)); O.append(shellof((grp('foot.L')+grp('foot.R')>.03),.03,'#1f1712','leather',.004))
    hc=hd(h); cen=hc+up*.20+fw*.06; f3=lambda v: Vector(cen+fx*v.x-fw*v.y+up*v.z)
    iron='#4a3a2c'; RR=.215
    for z,rad,tk in ((-.225,RR*1.02,.016),(-.10,RR*1.01,.007),(.05,RR*1.01,.007),(.185,RR*1.02,.013)): O.append(paint(tube('rg',[f3(Vector((math.cos(a)*rad,math.sin(a)*rad,z))) for a in [i/36*2*math.pi for i in range(37)]],tk,8),iron,'metal'))
    for i in range(9): a=(i+.5)/9*2*math.pi-math.pi/2; q=lambda z,m,j=0:f3(Vector((math.cos(a)*RR*m+.006*math.sin(i*7+z*9),math.sin(a)*RR*m,z))); O.append(paint(tube('br',[q(-.225,1),q(-.1,1.04),q(.05,1.03+(.10 if i==5 else 0)),q(.185,1)],.0085,7,4),iron,'metal'))
    O.append(paint(lathe('cap',[(RR*1.18,.175),(RR*1.22,.185),(RR*1.15,.20),(RR*.8,.25),(RR*.5,.30),(RR*.42,.31),(RR*.42,.345),(RR*.5,.352),(RR*.3,.385),(0,.392)],40,(0,0,0),f3),iron,'metal')); O.append(paint(lathe('cap2',[(0,.17),(RR*1.18,.172)],40,(0,0,0),f3),'#1a1410','metal')); O.append(paint(lathe('col',[(RR*.75,-.29),(RR*1.12,-.27),(RR*1.16,-.245),(RR*1.05,-.225),(RR*.7,-.225)],40,(0,0,0),f3),iron,'metal')); O.append(paint(tube('hr',[f3(Vector((.07*math.cos(a),0,.43+.05*math.sin(a)))) for a in [i/20*2*math.pi for i in range(21)]],.011,8),iron,'metal'))
    fc=cen; ep=[e+fw*.012 for e in E]
    # leather apron over the belly, really draped
    ch=np.array(B(h.at('spine01'))); n1,n2=44,56; fr=P[(np.abs(P[:,0])<.25)&(Hd+Ar<.2)][:,1].min()-.05; vs=[((i/(n1-1)-.5)*(.46+.62*min(1,t*2.2)),fr,ch[2]+.02-t*1.12) for t in [j/(n2-1) for j in range(n2)] for i in range(n1)]
    ap=mk('apron',vs,[(j*n1+i,j*n1+i+1,(j+1)*n1+i+1,(j+1)*n1+i) for j in range(n2-1) for i in range(n1-1)]); col=body.copy(); col.data=body.data.copy(); bpy.context.collection.objects.link(col); setV(col,P+Nrm(col)*.03); cloth(ap,[(col,[V(col)])],30,[(i,1.) for i in range(n1)],mass=.7,bend=4,quality=5,selfc=False); bpy.data.objects.remove(col); ap=thicken(ap,.010,1); q=V(ap); s_=np.array([max(0,noise.noise(Vector((z[0]*4,z[2]*3,7)))+.28*noise.noise(Vector((z[0]*17,z[2]*9,2)))+.12) for z in q]); paint(ap,lin('#4a3524')*(1-np.minimum(1,s_*2.4)[:,None]*np.array([.55,.86,.88])),'leather'); O.append(ap)
    for s in (-1,1): O.append(paint(tube('stp',[(s*.21,fr+.02,ch[2]+.02),(s*.16,fr+.05,ch[2]+.16),tuple(np.array(B(h.at('neck01')))+np.array([s*.15,.02,.12]))],.013,8,5),'#2c1d12','leather'))
    # a cleaver as long as the hero
    a,b_=[np.array(B(h.at(f'finger{i}-2.R'))) for i in (2,5)]; g=(a+b_)/2*.5+.5*(np.array(B(h.at('finger3-1.R')))+np.array(B(h.tip('finger3-3.R'))))/2; dd=np.array([.12,-.50,-.86]); dd/=np.linalg.norm(dd); wd=np.array([-.95,-.25,.0]); O.append(paint(tube('hd',[g-dd*.12,g,g+dd*.13],.019,10,3),'#3a2618','bark')); fl=np.cross(dd,wd); pr=[(-.03,.12),(.16,.12),(.185,.18),(.18,.50),(.12,.53),(-.03,.50)]; vs=[]
    for s,z in ((1,0),(-1,0)): vs+=[g+wd*u+dd*v+fl*s*(.007 if u<.15 else .001) for u,v in pr]
    n=len(pr); O.append(paint(outw(mk('cl',vs,[tuple(range(n)),tuple(range(n,2*n))[::-1]]+[(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)],False)),'#77756e','steel'))
    k=2.75
def raw(P_,col,mat,mask,amp,tris,sub=1):
    o=body.copy(); o.data=body.data.copy(); bpy.context.collection.objects.link(o); o.vertex_groups.clear(); setV(o,P_); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not mask[v.index]],context='VERTS'); bm.to_mesh(o.data); bm.free()
    if sub: mm=o.modifiers.new('s','SUBSURF'); mm.levels=1; apply(o)
    p=V(o); n=Nrm(o); p+=n*np.array([amp*(noise.noise(Vector(q)*19)+1.5*min(0,noise.noise(Vector(q)*8))) for q in p])[:,None]; setV(o,p); paint(o,np.array([lin(col)*(1+.6*noise.noise(Vector(q)*7)) for q in p]),mat); O.append(thin(o,tris)); return o
def ball(c,r,col,mat):
    bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=22,v_segments=16,radius=r); mm=bpy.data.meshes.new('e'); bm.to_mesh(mm); bm.free(); o=bpy.data.objects.new('e',mm); bpy.context.collection.objects.link(o); setV(o,V(o)+c); mm.polygons.foreach_set('use_smooth',[True]*len(mm.polygons)); O.append(paint(o,col,mat)); return o
def dig(o,ctr,rad,deep,dark=.95):
    p=V(o); C=np.empty(len(p)*4,'f'); o.data.color_attributes['Col'].data.foreach_get('color',C); C=C.reshape(-1,4)
    for c in ctr: g=np.exp(-((p-c)**2).sum(1)/rad**2)[:,None]; p=p-fw*g*deep; C[:,:3]*=1-dark*np.minimum(1,g*1.3)
    setV(o,p); o.data.color_attributes['Col'].data.foreach_set('color',C.ravel())
if KIND in 'def':
    tg=B(h.X[sorted({v for f in h.F['helper-tongue'] for v,_ in f})]).mean(0); all_=np.ones(len(ids),bool)
if KIND=='d':
    E=mouth_and_eyes(False); o=raw(K[-1],'#1a1512','burnt',all_,.010,46000); dig(o,E,.036*hk,.016)
    for e in E: ball(e-fw*.004,.0125,'#ffffff','ember')
    ball(tg-fw*.03,.030,'#ffffff','ember'); rs=np.random.default_rng(5); N0=Nrm(body)   # skin that burnt and curled away
    for i in rs.permutation(np.where((Ha<.1)&(Hd<.2))[0])[:90]:
        p=K[-1][i]; n_=N0[i]; L=rs.uniform(.02,.07); d=np.cross(n_,rs.normal(size=3)); d/=np.linalg.norm(d)+1e-9; s2=np.cross(n_,d); w=rs.uniform(.008,.022); vs=[]
        for j in range(5): t=j/4; c=p-n_*.004+d*L*t*.8+n_*L*t*t*1.1; vs+=[c-s2*w*(1-.7*t),c+s2*w*(1-.7*t)]
        o=mk('fl',vs,[(2*j,2*j+1,2*j+3,2*j+2) for j in range(4)]); O.append(paint(thicken(o,.003,0),'#15100d','burnt'))
    ep=[e+fw*.012 for e in E]; fc=(E[0]+E[1])/2; k=3.9
if KIND=='e':
    E=mouth_and_eyes(); up_=(grp('upperleg01.L')+grp('upperleg01.R')<.15); o=raw(K[-1],'#1b181b','wet',up_,.006,30000); dig(o,E,.032*hk,.012)
    fA=[([.95,.18,.1],[.30,-.55,.75]),([.80,.52,.2],[.55,.05,.82]),([.93,-.05,.25],[.10,-.15,.97]),([.86,-.35,.30],[-.05,-.62,.78]),([.90,.10,.12],[.42,-.12,.90])]; mir=lambda a:[-a[0],a[1],a[2]]
    vs_=[pose(1,(*fA[i],*[mir(q) for q in fA[j]])) for i,j in ((0,1),(3,0),(1,3),(2,4),(4,2))]; tors=(Hd<.2)&(grp('neck01')<.4)&up_
    b0=np.array(B(h.at('root'))); drip=[K[-1][(Ar>.5)|(Hd>.5)]]
    for i,ph in enumerate((10,24,42,62,78,86)):
        v=vs_[(0,1,2,3,4,3)[i]]; q=B(v.X[ids]); t0=np.array(B(v.at('spine01')))+np.array([0,.01,-.02]); r0=np.array(B(v.at('root'))); a=math.radians(ph); Rx=np.array([[1,0,0],[0,math.cos(a),math.sin(a)],[0,-math.sin(a),math.cos(a)]]); yw=math.radians((-7,9,-5,12,20,25)[i]); Rz=np.array([[math.cos(yw),-math.sin(yw),0],[math.sin(yw),math.cos(yw),0],[0,0,1]]); M_=Rz@Rx
        q=(q-t0)@M_.T+b0; b0=(r0-t0)@M_.T+b0; raw(q,'#1b181b','wet',tors,.006,17000,0); drip.append(q[Ar>.5])
    rs=np.random.default_rng(8); D=np.concatenate(drip); g0=D[:,2].min()
    for i in rs.permutation(len(D))[:80]:
        p=D[i]; L=min(rs.uniform(.05,.34),max(.02,p[2]-g0)); O.append(paint(tube('dr',[p,p-np.array([0,0,L*.45]),p-np.array([0,0,L*.92]),p-np.array([0,0,L])],lambda t:.0045*(1-t)+(.004 if .55<t<.95 else .001),5,2),'#141114','wet'))
    P=K[-1]; N0=Nrm(body); hc=hd(h); lz=(P-hc)@fw; ly=(P-hc)@up; lx=(P-hc)@fx; sc_=np.where((Hd>.9)&(ly>.115*hk)&(lz<.13*hk)|((Hd>.9)&(ly>.05*hk)&(lz<.02)))[0]
    for i in rs.permutation(sc_)[:300]:
        p=P[i]; L=rs.uniform(.30,.85); par=lx[i]; 
        if lz[i]>.02 and abs(par)<.035: continue
        q=[p-N0[i]*.004,p+N0[i]*.025]; d=N0[i]*.6; side_=np.sign(lx[i]) or 1
        for j in range(9): d=d*.55+np.array([0,0,-1.])*.6+fx*side_*(.62 if j<4 else .12)+fw*(.05 if (lz[i]>.0 and j<2) else 0)+rs.normal(size=3)*.10; d/=np.linalg.norm(d); q.append(q[-1]+d*L/9)
        O.append(paint(tube('h',q,lambda t:.0075*(1-t)**.6+.0012,4,1),lin('#141012')*rs.uniform(.5,1.4),'hairb'))
    ep=[e+fw*.016 for e in E]; fc=(E[0]+E[1])/2; k=3.3
if KIND=='f':
    E=mouth_and_eyes(False); o=raw(K[-1],'#4f0f0c','muscle',all_,.006,52000); dig(o,E,.030*hk,.004,.8); q=V(o); g=np.exp(-((q-tg)**2).sum(1)/(.05*hk)**2)[:,None]; C=np.empty(len(q)*4,'f'); o.data.color_attributes['Col'].data.foreach_get('color',C); C=C.reshape(-1,4)
    te=np.array([max(0,1-abs(noise.noise(Vector((z[0]*6,z[1]*6,z[2]*3))))/.06) for z in q])[:,None]; C[:,:3]=C[:,:3]*(1-.6*te)+lin('#7a4a38')*.5*te; C[:,:3]*=1-.85*g; o.data.color_attributes['Col'].data.foreach_set('color',C.ravel())
    for e in E:   # no eyelids
        r=.0172*hk; o=ball(e+fw*.002,r,'#a89a72','eye'); p=V(o)-(e+fw*.002); g=p@fw/r; paint(o,np.where((g>.975)[:,None],lin('#050303'),np.where((g>.93)[:,None],lin('#6b5a1e'),np.array([lin('#b0a27a')*(1-.75*max(0,1-abs(noise.noise(Vector(z)*160))/.12)*np.array([.1,.9,.9])) for z in p]))),'eye')
    rs=np.random.default_rng(8)
    for i in rs.permutation(np.where((Ar>.5)|(Hd>.5))[0])[:46]: p=K[-1][i]; L=rs.uniform(.03,.20); O.append(paint(tube('dr',[p,p+np.array([0,L*.35,-L*.4]),p+np.array([0,L*.8,-L])],lambda t:.004*(1-t)+.0012,5,2),'#4a0806','muscle'))
    ep=[]; fc=(E[0]+E[1])/2; k=4.0
if KIND=='g':
    E=mouth_and_eyes(); P=K[-1]; all_=np.ones(len(ids),bool); lg=grp('upperleg01.L','upperleg01.R'); ft=grp('foot.L','foot.R'); tg=B(h.X[sorted({v for f in h.F['helper-tongue'] for v,_ in f})]).mean(0)
    o=raw(P,'#5a3d2e','grease',all_,.004,95000); dig(o,E,.030*hk,.010); q=V(o); C=np.empty(len(q)*4,'f'); cd=o.data.color_attributes['Col'].data; cd.foreach_get('color',C); C=C.reshape(-1,4)
    for i,z in enumerate(q):   # soot, sores and grease
        a=noise.noise(Vector(z)*5); b=noise.noise(Vector(z)*17+Vector((3,3,3))); C[i,:3]*=(1-.7*max(0,a+.15)); C[i,:3]=C[i,:3]*(1-max(0,b-.3)*1.6)+lin('#5a120a')*max(0,b-.3)*1.6
    cd.foreach_set('color',C.ravel()); ball(tg-fw*.045,.042,'#ffffff','ember')
    O.append(shellof(((lg>.45)|((P[:,2]<bc[2]-.24)&(Ha+Ar<.1)))&(ft<.2)&(grp('lowerleg01.L','lowerleg01.R')<.75),.020,'#2a211b','cloth',.016)); O.append(shellof(ft>.03,.030,'#17110d','leather',.004)); b=O[-1]; vg=b.vertex_groups.new(name='toe'); vg.add(list(range(len(b.data.vertices))),1.,'REPLACE'); mo=b.modifiers.new('sm','SMOOTH'); mo.factor=.7; mo.iterations=18; apply(b); setV(b,V(b)+Nrm(b)*.02)
    # the cage on his head, bitten open at the front
    hc=hd(h); cen=hc+up*.225+fw*.075; f3=lambda v: Vector(cen+fx*v.x-fw*v.y+up*v.z); iron='#4a3626'; RR=.25; hc=hc+up*.09; lt0=B(h.X[sorted({v for f in h.F['helper-lower-teeth'] for v,_ in f})]); ZB=min(-.255,((lt0-cen)@up).min()-.085); print('ZB',ZB); ph=-math.pi/2
    for z,rad,tk,gap in ((ZB,RR*1.02,.019,0),(ZB*.42,RR*1.01,.0085,.95),(.055,RR*1.01,.0085,.62),(.205,RR*1.02,.015,0)): n=40; aa=[ph+gap+(2*math.pi-2*gap)*i/n for i in range(n+1)]; O.append(paint(tube('rg',[f3(Vector((math.cos(a)*(rad+(.05*max(0,1-min(i,n-i)/2.) if gap else 0)),math.sin(a)*(rad+(.05*max(0,1-min(i,n-i)/2.) if gap else 0)),z+(.03*max(0,1-min(i,n-i)/2.) if gap else 0)))) for i,a in enumerate(aa)],tk,8),iron,'metal'))
    for i in range(13):
        a=ph+(i-6)*2*math.pi/13; fr=abs(i-6); q=lambda z,m,t=0:f3(Vector((math.cos(a+t)*RR*m,math.sin(a+t)*RR*m,z)))
        if fr<=2: sg=(i-6)*.10; O.append(paint(tube('b1',[q(.205,1),q(.16,1.03),q(.125,1.12+.05*fr,sg),q(.12,1.34+.06*(i%2),sg*1.8)],lambda t:.0105*(1-.55*t),7,4),iron,'metal')); O.append(paint(tube('b2',[q(ZB,1),q(ZB+.04,1.05),q(ZB+.07,1.17,sg),q(ZB+.055,1.38+.07*((i+1)%2),sg*1.9)],lambda t:.0105*(1-.55*t),7,4),iron,'metal'))
        else: O.append(paint(tube('br',[q(ZB,1),q(ZB*.42,1.03),q(.055,1.03),q(.205,1)],.0105,7,4),iron,'metal'))
    O.append(paint(lathe('cap',[(RR*1.20,.195),(RR*1.24,.205),(RR*1.17,.222),(RR*.84,.275),(RR*.5,.335),(RR*.42,.345),(RR*.42,.385),(RR*.5,.392),(RR*.3,.428),(0,.435)],48,(0,0,0),lambda v:f3(v+Vector((.012*noise.noise(v*14),.012*noise.noise(v*14+Vector((5,0,0))),.016*noise.noise(v*11))))),iron,'metal')); O.append(paint(lathe('cap2',[(0,.19),(RR*1.2,.192)],40,(0,0,0),f3),'#120d0a','metal')); O.append(paint(lathe('col',[(RR*.62,ZB-.075),(RR*1.12,ZB-.047),(RR*1.17,ZB-.02),(RR*1.06,ZB),(RR*.7,ZB)],48,(0,0,0),f3),iron,'metal')); O.append(paint(tube('hr',[f3(Vector((.075*math.cos(a),0,.48+.055*math.sin(a)))) for a in [i/20*2*math.pi for i in range(21)]],.012,8),iron,'metal'))
    # burning oil runs from the mouth
    rs=np.random.default_rng(12); lt=B(h.X[sorted({v for f in h.F['helper-lower-teeth'] for v,_ in f})]); lipz=lt[np.argsort(-(lt@fw))[:30]]
    for i in range(13): p=lipz[rs.integers(len(lipz))]+fw*.022+up*.0; L=rs.uniform(.08,.36); w=rs.uniform(.0035,.0075); O.append(paint(tube('ol',[p-fw*.02,p+fw*.004-np.array([0,0,.02]),p+fw*.006-np.array([0,0,L*.5]),p+fw*.004-np.array([0,0,L*.93]),p-np.array([0,0,L])+fw*.004],lambda t,w=w:w*(.75-.5*t)+(w*.9*math.exp(-((t-.95)/.05)**2)),7,4),'#ffffff','oil'))
    for e in E: ball(e+fw*.0205*hk*.93,.0068*hk,'#ffffff','ember')
    # belt of stolen lamps
    def lampy(c,k,lit,tilt):
        c=np.array(c); ca,sa=math.cos(tilt),math.sin(tilt); g=lambda v:Vector((c[0]+k*(v.x*ca-v.z*sa),c[1]+k*v.y,c[2]+k*(v.x*sa+v.z*ca)-.235*k))
        for pr in ([(0,-.155),(.098,-.155),(.104,-.14),(.078,-.115),(0,-.1)],[(.09,.1),(.108,.105),(.075,.14),(.05,.17),(.05,.19),(.03,.205),(0,.21)]): O.append(paint(lathe('d',pr,16,(0,0,0),g),'#5a4026','metal'))
        for i in range(6): a=i*math.pi/3; O.append(paint(tube('w',[g(Vector((math.cos(a)*.085,math.sin(a)*.085,-.12))),g(Vector((math.cos(a)*.09,math.sin(a)*.09,0))),g(Vector((math.cos(a)*.087,math.sin(a)*.087,.11)))],.0065*k,6,2),'#5a4026','metal'))
        O.append(paint(tube('h',[g(Vector((.03*math.cos(a),0,.225+.03*math.sin(a)))) for a in [i/12*2*math.pi for i in range(13)]],.007*k,6),'#5a4026','metal'))
        if lit: O.append(paint(lathe('fl',[(0,-.07),(.022,-.05),(.026,-.02),(.012,.03),(0,.06)],12,(0,0,0),g),'#ffffff','ember'))
    tor=P[(Ar<.1)&(Hd<.1)&(lg<.6)]; bz=bc[2]-.235; ring=[]
    for i in range(41):
        a=i/40*2*math.pi; d=np.array([math.cos(a),math.sin(a)]); m_=tor[np.abs(tor[:,2]-bz)<.05]; cc=np.array([bc[0],bc[1]+.10]); q=(m_[:,:2]-cc); al=q@d; pe=np.abs(q@np.array([-d[1],d[0]])); al=al[pe<.05]; R_=(al.max() if len(al) else .3)+.022; ring.append(np.array([cc[0]+d[0]*R_,cc[1]+d[1]*R_,bz]))
    O.append(paint(tube('belt',ring,.026,10,2),'#1f150e','leather'))
    for n_,(i,k_,lit) in enumerate(((21,.72,0),(24,.86,1),(27,.70,0),(33,.74,0),(36,.88,1),(39,.72,0))): p=ring[i]+np.array([ring[i][0]-bc[0],ring[i][1]-bc[1],0])*.09; lampy(p+np.array([0,0,-.02]),k_,lit,(-.16,.10,-.08,.12,-.10,.17)[n_])
    # straps over the shoulders and a hook chain
    for s_ in (-1,1): O.append(paint(tube('st',[ring[30+s_*4]+np.array([0,-.004,0]),*[ (lambda c:c)(tor[np.argmin(np.abs(tor[:,0]-s_*x)+np.abs(tor[:,2]-z)+.8*(tor[:,1]-tor[:,1].min()))])+np.array([0,-.018,0]) for x,z in ((.20,bz+.20),(.215,bz+.38),(.20,bz+.56))],np.array(B(h.at('neck01')))+np.array([s_*.17,.0,.10])],.015,8,5),'#1f150e','leather'))
    a,b_=[np.array(B(h.at(f'finger{i}-2.R'))) for i in (2,5)]; g=(a+b_)/2*.5+.5*(np.array(B(h.at('finger3-1.R')))+np.array(B(h.tip('finger3-3.R'))))/2; dd=np.array([.34,-.30,.89]); dd/=np.linalg.norm(dd); wd=np.array([.90,.0,-.36]); wd-=dd*(wd@dd); wd/=np.linalg.norm(wd); O.append(paint(tube('hd',[g-dd*.13,g,g+dd*.15],.021,10,3),'#3a2618','bark')); fl=np.cross(dd,wd); pr=[(-.04,.13),(.20,.13),(.225,.20),(.232,.32),(.215,.36),(.224,.40),(.222,.60),(.14,.635),(-.04,.60)]; vs=[]; nv=len(pr)
    for s_,z in ((1,0),(-1,0)): vs+=[g+wd*u+dd*v+fl*s_*(.008 if u<.19 else .001) for u,v in pr]
    cl=outw(mk('cl',vs,[tuple(range(nv)),tuple(range(nv,2*nv))[::-1]]+[(i,i+nv,(i+1)%nv+nv,(i+1)%nv) for i in range(nv)],False)); O.append(paint(cl,np.array([lin('#7a766c') if j%nv not in(1,2,3,4,5,6) else lin('#4a0f0a') for j in range(2*nv)]),'steel'))
    ep=[e+fw*.020 for e in E]; fc=(E[0]+E[1])/2; k=3.0
bpy.data.objects.remove(body); lo=min(V(o)[:,2].min() for o in O if o.data.materials[0].name in('skin','leather','burnt','wet','muscle','grease')) if KIND!='a' else 0
for o in O: setV(o,(V(o)-np.array([0,0,lo]))*k)
to=lambda e:[float(e[0]*k),float((e[2]-lo)*k),float(-e[1]*k)]; J={'eyes':[to(e) for e in ep],'face':to(fc),**({'belly':to(bc),'br':float(br[0]*k),'mouth':to(tg)} if KIND=='g' else {})}; print(J,'n',sum(len(o.data.polygons) for o in O)); json.dump(J,open(f'foe-{KIND}.json','w')); finish(f'foe-{KIND}.glb',O,32,1.4)
