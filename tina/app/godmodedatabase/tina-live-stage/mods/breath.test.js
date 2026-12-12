'use strict';
const assert = require('assert');
const BreathSpeech = require('./breath.js');
const DT = 1 / 60; let fails = 0;
const test = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + e.message); } };
// timeline: silence 0-2s, speech 2.0-5.0, silence 5-7.5, speech 7.5-9.5; lookahead supplies onsetIn
const ON = [[2, 5], [7.5, 9.5]];
function run(seed, secs, look) {
  const b = BreathSpeech.create({ seed }), log = []; const n = Math.round(secs / DT);
  for (let i = 0; i < n; i++) {
    const t = i * DT; const speaking = ON.some(r => t >= r[0] && t < r[1]);
    const nxt = ON.find(r => r[0] > t); const inp = { speaking, envelope: speaking ? .5 + .3 * Math.sin(t * 20) : 0 };
    if (look && nxt) inp.onsetIn = nxt[0] - t;
    const o = b.step(DT, inp); log.push({ t, speaking, o });
  }
  return { b, log };
}
test('outputs in 0..1 and finite, incl. garbage input', () => {
  const { log } = run(1, 10, true); log.forEach(x => { for (const k of ['lift', 'shoulder']) assert(x.o[k] >= 0 && x.o[k] <= 1 && Number.isFinite(x.o[k])); });
  const b = BreathSpeech.create({ seed: 2 }); const o = b.step(NaN, { speaking: true, envelope: NaN }); assert(Number.isFinite(o.lift));
});
test('deterministic per seed', () => { assert.deepStrictEqual(run(5, 6, true).log.map(x => x.o), run(5, 6, true).log.map(x => x.o)); });
test('pre-phrase inhale starts ~250ms before onset after >600ms pause', () => {
  for (const seed of [1, 2, 3]) {
    const { b } = run(seed, 10, true); const ev = b.events.filter(e => e.type === 'pre_inhale');
    assert.strictEqual(ev.length, 2, 'two pre inhales, got ' + ev.length);
    assert(Math.abs(ev[0].t - 1.75) < .05 && Math.abs(ev[1].t - 7.25) < .05, JSON.stringify(ev));
  }
});
test('lift is higher at speech onset than at rest, shoulder rises', () => {
  const { log } = run(1, 10, true); const at = t => log[Math.round(t / DT)].o;
  assert(at(2.0).lift > at(1.0).lift + .3, 'lift ' + at(2.0).lift + ' vs ' + at(1.0).lift);
  assert(at(2.1).shoulder > .2);
});
test('exhale during speech: lift falls', () => {
  const { log } = run(1, 10, true); const at = t => log[Math.round(t / DT)].o;
  assert(at(4.8).lift < at(2.1).lift - .15);
});
test('no lookahead: inhale is reactive (late_inhale at onset), still works', () => {
  const { b, log } = run(1, 10, false); assert(b.events.some(e => e.type === 'late_inhale'));
  assert(!b.events.some(e => e.type === 'pre_inhale'));
});
test('short pause (<600ms) does not trigger a pre-phrase inhale', () => {
  const b = BreathSpeech.create({ seed: 1 }); let t = 0;
  const go = (sp, secs, f) => { for (let i = 0; i < secs / DT; i++, t += DT) b.step(DT, { speaking: sp, envelope: .5, onsetIn: f ? f - i * DT : undefined }); };
  go(false, 2); go(true, 2); go(false, .4, .4); go(true, 1);
  assert.strictEqual(b.events.filter(e => e.t > 3.9 && e.t < 4.5 && e.type !== 'late_inhale').length, 0);
});
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
