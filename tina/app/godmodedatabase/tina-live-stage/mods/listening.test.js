'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const Listening = require('./listening.js'), Idle = require('./idle.js'), Eyes = require('./eyes.js'), Emotion = require('./emotion.js');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../face-stage/manifest.json'), 'utf8'));
const FPS = 60, DT = 1 / FPS, TOTAL = 60;

// ---- simulated 60 s conversation ----
// [start, end, who]; user phrases inside user turns carry pauses; q = question-like rise at phrase end
const turns = [[0, 4, 'bot'], [4, 17, 'user'], [17, 25, 'bot'], [25, 41, 'user'], [41, 47, 'bot'], [47, 60, 'user']];
const phrases = []; // user phrases [s,e,q]
(function build() {
  let seed = 99; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  turns.filter(t => t[2] === 'user').forEach(([a, b]) => {
    let c = a + 0.3;
    while (c < b - 1.5) { const len = 1.2 + r() * 3.2, e = Math.min(c + len, b - 0.4); phrases.push([c, e, r() < 0.3]); c = e + 0.3 + r() * 0.9; }
  });
})();
const whoAt = s => (turns.find(t => s >= t[0] && s < t[1]) || [0, 0, 'bot'])[2];
function inputAt(s, rnd) {
  const who = whoAt(s); const p = phrases.find(p => s >= p[0] && s < p[1]);
  const lvl = p ? clamp01(0.45 + 0.3 * Math.sin(s * 9) + 0.15 * (rnd() - 0.5)) : 0.02 * rnd();
  const q = phrases.some(p => p[2] && s >= p[1] - 0.5 && s < p[1] + 0.05);
  return { userSpeaking: who === 'user' && !!p, userLevel: who === 'user' ? lvl : 0.0, question: who === 'user' && q, botSpeaking: who === 'bot' };
}
const clamp01 = x => Math.max(0, Math.min(1, x));

