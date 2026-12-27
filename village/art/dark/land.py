from kit import *; import sys; K=sys.argv[1]; random.seed({'a':5,'b':8,'c':3}[K]); reset(); rr=random.uniform; O=[]; sd=[0]; TAU=2*math.pi; J={}
def st(s,loc,c=None,rot=(0,0,0),bev=.05,rough=.035,sub=.32,mat='stone',v=.28):
    sd[0]+=1; o=box('b',s,loc,rot,bev,sub,rough,sd[0]); O.append(paint(o,c or random.choice(['#6d6a63','#77736a','#5e5d59','#7f796d','#66645f']),mat,v,sd[0])); return o
wood=lambda s,loc,rot=(0,0,0),c='#4b3423',v=.3: st(s,loc,c,rot,.02,.018,.4,'wood',v)
def turn(i,x,y,a,z=0):
    c,s=math.cos(a),math.sin(a)
    for o in O[i:]: p=V(o); setV(o,np.stack([p[:,0]*c-p[:,1]*s+x,p[:,0]*s+p[:,1]*c+y,p[:,2]+z],-1))
def beam(a,b,w,c='#3a291c'):   # a squared timber between two points
    a,b=Vector(a),Vector(b); d=b-a; q=d.to_track_quat('Z','Y').to_euler(); return wood((w,w,d.length),tuple((a+b)/2),tuple(q),c)
nz=lambda x,y,s=1.,o=0: noise.noise(Vector((x*s+o,y*s-o,o*.7)))
def ground(x0,x1,y0,y1,n,f,col,mat='mud'):
    nx=n; ny=int(n*(y1-y0)/(x1-x0)); vs=[]; C=[]
    for j in range(ny+1):
        for i in range(nx+1): x=x0+(x1-x0)*i/nx; y=y0+(y1-y0)*j/ny; vs.append((x,y,f(x,y))); C.append(col(x,y))
    O.append(paint(mk('gr',vs,[(j*(nx+1)+i,j*(nx+1)+i+1,(j+1)*(nx+1)+i+1,(j+1)*(nx+1)+i) for j in range(ny) for i in range(nx)]),np.array(C),mat))
def grass(pts,f,h=(.12,.34),cols=('#4a4128','#5a4d2f','#3a3522','#2f2d1e')):   # tufts of dead grass
    vs=[];fs=[];C=[]
    for x,y in pts:
        c=lin(random.choice(cols))*rr(.6,1.2); z=f(x,y)
        for k in range(7):
            a=rr(0,TAU); L=rr(*h); w=rr(.006,.013); bx,by=x+rr(-.05,.05),y+rr(-.05,.05); lx,ly=math.cos(a)*L*rr(.15,.8),math.sin(a)*L*rr(.15,.8); i=len(vs); px,py=-math.sin(a)*w,math.cos(a)*w
            vs+=[(bx-px,by-py,z-.02),(bx+px,by+py,z-.02),(bx+lx*.4-px*.8,by+ly*.4-py*.8,z+L*.6),(bx+lx*.4+px*.8,by+ly*.4+py*.8,z+L*.6),(bx+lx,by+ly,z+L*.93)]; fs+=[(i,i+1,i+3,i+2),(i+2,i+3,i+4)]; C+=[c*.35]*2+[c*.8]*2+[c*1.1]
    O.append(paint(mk('gs',vs,fs),np.array(C),'grass'))
def tree(x,y,z,H,r,lean=(0,0),depth=5,c='#2f2820',spread=.55):
    vs=[]
    def go(p,d,L,r,k):
        n=4 if k>1 else 3; q=[p]; e=d.copy()
        for i in range(n): e=(e+Vector((rr(-1,1),rr(-1,1),rr(-.35,.6)))*.20).normalized(); q.append(q[-1]+e*L/n)
        O.append(paint(tube('b',q,lambda t:r*(1-.38*t),12 if k>=depth-1 else 6 if k>1 else 4,3 if k>1 else 1),c,'bark',.2,len(O)))
        if k==0: return
        for i in range(3 if k>=depth-1 else 2+(random.random()<.45)): a=rr(0,TAU); s=e.cross(Vector((math.cos(a),math.sin(a),.2))).normalized(); go(q[-1] if i<2 else q[-2],(e+s*rr(spread*.6,spread*1.5)).normalized(),L*rr(.62,.84),r*.60,k-1)
    go(Vector((x,y,z-.2)),Vector((lean[0],lean[1],1)).normalized(),H*.34,r,depth)
    for i in range(6): a=i/6*TAU+rr(-.3,.3); O.append(paint(tube('rt',[(x+math.cos(a)*r*.4,y+math.sin(a)*r*.4,z+.55*r*3),(x+math.cos(a)*r*1.5,y+math.sin(a)*r*1.5,z+.18),(x+math.cos(a)*r*4,y+math.sin(a)*r*4,z-.08)],lambda t:r*.45*(1-.75*t),7,5),c,'bark'))
