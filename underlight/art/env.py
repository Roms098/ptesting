from kit import *; random.seed(5); reset(); rr=random.uniform; O=[]; W=3.9; sd=[0]
def st(s,loc,c=None,rot=(0,0,0),bev=.05,rough=.035,sub=.32,mat='stone',v=.28):
    sd[0]+=1; o=box('b',s,loc,rot,bev,sub,rough,sd[0]); O.append(paint(o,c or random.choice(['#6d6a63','#77736a','#5e5d59','#7f796d','#66645f']),mat,v,sd[0])); return o
wood=lambda s,loc,rot=(0,0,0),c='#4b3423',v=.3: st(s,loc,c,rot,.02,.018,.4,'wood',v)
# flagstones, worn and sunken
y=-9.
while y<9.4:
    d=rr(.95,1.5); x=-W-.3
    while x<W+.3:
        w=rr(.9,1.9); st((w-.045,d-.045,.3),(x+w/2,y+d/2,-.15+rr(-.03,.015)-.05*math.exp(-(x+w/2)**2)),None,(rr(-.014,.014),rr(-.014,.014),0),.045,.03,.24); x+=w
    y+=d
O.append(paint(box('u',(W*3,24,.1),(0,1,-.42)),'#15120f','stone'))
# side walls: rough stone below, cracked plaster and timber above
for s in (-1,1):
    X=s*(W+.45)
    for r in range(6):
        y=-6.5-rr(0,.8)
        while y<9.6:
            w=rr(.8,1.6)
            if not (s>0 and .2<y+w/2<3.7) and not (s<0 and r<9 and 9<y): st((.8,w-.05,.60),(X+s*rr(0,.07),y+w/2,.31+r*.63),None,(0,0,0),.06,.05,.33)
            y+=w
    for y in (-5.2,-1.8,4.6,8.6): wood((.34,.42,12),(X-s*.36,y,5.6),(rr(-.015,.015),rr(-.01,.01),0),'#3b291c')
    wood((.4,16,.4),(X-s*.34,1.6,3.95),(0,0,0),'#3b291c')
    O.append(paint(box('pl',(.5,17,8),(X+s*.1,1.5,8),(0,0,0),.02,.5,.10,3+s),'#6b6353','plaster'))
# a door made for something much bigger, right side
dy=1.95
for i in range(6): wood((.16,.52,5.4),(W+.28,dy-1.35+i*.54,2.72),(0,rr(-.006,.006),0),'#57391f')
for z in (.9,2.8,4.6): O.append(paint(box('i',(.05,3.1,.16),(W+.18,dy,z),(0,0,0),.015),'#3a3733','metal')); [O.append(paint(lathe('n',[(.05,0),(.045,.03),(0,.045)],10,(0,0,0),lambda v,yy=dy-1.3+k*.53,zz=z:Vector((W+.155-v.z,yy+v.x,zz+v.y))),'#4a453e','metal')) for k in range(6)]
O.append(paint(tube('kn',[(W+.02,dy-.95+.17*math.sin(a),2.35-.17*math.cos(a)) for a in [i/20*2*math.pi for i in range(21)]],.028,8),'#77592c','metal')); wood((.3,.36,5.7),(W+.22,dy-1.85,2.8)); wood((.3,.36,5.7),(W+.22,dy+1.85,2.8)); wood((.42,4.3,.42),(W+.2,dy,5.75))
# crooked shelf on the left: jars, books, dead lamps
def jar(x,y,z,r,h,c): O.append(paint(lathe('j',[(0,0),(r*.85,0),(r,.06*h),(r*1.04,.5*h),(r*.8,.78*h),(r*.55,.86*h),(r*.62,.95*h),(r*.6,h),(0,h)],18,(x,y,z)),c,'glaze',.2,int(x*99)))
def dead(x,y,z,k,tilt=0): 
    for pr,c in (([(0,-.155),(.1,-.155),(.104,-.14),(.078,-.115),(0,-.1)],'#4d4132'),([(.09,.1),(.108,.105),(.075,.14),(.05,.17),(.05,.19),(.03,.205),(0,.21)],'#4d4132')): O.append(paint(lathe('d',[(a*k,b*k) for a,b in pr],14,(x,y,z)),c,'metal'))
    for i in range(5): a=i*1.2566; O.append(paint(tube('w',[(x+math.cos(a)*.085*k,y+math.sin(a)*.085*k,z-.12*k),(x+math.cos(a)*.085*k,y+math.sin(a)*.085*k,z+.11*k)],.006*k,5),'#4d4132','metal'))
for z in (1.35,2.75,4.15): wood((.85,3.5,.13),(-W+.32,3.1,z),(0,.02,rr(-.008,.008)),'#50361f')
for y in (1.35,3.1,4.85): wood((.8,.14,5.6),(-W+.3,y,2.8),(0,0,0),'#432d1b')
for z in (1.42,2.82,4.22):
    y=1.6
    while y<4.7:
        t=random.random()
        if abs(y-3.1)<.17: y+=.2; continue
        if t<.4: r=rr(.12,.2); jar(-W+.42,y+r,z,r,rr(.35,.75),random.choice(['#4f5a4c','#6d5a3c','#3f4c52','#6b3f2c'])); y+=2*r+.06
        elif t<.8:
            for _ in range(random.randint(2,5)): b=rr(.07,.13); O.append(paint(box('bk',(rr(.4,.55),b,rr(.5,.8)),(-W+.4,y+b/2,z+.33),(rr(-.05,.05),0,0),.012),random.choice(['#5a2d20','#34402f','#5a4a2c','#2f3a46']),'leather',.3)); y+=b+.012
        else: dead(-W+.42,y+.24,z+.33,2.0); y+=.5
