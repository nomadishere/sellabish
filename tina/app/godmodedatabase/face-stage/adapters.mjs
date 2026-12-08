// Provider adapters v1 (Clone 3). One interface for every face source.
// Stubs are honest: with no key or endpoint they report "not connected" and never fake a video.
export const REACTIONS = Object.freeze([
  "neutral", "listening", "chuckle", "laugh", "brows", "surprise",
  "flirty1", "flirty2", "flirty3", "glance_left", "glance_right",
  "turn_left", "turn_right", "skeptical",
]);

export class NotConnectedError extends Error {
  constructor(id, why) { super(id + " is not connected: " + why); this.name = "NotConnectedError"; }
}

export class FaceAdapter {
  constructor(id, label, caps) { this.id = id; this.label = label; this.caps = Object.freeze({ emotion: false, idle: true, ...caps }); this.state = "not connected"; }
  // Every adapter outputs the master's frame box (2:3 portrait) and color; identity belongs to the master.
  async start(_audioStream) { throw new NotConnectedError(this.id, this.needs); }
  async stop() { this.state = "stopped"; }
  setIdle(_on) { return false; }
  // Returns true when the vendor itself played the reaction; false means "use the local clip layer".
  setEmotion(_name) { return false; }
  status() { return { id: this.id, state: this.state, needs: this.needs, caps: this.caps }; }
}

export class SimliAdapter extends FaceAdapter {
  constructor() { super("simli", "Simli (Clone 1)", { emotion: false }); this.needs = "Simli API key via the paste page; face id from /faces preprocess of the master"; }
}

// LemonSlice CWM-1 actions (documented, Ultra/Enterprise): see mini.docs 521.
const LEMON_ACTIONS = { chuckle: "smile", laugh: "laugh", surprise: "excited", turn_left: "turn_left", glance_left: "turn_left" };

export class LemonSliceAdapter extends FaceAdapter {
  constructor() { super("lemonslice", "LemonSlice (Clone 2)", { emotion: true }); this.needs = "LemonSlice API key; session id; control endpoint /api/liveai/sessions/{id}/control"; }
  setEmotion(name) { return Object.prototype.hasOwnProperty.call(LEMON_ACTIONS, name) && this.state === "live"; }
  actionFor(name) { return LEMON_ACTIONS[name] ?? null; }
}

export class OwnGpuAdapter extends FaceAdapter {
  constructor() { super("own", "Own GPU (Clone 3)", { emotion: true }); this.needs = "GPU endpoint running FasterLivePortrait; licence cleared for face detection weights (see doc)"; }
}

export const ADAPTERS = () => [new SimliAdapter(), new LemonSliceAdapter(), new OwnGpuAdapter()];

// Which layer plays this reaction: vendor if it supports it live, else the local clip, else a labelled preview.
export function routeReaction(adapter, name, clipReady) {
  if (adapter && adapter.state === "live" && adapter.setEmotion(name)) return "vendor";
  return clipReady ? "clip" : "preview";
}