def cage(x,y,z,k=1):
    for h_ in (0,.55,1.1): O.append(paint(tube('r',[(x+math.cos(a)*.27*k,y+math.sin(a)*.27*k,z+h_*k) for a in [i/16*TAU for i in range(17)]],.018*k,6),'#3c322a','metal'))
    for i in range(8): a=i/8*TAU; O.append(paint(tube('r',[(x+math.cos(a)*.27*k,y+math.sin(a)*.27*k,z),(x+math.cos(a)*.27*k,y+math.sin(a)*.27*k,z+1.1*k),(x,y,z+1.42*k)],.013*k,5),'#3c322a','metal'))
def torn(x,y,z,w,h,c,a=0,sw=.12):   # a torn banner
    n,mm=14,26; vs=[(x+math.cos(a)*(i/n-.5)*w,y+math.sin(a)*(i/n-.5)*w+sw*math.sin(j*.30+i*.25)*j/mm,z-j/mm*h) for j in range(mm+1) for i in range(n+1)]; fs=[(j*(n+1)+i,j*(n+1)+i+1,(j+1)*(n+1)+i+1,(j+1)*(n+1)+i) for j in range(mm) for i in range(n) if not (j/mm>.55+.42*noise.noise(Vector((i*.31,2,1)))+.2 or noise.noise(Vector((i*.4,j*.3,5)))>.52)]; O.append(paint(mk('fl',vs,fs),c,'cloth'))
