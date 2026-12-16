/* TFTrack hero: replays a real tracking run, frame by frame.
   Data (assets/data/demo.json) is exported from the TFTrack-Voxel nuScenes Car
   checkpoint, run on a held-out nuScenes val scene. Nothing here is simulated: the points are
   the LiDAR keyframes, the boxes are the model's predictions and the ground truth.
   Coordinates: nuScenes global frame minus an origin, metres, z up. Plain WebGL. */
(() => {
  'use strict';
  const fig = document.querySelector('[data-lidar]');
  if (!fig) return;
  const canvas = fig.querySelector('canvas');
  const stillK = fig.dataset.still != null ? parseInt(fig.dataset.still, 10) : null; // frame index, for posters
  const stillT = fig.dataset.t != null ? parseFloat(fig.dataset.t) : null; // replay time in seconds, for checks
  const still = stillK !== null || stillT !== null;
  const src = fig.dataset.src || 'assets/data/demo';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const q = (s) => fig.querySelector(s);
  const tagB = q('[data-tag="box"]'), tagC = q('[data-tag="prev"]'), dv = q('[data-dv]');
  const frEl = q('[data-frame]'), iouEl = q('[data-iou]'), btn = q('[data-play]');
  const fail = (why) => { console.warn('TFTrack replay unavailable:', why); fig.classList.remove('wait'); fig.classList.add('no-gl'); };

  let gl = null;
  try {
    gl = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: still });
  } catch (e) { gl = null; }
  if (!gl) { fail('no WebGL'); return; }

  /* ---------- shaders ---------- */
  const VS = `
precision highp float;
attribute vec3 aP; attribute float aI;
uniform mat4 uV, uPr;
uniform float uPx, uAlpha, uSize, uMode, uRad;
uniform vec3 uFoc, uCol;
uniform vec4 uWin, uBox;
uniform vec3 uBoxH;
uniform vec2 uWinZ;
varying vec4 vC;
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }
void main() {
  vec4 mv = uV * vec4(aP, 1.0);
  float size = uSize, b;
  vec3 col;
  if (uMode < 0.5) {
    vec2 w = rot(aP.xy - uWin.xy, -uWin.z);
    float inWin = step(abs(w.x), uWin.w) * step(abs(w.y), uWin.w) * step(abs(aP.z - uWinZ.x), uWinZ.y);
    vec2 k = rot(aP.xy - uBox.xy, -uBox.z);
    float inBox = step(abs(k.x), uBoxH.x) * step(abs(k.y), uBoxH.y) * step(abs(aP.z - uBox.w), uBoxH.z);
    float fade = 1.0 - smoothstep(uRad * 0.68, uRad, length(aP.xy - uFoc.xy));
    float it = sqrt(aI);
    b = (0.34 + 0.6 * it) * fade;
    col = vec3(1.0, 0.9, 0.82);
    if (inWin > 0.5) { b = 0.6 + 0.6 * it; col = vec3(1.0, 0.5, 0.2); }
    if (inBox > 0.5) { b = 1.7; col = vec3(1.0, 0.66, 0.36); size *= 1.7; }
  } else {
    b = aI; col = uCol;
  }
  b *= uAlpha * smoothstep(2.5, 7.0, -mv.z);
  vC = vec4(col, b);
  if (b < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; return; }
  gl_Position = uPr * mv;
  gl_PointSize = clamp(size * uPx / max(-mv.z, 0.5), 1.0, 18.0);
}`;
  const FS = `
precision mediump float;
varying vec4 vC;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = (1.0 - smoothstep(0.16, 0.5, d)) * vC.a;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vC.rgb * a, a);
}`;
  const shader = (type, s) => {
    const o = gl.createShader(type);
    gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader');
    return o;
  };
  let prog;
  try {
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'link');
  } catch (e) { fail(e); return; }
  gl.useProgram(prog);
  const aP = gl.getAttribLocation(prog, 'aP'), aI = gl.getAttribLocation(prog, 'aI');
  const u = {};
  ['uV', 'uPr', 'uPx', 'uAlpha', 'uSize', 'uMode', 'uRad', 'uFoc', 'uCol', 'uWin', 'uBox', 'uBoxH', 'uWinZ'].forEach((k) => { u[k] = gl.getUniformLocation(prog, k); });
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);

  /* ---------- math ---------- */
  const persp = (fy, asp, n, f) => {
    const t = 1 / Math.tan(fy / 2), nf = 1 / (n - f);
    return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0];
  };
  const lookAt = (e, c) => {
    let zx = e[0] - c[0], zy = e[1] - c[1], zz = e[2] - c[2], l = Math.hypot(zx, zy, zz);
    zx /= l; zy /= l; zz /= l;
    let xx = -zy, xy = zx;
    l = Math.hypot(xx, xy) || 1; xx /= l; xy /= l;
    const yx = -zz * xy, yy = zz * xx, yz = zx * xy - zy * xx;
    return [xx, yx, zx, 0, xy, yy, zy, 0, 0, yz, zz, 0,
      -(xx * e[0] + xy * e[1]), -(yx * e[0] + yy * e[1] + yz * e[2]), -(zx * e[0] + zy * e[1] + zz * e[2]), 1];
  };
  const mul = (a, b) => {
    const o = new Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  };
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
  const angLerp = (a, b, t) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return a + d * t; };

  /* ---------- state filled once the data arrives ---------- */
  let M = null, F = [], N = 0, ptsBuf = null, intBuf = null, heading = 0;
  const ovBuf = gl.createBuffer(), OVMAX = 30000, ov = new Float32Array(OVMAX * 4);
  let ovN = 0;
  const batches = [];

  const STEP = 1.0, HOLD = 1.6; // one keyframe per second = half speed (nuScenes keyframes are 0.5 s apart); pause at the end
  const LIFT = 1.15;
  const CREAM = [1, 0.93, 0.86], EMBER = [1, 0.46, 0.15], HOT = [1, 0.62, 0.32], ORANGE = [0.984, 0.369, 0.051];

  /* overlay helpers: dotted point sprites along segments */
  const begin = (col, size) => { batches.push({ o: ovN, n: 0, col, size }); };
  const put = (x, y, z, b) => { if (ovN >= OVMAX) return; const o = ovN++ * 4; ov[o] = x; ov[o + 1] = y; ov[o + 2] = z; ov[o + 3] = b; batches[batches.length - 1].n++; };
  const seg = (a, c, sp, b0, b1, dash) => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]), m = Math.max(1, Math.ceil(L / sp));
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      if (dash && Math.floor(t * L / dash) % 2) continue;
      put(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t, a[2] + (c[2] - a[2]) * t, b0 + (b1 - b0) * t);
    }
  };
  const corners = (b) => { // b = [x, y, z, w, l, h, yaw]; length along local x, as in nuScenes
    const c = Math.cos(b[6]), s = Math.sin(b[6]), hl = b[4] / 2, hw = b[3] / 2, hh = b[5] / 2, out = [];
    for (const zz of [-hh, hh]) for (const [x, y] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) out.push([b[0] + c * x - s * y, b[1] + s * x + c * y, b[2] + zz]);
    return out;
  };
  const EDGES = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  const boxEdges = (b, sp, br, dash) => {
    const C = corners(b);
    EDGES.forEach(([i, j]) => seg(C[i], C[j], sp, br, br, dash));
    // front face cross, so the heading reads at a glance
    if (!dash) { seg(C[1], C[6], sp * 1.4, br * 0.45, br * 0.45); seg(C[2], C[5], sp * 1.4, br * 0.45, br * 0.45); }
  };
  const lerpBox = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, b[3], b[4], b[5], angLerp(a[6], b[6], t)];

  /* ---------- HUD ---------- */
  let VP = null;
  const project = (x, y, z) => {
    const m = VP, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w < 0.1) return null;
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * canvas.clientWidth,
      (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * canvas.clientHeight];
  };
  const show = (el, p, tx) => {
    if (!el) return;
    const ok = p && p[0] > 8 && p[1] > 24 && p[0] < canvas.clientWidth - 8 && p[1] < canvas.clientHeight - 30;
    el.classList.toggle('on', !!ok);
    if (!ok) return;
    const hw = el.offsetWidth / 2, x = Math.min(Math.max(p[0], hw + 8), canvas.clientWidth - hw - 8); // keep the whole label inside
    el.style.transform = `translate3d(${x.toFixed(1)}px,${p[1].toFixed(1)}px,0) ${tx}`;
  };
  const sgn = (v) => (v > -0.005 ? '+' : '−') + Math.abs(v).toFixed(2);
  const text = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };

  /* ---------- timeline ---------- */
  const cycle = () => N * STEP + HOLD;
  const at = (T) => { // -> frame index k and phase uu in [0, 1]
    const tc = ((T % cycle()) + cycle()) % cycle();
    const k = Math.min(N - 1, Math.floor(tc / STEP));
    return [k, clamp01((tc - k * STEP) / STEP)];
  };

  /* ---------- render ---------- */
  let dragAz = 0, dragEl = 0, dragging = false, foc = null, T = 0, pass = -1;
  function drawPoints(k, alpha, win, box) {
    const f = F[k];
    if (!f || alpha < 0.01) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
    gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 12, f.o * 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, intBuf);
    gl.enableVertexAttribArray(aI);
    gl.vertexAttribPointer(aI, 1, gl.UNSIGNED_BYTE, true, 1, f.o);
    gl.uniform1f(u.uMode, 0);
    gl.uniform1f(u.uAlpha, alpha);
    gl.uniform1f(u.uSize, 0.09);
    gl.uniform4fv(u.uWin, win);
    gl.uniform4fv(u.uBox, [box[0], box[1], box[6], box[2]]);
    gl.uniform3fv(u.uBoxH, [box[4] / 2 + 0.15, box[3] / 2 + 0.15, box[5] / 2 + 0.1]);
    gl.drawArrays(gl.POINTS, 0, f.c);
  }

  function render(dt) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(canvas.clientWidth * dpr)), ch = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const asp = cw / ch, fy = (asp < 1.05 ? 46 : asp < 1.3 ? 40 : 34) * Math.PI / 180;

    const [k, uu] = at(T);
    const cyc = cycle(), p = Math.floor(T / cyc), tc = T - p * cyc;
    // between passes: fade out at the end of the hold, move the camera back while dark, fade in on frame 1
    const ga = still ? 1 : Math.min(ease(tc / 0.35), 1 - ease((tc - (cyc - 0.45)) / 0.45));
    const f = F[k], fp = F[Math.max(0, k - 1)];
    const first = k === 0;
    const slide = first ? 1 : ease((uu - 0.32) / 0.3);
    const box = first ? f.pr : lerpBox(fp.pr, f.pr, slide);
    const ground = f.gt[2] - f.gt[5] / 2;
    const win = first ? [0, 0, 0, -1] : [f.rf[0], f.rf[1], f.rf[3], M.window[0]];

    // camera: orbit the tracked box, from behind and to the side of the overall travel direction
    const want = [box[0], box[1], ground + 0.9];
    if (!foc || still || p !== pass) { foc = want.slice(); pass = p; }
    else { const a = 1 - Math.exp(-dt * 3.2); for (let i = 0; i < 3; i++) foc[i] += (want[i] - foc[i]) * a; }
    const sway = still || reduce ? 0 : 0.28 * Math.sin(T * 0.11);
    const az = heading + Math.PI + 0.75 + sway + dragAz;
    const el = Math.min(1.25, Math.max(0.12, 0.5 + dragEl));
    const R = asp < 1.05 ? 13 : 14;
    const eye = [foc[0] + R * Math.cos(az) * Math.cos(el), foc[1] + R * Math.sin(az) * Math.cos(el), foc[2] + R * Math.sin(el)];
    const V = lookAt(eye, foc), P = persp(fy, asp, 0.5, 300);
    VP = mul(P, V);

    gl.viewport(0, 0, cw, ch);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniformMatrix4fv(u.uV, false, V);
    gl.uniformMatrix4fv(u.uPr, false, P);
    gl.uniform1f(u.uPx, ch / (2 * Math.tan(fy / 2)));
    gl.uniform1f(u.uRad, M.radius || 26);
    gl.uniform3fv(u.uFoc, foc);
    gl.uniform2fv(u.uWinZ, first ? [0, -1] : [f.rf[2], M.window[2]]);

    // LiDAR: the previous scan fades out as the new one arrives
    const inA = k === 0 ? 1 : ease(uu / 0.16);
    if (inA < 1) drawPoints(k - 1, (1 - inA) * ga, win, box);
    drawPoints(k, inA * ga, win, box);

    // overlays
    ovN = 0; batches.length = 0;
    const gz = ground + 0.03;
    if (!first) {
      const wa = ease(uu / 0.18);
      const c = Math.cos(f.rf[3]), s = Math.sin(f.rf[3]), h = M.window[0];
      const W = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => [f.rf[0] + c * x - s * y, f.rf[1] + s * x + c * y, gz]);
      begin(ORANGE, 0.05);
      for (let i = 0; i < 4; i++) seg(W[i], W[(i + 1) % 4], 0.09, 0.42 * wa, 0.42 * wa, 0.35);
      begin(HOT, 0.06);
      for (let i = 0; i < 4; i++) { // corner brackets of the input window
        const a = W[i], b1 = W[(i + 1) % 4], b0 = W[(i + 3) % 4], L = 2 * h;
        seg(a, [a[0] + (b1[0] - a[0]) * 0.9 / L, a[1] + (b1[1] - a[1]) * 0.9 / L, gz], 0.05, 0.9 * wa, 0.9 * wa);
        seg(a, [a[0] + (b0[0] - a[0]) * 0.9 / L, a[1] + (b0[1] - a[1]) * 0.9 / L, gz], 0.05, 0.9 * wa, 0.9 * wa);
      }
      // c_(t-1): the only thing carried over from the past
      begin(CREAM, 0.055);
      for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; put(f.rf[0] + Math.cos(a) * 0.45, f.rf[1] + Math.sin(a) * 0.45, gz, 0.9 * wa); }
      put(f.rf[0], f.rf[1], gz, 1);
      // motion from c_(t-1) to the current box centre
      begin(HOT, 0.06);
      seg([f.rf[0], f.rf[1], gz], [box[0], box[1], gz], 0.07, 0.25, 0.95 * Math.max(slide, 0.2));
    }
    begin(CREAM, 0.06);
    boxEdges(f.gt, 0.06, 0.55, 0.22); // ground truth, dashed
    begin(EMBER, 0.08);
    boxEdges(box, 0.045, 1.05); // prediction
    const top = box[2] + box[5] / 2;
    begin(HOT, 0.045);
    seg([box[0], box[1], top + 0.15], [box[0], box[1], top + LIFT], 0.11, 0.65, 0.2);

    gl.bindBuffer(gl.ARRAY_BUFFER, ovBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, ov.subarray(0, ovN * 4));
    gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 16, 0);
    gl.uniform1f(u.uMode, 1);
    gl.uniform1f(u.uAlpha, ga);
    gl.enableVertexAttribArray(aI);
    gl.vertexAttribPointer(aI, 1, gl.FLOAT, false, 16, 12);
    for (const b of batches) {
      if (!b.n) continue;
      gl.uniform3fv(u.uCol, b.col);
      gl.uniform1f(u.uSize, b.size);
      gl.drawArrays(gl.POINTS, b.o, b.n);
    }

    // HUD
    show(tagB, ga > 0.6 && project(box[0], box[1], top + LIFT), 'translate(-50%,calc(-100% - 4px))');
    if (first) {
      text(dv, 'initial box, given');
      show(tagC, null);
    } else {
      text(dv, `Δx ${sgn(f.d[0])}  Δy ${sgn(f.d[1])}  Δz ${sgn(f.d[2])} m`);
      const pc = project(f.rf[0], f.rf[1], gz), pb = project(box[0], box[1], gz);
      let off = [-1, 1];
      if (pc && pb) { const dx = pc[0] - pb[0], dy = pc[1] - pb[1], l = Math.hypot(dx, dy) || 1; off = [dx / l, dy / l]; }
      show(tagC, ga > 0.6 && pc && [pc[0] + off[0] * 30, pc[1] + off[1] * 30 + 8], 'translate(-50%,-50%)');
    }
    text(frEl, `${String(k + 1).padStart(2, '0')} / ${N}`);
    if (iouEl) {
      const done = first || slide > 0.99;
      iouEl.hidden = false;
      text(iouEl, first ? 'IoU 1.00 · given' : done ? `IoU ${f.iou.toFixed(2)}` : 'IoU …');
    }
  }

  /* ---------- loop, visibility, interaction ---------- */
  let running = false, paused = reduce, onScreen = true, last = 0;
  const loop = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    T += dt;
    if (!dragging) { dragAz *= 0.985; dragEl *= 0.985; }
    render(dt);
    requestAnimationFrame(loop);
  };
  const start = () => {
    if (running || !M || paused || still || !onScreen || document.hidden) return;
    running = true; last = performance.now(); requestAnimationFrame(loop);
  };
  const stop = () => { running = false; };
  const setBtn = () => {
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(!paused));
    btn.setAttribute('aria-label', paused ? 'Play replay' : 'Pause replay');
    btn.classList.toggle('paused', paused);
  };
  if (btn) btn.addEventListener('click', () => { paused = !paused; setBtn(); paused ? stop() : start(); });

  let px = 0, py = 0;
  canvas.addEventListener('pointerdown', (e) => { dragging = true; px = e.clientX; py = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dragAz -= (e.clientX - px) * 0.006;
    dragEl = Math.max(-0.35, Math.min(0.65, dragEl + (e.clientY - py) * 0.004));
    px = e.clientX; py = e.clientY;
    if (!running && M) render(0);
  });
  const end = () => { dragging = false; };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); stop(); fail('context lost'); });

  /* ---------- data ---------- */
  async function load() {
    const res = await fetch(src + '.json');
    if (!res.ok) throw new Error('demo.json ' + res.status);
    const total = Number(res.headers.get('Content-Length')) || 0;
    let raw;
    if (res.body && res.body.getReader && total) {
      const rd = res.body.getReader(), dec = new TextDecoder(), parts = [];
      let got = 0;
      for (;;) {
        const { done, value } = await rd.read();
        if (done) break;
        parts.push(dec.decode(value, { stream: true })); got += value.length;
        text(frEl, `loading ${Math.min(99, Math.round(got / total * 100))}%`);
      }
      parts.push(dec.decode());
      raw = parts.join('');
    } else raw = await res.text();
    const meta = JSON.parse(raw);
    const b64 = (s) => { const t = atob(s), o = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; };
    const p = b64(meta.p), it = b64(meta.i);
    if (p.length !== meta.points * 6 || it.length !== meta.points) throw new Error('demo.json point data is incomplete');
    return { meta, p, it };
  }

  text(frEl, 'loading');
  load().then(({ meta, p, it }) => {
    M = meta; F = meta.frames; N = F.length;
    const n = meta.points, s16 = new Int16Array(p.buffer, 0, n * 3), P = new Float32Array(n * 3), sc = meta.scale || 0.01;
    for (let i = 0; i < n * 3; i++) P[i] = s16[i] * sc;
    ptsBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, ptsBuf);
    gl.bufferData(gl.ARRAY_BUFFER, P, gl.STATIC_DRAW);
    intBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, intBuf);
    gl.bufferData(gl.ARRAY_BUFFER, it, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, ovBuf);
    gl.bufferData(gl.ARRAY_BUFFER, ov.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(aP);
    const a = F[0].gt, b = F[N - 1].gt;
    heading = Math.hypot(b[0] - a[0], b[1] - a[1]) > 2 ? Math.atan2(b[1] - a[1], b[0] - a[0]) : a[6];
    T = stillT !== null ? stillT : stillK !== null ? Math.max(0, Math.min(N - 1, stillK)) * STEP + STEP * 0.999 : reduce ? Math.floor(N * 0.3) * STEP + STEP * 0.999 : 0;
    fig.classList.remove('wait');
    fig.classList.add('ready');
    setBtn();
    render(0);
    const sceneObs = new IntersectionObserver((es) => { onScreen = es[0].isIntersecting; onScreen ? start() : stop(); });
    sceneObs.observe(fig);
    document.addEventListener('visibilitychange', () => { document.hidden ? stop() : start(); });
    const sizeObs = new ResizeObserver(() => { if (!running) render(0); });
    sizeObs.observe(canvas);
    start();
  }).catch(fail);
})();
