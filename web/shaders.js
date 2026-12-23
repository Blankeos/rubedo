// The shaders, in GLSL ES 3.00. Everything here is looks; the cube itself lives in the Blood module.

const COMMON = `
precision highp float;
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x), mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.; a *= .5; } return s; }

// What glossy things see around them: a soft light overhead, a red horizon, the pool below.
vec3 env(vec3 d) {
  float box = smoothstep(.45, .95, d.y) * smoothstep(.9, .15, abs(d.x + .15));
  vec3 c = vec3(1., .95, .9) * box * 2.4;
  c += vec3(1., .93, .85) * smoothstep(.12, .0, abs(d.y - .32)) * smoothstep(.2, .9, d.z) * .7;
  c += vec3(.9, .06, .04) * pow(max(0., 1. - abs(d.y + .12)), 6.) * .5;
  c += vec3(.04, .06, .11) * max(0., d.y) * .7;
  c += vec3(.3, .012, .012) * max(0., -d.y);
  return c;
}

// The empty dark behind everything.
vec3 sky(vec3 d, float time, float beat) {
  vec3 c = vec3(.006, .004, .006);
  c += vec3(.3, .014, .022) * exp(-abs(d.y + .02) * 9.) * (.16 + .1 * beat);
  float mist = fbm(d.xz / (.35 + abs(d.y)) * 1.4 + vec2(time * .012, 0.));
  c += vec3(.07, .008, .014) * mist * smoothstep(-.05, .5, d.y) * .3;
  return c;
}
`;

export const CUBIE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aOffset;
layout(location=3) in vec3 aColA;
layout(location=4) in vec3 aColB;
uniform mat4 uView;
uniform vec3 uTurnAxis;
uniform float uTurnAngle;
uniform float uMirror;
uniform float uFloor;
out vec3 vLocal;
out vec3 vNormal;
out vec3 vWorld;
out vec3 vOffset;
out vec3 vColA;
out vec3 vColB;
out vec3 vDown;
out float vHeight;
vec3 rot(vec3 v, vec3 k, float a) { float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1. - c); }
void main() {
  vec3 p = aOffset + aPos * .482;
  vec3 n = aNormal;
  vec3 down = vec3(0., -1., 0.);
  if (dot(aOffset, uTurnAxis) > .5) {
    p = rot(p, uTurnAxis, uTurnAngle);
    n = rot(n, uTurnAxis, uTurnAngle);
    down = rot(down, uTurnAxis, -uTurnAngle);
  }
  vHeight = p.y;
  if (uMirror < 0.) { p.y = 2. * uFloor - p.y; n.y = -n.y; }
  vLocal = aPos; vNormal = n; vWorld = p; vOffset = aOffset; vColA = aColA; vColB = aColB; vDown = down;
  gl_Position = uView * vec4(p, 1.);
}`;

export const CUBIE_FS = `#version 300 es
${COMMON}
in vec3 vLocal;
in vec3 vNormal;
in vec3 vWorld;
in vec3 vOffset;
in vec3 vColA;
in vec3 vColB;
in vec3 vDown;
in float vHeight;
uniform vec3 uEye;
uniform float uTime, uBeat, uFlood, uSlosh, uSway, uHint, uPatterns, uMirror, uFloor, uSince;
out vec4 frag;

const vec3 PALETTE[6] = vec3[6](
  vec3(.6, .55, .44),    // bone
  vec3(.60, .012, .028), // blood
  vec3(.035, .16, .66),  // vein
  vec3(.86, .46, .012),  // plasma
  vec3(.03, .36, .13),   // bile
  vec3(.34, .04, .46)    // bruise
);

float roundBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }

// A quiet mark for each colour, for eyes that cannot tell the colours apart.
float mark(int id, vec2 uv) {
  float d;
  if (id == 0) d = abs(length(uv) - .3) - .045;                                  // ring
  else if (id == 1) d = length(uv) - .2;                                         // dot
  else if (id == 2) d = min(roundBox(uv, vec2(.36, .05), .04), roundBox(uv, vec2(.05, .36), .04)); // plus
  else if (id == 3) d = roundBox(uv, vec2(.36, .06), .05);                        // bar
  else if (id == 4) d = min(roundBox(uv - vec2(0., .16), vec2(.34, .045), .04), roundBox(uv + vec2(0., .16), vec2(.34, .045), .04)); // two bars
  else d = max(abs(uv.x) + abs(uv.y) - .36, -(abs(uv.x) + abs(uv.y) - .24));      // diamond
  return smoothstep(.02, -.02, d);
}

