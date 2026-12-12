"use strict";
const assert = require("assert");
const Gaze = require("./gaze-think.js"), Eyes = require("./eyes.js");
const g = Gaze.create({ seed: 5 }), e = Eyes.create({ seed: 5 });
const dt = 1 / 60; let prev = { x: 0, y: 0 }, maxD = 0, awayRun = 0, maxRun = 0, ups = 0, left = 0, right = 0, starts = 0, endLand = 0;
let wasAway = false, peak = 0;
for (let i = 0; i < 300 * 60; i++) {
  const tt = i / 60, ph = tt % 4;                       // 4 s sentences: start at 0, end at 3.2
  const sS = Math.abs(ph - 0) < dt / 2, sE = Math.abs(ph - 3.2) < dt / 2;
  if (sS) starts++;
  g.step(dt, { speaking: ph < 3.2, sentenceStart: sS, sentenceEnd: sE });
  e.step(dt, { speaking: ph < 3.2 });
  const s = g.state(), c = Gaze.combine(e.state(), s);
  assert(Number.isFinite(c.gazeX) && Number.isFinite(c.gazeY));
  maxD = Math.max(maxD, Math.hypot(s.gazeX - prev.x, s.gazeY - prev.y)); prev = { x: s.gazeX, y: s.gazeY };
  const away = Math.hypot(s.gazeX, s.gazeY) > 0.5;
  if (away) { awayRun += dt; maxRun = Math.max(maxRun, awayRun); if (s.gazeY < 0) ups++; if (s.gazeX < 0) left++; else right++; peak = Math.max(peak, s.away); }
  else awayRun = 0;
  if (sE) assert(s.phase === "idle" || s.phase === "back", "landing point while still away (phase " + s.phase + ")");
  if (ph > 3.2 + 0.26 && ph < 3.95) assert(!away, "not back on camera after sentence end at " + tt);
}
const st = g.stats();
console.log("sentences", starts, "glances", st.count, "forced returns", st.forced, "max away run", maxRun.toFixed(3) + "s", "max per-frame delta", maxD.toFixed(3) + "deg", "peak", peak.toFixed(2));
assert(st.count > starts * 0.4 && st.count < starts, "glance rate");
assert(maxRun <= 1.2, "away > 1.2s: " + maxRun);
assert(Math.max(...st.glances) <= 1.2, "glance elapsed > 1.2s");
assert(ups > 0 && left > 0 && right > 0, "needs up-left and up-right");
// smoothstep peak slope = 1.5*amp/outDur: <= 1.5*11/0.18/60 = 1.53 deg/frame; a pop would be a full-amp jump (>6)
assert(maxD < 1.6, "pop: per-frame delta " + maxD);
// no glance without sentence start / when not speaking
const g2 = Gaze.create({ seed: 1 }); for (let i = 0; i < 600; i++) g2.step(dt, { speaking: true }); assert(g2.stats().count === 0);
const g3 = Gaze.create({ seed: 1, chance: 1 }); g3.step(dt, { speaking: false, sentenceStart: true }); assert(g3.stats().count === 0);
// ms dt + determinism
const a = Gaze.create({ seed: 9, chance: 1 }), b = Gaze.create({ seed: 9, chance: 1 });
a.step(16, { speaking: true, sentenceStart: true }); b.step(0.016, { speaking: true, sentenceStart: true });
assert.deepStrictEqual(a.state(), b.state());
// forced early return: sentenceEnd 0.3s into a glance must be back on camera within 0.25s+1 frame, no jump
const f = Gaze.create({ seed: 3, chance: 1 }); f.step(dt, { speaking: true, sentenceStart: true });
let p0 = 0, mf = 0; for (let i = 0; i < 18; i++) f.step(dt, { speaking: true }); const mid = f.state().away; assert(mid > 0.5);
let back = -1; for (let i = 0; i < 40; i++) { f.step(dt, { speaking: true, sentenceEnd: i === 0 }); const a2 = f.state().away; mf = Math.max(mf, Math.abs(a2 - (i ? p0 : mid))); p0 = a2; if (back < 0 && a2 < 0.01) back = i; }
console.log("forced return frames", back, "max away delta/frame", mf.toFixed(3));
assert(back >= 0 && back <= 16 && f.stats().forced === 1 && mf < 0.2);
console.log("gaze-think OK");
