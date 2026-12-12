'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const Emotion = require('./emotion.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../face-stage/manifest.json'), 'utf8'));
const DT = 1 / 60;
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
const flirt = w => (w.flirty1 || 0) + (w.flirty2 || 0) + (w.flirty3 || 0);
const run = (e, sec, st) => { for (let i = 0; i < Math.round(sec / DT); i++) e.step(DT, st); };
let n = 0; const ok = (name, fn) => { fn(); n++; console.log('ok -', name); };

ok('states come from the manifest, none of blink/turn/neutral', () => {
  const e = Emotion.create(manifest);
  ['listening', 'chuckle', 'laugh', 'flirty1', 'flirty2', 'flirty3', 'skeptical', 'surprise', 'brows'].forEach(s => assert(e.names.includes(s), s));
  assert(!e.names.some(x => /^(neutral|blink|turn)/.test(x)));
});

ok('transitions are smooth, bounded, never NaN, total alpha capped', () => {
  const e = Emotion.create(manifest, { seed: 5 });
  let prev = e.weights(), maxStep = 0, maxTot = 0;
  const targets = ['laugh', 'flirty', 'surprise', 'neutral', 'warm', 'amused'];
  for (let i = 0; i < 60 * 40; i++) {
    if (i % 150 === 0) e.setTarget(targets[(i / 150) % targets.length], 0.4 + 0.6 * ((i / 150) % 3) / 2, { force: i % 300 === 0 });
    e.step(DT, { env: 0.5 + 0.5 * Math.sin(i / 20), speaking: i % 500 > 200 });
    const w = e.weights();
    for (const k in w) { assert(Number.isFinite(w[k]) && w[k] >= 0 && w[k] <= 1, k + w[k]); maxStep = Math.max(maxStep, Math.abs(w[k] - prev[k])); }
    maxTot = Math.max(maxTot, sum(w)); prev = w;
  }
  assert(maxStep < 0.06, 'max per-frame step ' + maxStep);
  assert(maxTot <= e.cap + 1e-9, 'total ' + maxTot);
});

ok('abusive inputs (NaN, zero/huge dt, bad env, unknown names) never produce NaN', () => {
  const e = Emotion.create(manifest);
  [NaN, 0, -1, 1e9, Infinity, 0.016].forEach(dt => { e.setTarget('nonsense', NaN); e.setTarget('laugh', 7, { force: true }); e.step(dt, { env: NaN, speaking: true }); e.step(dt, { env: -4 }); });
  e.setTag('bogus'); e.setTag('laugh', { env: 99, force: true }); run(e, 2, { env: Infinity, speaking: true });
  const w = e.weights(); for (const k in w) assert(Number.isFinite(w[k]) && w[k] <= 1, k);
  const a = e.asymmetry(); for (const k in a) assert(Number.isFinite(a[k]));
});

ok('flirty is reachable and returns to neutral', () => {
  const e = Emotion.create(manifest, { seed: 9 });
  e.setTarget('flirty', 0.85, { hold: 3 }); run(e, 1.5);
  assert(flirt(e.weights()) > 0.6, 'flirty reached ' + flirt(e.weights()));
  run(e, 1.6); // hold expires at 3s -> auto return
  run(e, 3);
  assert(flirt(e.weights()) < 0.02 && sum(e.weights()) < 0.65, 'back near neutral (only idle residue) ' + sum(e.weights()));
  const e2 = Emotion.create(manifest); e2.setTarget('flirty1', 1, { hold: Infinity }); run(e2, 1.5);
  e2.setTarget('neutral', 1); run(e2, 4); assert(flirt(e2.weights()) < 0.02 && e2.state().key === 'neutral', 'explicit neutral ' + flirt(e2.weights()));
});

ok('min dwell: rapid retargeting does not flip states faster than minDwell', () => {
  const e = Emotion.create(manifest, { minDwell: 0.7 }); const seen = []; let last = null;
  for (let i = 0; i < 60 * 10; i++) { if (i % 6 === 0) e.setTarget(i % 12 === 0 ? 'laugh' : 'surprise', 1); e.step(DT); const k = e.state().key; if (k !== last) { seen.push(e.state().t); last = k; } }
  for (let i = 1; i < seen.length; i++) assert(seen[i] - seen[i - 1] >= 0.7 - 1e-6, 'switch gap ' + (seen[i] - seen[i - 1]));
});

