from kit import *; import sys, os; KIND=sys.argv[1]; random.seed(4); reset(); m='macrodetails/'; ur='universal-male-young-'
W=KIND[0]=='w'; CAP=KIND=='cap'; GOB=KIND[:3]=='gob'; ORC=KIND=='orc'; TROLL=KIND=='troll'; MON=GOB or ORC or TROLL
ears=lambda k:[(f'ears/{s}-ear-{t}',v) for s in 'lr' for t,v in (('shape-pointed',1),('scale-incr',k),('wing-incr',1),('scale-vert-incr',k*.6))]
TG={'w':[(m+'caucasian-male-young',1.),(m+ur+'averagemuscle-averageweight',.8),(m+ur+'averagemuscle-minweight',.2),('cheek/l-cheek-inner-decr',.7),('cheek/r-cheek-inner-decr',.7),('cheek/l-cheek-bones-incr',.5),('cheek/r-cheek-bones-incr',.5),('chin/chin-width-incr',.3)],
'c':[(m+'caucasian-male-young',1.),(m+ur+'maxmuscle-averageweight',1.)],
'g':[(m+'caucasian-male-old',1.),(m+'universal-male-old-minmuscle-minweight',.6),(m+ur+'averagemuscle-minweight',.4),('nose/nose-scale-depth-incr',1),('nose/nose-hump-incr',1),('nose/nose-point-down',1),('nose/nose-scale-vert-incr',1),('chin/chin-triangle',1),('cheek/l-cheek-inner-decr',1),('cheek/r-cheek-inner-decr',1),('head/head-age-incr',1)]+ears(1.),
'o':[(m+'african-male-young',1.),(m+ur+'maxmuscle-averageweight',1.1),('chin/chin-prognathism-incr',1),('chin/chin-width-incr',1),('chin/chin-prominent-incr',.8),('nose/nose-nostrils-width-incr',1),('nose/nose-scale-vert-decr',.8),('nose/nose-point-up',1),('nose/nose-flaring-incr',1),('head/head-age-incr',.8),('head/head-square',.6)]+ears(.6),
't':[(m+'african-male-young',.5),(m+'caucasian-male-old',.5),(m+ur+'maxmuscle-maxweight',1.1),('chin/chin-prognathism-incr',1),('chin/chin-width-incr',1),('nose/nose-scale-depth-incr',1),('nose/nose-scale-horiz-incr',1),('nose/nose-point-width-incr',1),('nose/nose-scale-vert-incr',1),('nose/nose-point-down',1),('head/head-age-incr',1),('head/head-scale-vert-decr',.6)]+ears(.8)}[KIND[0]]
HK=1.1 if W else 1.06 if CAP else 1.5 if GOB else 1.12 if ORC else 1.5; WK=1.14 if W else 1.16 if CAP else 1.4 if GOB else 1.32 if ORC else 1.5
def pose(f):
    h=Human(TG)
    def R(b,ax,d): h.rot(b,ax,d*f)
    def aim(b,to):
        d=h.dir(b); t=np.array(to,float); t/=np.linalg.norm(t); ax=np.cross(d,t); n=np.linalg.norm(ax); h.rot(b,ax,f*np.degrees(np.arctan2(n,d@t)))
    def lean(k,tw=0,s=0):
        for b in ('spine04','spine03','spine02','spine01'): R(b,[1,0,0],k/4); R(b,[0,1,0],tw/4); R(b,[0,0,1],s/4)
    def arm(s,u,l): aim('upperarm01.'+s,u); aim('lowerarm01.'+s,l)
    def leg(s,u,l,toe=0,flat=1): aim('upperleg01.'+s,u); aim('lowerleg01.'+s,l); R('foot.'+s,[0,1,0],toe); R('foot.'+s,[1,0,0],(0 if flat else 38))
    if KIND=='w1':   # on guard, seen from behind
        lean(12,18); R('head',[0,1,0],-14); arm('R',[-.62,-.72,.10],[-.36,-.10,.95]); arm('L',[.70,-.62,.35],[.10,.05,.98]); leg('L',[.22,-.86,.52],[.06,-.98,-.12],10); leg('R',[-.34,-.90,-.22],[-.16,-.90,-.42],-32)
    if KIND=='w2':   # end of a wide cut, seen from above
        lean(24,42,4); R('head',[0,1,0],-24); R('head',[1,0,0],-14); arm('R',[.05,-.30,.95],[.80,-.10,.60]); arm('L',[.80,-.40,-.35],[.60,-.55,-.40]); leg('L',[.14,-.55,.82],[.02,-1,-.10],0); leg('R',[-.30,-.80,-.52],[-.14,-.62,-.78],-30,0)
    if KIND=='w3':   # torch up, sword low, looking up at something huge
        lean(-4,-16); R('head',[1,0,0],-20); R('neck01',[1,0,0],-10); arm('L',[.62,.42,.62],[.18,.86,.42]); arm('R',[-.60,-.78,-.12],[-.48,-.62,.52]); leg('L',[.20,-.92,.30],[.06,-.98,-.14],12); leg('R',[-.30,-.90,-.30],[-.14,-.92,-.34],-30)
    if CAP:
        lean(9,-14); R('head',[0,1,0],10); R('head',[1,0,0],6); arm('R',[-.72,-.36,.42],[-.30,.84,.38]); arm('L',[.66,-.70,.10],[.18,-.62,.74]); leg('L',[.20,-.80,.56],[.04,-1,-.06],8); leg('R',[-.28,-.94,-.20],[-.12,-.88,-.44],-30)
    if KIND=='gob1':
        lean(44,0); R('neck01',[1,0,0],-20); R('head',[1,0,0],-34); R('head',[0,0,1],14); arm('R',[-.78,.50,.20],[-.16,.84,.42]); arm('L',[.66,-.20,.72],[.10,-.30,.95]); leg('L',[.50,-.42,.78],[.10,-.92,-.30],20); leg('R',[-.52,-.70,-.40],[-.10,-.60,-.80],-20,0)
    if KIND=='gob2':
        lean(52,-20); R('neck01',[1,0,0],-24); R('head',[1,0,0],-36); R('head',[0,0,1],-18); arm('R',[-.66,-.40,.62],[-.10,-.10,.98]); arm('L',[.80,.10,.36],[.30,.60,.70]); leg('L',[.56,-.62,.50],[.16,-.94,-.24],26); leg('R',[-.60,-.60,.40],[-.20,-.92,-.36],-26)
    if ORC:
        lean(18,10); R('neck01',[1,0,0],-4); R('head',[1,0,0],-20); arm('R',[-.80,.42,.10],[-.10,.92,.20]); arm('L',[.74,-.50,.40],[.20,-.40,.88]); leg('L',[.30,-.74,.60],[.06,-1,-.08],12); leg('R',[-.36,-.88,-.26],[-.14,-.80,-.56],-26,0)
    if TROLL:
        lean(26,-14); R('neck01',[1,0,0],10); R('head',[1,0,0],-34); R('head',[0,0,1],10); arm('R',[-.84,.44,.12],[-.02,.94,.30]); arm('L',[.62,-.34,.70],[-.06,-.66,.76]); leg('L',[.36,-.72,.58],[.10,-.98,-.10],14); leg('R',[-.40,-.88,-.12],[-.14,-.90,-.40],-24)
        for b in ('upperarm01','upperarm02','lowerarm01','lowerarm02'):
            for s in 'LR': h.S[f'{b}.{s}']=1.25
        for b in ('upperleg01','upperleg02','lowerleg01','lowerleg02'):
            for s in 'LR': h.S[f'{b}.{s}']=.84
    if GOB:
        for b in ('upperarm01','lowerarm01','lowerarm02'):
            for s in 'LR': h.S[f'{b}.{s}']=1.28
        for b in ('upperleg01','upperleg02'):
            for s in 'LR': h.S[f'{b}.{s}']=.85
    if MON: R('jaw',[1,0,0],38 if not ORC else 34)
    for s in 'LR':
        ax=h.R['wrist.'+s]@(h.H['finger5-1.'+s]-h.H['finger2-1.'+s])*(1 if s=='L' else -1); g=s=='R' or KIND=='w3'; C=(66,80,46) if g else (-12,44,30) if MON else (24,38,26) if not CAP else (55,70,40)
        for i in (2,3,4,5):
            for j,a in zip((1,2,3),C): h.rot(f'finger{i}-{j}.{s}',ax,a*f)
        for j,a in ((2,30),(3,40)): h.rot(f'finger1-{j}.{s}',ax,a*f*(1 if g else .3))
    X=h.solve().copy()
    for root,k in (('head',HK),('wrist.L',WK),('wrist.R',WK)): w=h.W[:,[h.names.index(b) for b in h.sub(root)]].sum(1); X+=(X-h.at(root))*w[:,None]*(k-1)
    h.X=X; return h
