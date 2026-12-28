// The fern field: thousands of real ferns in two draw calls. The graphics chip gets one fern close by and one lighter fern for farther off, and a short list of places (8 numbers for each fern); it turns, sizes, tints, sways and bends every one of them itself.
import * as T from './lib/three.module.min.js';
const { P } = window, TAU = Math.PI * 2;
export const FERNS = 6000;
// one fern: arching fronds round a middle. position = (along the frond, across it, which frond), so the shader can build the curve
const fern = (fronds, segs) => { const p = [], ix = []; for (let f = 0; f < fronds; f++) { const b = p.length / 3; for (let i = 0; i <= segs; i++) for (const q of [-1, 1]) p.push(i / segs, q, (f + (f % 2) * .18) / fronds); for (let i = 0; i < segs; i++) { const k = b + i * 2; ix.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } } return [new T.Float32BufferAttribute(p, 3), ix]; };
export const fernVertex = /* glsl */`attribute vec4 at, how; uniform float time, back; uniform vec2 turn; uniform vec4 me; varying vec2 vU; varying vec3 vN, vW, vC; varying float vT; void main() {
  float u = position.x, a = position.z * 6.28319 + how.y, s1 = fract(at.w * 17.3 + position.z * 7.7), len = how.x * (.78 + .3 * s1), up = how.x * (.62 + .36 * fract(s1 * 9.1)); vec2 d = vec2(cos(a), sin(a)), e = vec2(-d.y, d.x);
  // the curve of a frond, and how steep it is there
  float y = up * (sin(u * 2.1) - .34 * u * u), dy = up * (2.1 * cos(u * 2.1) - .68 * u); vec3 w = at.xyz + vec3(d.x * len * u, y, d.y * len * u); w.xz += e * position.y * how.x * .23;
  float t = u * u; w.x += (sin(time * 1.2 + at.x * .5 + at.z * .23) + .5 * sin(time * 2.9 + at.x * 1.7 + s1 * 6.)) * .09 * t * how.x; w.z += cos(time * 1.05 + at.z * .4 + s1 * 4.) * .06 * t * how.x;
  // your dinosaur pushes them aside
  vec2 o = at.xz - me.xz; float r = length(o), k = max(0., 1. - r / (me.w * .16 + .25)); w.xz += o / (r + .01) * k * u * (.1 + me.w * .1); w.y -= (w.y - at.y) * min(k * 1.5, .85);
  // what stands between the camera and you becomes thin
  vec2 to = vec2(-turn.y, turn.x); float hi = dot(o, to); vT = smoothstep(me.w * .16 + .5, me.w * .1, abs(dot(o, turn))) * smoothstep(-.1, me.w * .06, hi) * back;
  vU = vec2(.5 + position.y * .49, .99 - u * .98) * .25; vN = normalize(vec3(-d.x * dy, len, -d.y * dy) + vec3(e.x, 0., e.y) * position.y * .35 * len); vC = mix(mix(vec3(.62, .9, .66), vec3(1.0, 1.08, .62), how.z), vec3(1.5, .82, .46), how.w) * (.5 + .62 * u); vW = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`;
export const fernFragment = /* glsl */`uniform sampler2D sheet; uniform vec3 hole; uniform float back; varying vec2 vU; varying vec3 vN, vW, vC; varying float vT; void main() { vec4 t = texture2D(sheet, vU); float b = bayer(gl_FragCoord.xy); if (t.a < .4 || vT * .9 > b || back > .5 && distance(vW, cameraPosition) < hole.z * .3 * (.7 + .6 * b)) discard;
  vec3 n = normalize(vN); if (n.y < 0.) n = -n; gl_FragColor = vec4(lit(t.rgb / max(t.a, .5) * vC, normalize(n + vec3(0., .5, 0.)), vW, 1.) + leafLight(t.rgb / max(t.a, .5) * vC, n, vW, .8), 240. / 255.); }`;
export class Ferns {
  constructor(mat) { this.parts = [[7, 3, 600], [4, 2, FERNS]].map(([f, s, max]) => { const g = new T.InstancedBufferGeometry(), [p, ix] = fern(f, s), a = {}; g.setAttribute('position', p); g.setIndex(ix); for (const k of ['at', 'how']) { a[k] = new T.InstancedBufferAttribute(new Float32Array(max * 4), 4); a[k].setUsage(T.DynamicDrawUsage); g.setAttribute(k, a[k]); } g.instanceCount = 0; const mesh = new T.Mesh(g, mat); mesh.frustumCulled = false; mesh.visible = false; return { g, a, max, mesh, n: 0 }; }); this.cells = new Map(); this.tag = ''; }
  get n() { return this.parts[0].n + this.parts[1].n; }
  clear() { for (const q of this.parts) { q.n = 0; q.g.instanceCount = 0; q.mesh.visible = false; } }
  // rings of places round (ax, ay), nearest first, until there are enough. grow(u, v, st) says what stands at a place; sees(dx, dy) says if it can be in the picture
  sow(ax, ay, st, R, want, tag, sees, grow) {
    if (tag !== this.tag || this.cells.size > 60000) { this.cells.clear(); this.tag = tag; } this.clear(); const [A, B] = this.parts, u0 = Math.round(ax / st), v0 = Math.round(ay / st), Q = Math.ceil(R / st); let n = 0;
    const one = (u, v) => { if (n >= want || !sees((u + .5) * st - ax, (v + .5) * st - ay)) return; const key = u * 100003 + v; let t = this.cells.get(key); if (t === undefined) this.cells.set(key, t = grow(u, v, st)); if (!t) return; const q = A.n < A.max ? A : B, o = q.n++ * 4; q.a.at.array.set(t.at, o); q.a.how.array.set(t.how, o); n++; };
    one(u0, v0); for (let r = 1; r <= Q && n < want; r++) { for (let i = -r; i < r; i++) { one(u0 + i, v0 - r); one(u0 + r, v0 + i); one(u0 - i, v0 + r); one(u0 - r, v0 - i); } }
    for (const q of this.parts) { q.g.instanceCount = q.n; q.mesh.visible = q.n > 0; for (const k in q.a) { q.a[k].clearUpdateRanges(); q.a[k].addUpdateRange(0, q.n * 4); q.a[k].needsUpdate = true; } }
  }
}
