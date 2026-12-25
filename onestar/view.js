// Draws the world: ground that keeps its scars, crowds, smoke, light, camera.
(function () {
  'use strict';
  const T = THREE, S = Sim, { sin, cos, min, max, abs, hypot, random, PI } = Math, lerp = (a, b, k) => a + (b - a) * k;
  T.ColorManagement.enabled = false;
  let R, scene, cam, sun, world, W = 1, H = 1, clock = 0, shake = 0, flashT = 0; const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const view = { pixel: true, yaw: PI, zoom: 1, fx: 0, fz: 95, fy: 0 }, dead = [], labels = [], marks = [], chunks = [], fires = [], v3 = new T.Vector3();
  const time = { value: 0 }, focus = { value: new T.Vector3() };
  const ramp = (() => { const t = new T.DataTexture(new Uint8Array([105, 105, 105, 255, 105, 105, 105, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 4, 1); t.minFilter = t.magFilter = T.NearestFilter; t.needsUpdate = true; return t; })();
  const toon = () => new T.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  const FOG = new T.Color('#c58a63'), FOG_SNOW = new T.Color('#a9b4c6');

  // ---- painted atlases ----
  const paint = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); const t = new T.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; return t; };
  // Marks for the ground, 4 by 2, white so that each stamp brings its own colour.
  const stampTex = () => paint(1024, 512, g => {
    const rnd = S.seeded(3), cell = (i, f) => { g.save(); g.translate((i % 4) * 256 + 128, (i / 4 | 0) * 256 + 128); g.beginPath(); g.rect(-126, -126, 252, 252); g.clip(); f(); g.restore(); }, dot = (x, y, r, a) => { g.globalAlpha = a; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }; g.fillStyle = '#fff';
    const burst = (n, core, len) => { for (let i = 0; i < 130; i++) { const a = rnd() * 7, d = Math.sqrt(rnd()) * core; dot(cos(a) * d, sin(a) * d, 6 + rnd() * 14, .5); } for (let i = 0; i < n; i++) { const a = rnd() * 7, l = core + rnd() * len; for (let d = core * .7; d < l; d += 4) dot(cos(a) * d + rnd() * 4, sin(a) * d + rnd() * 4, max(1, 7 * (1 - d / (l + 8))) * (.6 + rnd() * .6), .85); } };
    cell(0, () => burst(26, 46, 74)); cell(1, () => burst(40, 34, 84));
    cell(2, () => { for (let i = 0; i < 90; i++) { const a = rnd() * 7, d = rnd() ** 1.6 * 110; dot(cos(a) * d, sin(a) * d * .8, 2 + rnd() * 13 * (1 - d / 130), .9); } });
    cell(3, () => { for (let i = 0; i < 26; i++) { const r = g.createRadialGradient(0, 0, 0, 0, 0, 40); r.addColorStop(0, 'rgba(255,255,255,.4)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); const a = rnd() * 7, d = rnd() * 74; g.translate(cos(a) * d, sin(a) * d); g.fillStyle = r; g.globalAlpha = 1; g.fillRect(-40, -40, 80, 80); g.restore(); } });
    cell(4, () => { dot(-30, 34, 20, .9); dot(-30, 4, 14, .9); dot(30, -24, 20, .9); dot(30, -54, 14, .9); });
    cell(5, () => { g.globalAlpha = 1; g.strokeStyle = '#fff'; g.lineCap = 'round'; for (let i = 0; i < 11; i++) { let a = i / 11 * 6.28 + rnd() * .4, x = 0, y = 0; for (let j = 0; j < 7; j++) { g.lineWidth = 9 - j * 1.2; g.beginPath(); g.moveTo(x, y); a += (rnd() - .5) * .9; x += cos(a) * 17; y += sin(a) * 17; g.lineTo(x, y); g.stroke(); } } });
    cell(6, () => { for (let i = 0; i < 240; i++) { const x = (rnd() - .5) * 236, y = (rnd() + rnd() - 1) * 52 + sin(x * .06) * 10; dot(x, y, 5 + rnd() * 11, .7); } });
    cell(7, () => { const r = g.createRadialGradient(0, 0, 0, 0, 0, 122); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.55, 'rgba(255,255,255,.65)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(-128, -128, 256, 256); });
  });
  const puffTex = () => paint(512, 512, g => {
    const rnd = S.seeded(8), at = i => [(i % 2) * 256 + 128, (i / 2 | 0) * 256 + 128], blob = (cx, cy, n, R0, r0, a, tone) => { for (let i = 0; i < n; i++) { const q = rnd() * 7, d = rnd() * R0, x = cx + cos(q) * d, y = cy + sin(q) * d, r = r0 * (.5 + rnd() * .7), l = tone ? 255 - ((y - cy) / R0 * .5 + .5) * 150 : 255, G = g.createRadialGradient(x - r * .2, y - r * .3, 0, x, y, r); G.addColorStop(0, `rgba(${l},${l},${l},${a})`); G.addColorStop(.6, `rgba(${l * .85},${l * .85},${l * .85},${a * .7})`); G.addColorStop(1, `rgba(${l * .7},${l * .7},${l * .7},0)`); g.fillStyle = G; g.fillRect(x - r, y - r, r * 2, r * 2); } };
    blob(...at(0), 46, 74, 46, .5, 1); blob(...at(1), 30, 60, 50, .55, 0);
    { const [x, y] = at(2), G = g.createRadialGradient(x, y, 0, x, y, 120); G.addColorStop(0, '#fff'); G.addColorStop(.18, 'rgba(255,255,255,.7)'); G.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = G; g.fillRect(x - 126, y - 126, 252, 252); }
    { const [x, y] = at(3), G = g.createLinearGradient(x, y - 110, x, y + 110); G.addColorStop(0, 'rgba(255,255,255,0)'); G.addColorStop(.8, '#fff'); G.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = G; g.beginPath(); g.ellipse(x, y, 22, 110, 0, 0, 7); g.fill(); }
  });

  // ---- scars: every mark is remembered, and those near you are printed on one sheet that follows you ----
  const SHEET = 104, scars = { list: [], base: [], queue: [], cx: 0, cz: 0 }, CAP = 512;
  function initScars() {
    const px = view.low ? 1536 : 2048; scars.rt = new T.WebGLRenderTarget(px, px, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter }); scars.rt.texture.anisotropy = 4;
    const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('a', scars.a = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)); g.setAttribute('b', scars.b = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4)); g.setAttribute('d', scars.d = new T.InstancedBufferAttribute(new Float32Array(CAP * 2), 2)); scars.g = g;
    const m = new T.ShaderMaterial({ uniforms: { map: { value: stampTex() }, c: { value: new T.Vector3(0, 0, SHEET / 2) } }, depthTest: false, depthWrite: false, side: T.DoubleSide, transparent: true, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 a,b;attribute vec2 d;uniform vec3 c;varying vec2 u;varying vec4 k;void main(){vec2 p=position.xy*a.z*vec2(d.y,1.);float s=sin(a.w),q=cos(a.w);p=vec2(p.x*q-p.y*s,p.x*s+p.y*q);u=vec2(mod(d.x,4.),1.-floor(d.x/4.))*vec2(.25,.5)+(position.xy*.49+.5)*vec2(.25,.5);k=b;gl_Position=vec4((a.xy+p-c.xy)/c.z,0.,1.);}',
      fragmentShader: 'uniform sampler2D map;varying vec2 u;varying vec4 k;void main(){gl_FragColor=vec4(k.rgb,k.a*texture2D(map,u).a);}' });
    scars.mesh = new T.Mesh(g, m); scars.mesh.frustumCulled = false; scars.scene = new T.Scene(); scars.scene.add(scars.mesh); scars.cam = new T.Camera(); scars.m = m;
  }
  const COL = {}; const rgb = c => COL[c] || (COL[c] = new T.Color(c));
  function scar(cell, x, z, size, col, a, rot = random() * 7, wide = 1, base) { const c = rgb(col), q = [x, z, size, rot, c.r, c.g, c.b, a, cell, wide]; if (base) scars.base.push(q); else { scars.list.push(q); if (scars.list.length > 7000) scars.list.splice(0, 1000); scars.queue.push(q); } }
  function print(list) { for (let o = 0; o < list.length; o += CAP) { const n = min(CAP, list.length - o); for (let i = 0; i < n; i++) { const q = list[o + i]; for (let j = 0; j < 4; j++) { scars.a.array[i * 4 + j] = q[j]; scars.b.array[i * 4 + j] = q[4 + j]; } scars.d.array[i * 2] = q[8]; scars.d.array[i * 2 + 1] = q[9]; } scars.a.needsUpdate = scars.b.needsUpdate = scars.d.needsUpdate = true; scars.g.instanceCount = n; R.setRenderTarget(scars.rt); R.autoClear = false; R.render(scars.scene, scars.cam); R.autoClear = true; R.setRenderTarget(null); } }
  function printScars(force) {
    const far = max(abs(view.fx - scars.cx), abs(view.fz - scars.cz)) > 14;
    if (far || force) { scars.cx = Math.round(view.fx); scars.cz = Math.round(view.fz); scars.m.uniforms.c.value.set(scars.cx, scars.cz, SHEET / 2); R.setRenderTarget(scars.rt); R.setClearColor(0, 0); R.clear(); R.setRenderTarget(null); const near = q => abs(q[0] - scars.cx) < SHEET / 2 + q[2] && abs(q[1] - scars.cz) < SHEET / 2 + q[2]; print(scars.base.filter(near)); print(scars.list.filter(near)); scars.queue.length = 0; ground.at.value.set(scars.cx, scars.cz); placeProps(); }
    else if (scars.queue.length) { print(scars.queue); scars.queue.length = 0; }
  }
  function baseScars() {
    const r = S.seeded(21), P = (...a) => scar(...a, true);
    for (const road of S.ROADS) for (let i = 1; i < road.length; i++) { const [ax, az] = road[i - 1], [bx, bz] = road[i], l = hypot(bx - ax, bz - az), an = Math.atan2(bz - az, bx - ax); for (let d = 0; d < l; d += 2.6) { const x = lerp(ax, bx, d / l), z = lerp(az, bz, d / l), sn = S.snowAt(x, z); P(6, x + r() - .5, z + r() - .5, 3.1, sn > .5 ? '#8b8a90' : '#7c6248', sn > .5 ? .5 : .6, an + (r() - .5) * .3, 1.1); } }
    const w = S.site('war'); for (let x = w.x - 52; x < w.x + 52; x += 1.3) { const z = S.trenchZ(x); P(6, x, z, 2.7, '#1b191d', .95, r() * .5 - .25, 1); P(1, x, z, 2.6 + r(), '#242126', .75); } // the trench
    for (const s of [-1, 1]) for (let d = 0; d < 26; d += 1.3) { P(6, w.x + s * (8 + d * .7), S.trenchZ(w.x) + d + 2, 2, '#1f1c20', .9, s > 0 ? .96 : 2.18); }
    for (let i = 0; i < 120; i++) { const a = r() * 7, d = r() * 48; P(r() * 2 | 0, w.x + cos(a) * d, w.z + sin(a) * d * .7, 1.6 + r() * 2.2, '#26222a', .85); } for (let i = 0; i < 60; i++) P(3, w.x + (r() - .5) * 90, w.z + (r() - .5) * 56, 6, '#77757e', .35);
    for (const s of S.SITES) if (s.camp) { for (let i = 0; i < 26; i++) { const a = r() * 7, d = r() * s.r; P(3, s.x + cos(a) * d, s.z + sin(a) * d, 5, '#3b2c22', .5); } for (let i = 0; i < 9; i++) P(2, s.x + (r() - .5) * s.r, s.z + (r() - .5) * s.r, 1.5, '#4a1512', .7); }
    for (let i = 0; i < 24; i++) P(3, (r() - .5) * 24, 95 + (r() - .5) * 24, 6, '#8a6d4d', .5); const g = S.site('gate'); for (let i = 0; i < 30; i++) P(3, g.x + (r() - .5) * 34, g.z + (r() - .5) * 34, 8, '#2c2838', .6); for (let i = 0; i < 10; i++) P(5, g.x + (r() - .5) * 26, g.z + (r() - .5) * 26, 4, '#15131c', .8);
    for (let i = 0; i < 90; i++) { const x = 74 + (r() - .5) * 74, z = 40 + (r() - .5) * 74; P(3, x, z, 7, '#231c1a', .55); }
  }

  // ---- ground and grass ----
  const ground = { at: { value: new T.Vector2() } };
  function buildGround() {
    const n = 200, size = 360, g = new T.PlaneGeometry(size, size, n, n).rotateX(-PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, S.height(p.getX(i), p.getZ(i))); g.computeVertexNormals();
    const sn = new Float32Array(p.count); for (let i = 0; i < p.count; i++) sn[i] = S.snowAt(p.getX(i), p.getZ(i)); g.setAttribute('snow', new T.BufferAttribute(sn, 1));
    const m = new T.MeshLambertMaterial({ color: '#fff' }); m.onBeforeCompile = s => { s.uniforms.scars = { value: scars.rt.texture }; s.uniforms.at = ground.at;
      s.vertexShader = 'attribute float snow;varying float vS;varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=snow;vW=position;');
      s.fragmentShader = 'uniform sampler2D scars;uniform vec2 at;varying float vS;varying vec3 vW;float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}\n' + s.fragmentShader.replace('#include <color_fragment>', `
        float a=ns(vW.xz*.09)*.6+ns(vW.xz*.37)*.4,b=ns(vW.xz*2.3),c=ns(vW.xz*7.);
        vec3 grass=mix(vec3(.66,.50,.28),vec3(.47,.42,.22),smoothstep(.35,.65,a));grass=mix(grass,vec3(.80,.58,.33),smoothstep(.6,.8,ns(vW.xz*.05+9.)))*(.86+.2*b+.1*c);
        vec3 snowc=mix(vec3(.80,.84,.93),vec3(.97,.97,1.),smoothstep(.3,.6,a))*(.95+.05*c);
        float e=smoothstep(.35,.62,vS+(b-.5)*.3);vec3 g=mix(grass,snowc,e);
        g=mix(g,vec3(.34,.33,.38),smoothstep(3.5,8.,vW.y-3.)*(1.-e*.6));
        vec2 u=(vW.xz-at)/${SHEET.toFixed(1)}+.5;vec4 q=texture2D(scars,u)*step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);
        q*=smoothstep(.0,.04,min(min(u.x,1.-u.x),min(u.y,1.-u.y)));
        diffuseColor.rgb=g*(1.-q.a)+q.rgb*(.8+.4*c);`); };
    const mesh = new T.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh);
  }
  let grass; const GN = () => view.low ? 5200 : 9500, GR = 30;
  function buildGrass() {
    const b = [], n = []; for (const [x, z, h, l] of [[-.1, 0, .55, -.14], [.05, .06, .75, .05], [.13, -.04, .48, .2]]) b.push(x - .035, 0, z, x + .035, 0, z, x + l, h, z + .05); for (let i = 0; i < 9; i++) n.push(0, 1, 0);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(b, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3));
    const m = new T.MeshLambertMaterial({ side: T.DoubleSide }); m.onBeforeCompile = s => { s.uniforms.time = time; s.vertexShader = 'uniform float time;varying float vH;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvH=position.y;vec2 w=instanceMatrix[3].xz;transformed.xz+=position.y*vec2(sin(time*1.6+w.x*.35+w.y*.2),cos(time*1.2+w.x*.2))*.16;'); s.fragmentShader = 'varying float vH;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.75+vH*.8;').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);'); };
    grass = new T.InstancedMesh(g, m, GN()); grass.frustumCulled = false; grass.receiveShadow = true; grass.pos = new Float32Array(GN() * 2); const c = new T.Color(); for (let i = 0; i < GN(); i++) { grass.pos[i * 2] = random() * GR * 2; grass.pos[i * 2 + 1] = random() * GR * 2; grass.setColorAt(i, c.setHSL(.105 + random() * .045, .46, .36 + random() * .14)); } grass.last = new Float32Array(GN() * 2).fill(1e9); scene.add(grass);
  }
  const mat = new T.Matrix4(), mat2 = new T.Matrix4(), qt = new T.Quaternion(), eu = new T.Euler(), sc = new T.Vector3(), ZERO = new T.Matrix4().makeScale(0, 0, 0);
  function placeGrass() {
    const d = GR * 2; let dirty = false; for (let i = 0; i < GN(); i++) { const x = view.fx - GR + (((grass.pos[i * 2] - view.fx) % d) + d) % d, z = view.fz - GR + (((grass.pos[i * 2 + 1] - view.fz) % d) + d) % d; if (x === grass.last[i * 2] && z === grass.last[i * 2 + 1]) continue; if (abs(x - grass.last[i * 2]) < .01 && abs(z - grass.last[i * 2 + 1]) < .01) continue; grass.last[i * 2] = x; grass.last[i * 2 + 1] = z; dirty = true;
      const sn = S.snowAt(x, z), bare = S.SITES.some(s => hypot(x - s.x, z - s.z) < s.r * (s.id === 'war' ? 1 : .8)) || abs(x) > 170 || abs(z) > 170; if (bare || sn > .45 || (i % 3 && S.roadAt(x, z) < 2.6)) { grass.setMatrixAt(i, ZERO); continue; } const k = (.75 + (i % 7) * .12) * (1 - sn); mat.compose(v3.set(x, S.height(x, z) - .02, z), qt.setFromEuler(eu.set(0, i, 0)), sc.set(k * 1.2, k, k * 1.2)); grass.setMatrixAt(i, mat); }
    if (dirty) grass.instanceMatrix.needsUpdate = true;
  }

  // ---- crowds: one instanced mesh per body part per look ----
  const looks = {}; let bodyMat; const PARTS = Object.keys(Models.JOINT);
  function look(key, make, cap) { if (looks[key]) return looks[key]; const parts = make(), L = { n: 0, cap, m: {} }; for (const k in parts) { const m = new T.InstancedMesh(parts[k], bodyMat, cap); m.frustumCulled = false; m.castShadow = true; m.count = 0; m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.setColorAt(0, new T.Color(1, 1, 1)); scene.add(m); L.m[k] = m; } return looks[key] = L; }
  function lookOf(e) { const k = e.kind; if (e.hero) return look('h' + e.hero.key, () => Models.human(k, e.hero.look, e.stars), 2); if (k === 'you') return look('you' + (e.stars > 2 ? 3 : 1), () => Models.human('you', 1, e.stars), 2); if (k === 'sold' || k === 'solb') return look(k, () => Models.human(k, 5, 1), 90); if (k === 'cata') return look(k, () => ({ body: Models.cata(), armR: Models.cataArm() }), 6); if (k === 'totem') return look(k, () => ({ body: Models.totem() }), 6); return look(k, () => Models.goblin(k), { ogre: 2, brute: 40, gob: 240 }[k] || 100); }
  const SIZE = { gob: .84, arch: .8, bomb: .82, brute: 1.5, ogre: 3.3 }, rot = {}; for (const k of PARTS) rot[k] = [0, 0, 0];
  const white = new T.Color(1, 1, 1), hot = new T.Color(3.4, 3.1, 2.8), burnt = new T.Color(.42, .4, .4), ghost = new T.Color(1.15, 1.15, 1.3), root = new T.Matrix4();
  function pose(e, dt) {
    const L = lookOf(e), i = L.n; if (i >= L.cap) return; L.n++; const K = e.kind, still = e.K.still, y = S.height(e.x, e.z), s = SIZE[K] || 1, r = rot; e.y = y; for (const k of PARTS) r[k][0] = r[k][1] = r[k][2] = 0;
    let lift = 0, pitch = 0, roll = 0, yaw = e.face, spinY = 0, col = e.flash > 0 ? hot : white; const run = min(1, (e.run || 0) / 4), dieT = e.dieT;
    e.ph = (e.ph || e.id) + (e.run || 0) * dt * 1.9 / Math.sqrt(s); const sw = sin(e.ph), t = e.t || 0;
    if (dieT !== undefined) { const k = min(1, dieT / .45); pitch = -1.5 * (1 - (1 - k) ** 2); lift = sin(k * PI) * .5 * (e.fly || 0) + .13 * k * s; r.armL[0] = -2 * k; r.armR[0] = -2.3 * k; r.armL[2] = -.6 * k; r.legL[0] = -.4 * k; r.legR[0] = .3 * k; if (dieT > .6) col = e.K.boss ? white : burnt; else col = dieT < .1 ? hot : white; if (dieT > 38) lift -= (dieT - 38) * .3; }
    else if (!still) {
      r.legL[0] = sw * .95 * run; r.legR[0] = -sw * .95 * run; r.armL[0] = -sw * .75 * run; r.armR[0] = sw * .55 * run - .25; lift = abs(cos(e.ph)) * .07 * run; r.body[0] = .16 * run; r.cape[0] = .15 + run * .85 + sin(clock * 9 + e.id) * .09 * run; const br = sin(clock * 2 + e.id) * .03; r.body[0] += br; r.head[0] = -r.body[0]; r.head[1] = sin(clock * .7 + e.id * 3) * .25 * (1 - run);
      if (K === 'guard' || K === 'sold') r.armL[0] = -.9; if (e.panic) { r.armL[0] = r.armR[0] = -2.7 + sin(clock * 18) * .3; r.head[0] = -.3; }
      const st = e.st, fast = K === 'you';
      if (fast && st === 'swing') { const k = min(1, t / (e.T * .55)), q = 1 - (1 - k) ** 3, c = e.combo; if (c === 2) { r.armR[0] = lerp(-3, .3, q); r.armL[0] = lerp(-2.7, 0, q); r.body[0] = lerp(-.25, .5, q); lift += sin(k * PI) * .35; } else { const d = c ? -1 : 1; r.armR[0] = -1.45; r.armR[1] = lerp(1.7, -1.6, q) * d; spinY = lerp(.9, -.7, q) * d; r.body[0] = .2; r.legL[0] = -.5; r.legR[0] = .6; } }
      else if (st === 'spin') { spinY = -t * 19; r.armR[0] = -1.5; r.armL[0] = -1.5; r.armR[2] = 1.2; r.armL[2] = -1.2; r.body[0] = .2; }
      else if (st === 'roll') { const k = min(1, t / .4); pitch = k * 6.283; lift += sin(k * PI) * .25 - .2; r.legL[0] = r.legR[0] = -1.4; r.armL[0] = r.armR[0] = -1.2; }
      else if (st === 'cast') { r.armR[0] = lerp(-2.8, -1.3, min(1, t / .2)); r.armL[0] = -1; }
      else if (st === 'wind') { const k = min(1, t / e.K.wind); if (e.K.shoots && K !== 'staff') { r.armL[0] = -1.5; r.armR[0] = -1.5; r.armR[1] = -.5 * k; r.body[1] = .35; } else { r.armR[0] = lerp(-.4, K === 'guard' || K === 'sold' ? -.9 : -2.9, k); if (e.K.heavy) r.armL[0] = lerp(-.4, -2.6, k); r.body[0] = -.22 * k; spinY = .4 * k; } if (K === 'bomb') col = sin(t * 60) > 0 ? hot : white; }
      else if (st === 'hit') { const k = min(1, t / .12); if (K === 'guard' || K === 'sold') r.armR[0] = -1.6; else r.armR[0] = lerp(-2.9, -.2, k); if (e.K.heavy) r.armL[0] = lerp(-2.6, -.2, k); r.body[0] = lerp(-.2, .55, k); spinY = -.35 * k; }
      else if (st === 'roar') { r.armL[0] = r.armR[0] = -1; r.armL[2] = -1.3; r.armR[2] = 1.3; r.head[0] = -.7; r.body[0] = -.25 + sin(clock * 40) * .03; }
      else if (st === 'aim') { r.body[0] = .5; r.armL[0] = .7; r.armR[0] = .7; r.legL[0] = sin(clock * 22) * .5; } else if (st === 'charge') { r.body[0] = .65; } else if (st === 'throw') { r.armR[0] = lerp(-3, -.4, min(1, max(0, t - .5) * 5)); }
      lift -= max(abs(r.legL[0]), abs(r.legR[0])) * .06 * run;
    } else if (K === 'cata') { r.armR[0] = e.st === 'throw' ? (t < .18 ? lerp(-1.1, .7, t / .18) : lerp(.7, -1.1, min(1, (t - .18) / .8))) : -1.1; }
    if (e.K.still) spinY = 0; if (e.stars > 4 && dieT === undefined && col === white) col = ghost;
    root.compose(v3.set(e.x, y + lift * s, e.z), qt.setFromEuler(eu.set(0, yaw, 0)), sc.set(s, s, s)); if (pitch) { mat.makeTranslation(0, e.st === 'roll' ? .8 : 0, 0); root.multiply(mat); root.multiply(mat.makeRotationX(pitch)); if (e.st === 'roll' && dieT === undefined) root.multiply(mat.makeTranslation(0, -.8, 0)); }
    if (K === 'cata' || K === 'totem') { L.m.body.setMatrixAt(i, root); L.m.body.setColorAt(i, col); if (L.m.armR) { mat.makeTranslation(0, 1.8, .4).multiply(mat2.makeRotationX(r.armR[0])); L.m.armR.setMatrixAt(i, mat2.multiplyMatrices(root, mat)); L.m.armR.setColorAt(i, col); } return; }
    const J = Models.JOINT, bx = r.body[0], by = r.body[1] + spinY, upper = up; upper.copy(root).multiply(mat.makeTranslation(0, .86, 0)).multiply(mat2.makeRotationFromEuler(eu.set(bx, by, 0))).multiply(mat.makeTranslation(0, -.86, 0));
    for (const k in L.m) { const j = J[k], leg = k === 'legL' || k === 'legR', q = r[k], m = L.m[k]; if (k === 'body') mat.makeTranslation(j[0], j[1], j[2]); else { mat.makeRotationFromEuler(eu.set(q[0], q[1], q[2], 'YXZ')); eu.order = 'XYZ'; mat.setPosition(j[0], j[1], j[2]); } m.setMatrixAt(i, mat2.multiplyMatrices(leg ? root : upper, mat)); m.setColorAt(i, col); }
  }
  const up = new T.Matrix4();
  function crowds(dt) {
    for (const k in looks) looks[k].n = 0; for (const e of world.ents) if (e.alive && abs(e.x - view.fx) < 62 && abs(e.z - view.fz) < 62) pose(e, dt);
    for (const e of dead) { e.dieT += dt; const k = Math.exp(-3 * dt); e.x += e.dx * dt; e.z += e.dz * dt; e.dx *= k; e.dz *= k; if (abs(e.x - view.fx) < 50 && abs(e.z - view.fz) < 50) pose(e, dt); } for (let i = dead.length; i--;) if (dead[i].dieT > 41 || dead.length > 110 && i < dead.length - 110) dead.splice(i, 1);
    for (const k in looks) for (const p in looks[k].m) { const m = looks[k].m[p]; m.count = looks[k].n; m.visible = m.count > 0; if (m.count) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true; } }
  }

  // ---- props ----
  const props = {}, PCAP = { pine: 420, dead: 260, rock: 90 };
  function buildProps() { for (const k in Models.PROP) { const m = new T.InstancedMesh(Models.PROP[k](), bodyMat, PCAP[k] || 70); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; m.count = 0; m.setColorAt(0, white); scene.add(m); props[k] = m; } }
  const snowTint = new T.Color(1.35, 1.42, 1.5);
  function placeProps() {
    if (!world) return; for (const k in props) props[k].count = 0; for (const p of world.props) p.slot = null; const far = 96, L = world.props.filter(p => abs(p.x - scars.cx) < far && abs(p.z - scars.cz) < far);
    for (const p of L) { let k = p.k; if (!p.alive) { if (k === 'house' || k === 'hut' || k === 'wreck') k = 'rubble'; else continue; } const m = props[k]; if (m.count >= m.instanceMatrix.count) continue; const s = k === 'pillar' ? p.s : k === 'rubble' && p.k === 'hut' ? .7 : p.s; mat.compose(v3.set(p.x, S.height(p.x, p.z) - .08, p.z), qt.setFromEuler(eu.set(0, p.rot, 0)), sc.set(s, s * (p.alive && p.cut || 1), s)); m.setMatrixAt(m.count, mat); p.slot = p.alive ? [m, m.count, s] : null; m.setColorAt(m.count, p.open ? burnt : S.snowAt(p.x, p.z) > .5 && (k === 'pine' || k === 'rock' || k === 'house' || k === 'rubble') ? snowTint : white); m.count++; }
    for (const k in props) { props[k].instanceMatrix.needsUpdate = true; if (props[k].instanceColor) props[k].instanceColor.needsUpdate = true; props[k].visible = props[k].count > 0; }
  }

  // Anything tall between the camera and you sinks out of the way.
  const TALL = { house: 1, hut: 1, tent: 1, pine: 1, wreck: 1, pillar: 1, dead: 1 };
  function clearView(dt) {
    const u = world.you, cx = cam.position.x, cz = cam.position.z, dx = u.x - cx, dz = u.z - cz, l = hypot(dx, dz) || 1;
    for (const p of world.props) { if (!p.slot || !TALL[p.k] || abs(p.x - u.x) > 40 || abs(p.z - u.z) > 40) continue; const t = ((p.x - cx) * dx + (p.z - cz) * dz) / l, off = abs((p.x - cx) * dz - (p.z - cz) * dx) / l, want = t > -3 && t < l - .4 && off < p.r + 1.6 ? .16 : 1; p.cut = p.cut === undefined ? 1 : p.cut; if (abs(p.cut - want) < .01) continue; p.cut = lerp(p.cut, want, 1 - Math.exp(-9 * dt)); if (abs(p.cut - want) < .012) p.cut = want; const [m, i, s] = p.slot; mat.compose(v3.set(p.x, S.height(p.x, p.z) - .08, p.z), qt.setFromEuler(eu.set(0, p.rot, 0)), sc.set(s, s * p.cut, s)); m.setMatrixAt(i, mat); m.instanceMatrix.needsUpdate = true; }
  }

  // ---- smoke, fire, sparks ----
  const PMAX = 1300, bits = []; let puffs;
  function initPuffs() {
    const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('a', puffsA = new T.InstancedBufferAttribute(new Float32Array(PMAX * 4), 4)); g.setAttribute('b', puffsB = new T.InstancedBufferAttribute(new Float32Array(PMAX * 4), 4)); g.setAttribute('d', puffsD = new T.InstancedBufferAttribute(new Float32Array(PMAX * 4), 4)); for (const q of [puffsA, puffsB, puffsD]) q.setUsage(T.DynamicDrawUsage);
    puffs = new T.Mesh(g, new T.ShaderMaterial({ uniforms: { map: { value: puffTex() } }, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 a,b,d;varying vec2 u;varying vec4 k;varying float g;void main(){vec4 p=modelViewMatrix*vec4(a.xyz,1.);float s=sin(d.x),q=cos(d.x);vec2 o=position.xy*a.w*vec2(1.,d.w);p.xy+=vec2(o.x*q-o.y*s,o.x*s+o.y*q);p.z+=a.w*.6;u=vec2(mod(d.y,2.),1.-floor(d.y/2.))*.5+(position.xy*.49+.5)*.5;k=b;g=d.z;gl_Position=projectionMatrix*p;}',
      fragmentShader: 'uniform sampler2D map;varying vec2 u;varying vec4 k;varying float g;void main(){vec4 t=texture2D(map,u);float a=t.a*k.a;if(a<.004)discard;gl_FragColor=vec4(k.rgb*mix(t.rgb,vec3(1.),g)*a,a*(1.-g));}' })); puffs.frustumCulled = false; puffs.renderOrder = 5; scene.add(puffs);
  }
  let puffsA, puffsB, puffsD;
  // p: x y z vx vy vz, life, size from-to, colour from-to, alpha, cell, glow
  function puff(o) { if (bits.length >= PMAX) return; o.t = 0; o.r = random() * 7; o.w = (random() - .5) * 1.2; o.c0 = rgb(o.c0); o.c1 = rgb(o.c1 || '#' + o.c0.getHexString()); bits.push(o); }
  const smoke = (x, y, z, s, dark = 1, up = 1.6, life = 3) => puff({ x, y, z, vx: .9 + random() * .5, vy: up * (.7 + random() * .5), vz: (random() - .5) * .5, life: life * (.7 + random() * .6), s0: s * .5, s1: s * 2.1, c0: dark ? '#2a2526' : '#9a918b', c1: dark ? '#6b6362' : '#c9c2bb', a: dark ? .7 : .4, cell: 0, glow: 0 });
  const flame = (x, y, z, s) => puff({ x, y, z, vx: .3, vy: 2 + random() * 1.6, vz: 0, life: .5 + random() * .35, s0: s, s1: s * .25, c0: '#ffb347', c1: '#c22a10', a: .85, cell: 1, glow: .8 });
  const spark = (x, y, z, v, c = '#ffd27a', n = 1) => { for (let i = 0; i < n; i++) { const a = random() * 7, u = v * (.3 + random()); puff({ x, y, z, vx: cos(a) * u, vy: random() * v * .9, vz: sin(a) * u, life: .25 + random() * .45, s0: .09, s1: .02, c0: c, c1: '#ff5a1e', a: 1, cell: 2, glow: 1, g: 14 }); } };
  const glow = (x, y, z, s, c, life = .16) => puff({ x, y, z, vx: 0, vy: 0, vz: 0, life, s0: s, s1: s * .7, c0: c, a: .9, cell: 2, glow: 1 });
  const dust = (x, z, r, n, c) => { const y = S.height(x, z); for (let i = 0; i < n; i++) { const a = random() * 7, u = r * (1 + random()); puff({ x: x + cos(a) * r * .3, y: y + .3, z: z + sin(a) * r * .3, vx: cos(a) * u, vy: .5 + random(), vz: sin(a) * u, life: .5 + random() * .6, s0: r * .25, s1: r * .6, c0: c || (S.snowAt(x, z) > .5 ? '#e4e7ee' : '#a08560'), a: .5, cell: 0, glow: 0, g: -.2, drag: 3 }); } };
  function drawPuffs(dt) {
    let n = 0; const cx = cam.position.x, cy = cam.position.y, cz = cam.position.z; for (let i = bits.length; i--;) { const b = bits[i]; b.t += dt; if (b.t >= b.life) { bits[i] = bits[bits.length - 1]; bits.pop(); continue; } if (b.g) b.vy -= b.g * dt; if (b.drag) { const k = Math.exp(-b.drag * dt); b.vx *= k; b.vz *= k; } b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.r += b.w * dt; b.q = (b.x - cx) ** 2 + (b.y - cy) ** 2 + (b.z - cz) ** 2; }
    bits.sort((a, b) => b.q - a.q); for (const b of bits) { const k = b.t / b.life, a = b.a * (b.cell === 0 ? min(1, k * 7) : 1) * (1 - k) ** (b.cell === 0 ? .9 : .6), i = n * 4; puffsA.array[i] = b.x; puffsA.array[i + 1] = b.y; puffsA.array[i + 2] = b.z; puffsA.array[i + 3] = lerp(b.s0, b.s1, 1 - (1 - k) ** 2); puffsB.array[i] = lerp(b.c0.r, b.c1.r, k); puffsB.array[i + 1] = lerp(b.c0.g, b.c1.g, k); puffsB.array[i + 2] = lerp(b.c0.b, b.c1.b, k); puffsB.array[i + 3] = a; puffsD.array[i] = b.r; puffsD.array[i + 1] = b.cell; puffsD.array[i + 2] = b.glow; puffsD.array[i + 3] = 1; n++; }
    puffs.geometry.instanceCount = n; puffsA.needsUpdate = puffsB.needsUpdate = puffsD.needsUpdate = true;
  }

  // ---- flying lumps, arrows, slashes, warnings ----
  let lumps, arrows, rocks, slashes = [], rings = [], lights = []; const LN = 260;
  function initBits() {
    lumps = new T.InstancedMesh(new T.IcosahedronGeometry(.5, 0), new T.MeshToonMaterial({ gradientMap: ramp }), LN); lumps.frustumCulled = false; lumps.castShadow = true; lumps.setColorAt(0, white); scene.add(lumps);
    arrows = new T.InstancedMesh(new T.BoxGeometry(.05, .05, 1.1), new T.MeshBasicMaterial({ color: '#2a1d14' }), 220); arrows.frustumCulled = false; scene.add(arrows); arrows.stuck = [];
    rocks = new T.InstancedMesh(new T.IcosahedronGeometry(.6, 0), new T.MeshToonMaterial({ color: '#6b6560', gradientMap: ramp }), 40); rocks.frustumCulled = false; rocks.castShadow = true; scene.add(rocks);
    const g = new T.RingGeometry(.55, 1, 30, 1, 0, 2.5).rotateX(-PI / 2), full = new T.RingGeometry(.62, 1, 40, 1).rotateX(-PI / 2), fade = g => { const p = g.attributes.position, c = new Float32Array(p.count * 4); for (let i = 0; i < p.count; i++) { const r = hypot(p.getX(i), p.getZ(i)), a = Math.atan2(-p.getZ(i), p.getX(i)); c.set([1, 1, 1, r > .8 ? 1 : 0], i * 4); if (g.arc) c[i * 4 + 3] *= S.clamp(a / 2.5, 0, 1); } g.setAttribute('color', new T.BufferAttribute(c, 4)); return g; }; g.arc = 1; fade(g); fade(full);
    for (let i = 0; i < 14; i++) { const m = new T.Mesh(i < 8 ? g : full, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, fog: false })); m.visible = false; m.renderOrder = 6; scene.add(m); slashes.push({ m, t: 9, life: 1, arc: i < 8 }); }
    for (let i = 0; i < 26; i++) { const m = new T.Mesh(new T.CircleGeometry(1, 36).rotateX(-PI / 2), new T.ShaderMaterial({ uniforms: { k: { value: 0 } }, transparent: true, depthWrite: false, depthTest: false, vertexShader: 'varying vec2 u;void main(){u=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;uniform float k;void main(){float r=length(u),e=smoothstep(.93,.97,r);float f=step(r,k);gl_FragColor=vec4(1.,.16,.08,e*.95+f*.33+.1);}' })); m.visible = false; m.renderOrder = 2; scene.add(m); rings.push({ m, t: 1, T: 1 }); }
    for (let i = 0; i < 3; i++) { const l = new T.PointLight('#ff9a4a', 0, 26, 1.4); scene.add(l); lights.push({ l, t: 9, life: 1, p: 0 }); }
  }
  function flashLight(x, y, z, p, life, c = '#ff9a4a') { const L = lights.slice(1).sort((a, b) => b.t / b.life - a.t / a.life)[0]; L.l.position.set(x, y + 2, z); L.l.color.set(c); L.t = 0; L.life = life; L.p = p; }
  function slash(e, n, c, size = 2.5) { const s = slashes.filter(s => s.arc).sort((a, b) => b.t - a.t)[0]; s.t = 0; s.life = .2; s.e = e; s.n = n; s.size = size; s.m.material.color.set(c); }
  function ring(x, z, r, c, life = .4) { const s = slashes.filter(s => !s.arc).sort((a, b) => b.t - a.t)[0]; s.t = 0; s.life = life; s.x = x; s.z = z; s.size = r; s.m.material.color.set(c); }
  function throwLumps(x, z, n, v, c) { const y = S.height(x, z); for (let i = 0; i < n; i++) { const a = random() * 7, u = v * (.3 + random() * .8); chunks.push({ x, y: y + .5, z, vx: cos(a) * u, vy: v * (.5 + random() * .8), vz: sin(a) * u, s: .1 + random() * .28, c: rgb(c[random() * c.length | 0]), r: random() * 7, t: 0 }); } if (chunks.length > LN) chunks.splice(0, chunks.length - LN); }
  function drawBits(dt) {
    let n = 0; for (let i = chunks.length; i--;) { const c = chunks[i]; c.t += dt; if (!c.rest) { c.vy -= 20 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt; c.r += dt * 9; const g = S.height(c.x, c.z) + c.s * .3; if (c.y < g) { c.y = g; if (c.vy < -4) { c.vy *= -.35; c.vx *= .5; c.vz *= .5; } else c.rest = 1; } } if (c.t > 14) { chunks.splice(i, 1); continue; } const s = c.s * min(1, (14 - c.t)); mat.compose(v3.set(c.x, c.y, c.z), qt.setFromEuler(eu.set(c.r, c.r * .7, 0)), sc.set(s, s, s * 1.4)); lumps.setMatrixAt(n, mat); lumps.setColorAt(n++, c.c); } lumps.count = n; lumps.instanceMatrix.needsUpdate = true; lumps.instanceColor.needsUpdate = true;
    n = 0; const arrow = (x, y, z, yaw, p) => { if (n >= 220) return; mat.compose(v3.set(x, y, z), qt.setFromEuler(eu.set(p, yaw, 0, 'YXZ')), sc.set(1, 1, 1)); eu.order = 'XYZ'; arrows.setMatrixAt(n++, mat); };
    for (const s of world.shots) if (s.k === 'arrow') arrow(s.x, S.height(s.x, s.z) + 1.15, s.z, Math.atan2(s.vx, s.vz), 0); else { const y = S.height(s.x, s.z) + .9; for (let i = -2; i < 3; i++) puff({ x: s.x + s.vz / 20 * i * .5 - s.vx / 20 * abs(i) * .35, y, z: s.z - s.vx / 20 * i * .5 - s.vz / 20 * abs(i) * .35, vx: 0, vy: 0, vz: 0, life: .22, s0: .7, s1: .15, c0: '#9fe8ff', c1: '#2f6bff', a: .8, cell: 2, glow: 1 }); }
    let k = 0; for (const l of world.lobs) { const q = l.t / l.T, x = lerp(l.x0, l.x1, q), z = lerp(l.z0, l.z1, q), y = lerp(S.height(l.x0, l.z0) + 2, S.height(l.x1, l.z1), q) + sin(q * PI) * (l.kind === 'rock' ? 13 : l.kind === 'arrow' ? 9 : 2.5); if (l.kind === 'arrow') arrow(x, y, z, Math.atan2(l.x1 - l.x0, l.z1 - l.z0), lerp(-1.1, 1.2, q)); else if (l.kind === 'fire') { flame(x, y, z, .6); glow(x, y, z, .9, '#ff9a3a', .07); } else if (k < 40) { mat.compose(v3.set(x, y, z), qt.setFromEuler(eu.set(l.t * 5, l.t * 3, 0)), sc.set(1, 1, 1)); rocks.setMatrixAt(k++, mat); if (random() < .5) smoke(x, y, z, .3, 1, .2, .8); } }
    rocks.count = k; rocks.instanceMatrix.needsUpdate = true; const st = arrows.stuck; if (st.length > 90) st.splice(0, st.length - 90); for (const s of st) arrow(s.x, S.height(s.x, s.z) + .3, s.z, s.a, 1.1); arrows.count = n; arrows.instanceMatrix.needsUpdate = true;
    for (const s of slashes) { s.t += dt; const q = s.t / s.life, m = s.m; m.visible = q < 1; if (q >= 1) continue; m.material.opacity = (1 - q) * (s.arc ? 1 : .55); if (s.arc) { const e = s.e, d = s.n === 1 ? -1 : 1; m.position.set(e.x + sin(e.face) * .2, (e.y || 0) + 1.05, e.z + cos(e.face) * .2); m.rotation.set(0, e.face - 1.25 - .5 * PI + PI * .5 + (d > 0 ? (.7 - q * 1.2) : 0), s.n === 2 ? .7 : d * .16, 'YXZ'); m.scale.set(s.size * (.9 + q * .25), d, s.size * (.9 + q * .25)); } else { const r = s.size * (.25 + .9 * (1 - (1 - q) ** 3)); m.position.set(s.x, S.height(s.x, s.z) + .25, s.z); m.scale.set(r, 1, r); } }
    for (const g of rings) { g.t += dt; const q = g.t / g.T; g.m.visible = q < 1; if (q < 1) g.m.material.uniforms.k.value = q; }
    const F = fires.length ? fires.reduce((a, b) => hypot(a.x - view.fx, a.z - view.fz) < hypot(b.x - view.fx, b.z - view.fz) ? a : b) : null; if (F) { lights[0].l.position.set(F.x, S.height(F.x, F.z) + 1.8, F.z); lights[0].l.intensity = 7 + sin(clock * 13) * 1.2 + sin(clock * 7.7) * 1.2; }
    for (const L of lights.slice(1)) { L.t += dt; L.l.intensity = L.t < L.life ? L.p * (1 - L.t / L.life) ** 2 : 0; }
  }

  // ---- reactions to what happened ----
  const label = (text, x, y, z, o) => { labels.push(Object.assign({ text, x, y, z, t: 0, life: .8, size: 20, col: '#fff', vy: 1.6 }, o)); if (labels.length > 60) labels.shift(); };
  const near = (x, z, r = 55) => abs(x - view.fx) < r && abs(z - view.fz) < r;
  function react(ev) {
    const { x, z } = ev, t = ev.t, y = x !== undefined ? S.height(x, z) : 0;
    if (x !== undefined && !near(x, z)) return;
    if (t === 'hit') { const e = ev.e, h = y + (e.K.boss ? 3 : 1.1) * (SIZE[e.kind] > 1.2 ? 1.3 : 1); if (e.side) spark(x, h, z, 5, '#fff2c0', ev.crit ? 7 : 3); if (ev.mine) { glow(x, h, z, ev.crit ? 1.9 : 1.1, '#fff0c8', .1); label(ev.dmg, x + (random() - .5) * .5, h + .9, z, { size: ev.crit ? 30 : 20, col: ev.crit ? '#ffd45a' : '#fff' }); } else if (e.kind === 'you') { label('-' + ev.dmg, x, h + .9, z, { size: 24, col: '#ff5140' }); shake = max(shake, .25); } if (random() < .4 && !e.K.still) scar(2, x + sin(ev.a) * .8, z + cos(ev.a) * .8, .5 + random() * .5, e.side ? '#26331a' : '#5a1210', .75); }
    if (t === 'die') { const e = ev.e; if (!near(e.x, e.z)) return; if (e.K.still) { smoke(e.x, 1, e.z, 1.5); throwLumps(e.x, e.z, 14, 8, ['#4a3323', '#6b4c30']); return; } e.dieT = 0; e.fly = 1 + random(); e.face = ev.a + PI; const v = e.K.boss ? 1 : 5 + random() * 4; e.dx = sin(ev.a) * v; e.dz = cos(ev.a) * v; e.run = 0; dead.push(e); scar(2, e.x + sin(ev.a) * 1.4, e.z + cos(ev.a) * 1.4, 1 + random() * .7 * (SIZE[e.kind] || 1), e.side ? '#1f2a14' : '#4a0e0d', .85); if (e.K.boss) { shake = 1; for (let i = 0; i < 20; i++) smoke(e.x + random() * 6 - 3, 1, e.z + random() * 6 - 3, 2, 0); } }
    if (t === 'boom') { const r = ev.r; glow(x, y + 1, z, r * 1.9, '#fff0c0', .14); for (let i = 0; i < 9; i++) { const a = random() * 7, d = random() * r * .5; puff({ x: x + cos(a) * d, y: y + .6 + random(), z: z + sin(a) * d, vx: cos(a) * 3, vy: 3 + random() * 5, vz: sin(a) * 3, life: .45 + random() * .4, s0: r * .5, s1: r * .8, c0: '#ffce66', c1: '#7a1c0c', a: .95, cell: 1, glow: .75, drag: 2 }); } for (let i = 0; i < 9; i++) smoke(x + (random() - .5) * r, y + .8 + random() * 2.4, z + (random() - .5) * r, r * .42, 1, 2.8, 3.4); for (let i = 0; i < 6; i++) flame(x, y + 1 + i * .6, z, .9); spark(x, y + .6, z, 13, '#ffd27a', 14); dust(x, z, r * 1.2, 9); throwLumps(x, z, 10, 9, S.snowAt(x, z) > .5 ? ['#2a262c', '#55525a', '#dfe3ec'] : ['#3a2a20', '#5a4430']); scar(random() * 2 | 0, x, z, r * 1.15, '#1d191c', .95); scar(3, x, z, r * 1.7, '#2e282a', .7); flashLight(x, y, z, 34, .45); ring(x, z, r * 1.5, '#ffb066', .35); shake = max(shake, min(.8, r * .13) * S.clamp(1.4 - hypot(x - view.fx, z - view.fz) / 26, 0, 1)); if (r >= 3 && random() < .35) label('KRAKOOM', x, y + 3, z, { size: 40, col: '#ffe08a', life: .6, sfx: 1 }); }
    if (t === 'slam') { dust(x, z, ev.r, ev.big ? 20 : 9); scar(5, x, z, ev.r * .9, '#1d191c', .8); ring(x, z, ev.r * 1.3, '#ffe6b8', .3); throwLumps(x, z, ev.big ? 14 : 4, ev.big ? 8 : 5, ['#4a4038', '#6a5c4c']); shake = max(shake, ev.big ? .7 : .22); }
    if (t === 'mark') { const g = rings.slice().sort((a, b) => b.t / b.T - a.t / a.T)[0]; g.t = 0; g.T = ev.T; g.m.position.set(x, y + .15, z); g.m.scale.set(ev.r, 1, ev.r); }
    if (t === 'swing') { const e = ev.e; if (!near(e.x, e.z)) return; if (e.kind === 'you') slash(e, ev.n, ev.n === 2 ? '#ffd9a0' : '#e8f4ff', ev.n === 2 ? 3 : 2.5); else if (e.kind === 'blade') slash(e, e.id + (clock * 3 | 0) & 1, '#ffb0a8', 2.2); }
    if (t === 'spin') { ring(ev.e.x, ev.e.z, 3.6, '#cfeaff', .5); slash(ev.e, 0, '#fff', 3.4); }
    if (t === 'roll') dust(x, z, .8, 4); if (t === 'dodge') { label('DODGE', x, y + 2.2, z, { size: 24, col: '#9fe8ff' }); ring(x, z, 2, '#9fe8ff'); }
    if (t === 'rally') { ring(x, z, 9, '#ffcf6a', .6); label('ON ME!', x, y + 2.6, z, { size: 34, col: '#ffcf6a', life: 1.1 }); for (const e of world.party) ring(e.x, e.z, 1.6, '#ffcf6a', .7); }
    if (t === 'gift') { glow(ev.e.x, ev.e.y + 1.4, ev.e.z, 2.2, '#a6d8ff', .3); label(S.GIFTS[ev.g].name, ev.e.x, ev.e.y + 2.5, ev.e.z, { size: 26, col: '#a6d8ff', life: 1 }); }
    if (t === 'break') { const p = ev.p; if (p.k === 'barrel') { placeProps(); return; } const big = p.k !== 'spike'; dust(p.x, p.z, p.r * 1.3, big ? 18 : 6); throwLumps(p.x, p.z, big ? 26 : 8, 8, ['#8d8378', '#5b3630', '#4a3426']); if (big) { fires.push({ x: p.x, z: p.z, s: .9, t: 60 }); shake = max(shake, .3); scar(3, p.x, p.z, p.r * 2, '#2a2422', .8); } placeProps(); }
    if (t === 'chip') throwLumps(ev.p.x, ev.p.z, 3, 5, ['#8d8378', '#5b3630']); if (t === 'stick') { arrows.stuck.push({ x, z, a: random() * 7 }); dust(x, z, .4, 1); }
    if (t === 'ward') { ring(x, z, 2.4, '#ff5140', .3); label('WARDED', x, y + 4, z, { size: 18, col: '#ff8a78' }); } if (t === 'open') { const e = ev.e; ring(e.x, e.z, 5, '#ffcf6a', .8); }
    if (t === 'roar') { const e = ev.e; for (let i = 0; i < 3; i++) setTimeout(() => ring(e.x, e.z, 12 + i * 5, '#ff5140', .7), i * 180); label('GRAAAAH', e.x, S.height(e.x, e.z) + 7, e.z, { size: 62, col: '#ff4a38', life: 1.5, sfx: 1 }); shake = 1; }
    if (t === 'dry') label('NO MANA', world.you.x, world.you.y + 2.4, world.you.z, { size: 22, col: '#8fb0ff' });
    if (t === 'trample') { dust(x, z, 1.8, 3); if (random() < .3) scar(3, x, z, 2.4, '#3a332f', .6); }
    if (t === 'chest') { const p = ev.p, h = S.height(p.x, p.z); spark(p.x, h + 1, p.z, 5, '#ffe08a', 18); glow(p.x, h + 1, p.z, 3, '#ffd15a', .4); label('+' + ev.g + ' gold', p.x, h + 2, p.z, { size: 26, col: '#ffd15a', life: 1.4 }); placeProps(); }
    if (t === 'summon' || t === 'unmake') { const b = S.site('base'), c = t === 'unmake' ? '#7ff0ff' : ev.hero.stars > 3 ? '#ffd15a' : ev.hero.stars > 1 ? '#a67bff' : '#b8c4d8', px = t === 'unmake' ? x : b.x, pz = t === 'unmake' ? z : b.z - 6, h = S.height(px, pz); flashLight(px, h + 2, pz, 26, 1.1, c); ring(px, pz, 6, c, .8); for (let i = 0; i < 40; i++) puff({ x: px + (random() - .5) * 2.4, y: h + random() * 3, z: pz + (random() - .5) * 2.4, vx: 0, vy: 3 + random() * 6, vz: 0, life: .7 + random() * .8, s0: .35, s1: .05, c0: c, a: .9, cell: 2, glow: 1 }); }
    if (t === 'level') { const u = world.you; ring(u.x, u.z, 5, '#ffe08a', .7); spark(u.x, u.y + 1, u.z, 7, '#ffe08a', 24); label('LEVEL ' + ev.lv, u.x, u.y + 3, u.z, { size: 34, col: '#ffe08a', life: 1.5 }); }
    if (t === 'burst') { const e = ev.e; if (!near(e.x, e.z)) return; ring(e.x, e.z, 2.2, '#8fb8ff', .35); glow(e.x, (e.y || 0) + 1.3, e.z, 1.8, '#a8c8ff', .22); slash(e, 0, '#a8c8ff', 3); }
    if (t === 'awake') { const u = world.you, i = dead.indexOf(u); if (i >= 0) dead.splice(i, 1); u.dieT = undefined; printScars(true); }
    if (t === 'fear') label('FEAR', ev.e.x, (ev.e.y || 0) + 2.3, ev.e.z, { size: 24, col: '#c79bff', life: 1.3 });
  }

  // ---- names, health and numbers, drawn flat over the scene ----
  let over, g2;
  const project = (x, y, z) => { v3.set(x, y, z).project(cam); return v3.z < 1 ? [(v3.x * .5 + .5) * W, (.5 - v3.y * .5) * H] : null; };
  function drawOver(dt) {
    const d = over.width / W; g2.setTransform(d, 0, 0, d, 0, 0); g2.clearRect(0, 0, W, H); g2.textAlign = 'center'; g2.lineJoin = 'round'; const k = min(1.15, max(.72, H / 620));
    for (const e of world.ents) { if (e.side !== 1 && !e.party || !e.alive || e.K.boss) continue; const dd = hypot(e.x - world.you.x, e.z - world.you.z); if (dd > 19) continue; const p = project(e.x, (e.y || 0) + (e.K.still ? 4.4 : 1.95 * (SIZE[e.kind] || 1)), e.z); if (!p) continue; const w = (e.K.heavy ? 54 : 30) * k; if (e.hp < e.max || e.party) { g2.fillStyle = 'rgba(8,6,10,.75)'; g2.fillRect(p[0] - w / 2 - 1, p[1] - 1, w + 2, 5); g2.fillStyle = e.party ? '#7fd08a' : '#ff4a38'; g2.fillRect(p[0] - w / 2, p[1], w * max(0, e.hp / e.max), 3); } if (e.party) { g2.font = `500 ${14 * k}px Teko`; g2.fillStyle = '#fff'; g2.strokeStyle = 'rgba(0,0,0,.8)'; g2.lineWidth = 3; g2.strokeText(e.hero.name, p[0], p[1] - 4); g2.fillText(e.hero.name, p[0], p[1] - 4); }
      else if (dd < 11 && (e.K.heavy || e.id % 4 === 0)) { g2.save(); g2.translate(p[0], p[1] - 6); g2.transform(1, -.12, -.2, 1, 0, 0); g2.font = `700 ${17 * k}px Teko`; g2.strokeStyle = '#fff'; g2.lineWidth = 3; const s = `<${e.K.name} Lv.${e.lv}>`; g2.strokeText(s, 0, 0); g2.fillStyle = '#d3211c'; g2.fillText(s, 0, 0); g2.restore(); } }
    for (let i = labels.length; i--;) { const l = labels[i]; l.t += dt; if (l.t > l.life) { labels.splice(i, 1); continue; } const q = l.t / l.life, p = project(l.x, l.y + l.vy * (1 - (1 - q) ** 2), l.z); if (!p) continue; g2.save(); g2.translate(p[0], p[1]); const s = 1 + max(0, .12 - l.t) * 6; g2.scale(s, s); if (l.sfx) g2.transform(1, -.16, -.25, 1, 0, 0); g2.globalAlpha = min(1, (1 - q) * 2.5); g2.font = `700 ${l.size * k}px Teko`; g2.lineWidth = l.size > 26 ? 6 : 4; g2.strokeStyle = l.sfx ? '#1a0a08' : 'rgba(0,0,0,.85)'; g2.strokeText(l.text, 0, 0); g2.fillStyle = l.col; g2.fillText(l.text, 0, 0); g2.restore(); }
  }

  // ---- set up, resize, frame ----
  let sky, tower, hemi, gateMark;
  function init(canvas, overlay, w) {
    world = w; over = overlay; g2 = over.getContext('2d'); R = new T.WebGLRenderer({ canvas, antialias: !view.pixel, powerPreference: 'high-performance' }); R.outputColorSpace = T.LinearSRGBColorSpace; R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
    view.low = matchMedia('(pointer: coarse)').matches; view.ratio = min(devicePixelRatio || 1, view.low ? 1.6 : 2);
    scene = new T.Scene(); scene.fog = new T.Fog(FOG.clone(), 34, 150); cam = new T.PerspectiveCamera(46, 1, .3, 700); bodyMat = toon();
    hemi = new T.HemisphereLight('#ffe2c4', '#5a5470', 1.75); scene.add(hemi); sun = new T.DirectionalLight('#ffd2a0', 2.7); sun.castShadow = true; const sh = view.low ? 1024 : 2048; sun.shadow.mapSize.set(sh, sh); const c = sun.shadow.camera; c.left = c.bottom = -34; c.right = c.top = 34; c.near = 1; c.far = 140; sun.shadow.bias = -.0012; sun.shadow.normalBias = .04; scene.add(sun, sun.target);
    initScars(); baseScars(); buildGround(); buildGrass(); buildProps(); initPuffs(); initBits();
    sky = new T.Mesh(new T.SphereGeometry(420, 24, 14), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { h: { value: scene.fog.color }, time }, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform vec3 h;uniform float time;float r(vec2 a){return fract(sin(dot(a,vec2(12.9,78.2)))*43758.);}float n(vec2 a){vec2 i=floor(a),f=fract(a);f=f*f*(3.-2.*f);return mix(mix(r(i),r(i+vec2(1,0)),f.x),mix(r(i+vec2(0,1)),r(i+vec2(1,1)),f.x),f.y);}void main(){float y=max(p.y,0.);vec3 c=mix(h,vec3(.23,.20,.34),smoothstep(.0,.55,y));vec2 q=p.xz/(y+.18)*1.3+time*.012;float k=n(q)*.55+n(q*2.3)*.3+n(q*5.)*.15;c=mix(c,h*1.22,smoothstep(.48,.75,k)*.55*smoothstep(.02,.2,y));gl_FragColor=vec4(c,1.);}' })); scene.add(sky);
    tower = new T.Mesh(Models.tower(), new T.MeshToonMaterial({ vertexColors: true, gradientMap: ramp })); tower.position.set(S.TOWER.x, -1, S.TOWER.z); tower.material.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <fog_fragment>', 'float ff=smoothstep(60.,330.,vFogDepth)*.62;gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor*.9,ff);'); }; scene.add(tower);
    for (const p of w.props) if (p.k === 'fire') fires.push({ x: p.x, z: p.z, s: .8, t: 1e9 }); for (const s of S.SITES) if (s.camp) for (let i = 0; i < 3; i++) fires.push({ x: s.x + cos(i * 2.1) * s.r * .7, z: s.z + sin(i * 2.1) * s.r * .7, s: .8, t: 1e9, wild: 1 }); { const r = S.seeded(5), s = S.site('war'); for (let i = 0; i < 9; i++) fires.push({ x: s.x + (r() - .5) * 80, z: s.z + (r() - .5) * 44, s: 1.4, t: 1e9, wild: 1 }); }
    resize(); view.fx = w.you.x; view.fz = w.you.z; printScars(true);
  }
  function resize() { W = innerWidth; H = innerHeight; const lines = min(H, W * .9) > 460 ? 330 : 290; R.setPixelRatio(view.pixel ? min(1, lines / min(H, W * .9)) : view.ratio); R.domElement.style.imageRendering = view.pixel ? 'pixelated' : 'auto'; R.setSize(W, H, false); const d = min(2, devicePixelRatio || 1); over.width = W * d; over.height = H * d; cam.aspect = W / H; cam.updateProjectionMatrix(); }
  let slow = 0, frames = 0;
  function frame(dt, real) {
    clock += dt; time.value = clock; const u = world.you; const f = 1 - Math.exp(-9 * dt); view.fx = lerp(view.fx, u.x + sin(u.face) * .6, f); view.fz = lerp(view.fz, u.z + cos(u.face) * .6, f); if (hypot(view.fx - u.x, view.fz - u.z) > 20) { view.fx = u.x; view.fz = u.z; } view.fy = lerp(view.fy, S.height(view.fx, view.fz), f);
    for (const e of world.events) react(e);
    const foe = world.ents.find(e => e.K.boss && e.awake && e.alive), fight = foe ? 1.85 : world.live.war && hypot(u.x - 14, u.z + 48) < 46 ? 1.55 : 1, zt = view.zoom * fight; view.z = lerp(view.z || zt, zt, 1 - Math.exp(-3 * dt)); const wide = cam.aspect < 1 ? 1.35 : 1, D = 9 * view.z * wide, P = foe ? .4 : S.clamp(.44 + (view.z - 1) * .4, .2, 1.05); shake = max(0, shake - dt * 1.8); const q = calm ? 0 : shake * shake * .7;
    const cx = view.fx - sin(view.yaw) * cos(P) * D, cz = view.fz - cos(view.yaw) * cos(P) * D; cam.position.set(cx + (random() - .5) * q, max(view.fy + sin(P) * D + 1.2, S.height(cx, cz) + 1.2) + (random() - .5) * q, cz + (random() - .5) * q); cam.lookAt(view.fx, view.fy + (cam.aspect < 1 ? -.5 : 1) + (view.high = lerp(view.high || 0, foe ? 2.2 : .25, 1 - Math.exp(-3 * dt))), view.fz);
    const sn = S.snowAt(view.fx, view.fz); scene.fog.color.lerpColors(FOG, FOG_SNOW, sn); hemi.intensity = lerp(2.25, 1.7, sn); sun.intensity = lerp(3.1, 2.6, sn); hemi.color.setRGB(lerp(1, .84, sn), lerp(.87, .9, sn), lerp(.75, 1, sn)); sun.color.setRGB(1, lerp(.8, .93, sn), lerp(.6, .86, sn)); sun.position.set(view.fx + 38, view.fy + 25, view.fz - 18); sun.target.position.set(view.fx, view.fy, view.fz); sky.position.copy(cam.position);
    // drifting ash or snow, and standing fires
    if (random() < dt * 40) { const a = random() * 7, d = random() * 16, x = view.fx + cos(a) * d, z = view.fz + sin(a) * d; if (sn > .4) puff({ x, y: view.fy + 7 + random() * 3, z, vx: 1.2, vy: -1.6, vz: .4, life: 5, s0: .05, s1: .05, c0: '#ffffff', a: .9, cell: 2, glow: .3 }); else puff({ x, y: view.fy + random() * 3, z, vx: 1 + random(), vy: .8 + random(), vz: random() - .5, life: 3, s0: .055, s1: .02, c0: '#ffb03a', c1: '#ff4a1a', a: 1, cell: 2, glow: 1 }); }
    for (let i = fires.length; i--;) { const o = fires[i]; o.t -= dt; if (o.t < 0) { fires.splice(i, 1); continue; } if (abs(o.x - view.fx) > 60 || abs(o.z - view.fz) > 60) continue; const y = S.height(o.x, o.z); if (random() < dt * 14) flame(o.x + (random() - .5) * o.s, y + .3, o.z + (random() - .5) * o.s, o.s * .75); if (random() < dt * (o.wild ? 2.6 : .8)) smoke(o.x, y + 1.4, o.z, o.s * (o.wild ? 1.1 : .4), 1, 3, o.wild ? 5 : 2); }
    for (const e of world.ents) if (e.run > 2 && near(e.x, e.z, 40) && !e.K.still) { e.step = (e.step || 0) + e.run * dt; if (e.step > (e.K.boss ? 3 : 1.5)) { e.step = 0; const s = S.snowAt(e.x, e.z) > .5; scar(4, e.x, e.z, (e.K.boss ? 1.5 : .42), s ? '#8d93a5' : '#5d4a35', s ? .6 : .35, -e.face); if (e.run > 7 && random() < .5) dust(e.x, e.z, .4, 1); } }
    crowds(dt); clearView(real); drawBits(dt); drawPuffs(dt); placeGrass(); printScars(); R.render(scene, cam); drawOver(dt);
    // Trade sharpness for speed if this device cannot keep up.
    if (real > .026 && real < .2) slow++; if (++frames >= 90) { if (slow > 55 && !view.pixel && view.ratio > .8) { view.ratio *= .82; resize(); } slow = frames = 0; }
  }
  window.View = { init, frame, resize, view, project, get info() { return R.info.render; }, placeProps };
})();
