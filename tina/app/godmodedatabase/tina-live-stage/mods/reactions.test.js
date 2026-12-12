"use strict";
const assert = require("assert");
const R = require("./reactions.js");
const dt = 1 / 60;
function run(r, frames, hook) {
  let prev = null, maxD = 0, maxTotal = 0, nActive = 0;
  const trace = [];
  for (let i = 0; i < frames; i++) {
    if (hook) hook(i, r);
    r.step(dt); const s = r.state();
    for (const k in s.weights) assert(Number.isFinite(s.weights[k]) && s.weights[k] >= 0 && s.weights[k] <= 1.0000001, "range " + k);
    maxTotal = Math.max(maxTotal, s.total);
    if (prev) for (const k in s.weights) maxD = Math.max(maxD, Math.abs(s.weights[k] - prev[k]));
    prev = Object.assign({}, s.weights); trace.push(s);
    const nz = Object.keys(s.weights).filter((k) => s.weights[k] > 1e-6).length; nActive = Math.max(nActive, nz);
  }
  return { maxD, maxTotal, nActive, trace };
}
// 1. single reaction envelope: ease-in 120ms, ease-out 200ms, max slope bound
{
  const r = R.create({ emotion: "happy" }); r.trigger("laugh");
  const o = run(r, 180);
  const w = o.trace.map((s) => s.weights.laugh);
  assert(Math.abs(w[3] - 0.5) < 0.12, "half at ~60ms: " + w[3]);
  const peak = Math.max(...w); assert(peak > 0.95);
  assert(w[w.length - 1] === 0, "returns to zero");
  // smoothstep slope: 1.5*amp/0.12/60 = 0.208/frame max
  console.log("single: peak", peak.toFixed(2), "max frame delta", o.maxD.toFixed(3)); assert(o.maxD <= 0.21 + 1e-9);
}
// 2. interruption mid ease-in, mid hold, mid ease-out: no pops, never >1 total, never >2 non-zero layers
{
  for (const at of [3, 40, 85, 100]) {   // frames into laugh... interrupt a low-priority chuckle/sigh by higher
    const r = R.create({ emotion: "happy" }); r.trigger("chuckle");
    const o = run(r, 160, (i, rr) => { if (i === at) assert(rr.trigger("laugh"), "interrupt accepted"); });
    console.log("interrupt chuckle->laugh at frame", at, "max delta", o.maxD.toFixed(3), "max total", o.maxTotal.toFixed(3), "layers", o.nActive);
    assert(o.maxD <= 0.21 + 1e-9, "pop at interrupt " + o.maxD); assert(o.maxTotal <= 1 + 1e-9); assert(o.nActive <= 2, "stacked: " + o.nActive);
  }
}
// 3. priority rules: lower waits, same name ignored, equal waits
{
  const r = R.create({ emotion: "happy" });
  assert(r.trigger("flirty")); assert(!r.trigger("flirty"), "same name ignored");
  assert(r.trigger("chuckle") && r.state().queued.includes("chuckle"), "lower queued");
  assert(r.trigger("skeptical") && r.state().queued.includes("skeptical"));
  assert(r.state().active === "flirty", "not interrupted by lower");
  const o = run(r, 60 * 6);
  assert(r.stats().played.join() === "flirty,skeptical", "priority order, stale chuckle dropped: " + r.stats().played);
  assert(o.nActive <= 2 && o.maxD <= 0.21 + 1e-9 && o.maxTotal <= 1 + 1e-9, "queue run clean " + o.maxD);
  console.log("queue order", r.stats().played.join(">"), "maxD", o.maxD.toFixed(3));
}
// 4. cooldown + stale queue + rapid-fire spam (random torture)
{
  const r = R.create({ emotion: "warm" }); r.trigger("sigh"); run(r, 120);
  assert(!r.trigger("sigh"), "cooldown blocks immediate repeat");
  run(r, 60 * 4); assert(r.trigger("sigh"), "after cooldown ok");
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const names = ["laugh", "sigh", "flirty", "skeptical", "chuckle"];
  const r2 = R.create({ emotion: "happy" });
  const o = run(r2, 60 * 120, (i, rr) => { if (rnd() < 0.05) rr.trigger(names[Math.floor(rnd() * 5)], { intensity: 0.5 + 0.5 * rnd() }); if (i % 600 === 0) rr.setEmotion(["happy", "sad", "warm", "angry"][Math.floor(rnd() * 4)]); });
  console.log("torture 120s: played", r2.stats().played.length, "interrupts", r2.stats().interrupts, "dropped", r2.stats().dropped, "maxD", o.maxD.toFixed(3), "maxTotal", o.maxTotal.toFixed(3), "layers", o.nActive);
  assert(o.maxD <= 0.21 + 1e-9, "torture pop " + o.maxD); assert(o.maxTotal <= 1 + 1e-9); assert(o.nActive <= 2);
  assert(r2.stats().interrupts > 0);
}
// 5. emotion scaling + ms dt
{
  const a = R.create({ emotion: "sad" }), b = R.create({ emotion: "happy" }); a.trigger("laugh"); b.trigger("laugh");
  a.step(300); b.step(300); assert(a.state().weights.laugh < b.state().weights.laugh * 0.5);
}
console.log("reactions OK");
