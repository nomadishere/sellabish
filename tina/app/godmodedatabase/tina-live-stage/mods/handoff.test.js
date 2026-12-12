'use strict';
const assert = require('assert');
const { Handoff } = require('./handoff.js');
const W = 96, H = 96, FPS = 60, DT = 1000 / FPS;
function blob(cx, cy, tint) { // textured background + bright round "head" at (cx,cy)
  const f = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, d = Math.hypot(x - cx, y - cy), inside = d < 22;
    const base = inside ? 200 - d * 1.5 : 60 + (x + y) % 8;
    f[i] = Math.min(255, base + tint[0]); f[i + 1] = Math.min(255, base * 0.85 + tint[1]); f[i + 2] = Math.min(255, base * 0.7 + tint[2]); f[i + 3] = 255;
  } return f;
}
function centroid(f) { let sx = 0, sy = 0, n = 0; // intensity-weighted (continuous under blending)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.max(0, f[(y * W + x) * 4] - 75); sx += x * v; sy += y * v; n += v; }
  return { x: sx / n, y: sy / n }; }
function mad(a, b) { let s = 0, m = 0; for (let i = 0; i < a.length; i += 4) for (let c = 0; c < 3; c++) { const d = Math.abs(a[i + c] - b[i + c]); s += d; if (d > m) m = d; } return { mean: s / (a.length / 4 * 3), max: m }; }

const plate = blob(48, 48, [0, 0, 0]);
const live = blob(54, 51, [8, 3, -6]); // head offset (6,3), slightly warmer
const plateOff = { x: 48, y: 48 }, liveOff = { x: 54, y: 51 };
const hard = mad(plate, live), hardC0 = centroid(plate), hardC1 = centroid(live);
const hardStep = Math.hypot(hardC1.x - hardC0.x, hardC1.y - hardC0.y);

function run(label, start) {
  const h = Handoff.create({ width: W, height: H });
  let prev = null, prevC = null, maxPix = 0, maxMean = 0, maxOff = 0, tEnd = null, frames = 0;
  start(h);
  for (let t = 0; t <= 400; t += DT) {
    const live_ = label === 'in' ? live : live, plate_ = plate;
    const r = h.frame(t, plate_, live_, liveOff, plateOff); frames++;
    const c = centroid(r.out);
    if (prev) { const d = mad(prev, r.out); maxPix = Math.max(maxPix, d.max); maxMean = Math.max(maxMean, d.mean);
      maxOff = Math.max(maxOff, Math.hypot(c.x - prevC.x, c.y - prevC.y)); }
    if (tEnd === null && (r.state === 'live' || (label === 'out' && r.state === 'idle'))) tEnd = t;
    prev = r.out; prevC = c;
  }
  return { maxPix, maxMean, maxOff, tEnd, frames };
}
const fin = run('in', h => h.goLive(0));
const hOut = Handoff.create({ width: W, height: H }); // fade out starting from fully live
hOut.goLive(0); hOut.frame(1000, plate, live, liveOff, plateOff); hOut.goIdle(1000);
let prev = null, prevC = null, oMaxPix = 0, oMaxMean = 0, oMaxOff = 0, oEnd = null;
for (let t = 1000; t <= 1400; t += DT) { const r = hOut.frame(t, plate, live, liveOff, plateOff); const c = centroid(r.out);
  if (prev) { const d = mad(prev, r.out); oMaxPix = Math.max(oMaxPix, d.max); oMaxMean = Math.max(oMaxMean, d.mean); oMaxOff = Math.max(oMaxOff, Math.hypot(c.x - prevC.x, c.y - prevC.y)); }
  if (oEnd === null && r.state === 'idle') oEnd = t - 1000; prev = r.out; prevC = c; }

console.log('hard cut:   max px delta', hard.max.toFixed(1), 'mean', hard.mean.toFixed(2), 'head-centroid step', hardStep.toFixed(2), 'px');
console.log('fade IN  :  max px delta/frame', fin.maxPix.toFixed(1), 'mean', fin.maxMean.toFixed(2), 'max centroid step/frame', fin.maxOff.toFixed(2), 'px, done at', fin.tEnd.toFixed(1), 'ms');
console.log('fade OUT :  max px delta/frame', oMaxPix.toFixed(1), 'mean', oMaxMean.toFixed(2), 'max centroid step/frame', oMaxOff.toFixed(2), 'px, done at', oEnd.toFixed(1), 'ms');
// durations: 120ms +-1 frame (offset stretch ~ +-10%), 160ms
assert(fin.tEnd >= 120 - DT && fin.tEnd <= 120 * 1.5 + DT, 'fade-in duration ' + fin.tEnd);
assert(oEnd >= 160 - DT && oEnd <= 160 * 1.5 + DT, 'fade-out duration ' + oEnd);
assert(fin.maxMean < hard.mean * 0.5, 'per-frame mean pixel step must be < half of hard cut');
assert(fin.maxPix < hard.max, 'per-frame max pixel step must be below hard cut (sharp-edge limited)');
assert(oMaxMean < hard.mean * 0.5, 'fade-out mean step must be < half of hard cut');
assert(oMaxPix < hard.max, 'fade-out max pixel step');
assert(fin.maxOff < hardStep * 0.5, 'per-frame head step must be < half of hard offset');
assert(oMaxOff < hardStep * 0.5, 'fade-out head step too big');
// endpoints exact
const h2 = Handoff.create({ width: W, height: H });
assert.strictEqual(mad(h2.frame(0, plate, live, liveOff, plateOff).out, plate).max, 0, 'idle start must equal plate');
h2.goLive(0); const e = h2.frame(500, plate, live, liveOff, plateOff); assert.strictEqual(mad(e.out, live).max, 0, 'live end must equal live');
// first frame after goLive at t=0 equals plate (no pop at start)
const h3 = Handoff.create({ width: W, height: H }); h3.goLive(100);
assert.strictEqual(mad(h3.frame(100, plate, live, liveOff, plateOff).out, plate).max, 0, 'first fade frame must equal plate');
console.log('PASS handoff');
