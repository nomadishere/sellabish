'use strict';
const assert = require('assert');
const ET = require('./emotion-text.js'); const Emotion = require('./emotion.js');
let fails = 0; const test = (n, f) => { try { f(); console.log('ok   ' + n); } catch (e) { fails++; console.log('FAIL ' + n + ': ' + e.message); } };
const has = (cues, em) => cues.some(c => c.emotion === em);
const S = [
  ['Thank you so much, my dear friend, that is lovely.', 'warm'],
  ['This is absolutely, seriously the most important thing.', 'brows'],
  ['Why would anyone do that?', 'curious'],
  ['Haha, that joke was hilarious!', 'laugh'],
  ['Maybe it works, I guess, but we will see.', 'sassy'],
  ['The meeting starts at nine.', null]
];
S.forEach(([txt, want], i) => test('sentence ' + (i + 1) + ': ' + txt, () => {
  const cues = ET.analyze(txt);
  cues.forEach(c => { assert(c.t_frac >= 0 && c.t_frac <= 1 && c.strength >= 0 && c.strength <= 1); assert(typeof c.emotion === 'string'); });
  if (want) assert(has(cues, want), 'wanted ' + want + ' got ' + JSON.stringify(cues)); else assert.strictEqual(cues.length, 0, JSON.stringify(cues));
  console.log('       ' + JSON.stringify(cues));
}));
test('humor sentence also has amused', () => assert(has(ET.analyze('Oh that joke, so funny.'), 'amused')));
test('every emotion name is accepted by emotion.js (resolves to a real still)', () => {
  const manifest = { clips: Object.keys(Emotion.PROFILE).concat(['neutral']).map(name => ({ name })) };
  const e = Emotion.create(manifest, { seed: 1 }); const all = new Set();
  S.forEach(s => ET.analyze(s[0]).forEach(c => all.add(c.emotion))); ['amused', 'warm', 'curious', 'sassy', 'brows', 'laugh'].forEach(x => all.add(x));
  all.forEach(n => { assert(Emotion.ALIAS[n] || Emotion.PROFILE[n], 'unknown to emotion.js: ' + n); e.setTarget(n, .6, { force: true }); e.step(.5, {}); assert(e.state().key !== 'neutral', n + ' resolved to neutral'); });
});
test('t_frac ordering reflects position; toTargets maps onto duration', () => {
  const c = ET.analyze('Okay. Really? Thanks dear!'); for (let i = 1; i < c.length; i++) assert(c[i].t_frac >= c[i - 1].t_frac);
  const t = ET.toTargets(c, 10); assert(t.every(x => x.at >= 0 && x.at <= 10));
});
test('empty / non-string input is safe', () => { assert.deepStrictEqual(ET.analyze(''), []); assert.deepStrictEqual(ET.analyze(null), []); assert.doesNotThrow(() => ET.analyze(42)); });
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
