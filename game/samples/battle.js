// Renders the sample battle clip: node battle.js
const fs=require('fs'),path=require('path'),{chromium}=require('playwright'),{spawn}=require('child_process');
const FPS=24,SEC=11.5,only=process.argv[2]&&process.argv[2].split(',').map(Number);
function stage(){
 const cl=(x,a=0,b=1)=>Math.max(a,Math.min(b,x)),seg=(t,a,b)=>cl((t-a)/(b-a)),io=x=>x<.5?2*x*x:1-2*(1-x)**2,out=x=>1-(1-x)**3,back=x=>1+2.7*(x-1)**3+1.7*(x-1)**2,mix=(a,b,t)=>a+(b-a)*t;
 const K='#15101a';let seed=7;const R=()=>(seed=(seed*16807)%2147483647)/2147483647;
 // cells of the board
 const C=(c,r)=>[150+c*140+(r%2?70:0),215+r*98];
 const hex=(c,r,f,e)=>{const [x,y]=C(c,r);return `<path d="M${x-66} ${y-27}L${x} ${y-54}L${x+66} ${y-27}V${y+27}L${x} ${y+54}L${x-66} ${y+27}Z" fill="${f}" stroke="${e}" stroke-width="5"/>`};
 const stone=(x,y)=>`<ellipse cx="${x}" cy="${y+4}" rx="62" ry="17" opacity=".4"/><path d="M${x-44} ${y}L${x-38} ${y-78}Q${x-6} ${y-122} ${x+34} ${y-86}L${x+46} ${y}Z" fill="#6b7060" stroke="${K}" stroke-width="6"/><path d="M${x+6} ${y-3}L${x+2} ${y-103}Q${x+22} ${y-104} ${x+34} ${y-86}L${x+43} ${y-3}Z" fill="#3c4238"/><path d="M${x-22} ${y-62}h26M${x-22} ${y-46}h18M${x+12} ${y-96}l-8 22 10 12-6 16" fill="none" stroke="${K}" stroke-width="4"/>`;
 const box=(x,y)=>`<ellipse cx="${x}" cy="${y+4}" rx="72" ry="19" opacity=".4"/><path d="M${x-58} ${y-52}L${x-30} ${y-84}L${x+60} ${y-76}L${x+62} ${y-22}L${x+34} ${y+6}L${x-54} ${y}Z" fill="#3b2420" stroke="${K}" stroke-width="6"/><path d="M${x-58} ${y-52}L${x-30} ${y-84}L${x+60} ${y-76}L${x+36} ${y-44}Z" fill="#8a6844" stroke="${K}" stroke-width="5"/><path d="M${x-54} ${y-26}L${x+34} ${y-20}M${x-20} ${y-46}L${x-18} ${y}M${x-8} ${y-70}l34 3M${x+9} ${y-76}l-6 18" fill="none" stroke="${K}" stroke-width="4"/>`;
 const cracks=Array.from({length:26},()=>{const x=R()*1280,y=130+R()*590,a=R()*40-20;return `<path d="M${x} ${y}l${20+R()*26} ${a}l${10+R()*20} ${-a*.6}M${x+18} ${y+a*.4}l${R()*14} ${12+R()*12}" fill="none" stroke="#1d211b" stroke-width="3" opacity=".5"/>`}).join('');
 const ground=`<rect width="1280" height="760" fill="url(#fl)"/>${cracks}`+hex(1,3,'#2277d8','#0e2f66')+hex(5,1,'#d8382e','#5c1210')+hex(3,2,'#565a4a','#33372d');
 const things=[[stone,1,1],[box,3,0],[box,4,0],[stone,2,4],[box,5,3],[stone,7,1],[box,0,0]].map(([f,c,r])=>{const [x,y]=C(c,r);return [y+22,(sx)=>f(x+sx,y+22)]});
 const at=(c,r)=>{const [x,y]=C(c,r);return [x,y+28]};
 const cast={bear:{p:at(1,3),d:1,z:.66,hp:1480},drain:{p:at(1,2),d:1,z:.6,hp:580},moth:{p:at(0,1),d:1,z:.55,hp:250,fly:1},mattress:{p:at(2,2),d:1,z:.74,hp:1780},toad:{p:at(5,1),d:-1,z:.62,hp:530},coat:{p:at(6,3),d:-1,z:.62,hp:550},nurse:{p:at(6,2),d:-1,z:.6,hp:470},bite:{p:at(7,0),d:-1,z:.62,hp:1290}};
 const num=(x,y,t,v,c='#ff4a4a')=>{if(t<0||t>1)return'';const s=t<.18?back(t/.18)*1.15:1;return `<text transform="translate(${x} ${y-out(t)*62}) rotate(-6) scale(${s})" text-anchor="middle" font-size="52" font-weight="900" font-style="italic" font-family="DejaVu Sans" fill="${c}" stroke="${K}" stroke-width="12" paint-order="stroke" opacity="${t>.75?(1-t)*4:1}">${v}</text>`};
 const slash=(x,y,t,c='#fff3c4')=>t<=0||t>=1?'':[-26,0,26].map((o,i)=>{const q=cl(t*2.4-i*.1),f=cl(t*2-1);const p=(u,w)=>{const a=-2.1+u*2.2;return [x+o+Math.cos(a)*78-20,y+Math.sin(a)*78+66+w]};const a=p(f,0),m=p((f+q)/2,0),b=p(q,0);return `<path d="M${a}Q${m[0]+16} ${m[1]-16} ${b}Q${m[0]-4} ${m[1]+4} ${a}Z" fill="${c}" stroke="#d8382e" stroke-width="4"/>`}).join('');
 const burst=(x,y,t,c,n=9,l=90)=>t<=0||t>=1?'':Array.from({length:n},(_,i)=>{const a=i/n*6.283+.3,k=out(t),r1=l*k*(i%2?.8:1),w=9*(1-t);return `<path d="M${x+Math.cos(a)*r1*.45} ${y+Math.sin(a)*r1*.35}L${x+Math.cos(a+.06)*r1} ${y+Math.sin(a+.06)*r1*.75}" stroke="${c}" stroke-width="${w}" />`}).join('');
 const puff=(x,y,t,n=8,l=80,c='#d9d3bd')=>t<=0||t>=1?'':Array.from({length:n},(_,i)=>{const a=i/n*6.283,k=out(t);return `<circle cx="${x+Math.cos(a)*l*k}" cy="${y+Math.sin(a)*l*k*.36-k*16}" r="${(20+i%3*6)*(1-t)}" fill="${c}" stroke="${K}" stroke-width="4"/>`}).join('');
 const hop=(t,n)=>Math.abs(Math.sin(t*Math.PI*n));
 window.frame=t=>{id=0;const S={};let fx='',shake=0;
  for(const [i,k] of Object.keys(cast).entries()){const c=cast[k],ph=t*3.1+i*1.7,b=Math.sin(ph);S[k]={x:c.p[0],y:c.p[1],h:c.fly?26+b*9:0,sx:1-b*.022,sy:1+b*.028,lean:Math.sin(ph*.5)*1.6,l:b*5,r:-b*5,shut:((t+i*.83)%2.9)<.15,jaw:.62+.2*Math.max(0,Math.sin(t*1.7+i*2.1))**3,hit:0,o:1,hp:c.hp};}
  const walk=(k,a,b,to,n)=>{const q=seg(t,a,b),s=S[k];if(q<=0)return;const e=io(q);s.x=mix(s.x,to[0],e);s.y=mix(s.y,to[1],e);if(q<1){const h=hop(q,n);s.h+=h*20;s.lean+=6+Math.sin(q*Math.PI*n)*4;s.l=Math.sin(q*Math.PI*n)*24;s.r=Math.sin(q*Math.PI*n)*24;s.sy*=1-.1*(1-h);s.sx*=1+.08*(1-h);fx+=puff(s.x-30*cast[k].d,s.y,(q*n)%1,3,34)}};
  const hurt=(k,a,dir,pow=1)=>{const q=seg(t,a,a+.5),s=S[k];if(q<=0||q>=1)return;s.hit=q<.22;s.x+=dir*34*pow*Math.sin(q*Math.PI)*(1-q*.3);s.lean-=16*pow*Math.sin(q*Math.PI);s.jaw=1.15;s.shut=q>.1;s.l=-30*(1-q);s.r=30*(1-q);s.sx*=1-.12*Math.sin(q*9);if(q<.5)shake=Math.max(shake,8*pow*(1-q*2))};
  // 1. the bear walks up and swipes
  const near=at(4,1);walk('bear',.7,2.3,near,5);
  {const s=S.bear,w=seg(t,2.45,2.85),q=seg(t,2.85,2.98),e=seg(t,3.1,3.5);if(w>0&&e<1){const u=out(w)*(1-q);s.lean=-13*u+20*out(q)*(1-e);s.r=mix(-125*out(w),38,q)*(1-e);s.l=20*u;s.x+=(-16*u+46*q)*(1-e);s.jaw=mix(.7,1.15,out(w))*(1-e)+.65*e;s.sy*=1+.07*u-.06*q*(1-e);s.shut=0}}
  fx+=slash(S.toad.x-10,S.toad.y-92,seg(t,2.9,3.3))+burst(S.toad.x,S.toad.y-70,seg(t,2.95,3.3),'#ffe9a0');hurt('toad',2.95,1);fx+=num(S.toad.x+8,S.toad.y-120,seg(t,2.97,3.9),'-425');if(t>2.95)S.toad.hp=105;
  // 2. the toad answers with its tongue
  {const s=S.toad,w=seg(t,4.1,4.45),q=seg(t,4.45,4.58),e=seg(t,4.75,5);if(w>0&&e<1){s.sx*=1+.1*w*(1-q);s.sy*=1-.13*w*(1-q);s.lean=(-8*w*(1-q)+10*q)*(1-e);s.jaw=mix(.6,1.2,w)*(1-e)+.6*e;s.shut=0;const g=q*(1-e);if(g>.02){const X=s.x-36,Y=s.y-74,x=mix(X,S.bear.x+22,g),y=mix(Y,S.bear.y-84,g);s.over=`<path d="M${X} ${Y}Q${(X+x)/2} ${Y+22} ${x} ${y}" fill="none" stroke="${K}" stroke-width="27"/><path d="M${X} ${Y}Q${(X+x)/2} ${Y+22} ${x} ${y}" fill="none" stroke="#d0577a" stroke-width="17"/><g transform="rotate(90 ${x} ${y})">${hand(x,y-6,0,.8,false,'claw','#d0577a')}</g>`}}}
  hurt('bear',4.57,-1,.7);fx+=burst(S.bear.x+14,S.bear.y-88,seg(t,4.57,4.9),'#ff9ac0')+num(S.bear.x-10,S.bear.y-150,seg(t,4.6,5.5),'-165');if(t>4.57)S.bear.hp=1315;
  // 3. the moth flies over the graves and bites the nurse
  {const s=S.moth,q=seg(t,5.3,6.2),d=seg(t,6.35,6.55),r=seg(t,6.8,7.4),to=S.nurse;if(q>0){const X=to.x-120,Y=to.y-6;s.x=mix(s.x,X,io(q));s.y=mix(s.y,Y,io(q));s.h+=Math.sin(q*Math.PI)*74+34*q;s.lean+=16*Math.sin(q*Math.PI);if(d>0){s.x+=64*d*(1-r);s.h-=44*d*(1-r);s.lean=26*d*(1-r);s.jaw=1.2-.5*r;s.l=-50*d*(1-r);s.r=-60*d*(1-r)}}s.sx*=1+.05*Math.sin(t*26);s.flap=Math.sin(t*26)}
  hurt('nurse',6.52,1,.8);fx+=slash(S.nurse.x-10,S.nurse.y-90,seg(t,6.48,6.85),'#ffd9f4')+burst(S.nurse.x,S.nurse.y-80,seg(t,6.52,6.85),'#ffb0ea')+num(S.nurse.x+10,S.nurse.y-120,seg(t,6.54,7.4),'-105');if(t>6.52)S.nurse.hp=365;
  // 4. the bed leaps and lands on the toad
  {const s=S.mattress,w=seg(t,7.7,8.15),q=seg(t,8.15,8.75),e=seg(t,8.75,9.1);if(w>0){const u=out(w)*(q>0?0:1);s.sy*=1-.2*u;s.sx*=1+.14*u;s.jaw=mix(.6,1.15,w);s.shut=0;if(q>0){s.x=mix(s.x,S.toad.x-6,q);s.y=mix(s.y,S.toad.y+3,q);s.h=Math.sin(q*Math.PI)*210;s.lean=mix(-16,20,q);s.l=-46*(1-e);s.r=-46*(1-e);s.sy*=q<1?1.12:1-.26*(1-e)*Math.cos(e*9);s.sx*=q<1?.93:1+.2*(1-e)*Math.cos(e*9);if(q>=1){s.lean=0;s.jaw=mix(.4,.6+.35*Math.abs(Math.sin((t-9)*8))*(t<10?1:0),e)}}}
   if(t>8.72){S.toad.o=0;S.toad.gone=1}const g=seg(t,8.73,9.4);if(g>0&&g<1){shake=Math.max(shake,22*(1-g)**2);const k=out(g);fx=`<ellipse cx="${S.toad.x}" cy="${S.toad.y}" rx="${190*k}" ry="${74*k}" fill="none" stroke="#fff1c0" stroke-width="${16*(1-g)}"/>`+puff(S.toad.x,S.toad.y,g,12,170)+burst(S.toad.x,S.toad.y-60,seg(t,8.73,9.1),'#ffe45c',12,170)+fx}
   fx+=num(S.toad.x,S.toad.y-150,seg(t,8.76,9.9),'-460')+num(S.mattress.x,S.mattress.y-185,seg(t,9.9,10.9),'+400','#7dff8a')}
  // the bear steps back from the slam
  {const q=seg(t,8.7,9);if(q>0){S.bear.x-=26*out(q);if(q<1)S.bear.h+=Math.sin(q*Math.PI)*22}}
  const body=k=>{const s=S[k],c=cast[k];if(s.gone)return'';const z=c.z,w=k==='moth'?46:66;
   const bar=`<g transform="translate(${s.x-38} ${s.y+13})"><rect width="76" height="13" rx="6" fill="${K}"/><rect x="3" y="3" width="${70*cl(s.hp/c.hp)}" height="7" rx="3" fill="${c.d>0?'#3aa0ff':'#ff4a3a'}"/></g>`;
   return `<ellipse cx="${s.x}" cy="${s.y}" rx="${w*(1-Math.min(.5,s.h/420))}" ry="${17*(1-Math.min(.5,s.h/420))}" opacity=".45"/><g transform="translate(${s.x} ${s.y-s.h}) scale(${c.d} 1) rotate(${s.lean}) scale(${z*s.sx} ${z*s.sy}) translate(-160 -284)" ${s.hit?'filter="url(#white)"':''}>${draw(k,{l:s.l,r:s.r,shut:s.shut,jaw:s.jaw})}</g>${s.over||''}${bar}`};
  const list=[...things,...Object.keys(cast).map(k=>[S[k].y+(k==='mattress'&&t>8.1?30:0)+(k==='moth'&&t>5.3?20:0),()=>body(k)])].sort((a,b)=>a[0]-b[0]).map(e=>e[1](0)).join('');
  // the camera leans in for each blow
  const F=[[0,640,380,1],[2.2,640,380,1],[2.8,740,320,1.42],[4.9,740,320,1.42],[5.5,640,380,1.05],[6.4,960,400,1.4],[7.2,960,400,1.4],[7.8,680,340,1.12],[8.75,800,320,1.36],[10.2,800,320,1.36],[11.2,640,380,1]];let i=0;while(i<F.length-2&&t>F[i+1][0])i++;const q=io(seg(t,F[i][0],F[i+1][0])),cam=[1,2,3].map(n=>mix(F[i][n],F[i+1][n],q)),jx=Math.sin(t*97)*shake,jy=Math.cos(t*83)*shake;
  const lim=(v,half,size)=>cl(v,half,size-half),X=lim(cam[0],640/cam[2],1280),Y=lim(cam[1],360/cam[2],740);
  document.body.innerHTML=`<svg width="1280" height="720" viewBox="0 0 1280 720" stroke-linejoin="round" stroke-linecap="round"><defs><radialGradient id="fl" cx=".5" cy=".45" r=".75"><stop offset="0" stop-color="#7d8160"/><stop offset=".6" stop-color="#4c5341"/><stop offset="1" stop-color="#20251f"/></radialGradient><radialGradient id="vg" r=".75"><stop offset=".55" stop-color="#0b0812" stop-opacity="0"/><stop offset="1" stop-color="#0b0812" stop-opacity=".78"/></radialGradient><filter id="white"><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 .94 0 0 0 1 0"/></filter></defs><g transform="translate(${640+jx} ${360+jy}) scale(${cam[2]}) translate(${-X} ${-Y})">${ground}${list}${fx}</g><rect width="1280" height="720" fill="url(#vg)"/></svg>`;
 };
}
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1280,height:720}});p.on('pageerror',e=>console.log('ERR',e.message));
 await p.setContent('<style>body{margin:0;background:#000}</style>');
 await p.addScriptTag({content:'var module={},require=()=>({});'+fs.readFileSync(path.join(__dirname,'monsters.js'),'utf8')+';('+stage+')()'});
 if(only){for(const t of only){await p.evaluate(t=>frame(t),t);await p.screenshot({path:`${process.argv[3]}/f${String(t*100|0).padStart(4,'0')}.png`})}await b.close();return}
 const ff=spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-c:v','mjpeg','-r',FPS,'-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','20','-movflags','+faststart',path.join(__dirname,'battle-sample.mp4')],{stdio:['pipe','inherit','inherit']});
 for(let i=0;i<FPS*SEC;i++){await p.evaluate(t=>frame(t),i/FPS);if(!ff.stdin.write(await p.screenshot({type:'jpeg',quality:93})))await new Promise(r=>ff.stdin.once('drain',r))}
 ff.stdin.end();await new Promise(r=>ff.on('close',r));await b.close();console.log('ok')})()
