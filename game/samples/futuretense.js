// Draws Future Tense in pixels, one frame for each pose in ink.js (POSES), with the codixel tools.
// node samples/futuretense.js [write]   sheet, GIF and card size go to the folder in OUT; `write` puts the frames into ink.js.
const P=require(process.env.CODIXEL||require('os').homedir()+'/.claude/skills/codixel/core/pixel.js'),fs=require('fs'),path=require('path');
const W=84,H=82,GY=78,hx6=c=>P.col([1,3,5].map(i=>parseInt(c.slice(i,i+2),16))),K=hx6('#130e17');
const R={suit:P.hueRamp(5,{hue:225,shift:50,sat:.34,light:[.24,.93]}),skin:P.hueRamp(5,{hue:305,shift:50,sat:.72,light:[.2,.78]}),teal:P.hueRamp(5,{hue:178,shift:40,sat:.8,light:[.2,.86]}),boot:P.hueRamp(4,{hue:262,shift:40,sat:.55,light:[.17,.62]})};
// A part: shapes joined into one mask, lit from the top left in flat bands, with its own ink line.
const el=(x,y,a,b)=>(X,Y)=>1-Math.hypot((X-x)/a,(Y-y)/b),cap=(x1,y1,x2,y2,r1,r2=r1)=>(X,Y)=>{const dx=x2-x1,dy=y2-y1,t=Math.max(0,Math.min(1,((X-x1)*dx+(Y-y1)*dy)/(dx*dx+dy*dy||1))),r=r1+(r2-r1)*t;return 1-Math.hypot(X-x1-dx*t,Y-y1-dy*t)/r};
function part(b,shapes,ramp,o={}){const m=new Uint8Array(W*H),f=(x,y)=>Math.max(...shapes.map(s=>s(x+.5,y+.5)));let x0=W,x1=0,y0=H,y1=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(f(x,y)>0){m[y*W+x]=1;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y)}
  const s=P.smoothMask(m,W,H)||m;if(o.line!==0)for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(!s[y*W+x]&&[[1,0],[-1,0],[0,1],[0,-1]].some(([a,c])=>s[(y+c)*W+x+a]&&x+a>=0&&x+a<W))b.pset(x,y,o.ink||K);
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(s[y*W+x]){const e=.7,gx=f(x+e,y)-f(x-e,y),gy=f(x,y+e)-f(x,y-e),d=Math.max(0,Math.min(1,f(x,y))),l=Math.hypot(gx,gy)||1,v=.5+(gx*.55+gy*.75)/l*.52*(1-d*.75)+(o.add||0);b.pset(x,y,ramp[Math.max(0,Math.min(ramp.length-1,P.band(Math.max(0,Math.min(.999,v)),ramp.length,x,y,.12)))])}return s}
const DIG={0:'757',1:'262',2:'616',3:'717'};
function frame(q){const b=new P.Buf(W,H),{bob=0,lean=0,shut=0,jaw=.4,armF=.5,armB=2.5,rF=13,rB=12,fx=0,fy=0,bx=0,by=0,hot=0,glitch=1,look=1,num='0:03',body=0,wide=0,sore=0}=q;
  const cx=41+body,cy=58+bob,hx=cx+lean,hy=32+bob*1.4;
  const hand=(x,y,a,r,ramp)=>{const X=x+Math.cos(a)*r,Y=y+Math.sin(a)*r;part(b,[cap(x,y,X,Y,4,3.4)],R.suit);part(b,[cap(X-Math.cos(a)*2,Y-Math.sin(a)*2,X-Math.cos(a)*1.4,Y-Math.sin(a)*1.4,3.9)],R.teal);part(b,[el(X+Math.cos(a)*3,Y+Math.sin(a)*3,5,4.8),el(X+Math.cos(a+.9)*5,Y+Math.sin(a+.9)*5,2.3,2.3)],hot?R.teal:R.boot,{add:hot?.18:0})};
  const foot=(x,y)=>{part(b,[cap(x<cx?cx-6:cx+6,66+bob,x,GY-6+y,4.2,4)],R.suit);part(b,[cap(x-2,GY-3.6+y,x+5,GY-3.2+y,3.8,3.4),el(x-1,GY-5+y,4,3.5)],R.boot);b.rect(x-5,GY-1+y,x+9,GY+y,P.col(R.teal[3]))};
  // back arm and leg, the pack, the body, the front leg
  hand(cx-9,cy-3,armB,rB);foot(cx-9+bx,-by);
  part(b,[el(cx,cy,12.5,11.5),el(cx,cy+4,13,9)],R.suit);foot(cx+7+fx,-fy);
  // the countdown on the chest
  b.rect(cx-8,cy-1,cx+8,cy+8,K);b.rect(cx-7,cy,cx+7,cy+7,P.col(R.teal[0]));const G={0:['111','101','101','101','111'],1:['010','110','010','010','111'],2:['111','001','111','100','111'],3:['111','001','111','001','111'],9:['111','101','111','001','111'],'!':['1','1','1','0','1'],':':['0','1','0','1','0']};let tx=cx-6+(num.length<4?2:0);for(const c of num){G[c].forEach((r,j)=>[...r].forEach((v,i)=>v==='1'&&b.pset(tx+i,cy+1+j,sore?hx6('#ff6a5a'):P.col(R.teal[4]))));tx+=G[c][0].length+(c===':'?1:1)}
  // helmet: glass, the thing inside, then the shine
  const rx=19.5+wide*.5,ry=18.5-wide*.4;
  const bowl=part(b,[el(hx,hy,rx,ry)],[R.teal[0],R.teal[0],R.teal[1],R.teal[1]],{add:-.1});
  const fx0=hx+look*1.6,top=hy-8+shut*2,goo=part(b,[el(fx0,hy+5,14,11.5),el(fx0-6,top+2,5.5,6),el(fx0+7,top+1,6,6.5),el(fx0+.5,top-1,3.6,5)],R.skin,{});
  // anything that hangs out of the bowl is cut off by the glass
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const d=Math.hypot((x+.5-hx)/rx,(y+.5-hy)/ry);if(d>.93&&d<=1&&bowl[y*W+x])b.pset(x,y,R.teal[y<hy-4&&x<hx?4:y<hy+6?3:2])}
  const eye=(x,y,r,dx,dy)=>{if(shut){for(let i=-r+1;i<r;i++)b.pset(x+i,y+(Math.abs(i)<r-2?1:0),K);return}for(let j=-r-1;j<=r+1;j++)for(let i=-r-1;i<=r+1;i++){const d=Math.hypot(i,j);if(d<=r+1.05)b.pset(x+i,y+j,d<=r+.2?(j>r*.5?hx6('#cfd6e8'):hx6('#fffbe8')):K)}for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)if(r>3||Math.abs(i)+Math.abs(j)<2)b.pset(x+dx+i,y+dy+j,K);b.pset(x+dx-1,y+dy-1,hot?hx6('#8ffcf0'):hx6('#ffffff'))};
  // three eyes: one on yesterday, one on now, one on tomorrow
  const X=Math.round(fx0),Y=Math.round(hy);eye(X-7,Y-5,4,shut?0:hot?1:-2,0);eye(X+7,Y-6,5,2,hot?0:-1);eye(X,Y-13,3,0,0);
  // mouth: a crooked grin that opens with the jaw
  const mw=9,op=Math.round(2+jaw*5);for(let i=-mw;i<=mw;i++){const c=1-(i/mw)**2,yt=Y+4+Math.round(c*2-(i>0?i*.15:0)),yb=yt+Math.max(1,Math.round(op*Math.sqrt(c)));for(let y=yt-1;y<=yb+1;y++)b.pset(X+i,y,y<yt||y>yb?K:hx6('#3a0a2c'));const t=((i+mw)%5);if(yb-yt>1){if(t<4&&t>0)b.pset(X+i,yt,hx6('#fff6d8'));if(t===2||t===3&&op>5)b.pset(X+i,yt+1,hx6('#fff6d8'));if(op>5&&(i+mw+2)%5===2&&Math.abs(i)<mw-2)b.pset(X+i,yb,hx6('#fff6d8'))}}
  for(const [x,y] of [[-13,-7],[-12,-9],[-11,-11],[-10,-12],[-8,-14],[-7,-14],[-14,-5],[-14,-4]])b.pset(hx+x,hy+y,hx6('#ffffff'));b.pset(hx+13,hy+10,R.teal[4]);b.pset(hx+12,hy+11,R.teal[4]);
  // collar, then a ringed aerial
  part(b,[cap(cx-9,49.5+bob*1.2,cx+11,49.5+bob*1.2,2.6)],R.teal,{add:hot?.25:.05});
  const ax=Math.round(hx+2),ay=Math.round(hy-ry);b.rect(ax,ay-4,ax+2,ay,K);part(b,[el(ax+1,ay-6,3.2,3.2)],hot?[...R.teal.slice(3),hx6('#ffffff')]:[hx6('#a8481c'),hx6('#ff9a2c'),hx6('#ffe07a')],{});for(const i of [-6,-5,-4,4,5,6])b.pset(ax+i+.0,ay-6-Math.round(i*.34),K);for(const i of [-5,5])b.pset(ax+i,ay-6-Math.round(i*.34),R.teal[4]);
  hand(cx+11,cy-2,armF,rF);
  // his left side has not arrived in the present yet: rows slip sideways and squares come loose
  const o=new P.Buf(W,H),rnd=P.rng(11+Math.round(glitch*7)+(q.seed||0));const slip=[...Array(H)].map((_,y)=>0);for(let n=0;n<2+glitch*2;n++){const y=22+Math.floor(rnd()*48),h=2+Math.floor(rnd()*2),d=-(1+Math.floor(rnd()*(1+glitch*1.6)));for(let i=0;i<h;i++)slip[y+i]=d}
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const c=b.get(x,y);if(!c)continue;o.pset(x+(x<cx-8?slip[y]:0),y,c)}
  for(let y=0;y<H;y++)if(slip[y])for(let x=cx-9;x>=cx-9+slip[y];x--)if(!o.get(x,y)&&b.get(x,y))o.pset(x,y,b.get(x,y));
  for(let n=0;n<5+glitch*4;n++){const x=Math.floor(cx-20-rnd()*(6+glitch*7)),y=Math.floor(24+rnd()*44),s=1+(rnd()>.55?1:0);if(!o.get(x+s+1,y)||rnd()>.5)o.rect(x,y,x+s,y+s,P.col([R.teal[3],R.teal[4],R.skin[3],R.suit[3]][Math.floor(rnd()*4)]))}
  return o}
