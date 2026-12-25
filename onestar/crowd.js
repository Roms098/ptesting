// Everyone and everything flat: heroes, goblins, trees, rocks, fires and grass, as pixel sprites standing in the world.
// Fighters are painted the first time a pose is seen, as one byte a pixel, and coloured by a row of the palette sheet.
(function () {
  'use strict';
  const T = THREE, S = Sprites, PPM = 69, FIG = 76, SIZE = 4096, { min, max, abs, sin, cos, ceil } = Math;
  const share = { time: { value: 0 }, tall: { value: 1 }, tint: { value: new T.Color(1, 1, 1) }, fogC: { value: new T.Color() }, fogR: { value: new T.Vector2(34, 150) }, lamp: { value: new T.Vector4() }, lampC: { value: new T.Color('#ff9a4a') } };
  const VERT = `attribute vec4 a,b,c,d;uniform float time;uniform float tall;varying vec2 uv0;varying vec4 k;varying float fog,lit;uniform vec4 lamp;
    // a: place and roll. b: box on the sheet. c: foot x and y, metres a pixel, flip. d: palette row, look, fade, sway.
    void main(){uv0=b.xy+vec2(uv.x,1.-uv.y)*b.zw;vec2 p=(vec2(uv.x*b.z,(1.-uv.y)*b.w)-c.xy)*vec2(1.,-1.)*c.z;p.x*=c.w;float s=sin(a.w),q=cos(a.w),h=d.w>9.?0.:min(.8,b.w*c.z*.4);p.y-=h;p=vec2(p.x*q-p.y*s,p.x*s+p.y*q);p.y+=h;
    p.x+=(d.w>9.?0.:d.w)*max(p.y,0.)*sin(time*1.7+a.x*.4+a.z*.23)*.22;vec3 R=vec3(viewMatrix[0][0],0.,viewMatrix[2][0]);R/=max(length(R),.001);vec3 F=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
    vec3 w=a.xyz+R*p.x+vec3(0.,p.y*tall,0.)+F*TOWARD;vec4 m=viewMatrix*vec4(w,1.);fog=-m.z;k=d;vec3 z=w-lamp.xyz;lit=lamp.w/(1.+dot(z,z)*.22);gl_Position=projectionMatrix*m;}`;
  const PICK = {
    index: 'uniform sampler2D map,pal;vec4 pick(vec2 p){float i=texture2D(map,(floor(p)+.5)/SIZE.).r*255.;if(i<.5)return vec4(0.);return vec4(texture2D(pal,vec2((i+.5)/256.,(k.x+.5)/64.)).rgb,1.);}',
    colour: 'uniform sampler2D map;vec4 pick(vec2 p){vec4 c=texture2D(map,(floor(p)+.5)/vec2(2048.,1024.));return vec4(c.rgb,step(.5,c.a));}'
  };
  const BAYER = 'float by(vec2 p){p=floor(mod(p,4.));vec2 q=floor(p*.5),r=mod(p,2.);float m=mod(r.x*2.+r.y*3.-r.x*r.y*4.+0.,4.),n=mod(q.x*2.+q.y*3.-q.x*q.y*4.,4.);return (m*4.+n+.5)/16.;}';
  // Shrunk sprites take four looks per pixel, so far figures stay solid instead of losing eyes and blades.
  const HEAD = 'varying vec2 uv0;varying vec4 k;varying float fog,lit;', TAKE = 'vec4 c;vec2 f=fwidth(uv0);if(max(f.x,f.y)>1.25){vec2 e=min(f,vec2(6.))*.25;vec4 s=vec4(0.);for(int i=0;i<4;i++){vec4 q=pick(uv0+e*vec2(i==0||i==3?-1.:1.,i<2?-1.:1.));s+=vec4(q.rgb*q.a,q.a);}if(s.a<1.9)discard;c=vec4(s.rgb/s.a,1.);}else{c=pick(uv0);if(c.a<.5)discard;}';
  const COLOUR = kind => HEAD + PICK[kind] + BAYER + 'uniform vec3 tint,fogC,lampC;uniform vec2 fogR;void main(){' + TAKE + 'if(k.z<.99&&by(gl_FragCoord.xy)>k.z)discard;vec3 o=c.rgb*tint+c.rgb*lampC*lit;if(k.y>4.5)o=vec3(1.,.93,.84);else if(k.y>3.5)o=vec3(.55,.8,1.);else if(k.y>2.5)o=c.rgb*1.25;else if(k.y>1.5)o*=vec3(.46,.42,.45);else if(k.y>.5)o=mix(vec3(1.),vec3(.1,.02,.04),step(dot(c.rgb,vec3(.33)),.2));if(k.y<2.5)o=mix(o,fogC,smoothstep(fogR.x,fogR.y,fog));gl_FragColor=vec4(o,1.);}';
  const DEPTH = kind => '#include <packing>\n' + HEAD + PICK[kind] + 'void main(){vec4 c=pick(uv0);if(c.a<.5||k.y>2.5||k.z<.6)discard;gl_FragColor=packDepthToRGBA(gl_FragCoord.z);}';
  // One draw call for a whole layer of sprites.
  class Layer {
    constructor(scene, kind, cap, maps, shadow = true) {
      const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3)); g.setAttribute('uv', new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); this.cap = cap; this.n = 0;
      for (const k of 'abcd') { this[k] = new Float32Array(cap * 4); g.setAttribute(k, this['A' + k] = new T.InstancedBufferAttribute(this[k], 4).setUsage(T.DynamicDrawUsage)); } g.instanceCount = 0; const u = { ...share, ...maps }, fix = s => s.replace(/SIZE/g, SIZE);
      const make = (frag, toward) => new T.ShaderMaterial({ uniforms: u, side: T.DoubleSide, vertexShader: VERT.replace('TOWARD', toward), fragmentShader: fix(frag) }); this.m = new T.Mesh(g, make(COLOUR(kind), '.35')); this.m.customDepthMaterial = make(DEPTH(kind), '0.').clone(); this.m.customDepthMaterial.uniforms = { ...u, tall: { value: 1 } }; this.m.castShadow = shadow; this.m.frustumCulled = false; scene.add(this.m);
    }
    add(x, y, z, roll, box, fx, fy, size, flip, row = 0, look = 0, fade = 1, sway = 0) { const i = this.n; if (i >= this.cap) return -1; const o = i * 4, { a, b, c, d } = this; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = roll; b[o] = box[0]; b[o + 1] = box[1]; b[o + 2] = box[2]; b[o + 3] = box[3]; c[o] = fx; c[o + 1] = fy; c[o + 2] = size; c[o + 3] = flip; d[o] = row; d[o + 1] = look; d[o + 2] = fade; d[o + 3] = sway; this.n++; return i; }
    piece(name, x, y, z, s, flip = 1, look = 0, fade = 1, sway = 0) { const p = ART.at[name]; return this.add(x, y, z, 0, p, p[4], p[5], s / PPM, flip, 0, look, fade, sway); }
    send() { this.m.geometry.instanceCount = this.n; this.m.visible = this.n > 0; for (const k of 'abcd') this['A' + k].needsUpdate = true; }
  }

  // ---- the sheet of painted poses ----
  let R, sheet, pal, folk, still, live, grass; const cells = new Map(), shelves = [], queue = [], rows = new Map(); let top = 0;
  let full = false, spare;
  function room(w, h) { h = ceil(h / 12) * 12; let s = shelves.find(s => s.h === h && s.x + w <= SIZE); if (!s) { if (top + h > SIZE) { full = true; return [0, 0]; } shelves.push(s = { y: top, h, x: 0 }); top += h; } const p = [s.x, s.y]; s.x += w; return p; }
  // Paints one pose, cuts away the empty edges and lays it on the sheet: box, then where the feet are.
  function cell(id, act, f, rear, k) {
    const key = id + act + f + (rear ? 'r' : ''); let c = cells.get(key); if (c) return c; if (full) return spare;
    const p = S.index(id, act, f, rear, k); let x0 = p.w, x1 = 0, y0 = p.h, y1 = 0; for (let y = 0, i = 0; y < p.h; y++) for (let x = 0; x < p.w; x++, i++) if (p.data[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1, d = new Uint8Array(w * h); for (let y = 0; y < h; y++) d.set(p.data.subarray((y0 + y) * p.w + x0, (y0 + y) * p.w + x0 + w), y * w);
    const [x, y] = room(w, h); if (full) return spare; const t = new T.DataTexture(d, w, h, T.RedFormat); t.needsUpdate = true; R.copyTextureToTexture(new T.Vector2(x, y), t, sheet); t.dispose(); c = [x, y, w, h, 80 * k - x0, S.ground * k - y0]; cells.set(key, c); spare = spare || c; return c;
  }
  const hex = c => { const o = {}; new T.Color(c).getHSL(o); return [o.h * 360, min(.8, o.s * 1.05), max(.17, o.l)]; };
  function row(key, swap) { if (rows.has(key)) return rows.get(key); if (rows.size > 63) { full = true; return 0; } const i = rows.size; rows.set(key, i); pal.image.data.set(S.colours(swap()), i * 1024); pal.needsUpdate = true; return i; }
  // Which painting, how large, and in whose colours.
  const KIT = { you: ['fodder'], blade: ['hood'], guard: ['guard'], bow: ['hat'], staff: ['witch'], sold: ['guard'], solb: ['hat'], gob: ['goblin'], arch: ['arch'], bomb: ['bomb'], brute: ['brute', 1.3], ogre: ['ogre', 2.4], cat: ['cat', 1.15], deer: ['deer', 1.05] }, TALL = { gob: 1.72, arch: 1.72, bomb: 1.78, brute: 2.5, ogre: 5, cat: 1.05, deer: 1.7 };
  const CLOTH = { blade: [{}, { wine: [214, .42, .26] }, { wine: [158, .34, .22] }], guard: [{}, { teal: [354, .5, .38] }, { teal: [226, .4, .4] }], bow: [{}, { duster: [212, .22, .28] }, { duster: [110, .22, .24] }], staff: [{}, { violet: [205, .5, .42], plum: [216, .42, .26] }, { violet: [350, .5, .4], plum: [340, .4, .24] }] }, HAIRS = { blade: 'white', guard: 'blond', bow: 'auburn', staff: 'white' };
  function wear(K, look) { const r = Sim.seeded(look | 0), skin = [...hex(Models.SKIN[r() * 4 | 0]), .6, .4], hair = hex(Models.HAIR[r() * 8 | 0]); return { skin, tan: skin, brown: skin, [HAIRS[K]]: hair, ...CLOTH[K][(look >>> 5) % 3] }; }
  function colour(e) { const K = e.kind; if (e.hero) return row('h' + e.hero.key, () => wear(K, e.hero.look)); if (K === 'sold') return row(K, () => ({ teal: [214, .4, .36], blond: 'steel', gold: 'steel', brown: 'skin' })); if (K === 'solb') return row(K, () => ({ duster: [214, .34, .3], green: [214, .3, .4], auburn: 'brown', red: [214, .4, .36] })); if (K === 'arch') return row(K, () => ({ gob: [62, .34, .38], rust: [36, .4, .4] })); if (K === 'bomb') return row(K, () => ({ gob: [28, .46, .42] })); if (K === 'brute') return row(K, () => ({ gob: [108, .24, .33] })); if (K === 'ogre') return row(K, () => ({ gob: [350, .1, .36], steel: [250, .16, .4], wine: [354, .62, .28] })); return row('plain', () => ({})); }

  function init(r, scene) {
    R = r; sheet = new T.DataTexture(new Uint8Array(SIZE * SIZE), SIZE, SIZE, T.RedFormat); sheet.needsUpdate = true; R.initTexture(sheet); pal = new T.DataTexture(new Uint8Array(256 * 64 * 4), 256, 64); pal.needsUpdate = true;
    const art = new T.Texture(); art.generateMipmaps = false; art.flipY = false; art.minFilter = art.magFilter = T.NearestFilter; const img = new Image(); img.onload = () => { art.image = img; art.needsUpdate = true; }; img.src = ART.world; const maps = { map: { value: art } };
    folk = new Layer(scene, 'index', 700, { map: { value: sheet }, pal: { value: pal } }); still = new Layer(scene, 'colour', 900, maps); live = new Layer(scene, 'colour', 60, maps, false); grass = new Layer(scene, 'colour', 2600, maps, false);
    // Your own poses first, a few each frame, so the first fight does not stutter.
    for (const id of ['fodder', 'goblin', 'hood', 'guard', 'hat', 'witch']) for (const rear of [false, true]) for (const act of id === 'fodder' ? ['run', 'hit', 'rise', 'idle', 'walk'] : ['run', 'hit', 'idle']) for (let f = 0; f < S.TIMES[act]; f++) queue.push([id, act, f, rear]);
  }
  // Between frames: start the sheet again if it ever fills, and paint a few poses ahead of need.
  function warm(n = 1) { if (full) { full = false; cells.clear(); rows.clear(); shelves.length = top = 0; spare = undefined; } while (n-- && queue.length) cell(...queue.shift(), 1); }

  // `yaw` is where the camera looks. Everyone faces left or right, towards you or away.
  function person(e, dt, y, yaw, clock) {
    const [id, k = 1] = KIT[e.kind], st = e.st, t = e.t || 0, dead = e.dieT; let turn = e.face, act = 'idle', f, lift = 0, roll = 0, look = e.flash > 0 ? 1 : 0;
    if (st === 'spin' && dead === undefined) turn -= t * 19; const fx = sin(turn), fz = cos(turn), sx = -fx * cos(yaw) + fz * sin(yaw), sy = fx * sin(yaw) + fz * cos(yaw); if (abs(sx) > .22 || e.flip === undefined || st === 'spin') e.flip = sx > 0 ? -1 : 1; if (e.K.beast) e.rear = false; else if (dead === undefined) e.rear = e.rear ? sy > .08 : sy > .34;
    const go = e.run || 0; e.trot = go > (e.trot ? 2.6 : 3.6); const gait = e.K.beast ? (e.trot ? min(2.6, go / 3) : min(1.6, go / .95)) : e.trot ? min(2.3, go / 2.7) : min(1.7, go / 1.5); e.ph = (e.ph || e.id * .37) + gait * dt / k ** .6; const play = (a, v) => { act = a; f = min(S.TIMES[a] - 1, max(0, v * S.TIMES[a] | 0)); };
    if (dead !== undefined) { const q = min(1, dead / .4); play('hurt', .3); roll = -1.5 * (1 - (1 - q) ** 2) * e.flip; lift = sin(q * Math.PI) * .7 * (e.fly || 0) + .1 * q; look = dead < .1 ? 1 : dead > .7 && !e.K.boss ? 2 : 0; if (dead > 38) lift -= (dead - 38) * .4; }
    if (dead !== undefined && e.K.beast) { play(dead < .16 ? 'hurt' : 'down', 0); roll = 0; lift = Math.max(0, .35 - dead) * (e.fly || 0) - (dead > 38 ? (dead - 38) * .4 : 0); }
    else if (dead !== undefined); else if (st === 'swing') { const q = min(1, t / e.T); play(e.combo === 1 ? 'rise' : 'hit', .3 + .7 * q); if (e.combo === 2) lift = sin(min(1, q * 2.2) * Math.PI) * .42; } else if (st === 'spin') play('hit', .62); else if (st === 'cast') play('hit', .35 + t * 1.6); else if (st === 'wind') { play('hit', (e.K.shoots ? .54 : .4) * min(1, t / e.K.wind)); if (e.kind === 'bomb' && sin(t * 60) > 0) look = 1; }
    else if (st === 'hit') play('hit', (e.K.shoots ? .57 : .42) + t * 2.5); else if (st === 'roar') { play('hurt', .5); lift = abs(sin(clock * 30)) * .05; } else if (st === 'throw') play('hit', t);
    else if (st === 'roll') { act = 'run'; f = 5; roll = min(1, t / .4) * 6.283 * e.flip; lift = sin(min(1, t / .4) * Math.PI) * .35; } else if (e.panic) play('run', clock * 1.8 % 1); else if (go > .5 || st === 'aim' || st === 'charge') play(e.trot || st === 'charge' ? 'run' : 'walk', st === 'aim' ? clock * 1.5 % 1 : e.ph % 1); else if ((e.ouch = max(0, (e.flash > 0 ? .24 : e.ouch || 0) - dt)) > 0) play('hurt', 1 - e.ouch / .24); else f = (clock * (k > 2 ? 4 : 6) + e.id | 0) % 6;
    const c = cell(id, act, f, !!e.rear && dead === undefined, k), row = colour(e); if (!c) return; folk.add(e.x, y + lift - .04, e.z, roll, c, c[4], c[5], 1 / FIG, e.flip, row, look, 1, dead === undefined ? 0 : 10);
    // Fast moves leave ghosts of themselves behind.
    if (e.kind === 'you' && !calm && dead === undefined) { if (st === 'roll' || st === 'spin' || st === 'swing' && t < .2) { if ((e.gap = (e.gap || 0) - dt) < 0) { e.gap = .035; ghosts.push([e.x, y + lift, e.z, roll, c, e.flip, 0, st === 'roll' ? 4 : 5]); } } for (let i = ghosts.length; i--;) { const g = ghosts[i]; g[6] += dt; if (g[6] > .16) { ghosts.splice(i, 1); continue; } folk.add(g[0], g[1], g[2] , g[3], g[4], g[4][4], g[4][5], 1 / FIG, g[5], 0, g[7], .55 * (1 - g[6] / .16)); } }
  }
  const ghosts = [], calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.Crowd = { wear, init, warm, person, share, KIT, TALL, get folk() { return folk; }, get still() { return still; }, get live() { return live; }, get grass() { return grass; } };
})();
