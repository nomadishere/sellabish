/* finish-fast.js - fast skin finish for 25 fps. Needs finish.js (with the 2-line patch: f.plate(), Finish.fromLab).
   Two backends, same math as finish.js (Lab colour match, low-freq lighting ratio, plate detail, grain, identity guard):
     'webgl2' : one fragment shader per frame; stats are read back from a tiny FBO every Nth frame.
     'cpu'    : cheap fallback. Every Nth frame (default 4) a 64x64 gain map is computed; every frame it is applied
                (one pass: pixel*gain + detail + grain-from-noise-bank + alpha).
   API:
     var f = FinishFast.create({canvas?, gl?, mode:'auto'|'webgl2'|'cpu', every:4, ...finish.js opts});
     f.backend                      // 'webgl2' | 'cpu'  (f.fallbackReason says why cpu)
     f.measurePlate(plateImageData, regions)       // same as finish.js, once per session/plate
     f.apply(faceImageData512, state)   -> faceImageData512   // CPU, in place, drop-in for finish.js apply (always works)
     f.render(source, state)        // source: ImageData | canvas | video | ImageBitmap (512x512 face). webgl2: draws to f.canvas;
                                    // cpu: runs apply() and putImageData into f.canvas (2D). returns f.canvas
     state = {lost, blend, seed, colorStrength, lightStrength, detailStrength, grainStrength, identityScale (gpu only, 0..1)}
*/
(function (root) {
  'use strict';
  var Finish = (typeof require === 'function' && typeof module !== 'undefined') ? require('./finish.js') : root.Finish;
  var S = 512, N = S * S, LW = 64, CELL = S / LW, NL = LW * LW, NOISE_BITS = 20, NOISE_N = 1 << NOISE_BITS, NOISE_M = NOISE_N - 1;
  var now = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------------- GLSL ---------------- */
  var VERT = [
    '#version 300 es',
    'out vec2 vUv;',
    'void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);',
    '  vUv = vec2(p.x, 1.0 - p.y); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }'
  ].join('\n');

  var FRAG = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv; out vec4 outColor;',
    'uniform sampler2D uFace;      // live face frame, mipmapped (lod 4 = low-pass for lighting)',
    'uniform sampler2D uPlateLum;  // R8: blurred plate luminance / 255 (512 space)',
    'uniform sampler2D uPlateAdd;  // R8: plate detail * skin * narrowMask, encoded v/(2*uDetailRange)+0.5',
    'uniform vec3 uSrcMean;        // EMA source Lab mean',
    'uniform vec3 uColorGain;      // per-channel contrast gain (already ^0.35 / ^0.5)',
    'uniform vec3 uColorOff;       // target mean - source mean',
    'uniform vec4 uEllipse;        // cx, cy, rx, ry in 512 px',
    'uniform vec2 uFeather;        // wide, narrow feather',
    'uniform vec2 uRatioRange;     // lighting ratio clamp (0.85, 1.15)',
    'uniform float uCs; uniform float uLs; uniform float uDs; uniform float uGs;  // colour/light/detail/grain strengths (blend, identity already folded in)',
    'uniform float uBlend;         // 0 => alpha 0 (lost)',
    'uniform float uSeed;          // per-frame grain seed',
    'uniform float uNoiseSigma;    // plate noise sigma (0..255 scale)',
    'uniform float uShadowBoost;',
    'uniform float uDetailRange;',
    'uniform float uLightLod;      // mip level used as lighting low-pass',
    'const vec3 WHITE = vec3(0.95047, 1.0, 1.08883);',
    'vec3 toLin(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }',
    'vec3 toEnc(vec3 l){ l = clamp(l, 0.0, 1.0); return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, l)); }',
    'vec3 fwdF(vec3 t){ return mix(7.787 * t + 16.0 / 116.0, pow(t, vec3(1.0 / 3.0)), step(0.008856, t)); }',
    'vec3 invF(vec3 t){ vec3 t3 = t * t * t; return mix((t - 16.0 / 116.0) / 7.787, t3, step(0.008856, t3)); }',
    'const mat3 RGB2XYZ = mat3(0.4124564, 0.2126729, 0.0193339, 0.3575761, 0.7151522, 0.1191920, 0.1804375, 0.0721750, 0.9503041);',
    'const mat3 XYZ2RGB = mat3(3.2404542, -0.9692660, 0.0556434, -1.5371385, 1.8760108, -0.2040259, -0.4985314, 0.0415560, 1.0572252);',
    'vec3 rgb2lab(vec3 rgb){ vec3 f = fwdF(RGB2XYZ * toLin(rgb) / WHITE); return vec3(116.0 * f.y - 16.0, 500.0 * (f.x - f.y), 200.0 * (f.y - f.z)); }',
    'vec3 lab2rgb(vec3 lab){ float fy = (lab.x + 16.0) / 116.0; vec3 f = vec3(fy + lab.y / 500.0, fy, fy - lab.z / 200.0); return toEnc(XYZ2RGB * (invF(f) * WHITE)); }',
    'vec3 colorMatch(vec3 rgb, float w){ vec3 lab = rgb2lab(rgb); vec3 sh = (lab - uSrcMean) * uColorGain + uSrcMean + uColorOff; return lab2rgb(mix(lab, sh, w)); }',
    'float lum255(vec3 c){ return 255.0 * dot(c, vec3(0.299, 0.587, 0.114)); }',
    'float seam(vec2 p, float f){ vec2 d = (p - uEllipse.xy) / uEllipse.zw; float r = length(d); return 1.0 - smoothstep(1.0 - f, 1.0, r); }',
    'float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }',
    'void main(){',
    '  vec2 p = vUv * 512.0;',
    '  float wide = seam(p, uFeather.x), narrow = seam(p, uFeather.y);',
    '  vec3 src = texture(uFace, vUv).rgb;',
    '  // (1) colour match in Lab, strength uCs * wide mask',
    '  vec3 col = colorMatch(src, uCs * wide);',
    '  // (2) lighting ratio: plate low-pass / face low-pass (face low-pass is colour matched too, like finish.js)',
    '  vec3 low = colorMatch(textureLod(uFace, vUv, uLightLod).rgb, uCs * wide);',
    '  float plateL = 255.0 * texture(uPlateLum, vUv).r;',
    '  float ratio = clamp(plateL / max(lum255(low), 1.0), uRatioRange.x, uRatioRange.y);',
    '  col *= 1.0 + (ratio - 1.0) * uLs * wide;',
    '  // (3) high-frequency plate detail, luminance only (skin * narrow already baked into uPlateAdd)',
    '  float add = (texture(uPlateAdd, vUv).r - 0.5) * 2.0 * uDetailRange;',
    '  col += uDs * add / 255.0;',
    '  // (4) grain: Irwin-Hall of 4 hashes, unit variance, heavier in shadows, narrow mask',
    '  vec2 q = gl_FragCoord.xy + vec2(uSeed * 37.0, uSeed * 91.0);',
    '  float n = (hash12(q) + hash12(q + 17.1) + hash12(q + 43.7) + hash12(q + 71.3) - 2.0) * 1.7320508;',
    '  float L = clamp(lum255(col) / 255.0, 0.0, 1.0);',
    '  float wg = (1.0 + uShadowBoost * (1.0 - L) - uShadowBoost * 0.5) * narrow;',
    '  col += n * uNoiseSigma * uGs * wg / 255.0;',
    '  // (5) alpha = wide seam * blend; identity scale is folded into uLs/uDs by the caller',
    '  outColor = vec4(clamp(col, 0.0, 1.0), wide * uBlend);',
    '}'
  ].join('\n');

  // stats pass: draws a sub-rect of the face (lod 1 = 2x downsample) into a tiny FBO for readPixels
  var FRAG_STATS = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv; out vec4 outColor;',
    'uniform sampler2D uFace;',
    'uniform vec4 uRect;   // u0, v0, uw, vh of the region in face uv',
    'uniform float uStatsLod;',
    'void main(){ outColor = vec4(textureLod(uFace, uRect.xy + vUv * uRect.zw, uStatsLod).rgb, 1.0); }'
  ].join('\n');

  var UNIFORMS = ['uFace', 'uPlateLum', 'uPlateAdd', 'uSrcMean', 'uColorGain', 'uColorOff', 'uEllipse', 'uFeather', 'uRatioRange',
    'uCs', 'uLs', 'uDs', 'uGs', 'uBlend', 'uSeed', 'uNoiseSigma', 'uShadowBoost', 'uDetailRange', 'uLightLod'];
  var STATS_UNIFORMS = ['uFace', 'uRect', 'uStatsLod'];

  /* ---------------- shared: colour params ---------------- */
  function colorParams(ema, tg) {
    var gain = [0, 0, 0], off = [0, 0, 0], c;
    for (c = 0; c < 3; c++) {
      var g = ema.std[c] > 1e-3 ? clamp(tg.std[c] / ema.std[c], 0.6, 1.6) : 1;
      gain[c] = Math.pow(g, c ? 0.5 : 0.35); off[c] = tg.mean[c] - ema.mean[c];
    }
    return { gain: gain, off: off };
  }
  function boxBlurLow(src, dst, tmp, r) { // separable box, edge clamped, on LW x LW
    var x, y, i, acc, inv = 1 / (2 * r + 1);
    for (y = 0; y < LW; y++) { acc = 0; for (i = -r; i <= r; i++) acc += src[y * LW + clamp(i, 0, LW - 1)];
      for (x = 0; x < LW; x++) { tmp[y * LW + x] = acc * inv; acc += src[y * LW + Math.min(x + r + 1, LW - 1)] - src[y * LW + Math.max(x - r, 0)]; } }
    for (x = 0; x < LW; x++) { acc = 0; for (i = -r; i <= r; i++) acc += tmp[clamp(i, 0, LW - 1) * LW + x];
      for (y = 0; y < LW; y++) { dst[y * LW + x] = acc * inv; acc += tmp[Math.min(y + r + 1, LW - 1) * LW + x] - tmp[Math.max(y - r, 0) * LW + x]; } }
  }

  function create(opts) {
    opts = opts || {};
    var base = Finish.create(opts), o = base.opts, every = Math.max(1, opts.every | 0 || 4);
    var f = { opts: o, base: base, backend: 'cpu', fallbackReason: null, every: every, ready: false, canvas: opts.canvas || null,
      frameNo: 0, ema: null, noiseSigma: 2, target: null,
      timing: { frames: 0, total: 0, avgMs: 0, lastMs: 0, updates: 0, updateTotal: 0, updateAvgMs: 0, steadyTotal: 0, steadyFrames: 0, steadyAvgMs: 0 } };

    // per-plate precompute (CPU path)
    var P = null, wide = base.masks().wide, narrow = base.masks().narrow;
    var wideLow = new Float32Array(NL), alpha255 = new Float32Array(N);
    var xi0 = new Int32Array(S), xi1 = new Int32Array(S), xf = new Float32Array(S), yi0 = new Int32Array(S), yi1 = new Int32Array(S), yf = new Float32Array(S);
    (function () { var i, u, a; for (i = 0; i < S; i++) { u = clamp((i + 0.5) / CELL - 0.5, 0, LW - 1); a = Math.min(Math.floor(u), LW - 2);
      xi0[i] = a; xi1[i] = a + 1; xf[i] = u - a; yi0[i] = a * LW; yi1[i] = (a + 1) * LW; yf[i] = u - a; }
      var cx, cy; for (cy = 0; cy < LW; cy++) for (cx = 0; cx < LW; cx++) wideLow[cy * LW + cx] = wide[(cy * CELL + CELL / 2) * S + cx * CELL + CELL / 2];
      for (i = 0; i < N; i++) alpha255[i] = wide[i] * 255; })();
    var noise = new Float32Array(NOISE_N);
    (function () { var s = 0x2545F491 | 0, i, rnd = function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
      for (i = 0; i < NOISE_N; i++) noise[i] = (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508; })();
    var G = new Float32Array(N * 3), WG = new Float32Array(N), addMap = null;           // full-res gain map, grain amplitude, plate detail*skin*narrow
    var lowSrc = { width: LW, height: LW, data: new Uint8ClampedArray(NL * 4) }, lowOut = { width: LW, height: LW, data: new Uint8ClampedArray(NL * 4) };
    var labLow = new Float32Array(NL * 3), lumLow = new Float32Array(NL), blurA = new Float32Array(NL), blurB = new Float32Array(NL), plateLow = new Float32Array(NL);
    var gLow = new Float32Array(NL * 3), sfLow = new Float32Array(NL), stat = { width: 0, height: 0, data: null };
    var idCache = 1, lastUpdateFrame = -1e9;

    function emaUpdate(cur) {
      var c, a = 1 - Math.pow(1 - o.emaAlpha, every);
      if (!f.ema) f.ema = { mean: cur.mean.slice(), std: cur.std.slice() };
      else for (c = 0; c < 3; c++) { f.ema.mean[c] += a * (cur.mean[c] - f.ema.mean[c]); f.ema.std[c] += a * (cur.std[c] - f.ema.std[c]); }
    }
    function regionStatsFromSubsample(face) { // frameSample rect, every 2nd px => same stats as full rect to within sampling noise
      var R = o.frameSample, w = R.w >> 1, h = R.h >> 1, x, y, d = face.data, j = 0;
      if (stat.width !== w || stat.height !== h) stat = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
      for (y = 0; y < h; y++) for (x = 0; x < w; x++, j += 4) { var s = ((R.y + 2 * y) * S + R.x + 2 * x) * 4; stat.data[j] = d[s]; stat.data[j + 1] = d[s + 1]; stat.data[j + 2] = d[s + 2]; stat.data[j + 3] = 255; }
      return Finish.labStats(Finish.toLab(stat, new Float32Array(w * h * 3)), w, { x: 0, y: 0, w: w, h: h });
    }

    f.measurePlate = function (plateImg, regions) {
      var r = base.measurePlate(plateImg, regions);
      if (!base.plate) throw new Error('finish.js needs the f.plate() patch');
      P = base.plate(); f.target = base.target; f.noiseSigma = base.noiseSigma;
      var i, cx, cy, x, y, acc;
      addMap = new Float32Array(N); for (i = 0; i < N; i++) addMap[i] = P.skin[i] * narrow[i] * P.detail[i];
      for (cy = 0; cy < LW; cy++) for (cx = 0; cx < LW; cx++) { acc = 0; for (y = 0; y < CELL; y += 2) for (x = 0; x < CELL; x += 2) acc += P.lumBlur[(cy * CELL + y) * S + cx * CELL + x]; plateLow[cy * LW + cx] = acc / (CELL * CELL / 4); }
      f.ema = null; f.ready = true; lastUpdateFrame = -1e9;
      if (f._gl) f._gl.uploadPlate();
      return r;
    };

    /* -------- CPU: gain-map update (every Nth frame) -------- */
    function updateGainMap(face, ls, cs) {
      var t0 = now(), d = face.data, cx, cy, sx, sy, k, c, ss = lowSrc.data;
      emaUpdate(regionStatsFromSubsample(face));
      var cp = colorParams(f.ema, f.target), m = f.ema.mean;
      // 64x64 average (4x4 samples per 8x8 cell)
      for (cy = 0; cy < LW; cy++) for (cx = 0; cx < LW; cx++) {
        var r = 0, g = 0, b = 0;
        for (sy = 1; sy < CELL; sy += 2) for (sx = 1; sx < CELL; sx += 2) { var s = ((cy * CELL + sy) * S + cx * CELL + sx) * 4; r += d[s]; g += d[s + 1]; b += d[s + 2]; }
        k = (cy * LW + cx) * 4; ss[k] = r / 16 + 0.5; ss[k + 1] = g / 16 + 0.5; ss[k + 2] = b / 16 + 0.5; ss[k + 3] = 255;
      }
      Finish.toLab(lowSrc, labLow);
      for (k = 0, c = 0; k < NL; k++, c += 3) { var w = cs * wideLow[k]; for (var q = 0; q < 3; q++) { var v = labLow[c + q], sh = (v - m[q]) * cp.gain[q] + m[q] + cp.off[q]; labLow[c + q] = v + (sh - v) * w; } }
      Finish.fromLab(labLow, lowOut);
      var so = lowOut.data;
      for (k = 0; k < NL; k++) lumLow[k] = 0.299 * so[k * 4] + 0.587 * so[k * 4 + 1] + 0.114 * so[k * 4 + 2];
      boxBlurLow(lumLow, blurA, blurB, 3); boxBlurLow(blurA, blurB, lumLow, 3); boxBlurLow(blurB, blurA, lumLow, 3); // ~ sigma 28 px
      for (k = 0; k < NL; k++) {
        var ratio = clamp(plateLow[k] / Math.max(blurA[k], 1), o.ratioMin, o.ratioMax), mul = 1 + (ratio - 1) * ls * wideLow[k];
        for (c = 0; c < 3; c++) gLow[k * 3 + c] = clamp(so[k * 4 + c] * mul / Math.max(ss[k * 4 + c], 4), 0.3, 3);
        sfLow[k] = 1 + o.shadowBoost * (1 - (0.299 * so[k * 4] + 0.587 * so[k * 4 + 1] + 0.114 * so[k * 4 + 2]) * mul / 255) - o.shadowBoost * 0.5;
      }
      // bilinear upsample to full-res gain map + grain amplitude
      var X, Y, i = 0;
      for (Y = 0; Y < S; Y++) {
        var ya = yi0[Y], yb = yi1[Y], fy = yf[Y];
        for (X = 0; X < S; X++, i++) {
          var a = xi0[X], bb = xi1[X], fx = xf[X], i00 = (ya + a), i10 = (ya + bb), i01 = (yb + a), i11 = (yb + bb);
          var w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
          G[i * 3] = gLow[i00 * 3] * w00 + gLow[i10 * 3] * w10 + gLow[i01 * 3] * w01 + gLow[i11 * 3] * w11;
          G[i * 3 + 1] = gLow[i00 * 3 + 1] * w00 + gLow[i10 * 3 + 1] * w10 + gLow[i01 * 3 + 1] * w01 + gLow[i11 * 3 + 1] * w11;
          G[i * 3 + 2] = gLow[i00 * 3 + 2] * w00 + gLow[i10 * 3 + 2] * w10 + gLow[i01 * 3 + 2] * w01 + gLow[i11 * 3 + 2] * w11;
          WG[i] = narrow[i] * (sfLow[i00] * w00 + sfLow[i10] * w10 + sfLow[i01] * w01 + sfLow[i11] * w11);
        }
      }
      return now() - t0;
    }

    function idScale(face) {
      if (!o.identityGuard) return 1;
      var sim = o.identityGuard(face); if (typeof sim !== 'number' || isNaN(sim)) return 1;
      var t = clamp((sim - o.idLo) / (o.idHi - o.idLo), 0, 1); return t * t * (3 - 2 * t);
    }

    // CPU apply: in place on a 512x512 RGBA ImageData-like. Same state contract as finish.js apply.
    f.apply = function (face, state) {
      state = state || {};
      if (!f.ready) throw new Error('measurePlate first');
      if (face.width !== S || face.height !== S) throw new Error('face must be 512x512');
      var T0 = now(), T = f.timing, d = face.data, k;
      var blend = state.lost ? 0 : clamp(state.blend == null ? 1 : state.blend, 0, 1);
      var upd = 0, isUpd = false;
      if (blend > 0) {
        var cs = (state.colorStrength == null ? o.colorStrength : state.colorStrength) * blend;
        var lsBase = (state.lightStrength == null ? o.lightStrength : state.lightStrength) * blend;
        if (f.frameNo - lastUpdateFrame >= every || f._dirty !== (cs + ':' + lsBase)) {
          isUpd = true; idCache = idScale(face); f._dirty = cs + ':' + lsBase;
          upd = updateGainMap(face, lsBase * idCache, cs); lastUpdateFrame = f.frameNo;
        }
        var ds = (state.detailStrength == null ? o.detailStrength : state.detailStrength) * blend * idCache;
        var gs = (state.grainStrength == null ? o.grainStrength : state.grainStrength) * blend, gsig = gs * f.noiseSigma;
        var seed = state.seed != null ? state.seed : (f.frameNo * 2654435761 + 12345) | 0;
        var off = ((seed * 2246822519) >>> 12) & NOISE_M; // pseudo-random start in the bank
        var Ad = addMap, nz = noise, Gm = G, W = WG, al = alpha255, j = 0;
        for (k = 0; k < N; k++, j += 3) {
          var gv = ds * Ad[k] + gsig * W[k] * nz[(k + off) & NOISE_M], p = k << 2;
          d[p] = d[p] * Gm[j] + gv; d[p + 1] = d[p + 1] * Gm[j + 1] + gv; d[p + 2] = d[p + 2] * Gm[j + 2] + gv;
          d[p + 3] = al[k] * blend;
        }
      } else for (k = 3; k < d.length; k += 4) d[k] = 0;
      var dt = now() - T0; T.frames++; T.total += dt; T.avgMs = T.total / T.frames; T.lastMs = dt;
      if (isUpd) { T.updates++; T.updateTotal += dt; T.updateAvgMs = T.updateTotal / T.updates; } else { T.steadyFrames++; T.steadyTotal += dt; T.steadyAvgMs = T.steadyTotal / T.steadyFrames; }
      state.out = { blend: blend, identityScale: idCache, updated: isUpd };
      f.frameNo++; return face;
    };

    /* -------- WebGL2 backend -------- */
    function initGL() {
      var canvas = opts.canvas, gl = opts.gl;
      if (!gl) {
        if (!canvas && typeof document !== 'undefined') { canvas = document.createElement('canvas'); canvas.width = canvas.height = S; }
        if (!canvas) throw new Error('no canvas/gl and no document');
        gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: false });
      }
      if (!gl) throw new Error('webgl2 unavailable');
      f.canvas = canvas || gl.canvas;
      function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; }
      function prog(fs, names) {
        var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
        var u = {}; names.forEach(function (n) { u[n] = gl.getUniformLocation(p, n); }); return { p: p, u: u };
      }
      var main = prog(FRAG, UNIFORMS), stats = prog(FRAG_STATS, STATS_UNIFORMS), vao = gl.createVertexArray();
      function tex(filter) { var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; }
      var tFace = tex(gl.LINEAR_MIPMAP_LINEAR), tLum = tex(gl.LINEAR), tAdd = tex(gl.LINEAR);
      var R = o.frameSample, sw = R.w >> 1, sh2 = R.h >> 1, fboTex = tex(gl.NEAREST), fbo = gl.createFramebuffer();
      gl.bindTexture(gl.TEXTURE_2D, fboTex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sw, sh2, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fboTex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      var buf = new Uint8Array(sw * sh2 * 4), DR = 64, glIdScale = 1, glLastUpdate = -1e9, glStat = { width: sw, height: sh2, data: new Uint8ClampedArray(sw * sh2 * 4) };
      var api = {
        uploadPlate: function () {
          var lum = new Uint8Array(N), add = new Uint8Array(N), i; for (i = 0; i < N; i++) { lum[i] = clamp(Math.round(P.lumBlur[i]), 0, 255); add[i] = clamp(Math.round((addMap[i] / (2 * DR) + 0.5) * 255), 0, 255); }
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.bindTexture(gl.TEXTURE_2D, tLum); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, S, S, 0, gl.RED, gl.UNSIGNED_BYTE, lum);
          gl.bindTexture(gl.TEXTURE_2D, tAdd); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, S, S, 0, gl.RED, gl.UNSIGNED_BYTE, add);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        },
        render: function (source, state) {
          state = state || {}; var T0 = now(), T = f.timing;
          var blend = state.lost ? 0 : clamp(state.blend == null ? 1 : state.blend, 0, 1);
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tFace);
          gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
          if (source.data && source.width) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, source.data);
          else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.bindVertexArray(vao);
          var isUpd = blend > 0 && (f.frameNo - glLastUpdate >= every || !f.ema);
          if (isUpd) { // tiny readback: frameSample region at half res (~35x30 px) -> EMA on CPU
            gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, sw, sh2); gl.useProgram(stats.p);
            gl.uniform1i(stats.u.uFace, 0); gl.uniform4f(stats.u.uRect, R.x / S, R.y / S, R.w / S, R.h / S); gl.uniform1f(stats.u.uStatsLod, 1);
            gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, sw, sh2, gl.RGBA, gl.UNSIGNED_BYTE, buf); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            for (var y = 0; y < sh2; y++) { var srcRow = (sh2 - 1 - y) * sw * 4; for (var x = 0; x < sw * 4; x++) glStat.data[y * sw * 4 + x] = buf[srcRow + x]; } // readPixels is bottom-up
            emaUpdate(Finish.labStats(Finish.toLab(glStat, new Float32Array(sw * sh2 * 3)), sw, { x: 0, y: 0, w: sw, h: sh2 }));
            if (state.identityScale != null) glIdScale = clamp(state.identityScale, 0, 1);
            glLastUpdate = f.frameNo;
          } else if (state.identityScale != null) glIdScale = clamp(state.identityScale, 0, 1);
          var cp = f.ema ? colorParams(f.ema, f.target) : { gain: [1, 1, 1], off: [0, 0, 0] }, m = f.ema ? f.ema.mean : [0, 0, 0];
          var cs = (state.colorStrength == null ? o.colorStrength : state.colorStrength) * blend;
          var ls = (state.lightStrength == null ? o.lightStrength : state.lightStrength) * blend * glIdScale;
          var ds = (state.detailStrength == null ? o.detailStrength : state.detailStrength) * blend * glIdScale;
          var gs = (state.grainStrength == null ? o.grainStrength : state.grainStrength) * blend;
          var seed = state.seed != null ? state.seed : f.frameNo;
          gl.viewport(0, 0, f.canvas.width, f.canvas.height); gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
          gl.useProgram(main.p); var u = main.u;
          gl.uniform1i(u.uFace, 0); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tLum); gl.uniform1i(u.uPlateLum, 1);
          gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, tAdd); gl.uniform1i(u.uPlateAdd, 2); gl.activeTexture(gl.TEXTURE0);
          gl.uniform3f(u.uSrcMean, m[0], m[1], m[2]); gl.uniform3f(u.uColorGain, cp.gain[0], cp.gain[1], cp.gain[2]); gl.uniform3f(u.uColorOff, cp.off[0], cp.off[1], cp.off[2]);
          gl.uniform4f(u.uEllipse, o.ellipse.cx, o.ellipse.cy, o.ellipse.rx, o.ellipse.ry); gl.uniform2f(u.uFeather, o.wideFeather, o.narrowFeather); gl.uniform2f(u.uRatioRange, o.ratioMin, o.ratioMax);
          gl.uniform1f(u.uCs, cs); gl.uniform1f(u.uLs, ls); gl.uniform1f(u.uDs, ds); gl.uniform1f(u.uGs, gs); gl.uniform1f(u.uBlend, blend);
          gl.uniform1f(u.uSeed, seed % 9973); gl.uniform1f(u.uNoiseSigma, f.noiseSigma); gl.uniform1f(u.uShadowBoost, o.shadowBoost); gl.uniform1f(u.uDetailRange, DR); gl.uniform1f(u.uLightLod, 4);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          var dt = now() - T0; T.frames++; T.total += dt; T.avgMs = T.total / T.frames; T.lastMs = dt; // CPU-side submit cost only; GPU time not measured
          state.out = { blend: blend, identityScale: glIdScale, updated: isUpd }; f.frameNo++; return f.canvas;
        }
      };
      return api;
    }

    var mode = opts.mode || 'auto';
    if (mode !== 'cpu') {
      try { f._gl = initGL(); f.backend = 'webgl2'; } catch (e) { f._gl = null; f.fallbackReason = String(e && e.message || e); if (mode === 'webgl2') throw e; }
    } else f.fallbackReason = 'mode=cpu';

    f.render = function (source, state) {
      if (f.backend === 'webgl2') {
        try { return f._gl.render(source, state); } catch (e) { f.backend = 'cpu'; f.fallbackReason = 'runtime: ' + (e && e.message || e); f._gl = null; }
      }
      var img = source;
      if (!(source && source.data)) { // canvas / video -> ImageData (browser only)
        var c = f._scratch || (f._scratch = document.createElement('canvas')); c.width = c.height = S;
        var cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(source, 0, 0, S, S); img = cx.getImageData(0, 0, S, S);
      }
      f.apply(img, state);
      if (f.canvas && f.canvas.getContext) { var o2 = f.canvas.getContext('2d'); if (o2) o2.putImageData(img, 0, 0); }
      return f.canvas || img;
    };
    f.masks = base.masks;
    return f;
  }

  var FinishFast = { create: create, FRAG: FRAG, VERT: VERT, FRAG_STATS: FRAG_STATS, UNIFORMS: UNIFORMS, STATS_UNIFORMS: STATS_UNIFORMS, colorParams: colorParams };
  if (typeof module !== 'undefined' && module.exports) module.exports = FinishFast; else root.FinishFast = FinishFast;
})(typeof self !== 'undefined' ? self : this);
