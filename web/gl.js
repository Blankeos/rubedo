// Draws one frame from the numbers the Blood module hands over. No game logic here.
import * as S from "./shaders.js";

// Where things sit in the frame array. Mirrors the F_ constants in world.blood.
export const F = {
  VIEW: 0, EYE: 16, TIME: 19, BEAT: 20, FLOOD: 21, T_FACE: 22, T_ANGLE: 23, HINT: 24, SLOSH: 25, SWAY: 26,
  SPIN: 27, SHAKE: 28, CALM: 29, SINCE: 30, RATE: 31, MODE: 32, ELAPSED: 33, MOVES: 34, SOL_LEN: 35,
  SOL_POS: 36, SOL_PLAY: 37, HINT_MOVE: 38, TIMER_ON: 39, ASSIST: 40, BUSY: 41, HIST: 42, ARMED: 43,
  SOLVED: 44, EV: 48, SOL: 56, INST: 88, PART: 322, RIP: 642,
};
const CUBIES = 26, DROPS = 80, FLOOR = -2.35;
const FACE_OUT = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];

// What each level of quality costs. Chosen by the page, lowered if frames run slow.
export const QUALITY = {
  high: { scale: 2, samples: 4, mirror: 0.5, bloom: 5 },
  medium: { scale: 1.5, samples: 4, mirror: 0.5, bloom: 4 },
  low: { scale: 1, samples: 0, mirror: 0, bloom: 3 },
};

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    const line = Number((/ERROR: \d+:(\d+)/.exec(log) || [])[1]);
    throw new Error(`shader: ${log}\n${line ? src.split("\n")[line - 1] : ""}`);
  }
  return sh;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("link: " + gl.getProgramInfoLog(p));
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, "");
    u[name] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

