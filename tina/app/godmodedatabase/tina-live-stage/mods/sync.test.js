const S = require("./sync.js"); const FPS = 25;
let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-9)) * Math.cos(2 * Math.PI * rnd());
// speech-like envelope: syllable bursts ~4-5 Hz with word gaps
function envelope(n, silentSegs = []) {
  const e = new Array(n).fill(0); let t = 0;
  while (t < n) { const len = 3 + Math.floor(rnd() * 5), amp = 0.08 + rnd() * 0.25; for (let k = 0; k < len && t + k < n; k++) e[t + k] = amp * Math.sin(Math.PI * (k + 0.5) / len); t += len + Math.floor(rnd() * 3); if (rnd() < 0.12) t += 4 + Math.floor(rnd() * 6); }
  for (const [a, b] of silentSegs) for (let i = a; i < b && i < n; i++) e[i] = 0;
  return e;
}
// mouth opens when sound does, but mouth(i) = f(env(i+L))  => matches measure's convention open[i] vs env[i+L]
function mouthFor(env, L, noise, sat) {
  const n = env.length; return env.map((_, i) => { const j = i + L, v = j >= 0 && j < n ? env[j] : 0; let m = 20 + 300 * v + noise * 30 * gauss(); if (sat) m = Math.min(m, 20 + sat); return m; });
}
function run(L, noise, opts = {}) {
  const n = opts.n || 100; const env = envelope(n, opts.silent || []);
  const envN = env.map(v => Math.max(0, v + noise * 0.02 * gauss() * (opts.envNoise ? 1 : 0)));
  return { env: envN, open: mouthFor(env, L, noise, opts.sat) };
}
const pad = (s, w) => String(s).padEnd(w);
console.log("== A. clean sweep: true lag -6..+6, noise 0 / 0.5 / 1.5 (noise = mouth noise in sigma of 30 units; mouth range ~300) ==");
console.log(pad("trueLag", 8) + pad("noise", 7) + pad("det(avg of 10)", 16) + pad("exact%", 8) + pad("within1%", 10) + pad("meanConf", 9) + pad("judged%", 8));
let tot = 0, ex = 0, w1 = 0, wrongConf = 0, wrongN = 0;
for (const noise of [0, 0.5, 1.5, 3]) for (let L = -6; L <= 6; L++) {
  const dets = [], confs = []; let judged = 0, e1 = 0, e2 = 0;
  for (let k = 0; k < 10; k++) { const r = run(L, noise, { envNoise: true }); const m = S.measure(r.env, r.open); if (m.L != null && m.conf >= 0.55) { judged++; dets.push(m.L); confs.push(m.conf); if (m.L === L) e1++; if (Math.abs(m.L - L) <= 1) e2++; if (Math.abs(m.L - L) > 1) { wrongN++; wrongConf += m.conf; } } }
  tot += judged; ex += e1; w1 += e2;
  console.log(pad(L, 8) + pad(noise, 7) + pad(dets.length ? (dets.reduce((a, b) => a + b, 0) / dets.length).toFixed(2) : "n/a", 16) + pad(judged ? (100 * e1 / judged).toFixed(0) : "-", 8) + pad(judged ? (100 * e2 / judged).toFixed(0) : "-", 10) + pad(confs.length ? (confs.reduce((a, b) => a + b, 0) / confs.length).toFixed(2) : "-", 9) + pad(100 * judged / 10, 8));
}
console.log(`Totals (lines judged high-confidence): ${tot}; exact ${(100 * ex / tot).toFixed(1)}%; within 1 frame ${(100 * w1 / tot).toFixed(1)}%; wrong-by->1 lines accepted: ${wrongN}${wrongN ? " (mean conf " + (wrongConf / wrongN).toFixed(2) + ")" : ""}`);

