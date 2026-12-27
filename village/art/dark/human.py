import json, os, numpy as np
D='/home/user/makehumancommunity/makehuman/makehuman/data/'
def load():
    V=[];F={};T=[];g=None
    for l in open(D+'3dobjs/base.obj'):
        if l.startswith('v '): V.append([float(a) for a in l.split()[1:4]])
        elif l.startswith('vt '): T.append([float(a) for a in l.split()[1:3]])
        elif l.startswith('g '): g=l.split()[1]
        elif l.startswith('f '): F.setdefault(g,[]).append([tuple(int(x)-1 for x in t.split('/')[:2]) for t in l.split()[1:]])
    return np.array(V),np.array(T),F
class Human:
    def __init__(s,targets):
        s.V,s.T,s.F=load()
        for t,w in targets:
            d=[l.split() for l in open(D+'targets/'+t+'.target') if l.strip() and l[0] not in '#"']; i=np.array([int(a[0]) for a in d],int)
            if len(d): s.V[i]+=w*np.array([[float(x) for x in a[1:4]] for a in d])
        s.V=s.V/10; s.V[:,1]-=s.V[[v for f in s.F['body'] for v,_ in f],1].min()
        k=json.load(open(D+'rigs/default.mhskel')); s.B=k['bones']; J={n:s.V[i].mean(0) for n,i in k['joints'].items()}
        s.H={b:J[d['head']] for b,d in s.B.items()}; s.E={b:J[d['tail']] for b,d in s.B.items()}
        W=json.load(open(D+'rigs/default_weights.mhw'))['weights']; s.names=list(s.B); s.W=np.zeros((len(s.V),len(s.names)))
        for b,l in W.items():
            if l: a=np.array(l); s.W[a[:,0].astype(int),s.names.index(b)]=a[:,1]
        s.W/=np.maximum(s.W.sum(1,keepdims=True),1e-9); s.kids={}
        for b,d in s.B.items(): s.kids.setdefault(d['parent'],[]).append(b)
        s.R={b:np.eye(3) for b in s.B}; s.S={b:1. for b in s.B}; s.rest=s.V.copy()
    def sub(s,b):
        o=[b]
        for c in s.kids.get(b,[]): o+=s.sub(c)
        return o
    def rot(s,b,ax,deg):   # turn a bone and all below it about a world axis
        a=np.array(ax,float); a/=np.linalg.norm(a); t=np.radians(deg); K=np.array([[0,-a[2],a[1]],[a[2],0,-a[0]],[-a[1],a[0],0]]); M=np.eye(3)+np.sin(t)*K+(1-np.cos(t))*K@K
        for c in s.sub(b): s.R[c]=M@s.R[c]
    def dir(s,b,e=None): v=s.R[b]@(s.E[e or b]-s.H[b]); return v/np.linalg.norm(v)
    def aim(s,b,to,e=None):
        d=s.dir(b,e); t=np.array(to,float); t/=np.linalg.norm(t); ax=np.cross(d,t); n=np.linalg.norm(ax)
        if n>1e-6: s.rot(b,ax,np.degrees(np.arctan2(n,d@t)))
    def solve(s):
        s.A={};s.P={}
        def go(b,p):
            d=s.B[b]; ax=s.E[b]-s.H[b]; ax=ax/max(np.linalg.norm(ax),1e-9); s.P[b]=s.H[b].copy() if p is None else s.P[p]+s.A[p]@(s.H[b]-s.H[p]); s.A[b]=s.R[b]@(np.eye(3)+(s.S[b]-1)*np.outer(ax,ax))
            for c in s.kids.get(b,[]): go(c,b)
        for r in s.kids[None]: go(r,None)
        o=np.zeros_like(s.V)
        for i,b in enumerate(s.names):
            w=s.W[:,i]
            if w.any(): k=w>0; o[k]+=w[k,None]*((s.V[k]-s.H[b])@s.A[b].T+s.P[b])
        k=s.W.sum(1)<.5; o[k]=s.V[k]; s.X=o; return o
    def at(s,b): return s.P[b]
    def tip(s,b): return s.P[b]+s.A[b]@(s.E[b]-s.H[b])
    def curl(s,side,deg,thumb=20,fingers=(2,3,4,5)):
        pn=np.cross(s.dir('finger2-1.'+side),s.R['wrist.'+side]@(s.H['finger5-1.'+side]-s.H['finger2-1.'+side])); 
        ax=s.R['wrist.'+side]@(s.H['finger5-1.'+side]-s.H['finger2-1.'+side]); sg=1 if side=='L' else -1
        for f in fingers:
            for j,k in ((1,.8),(2,1.1),(3,.7)): s.rot(f'finger{f}-{j}.{side}',ax,deg*k*s.cs)
        for j in (1,2,3): s.rot(f'finger1-{j}.{side}',s.dir('finger2-1.'+side) if j==1 else ax,thumb*s.cs*(1 if j>1 else s.ts))
    cs=1;ts=1
def blender(name,X,F,T=None,keep=None):
    import bpy
    used={};fs=[];uv=[]
    for f in F:
        if keep is not None and not all(keep[v] for v,_ in f): continue
        fs.append([used.setdefault(v,len(used)) for v,_ in f]); uv+=[T[t] if T is not None else (0,0) for _,t in f]
    ids=np.array(list(used)); P=X[ids]; m=bpy.data.meshes.new(name); m.from_pydata(np.c_[P[:,0],-P[:,2],P[:,1]].tolist(),[],fs); u=m.uv_layers.new(name='UVMap'); u.data.foreach_set('uv',np.array(uv,'f').ravel()); m.update(); o=bpy.data.objects.new(name,m); bpy.context.collection.objects.link(o); return o,ids
