"use strict";
const assert = require("assert");
const Eyes = require("./eyes.js");
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

const e = Eyes.create({ seed: 42 });
const dt = 1 / 60; let maxBlink = 0, minGap = Infinity;
for (let i = 0; i < 200 * 60; i++) {
  e.step(dt, { speaking: (i / 60) % 10 < 4, emotionIntensity: 0.4 });
  const s = e.state();
  for (const k of ["blink", "gazeX", "gazeY", "headNudgeX", "headNudgeY"]) assert(Number.isFinite(s[k]), "NaN in " + k);
  assert(s.blink >= 0 && s.blink <= 1, "blink out of range");
  maxBlink = Math.max(maxBlink, s.blink);
}
const st = e.stats();
minGap = Math.min(...st.blinks);
const mi = mean(st.blinks);
console.log("blinks", st.blinks.length + 1, "mean interval", mi.toFixed(2), "min gap", minGap.toFixed(2), "extra", st.extraBlinks);
assert(mi > 2.5 && mi < 5, "mean blink interval " + mi);
assert(minGap >= 1.2 - 1e-6, "burst below 1.2s: " + minGap);
assert(maxBlink <= 1 && maxBlink > 0.9, "max blink " + maxBlink);

const sac = st.saccades, amps = sac.map((s) => s.amp);
console.log("saccades", sac.length, "mean amp", mean(amps).toFixed(2), "rate/s", (sac.length / 200).toFixed(2), "micro/s", (st.micro / 200).toFixed(2), "head shares", st.headShares.length);
assert(sac.length > 100 && sac.length < 800, "saccade count");
assert(mean(amps) > 3 && mean(amps) < 12, "mean amplitude");
assert(Math.max(...amps) <= 40, "amp bound");
for (const s of sac) assert(Math.abs(s.dur - (25 + 2.4 * s.amp)) < 1e-6, "duration law");
assert(st.micro / 200 > 1.4 && st.micro / 200 < 2.6, "micro rate");
assert(st.headShares.length > 0 && st.headShares.every((x) => x >= 0.3 && x <= 0.5), "head share 30-50%");

// determinism
const a = Eyes.create({ seed: 7 }), b = Eyes.create({ seed: 7 });
for (let i = 0; i < 600; i++) { a.step(dt); b.step(dt); }
assert.deepStrictEqual(a.state(), b.state());

// ms dt tolerated
const c = Eyes.create({ seed: 3 }); for (let i = 0; i < 100; i++) c.step(16.7); assert(Number.isFinite(c.state().gazeX));

// drawFinish with mock ctx: clipped to band, no throw, strength 0 draws nothing
function mock() { const calls = []; const p = new Proxy({}, { get(_, k) { if (k === "calls") return calls; if (k === "createRadialGradient") return () => ({ addColorStop() {} }); return (...a) => { calls.push(k); }; }, set(_, k, v) { calls.push("set:" + k); return true; } }); return p; }
const m = mock(); e.drawFinish(m, { x: 235, y: 372, w: 420, h: 110 }, 0.7);
assert(m.calls.includes("clip") && m.calls.indexOf("clip") < m.calls.indexOf("fill") && m.calls.includes("save") && m.calls.includes("restore"));
const z = mock(); e.drawFinish(z, { x: 235, y: 372, w: 420, h: 110 }, 0); assert.strictEqual(z.calls.length, 0);
console.log("ALL OK");