console.log("\n== B. bad inputs: should NOT be judged ==");
const bad = {
  "full silence": () => ({ env: new Array(100).fill(0.001), open: new Array(100).fill(0).map(() => 20 + gauss()) }),
  "silent mouth, loud sound": () => ({ env: envelope(100), open: new Array(100).fill(30) }),
  "random mouth (no relation)": () => ({ env: envelope(100), open: new Array(100).fill(0).map(() => 20 + 100 * rnd()) }),
  "saturated mouth (clipped @ +40)": () => run(4, 0.3, { sat: 40 }),
  "60% silent line": () => run(4, 0.3, { silent: [[0, 60]] }),
  "short line (30 frames)": () => run(4, 0.3, { n: 30 }),
  "true lag +14 (out of range)": () => { const n = 100, env = envelope(n); return { env, open: mouthFor(env, 14, 0.3) }; }
};
const TRUE = { "saturated mouth (clipped @ +40)": 4, "60% silent line": 4, "true lag +14 (out of range)": 14 };
for (const [name, f] of Object.entries(bad)) { let acc = 0, right = 0, T = 200; const reasons = {}; const tl = TRUE[name]; for (let k = 0; k < T; k++) { const r = f(); const m = S.measure(r.env, r.open); if (m.L != null && m.conf >= 0.55) { acc++; if (tl != null && Math.abs(m.L - tl) <= 1) right++; } reasons[m.reason] = (reasons[m.reason] || 0) + 1; } console.log(pad(name, 36) + "accepted: " + pad(acc + "/" + T, 8) + (tl != null ? "of those within 1 frame of truth: " + right + "  " : "") + JSON.stringify(reasons)); }

console.log("\n== C. tracker sessions (vOff in ms; true lag in frames, 1 frame = 40 ms) ==");
function session(name, lines, vOff0 = 0) {
  const t = new S.Tracker(vOff0); console.log("-- " + name + " (start vOff " + Math.round(vOff0 * 1000) + " ms)");
  lines.forEach((ln, i) => { const r = typeof ln === "function" ? ln() : run(ln.L, ln.noise || 0.5, ln); const m = S.measure(r.env, r.open); const u = t.update(m); console.log("  line " + (i + 1) + "  " + pad("det=" + (m.L == null ? "-" : (m.L > 0 ? "+" : "") + m.L), 8) + pad("conf=" + m.conf.toFixed(2), 10) + pad(m.reason, 10) + pad(u.action, 10) + pad(u.why, 15) + "vOff " + Math.round(u.before * 1000) + " -> " + Math.round(u.vOff * 1000) + " ms"); });
  return t;
}
let t1 = session("true lag +5, steady", [{ L: 5 }, { L: 5 }, { L: 5 }, { L: 5 }, { L: 5 }]);
session("true lag -4, steady", [{ L: -4 }, { L: -4 }, { L: -4 }, { L: -4 }]);
session("true lag 0 (already good)", [{ L: 0 }, { L: 0 }, { L: 0 }]);
session("one BAD OUTLIER line (+9) among true +3", [{ L: 3 }, { L: 9, noise: 0.3 }, { L: 3 }, { L: 3 }, { L: 3 }]);
session("outlier first, then truth 0, start clean", [{ L: -8, noise: 0.3 }, { L: 0 }, { L: 0 }, { L: 0 }]);
session("silence + noise lines between good lines (true +4)", [{ L: 4 }, { L: 4, silent: [[0, 70]] }, bad["full silence"], bad["random mouth (no relation)"], { L: 4 }, { L: 4 }]);
session("stuck bad value: vOff starts +240 ms, true lag 0, lines go quiet/noisy then fine", [bad["full silence"], bad["random mouth (no relation)"], bad["saturated mouth (clipped @ +40)"], bad["full silence"], { L: 0 }, { L: 0 }], 0.24);
session("two outliers of OPPOSITE sign, true +2", [{ L: 2 }, { L: -7, noise: 0.3 }, { L: 8, noise: 0.3 }, { L: 2 }, { L: 2 }]);

console.log("\n== D. old logic vs new on a steady true lag +5 frames (200 ms) ==");
let old = 0, newT = new S.Tracker(0); const rows = [];
for (let i = 1; i <= 5; i++) { const r = run(5, 0.5); const m = S.measure(r.env, r.open); old = Math.max(-0.4, Math.min(0.4, old + m.L / 25)); const u = newT.update(m); rows.push(`line ${i}: old vOff ${Math.round(old * 1000)} ms | new ${Math.round(u.vOff * 1000)} ms`); }
console.log(rows.join("\n") + "\n(correct answer is 200 ms; old logic keeps adding the raw lag every line)");
