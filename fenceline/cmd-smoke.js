// Command mode's smoke, fire and dust: soft clouds that roll, catch the sun, and cool from white-hot to black smoke.
// Every cloud is a flat card facing the camera, all drawn in one call. The shapes come from a small noise picture made here.
(function (root) {
  'use strict';
  const T = root.THREE, CAP = 460, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function noise(size) { // tiling, layered: red is the big shape, green fine wisps
    const r = (() => { let a = 4711; return () => (a = a * 16807 % 2147483647) / 2147483647; })(), d = new Uint8Array(size * size * 4), layer = n => { const g = Array.from({ length: n * n }, r), f = t => t * t * (3 - 2 * t); return (x, y) => { const u = x * n, v = y * n, i = Math.floor(u) % n, j = Math.floor(v) % n, a = f(u % 1), b = f(v % 1), q = (p, o) => g[(o % n) * n + p % n]; return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b; }; };
    const A = [4, 8, 16, 32].map(layer), B = [8, 16, 32, 64].map(layer), sum = (l, x, y) => l.reduce((s, f, i) => s + f(x, y) / 2 ** (i + 1), 0) / 0.9375; for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const i = (y * size + x) * 4, a = sum(A, x / size, y / size), b = sum(B, x / size, y / size); d[i] = clamp((a - 0.22) * 1.8, 0, 1) * 255; d[i + 1] = clamp((b - 0.22) * 1.8, 0, 1) * 255; d[i + 2] = 0; d[i + 3] = 255; }
    const t = new T.DataTexture(d, size, size, T.RGBAFormat); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
  }
  const VERT = `attribute vec4 aAt;attribute vec4 aHow;attribute vec4 aTint;varying vec2 vUv;varying vec4 vHow;varying vec4 vTint;varying float vFar;varying float vY;
void main(){vUv=uv*2.-1.;vHow=aHow;vTint=aTint;vec4 p=viewMatrix*vec4(aAt.xyz,1.);vFar=-p.z;float a=aHow.x*6.28+aHow.y*(fract(aHow.x*7.)-.5)*1.6;float c=cos(a),s=sin(a);vec2 q=position.xy*aAt.w*2.;q.y*=aTint.w;p.xy+=q;vY=aAt.y+dot(viewMatrix[1].xy,q);gl_Position=projectionMatrix*p;gl_Position.z-=.0006*aAt.w*gl_Position.w;vUv=vec2(c*vUv.x-s*vUv.y,s*vUv.x+c*vUv.y);}`;
  // vHow: seed, age 0..1, heat 0..1, alpha
  const FRAG = `uniform sampler2D uN;uniform vec3 uSun;uniform vec3 uSunC;uniform vec3 uSky;uniform vec3 uFog;uniform vec2 uFar;varying vec2 vUv;varying vec4 vHow;varying vec4 vTint;varying float vFar;varying float vY;
void main(){float r=length(vUv);if(r>1.)discard;vec2 o=vec2(vHow.x*3.7,vHow.x*8.3);vec2 roll=vUv*(1.-.22*vHow.y);float n=texture2D(uN,roll*.24+o).r,w=texture2D(uN,roll*.55-o+vHow.y*.07).g;float body=1.-r*r,d=body*1.25+(n-.5)*1.5+(w-.5)*.55-.32-vHow.y*.18;d=smoothstep(0.,.62,d)*smoothstep(1.,.72,r);if(d<.01)discard;
float a0=-(vHow.x*6.28+vHow.y*(fract(vHow.x*7.)-.5)*1.6),c=cos(a0),s=sin(a0);vec2 b=vec2(c*vUv.x-s*vUv.y,s*vUv.x+c*vUv.y);vec3 N=normalize(vec3(b+(vec2(n,w)-.5)*1.1,sqrt(max(.05,1.-r*r))));float l=clamp(dot(N,uSun)*.62+.42,0.,1.2)*(.55+.6*n);
vec3 col=vTint.rgb*(uSky+uSunC*l);float h=vHow.z*clamp(.2+d*.7+(n-.5)*1.5+(w-.5)*.6,0.,1.35);float glow=smoothstep(.05,.34,h);
gl_FragColor=vec4(col,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor.rgb=mix(gl_FragColor.rgb,uFog,smoothstep(uFar.x,uFar.y,vFar)*.8);vec3 hot=mix(vec3(.30,.05,.02),vec3(.86,.27,.05),smoothstep(.1,.42,h));hot=mix(hot,vec3(1.,.62,.17),smoothstep(.42,.74,h));hot=mix(hot,vec3(1.,.93,.68),smoothstep(.8,1.2,h));gl_FragColor.rgb=mix(gl_FragColor.rgb,hot,glow);float al=d*vHow.w*smoothstep(-.05,.6,vY);gl_FragColor=vec4(gl_FragColor.rgb*al,al*(1.-.25*glow));}`;

  root.CSmoke = function (scene) {
    const g = new T.InstancedBufferGeometry(), q = new T.PlaneGeometry(1, 1); g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv); const at = {}; for (const k of ['aAt', 'aHow', 'aTint']) { at[k] = new T.InstancedBufferAttribute(new Float32Array(CAP * 4), 4); at[k].setUsage(T.DynamicDrawUsage); g.setAttribute(k, at[k]); } g.instanceCount = 0;
    const U = { uN: { value: noise(128) }, uSun: { value: new T.Vector3(0, 1, 0) }, uSunC: { value: new T.Color() }, uSky: { value: new T.Color() }, uFog: { value: new T.Color() }, uFar: { value: new T.Vector2(90, 220) } };
    const m = new T.Mesh(g, new T.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor })); m.frustumCulled = false; m.renderOrder = 4; scene.add(m);
    const all = [], later = [], cs = {}, tint = c => cs[c] || (cs[c] = new T.Color(c)), R = (a, b) => a + Math.random() * (b - a);
    // s, e: size at the start and end. heat: 1 white-hot. cool: how much of its life it glows. drag slows it, up pushes it.
    function add(o) { if (all.length >= CAP) { if (o.heat || o.keep) all.shift(); else return; } all.push(Object.assign({ vx: 0, vy: 0, vz: 0, s: 0.5, e: 1.5, T: 1.5, heat: 0, cool: 0.4, a: 0.6, drag: 1.5, up: 0, flat: 1, seed: Math.random(), t: 0 }, o, { c: tint(o.c || '#4a443c') })); }
    function step(dt, cam, light) {
      for (let i = later.length - 1; i >= 0; i--) if ((later[i].in -= dt) <= 0) { later[i].f(); later.splice(i, 1); }
      for (let i = all.length - 1; i >= 0; i--) { const p = all[i]; p.t += dt; if (p.t >= p.T) { all.splice(i, 1); continue; } const k = Math.exp(-p.drag * dt); p.vx *= k; p.vz *= k; p.vy = p.vy * k + p.up * dt; p.x += (p.vx + 0.35) * dt; p.y = Math.max(0.1, p.y + p.vy * dt); p.z += (p.vz + 0.12) * dt; }
      const e = cam.matrixWorldInverse.elements; for (const p of all) p.d = e[2] * p.x + e[6] * p.y + e[10] * p.z; all.sort((a, b) => a.d - b.d);
      all.forEach((p, i) => { const k = p.t / p.T, g = 1 - Math.pow(1 - k, 2.2), size = p.s + (p.e - p.s) * g, h = p.heat * clamp(1 - k / p.cool, 0, 1), al = p.a * Math.min(1, p.t * 14 + (p.heat ? 0.6 : 0.1)) * Math.pow(1 - k, p.heat && !p.long ? 0.7 : 1.15); at.aAt.setXYZW(i, p.x, p.y, p.z, size); at.aHow.setXYZW(i, p.seed, k, h, al); at.aTint.setXYZW(i, p.c.r, p.c.g, p.c.b, p.flat); }); g.instanceCount = all.length; for (const k in at) at[k].needsUpdate = true;
      U.uSun.value.copy(light.dir).transformDirection(cam.matrixWorldInverse); U.uSunC.value.copy(light.sun.color).multiplyScalar(light.sun.intensity * 0.3); U.uSky.value.copy(light.sky.color).multiplyScalar(light.sky.intensity * 0.26); U.uFog.value.copy(light.fog.color); U.uFar.value.set(light.fog.near, light.fog.far);
    }
    const puff = (x, y, z, c, s, t) => add({ x, y, z, c, s: s * 0.45, e: s * 1.5, T: t * 1.25, a: 0.5, vy: R(0.4, 1), up: 0.3, drag: 0.4 }), fire = (x, y, z, s, t) => add({ x, y, z, c: '#2a2521', s: s * 0.6, e: s * 1.25, T: t * 1.5, heat: 1, cool: 0.8, a: 0.9, vy: 1.8, drag: 0.5 });
    // A real burst: a flash, a ball of fire that turns into rising black smoke, earth thrown up, and a ring of dust along the ground.
    function burst(x, y, z, k, kind, inside) {
      k *= kind === 'nade' ? 1.25 : inside ? 1.15 : 1.55; const nade = kind === 'nade', dust = inside ? '#a39a8a' : '#7d6a4c', dark = nade ? '#57524b' : '#2b2724'; add({ x, y: y + 0.7 * k, z, s: 2.1 * k, e: 2.9 * k, T: 0.1, heat: 1.6, cool: 2, a: 1, keep: 1 });
      for (let i = 0, n = Math.round(nade ? 6 : 15 * k); i < n; i++) { const a = R(0, 6.28), u = R(0.15, 1), v = R(3, 9) * k; add({ x: x + Math.cos(a) * 0.3 * k, y: y + R(0.2, 0.9) * k, z: z + Math.sin(a) * 0.3 * k, vx: Math.cos(a) * v * (1 - u * 0.5), vz: Math.sin(a) * v * (1 - u * 0.5), vy: v * u * 0.95, c: i % 3 ? dark : '#45392c', s: 0.5 * k, e: R(1.5, 2.5) * k, T: R(2.2, 4.6) * (0.6 + k * 0.3), heat: R(0.85, 1.25), cool: nade ? 0.09 : R(0.12, 0.3), a: 0.95, drag: 3.6, up: 1.5, long: 1, keep: 1 }); }
      for (let i = 0; i < 9 * k; i++) { const a = R(0, 6.28), v = R(0.4, 2.3) * k; add({ x, y: y + 0.2, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: R(6, 13) * k, c: inside ? '#8f8678' : i % 2 ? '#5d4c36' : '#41352a', s: 0.25 * k, e: R(0.9, 1.7) * k, T: R(0.9, 1.6), a: 0.85, drag: 2.2, up: -5, flat: 1.35 }); }
      for (let i = 0, n = Math.round(15 * k); i < n; i++) { const a = i / n * 6.28 + R(-0.2, 0.2), v = R(6, 10.5) * k; add({ x: x + Math.cos(a) * 0.5, y: y + 0.35, z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 0.4, c: dust, s: 0.5 * k, e: R(1.7, 2.5) * k, T: R(2.4, 4.6), a: 0.5, drag: 3.4, up: 0.12, flat: 0.62 }); }
      if (!nade && !inside) for (let i = 0; i < 10; i++) later.push({ in: 0.5 + i * 0.42, f: () => add({ x: x + R(-0.4, 0.4) * k, y: y + 0.4, z: z + R(-0.4, 0.4) * k, vy: R(1, 1.8), c: '#38332d', s: 0.5 * k, e: 2.2 * k, T: R(3.4, 5.5), a: 0.6, drag: 0.3, up: 0.25 }) });
    }
    return { add, puff, fire, burst, step, clear() { all.length = later.length = 0; g.instanceCount = 0; }, get n() { return all.length; } };
  };
})(this);
