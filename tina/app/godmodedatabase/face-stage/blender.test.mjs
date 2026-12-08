import assert from "node:assert/strict";
import { Blender, canSwitch, headSpeed, LIMITS } from "./blender.mjs";
import { routeReaction, ADAPTERS, NotConnectedError } from "./adapters.mjs";

// 1 clip may not take over while speaking or mouth open
assert.equal(canSwitch("vendor", "clip", { speaking: true, mouthOpen: false, headSpeed: 0, now: 5000 }).ok, false);
assert.equal(canSwitch("vendor", "clip", { speaking: false, mouthOpen: true, headSpeed: 0, now: 5000 }).ok, false);
// 2 fast head blocks any switch
assert.equal(canSwitch("still", "clip", { speaking: false, mouthOpen: false, headSpeed: 40, now: 5000 }).ok, false);
// 3 open gates switch, crossfade is 5 frames and ends on target
const b = new Blender();
assert.equal(b.request("clip", { speaking: false, mouthOpen: false, headSpeed: 3, now: 5000 }).ok, true);
let last; for (let i = 0; i < LIMITS.crossfadeFrames; i++) last = b.tick();
assert.equal(last.alpha, 1); assert.equal(b.current, "clip");
// 4 hold time stops flip-flop
assert.equal(b.request("still", { speaking: false, mouthOpen: false, headSpeed: 0, now: 5100 }).ok, false);
// 5 head speed
assert.ok(Math.abs(headSpeed({yaw:0,pitch:0,roll:0},{yaw:3,pitch:4,roll:0},1000) - 5) < 1e-9);
// 6 stubs are honest
const [simli, lemon, own] = ADAPTERS();
await assert.rejects(() => simli.start(), NotConnectedError);
assert.equal(routeReaction(lemon, "laugh", false), "preview");
lemon.state = "live"; assert.equal(routeReaction(lemon, "laugh", false), "vendor");
assert.equal(routeReaction(simli, "laugh", true), "clip");
console.log("face-stage tests passed: 6 groups");
