'use strict';
const assert = require('assert');
const { check } = require('./mouth_check.js');
const W = 256, H = 256;
function face(blurSigma, noise) { // skin + dark mouth opening with teeth (vertical gaps) and tongue
  const d = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3;
    let c = [205, 160, 135]; const dx = (x - 128) / 26, dy = (y - 184) / 9;
    if (dx * dx + dy * dy < 1) { // inner mouth
      if (dy < 0.1) { c = (Math.floor((x - 100) / 4) % 2 === 0) ? [240, 238, 230] : [60, 30, 30]; } // teeth with gaps
      else c = [150, 70, 80]; // tongue
    }
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; }
  let out = d; if (blurSigma > 0) { // separable gaussian
    const r = Math.ceil(blurSigma * 3), k = []; let t = 0; for (let j = -r; j <= r; j++) { const v = Math.exp(-j * j / (2 * blurSigma * blurSigma)); k.push(v); t += v; } for (let j = 0; j < k.length; j++) k[j] /= t;
    const tmp = new Float32Array(d.length); out = new Float32Array(d.length);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = -r; j <= r; j++) s += k[j + r] * d[(y * W + Math.min(W - 1, Math.max(0, x + j))) * 3 + c]; tmp[(y * W + x) * 3 + c] = s; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) { let s = 0; for (let j = -r; j <= r; j++) s += k[j + r] * tmp[(Math.min(H - 1, Math.max(0, y + j)) * W + x) * 3 + c]; out[(y * W + x) * 3 + c] = s; } }
  const img = new Uint8ClampedArray(W * H * 4); let s = 5; const R = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) img[i * 4 + c] = out[i * 3 + c] + (R() - 0.5) * noise; img[i * 4 + 3] = 255; }
  return { data: img, width: W, height: H };
}
const opt = { mouth: { cx: 128, cy: 184, rx: 24, ry: 8 } };
const rows = [['sharp', 0], ['blur s=0.8', 0.8], ['blur s=1.5', 1.5], ['blur s=2.5', 2.5], ['blur s=4', 4]].map(([n, s]) => ({ n, r: check(face(s, 4), opt) }));
for (const { n, r } of rows) console.log(n.padEnd(11), 'score', r.score.toFixed(3), 'smeared', r.smeared, 'edge', r.edgeEnergy.toFixed(2), 'var', r.localVar.toFixed(1));
assert(rows[0].r.score < 0.25 && !rows[0].r.smeared, 'sharp must pass');
assert(!rows[1].r.smeared && !rows[2].r.smeared, 'mild blur s<=1.5 passes');
assert(rows[3].r.smeared && rows[4].r.smeared, 'blurred s>=2.5 must flag');
for (let i = 1; i < rows.length; i++) assert(rows[i].r.score >= rows[i - 1].r.score - 1e-9, 'score must increase with blur');
// noise only (no blur) must not look smeared
assert(!check(face(0, 14), opt).smeared, 'noisy-but-sharp must not flag');
// default (fractional) box is accepted
check(face(0, 4), {});
// relative mode: reference = sharp plate
const ref = { edgeEnergy: rows[0].r.edgeEnergy, localVar: rows[0].r.localVar };
const rel = check(face(2.5, 4), Object.assign({ ref }, opt)); assert(rel.smeared && rel.rel.edge < 0.5, 'relative mode flags blur');
console.log('PASS mouth_check');