steps=[pose(ease(i/7)) for i in range(8)]; h=steps[-1]; body,ids=blender('body',h.X,h.F['body']); K=[B(s.X[ids]) for s in steps]; hw=h.W[ids]; nm=h.names; O=[]; rs=np.random.default_rng(3)
grp=lambda *r: hw[:,sorted({nm.index(b) for x in r for b in h.sub(x)})].sum(1)
Hd=grp('head'); Ha=grp('wrist.L')+grp('wrist.R'); Ar=grp('upperarm01.L','upperarm01.R'); La=grp('lowerarm01.L','lowerarm01.R'); Ft=grp('foot.L','foot.R'); Lg=grp('lowerleg01.L','lowerleg01.R'); Ul=grp('upperleg01.L','upperleg01.R'); Nk=grp('neck01')
rest=B(h.rest[ids])
def smooth(P,mask,n=12,k=.6):
    ed=np.array([e.vertices[:] for e in body.data.edges]); dg=np.bincount(ed.ravel(),minlength=len(P))[:,None]
    for _ in range(n): S_=np.zeros_like(P); np.add.at(S_,ed[:,0],P[ed[:,1]]); np.add.at(S_,ed[:,1],P[ed[:,0]]); P=P+(S_/np.maximum(dg,1)-P)*(k*mask)[:,None]
    return P
if TROLL:   # a heavy hump and gut
    P=K[-1]; setV(body,P)
    for _ in range(4): N0=Nrm(body); P=P+N0*(.03*(1-Ar)*(1-Hd)*(1-Ul)+.012*Ar*(1-Ha)+.007*Ul*(1-Lg))[:,None]; P=smooth(P,(1-Hd)*(1-Ha)*(1-Lg),2,.4); setV(body,P)
    K=[P]
