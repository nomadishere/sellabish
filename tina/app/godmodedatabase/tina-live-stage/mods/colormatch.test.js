'use strict';
const assert = require('assert');
const { ColorMatch } = require('./colormatch.js');
const W = 160, H = 160, REGION = { cx: 80, cy: 80, rx: 40, ry: 50, ringLo: 1.0, ringHi: 1.5, mouth: { cx: 80, cy: 110, rx: 18, ry: 8 } };
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function g(R) { return Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(2 * Math.PI * R()); }
function clamp(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }
// idle: smooth skin/hair/background field + light grain
const R1 = rng(3), idleD = new Uint8ClampedArray(W * H * 4), clean = new Float32Array(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x, rr = Math.hypot((x - 80) / 40, (y - 80) / 50);
  const base = rr < 1 ? [205, 160, 135] : [90 + 40 * Math.sin(x / 15), 70 + 30 * Math.cos(y / 17), 65 + 20 * Math.sin((x + y) / 23)];
  for (let c = 0; c < 3; c++) { clean[i * 3 + c] = base[c]; idleD[i * 4 + c] = clamp(base[c] + g(R1) * 1.5); } idleD[i * 4 + 3] = 255; }
// live: same content, warmer (R up, B down), lower contrast, much noisier; mouth region differs entirely
const R2 = rng(11), liveD = new Uint8ClampedArray(W * H * 4);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x;
  const c0 = clean[i * 3], c1 = clean[i * 3 + 1], c2 = clean[i * 3 + 2];
  const v = [(c0 - 128) * 0.9 + 128 + 14, (c1 - 128) * 0.9 + 128 + 2, (c2 - 128) * 0.9 + 128 - 12];
  for (let c = 0; c < 3; c++) liveD[i * 4 + c] = clamp(v[c] + g(R2) * 5); liveD[i * 4 + 3] = 255;
  if (Math.hypot((x - 80) / 18, (y - 110) / 8) < 1) { liveD[i * 4] = 40; liveD[i * 4 + 1] = 10; liveD[i * 4 + 2] = 15; } }
const idle = { data: idleD, width: W, height: H }, live = { data: liveD, width: W, height: H };
const before = ColorMatch.error(idle, live, REGION);
const p = ColorMatch.fit(idle, live, REGION);
const out = ColorMatch.apply(live, p, 5);
const after = ColorMatch.error(idle, out, REGION);
const fmt = e => `ringMeanAbs=${e.ringMeanAbs.toFixed(2)} ringMeanDeltaE=${e.ringMeanDeltaE.toFixed(2)} perPixelDeltaE=${e.perPixelDeltaE.toFixed(2)} stdDiff(L)=${e.stdDiff.toFixed(2)} hfDiff=${e.hfDiff.toFixed(3)}`;
console.log('fit: gain(L,a,b)=', p.gain.map(v => v.toFixed(3)).join(','), 'offset=', p.offset.map(v => v.toFixed(2)).join(','));
console.log('grain: idleHF', p.grain.idleHF.toFixed(3), 'liveHF(after gain)', p.grain.liveHF.toFixed(3), 'reduce', p.grain.reduce.toFixed(3), 'add', p.grain.add.toFixed(3));
console.log('BEFORE', fmt(before)); console.log('AFTER ', fmt(after));
assert(after.ringMeanDeltaE < before.ringMeanDeltaE * 0.35, 'ring colour cast must drop >65%');
assert(after.ringMeanAbs < before.ringMeanAbs * 0.7, 'mean abs must drop >30%');
assert(after.hfDiff < before.hfDiff * 0.5, 'grain mismatch must drop >50%');
assert(after.ringMeanDeltaE < 3, 'residual cast < 3 dE');
// mouth excluded: changing mouth content in live must not change the fit
const live2 = { data: new Uint8ClampedArray(liveD), width: W, height: H };
for (let y = 100; y < 120; y++) for (let x = 70; x < 90; x++) { const i = (y * W + x) * 4; live2.data[i] = 255; live2.data[i + 1] = 255; live2.data[i + 2] = 255; }
const p2 = ColorMatch.fit(idle, live2, REGION);
assert(Math.abs(p2.gain[0] - p.gain[0]) < 1e-9 && Math.abs(p2.offset[1] - p.offset[1]) < 1e-9, 'mouth must not affect fit');
// cleaner-live case adds grain, not reduces
const smooth = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H }; for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) smooth.data[i * 4 + c] = clamp(clean[i * 3 + c]); smooth.data[i * 4 + 3] = 255; }
const noisyIdle = { data: new Uint8ClampedArray(W * H * 4), width: W, height: H }; const R3 = rng(9);
for (let i = 0; i < W * H; i++) { for (let c = 0; c < 3; c++) noisyIdle.data[i * 4 + c] = clamp(clean[i * 3 + c] + g(R3) * 4); noisyIdle.data[i * 4 + 3] = 255; }
const p3 = ColorMatch.fit(noisyIdle, smooth, REGION); assert(p3.grain.add > 0 && p3.grain.reduce === 0, 'clean live must get grain added');
console.log('cleaner-live case: add', p3.grain.add.toFixed(2), 'reduce', p3.grain.reduce);
console.log('PASS colormatch');