const walk=(g,by,fy,n)=>({bob:Math.abs(g)>.9?1:-1,fx:g*7,bx:-g*7,fy,by,armF:.55+g*.35,armB:2.3+g*.5,lean:1,jaw:.5,num:n,seed:3+Math.round(g*2)});
const F=[{},{shut:1,jaw:.25},{bob:1,jaw:.3,armF:.62,armB:2.42,seed:1},{bob:0,jaw:.4,seed:2,num:'0:02'},{bob:-1,jaw:.5,armF:.42,armB:2.6,seed:3,num:'0:02'},{bob:-2,jaw:.6,armF:.3,armB:2.72,seed:4,num:'0:01'},
  walk(1,0,0,'0:03'),walk(.4,0,4,'0:03'),walk(-.4,4,0,'0:02'),walk(-1,0,0,'0:02'),
  {bob:0,lean:-3,body:-2,armF:-.9,armB:2.2,rF:12,jaw:.7,hot:1,glitch:2,num:'0:01',look:0,seed:5},{bob:2,lean:-5,body:-4,armF:-1.75,armB:2,rF:13,jaw:1,hot:1,glitch:3,num:'0:00',look:-1,wide:2,seed:6},
  {bob:1,lean:6,body:4,armF:-.08,armB:2.75,rF:17,jaw:1.3,hot:1,glitch:2,num:'!!!',look:2,fx:3,seed:7},{bob:0,lean:3,body:2,armF:.12,armB:2.6,rF:15,jaw:.7,hot:1,num:'0:03',look:2,seed:8},
  {bob:1,lean:-6,body:-4,armF:-.6,armB:3.5,jaw:1.3,shut:1,glitch:4,sore:1,num:'9:99',look:-1,seed:9},{bob:2,lean:-3,body:-2,armF:.4,armB:2.9,jaw:.8,shut:1,glitch:2,sore:1,num:'0:03',look:0,seed:10}];
