'use strict';
const assert = require('assert'); const Finish = require('./finish.js'); const FF = require('./finish-fast.js');
function img(w, h, rgb, sig, seed, grad) { const d = new Uint8ClampedArray(w * h * 4); let s = seed || 1; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < w * h; i++) { const x = i % w, y = (i / w) | 0, n = (r() + r() + r() - 1.5) * 2 * sig, g = grad ? (x / w - 0.5) * grad : 0; d[i*4] = rgb[0] + n + g; d[i*4+1] = rgb[1] + n + g; d[i*4+2] = rgb[2] + n + g; d[i*4+3] = 255; } return { width: w, height: h, data: d }; }
const clone = im => ({ width: im.width, height: im.height, data: new Uint8ClampedArray(im.data) });
const plate = img(880, 1168, [205, 150, 125], 3, 7, 40), face = img(512, 512, [165, 140, 150], 3, 9, 30);
const regions = { skin: { x: 380, y: 900, w: 80, h: 60 }, flat: { x: 380, y: 900, w: 80, h: 60 } };
const dist = (a, b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const labN = n => Finish.toLab(n, new Float32Array(n.width*n.height*3));

// 0 shader source: version, entry, balanced, every declared uniform listed and used
for (const [name, src, list] of [['FRAG', FF.FRAG, FF.UNIFORMS], ['FRAG_STATS', FF.FRAG_STATS, FF.STATS_UNIFORMS]]) {
  assert(src.startsWith('#version 300 es'), name + ' version'); assert(/void main\s*\(/.test(src) && /out vec4 outColor/.test(src), name + ' main/out');
  const bal = (a, b) => src.split(a).length === src.split(b).length; assert(bal('{', '}') && bal('(', ')'), name + ' balanced');
  const declared = [...src.matchAll(/uniform\s+\w+\s+(u\w+)/g)].map(m => m[1]);
  for (const u of list) { assert(declared.includes(u), name + ' declares ' + u); assert(src.split(u).length > 2, name + ' uses ' + u); }
  for (const u of declared) assert(list.includes(u), name + ' undeclared in list: ' + u);
}
for (const k of ['textureLod', 'rgb2lab', 'lab2rgb', 'uPlateLum', 'uPlateAdd', 'smoothstep']) assert(FF.FRAG.includes(k), 'frag has ' + k);
console.log('shader source: ok,', FF.UNIFORMS.length, 'uniforms');

// 1 node has no GL: auto falls back cleanly
const f = FF.create(); assert.strictEqual(f.backend, 'cpu'); console.log('backend', f.backend, '| reason:', f.fallbackReason);
const m = f.measurePlate(plate, regions);

// 2 colour match converges toward plate target
const S = f.opts.frameSample, out = clone(face);
const before = Finish.labStats(labN(face), 512, S).mean;
for (let i = 0; i < 80; i++) { out.data.set(face.data); f.apply(out, { seed: i }); }
const after = Finish.labStats(labN(out), 512, S).mean;
console.log('dist to target before', dist(before, m.target.mean).toFixed(1), 'after', dist(after, m.target.mean).toFixed(1));
assert(dist(after, m.target.mean) < dist(before, m.target.mean) * 0.5);

// 3 agreement with the full-quality finish.js (colour+light only, no grain/detail), inside the wide mask core
const ref = Finish.create({ detailStrength: 0, grainStrength: 0 }); ref.measurePlate(plate, regions);
const fast = FF.create({ detailStrength: 0, grainStrength: 0 }); fast.measurePlate(plate, regions);
const a = clone(face), b = clone(face); for (let i = 0; i < 60; i++) { a.data.set(face.data); ref.apply(a, {}); b.data.set(face.data); fast.apply(b, {}); }
const wmask = ref.masks().wide; let se = 0, n = 0, mx = 0; for (let k = 0; k < 512*512; k++) if (wmask[k] > 0.5) for (let c = 0; c < 3; c++) { const e = Math.abs(a.data[k*4+c] - b.data[k*4+c]); se += e; n++; if (e > mx) mx = e; }
console.log('fast vs finish.js: mean abs diff', (se/n).toFixed(2), 'max', mx.toFixed(0), '(0-255 levels)'); assert(se / n < 4);

// 4 identity: all strengths 0 => output == input
const idf = FF.create({ colorStrength: 0, lightStrength: 0, detailStrength: 0, grainStrength: 0 }); idf.measurePlate(plate, regions);
const idi = clone(face); idf.apply(idi, {}); let idMax = 0; for (let k = 0; k < idi.data.length; k++) if (k % 4 !== 3) idMax = Math.max(idMax, Math.abs(idi.data[k] - face.data[k]));
console.log('strength-0 max deviation', idMax); assert(idMax <= 2);

// 5 lost => alpha 0 everywhere, rgb untouched
const lost = clone(face); f.apply(lost, { lost: true }); assert(lost.data.every((v, i) => i % 4 === 3 ? v === 0 : v === face.data[i])); console.log('lost: ok');

// 6 identity guard scales detail+light to 0 (cached on update frames)
const g = FF.create({ identityGuard: () => 0.2 }); g.measurePlate(plate, regions); const st = {}; g.apply(clone(face), st); assert.strictEqual(st.out.identityScale, 0);
const g2 = FF.create({ identityGuard: () => 0.95 }); g2.measurePlate(plate, regions); const st2 = {}; g2.apply(clone(face), st2); assert.strictEqual(st2.out.identityScale, 1); console.log('identity guard: ok');

// 7 grain only: mean ~0, sd ~ noiseSigma*weight; ~1% of range
const gr = FF.create({ colorStrength: 0, lightStrength: 0, detailStrength: 0 }); gr.measurePlate(plate, regions);
const flat = img(512, 512, [128, 128, 128], 0, 1), orig = new Uint8ClampedArray(flat.data); gr.apply(flat, { seed: 5 });
let sum = 0, sq = 0, cnt = 0; for (let k = 0; k < 512*512; k++) if (gr.masks().narrow[k] > 0.99) { const e = flat.data[k*4] - orig[k*4]; sum += e; sq += e*e; cnt++; }
const sd = Math.sqrt(sq/cnt - (sum/cnt)**2); console.log('grain mean', (sum/cnt).toFixed(3), 'sd', sd.toFixed(2), 'plate noise sigma', gr.noiseSigma.toFixed(2)); assert(Math.abs(sum/cnt) < 0.2 && sd > 0.5 * gr.noiseSigma && sd < 2.5 * gr.noiseSigma);
// grain differs frame to frame
const f1 = clone(flat); const f2 = clone(flat); f1.data.set(orig); f2.data.set(orig); gr.apply(f1, { seed: 6 }); gr.apply(f2, { seed: 7 }); assert(f1.data.some((v, i) => v !== f2.data[i])); 

// 8 gain-map cadence: update on frames 0,4,8 only
const cad = FF.create(); cad.measurePlate(plate, regions); const ups = []; for (let i = 0; i < 9; i++) { const s = {}; cad.apply(clone(face), s); ups.push(s.out.updated ? 1 : 0); }
console.log('update flags', ups.join('')); assert.strictEqual(ups.join(''), '100010001');

// 9 timing (fallback path), median of runs
const t = FF.create(); t.measurePlate(plate, regions); const buf = clone(face);
for (let i = 0; i < 12; i++) { buf.data.set(face.data); t.apply(buf, {}); }
t.timing = Object.assign(t.timing, { frames: 0, total: 0, updates: 0, updateTotal: 0, steadyFrames: 0, steadyTotal: 0 });
const R = 200, per = []; for (let i = 0; i < R; i++) { buf.data.set(face.data); const s0 = process.hrtime.bigint(); t.apply(buf, {}); per.push(Number(process.hrtime.bigint() - s0) / 1e6); }
const T = t.timing, srt = per.slice().sort((x, y) => x - y);
console.log('CPU fallback ms/frame: avg', (T.total/R).toFixed(2), '| steady frames avg', T.steadyAvgMs.toFixed(2), '| update frames avg', T.updateAvgMs.toFixed(2), '| p50', srt[R>>1].toFixed(2), 'p95', srt[Math.floor(R*.95)].toFixed(2), 'max', srt[R-1].toFixed(2));
// baseline for comparison
const b0 = Finish.create(); b0.measurePlate(plate, regions); const bb = clone(face); for (let i = 0; i < 5; i++) { bb.data.set(face.data); b0.apply(bb, {}); } b0.timing.total = 0; b0.timing.frames = 0; for (let i = 0; i < 40; i++) { bb.data.set(face.data); b0.apply(bb, {}); } console.log('finish.js baseline ms/frame', (b0.timing.total/40).toFixed(2));
assert(T.total / R < 12); console.log('ALL PASS');