function run(useListening) {
  const rnd = (() => { let a = 7; return () => (a = (a * 1103515245 + 12345) >>> 0) / 4294967296; })();
  const EM = Emotion.create(manifest, { seed: 5 }), E = Eyes.create({ seed: 11 }), I = Idle.create({ seed: 7 });
  const L = Listening.create({ seed: 3, emotion: useListening ? EM : null });
  let inp = null, prev = null, worst = {}, hand = {}, blinkStarts = 0, prevBlink = 0, listenSec = 0, listenBlinks = 0, rangeBad = [];
  const jumpKeys = ['gazeX', 'gazeY', 'nod', 'lsGazeX', 'lsGazeY', 'lsNod', 'w', 'emoSum', 'browW'];
  let transitions = []; turns.slice(1).forEach(t => transitions.push(t[0]));
  for (let f = 0; f < TOTAL * FPS; f++) {
    const s = f * DT;
    if (f % 2 === 0) inp = inputAt(s, rnd);                      // 30 Hz input, held on odd frames
    const bot = inp.botSpeaking;
    const env = bot ? 0.4 + 0.3 * Math.sin(s * 11) : 0;
    EM.step(DT, { env, speaking: bot });
    const emoI = EM.state().intensity || 0;
    E.step(DT, { speaking: bot, emotionIntensity: emoI }); const es = E.state();
    if (useListening) L.step(DT, inp);
    I.step(DT, { env, speaking: bot, listening: false, emotion: emoI, blinking: es.blink > 0.05 }); const is = I.state();
    const m = useListening ? L.mix(es, is) : { gazeX: es.gazeX, gazeY: es.gazeY, blink: es.blink, nod: is.nod };
    const ls = L.state();
    const wts = EM.weights(); const emoSum = Object.values(wts).reduce((a, b) => a + b, 0);
    const cur = { lsGazeX: ls.gazeX, lsGazeY: ls.gazeY, lsNod: ls.nod, gazeX: m.gazeX, gazeY: m.gazeY, nod: m.nod, w: ls.w, emoSum, browW: (wts.brows || 0) + (wts.curious || 0) };
    // range checks
    const chk = (n, v, lo, hi) => { if (!(v >= lo && v <= hi)) rangeBad.push(n + '=' + v + '@' + s.toFixed(2)); };
    chk('blink', m.blink, 0, 1); chk('nod', m.nod, -1, 1); chk('gazeX', m.gazeX, -18, 18); chk('gazeY', m.gazeY, -13, 13);
    chk('w', ls.w, 0, 1); chk('browRaise', ls.browRaise, 0, 1); chk('emoWeight', ls.emoWeight, 0, 1); chk('lsBlink', ls.blink, 0, 1);
    Object.values(wts).forEach(a => chk('emoW', a, 0, 0.95)); chk('emoSum', emoSum, 0, EM.cap + 1e-9);
    ['breath', 'shoulder'].forEach(k => chk(k, is[k], 0, 1)); ['swayX', 'swayY', 'tilt'].forEach(k => chk(k, is[k], -1, 1));
    if (prev) jumpKeys.forEach(k => {
      const j = Math.abs(cur[k] - prev[k]);
      if (!(k in worst) || j > worst[k].j) worst[k] = { j, at: s };
      if (transitions.some(tt => Math.abs(s - tt) < 0.6)) { if (!(k in hand) || j > hand[k].j) hand[k] = { j, at: s }; }
    });
    if (useListening && ls.listening) { listenSec += DT; if (ls.blinks > prevBlink) listenBlinks += ls.blinks - prevBlink; }
    prevBlink = ls.blinks;
    prev = cur;
  }
  return { listenBlinks, L: L.state(), worst, hand, rangeBad, listenSec, E: E.stats(), EM };
}
const R = run(true), BASE = run(false);
// listening-only blink rate: count Listening blinks that started while listening (all do: bot nod/blink counters are cumulative)
const listenBlinkRate = R.listenBlinks / (R.listenSec / 60);
const baseBlinkRate = BASE.E.blinks.length + 1; // blinks (intervals+1) in 60 s from Eyes baseline
const fmt = o => Object.entries(o).map(([k, v]) => k + '=' + v.j.toFixed(3) + '@' + v.at.toFixed(2) + 's').join('  ');
console.log('conversation: 60 s, user turns ' + turns.filter(t => t[2] === 'user').map(t => t.slice(0, 2).join('-')).join(', ') + ', ' + phrases.length + ' user phrases, ' + phrases.filter(p => p[2]).length + ' questions');
console.log('listening time:', R.listenSec.toFixed(1), 's');
console.log('nod count:', R.L.nods, ' (phrases:', phrases.length + ')');
console.log('blink count while listening:', R.listenBlinks, ' rate/min while listening:', listenBlinkRate.toFixed(1), ' | baseline Eyes-only blinks in 60 s:', baseBlinkRate, '(' + baseBlinkRate + '/min)');
console.log('soft saccades:', R.L.saccades);
console.log('max per-frame jump, whole run   :', fmt(R.worst));
console.log('max per-frame jump, +-0.6s of hand-offs:', fmt(R.hand));
console.log('baseline (no listening) max jump:', fmt(BASE.worst));
console.log('range violations:', R.rangeBad.length, R.rangeBad.slice(0, 5).join(' '));
assert.strictEqual(R.rangeBad.length, 0, 'outputs out of range');
assert(R.L.nods >= 6, 'expected nods at pauses');
assert(R.L.nods <= phrases.length, 'no more nods than phrases (+mid)');
assert(listenBlinkRate < baseBlinkRate * 0.85, 'slower blink rate than Eyes baseline');
// long-run rate check (10 min pure listening, same controller)
{ const L = Listening.create({seed: 21}), E = Eyes.create({seed: 21}); let lb = 0, pb = 0, eb = 0, pe = 0; for (let i = 0; i < 36000; i++) { L.step(DT, {userSpeaking: false, userLevel: 0}); E.step(DT, {}); const b = L.state().blinks; lb = b; } console.log('10-min listening blink rate/min:', (lb / 10).toFixed(1), ' Eyes alone:', ((E.stats().blinks.length + 1) / 10).toFixed(1)); assert(lb / 10 < 12); }
assert(R.worst.lsGazeX.j < 0.5 && R.worst.lsGazeY.j < 0.5 && R.worst.lsNod.j < 0.05, 'listening component itself must not pop');
assert(R.hand.gazeX.j <= BASE.worst.gazeX.j && R.hand.gazeY.j <= BASE.worst.gazeY.j, 'hand-off gaze jump no worse than Eyes own saccades');
assert(R.hand.nod.j <= BASE.worst.nod.j + 0.01 && R.hand.w.j < 0.05 && R.hand.emoSum.j < 0.08, 'pop at hand-off');
console.log('LISTENING ALL OK');