# back wall with the great arch
A=2.75; ZA=4.3; YB=9.7
for i in range(17):
    t=i/16*math.pi; st((1.05,1.5,.98*1.02),(math.cos(t)*(A+.45),YB-.2,ZA+math.sin(t)*(A+.45)),'#8a8474',(0,-t,0),.07,.05,.3)
for s in (-1,1):
    for r in range(7): st((1.1+.15*(r%2),1.45,.6),(s*(A+.52),YB-.2,.31+r*.62),'#8a8474',(0,0,0),.07,.05,.3)
for r in range(18):
    x=-W-1
    while x<W+1:
        w=rr(.8,1.5); cx,cz=x+w/2,.31+r*.63
        if abs(cx)>A+.8 and cz<ZA or (cz>=ZA and math.hypot(cx,cz-ZA)>A+1.1): st((w-.05,.9,.6),(cx,YB+.1,cz),None,(0,0,0),.06,.05,.36)
        x+=w
# beams, chains, hanging lamps
for y in (-1.5,3.4,7.4): wood((9,.5,.55),(0,y,9.4+rr(-.2,.2)),(0,rr(-.03,.03),0),'#38271a')
def chain(x,y,z0,z1):
    z=z0;i=0
    while z<z1: a=(i%2)*math.pi/2; O.append(paint(tube('c',[(x+math.cos(a)*.045*math.sin(t),y+math.sin(a)*.045*math.sin(t),z+.075*math.cos(t)) for t in [k/8*2*math.pi for k in range(9)]],.014,5),'#4a433a','metal')); z+=.115; i+=1
for x,y,z,k in ((-1.55,3.6,5.7,2.6),(1.9,5.9,6.4,2.4),(2.35,.0,6.3,2.2)): dead(x,y,z,k); chain(x,y,z+.21*k+.05,9.2)
# things left behind
def crate(x,y,s,a):
    c,sn=math.cos(a),math.sin(a); P=lambda u,v,w:(x+u*c-v*sn,y+u*sn+v*c,w)
    for w in range(4):
        for u,v,q in ((0,-.5,0),(0,.5,0),(-.5,0,1),(.5,0,1)): wood((s*.98,.045,s*.225),P(u*s,v*s,s*.13+w*s*.245),(0,0,a+q*math.pi/2),'#5d4429')
    for u in (-.47,.47):
        for v in (-.47,.47): wood((.09,.09,s*1.02),P(u*s,v*s,s*.51),(0,0,a),'#3e2b1b')
crate(-2.75,-.6,1.15,.2); crate(-2.95,-1.95,.8,-.35); jar(-2.6,-.65,.98,.17,.5,'#6b3f2c')
for i in range(70): s=random.choice((-1,1)); k=rr(.05,.24); st((k*1.4,k,k*.8),(s*(W-.1-abs(random.gauss(0,.55))),rr(-3,9),k*.3),None,(rr(0,3),rr(0,3),rr(0,3)),.02,.03,.12)
for i in range(7): s=random.choice((-1,1)); wood((.16,rr(.8,1.8),.05),(s*rr(1.8,3.),rr(4,8.6),.05+i*.012),(rr(-.04,.04),0,rr(0,3)),'#4b3423')
# roots through the wall
for x,y,z in ((-W+.1,6.3,8.8),(W-.05,7.2,9),(W-.05,-1.2,8.2),(-W+.1,-2.6,9)):
    for i in range(4): s=1 if x>0 else -1; e=rr(.0,3.5); O.append(paint(tube('r',[(x,y+rr(-.3,.3),z),(x-s*rr(.05,.25),y+rr(-.6,.6),z*.75+e*.25),(x-s*rr(.05,.3),y+rr(-.9,.9),z*.45+e*.5),(x-s*rr(.1,.4),y+rr(-1.1,1.1),e)],lambda t,q=rr(.04,.1):q*(1-.75*t),7,7),'#3a3024','bark',.3,i))
# steps and drowned towers beyond the arch
for i in range(8): st((7.5,.9,.4),(0,YB+1.1+i*.8,-.25-i*.33),'#6d6a63',(0,0,0),.05,.04,.5)
for i in range(26):
    s=(-1)**i; w=rr(1.8,3.6); H=rr(8,22); x=s*rr(1.5,15); y=rr(26,52); lean=rr(-.05,.05); O.append(paint(box('t',(w,w,H),(x,y,H/2-7),(0,lean,rr(-.4,.4)),.1),'#5b6064','stone',.2,i)); O.append(paint(lathe('rf',[(w*.86,0),(w*.4,w*.9),(.06,w*rr(1.4,2.4)),(0,w*2.4)],4,(x+lean*H*.5,y,H-7.1)),'#4a4f55','stone'))
import time; t=time.time(); finish('env.glb',O,20,1.1); print('t',time.time()-t)
