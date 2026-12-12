/* Text -> emotion cues, word lists only (no network, no model). UMD. Browser: window.EmotionText.
 *   EmotionText.analyze(text) -> [{t_frac 0..1, emotion, strength 0..1}]  (sorted by t_frac)
 * `emotion` is always a name mods/emotion.js accepts in setTarget(name, intensity): the ALIAS names
 *   warm (smile), curious (brow raise), amused (chuckle), sassy (skeptical), or real stills
 *   brows (emphasis brow lift) and laugh.
 *   warm -> smile | emphasis -> brows | question -> curious | humor -> amused/laugh | doubt -> sassy
 * t_frac = position of the triggering word's start within the text (by characters), so a caller can
 * map it onto the spoken duration (audio length * t_frac) as an approximation.
 *   EmotionText.toTargets(cues, durationSec) -> [{at, name, intensity, hold}] for emotion.setTarget. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.EmotionText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const set = s => { const o = Object.create(null); s.split(/\s+/).forEach(w => { if (w) o[w] = 1; }); return o; };
  const WARM = set('love loved lovely beautiful gorgeous sweet dear darling honey friend friends thank thanks grateful gratitude welcome happy glad wonderful lovely kind gentle warm heart hug care cherish adore proud blessed joy joyful');
  const EMPH = set('really very absolutely definitely totally never always must truly exactly literally seriously completely incredible amazing important huge only every');
  const HUMOR = set('funny hilarious joke jokes kidding lol haha hehe lmao silly ridiculous ironic ironically oops whoops');
  const LAUGH = set('haha hahaha lol lmao');
  const DOUBT = set('maybe perhaps supposedly allegedly doubt doubtful unlikely suspicious really? sure? skeptical somehow apparently hmm whatever');
  const DOUBT_PHRASE = [/\bif you say so\b/i, /\bI guess\b/i, /\bnot sure\b/i, /\byeah,? right\b/i, /\bas if\b/i, /\bsort of\b/i, /\bwe'll see\b/i];
  const QWORDS = set('who what when where why how which whose');

  function analyze(text) {
    text = String(text == null ? '' : text); const len = text.length; if (!len) return [];
    const cues = []; const frac = i => clamp(i / len, 0, 1);
    const push = (i, emotion, strength) => cues.push({ t_frac: frac(i), emotion, strength: clamp(strength, 0, 1) });
    const re = /[A-Za-z][A-Za-z']*/g; let m;
    while ((m = re.exec(text))) {
      const w = m[0].toLowerCase(), i = m.index, raw = m[0];
      if (LAUGH[w]) push(i, 'laugh', .8);
      else if (HUMOR[w]) push(i, 'amused', .7);
      else if (WARM[w]) push(i, 'warm', .6);
      else if (DOUBT[w]) push(i, 'sassy', .55);
      if (EMPH[w]) push(i, 'brows', .55);
      if (raw.length > 2 && raw === raw.toUpperCase() && /[A-Z]{3}/.test(raw)) push(i, 'brows', .75); // SHOUTED word
    }
    DOUBT_PHRASE.forEach(p => { const g = new RegExp(p.source, 'ig'); let x; while ((x = g.exec(text))) push(x.index, 'sassy', .6); });
    // questions: raise the brow at the start of the sentence ending in '?' (stronger if it opens with a wh-word)
    const sent = /[^.!?]+[.!?]*/g; let s;
    while ((s = sent.exec(text))) {
      const seg = s[0], lead = seg.search(/\S/); if (lead < 0) continue;
      if (/\?\s*$/.test(seg)) { const first = (seg.slice(lead).match(/[A-Za-z']+/) || [''])[0].toLowerCase(); push(s.index + lead, 'curious', QWORDS[first] ? .65 : .5); }
      const ex = (seg.match(/!/g) || []).length; // exclamation: emphasis on last word of sentence
      if (ex) { const last = [...seg.matchAll(/[A-Za-z']+/g)].pop(); if (last) push(s.index + last.index, 'brows', clamp(.45 + .1 * ex, 0, .7)); }
    }
    // bonus: "...?!" / "?!" -> surprised-looking brow
    cues.sort((a, b) => a.t_frac - b.t_frac || b.strength - a.strength);
    // dedupe same emotion within 3% of text, keep strongest
    const out = [];
    cues.forEach(c => { const p = out.find(o => o.emotion === c.emotion && Math.abs(o.t_frac - c.t_frac) < .03); if (p) { if (c.strength > p.strength) p.strength = c.strength; } else out.push(c); });
    return out;
  }
  function toTargets(cues, durationSec) {
    const d = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
    return (cues || []).map(c => ({ at: c.t_frac * d, name: c.emotion, intensity: c.strength, hold: c.emotion === 'brows' ? 1.2 : 2.5 }));
  }
  return { analyze, toTargets };
});
