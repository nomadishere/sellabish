// node mic.test.js  -- mock mic/AudioContext; no browser, no network
const assert = require('assert'); const TinaMic = require('./mic.js');
const SR = 16000, N = 1024; let t = 0, amp = 0, f0 = 0, ph = 0;
function frame() { const b = new Float32Array(N); for (let i = 0; i < N; i++) { ph += 2 * Math.PI * f0 / SR; b[i] = amp * Math.sin(ph); } return b; }
let tracksStopped = 0, ctxClosed = false, gumCalls = 0, connectedToDest = false, ctxCreated = 0;
const track = { stop() { tracksStopped++; } };
const md = { getUserMedia: async (c) => { gumCalls++; assert(c.audio && !c.video); return { getTracks: () => [track] }; } };
class AC { constructor() { ctxCreated++; this.sampleRate = SR; this.destination = {}; }
  resume() { return Promise.resolve(); } close() { ctxClosed = true; }
  createMediaStreamSource() { return { connect: (n) => { if (n === this.destination) connectedToDest = true; }, disconnect() {} }; }
  createAnalyser() { return { fftSize: 0, getFloatTimeDomainData: (a) => a.set(frame()) }; } }
const timers = []; const fakeSI = (fn) => { timers.push(fn); return timers.length; };
const levels = [], qs = [];
const mic = TinaMic.create({ onLevel: (l, s) => levels.push([l, s]), onQuestion: (q) => qs.push(q),
  mediaDevices: md, AudioContextCtor: AC, setInterval: fakeSI, clearInterval: () => { timers.length = 0; }, intervalMs: 32 });
function run(ms, a, fa, fb) { const n = Math.round(ms / 32); for (let i = 0; i < n; i++) { amp = a; f0 = fb ? fa + (fb - fa) * i / (n - 1) : fa; t += 32; mic.tick(t); } }

(async () => {
  // 1. nothing auto-starts
  assert.strictEqual(gumCalls, 0); assert.strictEqual(ctxCreated, 0); assert.strictEqual(mic.running, false);
  // 2. pitch estimator sanity
  const sine = new Float32Array(N); for (let i = 0; i < N; i++) sine[i] = 0.3 * Math.sin(2 * Math.PI * 200 * i / SR);
  const est = TinaMic.estimatePitch(sine, SR, 80, 450); assert(Math.abs(est - 200) < 4, 'pitch ' + est);
  // 3. start asks permission once, no destination hookup
  assert.strictEqual(await mic.start(), true); assert.strictEqual(gumCalls, 1); assert(mic.running); assert(!connectedToDest);
  await mic.start(); assert.strictEqual(gumCalls, 1, 'idempotent');
  // 4. silence -> level ~0, not speaking
  run(500, 0, 150); assert(mic.level < 0.01 && !mic.speaking);
  // 5. speech with falling pitch -> speaking, level up, no question
  run(1000, 0.15, 220, 150); assert(mic.speaking && mic.level > 0.3, 'lvl ' + mic.level); assert(mic.level <= 1);
  run(2000, 0, 150); assert(!mic.speaking, 'hangover ended'); assert.deepStrictEqual(qs, [], 'falling = no question');
  // 6. hysteresis: level between off/on thresholds does not toggle
  run(300, 0.15, 150); const sp = mic.speaking; run(200, 0.015, 150); assert.strictEqual(mic.speaking, sp);
  run(2000, 0, 150);
  // 7. rising pitch at end -> question true; clears when user speaks again
  run(600, 0.15, 150); run(700, 0.15, 150, 260); run(2000, 0, 150);
  assert.deepStrictEqual(qs, [true], 'rising = question'); assert(mic.question);
  run(300, 0.15, 180); assert(!mic.question && qs[qs.length - 1] === false);
  run(2500, 0, 150);
  // 8. unvoiced noise does not produce a question
  const before = qs.length; let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const orig = frame; for (let i = 0; i < 25; i++) { t += 32; const b = new Float32Array(N); for (let k = 0; k < N; k++) b[k] = (rnd() - .5) * 0.4; mic.tick(t, b); }
  run(2500, 0, 150); assert.strictEqual(qs.length, before, 'noise: no new question events'); assert(!mic.question);
  // 9. stop releases everything
  mic.stop(); assert.strictEqual(tracksStopped, 1); assert(ctxClosed); assert(!mic.running); assert.strictEqual(mic.level, 0);
  // 10. denied permission -> clean failure
  const m2 = TinaMic.create({ mediaDevices: { getUserMedia: async () => { const e = new Error('x'); e.name = 'NotAllowedError'; throw e; } }, AudioContextCtor: AC });
  assert.strictEqual(await m2.start(), false); assert.strictEqual(m2.error, 'NotAllowedError'); assert(!m2.running);
  console.log('mic.test.js: all assertions passed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
