const P=require('/root/.claude/skills/codixel/core/pixel.js'),n=process.argv[2],s=P.load(n+'-soft.png'),W=195,H=Math.round(W*s.h/s.w);
const b=P.resize(s,W,H),q=P.cleanup(P.quantize(b,36).buf,{tol:14});P.save(q,n+'-face.png');console.log(n,W,H,P.colorCount(q).length)
