/* Listening-mode controller for Tina live stage (standalone UMD: window.Listening / require).
 *   const L = Listening.create({seed:3, emotion: EM});        // emotion optional: gets setTarget() calls
 *   L.step(dt, {userSpeaking, userLevel, question, botSpeaking});   // call every frame (hold last input between 30 Hz samples)
 *   L.state() -> {w, gazeX, gazeY, blink, nod, browRaise, emoWeight, nods, blinks, saccades, listening}
 *   L.mix(es, is) -> {gazeX, gazeY, blink, nod}  // blends Eyes/Idle state with listening state by w (no pop)
 * w 0..1 is the listening weight: eases up when the bot is not speaking, eases down (halflife 0.3 s)
 * when she starts to speak, so every output hands back to Eyes/Idle/Emotion smoothly.
 * Units: gaze degrees (same as Eyes), blink 0..1 (1 = closed), nod -1..1 (+ down, same as Idle), browRaise 0..1.
 */
(function (root) {
  'use strict';
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const minJerk = x => { x = clamp(x, 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); };
  function rng(a) { a >>>= 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // exact critically damped chase, stable for any dt
  function chase(s, goal, hl, dt) {
    const d = 2 * Math.LN2 / Math.max(hl, 1e-3), j0 = s.x - goal, j1 = s.v + j0 * d, e = Math.exp(-d * dt);
    s.x = e * (j0 + j1 * dt) + goal; s.v = e * (s.v - j1 * d * dt);
  }

  const BLINK_MEAN = 5.6, BLINK_SIGMA = 0.4, BLINK_MIN_GAP = 1.8;   // slower than Eyes (3.5 s)
  const BLINK_CLOSE = 0.09, BLINK_OPEN = 0.19;
  const PAUSE_S = 0.22, MIN_PHRASE_S = 0.7, MIN_NOD_GAP = 1.9, VOICED = 0.12, SILENT = 0.07;
  const MAX_GAZE = 2.0;                                              // attentive: stays close to camera

  function create(opts) {
    opts = opts || {};
    const rnd = rng(opts.seed == null ? 3 : opts.seed);
    const uni = (a, b) => a + (b - a) * rnd();
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    const EM = opts.emotion || null;
    let t = 0;

    const W = { x: 0, v: 0 };                 // listening weight
    // gaze: held on camera (0,0) + soft saccades
    const G = { x: 0, y: 0 }, S = { on: false, t: 0, dur: 0, fx: 0, fy: 0, tx: 0, ty: 0 };
    let fixLeft = uni(0.6, 1.5), saccades = 0;
    // blink
    const B = { wait: Math.max(BLINK_MIN_GAP, Math.exp(Math.log(BLINK_MEAN) + BLINK_SIGMA * gauss())), t: -1, amp: 1, value: 0, since: 99 };
    let blinks = 0;
    // nod spring
    const N = { x: 0, v: 0 }; let nods = 0, lastNod = -9;
    // speech tracking
    let userOn = false, voicedFor = 0, quietFor = 0, phraseLen = 0, phraseNodded = false, midNodAt = 3;
    // brow
    let browT = -1, browAmp = 0, prevQ = false;
    // emotion still weight
    const E = { x: 0, v: 0 }; let lastReq = null, lastReqT = -9;
    let out = { w: 0, gazeX: 0, gazeY: 0, blink: 0, nod: 0, browRaise: 0, emoWeight: 0, listening: false, nods: 0, blinks: 0, saccades: 0 };

    function kickNod(imp) { N.v += imp; }
    function startBlink() {
      const partial = rnd() < 0.15;
      B.amp = partial ? uni(0.4, 0.7) : 1; B.t = 0; B.since = 0; blinks++;
    }
    function startSaccade(attn) {
      const amp = uni(0.25, 1.1) * (attn ? 0.6 : 1), ang = rnd() * Math.PI * 2;
      let tx = G.x * 0.5 + Math.cos(ang) * amp, ty = G.y * 0.5 + Math.sin(ang) * amp * 0.7;
      tx = clamp(tx, -MAX_GAZE, MAX_GAZE); ty = clamp(ty, -MAX_GAZE * 0.7, MAX_GAZE * 0.7);
      S.on = true; S.t = 0; S.fx = G.x; S.fy = G.y; S.tx = tx; S.ty = ty;
      S.dur = uni(0.10, 0.16) + 0.02 * Math.hypot(tx - G.x, ty - G.y); saccades++;
    }
    function request(name, k, hold) {
      const key = name + ':' + k.toFixed(2);
      if (key === lastReq && t - lastReqT < 0.6) return;
      lastReq = key; lastReqT = t;
      if (EM) EM.setTarget(name, k, { hold: hold });
    }

    function step(dt, inp) {
      inp = inp || {};
      if (!(dt > 0) || !isFinite(dt)) return out;
      dt = Math.min(dt, 0.25);
      t += dt;
      const bot = !!inp.botSpeaking, user = !!inp.userSpeaking && !bot;
      const level = clamp(+inp.userLevel || 0, 0, 1);
      chase(W, bot ? 0 : 1, 0.3, dt); W.x = clamp(W.x, 0, 1);
      const w = W.x;

      // ---- speech tracking: phrase = voiced run; a pause after a real phrase triggers a nod ----
      const voiced = user && level > (userOn ? SILENT : VOICED);
      if (voiced) {
        if (!userOn) { userOn = true; phraseLen = 0; phraseNodded = false; midNodAt = 3; }
        voicedFor += dt; quietFor = 0; phraseLen += dt;
        // a long phrase earns a small mid-phrase "mm-hm" at the next dip
        if (phraseLen > midNodAt && level < 0.25 && t - lastNod > MIN_NOD_GAP) { nod(0.6); midNodAt = phraseLen + uni(3, 5); }
      } else {
        voicedFor = 0; quietFor += dt;
        if (userOn) {
          phraseLen += dt;
          if (quietFor >= PAUSE_S) {
            if (phraseLen - quietFor >= MIN_PHRASE_S && !phraseNodded && t - lastNod > MIN_NOD_GAP && rnd() < 0.8) nod(clamp(0.7 + phraseLen * 0.12, 0.7, 1.4));
            phraseNodded = true;
            if (quietFor >= 1.2 || !user) userOn = false;
          }
        }
      }
      function nod(strength) {
        if (w < 0.5) return;
        kickNod(strength * uni(2.0, 2.8)); lastNod = t; nods++; phraseNodded = true;
      }
      // spring (w0 ~ 6.5 rad/s, damped): soft, no overshoot pop
      { const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; for (let i = 0; i < n; i++) { N.v += (-42 * N.x - 10 * N.v) * h; N.x += N.v * h; } }
      N.x = clamp(N.x, -0.9, 0.9);

      // ---- gaze ----
      const attn = user;
      if (S.on) {
        S.t += dt; const k = minJerk(S.t / S.dur);
        G.x = S.fx + (S.tx - S.fx) * k; G.y = S.fy + (S.ty - S.fy) * k;
        if (S.t >= S.dur) { S.on = false; G.x = S.tx; G.y = S.ty; fixLeft = clamp(Math.exp(Math.log(attn ? 1.8 : 1.4) + 0.5 * gauss()), 0.5, 4.5); }
      } else { fixLeft -= dt; if (fixLeft <= 0) startSaccade(attn); }
      // slow pull back to the camera so the look stays held
      if (!S.on) { const r = 1 - Math.exp(-dt / 2.5); G.x -= G.x * r; G.y -= G.y * r; }

      // ---- blink (rate scaled slower than Eyes; a short pause after a phrase invites one) ----
      if (B.t >= 0) {
        B.t += dt; const tot = BLINK_CLOSE + BLINK_OPEN;
        if (B.t < BLINK_CLOSE) B.value = B.amp * smooth(B.t / BLINK_CLOSE);
        else if (B.t < tot) B.value = B.amp * (1 - smooth((B.t - BLINK_CLOSE) / BLINK_OPEN));
        else { B.value = 0; B.t = -1; }
      } else {
        B.value = 0; B.since += dt; B.wait -= dt;
        if (B.wait <= 0 && B.since >= BLINK_MIN_GAP) {
          startBlink(); B.wait = Math.max(BLINK_MIN_GAP, Math.exp(Math.log(BLINK_MEAN) - BLINK_SIGMA * BLINK_SIGMA / 2 + BLINK_SIGMA * gauss()));
        }
      }

      // ---- brow raise on a question-like rise (rising edge of input flag) ----
      const q = !!inp.question && !bot;
      if (q && !prevQ && w > 0.5) { browT = 0; browAmp = uni(0.7, 1.0); }
      prevQ = q;
      let brow = 0;
      if (browT >= 0) {
        browT += dt;
        brow = browT < 0.18 ? smooth(browT / 0.18) : browT < 0.9 ? 1 : 1 - smooth((browT - 0.9) / 0.6);
        if (browT > 1.5) browT = -1;
        brow *= browAmp;
      }

      // ---- 'listening' emotion still: low steady weight, a touch more while the user talks ----
      const eGoal = w * (0.28 + (user ? 0.1 * level : 0));
      chase(E, eGoal, 0.35, dt); E.x = clamp(E.x, 0, 1);
      if (EM) {
        if (brow > 0.05) request('curious', clamp(0.25 + 0.4 * brow, 0, 0.7), 0.9);
        else if (w > 0.05) request('listening', clamp(E.x, 0, 1), 1.5);
        else if (lastReq && lastReq.indexOf('neutral') !== 0) { lastReq = 'neutral:0'; EM.setTarget('neutral', 0); }
      }

      out = { w, gazeX: G.x * w, gazeY: G.y * w, blink: clamp(B.value, 0, 1), nod: N.x * w, browRaise: clamp(brow * w, 0, 1),
        emoWeight: E.x, listening: w > 0.5, nods, blinks, saccades };
      return out;
    }

    // blend Eyes/Idle state toward listening state by w; blink = whichever is more closed, weighted so Eyes' own blinks fade out
    function mix(es, is) {
      es = es || {}; is = is || {}; const w = out.w;
      return {
        gazeX: (es.gazeX || 0) * (1 - w) + out.gazeX, gazeY: (es.gazeY || 0) * (1 - w) + out.gazeY,
        blink: clamp(Math.max((es.blink || 0) * (1 - w), out.blink * w), 0, 1),
        nod: clamp((is.nod || 0) + out.nod, -1, 1)
      };
    }
    return { step, state() { return Object.assign({}, out); }, mix };
  }
  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Listening = api;
})(typeof window !== 'undefined' ? window : globalThis);
