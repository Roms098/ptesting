import cv2, numpy as np, sys
n=sys.argv[1]; im=cv2.imread(n+'.png'); H,W=im.shape[:2]
# warps: (x, y, radius x, radius y, scale x, scale y, shift x, shift y); crop: x0,y0,width
C={'wystan':dict(w=[(385,172,30,30,1.42,1.12,2,2),(349,151,24,15,.84,.8,0,2),(401,163,22,14,.84,.8,0,3),(375,206,34,16,1.18,.74,-3,3),(368,240,60,30,.9,1.0,0,7),(330,135,40,12,1,1.3,0,-3)],
   heal=[(324,192,19,30),(338,216,18,18)],crop=(196,14,330)),
 'hild':dict(w=[(290,247,28,30,1.42,1.0,-1,0),(243,220,28,14,.8,.74,0,2),(311,215,24,14,.8,.74,0,2),(283,309,30,14,1.3,.72,-3,2),(270,322,66,34,1.14,1,0,3),(240,197,34,10,1,1.5,0,2),(312,195,26,10,1,1.5,0,2)],heal=[],crop=(120,38,360)),
 'captain':dict(w=[(364,116,24,22,1.45,1.05,0,1),(384,107,18,12,.95,.75,0,3),(366,150,96,60,1.16,1.0,0,2),(412,120,30,50,1.15,1,4,0)],heal=[],crop=(226,22,340))}[n]
yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
for x,y,a,b in C['heal']:
    m=np.zeros((H,W),np.uint8); lab=cv2.cvtColor(im,cv2.COLOR_BGR2LAB).astype(int); med=cv2.medianBlur(im,31); ml=cv2.cvtColor(med,cv2.COLOR_BGR2LAB).astype(int)
    e=((xx-x)/a)**2+((yy-y)/b)**2<1; m[e&((lab[...,0]<ml[...,0]-7)|(lab[...,1]>ml[...,1]+4))]=255; im=cv2.inpaint(im,cv2.dilate(m,np.ones((3,3))),5,cv2.INPAINT_TELEA)
for x,y,a,b,sx,sy,dx,dy in C['w']:
    r=((xx-x)/(a*1.6))**2+((yy-y)/(b*1.6))**2; k=np.clip(1-r,0,1); k=k*k*(3-2*k)
    mx=xx-(xx-x)*(1-1/sx)*k-dx*k; my=yy-(yy-y)*(1-1/sy)*k-dy*k; im=cv2.remap(im,mx,my,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)
x0,y0,w=C['crop']; im=im[y0:y0+int(w*1.72),x0:x0+w]
# lift the dark skin, then flatten every surface to plain colour
f=im.astype(np.float32)/255; f=np.power(f,.8); h=cv2.cvtColor(f,cv2.COLOR_BGR2HSV); h[...,1]=np.clip(h[...,1]*1.18,0,1); f=cv2.cvtColor(h,cv2.COLOR_HSV2BGR); im=(np.clip(f*1.06,0,1)*255).astype(np.uint8)
flat=cv2.pyrMeanShiftFiltering(im,4,15); g=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY).astype(np.float32); line=np.clip((cv2.GaussianBlur(g,(0,0),4)-g-9)/26,0,1)[...,None] # the ink lines, kept apart and put back
flat=(flat*(1-line*.72)).astype(np.uint8); cv2.imwrite(n+'-soft.png',flat)
