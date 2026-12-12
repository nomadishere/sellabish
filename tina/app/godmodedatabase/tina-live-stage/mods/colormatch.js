'use strict';
// colormatch.js - match live FlashHead frames to the idle plate (colour + grain).
// Pure JS. ImageData-like objects: { data:Uint8ClampedArray|Uint8Array (RGBA), width, height }.
// API: ColorMatch.fit(idle, live, region, opts) -> params
//      ColorMatch.apply(live, params, seed) -> new ImageData-like (RGBA, A=255)
//      ColorMatch.error(idle, live, region) -> { ringMeanAbs, dE, stdDiff, hfDiff }   (for before/after)
// region: { cx, cy, rx, ry,            // face ellipse
//           ringLo=1.0, ringHi=1.35,   // ring = ellipse radius band (normalised) around the face
//           mouth: {cx,cy,rx,ry} }     // excluded from the ring (inflated by mouthPad)
// Lab mean/std match (per L,a,b: gain = std_idle/std_live clamped, offset = mean_idle - gain*mean_live),
// plus grain: HF residual (L minus 3x3 box) std compared; live noisier -> 'reduce' blend toward blur,
// live cleaner -> 'add' gaussian grain. Everything measured on the ring only (not the face, so mouth/expression do not bias it).
const D65 = [0.95047, 1, 1.08883];
function s2l(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
function l2s(v) { v = v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; return v < 0 ? 0 : v > 1 ? 255 : v * 255; }
function f(t) { return t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116; }
function finv(t) { const t3 = t * t * t; return t3 > 216 / 24389 ? t3 : (116 * t - 16) / (24389 / 27); }
function rgb2lab(r, g, b, o) {
  const R = s2l(r), G = s2l(g), B = s2l(b);
  const X = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / D65[0], Y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B, Z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / D65[2];
  const fx = f(X), fy = f(Y), fz = f(Z); o[0] = 116 * fy - 16; o[1] = 500 * (fx - fy); o[2] = 200 * (fy - fz);
}
function lab2rgb(L, a, b, o) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const X = finv(fx) * D65[0], Y = finv(fy), Z = finv(fz) * D65[2];
  o[0] = l2s(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z); o[1] = l2s(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z); o[2] = l2s(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z);
}
function ellR(x, y, e) { const dx = (x - e.cx) / e.rx, dy = (y - e.cy) / e.ry; return Math.sqrt(dx * dx + dy * dy); }
function ringMask(w, h, region, mouthPad) {
  const lo = region.ringLo == null ? 1.0 : region.ringLo, hi = region.ringHi == null ? 1.35 : region.ringHi;
  const m = new Uint8Array(w * h); let n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { // 1px border kept free for the 3x3 residual
    const r = ellR(x, y, region); if (r < lo || r > hi) continue;
    if (region.mouth) { const mm = region.mouth; if (ellR(x, y, { cx: mm.cx, cy: mm.cy, rx: mm.rx * mouthPad, ry: mm.ry * mouthPad }) <= 1) continue; }
    m[y * w + x] = 1; n++;
  } return { m, n };
}
function labPlanes(img) { const { data, width: w, height: h } = img, P = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)], o = [0, 0, 0];
  for (let i = 0; i < w * h; i++) { rgb2lab(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], o); P[0][i] = o[0]; P[1][i] = o[1]; P[2][i] = o[2]; } return P; }
function hf(L, w, h) { const R = new Float32Array(w * h); // L minus 3x3 box mean
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let s = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) s += L[(y + j) * w + x + k]; R[y * w + x] = L[y * w + x] - s / 9; } return R; }
function stats(P, M, w, h) { const mean = [0, 0, 0], std = [0, 0, 0]; let n = 0;
  for (let i = 0; i < w * h; i++) if (M[i]) { n++; for (let c = 0; c < 3; c++) mean[c] += P[c][i]; }
  for (let c = 0; c < 3; c++) mean[c] /= n;
  for (let i = 0; i < w * h; i++) if (M[i]) for (let c = 0; c < 3; c++) { const d = P[c][i] - mean[c]; std[c] += d * d; }
  for (let c = 0; c < 3; c++) std[c] = Math.sqrt(std[c] / n); return { mean, std, n }; }
