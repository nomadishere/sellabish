/* finish.js - compositing finish for the GPU face (film-VFX style). No DOM needed.
   Finish.create(opts) -> f; f.measurePlate(plateImageData, regions); f.apply(faceImageData, state)
   ImageData-like = {width,height,data:Uint8ClampedArray RGBA}. Face is 512x512. */
(function (root) {
  'use strict';
  var FACE = { x: 30, y: 70, s: 820 }, MOUTH = { cx: 268, cy: 385, rx: 125, ry: 100 };
  var now = (typeof performance !== 'undefined' && performance.now) ? function () { return performance.now(); } : function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function smoothstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

  // sRGB <-> linear LUTs
  var LIN = new Float32Array(256), ENC = new Uint8ClampedArray(4097), i;
  for (i = 0; i < 256; i++) { var c = i / 255; LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  for (i = 0; i <= 4096; i++) { var l = i / 4096; ENC[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055)); }
  var XN = 0.95047, ZN = 1.08883;
  function fwd(t) { return t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116; }
  function inv(t) { var t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; }

  function toLab(img, out) { // out Float32Array(3*N): L,a,b
    var d = img.data, n = img.width * img.height, j = 0, k;
    for (k = 0; k < n; k++, j += 3) {
      var r = LIN[d[k * 4]], g = LIN[d[k * 4 + 1]], b = LIN[d[k * 4 + 2]];
      var fx = fwd((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / XN);
      var fy = fwd(0.2126729 * r + 0.7151522 * g + 0.0721750 * b);
      var fz = fwd((0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / ZN);
      out[j] = 116 * fy - 16; out[j + 1] = 500 * (fx - fy); out[j + 2] = 200 * (fy - fz);
    }
    return out;
  }
  function fromLab(lab, img) {
    var d = img.data, n = img.width * img.height, j = 0, k;
    for (k = 0; k < n; k++, j += 3) {
      var fy = (lab[j] + 16) / 116, fx = fy + lab[j + 1] / 500, fz = fy - lab[j + 2] / 200;
      var X = inv(fx) * XN, Y = inv(fy), Z = inv(fz) * ZN;
      var r = 3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z;
      var g = -0.9692660 * X + 1.8760108 * Y + 0.0415560 * Z;
      var b = 0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z;
      d[k * 4] = ENC[(clamp(r, 0, 1) * 4096 + 0.5) | 0];
      d[k * 4 + 1] = ENC[(clamp(g, 0, 1) * 4096 + 0.5) | 0];
      d[k * 4 + 2] = ENC[(clamp(b, 0, 1) * 4096 + 0.5) | 0];
    }
  }
  function labStats(lab, w, rg) { // mean & std per channel over region
    var m = [0, 0, 0], s = [0, 0, 0], n = rg.w * rg.h, x, y, c, j;
    for (y = rg.y; y < rg.y + rg.h; y++) for (x = rg.x; x < rg.x + rg.w; x++) { j = (y * w + x) * 3; for (c = 0; c < 3; c++) m[c] += lab[j + c]; }
    for (c = 0; c < 3; c++) m[c] /= n;
    for (y = rg.y; y < rg.y + rg.h; y++) for (x = rg.x; x < rg.x + rg.w; x++) { j = (y * w + x) * 3; for (c = 0; c < 3; c++) { var e = lab[j + c] - m[c]; s[c] += e * e; } }
    for (c = 0; c < 3; c++) s[c] = Math.sqrt(s[c] / n);
    return { mean: m, std: s };
  }
  function lumOf(img, out) {
    var d = img.data, n = img.width * img.height, k;
    for (k = 0; k < n; k++) out[k] = 0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2];
    return out;
  }
  // O(N) gaussian approx: 3 box passes, separable, edge-clamped
  function boxPass(src, dst, w, h, r, horiz) {
    var len = horiz ? w : h, lines = horiz ? h : w, st = horiz ? 1 : w, ls = horiz ? w : 1, inv = 1 / (2 * r + 1), l, i, base, acc;
    for (l = 0; l < lines; l++) {
      base = l * ls; acc = 0;
      for (i = -r; i <= r; i++) acc += src[base + clamp(i, 0, len - 1) * st];
      for (i = 0; i < len; i++) {
        dst[base + i * st] = acc * inv;
        acc += src[base + Math.min(i + r + 1, len - 1) * st] - src[base + Math.max(i - r, 0) * st];
      }
    }
  }
  function gblur(src, w, h, sigma, tmp, out) {
    var r = Math.max(1, Math.round(Math.sqrt(12 * sigma * sigma / 3 + 1) / 2 - 0.5)), p;
    var a = src, b = tmp, c;
    for (p = 0; p < 3; p++) { boxPass(a, b, w, h, r, true); boxPass(b, out, w, h, r, false); a = out; }
    return out;
  }
  function rng(seed) { var s = (seed | 0) || 0x9e3779b9; return function () { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

  // seam mask: 1 inside, smooth falloff to 0 at ellipse edge; feather = fraction of radius used for falloff
  function seamMask(w, h, e, out) {
    out = out || new Float32Array(w * h);
    var x, y, k = 0, f = clamp(e.feather, 0.001, 1);
    for (y = 0; y < h; y++) for (x = 0; x < w; x++, k++) {
      var dx = (x - e.cx) / e.rx, dy = (y - e.cy) / e.ry, r = Math.sqrt(dx * dx + dy * dy);
      out[k] = 1 - smoothstep(1 - f, 1, r);
    }
    return out;
  }

  function create(opts) {
    opts = opts || {};
    var o = {
      size: 512, face: opts.face || FACE, mouth: opts.mouth || MOUTH,
      emaAlpha: opts.emaAlpha == null ? 0.12 : opts.emaAlpha,
      colorStrength: opts.colorStrength == null ? 0.85 : opts.colorStrength,
      lightStrength: opts.lightStrength == null ? 1 : opts.lightStrength,
      ratioMin: 0.85, ratioMax: 1.15, lightSigma: opts.lightSigma || 28,
      detailStrength: opts.detailStrength == null ? 0.4 : opts.detailStrength,
      detailSigma: opts.detailSigma || 2.5,
      grainStrength: opts.grainStrength == null ? 1 : opts.grainStrength, shadowBoost: opts.shadowBoost == null ? 0.9 : opts.shadowBoost,
      frameSample: opts.frameSample || { x: 110, y: 290, w: 70, h: 60 },
      ellipse: opts.ellipse || { cx: 256, cy: 262, rx: 238, ry: 252 },
      wideFeather: opts.wideFeather || 0.38, narrowFeather: opts.narrowFeather || 0.12,
      identityGuard: opts.identityGuard || null, idLo: opts.idLo == null ? 0.45 : opts.idLo, idHi: opts.idHi == null ? 0.8 : opts.idHi
    };
    var S = o.size, N = S * S;
    var f = {
      opts: o, ready: false, target: null, noiseSigma: 2, ema: null, frameNo: 0,
      timing: { color: 0, light: 0, detail: 0, grain: 0, mask: 0, total: 0, frames: 0, avgMs: 0 },
      seamMask: seamMask
    };
    var lab = new Float32Array(N * 3), lumF = new Float32Array(N), tmp = new Float32Array(N), blurF = new Float32Array(N);
    var plate = { lumBlur: null, detail: null, skin: null }, masks = null;

    f.buildMasks = function () {
      var t = now();
      masks = { wide: seamMask(S, S, { cx: o.ellipse.cx, cy: o.ellipse.cy, rx: o.ellipse.rx, ry: o.ellipse.ry, feather: o.wideFeather }),
                narrow: seamMask(S, S, { cx: o.ellipse.cx, cy: o.ellipse.cy, rx: o.ellipse.rx, ry: o.ellipse.ry, feather: o.narrowFeather }) };
      f.timing.mask += now() - t; return masks;
    };
    f.buildMasks();

    // regions: {skin:{x,y,w,h} plate-space neck/ear sample, flat:{x,y,w,h} flat patch for noise}
    f.measurePlate = function (plateImg, regions) {
      regions = regions || {};
      var pw = plateImg.width, ph = plateImg.height, pd = plateImg.data, pl = new Float32Array(pw * ph * 3);
      var skin = regions.skin || { x: 380, y: 880, w: 80, h: 60 }, flat = regions.flat || skin;
      skin = { x: skin.x | 0, y: skin.y | 0, w: skin.w | 0, h: skin.h | 0 };
      // Lab stats only over the sample rectangle (avoid full-plate convert)
      var sub = { width: skin.w, height: skin.h, data: new Uint8ClampedArray(skin.w * skin.h * 4) }, x, y;
      for (y = 0; y < skin.h; y++) for (x = 0; x < skin.w; x++) { var s = ((skin.y + y) * pw + skin.x + x) * 4, d = (y * skin.w + x) * 4; sub.data[d] = pd[s]; sub.data[d + 1] = pd[s + 1]; sub.data[d + 2] = pd[s + 2]; sub.data[d + 3] = 255; }
      var sl = toLab(sub, new Float32Array(skin.w * skin.h * 3));
      f.target = labStats(sl, skin.w, { x: 0, y: 0, w: skin.w, h: skin.h });
      // noise sigma from flat patch: sd of (px - 3x3 mean) * sqrt(9/8)
      var acc = 0, cnt = 0, fx0 = Math.max(1, flat.x | 0), fy0 = Math.max(1, flat.y | 0), fw = Math.min(flat.w, pw - fx0 - 1), fh = Math.min(flat.h, ph - fy0 - 1);
      for (y = fy0; y < fy0 + fh; y++) for (x = fx0; x < fx0 + fw; x++) {
        var m = 0, dy, dx, cl = 0;
        for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) { var q = ((y + dy) * pw + x + dx) * 4; m += 0.299 * pd[q] + 0.587 * pd[q + 1] + 0.114 * pd[q + 2]; }
        var c0 = (y * pw + x) * 4, v = 0.299 * pd[c0] + 0.587 * pd[c0 + 1] + 0.114 * pd[c0 + 2], e = v - m / 9;
        acc += e * e; cnt++;
      }
      f.noiseSigma = cnt ? Math.sqrt(acc / cnt) * Math.sqrt(9 / 8) : 2;
      // resample plate face rect into 512 space (bilinear)
      var F = o.face, k = F.s / S, plum = new Float32Array(N), skinM = new Float32Array(N), j = 0;
      for (y = 0; y < S; y++) for (x = 0; x < S; x++, j++) {
        var px = clamp(F.x + (x + 0.5) * k - 0.5, 0, pw - 1.001), py = clamp(F.y + (y + 0.5) * k - 0.5, 0, ph - 1.001);
        var ix = px | 0, iy = py | 0, ax = px - ix, ay = py - iy, ch, vals = [0, 0, 0];
        for (ch = 0; ch < 3; ch++) {
          var a = pd[(iy * pw + ix) * 4 + ch], b = pd[(iy * pw + ix + 1) * 4 + ch], c = pd[((iy + 1) * pw + ix) * 4 + ch], dd = pd[((iy + 1) * pw + ix + 1) * 4 + ch];
          vals[ch] = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + dd * ax) * ay;
        }
        plum[j] = 0.299 * vals[0] + 0.587 * vals[1] + 0.114 * vals[2];
        var Cb = 128 - 0.168736 * vals[0] - 0.331264 * vals[1] + 0.5 * vals[2], Cr = 128 + 0.5 * vals[0] - 0.418688 * vals[1] - 0.081312 * vals[2];
        skinM[j] = smoothstep(72, 80, Cb) * (1 - smoothstep(124, 132, Cb)) * smoothstep(128, 136, Cr) * (1 - smoothstep(170, 178, Cr));
      }
      var blurLow = gblur(plum, S, S, o.lightSigma, tmp, new Float32Array(N));
      var blurHi = gblur(plum, S, S, o.detailSigma, tmp, new Float32Array(N));
      var detail = new Float32Array(N), mc = o.mouth;
      for (j = 0, y = 0; y < S; y++) for (x = 0; x < S; x++, j++) {
        var mdx = (x - mc.cx) / mc.rx, mdy = (y - mc.cy) / mc.ry, mr = Math.sqrt(mdx * mdx + mdy * mdy);
        detail[j] = (plum[j] - blurHi[j]) * (0.25 + 0.75 * smoothstep(0.6, 1.1, mr)); // mouth moves: little plate detail there
      }
      gblur(skinM, S, S, 3, tmp, skinM.slice ? new Float32Array(N) : skinM); // soften
      var sk2 = gblur(skinM, S, S, 3, tmp, new Float32Array(N));
      plate = { lumBlur: blurLow, detail: detail, skin: sk2 };
      f.ready = true; f.ema = null; return { target: f.target, noiseSigma: f.noiseSigma };
    };

    function identityScale(face) {
      if (!o.identityGuard) return 1;
      var sim = o.identityGuard(face); if (typeof sim !== 'number' || isNaN(sim)) return 1;
      return smoothstep(o.idLo, o.idHi, sim);
    }

    // state: {lost:bool, blend:0..1, seed:int, colorStrength, detailStrength, grainStrength, lightStrength}
    f.apply = function (face, state) {
      state = state || {};
      if (!f.ready) throw new Error('Finish.measurePlate first');
      if (face.width !== S || face.height !== S) throw new Error('face must be ' + S + 'x' + S);
      var T0 = now(), T = f.timing, d = face.data, k, c;
      var blend = state.lost ? 0 : clamp(state.blend == null ? 1 : state.blend, 0, 1);
      var idS = identityScale(face);
      var cs = (state.colorStrength == null ? o.colorStrength : state.colorStrength) * blend;
      var ls = (state.lightStrength == null ? o.lightStrength : state.lightStrength) * blend * idS;
      var ds = (state.detailStrength == null ? o.detailStrength : state.detailStrength) * blend * idS;
      var gs = (state.grainStrength == null ? o.grainStrength : state.grainStrength) * blend;
      var wide = masks.wide, narrow = masks.narrow;

      // (1) Lab color match with EMA'd source stats
      var t = now();
      toLab(face, lab);
      var cur = labStats(lab, S, o.frameSample);
      if (!f.ema) f.ema = { mean: cur.mean.slice(), std: cur.std.slice() };
      else { var a = o.emaAlpha; for (c = 0; c < 3; c++) { f.ema.mean[c] += a * (cur.mean[c] - f.ema.mean[c]); f.ema.std[c] += a * (cur.std[c] - f.ema.std[c]); } }
      var gain = [0, 0, 0], off = [0, 0, 0], tg = f.target;
      for (c = 0; c < 3; c++) {
        var g = f.ema.std[c] > 1e-3 ? clamp(tg.std[c] / f.ema.std[c], 0.6, 1.6) : 1;
        gain[c] = Math.pow(g, c ? 0.5 : 0.35); // contrast shift softly, mostly mean shift
        off[c] = tg.mean[c] - f.ema.mean[c];
      }
      var j = 0;
      for (k = 0; k < N; k++, j += 3) {
        var w = cs * wide[k];
        for (c = 0; c < 3; c++) {
          var v = lab[j + c], m = f.ema.mean[c], shifted = (v - m) * gain[c] + m + off[c];
          lab[j + c] = v + (shifted - v) * w;
        }
      }
      fromLab(lab, face);
      T.color += now() - t; t = now();

      // (2) low-frequency lighting ratio
      lumOf(face, lumF);
      gblur(lumF, S, S, o.lightSigma, tmp, blurF);
      if (ls > 0) for (k = 0; k < N; k++) {
        var ratio = clamp(plate.lumBlur[k] / Math.max(blurF[k], 1), o.ratioMin, o.ratioMax);
        var mul = 1 + (ratio - 1) * ls * wide[k];
        d[k * 4] *= mul; d[k * 4 + 1] *= mul; d[k * 4 + 2] *= mul; // Uint8ClampedArray clamps
      }
      T.light += now() - t; t = now();

      // (3) high-frequency skin detail from sharp plate, luminance only, skin masked
      if (ds > 0) for (k = 0; k < N; k++) {
        var dl = ds * plate.skin[k] * narrow[k] * plate.detail[k];
        if (dl !== 0) { d[k * 4] += dl; d[k * 4 + 1] += dl; d[k * 4 + 2] += dl; }
      }
      T.detail += now() - t; t = now();

      // (4) per-frame grain, new seed each frame, face region only, heavier in shadows
      if (gs > 0 && f.noiseSigma > 0) {
        var seed = state.seed != null ? state.seed : (f.frameNo * 2654435761 + 12345) | 0, rnd = rng(seed), sg = f.noiseSigma * gs;
        for (k = 0; k < N; k++) {
          var m2 = narrow[k]; if (m2 <= 0) continue;
          var L = (0.299 * d[k * 4] + 0.587 * d[k * 4 + 1] + 0.114 * d[k * 4 + 2]) / 255;
          var wgt = (1 + o.shadowBoost * (1 - L) - o.shadowBoost * 0.5) * m2;
          var n = (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508; // Irwin-Hall, unit variance, zero mean
          var gv = n * sg * wgt; d[k * 4] += gv; d[k * 4 + 1] += gv; d[k * 4 + 2] += gv;
        }
      }
      T.grain += now() - t;

      // (5) alpha = wide seam mask * blend (0 => pure plate when lost)
      for (k = 0; k < N; k++) d[k * 4 + 3] = (wide[k] * blend * 255 + 0.5) | 0;
      f.frameNo++; T.frames++; var dt = now() - T0; T.total += dt; T.avgMs = T.total / T.frames; T.lastMs = dt;
      state.out = { blend: blend, identityScale: idS };
      return face;
    };
    f.masks = function () { return masks; };
    f.plate = function () { return plate; }; /* finish-fast patch */
    return f;
  }

  var Finish = { create: create, seamMask: seamMask, toLab: toLab, fromLab: fromLab, labStats: labStats, FACE: FACE, MOUTH: MOUTH };
  if (typeof module !== 'undefined' && module.exports) module.exports = Finish; else root.Finish = Finish;
})(typeof self !== 'undefined' ? self : this);