def house(w,d,h,burn=0,seed=0):
    random.seed(seed); T='#3b2a1d' if not burn else '#1a1310'; pl='#7d725d' if not burn else '#4a4136'
    st((w+.25,d+.25,.55),(0,0,.2),'#5f5b54',(0,0,0),.07,.05,.3)
    for s in (-1,1):
        for a in (0,1):
            L=w if a else d; M=(lambda u,v,z:(u,s*(d/2-.02)+v,z)) if a else (lambda u,v,z:(s*(w/2-.02)+v,u,z)); n=max(2,round(L/1.35)); xs=[-L/2+.1+(L-.2)*i/n for i in range(n+1)]
            O.append(paint(box('pl',(L-.1,.16,h) if a else (.16,L-.1,h),M(0,0,.45+h/2),(0,0,0),.01,.28,.035,seed+s+a*3),pl,'plaster',.12))
            for x in xs: beam(M(x,s*.07,.4),M(x+rr(-.03,.03),s*.07,.5+h),.17,T)
            for z in (.52,.45+h*.52,.45+h): beam(M(-L/2,s*.08,z+rr(-.02,.02)),M(L/2,s*.08,z+rr(-.02,.02)),.16,T)
            for i in range(n):
                q=random.random()
                if q<.4: beam(M(xs[i],s*.07,.55),M(xs[i+1],s*.07,.45+h*.5),.12,T)
                elif q<.62: O.append(paint(box('wn',(.55,.05,.62) if a else (.05,.55,.62),M((xs[i]+xs[i+1])/2,s*.075,.45+h*.75)),'#ffffff' if burn else '#050403','glow' if burn else 'leather')); [beam(M((xs[i]+xs[i+1])/2+k,s*.11,.45+h*.75-.36),M((xs[i]+xs[i+1])/2+k,s*.11,.45+h*.75+.36),.06,T) for k in (-.3,0,.3)]
    rh=w*.58; zt=.45+h; ov=.45
    for s in (-1,1):   # combed thatch, or what the fire left of it
        n1,n2=34,60; vs=[]; uv=[]; sl=math.hypot(w/2+ov,rh+ov*rh/(w/2))
        for j in range(n1+1):
            t=j/n1; x=s*(w/2+ov)*(1-t); zz=zt-ov*rh/(w/2)+(rh+ov*rh/(w/2))*t+.10
            for i in range(n2+1): y=(-.5+i/n2)*(d+.9); b=.07*noise.noise(Vector((y*1.3,t*3,seed)))+.035*noise.noise(Vector((y*9,t*2,seed)))-.10*(1-t)**6+.03*((t*5)%1); vs.append((x+s*b*.6,y,zz+b)); uv.append((t*sl*.5,y*.5))
        keep=lambda i,j: not burn or noise.noise(Vector((i*.07,j*.10,seed*3.3)))+.35*noise.noise(Vector((i*.3,j*.3,seed)))<(.02+.25*(j<5))
        fs=[(j*(n2+1)+i,j*(n2+1)+i+1,(j+1)*(n2+1)+i+1,(j+1)*(n2+1)+i) for j in range(n1) for i in range(n2) if keep(i,j)]; o=mk('th',vs,fs if s<0 else [f[::-1] for f in fs]); ul=o.data.uv_layers.new(name='UVMap'); ul.data.foreach_set('uv',np.array([uv[l.vertex_index] for l in o.data.loops],'f').ravel()); C=np.array([lin('#6e5836' if not burn else '#2a2119')*(1+.5*noise.noise(Vector((v[1]*3,v[2]*1.1,seed)))) for v in vs]); o=paint(o,np.clip(C,0,1),'thatch'); mo=o.modifiers.new('t','SOLIDIFY'); mo.thickness=.20; mo.offset=-1; O.append(apply(o))
        for i in range(int(d/.75)+1): y=-d/2+.05+(d-.1)*i/int(d/.75); beam((s*(w/2+ov*.8),y,zt-ov*.8*rh/(w/2)-.10),(0,y+rr(-.03,.03),zt+rh-.10),.13,T)
        for t in (.3,.65): beam((s*(w/2)*(1-t),-d/2-.35,zt+rh*t-.03),(s*(w/2)*(1-t),d/2+.35,zt+rh*t-.03),.10,T)
    for s in (-1,1): vs=[(-w/2,s*d/2,zt),(w/2,s*d/2,zt),(0,s*d/2,zt+rh)]; O.append(paint(mk('ga',vs,[(0,1,2)],False),pl,'plaster')); [beam((x,s*(d/2+.03),zt),(x*.55,s*(d/2+.03),zt+rh*(1-abs(x*.55)/(w/2))-.06),.13,T) for x in (-w*.3,0,w*.3)]
    random.seed(seed+77)
def shield(x,y,z,rot,c): i=len(O); O.append(paint(lathe('sh',[(0,.07),(.08,.06),(.10,.03),(.36,.0),(.385,-.01),(.38,-.03),(0,-.02)],30),c,'wood')); O.append(paint(lathe('bs',[(0,.10),(.06,.085),(.095,.03)],16),'#5a5550','metal')); O.append(paint(tube('ri',[(math.cos(a)*.38,math.sin(a)*.38,-.01) for a in [k/28*TAU for k in range(29)]],.016,6),'#5a5550','metal')); M=(Matrix.Translation((x,y,z))@__import__('mathutils').Euler(rot).to_matrix().to_4x4()); [setV(o,[M@Vector(p) for p in V(o)]) for o in O[i:]]
def arrow(x,y,z,d): d=Vector(d).normalized(); p=Vector((x,y,z)); O.append(paint(tube('ar',[p-d*.08,p+d*.62],.007,6),'#5a4630','bark')); s=d.cross(Vector((.2,.1,1))).normalized(); u=s.cross(d); [O.append(paint(mk('fe',[p+d*.48+q*.004,p+d*.50+q*.035,p+d*.60+q*.035,p+d*.62+q*.004],[(0,1,2,3)],False),'#b8a990','cloth')) for q in (s,-s*.5+u*.86,-s*.5-u*.86)]
def barrel(x,y,z=0,k=1,tip=0):
    i=len(O); O.append(paint(lathe('br',[(0,.0),(.26,0),(.31,.22),(.335,.45),(.31,.68),(.26,.9),(.235,.9),(.235,.84),(0,.84)],26),'#4a331f','plank')); [O.append(paint(lathe('hp',[(r,zz-.03),(r+.012,zz-.03),(r+.012,zz+.03),(r,zz+.03)],26),'#3a3430','metal')) for r,zz in ((.30,.14),(.334,.36),(.334,.56),(.30,.78))]; M=Matrix.Translation((x,y,z+(.33*k if tip else 0)))@Matrix.Rotation(rr(0,6),4,'Z')@(Matrix.Rotation(math.pi/2,4,'X') if tip else Matrix())@Matrix.Scale(k,4); [setV(o,[M@Vector(p) for p in V(o)]) for o in O[i:]]
