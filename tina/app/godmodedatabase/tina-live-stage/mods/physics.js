/* Tina Live Stage physics: critically damped springs, verlet hair chains, soft-tissue springs.
   No DOM, no dependencies. ES5-safe. API:
   Physics.create({fps}) -> {step(dt,{headTargetX,headTargetY,headTargetRot,env}), hairOffsets(side), head(), tissue(), spring, gaze(), reset()}
   dt in seconds (clamped to 8..60 ms by the caller's frame time, substepped internally at ~4 ms). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Physics = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var LN2 = 0.6931471805599453;
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function sstep(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  // Daniel Holden critically damped spring, halflife-parameterised. Exact (unconditionally stable).
  // Returns [x, v]; out param reused to avoid garbage when given.
  function spring(x, v, goal, halflife, dt, out) {
    var d = (4 * LN2) / (halflife + 1e-5), y = d * 0.5;
    var j0 = x - goal, j1 = v + j0 * y, eydt = Math.exp(-y * dt);
    var nx = eydt * (j0 + j1 * dt) + goal, nv = eydt * (v - j1 * y * dt);
    if (out) { out[0] = nx; out[1] = nv; return out; }
    return [nx, nv];
  }

  var STRIP_Y0 = 200, STRIP_Y1 = 920, STRIP_S = 6;
  var NSTRIP = Math.floor((STRIP_Y1 - STRIP_Y0) / STRIP_S) + 1; // 121
  var NN = 8;                 // chain nodes per hair side
  var SUB = 0.004;            // fixed substep (s)
  var DT_MIN = 0.008, DT_MAX = 0.060;
  var P = {                   // chosen parameters
    headHalflife: 0.16, rotHalflife: 0.22, gazeHalflife: 0.12,
    hairStiff: 95, hairNeighbor: 260, hairDamp: 0.985, hairGravity: 0.9, // px/s^2 outward bias at tip
    hairCouple: 1.0, rotArm: 320, maxAcc: 4000, maxDisp: 26,
    flyAmp: 0.35, flyRate: 0.35
  };

  function Chain(side) {
    this.side = side; this.u = new Float32Array(NN); this.p = new Float32Array(NN);
    for (var i = 0; i < NN; i++) { this.u[i] = 0; this.p[i] = 0; }
    this.ph = side ? 2.1 : 0.4;
  }

  function create(opts) {
    opts = opts || {};
    var fps = opts.fps || 60;
    var sp = [0, 0];
    var s = { x: 0, y: 0, vx: 0, vy: 0, r: 0, vr: 0, gx: 0, gy: 0, gvx: 0, gvy: 0, t: 0 };
    var chains = [new Chain(0), new Chain(1)];
    var out = [new Float32Array(NSTRIP), new Float32Array(NSTRIP)];
    var tis = { cheek: 0, jowl: 0, lip: 0, cv: 0, jv: 0, lv: 0 };
    var headOut = { x: 0, y: 0, rot: 0 }, tisOut = { cheek: 0, jowl: 0, lip: 0 };
    var envS = 0;

    function chainStep(c, h, accX, env) {
      var u = c.u, p = c.p, g = (c.side ? 1 : -1) * P.hairGravity;
      var fly = P.flyAmp * (0.4 + env);
      for (var i = 0; i < NN; i++) {
        var f = (i + 1) / NN;                 // 0 at scalp, 1 at tip
        var prev = i ? u[i - 1] : 0, next = i < NN - 1 ? u[i + 1] : u[i];
        var stiff = P.hairStiff * (1.15 - 0.85 * f);   // tips are looser
        // head-frame pendulum: inertial force -a, restoring spring, neighbor coupling, gravity bias, flyaway
        var drift = Math.sin(s.t * P.flyRate * 6.283 + c.ph + i * 0.9) * fly * f * 14
                  + Math.sin(s.t * P.flyRate * 2.3 * 6.283 + c.ph * 1.7 + i * 0.5) * fly * f * 6;
        var a = -P.hairCouple * accX * f - stiff * u[i] + P.hairNeighbor * (prev + next - 2 * u[i]) + g * f + drift * 0.6;
        var v = (u[i] - p[i]) * P.hairDamp;   // verlet velocity with damping
        var nu = u[i] + v + a * h * h;
        nu = clamp(nu, -P.maxDisp, P.maxDisp);
        p[i] = u[i]; u[i] = nu;
      }
    }

    function tissueStep(h, acc, env) {
      // underdamped springs: w (rad/s), zeta, gain (px per px/s^2 of head acceleration)
      var drive = clamp(acc, -P.maxAcc, P.maxAcc);
      var a1 = -15 * 15 * tis.cheek - 2 * 0.30 * 15 * tis.cv - 0.012 * drive;
      var a2 = -9 * 9 * tis.jowl - 2 * 0.22 * 9 * tis.jv - 0.020 * drive;
      var a3 = -20 * 20 * tis.lip - 2 * 0.40 * 20 * tis.lv - 0.006 * drive + 0;
      tis.cv += a1 * h; tis.cheek += tis.cv * h;
      tis.jv += a2 * h; tis.jowl += tis.jv * h;
      tis.lv += a3 * h; tis.lip += tis.lv * h;
      tis.cheek = clamp(tis.cheek, -6, 6); tis.jowl = clamp(tis.jowl, -9, 9); tis.lip = clamp(tis.lip, -4, 4);
    }

    function step(dt, inp) {
      inp = inp || {};
      dt = clamp(+dt || 1 / fps, DT_MIN, DT_MAX);
      var env = clamp(+inp.env || 0, 0, 1);
      envS += (env - envS) * Math.min(1, dt * 3);
      var tx = +inp.headTargetX || 0, ty = +inp.headTargetY || 0, tr = +inp.headTargetRot || 0;
      var n = Math.max(1, Math.ceil(dt / SUB)), h = dt / n;
      for (var k = 0; k < n; k++) {
        var ovx = s.vx, ovy = s.vy, ovr = s.vr;
        spring(s.x, s.vx, tx, P.headHalflife, h, sp); s.x = sp[0]; s.vx = sp[1];
        spring(s.y, s.vy, ty, P.headHalflife, h, sp); s.y = sp[0]; s.vy = sp[1];
        spring(s.r, s.vr, tr, P.rotHalflife, h, sp); s.r = sp[0]; s.vr = sp[1];
        var ax = (s.vx - ovx) / h, ay = (s.vy - ovy) / h, ar = (s.vr - ovr) / h;
        var accX = clamp(ax + ar * P.rotArm, -P.maxAcc, P.maxAcc);
        var accY = clamp(ay, -P.maxAcc, P.maxAcc);
        s.t += h;
        chainStep(chains[0], h, accX, envS); chainStep(chains[1], h, accX, envS);
        tissueStep(h, accY + 0.35 * accX, envS);
      }
      // per-strip x displacement: interpolate chain nodes along strip y, scale by distance from scalp
      for (var side = 0; side < 2; side++) {
        var u = chains[side].u, o = out[side];
        for (var i = 0; i < NSTRIP; i++) {
          var y = STRIP_Y0 + i * STRIP_S, kk = sstep((y - 230) / 720);
          var f = clamp((y - STRIP_Y0) / (STRIP_Y1 - STRIP_Y0), 0, 1) * (NN - 1), i0 = Math.floor(f), i1 = Math.min(NN - 1, i0 + 1), fr = f - i0;
          var d = u[i0] * (1 - fr) + u[i1] * fr;
          o[i] = d * (0.15 + 0.85 * kk);
        }
      }
    }

    return {
      step: step,
      hairOffsets: function (side) { return out[side ? 1 : 0]; },
      head: function () { headOut.x = s.x; headOut.y = s.y; headOut.rot = s.r; return headOut; },
      tissue: function () { tisOut.cheek = tis.cheek; tisOut.jowl = tis.jowl; tisOut.lip = tis.lip; return tisOut; },
      // gaze spring helper: call with goal, returns {x,y}
      gaze: function (gx, gy, dt) {
        dt = clamp(dt, DT_MIN, DT_MAX);
        spring(s.gx, s.gvx, gx, P.gazeHalflife, dt, sp); s.gx = sp[0]; s.gvx = sp[1];
        spring(s.gy, s.gvy, gy, P.gazeHalflife, dt, sp); s.gy = sp[0]; s.gvy = sp[1];
        return { x: s.gx, y: s.gy };
      },
      reset: function () { for (var k in s) s[k] = 0; for (var c = 0; c < 2; c++) for (var i = 0; i < NN; i++) { chains[c].u[i] = 0; chains[c].p[i] = 0; } tis.cheek = tis.jowl = tis.lip = tis.cv = tis.jv = tis.lv = 0; },
      strips: NSTRIP, stripY0: STRIP_Y0, stripStep: STRIP_S
    };
  }
  return { create: create, spring: spring, params: P, NSTRIP: NSTRIP, STRIP_Y0: STRIP_Y0, STRIP_S: STRIP_S };
});
