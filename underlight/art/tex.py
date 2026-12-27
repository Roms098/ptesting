import numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter as G, map_coordinates as mc
N=512; rs=np.random.default_rng(2); yy,xx=np.mgrid[0:N,0:N]/N
def fb(fx,fy=None,oc=5,seed=0,g=.5):
    fy=fy or fx; r=np.random.default_rng(seed); o=np.zeros((N,N)); a=1; t=0
    for _ in range(oc):
        if fx>N or fy>N: break
        q=r.random((fy,fx))*2-1; q=np.pad(q,((2,3),(2,3)),'wrap'); u=xx*fx; v=yy*fy; o+=a*mc(q,[v+2,u+2],order=3); t+=a; a*=g; fx*=2; fy*=2
    return o/t
def wor(n,seed,w=.0):
    r=np.random.default_rng(seed); p=r.random((n,2)); X=xx+w*fb(5,oc=3,seed=seed+1); Y=yy+w*fb(5,oc=3,seed=seed+2); d=np.full((2,N,N),9.)
    for q in p:
        dx=np.abs(X-q[0])%1; dx=np.minimum(dx,1-dx); dy=np.abs(Y-q[1])%1; dy=np.minimum(dy,1-dy); e=np.hypot(dx,dy); m=e<d[0]; d[1]=np.where(m,d[0],np.minimum(d[1],e)); d[0]=np.where(m,e,d[0])
    return d
def save(n,h,al,s):
    gx=(np.roll(h,-1,1)-np.roll(h,1,1))*s; gy=(np.roll(h,1,0)-np.roll(h,-1,0))*s; z=1/np.sqrt(1+gx*gx+gy*gy); im=np.stack([np.clip(al*.5,0,1),-gx*z*.5+.5,-gy*z*.5+.5],-1); Image.fromarray((im*255).clip(0,255).astype('u1')).save(f'web/{n}.png')
    return h
w=wor(16,3,.05); cr=np.exp(-((w[1]-w[0])/.007)**2)*(fb(4,seed=8)>.05); cr=G(cr,.6,mode='wrap'); pit=np.clip(fb(40,oc=3,seed=5)-.32,0,1)*3
h=fb(5,oc=7,seed=1,g=.62)*1.0-cr*.35-pit*.35; save('stone',h,1+.5*fb(4,oc=6,seed=6,g=.6)-.55*cr-.5*pit,9)
warp=.05*fb(2,6,oc=3,seed=11); Y=yy+warp; gr=np.random.default_rng(4).random(1024); gr=G(gr,1.2,mode='wrap'); f1=np.interp((Y%1)*1024,np.arange(1024),gr); f1=(f1-f1.mean())/f1.std(); ring=np.sin((Y*7+.5*fb(2,3,oc=3,seed=12))*2*np.pi*2); fine=fb(4,128,oc=2,seed=13); split=np.exp(-((((Y*5)%1)-.5)/.018)**2)*(fb(3,5,oc=2,seed=14)>.12); split=G(split,.6,mode='wrap')
h=.16*f1+.12*ring+.35*fine-.9*split; save('wood',h,1+.13*f1+.10*ring+.22*fine+.25*fb(3,seed=15)-.6*split,3.2)
u=xx*64; v=yy*64; ov=((np.floor(u)+np.floor(v))%2); th=np.where(ov>0,np.sin(np.pi*(u%1))*(.6+.4*np.sin(np.pi*(v%1))),np.sin(np.pi*(v%1))*(.6+.4*np.sin(np.pi*(u%1)))); th*=1+.4*fb(64,oc=2,seed=21); h=th*.35+fb(8,oc=4,seed=22)*.5; save('cloth',h,.86+.28*th+.35*fb(5,oc=5,seed=23),3.2)
w=wor(500,31,.01); h=np.clip((w[1]-w[0])/.02,0,1)*.4+fb(6,oc=6,seed=32)*.5; save('skin',h,1+.18*fb(7,oc=5,seed=33),2.6); h=fb(8,oc=6,seed=41,g=.6); save('worn',h,1+.55*fb(6,oc=6,seed=42,g=.62),3)

w=wor(70,51,.06); d=w[1]-w[0]; c=np.exp(-(d/.013)**2); w2=wor(420,52,.03); c2=np.exp(-((w2[1]-w2[0])/.006)**2); h=np.clip(d/.05,0,1)*.7+fb(9,oc=6,seed=53,g=.62)*.6-c2*.15; al=1+.5*fb(8,oc=5,seed=54)-.35*c2; al=np.clip(al,.45,2)*(1-c); save('char',h,al,6)
X=xx+.035*fb(3,2,oc=3,seed=61); f=fb(70,3,oc=3,seed=62); g=fb(14,1,oc=2,seed=63); h=.5*g+.45*f; save('muscle',h,1+.55*g+.6*f+.3*fb(4,oc=4,seed=64),5)
