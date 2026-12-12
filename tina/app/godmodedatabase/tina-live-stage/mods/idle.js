/* Idle / speaking-motion generator for Tina live stage. Standalone, no deps.
 * Works as <script> (window.Idle) and as CommonJS (require).
 *   const idle = Idle.create({seed: 1});
 *   idle.step(dt, {env, speaking, listening, emotion, question, blinking});
 *   idle.state() -> {breath, shoulder, swayX, swayY, tilt, nod, events, active, blinkRateMul, t}
 * Units (all dimensionless, page scales them):
 *   breath 0..1 (inhale up), shoulder 0..1 (lift), swayX/swayY -1..1, tilt -1..1 (+ = clockwise),
 *   nod -1..1 (+ = head down, - = head up). events = events STARTED during the last step():
 *   {type, strength 0..1, t (seconds, start), dur (seconds)}; types: nostril_flare, brow_flick,
 *   brow_raise (listening), lip_tug, head_tilt. `active` lists those currently inside their window
 *   with a 0..1 envelope: {type, strength, t, dur, k}.
 * emotion: string ('neutral'|'warm'|'flirty'|'happy'|...) or number 0..1 warmth, or {warmth}.
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const smooth = x => x * x * (3 - 2 * x); // smoothstep

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function warmthOf(e) {
    if (e == null) return 0;
    if (typeof e === 'number') return clamp(e, 0, 1);
    if (typeof e === 'object') return clamp(+e.warmth || 0, 0, 1);
    const s = String(e).toLowerCase();
    if (/flirt|seduc|playful|tease/.test(s)) return 1;
    if (/warm|love|tender|happy|smile|soft|kind/.test(s)) return 0.7;
    return 0;
  }

  function create(opts) {
    opts = opts || {};
    const rnd = mulberry32((opts.seed == null ? 1 : opts.seed) >>> 0);
    const uni = (a, b) => a + (b - a) * rnd();
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(TAU * rnd());

    let t = 0;

    // ---------- breathing ----------
    // each breath: period 60/rate with rate in [12,18] bpm, inhale 40%, exhale 60%, random depth
    const br = { t0: 0, period: 4, inhale: 1.6, depth: 0.7, boost: 0, value: 0, started: [] };
    function newBreath(start) {
      const rate = uni(12, 18);
      br.period = 60 / rate;
      br.inhale = br.period * uni(0.36, 0.44);
      br.depth = clamp(uni(0.45, 0.85) + br.boost, 0.3, 1);
      br.boost *= 0.35; // used up (mostly) by this breath
      br.t0 = start;
      br.started.push(start); if (br.started.length > 4000) br.started.splice(0, 2000);
    }
    newBreath(0);
    let shoulderLP = 0;

    // ---------- sway: incommensurate sinusoids + smoothed noise ----------
    const swayFreqs = [0.113, 0.167, 0.2236, 0.2893, 0.1519]; // ratios are irrational-ish, 0.1-0.3 Hz
    function mkAxis() {
      return {
        ph: swayFreqs.map(() => uni(0, TAU)),
        amp: swayFreqs.map(() => uni(0.5, 1)),
        fm: swayFreqs.map(() => 0),   // slow per-component frequency wander (breaks the ~72 s quasi-period)
        n1: 0, n2: 0
      };
    }
    const axX = mkAxis(), axY = mkAxis();
    const axisVal = (ax, dt, scale) => {
      // 2-pole low-passed noise, cutoff ~0.15 Hz
      const a = 1 - Math.exp(-TAU * 0.15 * dt);
      ax.n1 += (gauss() - ax.n1) * a;
      ax.n2 += (ax.n1 - ax.n2) * a;
      let s = 0, w = 0;
      const af = 1 - Math.exp(-TAU * 0.02 * dt);
      for (let i = 0; i < swayFreqs.length; i++) {
        ax.fm[i] += (gauss() - ax.fm[i]) * af;
        ax.ph[i] += TAU * swayFreqs[i] * (1 + 0.3 * clamp(ax.fm[i] * 3, -1, 1)) * dt;
        s += ax.amp[i] * Math.sin(ax.ph[i]); w += ax.amp[i];
      }
      const noise = Math.tanh(ax.n2 * 3.2); // filtered noise has small variance; scale then bound
      return clamp((0.7 * s / w + 0.3 * noise) * scale, -1, 1);
    };

    // ---------- nods / tilts (spring) ----------
    const nodS = { x: 0, v: 0 };
    const tiltS = { x: 0, v: 0, target: 0 };
    let prevSpeaking = false, lowFor = 0, inPhrase = false, phraseT0 = 0, phraseLen = 0;
    let envF = 0, envPrev = 0, envPrev2 = 0, lastPeak = -9, trough = 0;
    let listenNextNod = 3, listenNextTilt = 5, listenNextBrow = 7;

    // ---------- micro events ----------
    const evTypes = [
      ['nostril_flare', 1.0], ['brow_flick', 1.2], ['lip_tug', 0.8], ['head_tilt', 0.7]
    ];
    let nextEvent = uni(3, 8);
    const pending = [];   // events scheduled but deferred by a blink
    const activeEv = [];
    let out = [];
    let lastBlinking = false, blinkGuardUntil = -1;

    function pickType(warm, speaking) {
      let tot = 0; const w = evTypes.map(([n, b]) => {
        let x = b;
        if (warm > 0 && (n === 'lip_tug' || n === 'brow_flick')) x *= 1 + 1.2 * warm;
        if (speaking && n === 'nostril_flare') x *= 0.5;
        tot += x; return x;
      });
      let r = rnd() * tot;
      for (let i = 0; i < evTypes.length; i++) { r -= w[i]; if (r <= 0) return evTypes[i][0]; }
      return evTypes[0][0];
    }
    function emit(type, strength, startT) {
      const e = { type, strength: clamp(strength, 0, 1), t: startT, dur: uni(0.08, 0.2) };
      activeEv.push(e); out.push(e); return e;
    }

    function kickNod(imp) { nodS.v += imp * 2.4; } // spring w0~7.4 rad/s: peak ~ v/7.4
    function springStep(s, dt, k, c) {
      // semi-implicit Euler, substepped for stability
      const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
      for (let i = 0; i < n; i++) { s.v += (-k * s.x - c * s.v) * h; s.x += s.v * h; }
    }

    function step(dt, inp) {
      inp = inp || {};
      if (!(dt > 0) || !isFinite(dt)) return;
      dt = Math.min(dt, 0.25);
      const speaking = !!inp.speaking, listening = !!inp.listening && !speaking;
      const env = clamp(+inp.env || 0, 0, 1);
      const warm = warmthOf(inp.emotion);
      const blinking = !!inp.blinking;
      t += dt; out = [];

      // --- speech phrase tracking ---
      const lowEnv = env < 0.06;
      if (speaking) {
        lowFor = lowEnv ? lowFor + dt : 0;
        const startPhrase = (!prevSpeaking) || (!inPhrase && !lowEnv);
        if (startPhrase && !inPhrase) {
          inPhrase = true; phraseT0 = t;
          kickNod(uni(0.5, 1.0) * (rnd() < 0.5 ? 1 : -0.4) * 3);
          tiltS.target = uni(-0.5, 0.5);
        } else if (inPhrase && lowFor > 0.4) {
          endPhrase(inp.question);
        }
      } else if (prevSpeaking || inPhrase) {
        endPhrase(inp.question);
      }
      function endPhrase(q) {
        if (!inPhrase) return;
        inPhrase = false; phraseLen = t - phraseT0; lowFor = 0;
        br.boost = Math.max(br.boost, clamp(0.2 + phraseLen * 0.06, 0.2, 0.5));
        if (q) { kickNod(-uni(2.5, 3.5)); tiltS.target = uni(0.3, 0.7); }   // question: head up + tilt
        else kickNod(uni(0.8, 1.6));                                       // statement: settle down
      }
      prevSpeaking = speaking;

      // --- envelope peaks => emphasis nods (head slightly down) ---
      envPrev2 = envPrev; envPrev = envF;
      envF += (env - envF) * (1 - Math.exp(-dt / 0.03));
      if (speaking) {
        if (envF < trough || envPrev2 > envPrev && envPrev > envF) trough = Math.min(trough, envF);
        const isPeak = envPrev > envPrev2 && envPrev >= envF && envPrev > 0.3 && envPrev - trough > 0.12 && t - lastPeak > 0.3;
        if (isPeak) {
          lastPeak = t; trough = envPrev;
          kickNod(clamp(envPrev, 0.3, 1) * uni(2.0, 3.2));
        }
        if (envF > envPrev) trough = Math.min(trough, envPrev);
        trough += (envF - trough) * dt * 0.8; // let the reference creep so later peaks can register
      } else { trough = 0; }

      // --- listening mode ---
      let blinkRateMul = 1;
      if (listening) {
        blinkRateMul = 1.25;
        if (t >= listenNextNod) { kickNod(uni(1.0, 1.8)); listenNextNod = t + uni(2.5, 6); }
        if (t >= listenNextTilt) { tiltS.target = uni(-0.6, 0.6); listenNextTilt = t + uni(5, 11); }
        if (t >= listenNextBrow) {
          if (!blinking && t > blinkGuardUntil) { emit('brow_raise', uni(0.4, 0.9), t); listenNextBrow = t + uni(5, 12); }
        }
      } else if (!speaking) {
        tiltS.target *= Math.exp(-dt / 6);
      }
      if (!speaking && !listening) { listenNextNod = Math.max(listenNextNod, t + 1); }

      // --- springs ---
      springStep(nodS, dt, 55, 11);
      nodS.x = clamp(nodS.x, -1, 1);
      tiltS.x += (tiltS.target - tiltS.x) * (1 - Math.exp(-dt / 0.9)); // slow chase of target
      tiltS.x = clamp(tiltS.x, -1, 1);

      // --- breathing ---
      let guard = 0;
      while (t - br.t0 >= br.period && guard++ < 4) newBreath(br.t0 + br.period);
      const ph = t - br.t0;
      br.value = ph < br.inhale
        ? smooth(ph / br.inhale)
        : 1 - smooth((ph - br.inhale) / (br.period - br.inhale));
      const breath = clamp(br.value * br.depth, 0, 1);
      shoulderLP += (breath - shoulderLP) * (1 - Math.exp(-dt / 0.18)); // shoulders trail the chest
      const shoulder = clamp(shoulderLP * 0.9 + 0, 0, 1);

      // --- micro events ---
      if (blinking) blinkGuardUntil = t + 0.12;
      lastBlinking = blinking;
      if (t >= nextEvent) {
        const mean = 8 / (1 + 0.9 * warm);          // ~8 s neutral, ~4.2 s fully flirty (warm raises probability)
        nextEvent = t + clamp(-Math.log(1 - rnd()) * mean, 1.5, 4 * mean);
        pending.push({ type: pickType(warm, speaking), strength: uni(0.3, 1) * (1 + 0.3 * warm) });
      }
      if (pending.length && !blinking && t > blinkGuardUntil) {
        const p = pending.shift();
        emit(p.type, p.strength, t);
      }
      if (pending.length > 2) pending.length = 2;
      for (let i = activeEv.length - 1; i >= 0; i--) if (t > activeEv[i].t + activeEv[i].dur) activeEv.splice(i, 1);

      // --- sway (weight shift); smaller while speaking so lip sync stays calm ---
      const sc = speaking ? 0.6 : 1;
      cache = {
        breath, shoulder,
        swayX: axisVal(axX, dt, sc), swayY: axisVal(axY, dt, sc * 0.5),
        tilt: clamp(tiltS.x + (warm > 0 ? 0.1 * warm : 0), -1, 1),
        nod: nodS.x
      };
    }

    let cache = { breath: 0, shoulder: 0, swayX: 0, swayY: 0, tilt: 0, nod: 0 };
    function state() {
      return {
        breath: cache.breath, shoulder: cache.shoulder, swayX: cache.swayX, swayY: cache.swayY,
        tilt: cache.tilt, nod: cache.nod, events: out.slice(),
        active: activeEv.map(e => ({ type: e.type, strength: e.strength, t: e.t, dur: e.dur,
          k: Math.sin(Math.PI * clamp((t - e.t) / e.dur, 0, 1)) * e.strength })),
        blinkRateMul: listeningNow(), t
      };
    }
    function listeningNow() { return lastListening ? 1.25 : 1; }
    let lastListening = false;
    const _step = step;
    function wrapped(dt, inp) { lastListening = !!(inp && inp.listening && !inp.speaking); _step(dt, inp); }
    return { step: wrapped, state, _breathStarts: br.started };
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Idle = api;
})(typeof window !== 'undefined' ? window : globalThis);
