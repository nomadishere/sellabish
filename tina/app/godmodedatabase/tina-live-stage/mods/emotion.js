/* Tina emotion engine (standalone, UMD). Browser: window.Emotion. Node: require('./emotion.js').
 * Emotion.create(manifest, {person, seed, minDwell, cap}) -> {setTarget,setTag,step,weights,zoneWeights,asymmetry,...}
 * weights() returns overlay alphas for the expression stills only ({stillName: alpha}); the neutral
 * still is the base layer and blink_*, turn_* stills are NOT handled here (index.html owns those).
 * Layers: idle (random micro changes) < emotion (explicit target) < speech (owns the mouth zone,
 * adds brow emphasis on loud words). All blending is by critically damped springs (halflife based). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.Emotion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const LN2 = Math.LN2;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const fin = (x, d) => (Number.isFinite(x) ? x : d);
  const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // exact critically damped spring (Holden); stable for any dt. s = {x, v}
  function spring(s, goal, hl, dt) {
    const d = 2 * LN2 / Math.max(hl, 1e-3), j0 = s.x - goal, j1 = s.v + j0 * d, e = Math.exp(-d * dt);
    s.x = e * (j0 + j1 * dt) + goal; s.v = e * (s.v - j1 * d * dt);
    if (s.x < 0) { s.x = 0; if (s.v < 0) s.v = 0; } else if (s.x > 1) { s.x = 1; if (s.v > 0) s.v = 0; }
  }
  // how much each still shows in each zone: m = mouth/cheeks, e = eyes/lids, b = brows
  const PROFILE = {
    listening: { m: .15, e: .6, b: .6 }, chuckle: { m: 1, e: .6, b: .25 }, laugh: { m: 1, e: .8, b: .4 },
    brows: { m: 0, e: .25, b: 1 }, surprise: { m: .8, e: .9, b: 1 }, flirty1: { m: 1, e: .5, b: .3 },
    flirty2: { m: .2, e: .6, b: 1 }, flirty3: { m: .1, e: 1, b: .3 }, glance_left: { m: 0, e: 1, b: 0 },
    glance_right: { m: 0, e: 1, b: 0 }, skeptical: { m: .3, e: .5, b: 1 }
  };
  const DEFAULT_PROFILE = { m: .5, e: .5, b: .5 };
  const EXCLUDE = /^(neutral|blink|turn)/;
  const ALIAS = { // friendly names -> mixes of real still names
    warm: [['listening', .6], ['chuckle', .4]], amused: [['chuckle', 1]], surprised: [['surprise', 1]],
    curious: [['brows', 1]], sassy: [['skeptical', 1]], flirty: [['flirty1', .5], ['flirty2', .25], ['flirty3', .25]], neutral: []
  };
  // text/line tags -> emotion targets. mix may depend on smoothed loudness (envSlow 0..1)
  const TAGS = {
    normal: { base: .18, loud: .2, mix: () => [['listening', 1]] },
    guru: { base: .5, loud: .15, mix: () => [['listening', .7], ['chuckle', .3]] },
    ratchet: { base: .7, loud: .5, mix: () => [['skeptical', .5], ['brows', .25], ['flirty2', .25]] },
    laugh: { base: .8, loud: .6, mix: e => { const k = sstep(.2, .7, e); return [['chuckle', 1 - k], ['laugh', k]]; } },
    tease: { base: .7, loud: .3, mix: () => [['flirty1', .45], ['flirty2', .3], ['flirty3', .25]] }
  };
  const IDLE_CHOICES = [['brows', .2], ['listening', .18], ['glance_left', .14], ['glance_right', .14], ['chuckle', .08], ['skeptical', .06], ['flirty3', .05], ['flirty1', .03]];
  // per-person fixed asymmetry, tiny constant bias (units: fraction of full expression range; + = right side higher/stronger)
  const PERSON_DEFAULT = { brow: .02, smile: .015, lid: -.01 };
  const MAX_BIAS = .05;

  function create(manifest, opts) {
    opts = opts || {};
    const rand = rng(opts.seed == null ? 1234567 : opts.seed);
    const clips = (manifest && manifest.clips) || [];
    const present = clips.map(c => c.name).filter(n => !EXCLUDE.test(n));
    const names = present.slice();
    const has = n => names.indexOf(n) >= 0;
    const prof = n => PROFILE[n] || DEFAULT_PROFILE;
    const minDwell = opts.minDwell == null ? .7 : opts.minDwell;
    const CAP = opts.cap == null ? .92 : opts.cap;
    const person = Object.assign({}, PERSON_DEFAULT, opts.person || {});
    const bias = {}; ['brow', 'smile', 'lid'].forEach(k => { bias[k] = clamp(fin(person[k], 0), -MAX_BIAS, MAX_BIAS); });
    const HL = { idle: .3, emo: .2, speech: .15, env: .5 };
    const mk = () => { const o = {}; names.forEach(n => { o[n] = { x: 0, v: 0 }; }); return o; };
    const idleS = mk(), emoS = mk();
    const speechS = { x: 0, v: 0 }, emphS = { x: 0, v: 0 }, envS = { x: 0, v: 0 };
    let t = 0, envRaw = 0;
    // emotion layer state
    let cur = { key: 'neutral', mix: [], base: 0, tag: null, holdUntil: Infinity }, pending = null, lastSwitch = -Infinity;
    // idle layer state
    const idle = { mix: null, until: 0, nextAt: 1.5 + rand() * 3 };
    const idleLog = [];

    function resolve(name) {
      let m = ALIAS[name] || (has(name) ? [[name, 1]] : []);
      if (name === 'flirty') { // pick one flirty variant per request so it settles on a real still
        const avail = m.filter(p => has(p[0])); if (!avail.length) return [];
        let r = rand() * avail.reduce((s, p) => s + p[1], 0); for (const p of avail) { r -= p[1]; if (r <= 0) return [[p[0], 1]]; }
        return [[avail[0][0], 1]];
      }
      m = m.filter(p => has(p[0])); const s = m.reduce((a, p) => a + p[1], 0);
      return s > 0 ? m.map(p => [p[0], p[1] / s]) : [];
    }
    function apply(req) { cur = req; lastSwitch = t; }
    function request(req, force) {
      const same = req.key === cur.key;
      if (same) { cur.base = req.base; cur.holdUntil = req.holdUntil; cur.tag = req.tag; pending = null; return; }
      if (!force && t - lastSwitch < minDwell) { pending = req; return; }
      pending = null; apply(req);
    }
    function setTarget(name, intensity, o) {
      o = o || {};
      const base = clamp(fin(intensity, 1), 0, 1), mix = resolve(String(name));
      const neutral = !mix.length || base <= 0;
      request({ key: neutral ? 'neutral' : mix.map(p => p[0]).join('+'), mix: neutral ? [] : mix, base: neutral ? 0 : base, tag: null,
        holdUntil: neutral || o.hold === Infinity ? Infinity : t + (o.hold == null ? 6 : o.hold) }, !!o.force);
    }
    function setTag(tag, o) {
      o = o || {}; const def = TAGS[tag];
      if (!def) { setTarget('neutral', 0, o); return false; }
      if (o.env != null) envRaw = clamp(fin(o.env, 0), 0, 1);
      request({ key: 'tag:' + tag, mix: null, base: def.base, tag: def, holdUntil: o.hold == null ? 8 : t + o.hold }, !!o.force);
      return true;
    }
    function currentMix() { return cur.tag ? cur.tag.mix(envS.x).filter(p => has(p[0])) : cur.mix; }
    function currentIntensity() { return cur.tag ? clamp(cur.base * (1 + cur.tag.loud * (envS.x - .35)), 0, 1) : cur.base; }

    function chooseIdle(speaking) {
      const c = IDLE_CHOICES.filter(p => has(p[0]) && (!speaking || prof(p[0]).m <= .3));
      if (!c.length) return null;
      let r = rand() * c.reduce((s, p) => s + p[1], 0); let pick = c[c.length - 1][0];
      for (const p of c) { r -= p[1]; if (r <= 0) { pick = p[0]; break; } }
      return { name: pick, k: .22 + rand() * .4 };
    }

    function step(dt, st) {
      dt = clamp(fin(dt, 0), 0, .25); st = st || {};
      const speaking = !!st.speaking; envRaw = st.env == null ? envRaw : clamp(fin(st.env, 0), 0, 1);
      t += dt;
      if (dt === 0) return;
      spring(envS, speaking ? envRaw : 0, HL.env, dt);
      spring(speechS, speaking ? 1 : 0, HL.speech, dt);
      // emotion layer: dwell, hold expiry
      if (pending && t - lastSwitch >= minDwell) { apply(pending); pending = null; }
      if (cur.key !== 'neutral' && t >= cur.holdUntil) { cur = { key: 'neutral', mix: [], base: 0, tag: null, holdUntil: Infinity }; lastSwitch = t; }
      const eGoal = {}; names.forEach(n => { eGoal[n] = 0; });
      const k = currentIntensity(); currentMix().forEach(p => { eGoal[p[0]] += k * p[1]; });
      // idle layer: non-periodic random micro changes, only while the emotion layer is quiet
      const emoQuiet = k < .1;
      if (idle.mix && (t >= idle.until || !emoQuiet || (speaking && prof(idle.mix.name).m > .3))) {
        idle.mix = null; idle.nextAt = t + minDwell + 1.2 - Math.log(1 - rand()) * 2.2 - Math.log(1 - rand()) * 1.3;
      }
      if (!idle.mix && emoQuiet && t >= idle.nextAt) {
        const c = chooseIdle(speaking);
        if (c) { idle.mix = c; idle.until = t + Math.max(.8, .8 - Math.log(1 - rand()) * 1.2); idleLog.push({ t, name: c.name, speaking }); if (idleLog.length > 4000) idleLog.splice(0, 2000); }
        else idle.nextAt = t + 2;
      }
      const iGoal = {}; names.forEach(n => { iGoal[n] = 0; });
      if (idle.mix) iGoal[idle.mix.name] = idle.mix.k;
      names.forEach(n => { spring(emoS[n], clamp(eGoal[n], 0, 1), HL.emo, dt); spring(idleS[n], iGoal[n], HL.idle, dt); });
      // speech layer: emphasis on loud words, eyes/brows only
      spring(emphS, speaking ? .28 * sstep(.45, .85, envRaw) : 0, HL.speech, dt);
    }

    function zones() {
      const S = clamp(speechS.x, 0, 1);
      let eTot = 0; names.forEach(n => { eTot += emoS[n].x; }); eTot = clamp(eTot, 0, 1);
      const gE = { m: 1 - .7 * S, e: 1, b: 1 }, gI = { m: 1 - S, e: 1, b: 1 };
      const Z = { mouth: {}, eyes: {}, brows: {} }; const key = { m: 'mouth', e: 'eyes', b: 'brows' };
      names.forEach(n => {
        const p = prof(n);
        ['m', 'e', 'b'].forEach(z => {
          let a = (emoS[n].x * gE[z] + idleS[n].x * (1 - eTot) * gI[z]) * p[z];
          if (z === 'b' && n === 'brows') a += emphS.x;
          Z[key[z]][n] = clamp(fin(a, 0), 0, 1);
        });
      });
      return Z;
    }
    function zoneWeights() { return zones(); }
    function weights() {
      const Z = zones(), out = {}; let sum = 0;
      names.forEach(n => { const a = Math.min(.95, Math.max(Z.mouth[n], Z.eyes[n], Z.brows[n])); out[n] = a; sum += a; });
      if (sum > CAP) { const f = CAP / sum; names.forEach(n => { out[n] *= f; }); }
      return out;
    }
    function asymmetry() {
      return { brow: bias.brow, smile: bias.smile, lid: bias.lid, browL: -bias.brow / 2, browR: bias.brow / 2,
        smileL: -bias.smile / 2, smileR: bias.smile / 2, lidL: -bias.lid / 2, lidR: bias.lid / 2 };
    }
    return { names, setTarget, setTag, step, weights, zoneWeights, asymmetry, cap: CAP,
      state() { return { key: cur.key, pending: pending && pending.key, intensity: currentIntensity(), idle: idle.mix && idle.mix.name, speech: speechS.x, t }; },
      idleLog };
  }
  return { create, TAGS, PROFILE, ALIAS, PERSON_DEFAULT, MAX_BIAS };
});
