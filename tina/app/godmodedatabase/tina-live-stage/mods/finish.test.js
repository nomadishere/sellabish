'use strict';
const assert = require('assert'); const Finish = require('./finish.js');
function img(w, h, rgb, sig, seed) { const d = new Uint8ClampedArray(w * h * 4); let s = seed || 1; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < w * h; i++) { const n = (r() + r() + r() - 1.5) * 2 * sig; d[i*4] = rgb[0] + n; d[i*4+1] = rgb[1] + n; d[i*4+2] = rgb[2] + n; d[i*4+3] = 255; } return { width: w, height: h, data: d }; }
const plate = img(880, 1168, [205, 150, 125], 3, 7), face = img(512, 512, [165, 140, 150], 3, 9);
const regions = { skin: { x: 380, y: 900, w: 80, h: 60 }, flat: { x: 380, y: 900, w: 80, h: 60 } };
const f = Finish.create(); const m = f.measurePlate(plate, regions);
console.log('plate target Lab mean', m.target.mean.map(v => v.toFixed(1)), 'noise sigma', m.noiseSigma.toFixed(2));
// 1 color match
const S = f.opts.frameSample, dist = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const labN = n => Finish.toLab(n, new Float32Array(n.width*n.height*3));
const before = Finish.labStats(labN(face), 512, S).mean;
const out = { width: 512, height: 512, data: new Uint8ClampedArray(face.data) };
for (let i = 0; i < 40; i++) { out.data.set(face.data); f.apply(out, { seed: i }); }
const after = Finish.labStats(labN(out), 512, S).mean;
console.log('dist to target before', dist(before, m.target.mean).toFixed(1), 'after', dist(after, m.target.mean).toFixed(1));
assert(dist(after, m.target.mean) < dist(before, m.target.mean) * 0.5);
// 5 masks
for (const fe of [0.12, 0.38]) { const mk = Finish.seamMask(512, 512, { cx: 256, cy: 256, rx: 200, ry: 200, feather: fe });
  let mono = true, prev = 2; for (let x = 256; x < 512; x++) { const v = mk[256*512+x]; if (v > prev + 1e-9) mono = false; prev = v; }
  assert(mono && mk.every(v => v >= 0 && v <= 1)); }
const mm = f.masks(); assert(mm.wide.every(v => v >= 0 && v <= 1) && mm.narrow.every(v => v >= 0 && v <= 1));
const lost = { width: 512, height: 512, data: new Uint8ClampedArray(face.data) }; f.apply(lost, { lost: true });
assert(lost.data.every((v, i) => i % 4 !== 3 || v === 0)); console.log('lost frame alpha all 0: ok');
// identity guard scales down
const g = Finish.create({ identityGuard: () => 0.2 }); g.measurePlate(plate, regions); const st = {}; g.apply({ width: 512, height: 512, data: new Uint8ClampedArray(face.data) }, st); assert(st.out.identityScale === 0);
// 4 grain mean ~ 0 (grain only: flat gray)
const gr = Finish.create({ colorStrength: 0, lightStrength: 0, detailStrength: 0 }); gr.measurePlate(plate, regions);
const flat = img(512, 512, [128, 128, 128], 0, 1), orig = new Uint8ClampedArray(flat.data); gr.apply(flat, { seed: 5 });
let sum = 0, sq = 0, n = 0; for (let k = 0; k < 512*512; k++) if (gr.masks().narrow[k] > 0.99) { const e = flat.data[k*4] - orig[k*4]; sum += e; sq += e*e; n++; }
console.log('grain mean', (sum/n).toFixed(3), 'sd', Math.sqrt(sq/n).toFixed(2)); assert(Math.abs(sum/n) < 0.15);
// timing
const t = Finish.create(); t.measurePlate(plate, regions); const buf = { width: 512, height: 512, data: new Uint8ClampedArray(face.data) };
for (let i = 0; i < 5; i++) { buf.data.set(face.data); t.apply(buf, {}); } t.timing = Object.assign(t.timing, { color:0, light:0, detail:0, grain:0, total:0, frames:0 });
const R = 60; for (let i = 0; i < R; i++) { buf.data.set(face.data); t.apply(buf, {}); }
const T = t.timing; console.log('ms/frame avg', (T.total/R).toFixed(2), '| color', (T.color/R).toFixed(2), 'light', (T.light/R).toFixed(2), 'detail', (T.detail/R).toFixed(2), 'grain', (T.grain/R).toFixed(2));
console.log('ALL PASS');
