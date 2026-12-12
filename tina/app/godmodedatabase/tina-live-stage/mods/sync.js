// sync.js - hardened lip-sync auto check. Pure JS, no DOM. Works in browser (window.TinaSync) and node.
(function (root) {
  const FPS = 25, MAXLAG = 10;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const CFG = {
    minFrames: 40,        // need this many frames in the line
    minActive: 25,        // frames where she is actually speaking
    silenceRms: 0.01,     // env below this (0..1) counts as silent
    minOverlap: 25,       // overlap frames per lag
    minPeak: 0.5,         // peak correlation needed
    minMargin: 0.08,      // peak must beat best non-neighbour lag by this
    satFrac: 0.35,        // >35% of mouth frames pinned at the same max = saturated
    hiConf: 0.55,         // confidence needed to count as a "good line"
    needLines: 2,         // good same-sign lines before any correction
    maxSpread: 3,         // those lines must agree within 3 frames
    maxStepFrames: 3,     // one correction moves at most 3 frames (120 ms)
    maxOffSec: 0.25,      // total |vOff| cap (old code allowed 0.4)
    decay: 0.85,          // per line without confirmation, vOff shrinks toward 0
    deadFrames: 1         // |lag| < 2 frames (80 ms) = leave alone
  };
  function mean(a) { let s = 0; for (const v of a) s += v; return a.length ? s / a.length : 0; }
  function pct(a, p) { const b = Array.from(a).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * (b.length - 1)))] : 0; }
  function smooth(a, k) { const o = new Array(a.length); for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let j = Math.max(0, i - k); j <= Math.min(a.length - 1, i + k); j++) { s += a[j]; n++; } o[i] = s / n; } return o; }
  function corr(a, b) {
    const n = a.length; let ma = mean(a), mb = mean(b), sa = 0, sb = 0, sab = 0;
    for (let i = 0; i < n; i++) { const x = a[i] - ma, y = b[i] - mb; sa += x * x; sb += y * y; sab += x * y; }
    return sa > 1e-12 && sb > 1e-12 ? sab / Math.sqrt(sa * sb) : 0;
  }
  // Measure one line. env = per-frame RMS 0..1, open = per-frame mouth openness (any scale).
  // returns {L, conf, peak, margin, reason}; L is null when not judgeable.
  function measure(env, open, cfg) {
    cfg = Object.assign({}, CFG, cfg || {});
    const n = Math.min(env.length, open.length);
    if (n < cfg.minFrames) return { L: null, conf: 0, reason: "short" };
    env = Array.from(env.slice(0, n)); open = Array.from(open.slice(0, n));
    const active = env.map(v => v > cfg.silenceRms);
    const nAct = active.filter(Boolean).length;
    if (nAct < cfg.minActive) return { L: null, conf: 0, reason: "silent" };
    // saturation: mouth pinned at its max for many frames carries no timing
    const hi = pct(open, 0.98), lo = pct(open, 0.02), span = hi - lo;
    if (span < 1e-6) return { L: null, conf: 0, reason: "flat-mouth" };
    const pinned = open.filter(v => v >= hi - 0.02 * span).length / n;
    if (pinned > cfg.satFrac) return { L: null, conf: 0, reason: "saturated" };
    // robust clip (kills single-frame spikes), then high-pass so slow drift can't correlate
    const oc = open.map(v => clamp(v, lo, hi)), ec = env.map(v => Math.min(v, pct(env, 0.98) || v));
    const hp = a => { const s = smooth(a, 6); return a.map((v, i) => v - s[i]); };
    const o = hp(smooth(oc, 1)), e = hp(smooth(ec, 1));
    // only score frames near speech (silent stretches are noise-vs-noise)
    const w = active.map((a, i) => a || (i > 0 && active[i - 1]) || (i < n - 1 && active[i + 1]));
    const cs = {};
    for (let L = -MAXLAG; L <= MAXLAG; L++) {
      const xs = [], ys = [];
      for (let i = 0; i < n; i++) { const j = i + L; if (j >= 0 && j < n && w[i] && w[j]) { xs.push(o[i]); ys.push(e[j]); } }
      if (xs.length >= cfg.minOverlap) cs[L] = corr(xs, ys);
    }
    const Ls = Object.keys(cs).map(Number);
    if (Ls.length < 5) return { L: null, conf: 0, reason: "overlap" };
    let best = Ls[0]; for (const L of Ls) if (cs[L] > cs[best]) best = L;
    let second = -1; for (const L of Ls) if (Math.abs(L - best) > 2 && cs[L] > second) second = cs[L];
    const peak = cs[best], margin = peak - Math.max(second, 0);
    // edge-of-range peaks are suspicious (true lag may be outside +/-10)
    const edge = Math.abs(best) === MAXLAG;
    const conf = clamp(Math.min(peak, 1) * clamp(margin / 0.25, 0, 1) * (edge ? 0.5 : 1) * clamp(nAct / 60, 0.5, 1), 0, 1);
    const ok = peak >= cfg.minPeak && margin >= cfg.minMargin && !edge;
    return { L: best, conf: ok ? conf : Math.min(conf, 0.3), peak, margin, reason: ok ? "ok" : (edge ? "edge" : peak < cfg.minPeak ? "weak" : "ambiguous") };
  }
  // Tracker: decides when a correction is allowed. vOff is seconds, + = delay video.
  function Tracker(vOff0, cfg) {
    this.cfg = Object.assign({}, CFG, cfg || {});
    this.vOff = clamp(+vOff0 || 0, -this.cfg.maxOffSec, this.cfg.maxOffSec);
    this.hist = []; // recent good lines {L,conf}
  }
  // NOTE: L is measured on raw packet order (vOff is not applied there), so L is the
  // ABSOLUTE lag. Target vOff = L/FPS, not vOff + L/FPS (old code compounded each line).
  Tracker.prototype.update = function (m) {
    const c = this.cfg; let action = "none", why = m.reason;
    const good = m.L != null && m.conf >= c.hiConf;
    if (good) { this.hist.push({ L: m.L, conf: m.conf }); if (this.hist.length > 4) this.hist.shift(); }
    else if (m.L != null && m.conf >= 0.3 || m.reason === "ok") { /* weak line: ignored, neither confirms nor clears */ }
    let confirmed = false, target = null;
    if (good) {
      const sg = Math.sign(m.L);
      // cluster = good same-sign lines within maxSpread frames of THIS line (one outlier can't poison the group)
      const same = this.hist.filter(h => Math.sign(h.L) === sg && Math.abs(h.L - m.L) <= c.maxSpread);
      if (sg === 0 || Math.abs(m.L) <= c.deadFrames) {
        confirmed = true; target = m.L / FPS; why = "in-sync";   // confident "in sync": pull toward absolute lag ~0
      } else if (Math.abs(m.L / FPS - this.vOff) <= 1 / FPS) {
        confirmed = true; target = this.vOff; why = "matches vOff";  // already corrected, keep it alive
      } else if (same.length >= c.needLines) {
        const s = same.map(h => h.L).sort((a, b) => a - b); confirmed = true; target = s[Math.floor(s.length / 2)] / FPS; why = "agree x" + same.length;
      } else why = this.hist.length > same.length ? "lines disagree" : "need 2nd line";
    }
    const before = this.vOff;
    if (confirmed) {
      const step = clamp(target - this.vOff, -c.maxStepFrames / FPS, c.maxStepFrames / FPS);
      this.vOff = clamp(this.vOff + step, -c.maxOffSec, c.maxOffSec); action = Math.abs(this.vOff - before) > 1e-9 ? "corrected" : "held";
    } else { this.vOff *= c.decay; if (Math.abs(this.vOff) < 0.004) this.vOff = 0; if (Math.abs(this.vOff - before) > 1e-9) action = "decayed"; }
    return { action, why, vOff: this.vOff, before };
  };
  const API = { FPS, CFG, measure, Tracker, corr };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else root.TinaSync = API;
})(typeof window !== "undefined" ? window : globalThis);
