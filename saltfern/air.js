// Shader parts for the air and for light that goes through things. The last pass in view.js uses `air`, every light uses `through`.
// The sky is computed, not painted: small molecules throw blue light about in all directions (Rayleigh), dust and drops throw white light forward, near the sun (Mie). A low sun has a long way through the air and arrives red.
export const air = /* glsl */`const vec3 RAY = vec3(.032, .074, .182); const float MIE = .02;
  float toSun(float mu, float g) { return (1. - g * g) / pow(1. + g * g - 2. * g * mu, 1.5); }
  vec3 heavens(vec3 r, vec3 s, float night) { float mu = dot(r, s), way = 1. / (max(r.y, 0.) + .14); vec3 there = exp(-(RAY + MIE) * 1.1 / (max(s.y, 0.) + .12)), out_ = 1. - exp(-(RAY + MIE) * way); vec3 c = there * out_ * (RAY * 3.3 * .75 * (1. + mu * mu) + MIE * min(toSun(mu, .74), 14.) * 1.1) / (RAY + MIE); c = mix(c, there * vec3(.5, .56, .55), exp(-max(r.y, 0.) * 7.) * .75); return pow(mix(c, vec3(.004, .008, .022) * (1. + 2. * exp(-r.y * 4.)), night), vec3(1. / 2.2)); }
  // fog with a body: it drifts at two speeds and its shape changes with height
  float fogAt(vec3 w) { vec2 d = time * vec2(.16, .07); float a = texture2D(veil, (w.xz + d + w.y * vec2(1.7, -1.1)) / 74.).g, b = texture2D(veil, (w.xz - d * 1.6 + w.y * vec2(-.8, 1.3)) / 23.).r; return smoothstep(.47, .6, a * .72 + b * .3); }
  // does the sun reach this place in the air? asks the shadow map once
  uniform sampler2DShadow sunMap; uniform mat4 castM; uniform vec4 castK; float shaft(vec3 w) { if (castK.x <= 0.) return 1.; vec4 q = castM * vec4(w, 1.); vec3 p = q.xyz * .5 + .5; vec2 e = abs(p.xy - .5); if (max(e.x, e.y) > .5 || p.z >= 1.) return 1.; return mix(1., texture(sunMap, p), castK.x * smoothstep(.5, .42, max(e.x, e.y))); }
  // the curve of a film: dark parts keep their depth, bright parts roll off softly and never burn out
  vec3 film(vec3 c) { vec3 x = pow(max(c, 0.), vec3(2.2)) * 1.08; return pow(clamp(x * (2.51 * x + .03) / (x * (2.43 * x + .59) + .14), 0., 1.), vec3(1. / 2.2)); }`;
export const through = /* glsl */`
// light that enters a leaf at the back and comes out green and warm in front, strongest when you look towards the sun
vec3 leafLight(vec3 c, vec3 n, vec3 w, float thin) { vec3 L = normalize(sun), v = normalize(w - cameraPosition); float a = max(0., -dot(n, L)), b = max(0., dot(v, normalize(L - n * .3))); return c * vec3(1.2, 1.35, .5) * day * thin * sunlit(w, n) * (dap > .5 ? .3 + 1. * gap(w) : 1.) * (.3 * a + 1.5 * b * b) * smoothstep(-.2, .1, w.y); }
// the same in skin: a warm edge where light turns into shade, and sails, frills and plates glow when the sun is behind them
vec3 skinLight(vec3 c, vec3 n, vec3 w, float thin) { vec3 L = normalize(sun), v = normalize(w - cameraPosition); float d = dot(n, L), edge = exp(-pow((d - .02) / .2, 2.)) * .22 * sunlit(w, n), g = dap > .5 ? .3 + 1. * gap(w) : 1.; vec3 o = c * vec3(1., .34, .2) * edge; if (thin > .01) { float b = max(0., dot(v, L)); o += c * vec3(1.5, .72, .4) * thin * reach(w + L * .16 * me.w) * (.55 * max(0., -d) + 1.1 * b * b); } return o * day * g; }`;