P=K[-1]; setV(body,P); fx,up,fw=[B(h.R['head'][:,i]) for i in range(3)]; hc=np.array(B(h.at('head'))); low=P[:,2].min(); at=lambda b:np.array(B(h.at(b)))
def shell(name,mask,off,c,mat,wr=0,sm=0,t=.007,sub=1,quilt=0):
    o=body.copy(); o.data=body.data.copy(); bpy.context.collection.objects.link(o); o.name=name; p=V(o)
    if sm: p=smooth(p,np.ones(len(p)),sm,.5); setV(o,p)
    n=Nrm(o); p=p+n*off
    if wr: p+=n*np.array([wr*(1-abs(noise.noise(Vector((q[0]*7,q[1]*7,q[2]*19))))*2.6) for q in p])[:,None]
    setV(o,p); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not mask[v.index]],context='VERTS'); bm.to_mesh(o.data); bm.free(); thicken(o,t,sub); o=paint(o,c,mat); O.append(o); return o
ey=[B(h.X[sorted({v for f in h.F[g] for v,_ in f})]) for g in ('helper-l-eye','helper-r-eye')]; E=[q.mean(0) for q in ey]
def eyeball(q,c0,c1,c2,mat='eye'):
    e=q.mean(0); r=np.linalg.norm(q-e,axis=1).mean(); bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=24,v_segments=16,radius=r); mm=bpy.data.meshes.new('e'); bm.to_mesh(mm); bm.free(); o=bpy.data.objects.new('e',mm); bpy.context.collection.objects.link(o); p=V(o); g=p@fw/r; setV(o,p+e); mm.polygons.foreach_set('use_smooth',[True]*len(mm.polygons)); O.append(paint(o,np.where((g>.965)[:,None],lin(c0),np.where((g>.84)[:,None],lin(c1),lin(c2))),mat))
def skin(tint,keep,lv,mat='skin',bump=0):
    o=body.copy(); o.data=body.data.copy(); bpy.context.collection.objects.link(o); bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[v for v in bm.verts if not keep[v.index]],context='VERTS'); bm.to_mesh(o.data); bm.free(); mm=o.modifiers.new('s','SUBSURF'); mm.levels=lv; apply(o); p=V(o)
    if bump: p+=Nrm(o)*np.array([bump*noise.noise(Vector(q)*22)+2*bump*min(0,noise.noise(Vector(q)*9)) for q in p])[:,None]; setV(o,p)
    C=np.array([lin(tint)*(1+(.45 if MON else .12)*noise.noise(Vector(q)*7)) for q in p])
    for e in E: C*=1-.62*np.exp(-((p-e)**2).sum(1)/(.030*HK)**2)[:,None]*np.array([.75,.95,.85])
    C=np.clip(C,0,1); O.append(paint(o,C,mat)); return o
def lock(p,n,L,r,dirn,k5=5):
    p=Vector(p); q=[p-Vector(n)*.004]; d=Vector(n)*.6+Vector(dirn)
    for k in range(k5): d=(d*.62+Vector(dirn)*.75+Vector([random.uniform(-1,1) for _ in range(3)])*.13).normalized(); q.append(q[-1]+d*L/k5)
    return tube('l',q,lambda t:r*(1-t)**.7*(1 if t>.05 else .8)+.0006,4,1)
def grip(s): a,b=at('finger2-2.'+s),at('finger5-2.'+s); mm=(at('finger3-1.'+s)+np.array(B(h.tip('finger3-3.'+s))))/2; return ((a+b)/2)*.45+mm*.55
un=lambda v:np.array(v,float)/np.linalg.norm(v)
def sword(g,sd,L,Wd,mat='steel',c='#9aa0a4',hil='#6b5232',flat=(0,0,1),guard=.10):
    sd=un(sd); wd=un(np.cross(sd,flat)); fl=np.cross(sd,wd); O.append(paint(tube('gr',[g-sd*.12,g-sd*.04,g+sd*.03,g+sd*.075],lambda t:.0145+.0018*math.sin(t*34),10,5),'#2b1a10','leather')); O.append(paint(tube('po',[g-sd*.155,g-sd*.135,g-sd*.115],lambda t:.012+.016*math.sin(t*3.1),12,3),hil,'metal')); O.append(paint(tube('gu',[g+sd*.09-wd*guard,g+sd*.08,g+sd*.09+wd*guard],lambda t:.0095+.004*abs(t-.5),8,5),hil,'metal'))
    vs=[]; n=30
    for t in np.linspace(0,1,n):
        w=Wd*(1-.32*t)*(1 if t<.88 else max(0,(1-t)/.12)**.7); c_=g+sd*(.085+L*t); nk=.004*max(0,noise.noise(Vector((t*32,g[0]*9,0)))); vs+=[c_+wd*(w-nk),c_+wd*w*.3+fl*.0055,c_+fl*.002,c_-wd*w*.3+fl*.0055,c_-wd*(w-nk*.6),c_-wd*w*.3-fl*.0055,c_-fl*.002,c_+wd*w*.3-fl*.0055]
    bl=outw(mk('blade',vs,[(i*8+k,i*8+(k+1)%8,i*8+8+(k+1)%8,i*8+8+k) for i in range(n-1) for k in range(8)],False)); O.append(paint(bl,c,mat)); return g+sd*.085,g+sd*(.085+L)