def wheel(x,y,z,R,rot): i=len(O); O.append(paint(tube('w',[(math.cos(a)*R,math.sin(a)*R,0) for a in [k/32*TAU for k in range(33)]],.055,8),'#3d2c1d','bark')); [beam((0,0,0),(math.cos(a)*R,math.sin(a)*R,0),.055) for a in [k/8*TAU for k in range(8)]]; O.append(paint(tube('h',[(0,0,-.14),(0,0,.14)],.10,12),'#3a2a1c','bark')); M=Matrix.Translation((x,y,z))@__import__('mathutils').Euler(rot).to_matrix().to_4x4(); [setV(o,[M@Vector(p) for p in V(o)]) for o in O[i:]]
stake=lambda x,y,h,r,lean=(0,0): O.append(paint(tube('sk',[(x,y,-.2),(x+lean[0]*.5,y+lean[1]*.5,h*.5),(x+lean[0]*.9,y+lean[1]*.9,h-.35),(x+lean[0],y+lean[1],h)],lambda t:r*(1 if t<.8 else max(.05,(1-t)/.2)),9,3),random.choice(['#4a3525','#3d2c1f','#553f2c']),'bark',.2,len(O)))
if K=='a':
    f=lambda x,y: .10*nz(x,y,.5)+.045*nz(x,y,1.7,3)+.02*nz(x,y,5,9)-.10*(math.exp(-((x-.85-.2*nz(0,y,.4))/.22)**2)+math.exp(-((x+.85-.2*nz(0,y,.4))/.22)**2))+.10*min(1.5,max(0,abs(x)-1.6)*.35)
    ground(-14,14,-7,24,210,f,lambda x,y: lin('#41332a')*(1+.6*nz(x,y,.8,5))*(1 if abs(x)<2 else .8),'mud'); grass([(random.choice((-1,1))*rr(1.7,6),rr(-5,14)) for _ in range(900)],f)
    for w,d,h,b,x,y,a,s in ((4.4,6,2.4,1,-4.35,8.6,.22,3),(4.2,5.4,2.3,0,4.7,5.4,-.16,5),(4.4,5,2.5,1,4.0,13.2,-.35,9)): i=len(O); house(w,d,h,b,s); turn(i,x,y,a)
    # the broken gate of the palisade
    for i in range(46):
        x=-9+i*.40
        if abs(x)<2.2: continue
        stake(x+rr(-.04,.04),17.2+rr(-.05,.05),rr(3.0,3.7) if abs(x)>2.8 else 4.6,.19,(rr(-.08,.08),rr(-.08,.08)))
    beam((-2.5,17.2,4.3),(2.5,17.2,4.45),.34); beam((-2.5,17.2,3.7),(2.6,17.2,3.75),.2); torn(0,16.9,4.2,1.5,1.9,'#6a1512')
    for x,y,k,t in ((2.7,.6,1,0),(3.2,1.1,.9,1),(-2.9,2.6,1,1)): barrel(x,y,f(x,y),k,t)
    wheel(-2.55,.75,.30,.55,(1.25,.1,.5)); shield(1.75,1.0,.10,(.12,.1,.4),'#5a1512'); shield(-1.8,-.4,.09,(-.1,.08,1),'#4a4a3c')
    for i in range(16): x,y=random.choice((-1,1))*rr(1.0,2.4),rr(1.5,9); arrow(x,y,f(x,y),(rr(-.35,.35),rr(-.6,-.1),1))
    for i in range(4): x,y=((-2.35,4.6),(2.45,5.6),(-2.0,8.6),(2.2,9.4))[i]; stake(x,y,2.3,.05); c=(x,y,2.4); torn(x+.3,y,2.25,.6,1.1,'#5a0f0c')
    for i in range(60): s=random.choice((-1,1)); k=rr(.04,.16); x,y=s*rr(1.3,3.2),rr(-4,12); st((k*1.4,k,k*.8),(x,y,f(x,y)+k*.2),None,(rr(0,3),rr(0,3),rr(0,3)),.02,.03,.12)
    for i in range(12): x,y=rr(-3.2,3.2),rr(.5,10); wood((.13,rr(.7,1.7),.06),(x,y,f(x,y)+.05),(rr(-.1,.1),rr(-.1,.1),rr(0,3)),'#1d1512')