const out=F.map(frame),OUT=process.env.OUT||path.join(__dirname,'out');fs.mkdirSync(OUT,{recursive:true});
P.save(P.sheet(out.map((buf,i)=>({buf,label:String(i),scale:4})),{cols:4}),OUT+'/ft_sheet.png');
const cols=[...new Set(out.flatMap(b=>[...b.px]).filter(Boolean))],A='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';console.log('colours',cols.length);
// "A12" = twelve pixels of colour A; "." = clear. A frame is one run after another, row by row.
const enc=b=>{let s='',i=0;while(i<b.px.length){let j=i;while(j<b.px.length&&b.px[j]===b.px[i])j++;s+=(b.px[i]?A[cols.indexOf(b.px[i])]:'.')+(j-i>1?j-i:'');i=j}return s};
const hex=c=>'#'+P.unpack(c).slice(0,3).map(v=>Math.round(v).toString(16).padStart(2,'0')).join(''),line=` tense:{rig:{pose:PX(16)},n:'Future Tense',a:['#2f9c98','#0d1f33'],d:()=>pixels(${W},${GY},'${cols.map(hex).join('').replace(/#/g,'')}','${out.map(enc).join('|')}')},`;
console.log('bytes',line.length);if(process.argv[2]==='write'){const f=path.join(__dirname,'../ink.js');let s=fs.readFileSync(f,'utf8');s=/^ tense:\{.*$/m.test(s)?s.replace(/^ tense:\{.*$/m,()=>line):s.replace(/^ bolt:\{/m,()=>line+'\n bolt:{');fs.writeFileSync(f,s)}