def belt(z,c='#24170e',r=.017,n=48,off=.02,tilt=0):
    p=np.concatenate([V(o) for o in O if o.name.split('.')[0] in('coat','skirt','mail','plate','flesh')]); c0=at('spine04'); ring=[]
    for i in range(n+1):
        a=i/n*2*math.pi; d=np.array([math.cos(a),math.sin(a)]); zz=z+tilt*math.cos(a); q=p[np.abs(p[:,2]-zz)<.03][:,:2]-c0[:2]; al=q@d; pe=np.abs(q@np.array([-d[1],d[0]])); al=al[(pe<.03)&(al>0)&(al<.4)]; ring.append(np.array([*(c0[:2]+d*((np.percentile(al,96) if len(al) else .18)+off)),zz]))
    R_=np.array(ring[:-1]); 
    for _ in range(2): R_=R_*.5+.25*(np.roll(R_,1,0)+np.roll(R_,-1,0))
    ring=list(R_)+[R_[0]]; O.append(paint(tube('belt',ring,r,8,1),c,'leather')); return ring
# ------------ simulated clothes
def clothes(cape=None,skirt=None,wind=0):
    CC=f'{KIND}-cloth.npz'; n0=at_=B(steps[0].at('neck02')); wa=np.array(B(steps[0].at('spine04'))); out={}; n1,n2=88,40; s1,s2=88,28; vs=[]; o0=math.radians(cape[3] if cape else 50)
    if cape:
        for j in range(n2):
            t=j/(n2-1); r=.115+t*cape[1]
            for i in range(n1): a=o0+(2*math.pi-2*o0)*i/(n1-1)-math.pi/2; vs.append((n0[0]+math.cos(a)*r*1.08,n0[1]+.02+math.sin(a)*r,n0[2]+.03-t*.5+.03*math.sin(a*9)*t))
        out['c']=mk('cape',vs,[(j*n1+i,j*n1+i+1,(j+1)*n1+i+1,(j+1)*n1+i) for j in range(n2-1) for i in range(n1-1)])
    if skirt:
        sk=[]
        for j in range(s2):
            t=j/(s2-1)
            for i in range(s1): a=i/s1*2*math.pi; r=skirt[2]+.19*t; sk.append((wa[0]+math.cos(a)*r*1.05,wa[1]+math.sin(a)*r*.95,wa[2]+.03-t*skirt[0]))
        out['s']=mk('skirt',sk,[(j*s1+i,j*s1+(i+1)%s1,(j+1)*s1+(i+1)%s1,(j+1)*s1+i) for j in range(s2-1) for i in range(s1)])
    if os.path.exists(CC) and 'new' not in sys.argv:
        z=np.load(CC); [setV(o,z[k]) for k,o in out.items()]
    else:
        if wind: bpy.ops.object.effector_add(type='WIND',location=(0,-2,1),rotation=(-math.radians(80),0,math.radians(25))); bpy.context.object.field.strength=wind; bpy.context.object.field.noise=3
        for k,o in list(out.items())[::-1]:
            col=body.copy(); col.data=body.data.copy(); bpy.context.collection.objects.link(col); fat=[]
            for q in K: setV(col,q); fat.append(q+Nrm(col)*((.028 if not CAP else .045)*(1-Ha)*(1-Hd))[:,None])
            setV(col,fat[0]); nn=n1 if k=='c' else s1; cloth(o,[(col,fat)],58,[(i,1.) for i in range(nn)]+[(nn+i,.6) for i in range(nn)],mass=.42 if k=='c' else .3,bend=1.1 if k=='c' else .6); bpy.data.objects.remove(col)
        np.savez(CC,**{k:V(o) for k,o in out.items()})
    if skirt:
        o=out['s']; tear(o,skirt[3]); O.append(paint(thicken(o,.007),skirt[1],skirt[4] if len(skirt)>4 else 'cloth'))
    if cape:
        o=out['c']; c=V(o); piv=np.array(B(h.at('neck02')))-n0; w=np.clip((c[:,2]-(n0[2]-.12))/.17,0,1)[:,None]; c=c+piv*w*.8
        if skirt:   # push the cape out of the skirt
            sv=V(out['s']); wc=at('spine04')[:2]; sa=np.arctan2(*(sv[:,:2]-wc).T[::-1]); sr=np.linalg.norm(sv[:,:2]-wc,axis=1)
            for i,q in enumerate(c):
                if q[2]<wa[2]+.08:
                    a=math.atan2(q[1]-wc[1],q[0]-wc[0]); near=(np.abs((sa-a+math.pi)%(2*math.pi)-math.pi)<.16)&(np.abs(sv[:,2]-max(q[2],sv[:,2].min()+.02))<.05)
                    if near.any():
                        k=sr[near].max()+.04; l=np.linalg.norm(q[:2]-wc)
                        if l<k: c[i,:2]=wc+(q[:2]-wc)/l*k
        g=c.reshape(n2,n1,3)
        for _ in range(3): g[1:-1,1:-1]=g[1:-1,1:-1]*.6+.1*(g[2:,1:-1]+g[:-2,1:-1]+g[1:-1,2:]+g[1:-1,:-2])
        setV(o,g.reshape(-1,3)); tear(o,cape[2],n1); O.append(paint(thicken(o,.009),cape[0],'cloth')); return out['c']
