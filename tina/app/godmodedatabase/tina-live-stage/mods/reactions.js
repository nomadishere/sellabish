/* reactions.js - queued, interruptible one-shot reactions for tina-live-stage.
 * Usage: const r = Reactions.create({emotion:"warm"}); r.trigger("laugh",{intensity:0.8});
 *        r.step(dt); const s = r.state();  // {weights:{laugh:..,sigh:..,...}, active:name|null, total:0..1}
 * Names: laugh, sigh, flirty, skeptical, chuckle. dt in SECONDS (>1 = ms). Weights are overlay alphas 0..1.
 * Envelope: ease in 120ms, hold, ease out 200ms (smoothstep). Never stacks: one active reaction + at most one
 * fading-out one (the interrupted one), total weight normalised to <=1. Interrupting continues from the
 * CURRENT value (no pop). Priority: higher interrupts lower; equal/lower waits in queue (max 3, stale after 1.5s);
 * same name ignored while active/queued; per-name cooldown after it ends; global gap between reactions.
 * setEmotion(name|{valence,arousal}) scales amplitude (laugh/chuckle up when happy, down when sad).
 */
(function (root) {
  "use strict";
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const IN = 0.12, OUT = 0.2, GAP = 0.15, QMAX = 3, STALE = 1.5;
  const DEF = {
    laugh:     { priority: 4, hold: 1.1, cooldown: 3.0, amp: 1.0 },
    flirty:    { priority: 3, hold: 1.0, cooldown: 4.0, amp: 0.9 },
    sigh:      { priority: 2, hold: 0.7, cooldown: 3.0, amp: 0.8 },
    skeptical: { priority: 2, hold: 0.9, cooldown: 2.5, amp: 0.85 },
    chuckle:   { priority: 1, hold: 0.5, cooldown: 1.5, amp: 0.7 }
  };
  const EMO = { // amplitude multipliers by emotion
    happy: { laugh: 1.0, chuckle: 1.0, flirty: 1.0, sigh: 0.6, skeptical: 0.7 },
    warm: { laugh: 0.9, chuckle: 1.0, flirty: 1.0, sigh: 0.8, skeptical: 0.8 },
    neutral: { laugh: 0.8, chuckle: 0.9, flirty: 0.8, sigh: 0.9, skeptical: 0.9 },
    sad: { laugh: 0.3, chuckle: 0.4, flirty: 0.3, sigh: 1.0, skeptical: 0.8 },
    angry: { laugh: 0.4, chuckle: 0.4, flirty: 0.3, sigh: 0.9, skeptical: 1.0 }
  };

  function create(opts) {
    opts = opts || {};
    let emotion = opts.emotion || "neutral";
    const defs = {}; for (const k in DEF) defs[k] = Object.assign({}, DEF[k], (opts.defs || {})[k]);
    let now = 0, lastEnd = -99;
    let cur = null;                 // {name,t,amp,hold,value}
    let fade = null;                // {name,a0,t}  interrupted / ending-out layer
    const queue = [], cool = {}, stats = { played: [], dropped: 0, interrupts: 0, queued: 0 };
    const names = Object.keys(defs);
    const emoMul = (n) => { const m = EMO[typeof emotion === "string" ? emotion : "neutral"] || EMO.neutral; return m[n] == null ? 1 : m[n]; };

    function begin(name, intensity) {
      const d = defs[name];
      cur = { name, t: 0, amp: clamp(d.amp * intensity * emoMul(name), 0, 1), hold: d.hold, value: 0 };
      stats.played.push(name);
    }
    function finishCur() { cool[cur.name] = now + defs[cur.name].cooldown; lastEnd = now; cur = null; }
    function interrupt() { // hand the current value to the fade layer, continuing from where it is (no pop)
      if (fade && cur) { /* fold: previous fade is dropped only if smaller; keep the larger, continuous via sum clamp */ }
      fade = { name: cur.name, a0: cur.value, t: 0 }; cool[cur.name] = now + defs[cur.name].cooldown; lastEnd = now; cur = null;
    }
    function trigger(name, o) {
      o = o || {};
      if (!defs[name]) return false;
      if ((cool[name] || 0) > now) { stats.dropped++; return false; }
      if (cur && cur.name === name) { stats.dropped++; return false; }
      if (queue.some((q) => q.name === name)) { stats.dropped++; return false; }
      const intensity = o.intensity == null ? 1 : clamp(o.intensity, 0, 1);
      if (cur) {
        if (defs[name].priority > defs[cur.name].priority) {
          // a second interrupt while one is still fading: let the older fade finish by merging (cap = 1 fade layer)
          if (fade) fade.t = Math.max(fade.t, OUT * 0.999);
          interrupt(); begin(name, intensity); stats.interrupts++; return true;
        }
        if (queue.length >= QMAX) { stats.dropped++; return false; }
        queue.push({ name, intensity, at: now }); stats.queued++; return true;
      }
      if (now - lastEnd < GAP && !fade) { queue.push({ name, intensity, at: now }); stats.queued++; return true; }
      begin(name, intensity); return true;
    }
    function stepOnce(h) {
      now += h;
      if (cur) {
        cur.t += h;
        const t = cur.t;
        if (t < IN) cur.value = cur.amp * smooth(t / IN);
        else if (t < IN + cur.hold) cur.value = cur.amp;
        else if (t < IN + cur.hold + OUT) cur.value = cur.amp * (1 - smooth((t - IN - cur.hold) / OUT));
        else { cur.value = 0; finishCur(); }
      }
      if (fade) { fade.t += h; if (fade.t >= OUT) fade = null; }
      if (!cur && queue.length && (now - lastEnd >= GAP || fade)) {
        while (queue.length && now - queue[0].at > STALE) { queue.shift(); stats.dropped++; }
        // highest priority first, then oldest
        if (queue.length) {
          let bi = 0; for (let i = 1; i < queue.length; i++) if (defs[queue[i].name].priority > defs[queue[bi].name].priority) bi = i;
          const q = queue.splice(bi, 1)[0];
          if ((cool[q.name] || 0) > now) stats.dropped++; else begin(q.name, q.intensity);
        }
      }
    }
    const api = {
      trigger,
      setEmotion(e) { emotion = e || "neutral"; return api; },
      step(dt) {
        if (!(dt > 0)) return api;
        if (dt > 1) dt /= 1000;
        dt = Math.min(dt, 0.25);
        const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
        for (let i = 0; i < n; i++) stepOnce(h);
        return api;
      },
      state() {
        const w = {}; for (const n of names) w[n] = 0;
        if (cur) w[cur.name] += cur.value;
        if (fade) w[fade.name] += fade.a0 * (1 - smooth(fade.t / OUT));
        let sum = 0; for (const n of names) sum += w[n];
        if (sum > 1) for (const n of names) w[n] /= sum; // never exceed 1 total: smooth crossfade
        return { weights: w, active: cur ? cur.name : null, fading: fade ? fade.name : null, total: Math.min(sum, 1), queued: queue.map((q) => q.name) };
      },
      stats() { return stats; }
    };
    return api;
  }
  const Reactions = { create, DEFAULTS: DEF };
  if (typeof module !== "undefined" && module.exports) module.exports = Reactions;
  root.Reactions = Reactions;
})(typeof window !== "undefined" ? window : globalThis);
