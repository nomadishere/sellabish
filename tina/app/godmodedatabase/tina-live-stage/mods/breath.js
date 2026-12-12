/* Speech-coupled breathing for Tina live stage. Standalone UMD, no deps.
 * Browser: window.BreathSpeech. Node: require('./breath.js').
 *   const b = BreathSpeech.create({seed});
 *   const o = b.step(dt, {speaking, envelope, onsetIn});   // -> {lift, shoulder} both 0..1
 * Behaviour:
 *   - at rest: slow quiet breathing (small lift).
 *   - pre-phrase inhale: after a pause > 600 ms, a fuller inhale starts ~250 ms BEFORE speech onset.
 *     Needs lookahead: pass onsetIn (seconds until speech starts, from the audio queue) or call
 *     b.anticipate(seconds). Without lookahead the inhale can only start AT onset (reactive, faster).
 *   - exhale during speech: lift falls slowly, envelope adds a small pulse on loud syllables.
 *   - shoulder follows lift but only on big (pre-phrase) inhales, delayed and smaller.
 * Output is deterministic per seed. Never NaN: bad dt/envelope are sanitised. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.BreathSpeech = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const fin = (x, d) => (Number.isFinite(x) ? x : d);
  const LEAD = 0.25, PAUSE = 0.6, INHALE_T = 0.25;
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function spring(s, goal, hl, dt) { // critically damped, stable for any dt
    const d = 2 * Math.LN2 / Math.max(hl, 1e-3), j0 = s.x - goal, j1 = s.v + j0 * d, e = Math.exp(-d * dt);
    s.x = e * (j0 + j1 * dt) + goal; s.v = e * (s.v - j1 * d * dt);
  }
  function create(opts) {
    opts = opts || {};
    const rand = rng(opts.seed == null ? 7 : opts.seed);
    const restRate = 0.2 + rand() * 0.06;            // Hz, ~12-16 breaths/min
    let phase = rand() * 6.283, t = 0, silent = 10, wasSpeaking = false, antic = Infinity;
    let mode = 'rest', modeT = 0, depth = .85, speakStart = 0;
    const L = { x: .25, v: 0 }, S = { x: 0, v: 0 };
    const events = [];
    function startInhale(early) {
      mode = 'inhale'; modeT = 0; depth = .8 + rand() * .15; events.push({ type: early ? 'pre_inhale' : 'late_inhale', t });
    }
    function anticipate(sec) { antic = fin(sec, Infinity); }
    function step(dt, st) {
      dt = clamp(fin(dt, 0), 0, .25); st = st || {};
      const speaking = !!st.speaking, env = clamp(fin(st.envelope, 0), 0, 1);
      if (st.onsetIn != null) antic = fin(st.onsetIn, Infinity);
      if (dt > 0) {
        t += dt; modeT += dt;
        if (!speaking) silent += dt; else if (!wasSpeaking) { speakStart = t; }
        // pre-phrase inhale: long enough pause, onset imminent (or lookahead absent and onset now)
        if (!speaking && mode !== 'inhale' && silent > PAUSE && antic <= LEAD + 1e-6 && antic >= -1e-6) startInhale(true);
        if (speaking && !wasSpeaking) {
          if (mode !== 'inhale' && mode !== 'exhale' && silent > PAUSE) startInhale(false);
          if (mode === 'inhale') { /* already inhaling: keep */ }
          silent = 0;
        }
        if (antic !== Infinity) antic -= dt;
        if (mode === 'inhale' && modeT >= INHALE_T && (speaking || modeT > INHALE_T + .4)) { mode = speaking ? 'exhale' : 'hold'; modeT = 0; }
        if (mode === 'hold' && speaking) { mode = 'exhale'; modeT = 0; }
        if (mode === 'hold' && modeT > 1.2) { mode = 'rest'; modeT = 0; antic = Infinity; }
        if (mode === 'exhale' && !speaking && silent > .3) { mode = 'rest'; modeT = 0; antic = Infinity; }
        if (!speaking) phase += restRate * 6.283 * dt;
        wasSpeaking = speaking;
      }
      let goal, hl;
      if (mode === 'inhale') { goal = depth; hl = .07; }
      else if (mode === 'hold') { goal = depth; hl = .2; }
      else if (mode === 'exhale') {
        // slow exhale across the phrase (~6 s to empty), loud syllables push a little air out
        const fall = clamp((t - speakStart) / 6, 0, 1);
        goal = clamp(depth * (1 - .75 * fall) - .12 * env, .08, 1); hl = .18;
      } else { goal = .22 + .1 * Math.sin(phase); hl = .25; }
      if (dt > 0) {
        spring(L, goal, hl, dt);
        const big = clamp((L.x - .5) / .4, 0, 1);              // shoulders only rise on deep breaths
        spring(S, .65 * big, .16, dt);
        L.x = clamp(L.x, 0, 1); S.x = clamp(S.x, 0, 1);
      }
      return { lift: L.x, shoulder: S.x };
    }
    return { step, anticipate, events, state() { return { mode, silent, t, lift: L.x, shoulder: S.x }; } };
  }
  return { create, LEAD, PAUSE };
});
