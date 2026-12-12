'use strict';
// mouth_check.js - flag a smeared inner mouth (teeth/tongue) in a face frame.
// Pure typed arrays. API: check(img, opts) -> { score, smeared, edgeEnergy, localVar, rel, reasons, box }
//   img: { data:RGBA, width, height }. opts.mouth = {cx,cy,rx,ry} in px (inner-mouth ellipse) else default fractions of the frame.
//   score 0 (crisp) .. 1 (fully smeared). smeared = score >= opts.flagAt (default 0.5).
//   Metrics on luma inside the mouth ellipse: mean Sobel magnitude (edge energy), mean local 5x5 variance, and
//   an optional reference (opts.ref = same metrics from the idle plate) -> rel = metric/ref. THRESHOLDS ARE UNCALIBRATED
//   on real frames; defaults come from synthetic sharp vs gaussian-blurred teeth only.
// CLI: node mouth_check.js frame.png [cx cy rx ry]  (uses sharp if present)
const DEF = { mouthFrac: { cx: 0.5, cy: 0.72, rx: 0.10, ry: 0.035 }, edgeLo: 15, edgeHi: 45, varLo: 150, varHi: 1500, flagAt: 0.5, edgeW: 0.6 };
function luma(img) { const { data, width: w, height: h } = img, L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]; return L; }
function lin(v, lo, hi) { return v <= lo ? 0 : v >= hi ? 1 : (v - lo) / (hi - lo); }
function metrics(L, w, h, m) {
  let e = 0, v = 0, n = 0;
  const x0 = Math.max(2, Math.floor(m.cx - m.rx)), x1 = Math.min(w - 3, Math.ceil(m.cx + m.rx)), y0 = Math.max(2, Math.floor(m.cy - m.ry)), y1 = Math.min(h - 3, Math.ceil(m.cy + m.ry));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = (x - m.cx) / m.rx, dy = (y - m.cy) / m.ry; if (dx * dx + dy * dy > 1) continue;
    const i = y * w + x;
    const gx = (L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1]) - (L[i - w - 1] + 2 * L[i - 1] + L[i + w - 1]);
    const gy = (L[i + w - 1] + 2 * L[i + w] + L[i + w + 1]) - (L[i - w - 1] + 2 * L[i - w] + L[i - w + 1]);
    e += Math.hypot(gx, gy) / 4; // normalised Sobel: ~ per-pixel luma step
    let s = 0, q = 0; for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) { const t = L[i + j * w + k]; s += t; q += t * t; }
    v += q / 25 - (s / 25) * (s / 25); n++;
  }
  if (!n) throw new Error('mouth region empty / outside frame');
  return { edgeEnergy: e / n, localVar: v / n, px: n };
}
function check(img, opts) {
  const o = Object.assign({}, DEF, opts || {}), w = img.width, h = img.height, L = luma(img);
  const mouth = o.mouth || { cx: DEF.mouthFrac.cx * w, cy: DEF.mouthFrac.cy * h, rx: DEF.mouthFrac.rx * w, ry: DEF.mouthFrac.ry * h };
  const mt = metrics(L, w, h, mouth), reasons = [];
  let edgeLo = o.edgeLo, edgeHi = o.edgeHi, varLo = o.varLo, varHi = o.varHi, rel = null;
  if (o.ref) { // thresholds relative to the idle plate's mouth metrics: crisp ~ >=70% of ref, smeared ~ <=25%
    rel = { edge: mt.edgeEnergy / o.ref.edgeEnergy, variance: mt.localVar / o.ref.localVar };
    edgeLo = o.ref.edgeEnergy * 0.25; edgeHi = o.ref.edgeEnergy * 0.7; varLo = o.ref.localVar * 0.1; varHi = o.ref.localVar * 0.5; }
  const sharpE = lin(mt.edgeEnergy, edgeLo, edgeHi), sharpV = lin(mt.localVar, varLo, varHi);
  const sharpness = o.edgeW * sharpE + (1 - o.edgeW) * sharpV, score = 1 - sharpness;
  if (sharpE < 0.5) reasons.push('low inner-mouth edge energy ' + mt.edgeEnergy.toFixed(2));
  if (sharpV < 0.5) reasons.push('low inner-mouth local variance ' + mt.localVar.toFixed(1));
  return { score, smeared: score >= o.flagAt, edgeEnergy: mt.edgeEnergy, localVar: mt.localVar, rel, reasons, box: mouth, px: mt.px };
}
module.exports = { check, metrics, luma, DEF };
if (require.main === module) {
  const a = process.argv.slice(2); if (!a[0]) { console.error('usage: node mouth_check.js frame.png [cx cy rx ry]'); process.exit(2); }
  let sharp; try { sharp = require('/home/claude/sellabish/tools/animation/node_modules/sharp'); } catch (e) { try { sharp = require('sharp'); } catch (e2) { console.error('sharp unavailable'); process.exit(2); } }
  sharp(a[0]).ensureAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => {
    const opts = a.length >= 5 ? { mouth: { cx: +a[1], cy: +a[2], rx: +a[3], ry: +a[4] } } : {};
    console.log(JSON.stringify(check({ data, width: info.width, height: info.height }, opts), null, 2)); });
}