ok('idle changes are non-periodic and happen', () => {
  const e = Emotion.create(manifest, { seed: 42 }); run(e, 120);
  const ts = e.idleLog.map(x => x.t); assert(ts.length > 8, 'idle events ' + ts.length);
  const gaps = ts.slice(1).map((x, i) => x - ts[i]); const mean = gaps.reduce((a, b) => a + b) / gaps.length;
  const sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
  assert(sd / mean > 0.2, 'cv ' + sd / mean); assert(Math.min(...gaps) >= 0.7, 'min gap');
});

ok('speaking suppresses mouth-zone idle changes but not eyes/brows', () => {
  const peak = speaking => { const e = Emotion.create(manifest, { seed: 7 }); run(e, 1, { speaking, env: 0.3 }); let m = 0, eb = 0;
    for (let i = 0; i < 60 * 240; i++) { e.step(DT, { speaking, env: 0.3 }); const z = e.zoneWeights(); m = Math.max(m, ...Object.values(z.mouth)); eb = Math.max(eb, ...Object.values(z.eyes), ...Object.values(z.brows)); }
    return { m, eb }; };
  const quiet = peak(false), talk = peak(true);
  assert(quiet.m > 0.08, 'idle moves mouth when quiet: ' + quiet.m);
  assert(talk.m < 0.03, 'mouth suppressed while speaking: ' + talk.m);
  assert(talk.eb > 0.08, 'eyes/brows still move while speaking: ' + talk.eb);
});

ok('speech keeps emotion in eyes/brows, damps its mouth; loud words add brow emphasis', () => {
  const e = Emotion.create(manifest); e.setTarget('amused', 1, { hold: Infinity }); run(e, 1.5);
  const before = e.zoneWeights().mouth.chuckle; run(e, 1.5, { speaking: true, env: 0.9 });
  const z = e.zoneWeights(); assert(z.mouth.chuckle < before * 0.5, 'mouth damped'); assert(z.eyes.chuckle > 0.4, 'eyes kept'); assert(z.brows.brows > 0.15, 'emphasis');
});

ok('tags map to targets; loudness drives intensity and laugh/chuckle blend', () => {
  ['guru', 'normal', 'ratchet', 'laugh', 'tease'].forEach(tag => { const e = Emotion.create(manifest); assert(e.setTag(tag, { env: 0.5 })); run(e, 1.5, { speaking: false }); const w = e.weights(); assert(sum(w) > 0.05 && sum(w) <= e.cap, tag + ' ' + sum(w)); });
  const loud = Emotion.create(manifest), soft = Emotion.create(manifest);
  loud.setTag('laugh'); soft.setTag('laugh'); run(loud, 2, { speaking: true, env: 0.95 }); run(soft, 2, { speaking: true, env: 0.1 });
  assert(loud.weights().laugh > soft.weights().laugh + 0.2, 'laugh more when loud'); assert(soft.weights().chuckle > loud.weights().chuckle, 'chuckle when soft');
  const t = Emotion.create(manifest); t.setTag('tease'); run(t, 1.5); assert(flirt(t.weights()) > 0.4, 'tease is flirty');
});

ok('asymmetry is a tiny constant per-person bias', () => {
  const e = Emotion.create(manifest, { person: { brow: 0.9, smile: -0.03, lid: 0.01 } }); const a0 = JSON.stringify(e.asymmetry());
  e.setTarget('laugh', 1); run(e, 3, { speaking: true, env: 1 }); assert.strictEqual(JSON.stringify(e.asymmetry()), a0);
  const a = e.asymmetry(); assert(Math.abs(a.brow) <= Emotion.MAX_BIAS && Math.abs(a.smile) <= Emotion.MAX_BIAS);
  assert(a.smile < 0 && a.lid > 0);
});
console.log('\nall ' + n + ' tests passed');
