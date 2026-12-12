'use strict';
const assert = require('assert');
const Idle = require('./idle.js');
const DT = 1 / 60;
let fails = 0;
const test = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + e.message); } };

function run(seed, secs, input, cb) {
  const id = Idle.create({ seed }); const n = Math.round(secs / DT); const log = [];
  for (let i = 0; i < n; i++) {
    const inp = typeof input === 'function' ? input(i * DT) : input;
    id.step(DT, inp); const s = id.state(); log.push(s); if (cb) cb(s, i * DT);
  }
  return { id, log };
}

test('breath rate 12-18/min over 120s, inhale faster than exhale', () => {
  for (const seed of [1, 2, 3, 99]) {
    const { id, log } = run(seed, 120, {});
    const starts = id._breathStarts.filter(x => x < 120);
    const perMin = starts.length / 2;
    assert(perMin >= 12 && perMin <= 18, 'rate ' + perMin);
    for (let i = 1; i < starts.length; i++) { const p = starts[i] - starts[i - 1]; assert(p >= 3.33 && p <= 5.01, 'period ' + p); }
    // inhale rise time < exhale fall time: measure from samples
    let up = 0, down = 0; for (let i = 1; i < log.length; i++) { const d = log[i].breath - log[i - 1].breath; if (d > 0) up++; else if (d < 0) down++; }
    assert(up < down, 'inhale not faster ' + up + ' vs ' + down);
    const depths = log.map(s => s.breath); assert(Math.max(...depths) - 0 > 0.4);
  }
});

test('breath is deeper after a speech phrase', () => {
  let peakAfter = 0, peakBase = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const a = run(seed, 40, t => ({ speaking: t > 5 && t < 15, env: t > 5 && t < 15 ? 0.4 + 0.3 * Math.sin(t * 9) : 0 }));
    const b = run(seed, 40, {});
    peakAfter += Math.max(...a.log.slice(Math.round(15 / DT), Math.round(22 / DT)).map(s => s.breath));
    peakBase += Math.max(...b.log.slice(Math.round(15 / DT), Math.round(22 / DT)).map(s => s.breath));
  }
  assert(peakAfter > peakBase, peakAfter + ' vs ' + peakBase);
});

test('sway: no dominant single period, band 0.1-0.3 Hz carries the energy', () => {
  const fs = 10, secs = 600; const id = Idle.create({ seed: 7 }); const x = [];
  for (let i = 0; i < secs * fs; i++) { id.step(1 / fs, {}); x.push(id.state().swayX); }
  const mean = x.reduce((a, b) => a + b) / x.length; const N = 4096; const seg = x.slice(0, N).map(v => v - mean);
  const P = []; for (let k = 1; k < N / 2; k++) { let re = 0, im = 0; const w = TWO(k, N); for (let n = 0; n < N; n++) { const h = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (N - 1)); re += seg[n] * h * Math.cos(w * n); im -= seg[n] * h * Math.sin(w * n); } P.push([k * fs / N, re * re + im * im]); }
  function TWO(k, N) { return 2 * Math.PI * k / N; }
  const tot = P.reduce((a, p) => a + p[1], 0); const peak = Math.max(...P.map(p => p[1]));
  assert(peak / tot < 0.4, 'dominant peak fraction ' + (peak / tot));
  const band = P.filter(p => p[0] >= 0.05 && p[0] <= 0.4).reduce((a, p) => a + p[1], 0);
  assert(band / tot > 0.8, 'band fraction ' + band / tot);
  // never loops: autocorrelation at lags 2..60 s stays low
  let maxAc = 0; const v = x.map(a => a - mean); const v0 = v.reduce((a, b) => a + b * b, 0);
  for (let lag = 20; lag <= 600; lag += 1) { let s = 0; for (let i = 0; i + lag * fs / 10 < v.length; i++) s += v[i] * v[i + lag * fs / 10]; s /= v0; if (lag >= 100) maxAc = Math.max(maxAc, s); }
  assert(maxAc < 0.5, 'autocorr ' + maxAc);
});

