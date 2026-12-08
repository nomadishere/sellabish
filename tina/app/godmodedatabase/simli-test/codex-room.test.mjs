import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCodexRoom, isCodexAddress, readCodexAddress } from './codex-room.mjs';

const api = 'https://example.invalid';
const requestId = 'e4c46633-7921-4020-858d-b013376466fd';
const sessionId = 'e5e00991-4d33-4ff1-8340-cfef9736e5f7';
const identity = { requestId, sessionId };
const receipt = { ...identity, state: 'pending' };
const pending = { request_id: requestId, state: 'pending' };
const signedHeaders = async () => ({ Authorization: 'Bearer fixture-token', apikey: 'fixture-key' });

function fixture(handler = () => Response.json(pending), options = {}) {
  const calls = [];
  const room = createCodexRoom({
    api, signedHeaders, ...options,
    fetchImpl: (url, init) => {
      const call = { url, ...init, body: JSON.parse(init.body) };
      calls.push(call);
      return handler(call);
    },
  });
  return { room, calls };
}

test('recognizes a bare wake and explicit speech or typed punctuation', () => {
  assert.equal(isCodexAddress('Hey Codex'), true);
  assert.equal(readCodexAddress('Hey Codex'), null);
  for (const input of ['Hey Codex check', '  hEy, CoDeX: check', 'Hey Codex—check', 'Hey Codex. check']) {
    assert.equal(readCodexAddress(input), 'check', input);
  }
});

test('skips mentions, quoted wakes, and similar names', () => {
  for (const input of [null, 'Hey Tina, ask Codex', 'I told her “Hey Codex, check”', '“Hey Codex, check”',
    'Sure. “Hey Codex,” is the example.', 'I was going to say hey Codex, check.',
    'Sure, tell me later. Hey Codex, check.', 'HeyCodex, check', 'Hey Codexes', 'Hey Codex-team, check', 'Hey Codex’s status']) {
    assert.equal(isCodexAddress(input), false, input);
  }
});

test('accepts an intentional wake after a short conversational acknowledgment', async () => {
  const { room, calls } = fixture();
  const spoken = 'Sure. Hey, Codex, whose voice are you using?';
  assert.equal(readCodexAddress('Okay, yeah, hey Codex.'), null);
  assert.equal(isCodexAddress('Okay, yeah, hey Codex.'), true);
  assert.equal(readCodexAddress('Yes hey Codex tell me'), 'tell me');
  assert.equal(readCodexAddress(spoken), 'whose voice are you using?');
  await room.post(spoken, identity);
  assert.equal(calls[0].body.p_message, 'whose voice are you using?');
});

test('sends signed, session-scoped input only to the isolated queue', async () => {
  const { room, calls } = fixture();
  const context = 'You: Review yesterday’s test.\nTina: I can show you the result.';
  assert.deepEqual(await room.post('Hey Codex, verify that result.', { ...identity, context }), receipt);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, api + '/rest/v1/rpc/gm_tina_voice_codex_enqueue');
  assert.equal(call.headers.get('authorization'), 'Bearer fixture-token');
  assert.equal(call.redirect, 'error');
  assert.equal(call.credentials, 'omit');
  assert.deepEqual(call.body, {
    p_request: requestId, p_session: sessionId, p_message: 'verify that result.', p_context: context,
  });
});

test('passes the quiet request as data for the queue’s server-side wake check', async () => {
  const { room, calls } = fixture(() => Response.json({ ...pending, state: 'quiet' }));
  assert.deepEqual(await room.post('Hey Codex be quiet', identity), { ...receipt, state: 'quiet' });
  assert.equal(calls[0].body.p_message, 'be quiet');
});

test('rejects missing identities, unrelated prompts, and oversized context before any request', async () => {
  const { room, calls } = fixture();
  await assert.rejects(room.post('Ask Codex to verify that.', identity), /Start with/);
  await assert.rejects(room.post('Hey Codex, check this'), /valid Codex request ID/);
  await assert.rejects(room.post('Hey Codex, check this', { requestId }), /valid Codex session ID/);
  await assert.rejects(room.post('Hey Codex, ' + 'x'.repeat(2001), identity), /2,000 characters/);
  await assert.rejects(room.post('Hey Codex, check this', { ...identity, context: 'y'.repeat(751) }), /750 characters/);
  assert.deepEqual(calls, []);
  await room.post('Hey Codex, ' + '🎨'.repeat(2000), identity);
  assert.equal([...calls[0].body.p_message].length, 2000);
});

test('requires signed auth', async () => {
  const unsigned = fixture(undefined, { signedHeaders: async () => ({ apikey: 'fixture-key' }) });
  await assert.rejects(unsigned.room.post('Hey Codex, check this', identity), /Sign in/);
  assert.deepEqual(unsigned.calls, []);
});

test('retries a lost response with the same session, UUID, and payload', async () => {
  const controller = new AbortController();
  const { room, calls } = fixture(({ signal }) => {
    if (signal === controller.signal) controller.abort();
    return Response.json(pending);
  });
  const text = 'Hey Codex, check this';
  const input = { ...identity, context: 'You: Use this example.' };
  await assert.rejects(room.post(text, { ...input, signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(await room.post(text, input), receipt);
  assert.deepEqual(calls[0].body, calls[1].body);
});

test('makes no request after cancellation before or during signed headers', async () => {
  const before = new AbortController();
  const during = new AbortController();
  let authCalls = 0;
  const { room, calls } = fixture(undefined, { signedHeaders: async () => {
    authCalls++;
    during.abort();
    return signedHeaders();
  } });
  before.abort();
  await assert.rejects(room.poll(receipt, { signal: before.signal }), { name: 'AbortError' });
  assert.equal(authCalls, 0);
  await assert.rejects(room.poll(receipt, { signal: during.signal }), { name: 'AbortError' });
  assert.equal(authCalls, 1);
  assert.deepEqual(calls, []);
});

test('uses the same session to read a correlated reply or report included usage unavailable', async () => {
  const { room, calls } = fixture(() => Response.json({ ...pending, state: 'replied', reply: 'Verified.' }));
  assert.deepEqual(await room.poll(receipt), { ...receipt, state: 'replied', reply: 'Verified.' });
  assert.equal(calls[0].url, api + '/rest/v1/rpc/gm_tina_voice_codex_status');
  assert.deepEqual(calls[0].body, { p_request: requestId, p_session: sessionId });
  const limited = fixture(() => Response.json({ ...pending, state: 'failed', error: 'usage_unavailable' })).room;
  assert.deepEqual(await limited.poll(receipt), { ...receipt, state: 'failed', error: 'usage_unavailable' });
});

test('rejects unknown, mismatched, and malformed receipts', async () => {
  for (const data of [null, 23, { ...pending, request_id: sessionId }, { ...pending, state: 'unknown' },
    { ...pending, state: 'replied' }, { ...pending, state: 'replied', reply: '   ' }]) {
    const { room } = fixture(() => Response.json(data));
    await assert.rejects(room.poll(receipt), /invalid receipt/);
  }
});