def tear(o,amt,row=0):
    if not amt: return
    bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table(); n=len(bm.verts); w=row or 88; H_=n//w
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if (lambda i,j: j/H_>1-amt*(.45+.8*noise.noise(Vector((i*.11,1,2)))+.5*noise.noise(Vector((i*.45,4,2)))) or (j/H_>.45 and noise.noise(Vector((i*.17,j*.2,7)))>.62-amt*.35))(sum(v.index%w for v in f.verts)/4,sum(v.index//w for v in f.verts)/4)],context='FACES'); bm.to_mesh(o.data); bm.free()
J={}
if W:
    clothes(cape=('#1b1e24',.98,.20,58),skirt=(.60,'#3a2f28',.175,.10))
    tor=(Hd<.3)&(Ha<.3); shell('coat',tor&(P[:,2]>at('spine05')[2]-.16)&(Ul<.6),.020,'#3a2f28','cloth',.007); shell('mail',(Hd<.2)&(La<.05)&(Ul<.25),.034,'#54585b','mail',0,9); shell('legs',(Ul+Ft>.02)|((Ul>0)&(Hd+Ha<.1)),.012,'#211d1b','cloth',.007)
    shell('boots',(Ft>.02)|((Lg>.5)&(P[:,2]<low+.46)),.024,'#22170f','leather',.004); shell('vamb',(La>.7)&(Ha<.2),.032,'#2c1d12','leather',.002); skin('#a4775f',(Hd>.22)|(Ha>.2)|(Nk>.2),2)
    for q in ey: eyeball(q,'#070606','#5c7f92','#a59c90')
    sk=O[-3]; sp=V(sk); sn=Nrm(sk); d=sp-hc; lx,ly,lz=d@fx,d@up,d@fw; ee=((E[0]+E[1])/2-hc)@up; near=np.linalg.norm(d,axis=1)<.25*HK
    z=np.where(near&((ly-ee)>.045*HK-.9*np.clip(np.abs(lx)-.045,0,.04)-np.where(lz<.02,.13,0)))[0]; L=[]
    cd=sk.data.color_attributes['Col'].data; C=np.empty(len(sp)*4,'f'); cd.foreach_get('color',C); C=C.reshape(-1,4); C[z,:3]=lin('#17110d'); cd.foreach_set('color',C.ravel())
    for i in rs.permutation(z)[:1700]: L.append(lock(sp[i]+sn[i]*.006,sn[i],rs.uniform(.05,.12),.0085,-up*.75-fw*.25+fx*np.sign(lx[i])*.25+(fw*.75 if lz[i]>.04 else 0),4))
    for e in E:
        z=np.where((np.abs((sp-e)@up-.027)<.008)&(np.abs((sp-e)@fx)<.034)&(sn@fw>.2))[0]; s=np.sign((e-hc)@fx)
        for i in rs.permutation(z)[:46]: L.append(lock(sp[i],sn[i],.02,.0032,fx*s+up*.05,3))
    nose=sp[np.argmax(np.where(np.abs(lx)<.03,lz,-9))]; my=(nose-hc)@up-.05
    z=np.where(near&(lz>.0)&(ly<my+.022)&(sn@fw>-.3)&~((np.abs(lx)<.03)&(np.abs(ly-my)<.010))&(ly>-.09))[0]
    for i in rs.permutation(z)[:420]: L.append(lock(sp[i],sn[i],.013,.0017,-up,2))
    g=join(L,'hair'); O.append(paint(g,'#17110d','hair'))
    # hood lying on the shoulders
    nk=at('neck01')
    for k,(r,zz,tk) in enumerate(((.128,.025,.045),(.158,-.02,.055))): o=tube('sc',[nk+np.array([math.cos(a)*r*1.18,math.sin(a)*r+.0,zz+.02*math.sin(a*2+k)+.05*math.sin(a)]) for a in [i/20*2*math.pi for i in range(21)]],lambda t:tk*(1+.14*math.sin(t*31+k)),14,2); p=V(o); setV(o,p+Nrm(o)*np.array([.011*noise.noise(Vector(q)*17) for q in p])[:,None]); O.append(paint(o,'#1b1e24','cloth'))
    r=belt(at('spine05')[2]+.02,tilt=.0); belt(at('spine05')[2]-.03,r=.012,tilt=.03); O.append(paint(box('bk',(.055,.018,.05),tuple(r[36]+np.array([0,-.016,0])),bev=.008),'#8a6a38','metal'))
    pch=r[4]; o=lathe('pouch',[(0,-.12),(.045,-.115),(.058,-.06),(.045,-.01),(.03,.0)],14,tuple(pch+np.array([.03,0,-.01]))); O.append(paint(o,'#3a2415','leather'))
    a,b=sword(grip('R'),B(un({'w1':[.10,.66,.74],'w2':[.93,-.02,.36],'w3':[-.42,-.50,.76]}[KIND])),.92,.027,'aura','#c4ccd2',flat=(0,1,.3) if KIND!='w2' else (0,0,1)); J['blade']=[a,b]
    if KIND=='w3': g=grip('L'); d=un(B(np.array([.10,.96,.26]))); O.append(paint(tube('t',[g-d*.22,g,g+d*.36],.017,8,3),'#3b281a','bark')); o=tube('tr',[g+d*.33,g+d*.40,g+d*.47],lambda t:.034+.012*math.sin(t*3.1),12,4); O.append(paint(o,'#120c08','cloth')); J['torch']=g+d*.47
if CAP:
    clothes(cape=('#5a0f0c',1.0,.26,52),skirt=(.62,'#4d0f0c',.20,.16)); al=np.ones(len(P),bool)
    shell('mail',(Hd<.6)&(Ha<.3)&(Ul<.4),.024,'#5a5e62','mail',.003); shell('legs',(Ul+Ft>.02),.016,'#1d1a19','cloth',.006); shell('plate',(Hd<.05)&(Nk<.3)&(Ar<.35)&(P[:,2]>at('spine04')[2]-.02),.045,'#6a6c6e','steel',0,14,.010)
    shell('sab',(Ft>.02),.026,'#5c5e60','steel',0,3,.008); shell('gre',(Lg>.85)&(Ft<.3),.034,'#66686a','steel',0,8,.009); shell('cui',(Ul>.9)&(Lg<.12)&(P[:,2]<at('upperleg01.L')[2]-.08),.036,'#5c5e60','steel',0,8,.009); shell('vam',(La>.8)&(Ha<.25),.034,'#66686a','steel',0,6,.009); shell('gau',Ha>.2,.013,'#4c4d4e','steel',0,1,.005)
    def cup(c,ax,k,fl=1,n=3):   # lames, one over the other
        ax=un(ax); t1=un(np.cross(ax,[.2,.3,.93])); t2=np.cross(ax,t1); M=lambda v:Vector(c+(t1*v.x+t2*v.y+ax*v.z)*k)
        O.append(paint(lathe('cup',[(0,.10),(.05,.095),(.085,.072),(.105,.035),(.112,.0),(.118,-.006),(.110,-.010)],28,(0,0,0),M),'#6e7072','steel'))
        for i in range(1,n): O.append(paint(lathe('lam',[(.112+.006*i,.004-.04*i),(.120+.006*i,-.03-.04*i),(.127+.006*i,-.036-.04*i),(.118+.006*i,-.040-.04*i)],28,(0,0,0),M),'#606264','steel'))
    for s,q in (('L',1),('R',-1)):
        u=B(h.dir('upperarm01.'+s)); cup(at('upperarm01.'+s)-u*.0+np.array([0,0,.012]),-u+np.array([q*.55,0,.75]),1.32); e=at('lowerarm01.'+s); cup(e,un(-(B(h.dir('lowerarm01.'+s))-u)),.62,n=1); kn=at('lowerleg01.'+s); cup(kn+np.array([0,-.02,0]),un(B(h.dir('upperleg01.'+s))-B(h.dir('lowerleg01.'+s))+np.array([0,-.9,0])),.80,n=2)
    # great helm with a cross of brass
    F=lambda v:Vector(hc+up*(v.z+.02)+fx*v.x*1.0-fw*v.y*1.12+fw*.018); pr=[(.150,-.115),(.146,-.10),(.139,-.04),(.137,.03),(.139,.085),(.136,.10),(.128,.19),(.112,.222),(.05,.236),(0,.238)]; hel=lathe('helm',pr,72,(0,0,0),lambda v:F(Vector((v.x*(1-.0*v.z),v.y-(.022 if v.y<0 else 0)*max(0,1-abs(v.x)/.12),v.z)))); O.append(paint(hel,'#5e6062','steel'))
    fr=lambda a,z,o=0:F(Vector((math.sin(a)*(.1395+o),-math.cos(a)*(.1395+o)-(.022*max(0,1-abs(math.sin(a)*.1395)/.12)),z)))
    def patch(a0,a1,z0,z1,c,mat,o,n=10): vs=[fr(a0+(a1-a0)*i/n,z,o) for z in (z0,z1) for i in range(n+1)]; O.append(paint(outw(thicken(mk('p',vs,[(i,i+1,n+2+i,n+1+i) for i in range(n)]),.004,0)),c,mat))
    patch(-.95,.95,.046,.092,'#7a5a28','metal',.003,16); patch(-.10,.10,-.10,.20,'#7a5a28','metal',.004,4)
    for s in (-1,1): patch(s*.17,s*.80,.060,.078,'#000000','eye',.0085,8)
    for s in (-1,1):
        for i in range(4):
            for j in range(3): patch(s*(.28+i*.14)-.022,s*(.28+i*.14)+.022,-.012-j*.030,-.002-j*.030,'#000000','eye',.003,2)
    J['eyes']=[np.array(fr(s*.38,.069,.014)) for s in (-1,1)]
    # antlers of iron nails: a broken crown
    for i in range(11): a=i/11*2*math.pi+.1; b=F(Vector((math.cos(a)*.132,math.sin(a)*.132,.165))); t=F(Vector((math.cos(a)*(.158+.02*(i%3)),math.sin(a)*(.158+.02*(i%3)),.262+.045*rs.random()))); O.append(paint(tube('cr',[b,(b+t)/2,t],lambda t:.0085*(1-t)**.6+.001,6,2),'#4a3a22','metal'))
    r=belt(at('spine05')[2]+.03,'#1a100a',.024,off=.03); O.append(paint(box('bk',(.09,.02,.07),tuple(r[36]+np.array([0,-.018,0])),bev=.01),'#7a5a28','metal'))
    a,b=sword(grip('R'),B(un([.34,.90,-.26])),1.32,.046,'steelb','#74777a','#4a3a22',(0,1,.2),.17); J['blade']=[a,b]
if MON:
    tint={'g':'#5b5c3c','o':'#4d4e44','t':'#3a3c30'}[KIND[0]]; al=np.ones(len(P),bool); body2=P
    if GOB or ORC or TROLL:   # ears pulled out to points
        r0=B(h.rest[ids]); er=[]
        for s in (1,-1):
            side=(d:=P-hc)@fx*s; band=(Hd>.95)&(np.abs(d@up-.055*HK)<.06*HK)&(np.abs(d@fw)<.055*HK); mx=side[band].max(); w=np.clip((side-(mx-.028*HK))/(.028*HK),0,1)*band; P=P+(w**1.6)[:,None]*(fx*s*1.+up*.38-fw*.32)*(.17 if GOB else .07 if ORC else .10)
        setV(body,P)
    ut,lt=[B(h.X[sorted({v for f in h.F[g] for v,_ in f})]) for g in ('helper-upper-teeth','helper-lower-teeth')]; ju=B(h.R['jaw'][:,1])
    for T,dn,L0,odd in ((ut,-up,.017,0),(lt,ju,.019,1)):
        x=T@fx; md=(x.max()+x.min())/2; hh=(x.max()-x.min())/2
        for u in np.linspace(-.92,.92,11):
            c=T[np.abs((x-md)/hh-u)<.2]
            if not len(c): continue
            q=c[np.argmax(c@fw)]; tusk=odd and .35<abs(u)<.62 and not GOB; L_=L0*HK*rs.uniform(.6,1.4)*(1.3 if GOB else 1)
            if tusk: L_=.085*HK if ORC else .10*HK
            O.append(paint(tube('to',[q-dn*.004,q+dn*L_*.5+fw*(.020 if tusk else .003),q+dn*L_+fw*(.006 if tusk else 0)+fx*u*(.02 if tusk else 0)],lambda t:(.0125 if tusk else .0055)*HK*(1-t)**.6+.0005,7,3),lin('#9a8a62')*rs.uniform(.5,.9),'tooth'))
    sk=skin(tint,al,1 if not GOB else 1,'hide' if TROLL else 'flesh',.004 if TROLL else .0022); sk.name='flesh'; p=V(sk); C=np.empty(len(p)*4,'f'); cd=sk.data.color_attributes['Col'].data; cd.foreach_get('color',C); C=C.reshape(-1,4); tq=B(h.X[sorted({v for f in h.F['helper-tongue'] for v,_ in f})]).mean(0); g=np.exp(-((p-tq)**2).sum(1)/(.042*HK)**2)[:,None]; C[:,:3]=C[:,:3]*(1-g)+g*lin('#2a0706'); blot=np.array([max(0,noise.noise(Vector(q)*4+Vector((3,9,1)))) for q in p])[:,None]; C[:,:3]*=1-.55*blot; hz=np.clip((p[:,2]-low)/.5,0,1)[:,None]; C[:,:3]*=.45+.55*hz; cd.foreach_set('color',C.ravel())
    for q in ey: eyeball(q,'#ffffff','#ffffff','#ffffff','fiend')
    if GOB or ORC:
        clothes(skirt=(.34 if GOB else .50,'#2d2118' if GOB else '#2a1c13',.165 if GOB else .20,.42,'cloth')); belt(at('spine05')[2]+.03,off=.025); belt(at('spine05')[2]-.02,r=.012,off=.03,tilt=.03)
        shell('wrap',(La>.75)&(Ha<.2),.012,'#33241a','leather',.004); shell('wl',(Lg>.8)&(Ft<.25),.014,'#33241a','cloth',.006)
    if GOB:
        shell('hood' if KIND=='gob1' else 'vest',((Hd<.05)&(Ar<.4)&(P[:,2]>at('spine03')[2]-.02)&(Ul<.1)),.016,'#2c241c','leather',.006); sword(grip('R'),B(un([-.10,.62,.78] if KIND=='gob1' else [.30,.25,.92])),.46,.030,'rust','#6e5a48','#3a2a1a',(0,0,1),.05)
    if ORC:
        shell('jerk',(Hd<.05)&(Nk<.4)&(Ar<.3)&(P[:,2]>at('spine04')[2]-.05),.022,'#241812','leather',.005); shell('mail',(Hd<.05)&(Nk<.4)&(Ar<.2)&(P[:,2]>at('spine03')[2]),.034,'#4c4a46','mail',.004)
        for s,q in (('L',1),('R',-1)):
            u=B(h.dir('upperarm01.'+s)); c=at('upperarm01.'+s)+np.array([0,0,.03]); ax=un(-u+np.array([q*.4,0,.9])); t1=un(np.cross(ax,[.2,.3,.93])); t2=np.cross(ax,t1); M=lambda v:Vector(c+(t1*v.x+t2*v.y+ax*v.z)*1.5); O.append(paint(lathe('cup',[(0,.10),(.05,.095),(.085,.072),(.105,.035),(.118,-.02),(.112,-.026)],24,(0,0,0),M),'#4a4038','rust'))
            for i in range(5): a=i/5*6.28; b=M(Vector((math.cos(a)*.07,math.sin(a)*.07,.075))); O.append(paint(tube('sp',[b,b+Vector(ax)*.05,b+Vector(ax)*.11+Vector((math.cos(a),math.sin(a),0))*.02],lambda t:.013*(1-t)+.001,6,2),'#3a332c','rust'))
        g=grip('R'); d=un(B(np.array([.12,.88,.44]))); O.append(paint(tube('ax',[g-d*.35,g,g+d*.80],.020,8,3),'#33231a','bark')); wd=un(np.cross(d,[1,.1,.2])); fl=np.cross(d,wd)
        for sg,kk in ((1,1.25),(-1,.7)):
            pr=[(.02,.52),(.10,.55),(.19,.44),(.235,.56),(.24,.64),(.225,.74),(.19,.86),(.10,.74),(.02,.76)]; n=len(pr); vs=[g+wd*u*sg*kk+d*v+fl*s*(.016 if u<.12 else .002) for s in (1,-1) for u,v in pr]; O.append(paint(outw(mk('hd',vs,[tuple(range(n)),tuple(range(n,2*n))[::-1]]+[(i,i+n,(i+1)%n+n,(i+1)%n) for i in range(n)],False)),'#5e544a','rust'))
        z=np.where((Hd>.95)&(np.abs((P-hc)@fx)<.028)&((P-hc)@up>.10*HK)&((P-hc)@fw<.11))[0]; N_=Nrm(body); L=[lock(P[i],N_[i],rs.uniform(.10,.18),.011,up*.5-fw*1.0,5) for i in np.repeat(z,6)]
        if L: O.append(paint(join(L,'hair'),'#0f0b09','hair'))
    if TROLL:
        clothes(skirt=(.44,'#2b1f16',.33,.46)); r=belt(at('spine05')[2]+.03,'#1f140c',.03,off=.05); N_=Nrm(body)
        for i in (27,31,35,39,43):   # skulls on the belt
            c=r[i]+np.array([0,-.035,-.10]); O.append(skull(c,.066)); O.append(paint(tube('s',[r[i],c+np.array([0,0,.09])],.008,6),'#1f140c','leather'))
        # moss, hair and old arrows on the back and shoulders
        z=np.where((N_[:,2]>.35)&(Hd<.5)&(Ha<.1)&(P[:,2]>at('spine03')[2]))[0]; L=[lock(P[i],N_[i],rs.uniform(.12,.30),.0065,np.array([0,.45,-.85])+N_[i]*.25,5) for i in rs.permutation(np.repeat(z[(P[z,1]>at('neck01')[1]-.05)],7))[:1500]]; O.append(paint(join(L,'hair'),'#1d1a12','hair'))
        z=np.where((Hd>.95)&((P-hc)@up>.09*HK)&((P-hc)@fw<.08))[0]; L=[lock(P[i],N_[i],rs.uniform(.10,.24),.009,-up*.8-fw*.3,5) for i in rs.permutation(np.repeat(z,3))[:360]]; O.append(paint(join(L,'hair'),'#14110d','hair'))
        for i in rs.permutation(z0:=np.where((Ar>.6)&(La<.3)&(N_[:,2]>.35)&(P[:,0]>0))[0])[:5]: d=un(N_[i]+rs.normal(size=3)*.35); e_=P[i]+d*.30; O.append(paint(tube('ar',[P[i]-d*.03,e_],.0048,6),'#4a3826','bark')); [O.append(paint(mk('fe',[e_-d*.10+q*.003,e_-d*.075+q*.024,e_-d*.01+q*.024,e_+q*.003],[(0,1,2,3)],False),'#a89c86','cloth')) for q in (un(np.cross(d,[.1,.2,1])),-un(np.cross(d,[.1,.2,1])),np.cross(d,un(np.cross(d,[.1,.2,1]))))]
        # a whole young tree, roots and all
        g=grip('R'); d=un(B(np.array([.42,.80,.36]))); o=tube('club',[g-d*.36,g-d*.1,g+d*.35,g+d*.8,g+d*1.18],lambda t:.050+.075*t**1.4,16,8); p=V(o); setV(o,p+Nrm(o)*np.array([.05*noise.noise(Vector(q)*7)+.02*noise.noise(Vector(q)*19) for q in p])[:,None]); O.append(paint(o,'#3a2d22','bark')); e_=g+d*1.10
        for i in range(17): dr=un(d*.6+rs.normal(size=3)*.75); O.append(paint(tube('rt',[e_-d*.12,e_+dr*.14,e_+dr*.27+rs.normal(size=3)*.05,e_+dr*.42+rs.normal(size=3)*.09],lambda t:.042*(1-t)**.8+.004,7,4),'#33281e','bark'))
        for i in range(12): dr=un(np.cross(d,rs.normal(size=3))); b=g+d*rs.uniform(.45,1.05); O.append(paint(tube('nl',[b+dr*.06,b+dr*.21],lambda t:.013*(1-t)+.002,6),'#4a4038','rust'))
    J['eyes']=[e+fw*.02 for e in E]; J['face']=(E[0]+E[1])/2
bpy.data.objects.remove(body); lo=low-(.024 if not MON else 0); k=1.72/1.72 if W else 1.16 if CAP else .86 if GOB else 1.2 if ORC else 2.9
for o in O:
    n=sum(len(p.vertices)-2 for p in o.data.polygons); t={'coat':9000,'legs':6000,'boots':6000,'skirt':10000,'cape':20000,'mail':10000,'flesh':46000 if TROLL else 30000,'skin':18000}.get(o.name.split('.')[0])
    if t: thin(o,t)
    setV(o,(V(o)-np.array([0,0,lo]))*k)
to=lambda e:[round(float(x),4) for x in (e[0]*k,(e[2]-lo)*k,-e[1]*k)]; J={a:[to(e) for e in b] if isinstance(b,list) else to(b) for a,b in J.items()}; print('J',J,'tris',sum(len(p.vertices)-2 for o in O for p in o.data.polygons)); json.dump(J,open(f'web/{KIND}.json','w')); finish(f'web/{KIND}.glb',O,24,.8)