void main() {
  if (uMirror < 0. && vHeight < uFloor) discard;
  vec3 a = abs(vLocal);
  int face; vec2 uv; vec2 g;
  if (a.x > a.y && a.x > a.z) { face = vLocal.x > 0. ? 1 : 4; uv = vLocal.zy; g = vDown.zy; }
  else if (a.y > a.z) { face = vLocal.y > 0. ? 0 : 3; uv = vLocal.xz; g = vDown.xz; }
  else { face = vLocal.z > 0. ? 2 : 5; uv = vLocal.xy; g = vDown.xy; }
  float idf = face == 0 ? vColA.x : face == 1 ? vColA.y : face == 2 ? vColA.z : face == 3 ? vColB.x : face == 4 ? vColB.y : vColB.z;
  int id = int(idf + .5);
  float flat_ = max(a.x, max(a.y, a.z));

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uEye - vWorld);
  vec3 L = normalize(vec3(.42, .8, .5));
  vec3 R = reflect(-V, N);
  float ndv = max(dot(N, V), 0.);
  float fres = pow(1. - ndv, 5.);
  float ndl = max(dot(N, L), 0.);
  float spec = pow(max(dot(normalize(L + V), N), 0.), 90.);

  // The body: something between obsidian and dried blood.
  vec3 col = vec3(.02, .013, .016) * (ndl * 1.6 + .35);
  col += env(R) * (.045 + .5 * fres) + spec * .9;
  col += vec3(.5, .02, .02) * max(-N.y, 0.) * .05;

  float edge = roundBox(uv, vec2(.8), .2);
  float aa = fwidth(edge) * 1.2 + .004;
  float sticker = (id < 6 && flat_ > .93) ? smoothstep(aa, -aa, edge) : 0.;

  if (id >= 6) {
    // Inside faces: wet and lit from within. They show in the seams, and when a layer turns.
    float veins = fbm(uv * 3. + vOffset.xy * 7. + vOffset.z * 3.);
    veins = smoothstep(.35, .7, veins);
    float pulse = .12 + .55 * uBeat + 1.6 * uFlood;
    col += vec3(1., .05, .035) * (.25 + .75 * veins) * pulse * smoothstep(.6, 1., flat_) * 1.25;
  }

  if (sticker > 0.) {
    vec3 base = PALETTE[id];
    // The sticker is a shallow well of liquid under glass. Its surface tips with every turn.
    float lean = length(g);
    vec2 gd = lean > .001 ? g / lean : vec2(0., -1.);
    vec2 side = vec2(-gd.y, gd.x);
    float along = dot(uv, gd) * lean;
    float across = dot(uv, side);
    float wave = sin(across * 7. + uTime * 2.3 + vOffset.x * 3.) * .018 * (1. + 6. * abs(uSlosh));
    float level = along + .4 + across * (uSlosh * .55 + uSway * .25) * lean + wave + (1. - lean) * .6;
    float wet = smoothstep(-.02, .02, level);
    float line = smoothstep(.05, .0, abs(level)) * lean;

    float depth = fbm(uv * 4. + vec2(0., -uTime * .12) + vOffset.xy * 5.);
    vec3 liquid = base * (.72 + .36 * depth);
    vec3 dry = mix(base, vec3(dot(base, vec3(.33))), .2) * 1.22 + vec3(.012);
    vec3 s = mix(dry, liquid, wet);
    s += base * line * .9 + vec3(line) * .06;

    // Lit, with a little light coming back up through the liquid.
    vec3 lit = s * (ndl * .95 + .22) + s * .15 * (1. - ndv);
    // Glass on top.
    lit += min(env(R), vec3(1.2)) * (.05 + .32 * fres) + spec * 1.3;
    // Rounded rim of the well.
    float rim = smoothstep(-.16, 0., edge);
    lit *= 1. - .45 * rim;

    if (uPatterns > .5) lit = mix(lit, lit * .42 + vec3(.01), mark(id, uv) * .85);

    // A hinted face glows, breathing.
    if (uHint > -.5) {
      int h = int(uHint + .5);
      vec3 hn = h == 0 ? vec3(0, 1, 0) : h == 1 ? vec3(1, 0, 0) : h == 2 ? vec3(0, 0, 1) : h == 3 ? vec3(0, -1, 0) : h == 4 ? vec3(-1, 0, 0) : vec3(0, 0, -1);
      if (dot(vOffset, hn) > .5) {
        float breathe = .5 + .5 * sin(uTime * 5.);
        float halo = smoothstep(-.22, 0., edge);
        lit += (vec3(1., .85, .7) * halo * (.7 + 1.3 * breathe)) * (face == h ? 1. : .55);
      }
    }
    // When it comes right, every well lights up.
    lit += base * uFlood * (.55 + .25 * sin(uTime * 9. + vOffset.y * 2.));
    col = mix(col, lit, sticker);
  }

  if (uMirror < 0.) col *= smoothstep(uFloor - .1, uFloor + 2.6, vHeight) * .9 + .1;
  frag = vec4(col, 1.);
}`;

export const FLOOR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform mat4 uView;
uniform float uFloor;
out vec3 vWorld;
void main() {
  vWorld = vec3(aPos.x * 60., uFloor, aPos.y * 60.);
  gl_Position = uView * vec4(vWorld, 1.);
}`;

