// Face-stage blender v1 (Clone 3). Pure logic, no DOM, so it can be tested.
// Decides WHICH layer shows (vendor stream, local reaction clip, still) and how to crossfade.
export const LIMITS = Object.freeze({
  maxHeadSpeed: 25,      // degrees per second; above this a switch would show as a jump
  crossfadeFrames: 5,    // 4-6 per plan
  minHoldMs: 700,        // never flip back and forth
});

export function headSpeed(a, b, dtMs) {
  if (!a || !b || dtMs <= 0) return 0;
  const d = Math.hypot((b.yaw || 0) - (a.yaw || 0), (b.pitch || 0) - (a.pitch || 0), (b.roll || 0) - (a.roll || 0));
  return d / (dtMs / 1000);
}

export function smoothstep(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

// ctx: { speaking, mouthOpen, headSpeed, now }
export function canSwitch(current, target, ctx, state = {}) {
  if (current === target) return { ok: false, reason: "already showing" };
  const since = ctx.now - (state.lastSwitchAt ?? -Infinity);
  if (since < LIMITS.minHoldMs) return { ok: false, reason: "held " + Math.round(since) + " ms, wait" };
  // A clip may only take over from a lip-synced vendor stream when nobody is talking and the mouth is closed.
  if (current === "vendor" && target === "clip" && (ctx.speaking || ctx.mouthOpen)) return { ok: false, reason: "mouth busy, vendor keeps the stage" };
  if (ctx.headSpeed > LIMITS.maxHeadSpeed) return { ok: false, reason: "head moving too fast (" + ctx.headSpeed.toFixed(1) + " deg/s)" };
  return { ok: true, reason: "gates open" };
}

export class Blender {
  constructor() { this.current = "still"; this.next = null; this.frame = 0; this.lastSwitchAt = -Infinity; }
  request(target, ctx) {
    if (this.next) return { ok: false, reason: "crossfade running" };
    const r = canSwitch(this.current, target, ctx, this);
    if (r.ok) { this.next = target; this.frame = 0; this.lastSwitchAt = ctx.now; }
    return r;
  }
  // Call once per rendered frame. Returns { from, to, alpha } where alpha is weight of `to`.
  tick() {
    if (!this.next) return { from: this.current, to: this.current, alpha: 0 };
    this.frame += 1;
    const t = this.frame / LIMITS.crossfadeFrames;
    const out = { from: this.current, to: this.next, alpha: smoothstep(t) };
    if (this.frame >= LIMITS.crossfadeFrames) { this.current = this.next; this.next = null; this.frame = 0; }
    return out;
  }
}
