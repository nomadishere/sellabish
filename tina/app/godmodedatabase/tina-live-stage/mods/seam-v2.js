'use strict';
// seam-v2.js - multi-band feathered blend + ring colour match + plate fallback.
// Pure JS, RGBA arrays (Uint8ClampedArray/Uint8Array/Array), same size w*h. Alpha channel ignored (output A=255).
// API: seamBlend(gen, plate, w, h, opts) -> { out:Uint8ClampedArray, info }
//      oldRadialBlend(gen, plate, w, h, zone) -> Uint8ClampedArray  (reference for the current design)
const ZONE = { cx: 268, cy: 385, rx: 125, ry: 100 };
const DEF = { zone: ZONE, core: 0.45, ringLo: 0.80, ringHi: 1.05, sigmas: [1.2, 2.5, 5],
  gainMin: 0.7, gainMax: 1.4, maxMatchErr: 10, maskPow: 1 };

function rr(x, y, z) { const dx = (x - z.cx) / z.rx, dy = (y - z.cy) / z.ry; return Math.sqrt(dx * dx + dy * dy); }
// same shape as the canvas radial gradient: 1 inside core, linear to 0 at r=1
function alphaAt(r, core) { return r <= core ? 1 : r >= 1 ? 0 : 1 - (r - core) / (1 - core); }

function oldRadialBlend(gen, plate, w, h, zone) {
  zone = zone || ZONE; const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, a = alphaAt(rr(x, y, zone), 0.45);
    for (let c = 0; c < 3; c++) out[i + c] = plate[i + c] * (1 - a) + gen[i + c] * a; out[i + 3] = 255;
  } return out;
}

function kernel(s) { const r = Math.max(1, Math.ceil(s * 3)), k = new Float32Array(2 * r + 1); let t = 0;
  for (let i = -r; i <= r; i++) { k[i + r] = Math.exp(-i * i / (2 * s * s)); t += k[i + r]; }
  for (let i = 0; i < k.length; i++) k[i] /= t; return k; }
function blur(src, w, h, s) { // separable gaussian, clamped edges, Float32Array w*h
  const k = kernel(s), r = (k.length - 1) / 2, tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0;
    for (let j = -r; j <= r; j++) a += k[j + r] * src[y * w + Math.min(w - 1, Math.max(0, x + j))]; tmp[y * w + x] = a; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let a = 0;
    for (let j = -r; j <= r; j++) a += k[j + r] * tmp[Math.min(h - 1, Math.max(0, y + j)) * w + x]; out[y * w + x] = a; }
  return out;
}
function chan(a, w, h, c) { const f = new Float32Array(w * h); for (let i = 0; i < w * h; i++) f[i] = a[i * 4 + c]; return f; }

function ringStats(gen, plate, w, h, o) {
  const z = o.zone, st = []; let n = 0;
  const sg = [0, 0, 0], sp = [0, 0, 0], qg = [0, 0, 0], qp = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = rr(x, y, z);
    if (r < o.ringLo || r > o.ringHi) continue; const i = (y * w + x) * 4; n++;
    for (let c = 0; c < 3; c++) { const g = gen[i + c], p = plate[i + c]; sg[c] += g; sp[c] += p; qg[c] += g * g; qp[c] += p * p; } }
  if (n < 50) return null;
  for (let c = 0; c < 3; c++) { const mg = sg[c] / n, mp = sp[c] / n;
    st.push({ mg, mp, sdg: Math.sqrt(Math.max(1e-6, qg[c] / n - mg * mg)), sdp: Math.sqrt(Math.max(1e-6, qp[c] / n - mp * mp)) }); }
  return { n, ch: st };
}

function seamBlend(gen, plate, w, h, opts) {
  const o = Object.assign({}, DEF, opts || {}); const z = o.zone;
  const info = { fallback: false, ringN: 0, gain: [], offset: [], errBefore: 0, errAfter: 0 };
  const plateOut = () => { const out = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < out.length; i++) out[i] = (i & 3) === 3 ? 255 : plate[i]; return out; };
  const rs = ringStats(gen, plate, w, h, o);
  if (!rs) { info.fallback = true; info.reason = 'ring too small'; return { out: plateOut(), info }; }
  info.ringN = rs.n;
  // 1. per-channel mean/variance match (gain clamped), applied to whole generated frame
  const G = [], P = [];
  for (let c = 0; c < 3; c++) { const s = rs.ch[c];
    const gain = Math.min(o.gainMax, Math.max(o.gainMin, s.sdp / s.sdg)); info.gain.push(gain); info.offset.push(s.mp - s.mg * gain);
    const f = chan(gen, w, h, c); for (let i = 0; i < f.length; i++) f[i] = f[i] * gain + (s.mp - s.mg * gain);
    G.push(f); P.push(chan(plate, w, h, c)); }
  // 2. match error in ring (before / after), fallback decision
  let eb = 0, ea = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = rr(x, y, z); if (r < o.ringLo || r > o.ringHi) continue; const i = y * w + x; n++;
    for (let c = 0; c < 3; c++) { eb += Math.abs(gen[i * 4 + c] - P[c][i]); ea += Math.abs(G[c][i] - P[c][i]); } }
  info.errBefore = eb / (n * 3); info.errAfter = ea / (n * 3);
  if (info.errAfter > o.maxMatchErr) { info.fallback = true; info.reason = 'match error ' + info.errAfter.toFixed(1) + ' > ' + o.maxMatchErr; return { out: plateOut(), info }; }
  // 3. mask, then 3-level undecimated Laplacian blend; coarser bands use a wider-blurred mask
  const M = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) M[y * w + x] = Math.pow(alphaAt(rr(x, y, z), o.core), o.maskPow);
  const sig = o.sigmas, masks = [M, blur(M, w, h, sig[0]), blur(M, w, h, sig[1]), blur(M, w, h, sig[2])];
  const out = new Uint8ClampedArray(w * h * 4);
  for (let c = 0; c < 3; c++) {
    const gl = [G[c]], pl = [P[c]];
    for (const s of sig) { gl.push(blur(G[c], w, h, s)); pl.push(blur(P[c], w, h, s)); }
    for (let i = 0; i < w * h; i++) { let v = 0;
      for (let b = 0; b < 3; b++) { const m = masks[b]; v += (gl[b][i] - gl[b + 1][i]) * m[i] + (pl[b][i] - pl[b + 1][i]) * (1 - m[i]); }
      const m = masks[3]; v += gl[3][i] * m[i] + pl[3][i] * (1 - m[i]); out[i * 4 + c] = v; }
  }
  for (let i = 0; i < w * h; i++) out[i * 4 + 3] = 255;
  return { out, info };
}
module.exports = { seamBlend, oldRadialBlend, ZONE, DEFAULTS: DEF, rr };
