// node tests/room-logic.test.js  (offline; evals the @@testable block of room.js with stubs)
const fs = require('fs'), assert = require('assert'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'room.js'), 'utf8');
const blk = src.slice(src.indexOf('/* @@testable-start'), src.indexOf('/* @@testable-end */'));
const api = new Function(blk + '\nreturn { latestRoundVersions, parseTinaActions, displayText, runTinaActions, confirmLine, routeUserLine, isEcho, createListening, WAKE_RE, SLEEP_RE };')();
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const oldRound = { id: 3, round_no: 29, version_no: 1, board_version: null };
  const newRound = { id: 5, round_no: 29, version_no: 2, board_version: 'source-revision' };
  const otherRound = { id: 4, round_no: 30, version_no: 1, board_version: null };
  for (const rows of [[oldRound, newRound, otherRound], [newRound, oldRound, otherRound]]) {
    ok(JSON.stringify(api.latestRoundVersions(rows)) === JSON.stringify([newRound, otherRound]),
      'active round keeps the newest source revision regardless of response order');
  }

  // actions in Tina replies
  let r = api.parseTinaActions('Opening it. [[action:{"action":"compare","rounds":[26,27]}]]');
  ok(r.clean === 'Opening it.' && r.actions[0].rounds[1] === 27, 'action tag parsed and stripped');
  ok(api.displayText('Sure [[action:{"action":"ne') === 'Sure', 'partial tag hidden while streaming');
  ok(api.displayText('Sure [[') === 'Sure' && api.displayText('Sure [') === 'Sure', 'partial open bracket');
  ok(api.parseTinaActions('no tag').actions.length === 0 && api.parseTinaActions('[[action:{bad}]]').actions.length === 0, 'bad json ignored');
  ok(await api.runTinaActions([{ action: 'x' }], null) === 0, 'tina actions with RoomBoards missing');

  const mk = (RB, awake) => { const log = { user: [], say: [], status: [], ask: [], runs: [] }, st = { awake, stop: 0 };
    return { log, st, d: { boards: () => RB, saveUser: async (w, c) => { log.user.push([w, c]); }, say: async (l, c) => { log.say.push([l, c]); }, awake: () => st.awake, setAwake: (v) => { st.awake = v; }, stopTina: () => { st.stop++; }, askTina: (w, s) => log.ask.push([w, s]), status: (t) => log.status.push(t) } }; };
  const RB = { parse: (t) => (/open round (\d+)/i.exec(t) ? { action: 'open', round: +/(\d+)/.exec(t)[1] } : null), run: async (a) => ({ ok: true, message: 'Opened round ' + a.round }) };

  let m = mk(RB, true); ok(await api.routeUserLine('open round 27', 'voice', m.d) === 'command', 'command routed');
  ok(m.log.ask.length === 0 && m.log.user.length === 1 && m.log.say[0][0] === 'Opened round 27.' && m.log.say[0][1] === 'voice', 'awake: saved, no model call, one-line confirmation');
  m = mk(RB, true); ok(await api.routeUserLine('what do you think', 'text', m.d) === 'ask' && m.log.ask.length === 1, 'null parse goes to askTina');
  m = mk(RB, false); ok(await api.routeUserLine('open round 12', 'voice', m.d) === 'command' && m.log.say.length === 0 && m.log.ask.length === 0 && /Opened round 12/.test(m.log.status[0]) && m.log.user.length === 1, 'quiet: acts silently, still saved');
  m = mk(RB, false); await api.routeUserLine('hey tina open round 3', 'voice', m.d); ok(m.st.awake && m.log.say.length === 1, 'wake + command');
  m = mk(RB, false); ok(await api.routeUserLine('just talking', 'voice', m.d) === 'quiet' && m.log.ask.length === 0 && m.log.user.length === 1, 'quiet: chatter saved, not answered');
  m = mk(RB, true); ok(await api.routeUserLine('goodbye Tina', 'voice', m.d) === 'sleep' && !m.st.awake && m.st.stop === 1, 'goodbye makes quiet');
  m = mk(undefined, true); ok(await api.routeUserLine('open round 27', 'text', m.d) === 'ask', 'RoomBoards missing -> askTina');
  m = mk({ parse: () => { throw new Error('x'); }, run() {} }, true); ok(await api.routeUserLine('open round 27', 'text', m.d) === 'ask', 'parse throws -> askTina');
  m = mk({ parse: () => ({ action: 'open', round: 9 }), run: async () => { throw new Error('boom'); } }, true); await api.routeUserLine('x', 'text', m.d); ok(/did not work/.test(m.log.say[0][0]), 'run throws -> safe line');
  m = mk({ parse: () => ({ action: 'open', round: 99 }), run: async () => ({ ok: false, message: 'Round 99 is not on the board.' }) }, true); await api.routeUserLine('x', 'text', m.d); ok(m.log.say[0][0] === 'Round 99 is not on the board.', 'failure message confirmed');

  for (const channel of ['text', 'voice']) {
    m = mk(RB, true);
    ok(await api.routeUserLine('stop listening', channel, m.d) === 'sleep' && m.st.stop === 1, channel + ': direct quiet');
    for (const words of ['Hey, Codex', '“Hey, Tina”', 'She said hey Tina']) {
      ok(await api.routeUserLine(words, channel, m.d) === 'quiet' && m.log.ask.length === 0, channel + ': ignored ' + words);
    }
    ok(await api.routeUserLine('Hey, Tina', channel, m.d) === 'ask' && m.log.ask.length === 1, channel + ': matching direct wake');
  }

  // echo guard
  const now = 100000;
  ok(api.isEcho('hello', { speaking: true, last: now, lastReply: '', barged: false }, now), 'drop while she speaks');
  ok(api.isEcho('hello', { speaking: false, last: now - 500, lastReply: '', barged: false }, now), 'drop in tail');
  ok(!api.isEcho('hello there', { speaking: false, last: now - 5000, lastReply: 'something else', barged: false }, now), 'keep later speech');
  ok(api.isEcho('opened round twenty seven now', { speaking: false, last: now - 5000, lastReply: 'Opened round twenty seven now.', barged: false }, now), 'drop text same as her reply');
  ok(!api.isEcho('hello', { speaking: true, last: now, lastReply: '', barged: true }, now), 'barge-in is kept');

  // always-listening state machine
  const mkL = (results) => { const t = { now: 0, timers: [], states: [], started: 0, stopped: 0 };
    const d = { max: 3, now: () => t.now, wait: (ms, fn) => { const h = { ms, fn }; t.timers.push(h); return h; }, clear: (h) => { const i = t.timers.indexOf(h); if (i >= 0) t.timers.splice(i, 1); }, set: (s) => t.states.push(s), start: async () => { t.started++; return results.length ? results.shift() : true; }, stop: () => { t.stopped++; } };
    return { t, L: api.createListening(d) }; };
  let { t, L } = mkL([true]); await L.turnOn(); ok(L.state === 'listening' && t.states.join() === 'connecting,listening', 'turn on');
  // quiet/awake changes do not touch the mic
  const before = t.started; api.WAKE_RE.test('hey tina'); ok(t.started === before && L.on, 'quiet keeps mic on (no restarts)');
  // drop -> backoff reconnects
  ({ t, L } = mkL([true, false, false, true])); await L.turnOn(); L.drop(); ok(L.state === 'reconnecting' && t.timers[0].ms === 1000, 'first backoff 1s');
  let h = t.timers.shift(); await h.fn(); ok(L.state === 'reconnecting' && t.timers[0].ms === 2000, 'second backoff 2s after failed retry');
  h = t.timers.shift(); await h.fn(); ok(t.timers[0].ms === 4000, 'third 4s'); h = t.timers.shift(); await h.fn(); ok(L.state === 'listening', 'reconnected');
  // give up -> stalled -> tap resumes
  ({ t, L } = mkL([true, false, false, false, true])); await L.turnOn(); L.drop();
  for (let i = 0; i < 3; i++) { h = t.timers.shift(); await h.fn(); } ok(L.state === 'stalled' && t.timers.length === 0, 'stalled after max tries');
  await L.turnOn(); ok(L.state === 'listening', 'tap to resume works');
  // off switch
  L.off(); ok(L.state === 'off' && !L.on && t.stopped === 1, 'off switch'); L.drop(); ok(L.state === 'off', 'drop after off ignored');
  // off during pending reconnect cancels it
  ({ t, L } = mkL([true])); await L.turnOn(); L.drop(); L.off(); ok(t.timers.length === 0, 'timer cleared on off');
  // initial failure stays off
  ({ t, L } = mkL([false])); ok(!(await L.turnOn()) && L.state === 'off' && !L.on, 'first start failure stays off');
  // pause (dictation) and resume
  ({ t, L } = mkL([true, true])); await L.turnOn(); L.pause(); L.drop(); ok(L.state === 'paused' && t.timers.length === 0, 'paused ignores drops'); await L.resume(); ok(L.state === 'listening', 'resume');
  console.log('all ' + n + ' checks passed');
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