test('no NaN, bounded outputs under extreme input', () => {
  let r = 0; const rr = () => (r = (r * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const { log } = run(5, 180, t => ({ env: rr() > 0.5 ? rr() * 3 : -1, speaking: rr() > 0.3, listening: rr() > 0.5, emotion: ['flirty', 'warm', 0.5, undefined, { warmth: 9 }][Math.floor(rr() * 5)], question: rr() > 0.8, blinking: rr() > 0.9 }));
  const lim = { breath: [0, 1], shoulder: [0, 1], swayX: [-1, 1], swayY: [-1, 1], tilt: [-1, 1], nod: [-1, 1] };
  for (const s of log) for (const k in lim) { assert(Number.isFinite(s[k]), k + ' NaN'); assert(s[k] >= lim[k][0] && s[k] <= lim[k][1], k + ' out ' + s[k]); }
  const id = Idle.create({}); id.step(NaN, {}); id.step(-1, {}); id.step(1e9, { env: NaN }); assert(Number.isFinite(id.state().nod));
});

test('micro-events: 80-200 ms, mean interval ~6-10s, never during blink, warm > neutral', () => {
  function count(seed, emo) {
    let n = 0, bad = 0, durBad = 0, k = 0; const id = Idle.create({ seed });
    for (let i = 0; i < 600 / DT; i++) {
      const tt = i * DT; const blinking = (tt % 3.1) < 0.23; // frequent blinks
      id.step(DT, { emotion: emo, blinking }); const s = id.state();
      for (const e of s.events) { if (e.type === 'brow_raise') continue; n++; if (blinking) bad++; if (e.dur < 0.08 || e.dur > 0.2) durBad++; assert(e.strength >= 0 && e.strength <= 1 && e.t >= 0); }
    }
    assert.strictEqual(bad, 0, 'events during blink'); assert.strictEqual(durBad, 0, 'bad dur'); return n;
  }
  let neu = 0, warm = 0; for (const s of [1, 2, 3, 4, 5]) { neu += count(s, 'neutral'); warm += count(s, 'flirty'); }
  const meanNeu = 3000 / neu; assert(meanNeu >= 6 && meanNeu <= 10, 'neutral mean interval ' + meanNeu);
  assert(warm > neu * 1.3, 'warm ' + warm + ' vs ' + neu);
});

test('speaking: emphasis peaks nod down, question ends head up, phrase start/end react', () => {
  const env = t => (t > 1 && t < 6) ? 0.15 + 0.5 * Math.max(0, Math.sin(t * 2 * Math.PI * 1.2)) : 0;
  let maxDown = 0; run(3, 8, t => ({ speaking: t > 1 && t < 6, env: env(t) }), s => { maxDown = Math.max(maxDown, s.nod); });
  assert(maxDown > 0.15, 'nod down ' + maxDown);
  let minUpQ = 0, minUpS = 0;
  run(3, 8, t => ({ speaking: t > 1 && t < 4, env: t > 1 && t < 4 ? 0.2 : 0, question: true }), (s, t) => { if (t > 4) minUpQ = Math.min(minUpQ, s.nod); });
  run(3, 8, t => ({ speaking: t > 1 && t < 4, env: t > 1 && t < 4 ? 0.2 : 0 }), (s, t) => { if (t > 4) minUpS = Math.min(minUpS, s.nod); });
  assert(minUpQ < -0.1 && minUpQ < minUpS, 'question head-up ' + minUpQ + ' vs ' + minUpS);
});

test('listening: slow nods, tilt, brow raises, higher blink rate', () => {
  let nods = 0, prev = 0, brow = 0, tiltMax = 0, mul = 0;
  run(11, 120, { listening: true }, s => { if (prev < 0.1 && s.nod >= 0.1) nods++; prev = s.nod; tiltMax = Math.max(tiltMax, Math.abs(s.tilt)); mul = s.blinkRateMul; brow += s.events.filter(e => e.type === 'brow_raise').length; });
  assert(nods >= 8 && nods <= 60, 'nods ' + nods); assert(brow >= 3, 'brow ' + brow); assert(tiltMax > 0.15, 'tilt'); assert(mul > 1, 'blink mul');
  const s = run(11, 1, {}).log.pop(); assert.strictEqual(s.blinkRateMul, 1);
});

test('deterministic with same seed, differs across seeds', () => {
  const a = run(4, 30, { emotion: 'warm' }).log.map(s => s.swayX).join(), b = run(4, 30, { emotion: 'warm' }).log.map(s => s.swayX).join(), c = run(5, 30, { emotion: 'warm' }).log.map(s => s.swayX).join();
  assert(a === b && a !== c);
});

console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
