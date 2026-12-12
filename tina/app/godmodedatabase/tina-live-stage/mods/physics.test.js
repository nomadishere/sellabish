"use strict";
var assert = require("assert"), Physics = require("./physics.js");
var n = 0; function ok(name, f) { f(); n++; console.log("PASS " + name); }
function finite(a) { for (var i = 0; i < a.length; i++) if (!isFinite(a[i])) return false; return true; }
function maxAbs(a) { var m = 0; for (var i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i])); return m; }

ok("strip count is 121 (y 200..920 step 6)", function () {
  var p = Physics.create({ fps: 60 }); assert.strictEqual(p.hairOffsets(0).length, 121); assert.strictEqual(p.hairOffsets(1).length, 121);
});
ok("stable for dt 8..60ms with random targets, no NaN, bounded", function () {
  [8, 16, 33, 60, 200, 0.5].forEach(function (ms) {
    var p = Physics.create({ fps: 60 }), seed = 7;
    for (var i = 0; i < 4000; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      var r = seed / 0x7fffffff;
      p.step(ms / 1000, { headTargetX: (r - 0.5) * 80, headTargetY: (r - 0.5) * 30, headTargetRot: (r - 0.5) * 0.1, env: r });
      var h = p.head(), t = p.tissue();
      assert(isFinite(h.x + h.y + h.rot + t.cheek + t.jowl + t.lip));
      assert(finite(p.hairOffsets(0)) && finite(p.hairOffsets(1)));
      assert(maxAbs(p.hairOffsets(0)) <= 27 && maxAbs(p.hairOffsets(1)) <= 27);
      assert(Math.abs(t.cheek) <= 6 && Math.abs(t.jowl) <= 9 && Math.abs(t.lip) <= 4);
    }
  });
});
ok("head nudge: hair lags, then settles", function () {
  var p = Physics.create({ fps: 60 }), dt = 1 / 60, i;
  for (i = 0; i < 300; i++) p.step(dt, {});
  var rest = maxAbs(p.hairOffsets(0));
  var peak = 0, peakT = 0, tipPeakFrame = 0, headReach = -1;
  for (i = 0; i < 40; i++) {
    p.step(dt, { headTargetX: 30 });
    var m = maxAbs(p.hairOffsets(0)); if (m > peak) { peak = m; peakT = i; }
    if (headReach < 0 && p.head().x > 27) headReach = i;
  }
  assert(peak > rest + 1.0, "hair should deflect: " + peak + " vs rest " + rest);
  for (i = 0; i < 600; i++) p.step(dt, { headTargetX: 30 });
  var settled = maxAbs(p.hairOffsets(0));
  console.log("   rest=" + rest.toFixed(2) + " peak=" + peak.toFixed(2) + "@" + peakT + " settled=" + settled.toFixed(2) + " headReach=" + headReach);
  assert(settled < peak * 0.35, "hair settles");
  assert(Math.abs(p.head().x - 30) < 0.05);
  var t = p.tissue(); assert(Math.abs(t.cheek) < 0.05 && Math.abs(t.jowl) < 0.05 && Math.abs(t.lip) < 0.05);
});
ok("hair lags head (deflection opposes motion, peaks after motion starts)", function () {
  var p = Physics.create({ fps: 60 }); p.step(1 / 60, {}); var sgn = 0, first = -1;
  for (var i = 0; i < 20; i++) { p.step(1 / 60, { headTargetX: 40 }); var o = p.hairOffsets(1); var tip = o[o.length - 1]; if (first < 0 && Math.abs(tip) > 0.3) { first = i; sgn = tip; } }
  assert(first >= 0 && sgn < 0, "tip lags opposite to head motion (got " + sgn + ")");
});
ok("critically damped spring: no overshoot, converges", function () {
  [[0, 0], [0, 50], [0, -300]].forEach(function (c) {
    var x = c[0], v = c[1], goal = 10, maxx = -1e9, minx = 1e9;
    [0.008, 0.016, 0.06].forEach(function (dt) {
      x = c[0]; v = 0; maxx = -1e9;
      for (var i = 0; i < 3000; i++) { var r = Physics.spring(x, v, goal, 0.15, dt); x = r[0]; v = r[1]; maxx = Math.max(maxx, x); }
      assert(maxx <= goal + 1e-6, "overshoot " + maxx); assert(Math.abs(x - goal) < 1e-3);
    });
  });
  // halflife check: from 0 at rest, from rest, error after one halflife is ~0.6 (critical damping)
  var r = Physics.spring(0, 0, 1, 0.2, 0.2); assert(r[0] > 0.3 && r[0] < 0.5, "x after one halflife from rest (0.403 expected) " + r[0]);
  // head spring itself never overshoots a step target
  var p = Physics.create({ fps: 60 }), mx = 0; for (var i = 0; i < 600; i++) { p.step(1 / 60, { headTargetX: 20 }); mx = Math.max(mx, p.head().x); }
  assert(mx <= 20 + 1e-6, "head overshoot " + mx);
});
console.log(n + " tests passed");