if K=='b':
    f=lambda x,y: .16*nz(x,y,.35)+.06*nz(x,y,1.3,3)+.02*nz(x,y,4,9)-(.95*max(0,1-max(abs(x+2.15)/.62,abs(y-1.6)/1.15)**8) if abs(x+2.15)<.75 and abs(y-1.6)<1.3 else 0)+.30*math.exp(-((x+3.3)/.45)**2-((y-1.7)/1.0)**2)
    path=lambda x,y: math.exp(-((x-.5*math.sin(y*.5))/1.0)**2)
    ground(-13,13,-9,17,230,f,lambda x,y: (lin('#3a342a')*(1-path(x,y))+lin('#5a5044')*path(x,y))*(1+.55*nz(x,y,.9,5)),'mud'); pts=[]
    while len(pts)<4200:
        x,y=rr(-9,9),rr(-7,14)
        if random.random()>path(x,y)*1.05 and not(abs(x+2.3)<1.5 and abs(y-1.6)<1.4): pts.append((x,y))
    grass(pts,f,(.10,.36),('#4b4a35','#5a563c','#38392b','#474a3a'))
    for i in range(70):   # sunken flagstones
        y=-7+i*.31; x=.5*math.sin(y*.5)+rr(-.75,.75); st((rr(.35,.6),rr(.3,.5),.14),(x,y,f(x,y)-.02),'#6a675e',(rr(-.08,.08),rr(-.08,.08),rr(0,3)),.04,.03,.18)
    def cross(x,y,h,a,l): i=len(O); st((.24,.16,h),(0,0,h/2),'#77756b',(0,0,0),.03,.03,.2); st((h*.52,.15,.22),(0,0,h*.72),'#77756b',(0,0,0),.03,.03,.2); O.append(paint(tube('ci',[(math.cos(t)*h*.19,0,h*.72+math.sin(t)*h*.19) for t in [k/20*TAU for k in range(21)]],.045,8),'#77756b','stone')); [setV(o,[Matrix.Rotation(l,3,'Y')@Matrix.Rotation(l*.6,3,'X')@Vector(p) for p in V(o)]) for o in O[i:]]; turn(i,x,y,a,f(x,y)-.12)
    def slab(x,y,w,h,a,l):
        i=len(O); n=14; pr=[(-w/2,0),(w/2,0),(w/2,h*.72)]+[(math.cos(t)*w/2,h*.72+math.sin(t)*w*.42) for t in [k/n*math.pi for k in range(1,n)]]+[(-w/2,h*.72)]; m=len(pr); o=outw(mk('sl',[(u,s*.075,v) for s in (-1,1) for u,v in pr],[tuple(range(m)),tuple(range(m,2*m))[::-1]]+[(k,k+m,(k+1)%m+m,(k+1)%m) for k in range(m)],False)); b=o.modifiers.new('b','BEVEL'); b.width=.02; b.segments=2; O.append(paint(apply(o),random.choice(['#6f6e66','#5f6058','#7a766a']),'stone',.2,i)); [O.append(paint(box('t',(w*rr(.4,.62),.012,.018),(0,-.077,h*q)),'#1f1e1b','stone')) for q in (.45,.55,.65)]; [setV(o,[Matrix.Rotation(l,3,'Y')@Matrix.Rotation(l*.8,3,'X')@Vector(p) for p in V(o)]) for o in O[i:]]; turn(i,x,y,a,f(x,y)-.10)
    for x,y,h,a,l in ((-3.6,5.2,1.9,.2,.10),(3.4,2.4,1.5,-.3,-.16),(4.6,7.2,2.1,.1,.06),(-5.6,1.0,1.4,.5,.2),(2.6,8.4,1.4,0,-.05)): cross(x,y,h,a,l)
    for x,y,w,h,a,l in ((-2.15,3.0,.7,1.0,.02,-.08),(-3.9,2.9,.6,.8,-.1,.12),(2.2,4.6,.65,.95,.2,.14),(3.9,4.7,.6,.85,-.2,-.1),(2.6,.2,.6,.8,.1,-.2),(-2.6,6.6,.6,.85,.1,.1),(-4.8,7.4,.7,.95,-.2,-.12),(4.1,.4,.55,.75,.3,.1),(-4.6,-.9,.6,.8,.2,.2),(3.3,-2.0,.6,.8,-.3,-.12),(5.6,2.9,.6,.9,-.1,.1),(1.9,6.7,.55,.75,-.1,.2),(-1.9,8.6,.6,.8,.1,-.1)): slab(x,y,w,h,a,l)
    beam((-2.95,1.0,.25),(-3.35,1.15,1.5),.05,'#5a4028'); O.append(paint(thicken(mk('sp',[(-2.98+.11*u,.985+.02*u,-.10+.38*v) for v in (0,1) for u in (-1,1)],[(0,1,3,2)]),.012,0),'#5a5550','metal'))   # his father's spade
    # what is left of the chapel
    for s,x0,x1 in ((1,-6.5,-1.35),(1,1.35,6.8)):
        for r in range(9):
            x=x0
            while x<x1:
                w=min(rr(.55,1.0),x1-x+.01); top=4.6+1.6*nz(x*.7,0,1,4)-abs(x)*.28
                if r*.52<top: st((w-.03,.62,.50),(x+w/2,12.2+rr(-.03,.03),.2+r*.52),'#6b6a62',(rr(-.02,.02),0,0),.05,.04,.3)
                x+=w
    for i in range(11): t=i/10*math.pi; st((.46,.72,.62),(math.cos(t)*1.62,12.15,3.2+math.sin(t)*1.95),'#7d7a6e',(0,-t,0),.05,.04,.3)
    for x,y,H,r,l in ((-6.3,4.6,7.5,.34,(.18,-.05)),(6.6,5.6,8,.36,(-.16,-.08)),(-7.5,10,8,.36,(.1,0)),(5.2,10.6,7,.30,(-.1,0)),(-8.6,-1.0,7,.30,(.2,.1)),(8.6,.0,7,.30,(-.2,.1)),(0.4,15.5,9,.4,(0,0)),(-3.4,15,8,.34,(0,0)),(8.8,13,8,.34,(0,0))): tree(x,y,f(x,y),H,r,l,5 if y>4 else 4)
    for i in range(38):   # rusted fence
        x=-6.6+i*.36
        if -1.3<x<1.5 or random.random()<.12: continue
        O.append(paint(tube('fe',[(x,9.6,f(x,9.6)-.1),(x+rr(-.03,.03),9.6,1.1),(x+rr(-.05,.05),9.6,1.35)],lambda t:.018*(1 if t<.85 else (1-t)/.15+.05),6,3),'#3d3029','rust'))
    for a_,b_ in ((-6.7,-1.3),(1.5,6.9)): O.append(paint(tube('ra',[(a_,9.6,.95),((a_+b_)/2,9.6,.90),(b_,9.6,.97)],.016,6,4),'#3d3029','rust'))
    J['candles']=[]
    for i in range(20):
        bx,by=random.choice(((-2.15,2.65),(-3.6,4.8),(2.2,4.2),(3.4,2.0),(.95,3.7))); x,y=bx+rr(-.35,.35),by+rr(-.2,.1); h_=rr(.05,.17); z=f(x,y); O.append(paint(lathe('ca',[(.032,-.02),(.026,.01),(.024,h_),(.018,h_+.004),(0,h_-.006)],10,(x,y,z)),'#b8a47c','wax')); J['candles'].append([x,z+h_+.035,-y])
    for i in range(7): x,y=rr(-1.4,1.4),rr(0,5); arrow(x,y,f(x,y),(rr(-.5,.5),rr(-.5,.5),1))
