// Everything that moves is drawn from a few shapes, written afresh each frame: six draw calls for all people, animals and the beast.
import * as T from './lib/three.module.min.js';
export const NOISE = `float h3(vec3 p){ p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;
// Lambert with brushed colour, a cool rim, and snow lying on whatever faces up.
export function paint(o = {}) {
  const m = new T.MeshLambertMaterial({ vertexColors: !!o.vc, side: o.two ? T.DoubleSide : T.FrontSide }), f = (o.freq || 2.2).toFixed(2), snow = (o.snow || 0).toFixed(2), rough = (o.rough ?? .34).toFixed(2);
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO, vN2;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vO = position; vec3 wn = normal;
      #ifdef USE_INSTANCING
        wn = mat3(instanceMatrix) * wn; vO += instanceMatrix[3].xyz * .0;
      #endif
      vN2 = normalize(mat3(modelMatrix) * wn);`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vO, vN2; ${NOISE}`).replace('#include <color_fragment>', `#include <color_fragment>
      float br = n3(vO * ${f}) * .6 + n3(vO * vec3(${f}, ${f} * .4, ${f}) * 3.1) * .4;
      diffuseColor.rgb *= 1. - ${rough} * .5 + br * ${rough};
      float sn = smoothstep(.42, .72, vN2.y + (br - .5) * .55) * ${snow};
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .87, .94), sn);`)
      .replace('#include <opaque_fragment>', `float rim = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.); outgoingLight += vec3(.35, .5, .7) * rim * .16 * (.3 + outgoingLight.b);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => f + snow + rough; return m;
}
const cols = {}; export const col = h => cols[h] || (cols[h] = new T.Color(h));
// One geometry from many coloured pieces.
export function merge(list) {
  const P = [], N = [], C = []; const v = new T.Vector3();
  for (const [geo, c, m] of list) { const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, k = col(c), nm = new T.Matrix3().getNormalMatrix(m); for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(m); P.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N.push(v.x, v.y, v.z); C.push(k.r, k.g, k.b); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('color', new T.Float32BufferAttribute(C, 3)); return g;
}
const E = new T.Euler(), Q = new T.Quaternion(), V1 = new T.Vector3(), V2 = new T.Vector3(), V3 = new T.Vector3(), UP = new T.Vector3(0, 1, 0);
export const mat = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new T.Vector3(sx, sy, sz));

export function makeParts(scene) {
  const lathe = pts => new T.LatheGeometry(pts.map(p => new T.Vector2(...p)), 10), solid = paint({ freq: 3 }), glow = new T.MeshBasicMaterial({ fog: false }), veil = new T.MeshBasicMaterial({ transparent: true, opacity: .55, depthWrite: false, blending: T.AdditiveBlending, fog: false });
  const shape = { ball: [new T.IcosahedronGeometry(1, 2), 620, solid], limb: [lathe([[0, -.5], [.7, -.47], [1, -.36], [1, .36], [.7, .47], [0, .5]]), 420, solid], cone: [lathe([[0, -.5], [1, -.5], [.55, 0], [0, .5]]), 260, solid], box: [new T.BoxGeometry(1, 1, 1), 160, solid], lit: [new T.IcosahedronGeometry(1, 1), 120, glow], fire: [lathe([[0, -.5], [.75, -.36], [1, -.12], [.6, .16], [.22, .38], [0, .5]]), 60, veil], ring: [new T.RingGeometry(.86, 1, 36).rotateX(-Math.PI / 2), 40, new T.MeshBasicMaterial({ transparent: true, opacity: .75, depthWrite: false, fog: false })], here: [new T.RingGeometry(.8, 1, 24).rotateX(-Math.PI / 2), 2, new T.MeshBasicMaterial({ transparent: true, opacity: .5, depthWrite: false, depthTest: false, fog: false })] };
  const S = {}; for (const k in shape) { const [g, n, m] = shape[k], I = new T.InstancedMesh(g, m, n); I.frustumCulled = false; I.castShadow = m === solid; I.receiveShadow = m === solid; I.setColorAt(0, col('#fff')); I.count = 0; scene.add(I); S[k] = { I, n, i: 0 }; }
  const B = new T.Matrix4(), M = new T.Matrix4(); let tint = null, tk = 0; const tmp = new T.Color();
  const put = (k, c) => { const s = S[k]; if (s.i >= s.n) return; M.premultiply(B); s.I.setMatrixAt(s.i, M); let k2 = typeof c === 'string' ? col(c) : c; if (tint && tk > 0) k2 = tmp.copy(k2).lerp(tint, tk); s.I.setColorAt(s.i++, k2); };
  const P = {
    begin() { for (const k in S) S[k].i = 0; },
    end() { for (const k in S) { const s = S[k]; s.I.count = s.i; s.I.instanceMatrix.needsUpdate = true; s.I.instanceColor.needsUpdate = true; } },
    at(x, y, z, yaw = 0, k = 1, pitch = 0, roll = 0) { B.compose(V1.set(x, y, z), Q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ')), V2.set(k, k, k)); return P; },
    tint(c, k) { tint = c && col(c); tk = k; return P; },
    any(kind, x, y, z, sx, sy, sz, c, rx = 0, ry = 0, rz = 0) { M.compose(V1.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), V2.set(sx, sy, sz)); put(kind, c); },
    ball(x, y, z, r, c, ry = r, rz = r) { P.any('ball', x, y, z, r, ry, rz, c); }, lit(x, y, z, r, c, ry = r, rz = r) { P.any('lit', x, y, z, r, ry, rz, c); }, box: (...a) => P.any('box', ...a), ring(x, y, z, r, c) { P.any('ring', x, y, z, r, 1, r, c); },
    span(kind, a, b, r, c, flat = 1) { V1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); const l = V1.length() || 1e-3; Q.setFromUnitVectors(UP, V1.divideScalar(l)); M.compose(V3.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), Q, V2.set(r, l + (kind === 'limb' ? r * .5 : 0), r * flat)); put(kind, c); },
    limb(a, b, r, c, flat) { P.span('limb', a, b, r, c, flat); }, cone(a, b, r, c, flat) { P.span('cone', a, b, r, c, flat); }, fire(a, b, r, c) { P.span('fire', a, b, r, c); },
  }; return P;
}
