/* gaze-think.js - "thinking" glances for tina-live-stage. Companion to eyes.js (same conventions:
 * seeded mulberry32, dt in SECONDS (>1 treated as ms), +x right, +y down, degrees, step() returns api, state()).
 * Usage: const g = Gaze.create({seed:1});
 *        g.step(dt,{speaking,sentenceStart,sentenceEnd});   // sentenceStart/End are one-frame pulses
 *        const s = g.state();  // {gazeX,gazeY,away(0..1),awayTime}  -> ADD to Eyes state().gazeX/gazeY
 *        Gaze.combine(eyesState, s) -> {gazeX,gazeY} (sum, clamped to +-maxDeg)
 * Glance: ease out (0.18-0.24s), hold, ease back to camera (0.28s). Whole excursion hard-capped at 1.1s (<1.2s).
 * A sentenceEnd (point landing) or speech stopping forces return to camera first (0.25s ease from current).
 */
(function (root) {
  "use strict";
  function mulberry32(a) { a >>>= 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const MAX_AWAY = 1.1, BACK = 0.28, FORCED_BACK = 0.25, COOLDOWN = 1.4;

  function create(opts) {
    opts = opts || {};
    const rnd = mulberry32(opts.seed == null ? 777 : opts.seed);
    const P = Object.assign({ chance: 0.65, ampX: 9, ampY: 6, maxDeg: 18 }, opts);
    // phase: idle | out | hold | back
    const S = { phase: "idle", t: 0, a: 0, a0: 0, dir: -1, tx: 0, ty: 0, outDur: 0.2, holdDur: 0.4, backDur: BACK, elapsed: 0, cool: 0, awayTime: 0 };
    const stats = { glances: [], forced: 0, count: 0 };
    function startBack(forced) {
      if (S.phase === "back" || S.phase === "idle") return;
      S.phase = "back"; S.t = 0; S.a0 = S.a; S.backDur = forced ? FORCED_BACK : BACK; if (forced) stats.forced++;
    }
    function startGlance() {
      S.dir = rnd() < 0.5 ? -1 : 1;                     // up-left (-x) or up-right (+x)
      S.tx = S.dir * (P.ampX * (0.6 + 0.4 * rnd()));
      S.ty = -(P.ampY * (0.6 + 0.4 * rnd()));           // up = negative y
      S.outDur = 0.18 + 0.06 * rnd();
      S.backDur = BACK;
      S.holdDur = Math.min(0.3 + 0.35 * rnd(), MAX_AWAY - S.outDur - BACK);
      S.phase = "out"; S.t = 0; S.a0 = 0; S.elapsed = 0; S.awayTime = 0; stats.count++;
    }
    function stepOnce(h, o) {
      S.cool = Math.max(0, S.cool - h);
      if (S.phase !== "idle") S.elapsed += h;
      if (o.sentenceStart && o.speaking !== false && S.phase === "idle" && S.cool <= 0 && rnd() < P.chance) startGlance();
      if (o.sentenceEnd || (o.speaking === false && S.phase !== "idle") ) startBack(true);
      if (S.phase !== "idle" && S.elapsed >= MAX_AWAY - S.backDur && S.phase !== "back") startBack(false); // safety cap
      S.t += (S.phase === "idle" ? 0 : h);
      if (S.phase === "out") { S.a = smooth(S.t / S.outDur); if (S.t >= S.outDur) { S.phase = "hold"; S.t = 0; S.a = 1; } }
      else if (S.phase === "hold") { S.a = 1; if (S.t >= S.holdDur) startBack(false); }
      else if (S.phase === "back") {
        S.a = S.a0 * (1 - smooth(S.t / S.backDur));
        if (S.t >= S.backDur) { S.phase = "idle"; S.a = 0; S.cool = COOLDOWN; stats.glances.push(S.elapsed); if (stats.glances.length > 4000) stats.glances.splice(0, 2000); }
      }
      if (S.a > 0.02) S.awayTime = S.elapsed;
    }
    const api = {
      step(dt, o) {
        o = o || {};
        if (!(dt > 0)) return api;
        if (dt > 1) dt /= 1000;
        dt = Math.min(dt, 0.25);
        const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
        for (let i = 0; i < n; i++) stepOnce(h, i === 0 ? o : { speaking: o.speaking }); // pulses fire once per call
        return api;
      },
      state() { return { gazeX: S.tx * S.a, gazeY: S.ty * S.a, away: S.a, awayTime: S.phase === "idle" ? 0 : S.elapsed, phase: S.phase }; },
      stats() { return stats; }
    };
    return api;
  }
  function combine(eyes, g, maxDeg) {
    const m = maxDeg || 18;
    return { gazeX: clamp((eyes.gazeX || 0) + g.gazeX, -m, m), gazeY: clamp((eyes.gazeY || 0) + g.gazeY, -m * 0.7, m * 0.7) };
  }
  const Gaze = { create, combine };
  if (typeof module !== "undefined" && module.exports) module.exports = Gaze;
  root.Gaze = Gaze;
})(typeof window !== "undefined" ? window : globalThis);
