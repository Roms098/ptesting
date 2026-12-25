// Draws the world. It only reads the game state and never changes it.
(function (root) {
  'use strict';
  const T = root.THREE, M = root.FMap, S = root.Sim, F = root.FModels;
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = t => t * t * (3 - 2 * t);
  const time = { value: 0 };

  // Dirt and wear on everything, worked out in the shader, so no texture files are needed.
  const NOISE = 'float h31(vec3 p){p=fract(p*.3183+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}float ns(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}';
  function grime(opts, amount, sway) {
    const m = new T.MeshLambertMaterial(Object.assign({ vertexColors: true }, opts));
    m.onBeforeCompile = s => {
      s.uniforms.uT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;uniform float uT;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position;\n#ifdef USE_INSTANCING\nvG+=instanceMatrix[3].xyz;\n#endif\n' + (sway ? 'transformed.xz+=vec2(sin(uT*1.6+vG.x*.7+vG.z*.4),cos(uT*1.3+vG.z*.6))*position.y*' + sway.toFixed(3) + ';' : ''));
      if (sway > 0.1) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal=normalize(vNormal);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;' + NOISE).replace('#include <color_fragment>', '#include <color_fragment>\nfloat g1=ns(vG*1.7),g2=ns(vG*vec3(9.,3.,9.)),g3=h31(floor(vG*34.));diffuseColor.rgb*=1.+(' + amount.toFixed(2) + ')*((g1-.5)*.9+(g2-.5)*.7+(g3-.5)*.28);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.085,.05),smoothstep(.62,.95,g1*.6+g2*.5)*' + (amount * 0.5).toFixed(2) + ');');
    };
    m.customProgramCacheKey = () => 'g' + amount + (sway || 0); return m;
  }

  function groundTexture(size, map) { // Command mode passes its own, bigger place
    const M = map || root.FMap, H = M.HALF, more = (H / 60) ** 2;
    const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'), k = size / M.SIZE, r = M.rng(11), X = v => (v + M.HALF) * k;
    g.fillStyle = '#566533'; g.fillRect(0, 0, size, size);
    const dab = (x, z, rad, color, a) => { const d = g.createRadialGradient(X(x), X(z), 0, X(x), X(z), rad * k); d.addColorStop(0, color + Math.round(a * 255).toString(16).padStart(2, '0')); d.addColorStop(1, color + '00'); g.fillStyle = d; g.fillRect(X(x) - rad * k, X(z) - rad * k, rad * 2 * k, rad * 2 * k); };
    for (let i = 0; i < 2600 * more; i++) dab((r() * 2 - 1) * H, (r() * 2 - 1) * H, 0.8 + r() * 4.5, ['#64753b', '#45542a', '#6f743d', '#3c4c26', '#665f37', '#758046'][i % 6], 0.2 + r() * 0.25);
    const line = (road, w, style, dash, off) => { g.strokeStyle = style; g.lineWidth = w * k; g.lineCap = 'butt'; g.lineJoin = 'round'; g.setLineDash(dash || []); g.beginPath(); road.pts.forEach(([x, z], i) => { const o = off || 0; g[i ? 'lineTo' : 'moveTo'](X(x + (road.pts[0][0] === road.pts[1][0] || i > 2 ? o : 0)), X(z + (road.kind === 'tar' && i < 3 ? o : 0))); }); g.stroke(); g.setLineDash([]); };
    const along = road => { const out = []; road.pts.slice(1).forEach((b, i) => { const a = road.pts[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2); for (let j = 0; j < n; j++) out.push([lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n), Math.atan2(b[1] - a[1], b[0] - a[0])]); }); return out; };
    const [dirt, tar] = M.ROADS;
    for (const [x, z] of along(dirt)) for (let i = 0; i < 3; i++) dab(x + (r() - 0.5) * 5.6, z + r(), 0.8 + r() * 1, ['#5d4a33', '#6b563c', '#4f3e2b'][i], 0.5);
    line(dirt, 4.6, 'rgba(92,73,50,.75)'); for (const o of [-1.1, 1.1]) line(dirt, 0.55, 'rgba(58,44,30,.6)', null, o); for (const [x, z] of along(dirt)) { dab(x + (r() - 0.5) * 4, z, 0.3 + r() * 0.8, r() < 0.5 ? '#7d6748' : '#3f3021', 0.4); if (r() < 0.12) dab(x + (r() - 0.5) * 3, z, 0.9, '#2f261c', 0.75); }
    for (const [x, z] of along(tar)) for (const s of [-1, 1]) dab(x + (r() - 0.5) * 8, z + (r() - 0.5) * 8, 1, '#4d4836', 0.3);
    line(tar, 7.3, '#3a3a36'); line(tar, 6.8, '#454643'); for (const [x, z] of along(tar)) { dab(x + (r() - 0.5) * 5, z + (r() - 0.5) * 5, 0.5 + r() * 1.3, r() < 0.5 ? '#383937' : '#55554f', 0.4); if (r() < 0.2) dab(x + (r() - 0.5) * 6, z + (r() - 0.5) * 6, 0.5, '#59623a', 0.7); }
    line(tar, 0.14, 'rgba(178,150,70,.7)', [2 * k, 2.4 * k]); g.lineWidth = 0.05 * k; g.strokeStyle = 'rgba(25,25,24,.7)'; for (const [x, z] of along(tar)) if (r() < 0.3) { g.beginPath(); let a = x + (r() - 0.5) * 6, b = z + (r() - 0.5) * 6; g.moveTo(X(a), X(b)); for (let i = 0; i < 5; i++) { a += (r() - 0.5) * 1.6; b += (r() - 0.5) * 1.6; g.lineTo(X(a), X(b)); } g.stroke(); }
    const P = M.POND; for (let i = 0; i < 130; i++) { const a = i / 130 * 6.28; dab(P.x + Math.cos(a) * (P.rx + r() * 0.9), P.z + Math.sin(a) * (P.rz + r() * 0.9), 1 + r() * 0.6, r() < 0.5 ? '#4a3d2a' : '#5a4b33', 0.6); }
    for (const p of M.props) { const q = Math.max(p.hw || 1.4, p.hd || 1.4) + 1.3; for (let i = 0; i < 5; i++) dab(p.x + (r() - 0.5) * q, p.z + (r() - 0.5) * q, q * 0.8, p.type === 'house' ? '#5f5437' : '#4e4429', 0.3); if (p.door) dab(p.x + p.door[0] * (p.hw + 1.5), p.z + p.door[1] * (p.hd + 1.5), 2.2, '#6b5a3e', 0.7); }
    for (let i = 0; i < 26; i++) dab(-6 + (r() - 0.5) * 14, -5 + (r() - 0.5) * 12, 1.5, '#62553a', 0.25);
    const img = g.getImageData(0, 0, size, size), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 22; d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.7; } g.putImageData(img, 0, 0);
    const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
  }

  const PARTS = [['torso', 1], ['head', 1], ['arm', 2], ['fore', 2], ['thigh', 2], ['shin', 2]];
  // Draws many people in a few calls. One hidden skeleton is posed for each person in turn.
  class Crowd {
    constructor(scene, geos, cap, mat, ghost) {
      this.cap = cap; this.n = 0; this.mesh = {}; for (const [name, k] of PARTS) { const m = new T.InstancedMesh(geos[name], mat, cap * k); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; if (!ghost) m.setColorAt(0, new T.Color(1, 1, 1)); this.mesh[name] = m; scene.add(m); if (ghost) { const g = new T.InstancedMesh(geos[name], ghost, cap * k); g.instanceMatrix = m.instanceMatrix; g.frustumCulled = false; g.renderOrder = 5; scene.add(g); this.ghosts = (this.ghosts || []).concat(g); } }
      const o = (p, x, y, z) => { const q = new T.Object3D(); q.position.set(x, y, z); p.add(q); return q; }; const b = this.b = { root: new T.Object3D() }; b.body = o(b.root, 0, 0, 0); b.hips = o(b.body, 0, 0.88, 0); b.torso = o(b.hips, 0, 0.05, 0); b.head = o(b.torso, 0, 0.66, 0); b.hand = o(b.torso, 0, 0, 0);
      for (const [s, x] of [['L', 1], ['R', -1]]) { b['arm' + s] = o(b.torso, x * 0.245, 0.5, 0); b['fore' + s] = o(b['arm' + s], 0, -0.29, 0); b['thigh' + s] = o(b.hips, x * 0.095, 0, 0); b['shin' + s] = o(b['thigh' + s], 0, -0.43, 0); }
      b.torso.rotation.order = 'YXZ'; b.armL.rotation.order = b.armR.rotation.order = 'YXZ';
    }
    begin() { this.n = 0; }
    add(tint) { if (this.n >= this.cap) return; const b = this.b, i = this.n++, set = (m, j, node, c) => { m.setMatrixAt(j, node.matrixWorld); if (c) m.setColorAt(j, c); }; b.root.updateMatrixWorld(true); const g = this.mesh, t = tint || {}; set(g.torso, i, b.torso, t.shirt); set(g.head, i, b.head, t.skin); [['L', 0], ['R', 1]].forEach(([s, k]) => { set(g.arm, i * 2 + k, b['arm' + s], t.shirt); set(g.fore, i * 2 + k, b['fore' + s], t.skin); set(g.thigh, i * 2 + k, b['thigh' + s], t.pants); set(g.shin, i * 2 + k, b['shin' + s], t.pants); }); }
    end() { for (const [name, k] of PARTS) { const m = this.mesh[name]; m.count = this.n * k; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } if (this.ghosts) this.ghosts.forEach((g, i) => { g.count = this.n * PARTS[i][1]; }); }
  }

  function make(canvas) {
    const R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }), scene = new T.Scene(), cam = new T.PerspectiveCamera(25, 1, 5, 160);
    R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap; R.toneMapping = T.AgXToneMapping; scene.fog = new T.Fog('#7b8274', 55, 115); scene.background = new T.Color('#7b8274');
    const sun = new T.DirectionalLight('#fff', 2), sky = new T.HemisphereLight('#fff', '#444', 1); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -27, right: 27, top: 27, bottom: -27, near: 1, far: 110 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.035; scene.add(sun, sun.target, sky);
    const torch = new T.SpotLight('#ffeec8', 0, 24, 0.5, 0.55, 1.1), lamp = new T.PointLight('#ffc77a', 0, 17, 1.4), stove = new T.PointLight('#ff8a35', 0, 11, 1.6), flash = new T.PointLight('#ffce7a', 0, 13, 1.5); lamp.position.set(-5.6, 3.7, -12.6); stove.position.set(-13.6, 1.1, -10.2); scene.add(torch, torch.target, lamp, stove, flash);
    const solidMat = grime({}, 0.5), leafMat = grime({}, 0.35, 0.012), grassMat = grime({ side: T.DoubleSide }, 0.3, 0.16), bodyMat = grime({}, 0.3), box = new T.BoxGeometry(1, 1, 1);

    // ground, water
    const ground = new T.Mesh(new T.PlaneGeometry(M.SIZE, M.SIZE).rotateX(-Math.PI / 2), grime({ vertexColors: false, map: groundTexture(2048) }, 0.55)); ground.receiveShadow = true; scene.add(ground);
    const far = new T.Mesh(new T.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), grime({ vertexColors: false, color: '#526133' }, 0.5)); far.position.y = -0.05; scene.add(far);
    { const P = M.POND, sh = new T.Shape(), r = M.rng(4); for (let i = 0; i <= 40; i++) { const a = i / 40 * 6.283, q = 1 + Math.sin(a * 3) * 0.05 + (i % 40 ? (r() - 0.5) * 0.05 : 0); sh[i ? 'lineTo' : 'moveTo'](Math.cos(a) * P.rx * q, Math.sin(a) * P.rz * q); }
      const m = new T.MeshPhongMaterial({ color: '#2b3a38', specular: '#9fb2ad', shininess: 60 }); m.onBeforeCompile = s => { s.uniforms.uT = time; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvG=position;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;uniform float uT;' + NOISE).replace('#include <normal_fragment_maps>', 'float wa=ns(vec3(vG.xz*1.6,uT*.35)),wb=ns(vec3(vG.xz*3.7+9.,uT*.5));normal=normalize(normal+vec3((wa-.5)*.35+(wb-.5)*.2,(wb-.5)*.25,0.));diffuseColor.rgb*=.75+wa*.6;'); };
      const w = new T.Mesh(new T.ShapeGeometry(sh).rotateX(-Math.PI / 2), m); w.position.set(P.x, 0.03, P.z); w.receiveShadow = true; scene.add(w); }

    // things that never move, joined into squares of 30 m
    const chunks = {}; const kitAt = (x, z) => chunks[Math.floor((x + 60) / 30) + ',' + Math.floor((z + 60) / 30)] || (chunks[Math.floor((x + 60) / 30) + ',' + Math.floor((z + 60) / 30)] = new F.Kit());
    for (const p of M.props) { const k = kitAt(p.x, p.z); k.at(p.x, 0, p.z, p.rot); (F.CAR[p.type] || F.PROP[p.type])(k, p); }
    for (const id in chunks) { const m = new T.Mesh(chunks[id].done(), solidMat); m.castShadow = m.receiveShadow = true; scene.add(m); }
    const mesh = (geo, x, z, cast) => { const m = new T.Mesh(geo, solidMat); m.position.set(x, 0, z); m.castShadow = cast !== false; m.receiveShadow = true; scene.add(m); return m; };
    const tk = new F.Kit(); F.tower(tk); const tower = mesh(tk.done(), M.TOWER.x, M.TOWER.z), drop = mesh(F.dropBox(), 0, 0); drop.visible = false;

    // fence and gates
    const D = new T.Object3D(), fences = [0, 1, 2].map(st => { const m = new T.InstancedMesh(F.fence(st, 40 + st), solidMat, 90); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; scene.add(m); return m; }), gates = {}; let wallSig = '';
    S.WALLS.forEach((w, i) => { if (!w.gate) return; mesh(F.gatePosts(), w.x, w.z); const l = mesh(F.gateLeaf(), w.x - 3, w.z), r = mesh(F.gateLeaf(), w.x + 3, w.z); r.scale.x = -1; gates[i] = { l, r, a: 0, w }; r.material = solidMat.clone(); r.material.side = T.DoubleSide; r.material.onBeforeCompile = solidMat.onBeforeCompile; r.material.customProgramCacheKey = () => 'gd'; });
    function walls(s) {
      const sig = s.walls.join(); if (sig === wallSig) return; wallSig = sig; const n = [0, 0, 0];
      S.WALLS.forEach((w, i) => { if (w.gate) return; const hp = s.walls[i], st = hp <= 0 ? 2 : hp < 60 ? 1 : 0; D.position.set(w.x, 0, w.z); D.rotation.set(st === 0 ? (100 - hp) * 0.0015 : 0, w.axis === 'x' ? (w.z < 0 ? 0 : Math.PI) : (w.x < 0 ? Math.PI / 2 : -Math.PI / 2), 0, 'YXZ'); D.scale.set(1, 1, 1); D.updateMatrix(); fences[st].setMatrixAt(n[st]++, D.matrix); });
      fences.forEach((m, i) => { m.count = n[i]; m.instanceMatrix.needsUpdate = true; });
    }

    // plants
    { const r = M.rng(31), scatter = (geo, mat, list, cast) => { const by = {}; for (const t of list) { const id = Math.floor((t.x + 90) / 30) + ',' + Math.floor((t.z + 90) / 30); (by[id] = by[id] || []).push(t); } for (const id in by) { const m = new T.InstancedMesh(geo, mat, by[id].length); by[id].forEach((t, i) => { D.position.set(t.x, 0, t.z); D.rotation.set(0, t.rot, 0); D.scale.setScalar(t.s); D.updateMatrix(); m.setMatrixAt(i, D.matrix); if (t.c) m.setColorAt(i, t.c); }); m.castShadow = !!cast; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); } };
      const outer = []; for (let i = 0; i < 260; i++) { const x = (r() * 2 - 1) * 82, z = (r() * 2 - 1) * 82; if (Math.max(Math.abs(x), Math.abs(z)) > 61 && M.roadDist(clamp(x, -60, 60), clamp(z, -60, 60)) > 2) outer.push({ x, z, kind: r() < 0.7 ? 0 : 1, s: 0.9 + r() * 0.6, rot: r() * 6 }); }
      const tint = () => new T.Color().setHSL(0.2 + r() * 0.06, 0.12, 0.42 + r() * 0.16).multiplyScalar(2); for (let k = 0; k < 3; k++) scatter(F.tree(k), leafMat, M.trees.concat(outer).filter(t => t.kind === k).map(t => Object.assign({ c: tint() }, t)), true);
      const open = (x, z) => S.free(x, z) && M.roadDist(x, z) > 0.2, bushes = [], rocks = [], tufts = []; for (let i = 0; i < 500; i++) { const x = (r() * 2 - 1) * 59, z = (r() * 2 - 1) * 59; if (open(x, z) && !M.inBase(x, z, 1) && M.roadDist(x, z) > 1) (i % 4 ? bushes : rocks).push({ x, z, s: 0.6 + r() * 0.8, rot: r() * 6 }); }
      scatter(F.bush(), leafMat, bushes, true); scatter(F.rock(), solidMat, rocks, true);
      for (let i = 0; i < 21000; i++) { const x = (r() * 2 - 1) * 60, z = (r() * 2 - 1) * 60, d = M.roadDist(x, z), patch = Math.sin(x * 0.31) + Math.sin(z * 0.27 + x * 0.12) + r() * 1.6; if (!S.free(x, z) || d < -0.3 || (d < 0.6 && r() < 0.6) || patch < -0.5) continue; const lush = M.inBase(x, z) ? 0.75 : 1; tufts.push({ x, z, s: (0.6 + r() * 0.8) * lush, rot: r() * 6, c: tint() }); } scatter(F.grass(), grassMat, tufts);
    }

    // people
    const horde = new Crowd(scene, F.ZOMBIE(), 60, bodyMat), hg = F.HERO(), ghost = new T.MeshBasicMaterial({ color: '#e8dcae', transparent: true, opacity: 0.28, depthFunc: T.GreaterDepth, depthWrite: false }), hero = new Crowd(scene, hg, 1, bodyMat, ghost), guns = {}; // the ghost shows only behind things at least 1.5 m nearer, so not behind the player's own arm
    ghost.onBeforeCompile = q => { q.vertexShader = q.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvec4 pz=projectionMatrix*(mvPosition+vec4(0.,0.,1.5,0.));gl_Position.z=pz.z/pz.w*gl_Position.w;'); };
    for (const g of ['rifle', 'pistol', 'bat']) { const m = guns[g] = new T.Mesh(hg[g], bodyMat); m.castShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false; scene.add(m); }
    const SHIRT = ['#6b6f76', '#7a4a3c', '#4f5f6e', '#8a8168', '#5c6b4c', '#755d78', '#a39a88', '#3f4a52'].map(c => new T.Color(c)), PANTS = ['#3a4250', '#4a4236', '#2f3133', '#57503f'].map(c => new T.Color(c)), SKIN = ['#ffffff', '#d8e0cf', '#e8d5c0', '#c2cdb8'].map(c => new T.Color(c)), RED = new T.Color('#ff8b75'), GEAR = new T.Color('#4c4a3f');

    // short-lived things
    const bits = new T.InstancedMesh(box, new T.MeshLambertMaterial({ transparent: true, opacity: 0.95 }), 260); bits.frustumCulled = false; bits.setColorAt(0, new T.Color()); scene.add(bits); const live = [];
    const puffs = new T.InstancedMesh(new T.IcosahedronGeometry(0.5, 1), new T.MeshLambertMaterial({ transparent: true, opacity: 0.28, depthWrite: false }), 60); puffs.frustumCulled = false; puffs.setColorAt(0, new T.Color()); scene.add(puffs); const smoke = [];
    const stains = new T.InstancedMesh(new T.CircleGeometry(0.5, 9).rotateX(-Math.PI / 2), new T.MeshLambertMaterial({ color: '#3d0f0b', transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 90); stains.count = 0; stains.frustumCulled = false; scene.add(stains); let stainN = 0;
    const tracers = Array.from({ length: 8 }, () => { const m = new T.Mesh(box, new T.MeshBasicMaterial({ color: '#ffe3a0', transparent: true, opacity: 0.8 })); m.visible = false; m.life = 0; scene.add(m); return m; }); let tn = 0;
    const star = new T.Mesh(new T.OctahedronGeometry(0.16, 0), new T.MeshBasicMaterial({ color: '#ffd77e' })); star.visible = false; scene.add(star); const flame = new T.Mesh(new T.ConeGeometry(0.16, 0.34, 6), new T.MeshBasicMaterial({ color: '#ff9a3c' })); flame.position.set(-14.16, 0.55, -10.2); scene.add(flame);
    const ring = (a, b, c, o) => { const m = new T.Mesh(new T.RingGeometry(a, b, 28).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.visible = false; m.renderOrder = 4; scene.add(m); return m; }; const spot = ring(0.5, 0.58, '#f2e6bf', 0.85), mark = ring(0.42, 0.5, '#ff5a3c', 0.9);
    const spray = (x, y, z, n, colour, dx, dz, sp) => { for (let i = 0; i < n && live.length < 250; i++) live.push({ x, y, z, vx: dx * sp + (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 3, vz: dz * sp + (Math.random() - 0.5) * 3, s: 0.04 + Math.random() * 0.07, t: 0.5 + Math.random() * 0.5, c: new T.Color(colour) }); };
    const puff = (x, y, z, c, s, t) => { if (smoke.length < 58) smoke.push({ x, y, z, s, t, T: t, c: new T.Color(c), v: 0.5 + Math.random() * 0.4 }); };
    const stain = (x, z, s) => { D.position.set(x + (Math.random() - 0.5) * 0.4, 0.035 + Math.random() * 0.012, z + (Math.random() - 0.5) * 0.4); D.rotation.set(0, Math.random() * 6, 0); D.scale.set(s, 1, s * (0.6 + Math.random() * 0.5)); D.updateMatrix(); stains.setMatrixAt(stainN++ % 90, D.matrix); stains.count = Math.min(90, stainN); stains.instanceMatrix.needsUpdate = true; };

    let shake = 0, recoil = 0, swing = 0, push = 0, phase = 0, smokeT = 0, W = 0, H = 0, ratio = 1, slow = 0, frames = 0; const eye = new T.Vector3(), focus = new T.Vector3(1.5, 0, -1), ray = new T.Raycaster(), plane = new T.Plane(new T.Vector3(0, 1, 0), 0), walk = {}, bones = hero.b;
    function events(s) {
      for (const e of s.events) {
        if (e.type === 'shot') { recoil = 1; shake = Math.max(shake, e.gun === 'rifle' ? 0.16 : 0.12); flash.intensity = 16; const y = (e.up ? M.TOWER.top : 0) + 1.32, sx = e.x + e.dx * 0.8, sz = e.z + e.dz * 0.8; flash.position.set(sx, y + 0.2, sz); star.position.set(sx, y, sz); star.rotation.set(Math.random() * 3, Math.random() * 3, 0); star.scale.setScalar(0.8 + Math.random() * 0.9); star.visible = true; star.life = 0.045;
          const t = tracers[tn++ % 8], l = Math.max(1, e.at - 0.8), y2 = e.hit || e.up ? 1.1 : y; t.position.set(sx + e.dx * l / 2, (y + y2) / 2, sz + e.dz * l / 2); t.scale.set(0.025, 0.025, l); t.lookAt(sx + e.dx * l, y2, sz + e.dz * l); t.visible = true; t.life = 0.05; spray(e.x, y, e.z, 1, '#c9a24a', e.dz, -e.dx, 1.6); if (!e.hit) spray(e.x + e.dx * e.at, 0.2, e.z + e.dz * e.at, 3, '#6b563c', 0, 0, 0); }
        else if (e.type === 'hit') { spray(e.x, 1.2, e.z, 7, '#6d120d', e.dx, e.dz, 3.5); if (Math.random() < 0.5) stain(e.x, e.z, 0.5); } else if (e.type === 'kill') { stain(e.x, e.z, 1.5); shake = Math.max(shake, 0.1); }
        else if (e.type === 'hurt') { shake = 0.5; spray(s.p.x, 1.2, s.p.z, 6, '#7d150f', 0, 0, 0); } else if (e.type === 'thud') spray(e.x, 1.1, e.z, 4, '#9f6a37', 0, 0, 0); else if (e.type === 'break') { spray(e.x, 1, e.z, 22, '#8a5a30', 0, 0, 0); puff(e.x, 0.6, e.z, '#8b7a5c', 1.4, 1.2); shake = Math.max(shake, 0.35); }
        else if (e.type === 'fix') spray(e.x, 1.1, e.z, 5, '#c79a5b', 0, 0, 0); else if (e.type === 'swing') swing = 1; else if (e.type === 'shove') push = 1; else if (e.type === 'step' && e.run) puff(s.p.x, 0.1, s.p.z, '#7d6c4e', 0.25, 0.5);
      }
    }
    function sunlight(s) {
      const h = s.hour, n = S.dark(s), day = 1 - n, a = clamp((h - 5) / 15, 0, 1), low = Math.pow(Math.abs(a - 0.5) * 2, 2.5) * day; // the sun by day, the moon by night
      const az = lerp(-0.9, 1.6, a), up = 0.75 + Math.sin(a * Math.PI) * 0.75, dir = n > 0.5 ? [0.45, 1.1, -0.35] : [Math.cos(az) * 0.9, up, -Math.sin(az) * 0.55 - 0.15]; focus.y = 0;
      const step = 54 / 2048 * 6; sun.target.position.set(Math.round(focus.x / step) * step, 0, Math.round(focus.z / step) * step); sun.position.copy(sun.target.position).add(new T.Vector3(...dir).normalize().multiplyScalar(55));
      sun.color.set('#fff0d6').lerp(new T.Color('#ff9a55'), low).lerp(new T.Color('#7f9fd0'), n); sun.intensity = lerp(3 - low, 0.75, n); sky.color.set('#c9d2cf').lerp(new T.Color('#4a618c'), n); sky.groundColor.set('#5a5238').lerp(new T.Color('#161a22'), n); sky.intensity = lerp(1.7, 0.75, n);
      scene.fog.color.set('#838974').lerp(new T.Color('#c08a5c'), low * 0.45).lerp(new T.Color('#10161f'), n); scene.background.copy(scene.fog.color); R.toneMappingExposure = lerp(1.75, 1.7, n);
      lamp.intensity = n > 0.25 ? 26 : 0; const f = 0.8 + Math.sin(time.value * 13) * 0.1 + Math.sin(time.value * 29) * 0.1; stove.intensity = s.stove > 0 ? 14 * f : 0; flame.visible = s.stove > 0; flame.scale.set(f, f * 1.1, f);
      torch.intensity = s.p.light ? lerp(4, 60, n) : 0; const p = s.p, y = p.up ? M.TOWER.top : 0; torch.position.set(p.x + Math.sin(p.dir) * 0.3, y + 1.5, p.z + Math.cos(p.dir) * 0.3); torch.target.position.set(p.x + Math.sin(p.dir) * 9, 0.4, p.z + Math.cos(p.dir) * 9);
    }
    function legs(b, ph, amp, sneak) { const a = Math.sin(ph), c = Math.sin(ph + Math.PI); b.thighL.rotation.x = -a * amp - sneak * 0.7; b.thighR.rotation.x = -c * amp - sneak * 0.7; b.shinL.rotation.x = Math.max(0, Math.cos(ph)) * amp * 1.3 + sneak * 1.1 + 0.05; b.shinR.rotation.x = Math.max(0, -Math.cos(ph)) * amp * 1.3 + sneak * 1.1 + 0.05; }
    function people(s, dt) {
      const p = s.p, b = bones, y = p.up ? M.TOWER.top + 0.08 : 0; hero.begin(); phase += dt * (p.moving > 0.2 ? 3 + p.moving * 1.75 : 0); const amp = p.moving > 0.2 ? clamp(p.moving / 5.2, 0.35, 1) * 0.85 : 0, sn = p.sneak ? 1 : 0, still = p.moving > 0.2 ? 0 : 1, breath = Math.sin(time.value * 2.2) * 0.012 * still;
      b.root.position.set(p.x, y, p.z); b.root.rotation.y = p.dir; b.body.rotation.set(0, 0, 0); b.body.position.y = 0; b.body.scale.setScalar(1.12); b.hips.position.y = 0.88 - sn * 0.24 + Math.abs(Math.sin(phase)) * amp * 0.05; legs(b, phase, amp, sn); recoil = Math.max(0, recoil - dt * 9); swing = Math.max(0, swing - dt * 2.6); push = Math.max(0, push - dt * 3.2);
      b.torso.rotation.set(0.06 + sn * 0.4 + amp * 0.12 + breath - recoil * 0.06, Math.sin(phase) * amp * 0.12, 0); b.head.rotation.set(-sn * 0.3 + breath, 0, 0); const armed = S.GUNS[s.gun].mag, busy = s.search || s.over;
      if (s.over || s.sleeping) { b.body.rotation.x = -Math.PI / 2; b.body.position.y = 0.2; b.hips.position.y = 0.4; for (const l of ['L', 'R']) { b['arm' + l].rotation.set(0.2, 0, l === 'L' ? 0.5 : -0.5); b['fore' + l].rotation.x = -0.3; b['thigh' + l].rotation.x = 0; } }
      else if (push > 0) { const k = Math.sin(push * Math.PI); for (const l of ['L', 'R']) { b['arm' + l].rotation.set(-1.45, 0, 0); b['fore' + l].rotation.x = -1.2 + k * 1.2; } b.torso.rotation.x += k * 0.25; }
      else if (busy) { b.torso.rotation.x = 0.65; const k = Math.sin(time.value * 14); b.armL.rotation.set(-1 + k * 0.25, 0, 0); b.armR.rotation.set(-1 - k * 0.25, 0, 0); b.foreL.rotation.x = b.foreR.rotation.x = -0.5; }
      else if (armed) { const load = s.load > 0 ? Math.sin(time.value * 9) * 0.3 : 0; b.torso.rotation.y += -0.32; b.armR.rotation.set(-0.95, 0.25, 0); b.foreR.rotation.x = -1.05; b.armL.rotation.set(-1.2 + load, -0.55, 0); b.foreL.rotation.x = -0.55 - load; }
      else { const k = swing > 0 ? smooth(1 - swing) : 0; b.armR.rotation.set(swing > 0 ? -2.6 + k * 2.4 : -0.7, swing > 0 ? 0.6 - k * 1.3 : 0, 0); b.foreR.rotation.x = -0.7 + k * 0.4; b.armL.rotation.set(Math.sin(phase) * amp * 0.8 - 0.1, 0, 0.08); b.foreL.rotation.x = -0.35; if (swing > 0) b.torso.rotation.y += 0.5 - k; }
      hero.add(); hero.end(); for (const g in guns) { const m = guns[g]; m.visible = g === s.gun && !busy && !s.sleeping; if (!m.visible) continue; if (g === 'bat') D.matrix.compose(new T.Vector3(0, -0.3, 0.02), new T.Quaternion().setFromEuler(new T.Euler(0.5, 0, 0)), new T.Vector3(1, 1, 1)); else D.matrix.compose(new T.Vector3(-0.1, 0.36, 0.3 - recoil * 0.07), new T.Quaternion().setFromEuler(new T.Euler(0.02 + (s.load > 0 ? 0.35 : 0), 0.32, 0)), new T.Vector3(1.15, 1.15, 1.15)); m.matrix.multiplyMatrices((g === 'bat' ? b.foreR : b.torso).matrixWorld, D.matrix); m.matrixWorld.copy(m.matrix); }

      horde.begin(); const z = horde.b, seen = new Set();
      for (const f of s.foes) {
        if (Math.abs(f.x - focus.x) + Math.abs(f.z - focus.z) > 62) continue; seen.add(f.id); const q = walk[f.id] || (walk[f.id] = { ph: f.look, x: f.x, z: f.z, sp: 0 }), v = Math.hypot(f.x - q.x, f.z - q.z) / Math.max(dt, 0.001); q.x = f.x; q.z = f.z; q.sp = lerp(q.sp, Math.min(v, 4), 0.2); q.ph += q.sp * dt * 3.4; const big = f.kind === 'brute' ? 1.42 : f.kind === 'runner' ? 1.05 : 1.12, a = clamp(q.sp / 2.6, 0, 1) * 0.6, lag = (f.look % 7) / 7;
        z.root.position.set(f.x, 0, f.z); z.root.rotation.y = f.dir; z.body.scale.set(big * (f.kind === 'brute' ? 1.15 : 1), big, big); z.hips.position.y = 0.86; legs(z, q.ph, a + 0.03, 0); z.thighR.rotation.x *= 0.6; z.body.rotation.set(0, 0, 0); z.body.position.y = 0;
        const sway = Math.sin(time.value * 1.3 + f.look), up = f.alert > 0 && !f.dead ? 1 : 0, hit = f.swing > 0 ? Math.sin(f.swing / 0.45 * Math.PI) : 0, fl = f.flinch > 0 ? 1 : 0; z.torso.rotation.set(0.2 + lag * 0.12 - fl * 0.5 + hit * 0.3 - (f.stun > 0 ? 0.45 : 0), sway * 0.1 + Math.sin(q.ph) * a * 0.2, sway * 0.07 + (lag - 0.5) * 0.2); z.head.rotation.set(-0.1 + lag * 0.2, sway * 0.2, (lag - 0.5) * 0.7);
        z.armL.rotation.set(up ? -1.35 - hit * 0.6 + sway * 0.1 : -0.15 + Math.sin(q.ph) * a * 0.5, 0, up ? 0 : 0.1); z.armR.rotation.set(up ? -1.1 - hit * 0.9 - sway * 0.12 : -0.1 - Math.sin(q.ph) * a * 0.5, 0, up ? 0 : -0.1); z.foreL.rotation.x = up ? -0.35 + hit * 0.3 : -0.3; z.foreR.rotation.x = up ? -0.5 + hit * 0.4 : -0.25;
        if (f.dead) { const k = smooth(clamp(f.dead * 2.6, 0, 1)), rel = f.fall - f.dir; z.body.rotation.set(Math.cos(rel) * k * 1.5, 0, -Math.sin(rel) * k * 1.5); z.body.position.y = 0.14 * k - (f.dead > 21 ? (f.dead - 21) * 0.09 : 0); for (const l of ['L', 'R']) { z['thigh' + l].rotation.x = (l === 'L' ? -0.4 : 0.1) * k; z['shin' + l].rotation.x = 0.5 * k; } }
        horde.add({ shirt: fl ? RED : f.kind === 'brute' ? GEAR : SHIRT[f.look % 8], pants: PANTS[f.look % 4], skin: fl ? RED : SKIN[f.look % 4] });
      }
      horde.end(); for (const id in walk) if (!seen.has(+id)) delete walk[id];
    }
    function small(s, dt) {
      for (let i = live.length - 1; i >= 0; i--) { const q = live[i]; q.t -= dt; q.vy -= 12 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; if (q.y < 0.04) { q.y = 0.04; q.vx *= 0.6; q.vz *= 0.6; q.vy = 0; } if (q.t <= 0) live.splice(i, 1); } live.forEach((q, i) => { D.position.set(q.x, q.y, q.z); D.rotation.set(q.x * 5, q.t * 9, 0); D.scale.setScalar(q.s * Math.min(1, q.t * 4)); D.updateMatrix(); bits.setMatrixAt(i, D.matrix); bits.setColorAt(i, q.c); }); bits.count = live.length; bits.instanceMatrix.needsUpdate = true; bits.instanceColor.needsUpdate = true;
      smokeT -= dt; if (smokeT <= 0) { smokeT = 0.35; if (s.stove > 0) puff(-14.7, 2.9, -10.2, '#75736e', 0.35, 3); if (s.drop) puff(s.drop.x, 1, s.drop.z, '#b8452a', 0.6, 4.5); }
      for (let i = smoke.length - 1; i >= 0; i--) { const q = smoke[i]; q.t -= dt; q.y += q.v * dt; q.x += dt * 0.25; if (q.t <= 0) smoke.splice(i, 1); } smoke.forEach((q, i) => { const k = 1 - q.t / q.T; D.position.set(q.x, q.y, q.z); D.rotation.set(0, i, 0); D.scale.setScalar(q.s * (0.6 + k * 2.4) * Math.min(1, q.t * 1.5)); D.updateMatrix(); puffs.setMatrixAt(i, D.matrix); puffs.setColorAt(i, q.c); }); puffs.count = smoke.length; puffs.instanceMatrix.needsUpdate = true; puffs.instanceColor.needsUpdate = true;
      for (const t of tracers) if (t.visible && (t.life -= dt) <= 0) t.visible = false; if (star.visible && (star.life -= dt) <= 0) star.visible = false; flash.intensity = Math.max(0, flash.intensity - dt * 220);
      for (const i in gates) { const g = gates[i], broken = s.walls[i] <= 0, to = s.open[i] ? 1 : 0; g.a += clamp(to - g.a, -dt * 2.5, dt * 2.5); const a = smooth(g.a) * 1.65, d = g.w.z < 0 ? 1 : -1; g.l.rotation.set(broken ? 1.5 : 0, broken ? 0.2 : a * -d, 0); g.r.rotation.set(broken ? -1.5 : 0, broken ? 0.2 : a * d, 0); g.l.position.y = g.r.position.y = broken ? 0.1 : 0; }
      tower.rotation.z = (400 - s.tower) / 400 * 0.05; tower.scale.y = s.tower > 0 ? 1 : 0.28; drop.visible = !!s.drop; if (s.drop) drop.position.set(s.drop.x, 0, s.drop.z);
    }
    function size() { const w = canvas.clientWidth, h = canvas.clientHeight; if (w === W && h === H) return; W = w; H = h; R.setPixelRatio(Math.min(root.devicePixelRatio || 1, 1.8) * ratio); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    function draw(s, dt, view) {
      size(); time.value += dt; events(s); const p = s.p, v = view || {}, dist = (W > H ? 50 : 56) * (v.far ? 1.45 : 1), k = 1 - Math.exp(-dt * 6), ahead = s.target && !s.over ? 1.6 : 0.8, oy = p.up ? 3 : 0.8; focus.x = lerp(focus.x, p.x + Math.sin(p.dir) * ahead, k); focus.z = lerp(focus.z, p.z + Math.cos(p.dir) * ahead, k); if (Math.hypot(focus.x - p.x, focus.z - p.z) > 12) focus.set(p.x, 0, p.z);
      walls(s); sunlight(s); people(s, dt); small(s, dt); shake = Math.max(0, shake - dt * 1.6); const q = shake * shake * (v.calm ? 0 : 1), jx = Math.sin(time.value * 71) * q, jy = Math.sin(time.value * 93) * q;
      eye.set(focus.x + jx, oy + jy, focus.z - jx); cam.position.set(eye.x + dist * 0.53, eye.y + dist * 0.66, eye.z + dist * 0.53); cam.lookAt(eye);
      const o = v.option; spot.visible = !!o && !p.up; if (o) { spot.position.set(o.x, 0.07, o.z); spot.scale.setScalar(1 + Math.sin(time.value * 5) * 0.08); if (o.kind === 'search' && s.search) spot.visible = false; } const t = s.target; mark.visible = !!t && !t.dead && s.gun !== 'bat'; if (t) { mark.position.set(t.x, 0.08, t.z); mark.scale.setScalar(t.kind === 'brute' ? 1.5 : 1.15); }
      R.render(scene, cam);
      if (dt > 0 && dt < 0.2) { slow = lerp(slow, dt, 0.03); if (++frames > 150 && slow > 0.03 && ratio > 0.55) { ratio *= 0.82; frames = 0; W = 0; } } // a slow phone gets a softer picture, not a slower game
    }
    function pointAt(x, y) { const b = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2), cam); plane.constant = -1; const o = new T.Vector3(); return ray.ray.intersectPlane(plane, o) ? { x: o.x, z: o.z } : null; }
    function screenOf(x, y, z) { const v = new T.Vector3(x, y, z).project(cam); return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H }; }
    return { draw, pointAt, screenOf, info: R.info, jump(s) { focus.set(s.p.x, 0, s.p.z); wallSig = ''; } };
  }
  root.FScene = { make, Crowd, grime, groundTexture, NOISE, time };
})(this);