export const FLOOR_FS = `#version 300 es
${COMMON}
in vec3 vWorld;
uniform vec3 uEye;
uniform vec2 uRes;
uniform sampler2D uRefl;
uniform float uTime, uBeat, uFlood, uSince, uHasRefl, uCalm;
uniform vec4 uRip[8];
out vec4 frag;
void main() {
  vec2 p = vWorld.xz;
  vec3 V = normalize(uEye - vWorld);
  float far = length(p);

  // The pool's surface: rings from each drop, a slow swell, and the wave when the cube comes right.
  vec2 grad = vec2(0.);
  float glow = 0.;
  for (int i = 0; i < 8; i++) {
    vec4 r = uRip[i];
    if (r.w > 0.) {
      vec2 d = p - r.xy;
      float l = length(d) + .0001;
      float x = l - r.z * 2.4;
      float e = exp(-x * x * 2.6) * exp(-r.z * 1.25) * r.w * 9.;
      grad += d / l * cos(x * 8.) * e;
      glow += e * .12 * max(0., 1. - r.z * 2.);
    }
  }
  float calm = 1. - uCalm;
  grad += vec2(noise(p * .9 + uTime * .22) - .5, noise(p * .9 + 9. - uTime * .19) - .5) * (.5 + .5 * uBeat) * calm;
  float front = uSince * 7.;
  float shock = exp(-pow(far - front, 2.) * .9) * exp(-uSince * .5) * step(uSince, 12.);
  grad += (p / (far + .001)) * cos((far - front) * 3.) * shock * 4.;

  vec3 N = normalize(vec3(-grad.x * .11, 1., -grad.y * .11));
  float fres = .035 + .965 * pow(1. - max(dot(V, N), 0.), 5.);
  vec3 R = reflect(-V, N);

  vec3 deep = vec3(.05, .0015, .004);
  vec3 col = deep * (.4 + .25 * uBeat + 1.5 * uFlood);
  vec2 suv = gl_FragCoord.xy / uRes + N.xz * vec2(.05, .1);
  vec3 mirror = texture(uRefl, suv).rgb * uHasRefl;
  col += mirror * (.22 + .78 * fres) * .9;
  col += sky(R, uTime, uBeat) * fres * 1.3;
  col += vec3(1., .9, .8) * pow(max(dot(R, normalize(vec3(.42, .8, .5))), 0.), 300.) * 2.;
  col += vec3(.9, .04, .03) * (glow + shock * .9);

  // The cube's shadow, and the dark where the pool runs out.
  col *= 1. - .6 * smoothstep(3.6, .4, far) * (1. - .7 * uFlood);
  col = mix(col, sky(normalize(vWorld - uEye), uTime, uBeat), smoothstep(6., 22., far));
  frag = vec4(col, 1.);
}`;

export const SKY_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
uniform mat4 uInverse;
out vec3 vFar;
void main() {
  vec4 w = uInverse * vec4(aPos, 1., 1.);
  vFar = w.xyz / w.w;
  gl_Position = vec4(aPos, .9999, 1.);
}`;

export const SKY_FS = `#version 300 es
${COMMON}
in vec3 vFar;
uniform vec3 uEye;
uniform float uTime, uBeat;
out vec4 frag;
void main() { frag = vec4(sky(normalize(vFar - uEye), uTime, uBeat), 1.); }`;

export const DROP_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
layout(location=1) in vec4 aDrop;
uniform mat4 uView;
uniform vec3 uRight, uUp;
uniform float uMirror, uFloor;
out vec2 vUv;
out float vHeight;
void main() {
  vec3 c = aDrop.xyz;
  vHeight = c.y;
  vec3 up = uUp;
  if (uMirror < 0.) { c.y = 2. * uFloor - c.y; up.y = -up.y; }
  vec3 p = c + (uRight * aPos.x + up * aPos.y * 1.25) * aDrop.w;
  vUv = aPos;
  gl_Position = aDrop.w > 0. ? uView * vec4(p, 1.) : vec4(2., 2., 2., 1.);
}`;