// A cube with its edges and corners rounded off, as positions that double as a way to find the normal.
function roundedBox(segments, radius) {
  const pos = [], nor = [], idx = [];
  const faces = [
    // Each face: the way it looks, then two directions across it, in the order that winds it outwards.
    [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
  ];
  // More points near the edges, where the curve is.
  const bend = (t) => { const s = t * 2 - 1; return Math.sign(s) * (1 - Math.pow(1 - Math.abs(s), 1.8)); };
  for (const [n, a, b] of faces) {
    const base = pos.length / 3;
    for (let j = 0; j <= segments; j++) for (let i = 0; i <= segments; i++) {
      const u = bend(i / segments), v = bend(j / segments);
      const p = [0, 1, 2].map((k) => n[k] + a[k] * u + b[k] * v);
      const inner = p.map((x) => Math.max(-(1 - radius), Math.min(1 - radius, x)));
      let d = p.map((x, k) => x - inner[k]);
      const len = Math.hypot(...d) || 1;
      d = d.map((x) => x / len);
      pos.push(...inner.map((x, k) => x + d[k] * radius));
      nor.push(...d);
    }
    for (let j = 0; j < segments; j++) for (let i = 0; i < segments; i++) {
      const q = base + j * (segments + 1) + i;
      idx.push(q, q + 1, q + segments + 1, q + 1, q + segments + 2, q + segments + 1);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: new Uint16Array(idx) };
}

function invert(m) {
  const o = new Float32Array(16);
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return o;
}

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("This browser has no WebGL 2.");
  const floatOk = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
  gl.getExtension("OES_texture_float_linear");
  const colour = floatOk ? gl.RGBA16F : gl.RGBA8;
  const colourType = floatOk ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;

  const cubie = program(gl, S.CUBIE_VS, S.CUBIE_FS);
  const floor = program(gl, S.FLOOR_VS, S.FLOOR_FS);
  const sky = program(gl, S.SKY_VS, S.SKY_FS);
  const drop = program(gl, S.DROP_VS, S.DROP_FS);
  const down = program(gl, S.QUAD_VS, S.DOWN_FS);
  const up = program(gl, S.QUAD_VS, S.UP_FS);
  const final = program(gl, S.QUAD_VS, S.FINAL_FS);

  // Geometry.
  const box = roundedBox(7, 0.13);
  const cubieVao = gl.createVertexArray();
  gl.bindVertexArray(cubieVao);
  const buffer = (data, loc, size, target = gl.ARRAY_BUFFER) => {
    const b = gl.createBuffer();
    gl.bindBuffer(target, b);
    gl.bufferData(target, data, gl.STATIC_DRAW);
    if (loc !== null) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); }
    return b;
  };
  buffer(box.pos, 0, 3);
  buffer(box.nor, 1, 3);
  buffer(box.idx, null, 0, gl.ELEMENT_ARRAY_BUFFER);
  const instances = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instances);
  gl.bufferData(gl.ARRAY_BUFFER, CUBIES * 9 * 4, gl.DYNAMIC_DRAW);
  [[2, 0], [3, 12], [4, 24]].forEach(([loc, offset]) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 36, offset);
    gl.vertexAttribDivisor(loc, 1);
  });

  const quadVao = gl.createVertexArray();
  gl.bindVertexArray(quadVao);
  buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 0, 2);

  const dropVao = gl.createVertexArray();
  gl.bindVertexArray(dropVao);
  buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 0, 2);
  const drops = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, drops);
  gl.bufferData(gl.ARRAY_BUFFER, DROPS * 4 * 4, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.bindVertexArray(null);

  // Targets. Rebuilt when the size or the quality changes.
  let targets = null, quality = QUALITY.high, width = 0, height = 0;
  const texture = (w, h) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, colour, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (w, h, depth, samples) => {
    const t = { w, h, tex: texture(w, h), fbo: gl.createFramebuffer(), draw: null, buffers: [] };
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    if (samples > 0) {
      // Smooth edges: draw into many-sampled buffers, then fold them down into the texture.
      t.draw = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.draw);
      const c = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, c);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, colour, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      t.buffers.push(c);
    }
    if (depth) {
      const d = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      if (samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      t.buffers.push(d);
    }
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("framebuffer incomplete");
    return t;
  };
  const free = (t) => {
    gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo);
    if (t.draw) gl.deleteFramebuffer(t.draw);
    t.buffers.forEach((b) => gl.deleteRenderbuffer(b));
  };
  const build = () => {
    if (targets) { free(targets.scene); if (targets.mirror) free(targets.mirror); targets.bloom.forEach(free); }
    const samples = Math.min(quality.samples, gl.getParameter(gl.MAX_SAMPLES));
    const scene = target(width, height, true, samples);
    const mirror = quality.mirror > 0
      ? target(Math.max(2, Math.round(width * quality.mirror)), Math.max(2, Math.round(height * quality.mirror)), true, 0) : null;
    const bloom = [];
    let w = width, h = height;
    for (let i = 0; i < quality.bloom; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      bloom.push(target(w, h, false, 0));
    }
    targets = { scene, mirror, bloom };
  };

  const resize = (cssWidth, cssHeight, deviceRatio) => {
    const ratio = Math.min(deviceRatio, quality.scale);
    const w = Math.max(2, Math.round(cssWidth * ratio)), h = Math.max(2, Math.round(cssHeight * ratio));
    if (w === width && h === height && targets) return;
    width = w; height = h;
    canvas.width = w; canvas.height = h;
    build();
  };

  const setQuality = (q) => { quality = q; targets && build(); width = 0; };

  const rip = new Float32Array(32);
  let patterns = 0;

  // The cube and the drops, once the right way up and once upside down for the pool to show.
  const solids = (fr, mirror) => {
    const eye = [fr[F.EYE], fr[F.EYE + 1], fr[F.EYE + 2]];
    const face = fr[F.T_FACE];
    gl.useProgram(cubie.p);
    gl.uniformMatrix4fv(cubie.u.uView, false, fr.subarray(F.VIEW, F.VIEW + 16));
    gl.uniform3fv(cubie.u.uTurnAxis, face >= 0 ? FACE_OUT[face | 0] : [0, 0, 0]);
    gl.uniform1f(cubie.u.uTurnAngle, fr[F.T_ANGLE]);
    gl.uniform1f(cubie.u.uMirror, mirror ? -1 : 1);
    gl.uniform1f(cubie.u.uFloor, FLOOR);
    gl.uniform3fv(cubie.u.uEye, eye);
    gl.uniform1f(cubie.u.uTime, fr[F.TIME]);
    gl.uniform1f(cubie.u.uBeat, fr[F.BEAT]);
    gl.uniform1f(cubie.u.uFlood, fr[F.FLOOD]);
    gl.uniform1f(cubie.u.uSince, fr[F.SINCE]);
    gl.uniform1f(cubie.u.uSlosh, fr[F.SLOSH]);
    gl.uniform1f(cubie.u.uSway, fr[F.SWAY]);
    gl.uniform1f(cubie.u.uHint, fr[F.HINT]);
    gl.uniform1f(cubie.u.uPatterns, patterns);
    gl.frontFace(mirror ? gl.CW : gl.CCW);
    gl.bindVertexArray(cubieVao);
    gl.drawElementsInstanced(gl.TRIANGLES, box.idx.length, gl.UNSIGNED_SHORT, 0, CUBIES);

    gl.useProgram(drop.p);
    gl.uniformMatrix4fv(drop.u.uView, false, fr.subarray(F.VIEW, F.VIEW + 16));
    // The camera's right and up, read back out of the view matrix's rows.
    const v = fr.subarray(F.VIEW, F.VIEW + 16);
    const right = [v[0], v[4], v[8]], upv = [v[1], v[5], v[9]];
    const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
    gl.uniform3fv(drop.u.uRight, norm(right));
    gl.uniform3fv(drop.u.uUp, norm(upv));
    gl.uniform1f(drop.u.uMirror, mirror ? -1 : 1);
    gl.uniform1f(drop.u.uFloor, FLOOR);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(dropVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, DROPS);
    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
  };

  const backdrop = (fr) => {
    gl.useProgram(sky.p);
    gl.uniformMatrix4fv(sky.u.uInverse, false, invert(fr.subarray(F.VIEW, F.VIEW + 16)));
    gl.uniform3f(sky.u.uEye, fr[F.EYE], fr[F.EYE + 1], fr[F.EYE + 2]);
    gl.uniform1f(sky.u.uTime, fr[F.TIME]);
    gl.uniform1f(sky.u.uBeat, fr[F.BEAT]);
    gl.depthMask(false);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
  };

  const draw = (fr, options) => {
    patterns = options.patterns ? 1 : 0;
    const { scene, mirror, bloom } = targets;
    const above = fr[F.EYE + 1] > FLOOR + 0.05;
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fr.subarray(F.INST, F.INST + CUBIES * 9));
    gl.bindBuffer(gl.ARRAY_BUFFER, drops);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, fr.subarray(F.PART, F.PART + DROPS * 4));
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);

    // 1. What the pool reflects.
    if (mirror && above) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.fbo);
      gl.viewport(0, 0, mirror.w, mirror.h);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      solids(fr, true);
    }

    // 2. The scene.
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.draw || scene.fbo);
    gl.viewport(0, 0, scene.w, scene.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    backdrop(fr);
    if (above) {
      gl.useProgram(floor.p);
      gl.uniformMatrix4fv(floor.u.uView, false, fr.subarray(F.VIEW, F.VIEW + 16));
      gl.uniform1f(floor.u.uFloor, FLOOR);
      gl.uniform3f(floor.u.uEye, fr[F.EYE], fr[F.EYE + 1], fr[F.EYE + 2]);
      gl.uniform2f(floor.u.uRes, scene.w, scene.h);
      gl.uniform1f(floor.u.uTime, fr[F.TIME]);
      gl.uniform1f(floor.u.uBeat, fr[F.BEAT]);
      gl.uniform1f(floor.u.uFlood, fr[F.FLOOD]);
      gl.uniform1f(floor.u.uSince, fr[F.SINCE]);
      gl.uniform1f(floor.u.uCalm, fr[F.CALM]);
      gl.uniform1f(floor.u.uHasRefl, mirror ? 1 : 0);
      rip.set(fr.subarray(F.RIP, F.RIP + 32));
      gl.uniform4fv(floor.u.uRip, rip);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, mirror ? mirror.tex : null);
      gl.uniform1i(floor.u.uRefl, 0);
      gl.disable(gl.CULL_FACE);
      gl.bindVertexArray(quadVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.enable(gl.CULL_FACE);
    }
    solids(fr, false);
    if (scene.draw) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, scene.draw);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.fbo);
      gl.blitFramebuffer(0, 0, scene.w, scene.h, 0, 0, scene.w, scene.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }

    // 3. Bloom: shrink the bright parts step by step, then add them back up.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.useProgram(down.p);
    gl.uniform1i(down.u.uTex, 0);
    let from = scene;
    bloom.forEach((to, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      gl.uniform2f(down.u.uTexel, 1 / from.w, 1 / from.h);
      gl.uniform1f(down.u.uFirst, i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      from = to;
    });
    gl.useProgram(up.p);
    gl.uniform1i(up.u.uTex, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = bloom.length - 1; i > 0; i--) {
      const to = bloom[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, bloom[i].tex);
      gl.uniform2f(up.u.uTexel, 0.75 / bloom[i].w, 0.75 / bloom[i].h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);

    // 4. Onto the screen.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(final.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(final.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloom[0].tex);
    gl.uniform1i(final.u.uBloom, 1);
    gl.uniform2f(final.u.uRes, width, height);
    gl.uniform1f(final.u.uTime, fr[F.TIME]);
    gl.uniform1f(final.u.uBeat, fr[F.BEAT]);
    gl.uniform1f(final.u.uFlood, fr[F.FLOOD]);
    gl.uniform1f(final.u.uSince, fr[F.SINCE]);
    gl.uniform1f(final.u.uShake, fr[F.SHAKE]);
    gl.uniform1f(final.u.uCalm, fr[F.CALM]);
    gl.uniform1f(final.u.uBloomAmount, 0.5 / Math.max(1, bloom.length - 2));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  };

  return { gl, draw, resize, setQuality, get size() { return [width, height]; } };
}