if K=='c':
    bog=lambda x: max(0,abs(x)-2.35)
    f=lambda x,y: .12*nz(x,y,.5)+.05*nz(x,y,1.6,3)+.02*nz(x,y,5,9)-min(.75,bog(x-.7*math.sin(y*.16))*.42)+1.0*max(0,abs(x)-8)*.22
    ground(-20,20,-8,40,230,f,lambda x,y: (lin('#463d33') if bog(x)<.4 else lin('#2c2a20'))*(1+.55*nz(x,y,.8,5)),'mud'); pts=[]
    while len(pts)<3000:
        x,y=rr(-11,11),rr(-6,22)
        if bog(x)>.15+.3*random.random(): pts.append((x,y))
    grass(pts,lambda x,y:max(f(x,y),-.45),(.35,1.0),('#5a5032','#6a5c38','#463f29'))
    for i in range(150): y=-7+i*.30; x=.7*math.sin(y*.16)+rr(-1.9,1.9); st((rr(.4,.85),rr(.35,.65),.20),(x,y,f(x,y)-.03),'#625f57',(rr(-.10,.10),rr(-.10,.10),rr(0,3)),.05,.03,.2)
    for x,y,h,w,l in ((-3.6,2.6,3.4,1.1,.12),(3.7,1.2,2.7,1.0,-.2),(-4.2,9,4.2,1.3,-.08),(4.4,8.2,3.8,1.2,.10),(-5.4,16,4.6,1.4,.05),(5.2,17,4.4,1.4,-.06)):   # the old stones beside the road
        o=st((w,w*.55,h),(x,y,h/2-.6),'#5f625c',(l*.5,l,rr(-.4,.4)),.16,.16,.3); p=V(o); t=np.clip(p[:,2]/h,0,1)[:,None]; q=p.copy(); q[:,:2]=np.array([x,y])+(p[:,:2]-np.array([x,y]))*(1-.3*t); setV(o,q)
        for j in range(3): O.append(paint(tube('sp',[(x+math.cos(a)*r_-.0,y-w*.31-.0,h*.34+j*.42+math.sin(a)*r_) for a,r_ in [(k*.35,.03+.008*k) for k in range(18)]],.014,5),'#23231f','stone'))
    # a broken wagon and a gallows
    i=len(O); [wood((.30,2.6,.07),(-.6+.31*k,0,.55),(0,0,0),'#46311f') for k in range(5)]; [wood((.06,2.6,.34),(s*.82,0,.80),(0,s*.12,0),'#46311f') for s in (-1,1)]; beam((-1,-.8,.45),(1,-.8,.45),.12); beam((-1,.8,.45),(1,.8,.45),.12); beam((0,-1.3,.5),(.2,-3.0,.05),.10); [setV(o,[Matrix.Rotation(.42,3,'Y')@Vector(p) for p in V(o)]) for o in O[i:]]; turn(i,2.35,-.35,.55,.22); wheel(1.55,.75,.42,.55,(1.4,.3,.6)); wheel(3.3,-1.7,.05,.55,(.2,.15,0))
    for a_,b_,w in (((-2.75,5.4,-.3),(-2.7,5.4,6.2),.26),((-2.75,5.4,5.9),(-.7,5.35,6.0),.20),((-2.7,5.4,4.6),(-1.6,5.4,5.9),.14)): beam(a_,b_,w)
    cage(-.95,5.35,3.5,1.25); O.append(paint(tube('ch',[(-.95,5.35,5.25),(-.95,5.35,5.95)],.02,6),'#3c322a','metal'))
    for x,y,H,r,l in ((-7.2,4,9,.34,(.1,0)),(7.4,5.5,9,.36,(-.12,0)),(-8.5,12,10,.4,(.05,0)),(8.8,13,10,.4,(0,0)),(-6.6,21,9,.36,(0,0)),(6.4,22,9,.36,(0,0))): tree(x,y,-.3,H,r,l,5)
    for x,y in ((1.95,3.0),(-2.0,1.2),(2.1,8.0)):   # warning poles
        stake(x,y,2.2,.045,(rr(-.1,.1),0)); c=np.array([x,y,2.2]); O.append(skull(c,.13))
    for i in range(60): k=rr(.06,.3); s=random.choice((-1,1)); x,y=s*rr(1.4,3.2),rr(-5,14); st((k*1.4,k,k*.8),(x,y,f(x,y)+k*.2),None,(rr(0,3),rr(0,3),rr(0,3)),.02,.03,.12)
json.dump(J,open(f'web/land-{K}.json','w')); print('tris',sum(len(p.vertices)-2 for o in O for p in o.data.polygons)); finish(f'web/land-{K}.glb',O,10,1.2)