export const DROP_FS = `#version 300 es
${COMMON}
in vec2 vUv;
in float vHeight;
uniform float uMirror, uFloor;
out vec4 frag;
void main() {
  // A teardrop: round below, drawn out above.
  vec2 q = vUv; q.x *= 1. + .55 * smoothstep(-.2, 1., q.y);
  float r = dot(q, q);
  if (r > 1. || (uMirror < 0. && vHeight < uFloor)) discard;
  vec3 n = vec3(q, sqrt(1. - r));
  vec3 col = vec3(.34, .008, .016) * (.35 + .8 * max(dot(n, normalize(vec3(.4, .7, .6))), 0.));
  col += env(reflect(vec3(0., 0., -1.), n)) * (.12 + .7 * pow(1. - n.z, 3.));
  col += vec3(1.) * pow(max(dot(n, normalize(vec3(.35, .6, .72))), 0.), 60.) * 1.6;
  frag = vec4(col, 1.);
}`;

export const QUAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * .5 + .5; gl_Position = vec4(aPos, 0., 1.); }`;

// Bloom, down: keep only what is bright on the first step, then shrink softly.
export const DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uFirst;
out vec4 frag;
vec3 bright(vec3 c) { float l = max(c.r, max(c.g, c.b)); return c * smoothstep(.75, 1.7, l); }
void main() {
  vec3 a = texture(uTex, vUv + uTexel * vec2(-1., -1.)).rgb;
  vec3 b = texture(uTex, vUv + uTexel * vec2(1., -1.)).rgb;
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1., 1.)).rgb;
  vec3 d = texture(uTex, vUv + uTexel * vec2(1., 1.)).rgb;
  vec3 m = texture(uTex, vUv).rgb;
  if (uFirst > .5) { a = bright(a); b = bright(b); c = bright(c); d = bright(d); m = bright(m); }
  frag = vec4((a + b + c + d) * .125 + m * .5, 1.);
}`;

export const UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uTexel;
out vec4 frag;
void main() {
  vec3 s = texture(uTex, vUv + uTexel * vec2(-1., -1.)).rgb + texture(uTex, vUv + uTexel * vec2(1., -1.)).rgb
         + texture(uTex, vUv + uTexel * vec2(-1., 1.)).rgb + texture(uTex, vUv + uTexel * vec2(1., 1.)).rgb;
  frag = vec4(s * .25, 1.);
}`;

// The last step: bloom over the scene, the flood, the heartbeat at the edges, grain, and onto the screen.
export const FINAL_FS = `#version 300 es
${COMMON}
in vec2 vUv;
uniform sampler2D uScene, uBloom;
uniform vec2 uRes;
uniform float uTime, uBeat, uFlood, uSince, uShake, uCalm, uBloomAmount;
out vec4 frag;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main() {
  vec2 uv = vUv;
  vec2 c = uv - .5;
  float flash = exp(-uSince * 2.6) * step(uSince, 6.) * (1. - uCalm);
  // Colours pull apart a little on a hard stop, and a lot when it comes right.
  float split = (uShake * .0016 + flash * .006) * (1. - uCalm);
  vec3 col;
  col.r = texture(uScene, uv + c * split).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv - c * split).b;
  col += texture(uBloom, uv).rgb * uBloomAmount * (1. + 1.5 * flash);
  col *= 1. + .9 * flash;

  // The tide: blood rising from the bottom of the screen and draining away again.
  float rise = smoothstep(.1, .9, uSince) * (1. - smoothstep(1.5, 4.6, uSince)) * step(uSince, 6.) * (1. - uCalm);
  if (rise > .001) {
    float edge = rise * .24 + sin(uv.x * 9. + uTime * 2.2) * .012 + (fbm(vec2(uv.x * 6., uTime * .7)) - .5) * .05 - .02;
    float under = smoothstep(.006, -.006, uv.y - edge);
    float lip = smoothstep(.02, 0., abs(uv.y - edge)) * rise;
    vec3 blood = vec3(.34, .006, .014) * (.55 + .6 * (uv.y / max(edge, .001)));
    col = mix(col, blood + col * .25, under * .86);
    col += vec3(1., .25, .2) * lip * .8;
  }

  // The dark at the edges breathes with the heart.
  float v = dot(c, c);
  col *= 1. - v * (1.15 - .28 * uBeat);
  col += vec3(.35, .01, .012) * v * v * uBeat * 1.4;

  col = aces(col * 1.05);
  col = pow(col, vec3(1. / 2.2));
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 91.) - .5) * .018;
  frag = vec4(col, 1.);
}`;
