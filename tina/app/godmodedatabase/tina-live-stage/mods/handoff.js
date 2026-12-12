'use strict';
// handoff.js - crossfade between idle plate and live FlashHead frames without a pop.
// Pure JS typed arrays, RGBA, same w*h. Alpha ignored (output A=255).
// API: const h = Handoff.create({width,height,fadeInMs:120,fadeOutMs:160})
//   h.goLive(tMs)  - start fade idle->live (120ms ease)
//   h.goIdle(tMs)  - start fade live->idle (160ms ease)
//   h.frame(tMs, plate, live, liveOffset, plateOffset) -> { out, alpha, state, shift }
//      liveOffset/plateOffset: head position {x,y} in px in each source (motion-match). Missing -> {0,0}.
//   Motion match: live is translated by -(liveOff-plateOff)*(1-alpha) so heads coincide at alpha=0 and
//   the live frame settles into its own position as alpha->1 (no positional pop).
//   Timing is also stretched when the offset is large (offsetStretch) so big jumps fade more slowly.
function ease(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); } // smoothstep, zero slope at both ends

function sampleBilinear(src, w, h, x, y, c) {
  if (x < 0) x = 0; else if (x > w - 1) x = w - 1;
  if (y < 0) y = 0; else if (y > h - 1) y = h - 1;
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = src[(y0 * w + x0) * 4 + c], b = src[(y0 * w + x1) * 4 + c];
  const d = src[(y1 * w + x0) * 4 + c], e = src[(y1 * w + x1) * 4 + c];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
}

function create(opts) {
  const o = Object.assign({ width: 0, height: 0, fadeInMs: 120, fadeOutMs: 160, offsetStretch: 0.02, maxStretch: 1.5, refPx: 1 }, opts || {});
  const st = { state: 'idle', t0: 0, dur: 0, from: 0, to: 0, alpha: 0 };
  function start(t, to) {
    if (st.to === to && (st.state === 'in' || st.state === 'out')) return;
    // continue from current alpha so a reversal mid-fade does not jump
    st.from = st.alpha; st.to = to; st.t0 = t;
    const base = to === 1 ? o.fadeInMs : o.fadeOutMs;
    st.dur = base * Math.abs(to - st.from); // remaining fraction
    st.state = to === 1 ? 'in' : 'out';
    st.baseDur = base;
  }
  function stretched(off) {
    const m = Math.hypot(off.x, off.y);
    return Math.min(o.maxStretch, 1 + o.offsetStretch * m / o.refPx);
  }
  function frame(t, plate, live, liveOffset, plateOffset) {
    const w = o.width, hgt = o.height;
    const lo = liveOffset || { x: 0, y: 0 }, po = plateOffset || { x: 0, y: 0 };
    const off = { x: lo.x - po.x, y: lo.y - po.y };
    if (st.state === 'in' || st.state === 'out') {
      const dur = st.dur * stretched(off);
      const u = dur <= 0 ? 1 : (t - st.t0) / dur;
      if (u >= 1) { st.alpha = st.to; st.state = st.to === 1 ? 'live' : 'idle'; }
      else { st.alpha = st.from + (st.to - st.from) * ease(Math.max(0, u)); }
    }
    const a = st.alpha, out = new Uint8ClampedArray(w * hgt * 4);
    const k = 1 - a, sx = -off.x * k, sy = -off.y * k; // shift live so its head sits at plate head when a=0
    const needShift = a > 0 && a < 1 && (Math.abs(sx) > 1e-6 || Math.abs(sy) > 1e-6);
    for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (a <= 0) { out[i] = plate[i]; out[i + 1] = plate[i + 1]; out[i + 2] = plate[i + 2]; }
      else if (a >= 1) { out[i] = live[i]; out[i + 1] = live[i + 1]; out[i + 2] = live[i + 2]; }
      else for (let c = 0; c < 3; c++) {
        const l = needShift ? sampleBilinear(live, w, hgt, x - sx, y - sy, c) : live[i + c];
        out[i + c] = plate[i + c] * (1 - a) + l * a;
      }
      out[i + 3] = 255;
    }
    return { out, alpha: a, state: st.state, shift: { x: sx, y: sy } };
  }
  return {
    opts: o, ease,
    goLive(t) { start(t, 1); }, goIdle(t) { start(t, 0); },
    frame, get alpha() { return st.alpha; }, get state() { return st.state; },
  };
}
module.exports = { Handoff: { create, ease }, create, ease };
