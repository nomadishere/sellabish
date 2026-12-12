/* Tina mic input (standalone, UMD). Browser: window.TinaMic. Node: require('./mic.js').
 * TinaMic.create({onLevel(level01, speaking), onQuestion(bool), ...opts}) -> {start, stop, tick, state}
 *  - start() is async and MUST be called from a user gesture (button click). It is the ONLY place that calls
 *    getUserMedia. create() never touches the mic. Nothing auto-starts.
 *  - Audio never leaves the browser: the stream feeds an AnalyserNode only. It is NOT connected to
 *    ctx.destination (no echo), not recorded, not sent anywhere. No fetch/WebSocket/MediaRecorder here.
 *  - stop() stops every MediaStreamTrack (mic light goes off), disconnects nodes, closes the context.
 *  - level: RMS 0..1, smoothed (fast attack, slow release). speaking: voice activity with hysteresis.
 *  - question: crude pitch-rise proxy (see LIMITS). onQuestion(true) fires at the END of an utterance whose
 *    final ~600ms of voiced pitch rose; the flag auto-clears after holdMs or when the user speaks again.
 * LIMITS of the question detector (it is a heuristic, expect errors):
 *  - Pitch is autocorrelation f0 (80-450 Hz) on 1 frame per tick; noise, music, two voices, breathy or
 *    creaky voice give wrong/no f0 (those frames are skipped, need >=4 voiced frames to judge).
 *  - Only detects questions with rising final intonation (yes/no questions). "What time is it?" often falls
 *    -> missed. Rising non-questions (lists, uptalk, trailing "so...") -> false positives.
 *  - Speakers differ in range; we use a ratio (last third median vs first third median >= riseRatio), not Hz.
 *  - Needs utterance end (silence >= endSilenceMs) before it can answer, so it is late by design.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.TinaMic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

  // normalized autocorrelation f0 estimate; returns Hz or 0 if unvoiced/uncertain
  function estimatePitch(buf, sr, fmin, fmax) {
    const n = buf.length;
    let mean = 0; for (let i = 0; i < n; i++) mean += buf[i]; mean /= n;
    let e0 = 0; for (let i = 0; i < n; i++) { const v = buf[i] - mean; e0 += v * v; }
    if (e0 < 1e-9) return 0;
    const lmin = Math.max(2, Math.floor(sr / fmax)), lmax = Math.min(n - 2, Math.ceil(sr / fmin));
    const r = new Float32Array(lmax + 2);
    for (let L = lmin - 1; L <= lmax + 1; L++) {
      let s = 0; for (let i = 0; i + L < n; i++) s += (buf[i] - mean) * (buf[i + L] - mean);
      r[L] = s / e0;
    }
    let best = 0, bestL = 0;
    for (let L = lmin; L <= lmax; L++) {
      if (r[L] > r[L - 1] && r[L] >= r[L + 1] && r[L] > best) { best = r[L]; bestL = L; }
    }
    if (best < 0.5) return 0;
    // prefer the smallest lag with a near-best peak (avoid octave-down errors)
    for (let L = lmin; L < bestL; L++) {
      if (r[L] > r[L - 1] && r[L] >= r[L + 1] && r[L] > best * 0.9) { bestL = L; break; }
    }
    const a = r[bestL - 1], b = r[bestL], c = r[bestL + 1], d = a - 2 * b + c;   // parabolic refine
    const off = d !== 0 ? 0.5 * (a - c) / d : 0;
    return sr / (bestL + clamp(off, -1, 1));
  }
  const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

  function create(opts) {
    opts = opts || {};
    const o = Object.assign({
      onLevel: null, onQuestion: null,
      gain: 4,              // rms -> 0..1 scaling (speech rms ~0.02-0.2)
      onThresh: 0.08, offThresh: 0.04,   // hysteresis on the smoothed level
      attackMs: 40, releaseMs: 250,      // level smoothing time constants
      minSpeechMs: 90, endSilenceMs: 350, // gate: speech must persist; utterance ends after this much quiet
      pitchWindowMs: 600, riseRatio: 1.12, minVoiced: 4, holdMs: 2000,
      fmin: 80, fmax: 450, fftSize: 2048, intervalMs: 33,
      // injection points (tests / non-browser): navigator.mediaDevices, AudioContext ctor, clock, timers
      mediaDevices: null, AudioContextCtor: null, now: null, setInterval: null, clearInterval: null
    }, opts);
    const nowFn = o.now || (() => Date.now());
    const st = {
      running: false, level: 0, speaking: false, question: false, error: null,
      ctx: null, stream: null, src: null, an: null, buf: null, timer: null, lastT: 0,
      speechStart: 0, lastLoud: 0, pitches: [], qUntil: 0, utterVoiced: false
    };

    function setQuestion(v) { if (st.question !== v) { st.question = v; if (o.onQuestion) o.onQuestion(v); } }

    // one analysis step; called by the timer, or directly by tests with explicit time `t` (ms)
    function tick(t, samples) {
      t = t == null ? nowFn() : t;
      const dt = st.lastT ? Math.max(1, t - st.lastT) : o.intervalMs; st.lastT = t;
      let buf = samples;
      if (!buf) { if (!st.an) return; st.an.getFloatTimeDomainData(st.buf); buf = st.buf; }
      let s = 0; for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
      const rms = Math.sqrt(s / buf.length), target = clamp(rms * o.gain, 0, 1);
      const tc = target > st.level ? o.attackMs : o.releaseMs;
      st.level += (target - st.level) * (1 - Math.exp(-dt / tc));
      // voice activity w/ hysteresis (+ min speech time to start, hangover to end)
      const lvl = st.level;
      if (!st.speaking) {
        if (lvl >= o.onThresh) { if (!st.speechStart) st.speechStart = t; if (t - st.speechStart >= o.minSpeechMs) { st.speaking = true; st.lastLoud = t; st.pitches = []; setQuestion(false); } }
        else st.speechStart = 0;
      } else {
        if (target >= o.offThresh) st.lastLoud = t;
        else if (t - st.lastLoud >= o.endSilenceMs) { st.speaking = false; st.speechStart = 0; finishUtterance(t); }
      }
      if (st.speaking && target >= o.offThresh) {   // pitch only from actually loud frames
        const f0 = estimatePitch(buf, st.ctx ? st.ctx.sampleRate : (o.sampleRate || 48000), o.fmin, o.fmax);
        if (f0) { st.pitches.push({ t, f: f0 }); }
      }
      if (st.question && o.holdMs && t > st.qUntil) setQuestion(false);
      if (o.onLevel) o.onLevel(st.level, st.speaking);
    }

    function finishUtterance(t) {
      const cut = st.lastLoud - o.pitchWindowMs;      // last 600ms of speech (ends where the voice last was loud)
      const w = st.pitches.filter((p) => p.t >= cut && p.t <= st.lastLoud + 1);
      st.pitches = [];
      if (w.length < o.minVoiced) return;
      const k = Math.max(1, Math.floor(w.length / 3));
      const first = median(w.slice(0, k).map((p) => p.f)), last = median(w.slice(-k).map((p) => p.f));
      if (last / first >= o.riseRatio) { st.qUntil = t + o.holdMs; setQuestion(true); }
    }

    async function start() {
      if (st.running) return true;
      const md = o.mediaDevices || (typeof navigator !== 'undefined' && navigator.mediaDevices);
      const AC = o.AudioContextCtor || (typeof AudioContext !== 'undefined' ? AudioContext : (typeof webkitAudioContext !== 'undefined' ? webkitAudioContext : null));
      if (!md || !md.getUserMedia || !AC) { st.error = 'unsupported'; return false; }
      try {
        // echoCancellation on so Tina's own voice from the speaker is not treated as the user
        st.stream = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }, video: false });
        st.ctx = new AC();
        if (st.ctx.resume) await st.ctx.resume();
        st.src = st.ctx.createMediaStreamSource(st.stream);
        st.an = st.ctx.createAnalyser(); st.an.fftSize = o.fftSize; st.an.smoothingTimeConstant = 0;
        st.src.connect(st.an);                    // deliberately NOT connected to destination
        st.buf = new Float32Array(st.an.fftSize);
        st.running = true; st.error = null; st.lastT = 0;
        const si = o.setInterval || (typeof setInterval !== 'undefined' ? setInterval : null);
        if (si) st.timer = si(() => tick(), o.intervalMs);
        return true;
      } catch (e) { st.error = (e && e.name) || 'error'; release(); return false; }   // e.g. NotAllowedError
    }

    function release() {
      const ci = o.clearInterval || (typeof clearInterval !== 'undefined' ? clearInterval : null);
      if (st.timer != null && ci) ci(st.timer); st.timer = null;
      try { if (st.src) st.src.disconnect(); } catch (e) {}
      if (st.stream && st.stream.getTracks) st.stream.getTracks().forEach((tr) => { try { tr.stop(); } catch (e) {} });
      try { if (st.ctx && st.ctx.close) st.ctx.close(); } catch (e) {}
      st.stream = st.src = st.an = st.ctx = st.buf = null;
    }

    function stop() {
      release();
      st.running = false; st.level = 0; st.speaking = false; st.speechStart = 0; st.pitches = []; st.lastT = 0;
      setQuestion(false);
      if (o.onLevel) o.onLevel(0, false);
    }

    return {
      start, stop, tick,
      get running() { return st.running; }, get level() { return st.level; },
      get speaking() { return st.speaking; }, get question() { return st.question; }, get error() { return st.error; }
    };
  }
  return { create, estimatePitch };
});
