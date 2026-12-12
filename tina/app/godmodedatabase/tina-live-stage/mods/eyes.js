/* eyes.js - standalone eye behaviour + finish helper for tina-live-stage.
 * Usage: const e = Eyes.create({seed:1}); e.step(dt,{speaking,emotionIntensity});
 *        const s = e.state(); e.drawFinish(ctx, {x:235,y:372,w:420,h:110}, 0.6);
 * dt is in SECONDS (values > 1 are treated as milliseconds).
 * state(): blink 0..1 (1 = closed), gazeX/gazeY = eye-in-head angle in degrees (+x right, +y down),
 *          headNudgeX/Y = current head offset in degrees, plus headTargetX/Y, shimmer 0..1.
 */
(function (root) {
  "use strict";
  function mulberry32(a) {
    a >>>= 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
  const minJerk = (x) => { x = clamp(x, 0, 1); return x * x * x * (10 - 15 * x + 6 * x * x); };

  const MAX_AMP = 30, MAX_GAZE = 18, AMP_TAU = 6.9;
  const BLINK_MEAN = 3.5, BLINK_SIGMA = 0.45, BLINK_MIN_GAP = 1.2;
  const CLOSE_S = 0.10, OPEN_S = 0.20, SHIMMER_S = 0.30;

  function create(opts) {
    opts = opts || {};
    const rnd = mulberry32(opts.seed == null ? 12345 : opts.seed);
    const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    const keyLight = Object.assign({ x: -0.55, y: -0.65 }, opts.keyLight);
    const pxPerDeg = opts.pxPerDeg || 3;
    // eye centres / radii as fractions of the band
    const layout = Object.assign({ lx: 0.27, rx: 0.73, cy: 0.5, rw: 0.17, rh: 0.30 }, opts.layout);

    // ---- blink ----
    const mu = Math.log(BLINK_MEAN) - BLINK_SIGMA * BLINK_SIGMA / 2;
    const nextInterval = (speaking) => Math.max(BLINK_MIN_GAP, Math.exp(mu + BLINK_SIGMA * gauss()) * (speaking ? 0.92 : 1));
    const B = { wait: nextInterval(false), t: -1, amp: 1, close: CLOSE_S, open: OPEN_S, value: 0, sinceEnd: 99, shimmer: 0 };
    const stats = { blinks: [], saccades: [], micro: 0, lastBlinkStart: null, time: 0, extraBlinks: 0, headShares: [] };
    function startBlink(extra) {
      const partial = rnd() < 0.18;
      B.amp = partial ? 0.35 + 0.35 * rnd() : 1;
      const k = partial ? 0.7 : 1;
      B.close = CLOSE_S * k * (0.9 + 0.2 * rnd()); B.open = OPEN_S * k * (0.9 + 0.2 * rnd());
      B.t = 0; B.sinceEnd = 0;
      if (stats.lastBlinkStart != null) stats.blinks.push(stats.time - stats.lastBlinkStart); if (stats.blinks.length > 4000) stats.blinks.splice(0, 2000);
      stats.lastBlinkStart = stats.time;
      if (extra) stats.extraBlinks++;
    }

    // ---- gaze / saccades ----
    const G = { x: 0, y: 0 };             // world gaze (deg)
    const S = { active: false, t: 0, dur: 0, fx: 0, fy: 0, tx: 0, ty: 0 };
    const H = { x: 0, y: 0, fx: 0, fy: 0, tx: 0, ty: 0, t: 0, dur: 0, delay: 0, active: false, pending: false, idle: 0 };
    let fixLeft = 0.6 + rnd();
    const M = { x: 0, y: 0, rate: 2 };    // micro-saccade offset (deg)
    const microTarget = { x: 0, y: 0 };

    function pickAmp() {
      const u = rnd(), k = 1 - Math.exp(-MAX_AMP / AMP_TAU);
      return Math.max(0.6, -AMP_TAU * Math.log(1 - u * k));
    }
    function pickDir() {
      let ang;
      if (rnd() < 0.6) ang = Math.floor(rnd() * 4) * Math.PI / 2 + gauss() * 0.14;
      else ang = rnd() * Math.PI * 2;
      return ang;
    }
    function startSaccade(emotion, ctxBits) {
      const amp = pickAmp() * (0.8 + 0.4 * clamp(emotion, 0, 1));
      const ang = pickDir();
      let dx = Math.cos(ang) * amp, dy = Math.sin(ang) * amp * 0.7; // vertical range smaller
      // recentering pull keeps gaze bounded
      dx -= G.x * 0.25; dy -= G.y * 0.25;
      let tx = clamp(G.x + dx, -MAX_GAZE, MAX_GAZE), ty = clamp(G.y + dy * 1, -MAX_GAZE * 0.7, MAX_GAZE * 0.7);
      const a = Math.hypot(tx - G.x, ty - G.y);
      if (a < 0.3) return;
      S.active = true; S.t = 0; S.fx = G.x; S.fy = G.y; S.tx = tx; S.ty = ty;
      S.dur = (25 + 2.4 * a) / 1000;
      stats.saccades.push({ amp: a, dur: S.dur * 1000 }); if (stats.saccades.length > 4000) stats.saccades.splice(0, 2000);
      // head coupling for large shifts
      if (a >= 10) {
        const share = 0.3 + 0.2 * rnd();
        stats.headShares.push(share); if (stats.headShares.length > 4000) stats.headShares.splice(0, 2000);
        H.fx = H.x; H.fy = H.y;
        H.tx = H.x + (tx - G.x) * share; H.ty = H.y + (ty - G.y) * share;
        H.delay = 0.05 + 0.05 * rnd();       // eyes lead head by 50-100 ms
        H.dur = 0.22 + 0.012 * a; H.t = -H.delay; H.pending = true; H.active = true; H.idle = 0;
        // extra blink on large gaze shifts
        if (B.t < 0 && B.sinceEnd >= BLINK_MIN_GAP && rnd() < 0.55) { startBlink(true); B.wait = nextInterval(false); }
      }
    }

    function stepOnce(h, o) {
      stats.time += h;
      const speaking = !!o.speaking, emo = o.emotionIntensity == null ? 0.3 : o.emotionIntensity;
      // blink
      if (B.t >= 0) {
        B.t += h;
        const total = B.close + B.open;
        if (B.t < B.close) B.value = B.amp * smooth(B.t / B.close);
        else if (B.t < total) B.value = B.amp * (1 - smooth((B.t - B.close) / B.open));
        else { B.value = 0; B.t = -1; B.sinceEnd = 0; B.shimmer = 1; B.shimmerT = 0; }
      } else {
        B.value = 0; B.sinceEnd += h; B.wait -= h;
        if (B.wait <= 0 && B.sinceEnd >= BLINK_MIN_GAP) { startBlink(false); B.wait = nextInterval(speaking); }
      }
      if (B.t < 0 && B.shimmerT != null) { B.shimmerT += h; B.shimmer = clamp(1 - B.shimmerT / SHIMMER_S, 0, 1); }
      else if (B.t >= 0) B.shimmer = 0;
      // saccades
      if (S.active) {
        S.t += h; const k = smooth(S.t / S.dur);
        G.x = S.fx + (S.tx - S.fx) * k; G.y = S.fy + (S.ty - S.fy) * k;
        if (S.t >= S.dur) { S.active = false; G.x = S.tx; G.y = S.ty; fixLeft = Math.exp(Math.log(speaking ? 1.0 : 1.4) + 0.5 * gauss()); fixLeft = clamp(fixLeft, 0.25, 4); }
      } else { fixLeft -= h; if (fixLeft <= 0) { startSaccade(emo); if (!S.active) fixLeft = 0.3; } }
      // head
      if (H.active) {
        H.t += h;
        if (H.t >= 0) {
          const k = minJerk(H.t / H.dur);
          H.x = H.fx + (H.tx - H.fx) * k; H.y = H.fy + (H.ty - H.fy) * k;
          if (H.t >= H.dur) { H.active = false; H.x = H.tx; H.y = H.ty; H.idle = 0; }
        }
      } else if (Math.abs(H.x) + Math.abs(H.y) > 0.05) { // slow recentre of head (world gaze stays; eyes counter-rotate)
        H.idle += h;
        if (H.idle > 1.2) { const r = 1 - Math.exp(-h / 0.9); H.x -= H.x * r; H.y -= H.y * r; H.tx = H.x; H.ty = H.y; }
      }
      // micro-saccades (~2/s, sub-pixel)
      if (rnd() < M.rate * h) {
        const a = 0.04 + 0.12 * rnd(), th = rnd() * Math.PI * 2;
        microTarget.x = Math.cos(th) * a; microTarget.y = Math.sin(th) * a; stats.micro++;
      }
      const kk = 1 - Math.exp(-h / 0.02); M.x += (microTarget.x - M.x) * kk; M.y += (microTarget.y - M.y) * kk;
      microTarget.x *= Math.exp(-h / 0.15); microTarget.y *= Math.exp(-h / 0.15);
    }

    const api = {
      step(dt, o) {
        o = o || {};
        if (!(dt > 0)) return api;
        if (dt > 1) dt /= 1000;
        dt = Math.min(dt, 0.25);
        const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
        for (let i = 0; i < n; i++) stepOnce(h, o);
        return api;
      },
      state() {
        const ex = G.x - H.x + M.x, ey = G.y - H.y + M.y; // eyes counter-rotate against head
        return { blink: clamp(B.value, 0, 1), gazeX: ex, gazeY: ey, headNudgeX: H.x, headNudgeY: H.y,
                 headTargetX: H.active ? H.tx : H.x, headTargetY: H.active ? H.ty : H.y, shimmer: B.shimmer || 0 };
      },
      stats() { return stats; },
      drawFinish(ctx, band, strength) {
        const s = clamp(strength == null ? 0.6 : strength, 0, 1);
        if (!ctx || s <= 0 || !band) return;
        const st = api.state(), open = 1 - st.blink, shim = st.shimmer;
        ctx.save();
        ctx.beginPath(); ctx.rect(band.x, band.y, band.w, band.h); ctx.clip();
        const cy = band.y + band.h * layout.cy, rw = band.w * layout.rw, rh = band.h * layout.rh;
        const eyes = [{ cx: band.x + band.w * layout.lx, inner: 1 }, { cx: band.x + band.w * layout.rx, inner: -1 }];
        for (const e of eyes) {
          // sclera tint (slightly off-white, warm)
          ctx.globalCompositeOperation = "soft-light";
          const g = ctx.createRadialGradient(e.cx, cy, 0, e.cx, cy, rw);
          g.addColorStop(0, "rgba(255,240,218," + (0.16 * s * open).toFixed(3) + ")"); g.addColorStop(1, "rgba(255,240,218,0)");
          ctx.fillStyle = g; ctx.fillRect(e.cx - rw, cy - rh, rw * 2, rh * 2);
          // wet lower-lid meniscus
          ctx.globalCompositeOperation = "screen";
          ctx.lineWidth = 1.2; ctx.lineCap = "round";
          ctx.strokeStyle = "rgba(255,255,255," + ((0.16 + 0.22 * shim) * s * (0.3 + 0.7 * open)).toFixed(3) + ")";
          ctx.beginPath(); ctx.ellipse(e.cx, cy + rh * 0.12, rw * 0.92, rh * 0.82, 0, 0.18 * Math.PI, 0.82 * Math.PI); ctx.stroke();
          // shimmer sweep after blink
          if (shim > 0) {
            const sx = e.cx + (1 - shim) * rw * 1.6 - rw * 0.8;
            ctx.strokeStyle = "rgba(255,255,255," + (0.28 * s * shim * open).toFixed(3) + ")";
            ctx.beginPath(); ctx.arc(sx, cy + rh * 0.62, 1.4, 0, Math.PI * 2); ctx.stroke();
          }
          // catchlight from key light direction, follows gaze a little
          const px = e.cx + st.gazeX * pxPerDeg, py = cy + st.gazeY * pxPerDeg, ir = rh * 0.5;
          const kl = Math.hypot(keyLight.x, keyLight.y) || 1;
          const lx = px + keyLight.x / kl * ir * 0.45, ly = py + keyLight.y / kl * ir * 0.45;
          ctx.fillStyle = "rgba(255,255,255," + (0.55 * s * open).toFixed(3) + ")";
          ctx.beginPath(); ctx.ellipse(lx, ly, Math.max(1.2, ir * 0.14), Math.max(1.2, ir * 0.11), 0, 0, Math.PI * 2); ctx.fill();
          // pink caruncle dot at inner corner
          ctx.globalCompositeOperation = "source-over";
          ctx.fillStyle = "rgba(226,138,150," + (0.32 * s * (0.4 + 0.6 * open)).toFixed(3) + ")";
          ctx.beginPath(); ctx.arc(e.cx + e.inner * rw * 0.98, cy + rh * 0.08, 2.1, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
    };
    return api;
  }
  const Eyes = { create, _mulberry32: mulberry32 };
  if (typeof module !== "undefined" && module.exports) module.exports = Eyes;
  root.Eyes = Eyes;
})(typeof window !== "undefined" ? window : globalThis);