function hfStd(H, M, w, h) { let s = 0, n = 0; for (let i = 0; i < w * h; i++) if (M[i]) { s += H[i] * H[i]; n++; } return Math.sqrt(s / n); }
function mulberry(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(R) { let u = 0, v = 0; while (!u) u = R(); while (!v) v = R(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

function fit(idle, live, region, opts) {
  const o = Object.assign({ gainMin: 0.6, gainMax: 1.6, mouthPad: 1.3, minRingPx: 200 }, opts || {});
  if (idle.width !== live.width || idle.height !== live.height) throw new Error('size mismatch');
  const w = idle.width, h = idle.height, { m, n } = ringMask(w, h, region, o.mouthPad);
  if (n < o.minRingPx) throw new Error('ring too small: ' + n + ' px');
  const Pi = labPlanes(idle), Pl = labPlanes(live), si = stats(Pi, m, w, h), sl = stats(Pl, m, w, h);
  const gain = [], offset = [];
  for (let c = 0; c < 3; c++) { let g = sl.std[c] > 1e-6 ? si.std[c] / sl.std[c] : 1; g = Math.min(o.gainMax, Math.max(o.gainMin, g));
    // std includes noise: noisier live inflates its std; the L gain is refined below from the denoised signal
    gain.push(g); offset.push(si.mean[c] - g * sl.mean[c]); }
  // grain: HF std of L on the ring (noise + texture). Compare after gain so the comparison is in the output domain.
  const hi = hfStd(hf(Pi[0], w, h), m, w, h), hl = hfStd(hf(Pl[0], w, h), m, w, h) * gain[0];
  let add = 0, reduce = 0;
  if (hl > hi * 1.05) reduce = Math.min(0.9, 1 - hi / hl); // live noisier -> blend toward blur by this amount
  else if (hi > hl * 1.05) add = Math.sqrt(Math.max(0, hi * hi - hl * hl)); // live cleaner -> add gaussian grain (L units)
  return { space: 'lab', gain, offset, grain: { idleHF: hi, liveHF: hl, add, reduce }, ringPx: n, idleStats: si, liveStats: sl };
}

function apply(live, p, seed) {
  const w = live.width, h = live.height, src = live.data, out = new Uint8ClampedArray(w * h * 4), R = mulberry(seed == null ? 1 : seed), lab = [0, 0, 0], rgb = [0, 0, 0];
  // optional noise reduction on L (3x3 box) before grading, strength = p.grain.reduce
  const P = labPlanes(live);
  if (p.grain.reduce > 0) { const Lb = new Float32Array(w * h), L = P[0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const yy = y + j, xx = x + k; if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue; s += L[yy * w + xx]; n++; } Lb[y * w + x] = s / n; }
    for (let i = 0; i < w * h; i++) L[i] = L[i] * (1 - p.grain.reduce) + Lb[i] * p.grain.reduce; }
  for (let i = 0; i < w * h; i++) {
    lab[0] = P[0][i] * p.gain[0] + p.offset[0]; lab[1] = P[1][i] * p.gain[1] + p.offset[1]; lab[2] = P[2][i] * p.gain[2] + p.offset[2];
    if (p.grain.add > 0) lab[0] += gauss(R) * p.grain.add;
    lab2rgb(lab[0], lab[1], lab[2], rgb); out[i * 4] = rgb[0]; out[i * 4 + 1] = rgb[1]; out[i * 4 + 2] = rgb[2]; out[i * 4 + 3] = 255;
  }
  return { data: out, width: w, height: h };
}

function error(idle, live, region, opts) {
  const o = Object.assign({ mouthPad: 1.3 }, opts || {}), w = idle.width, h = idle.height, { m } = ringMask(w, h, region, o.mouthPad);
  const Pi = labPlanes(idle), Pl = labPlanes(live); let ma = 0, dE = 0, n = 0;
  for (let i = 0; i < w * h; i++) if (m[i]) { n++; for (let c = 0; c < 3; c++) ma += Math.abs(idle.data[i * 4 + c] - live.data[i * 4 + c]);
    dE += Math.hypot(Pi[0][i] - Pl[0][i], Pi[1][i] - Pl[1][i], Pi[2][i] - Pl[2][i]); }
  const si = stats(Pi, m, w, h), sl = stats(Pl, m, w, h);
  const meanDE = Math.hypot(si.mean[0] - sl.mean[0], si.mean[1] - sl.mean[1], si.mean[2] - sl.mean[2]); // colour cast of the ring as a whole
  return { ringMeanAbs: ma / (3 * n), ringMeanDeltaE: meanDE, perPixelDeltaE: dE / n,
    stdDiff: Math.abs(si.std[0] - sl.std[0]), hfDiff: Math.abs(hfStd(hf(Pi[0], w, h), m, w, h) - hfStd(hf(Pl[0], w, h), m, w, h)) };
}
const ColorMatch = { fit, apply, error, rgb2lab, lab2rgb };
module.exports = { ColorMatch, fit, apply, error };
