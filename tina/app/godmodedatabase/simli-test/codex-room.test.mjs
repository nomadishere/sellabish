import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCodexRoom, readCodexAddress } from './codex-room.mjs';

const api = 'https://example.invalid';
const requestId = 'e4c46633-7921-4020-858d-b013376466fd';
const messageId = '9007199254740995';
const receipt = { requestId, messageId, state: 'pending' };
const signedHeaders = async () => ({ Authorization: 'Bearer fixture-token', apikey: 'fixture-key' });

function fixture(handler = () => Response.json(messageId), options = {}) {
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

function statusResponse(participant, id = requestId) {
  return Response.json({ message_id: id, participants: [participant] });
}

test('routes explicit leading addresses with spoken or typed punctuation', () => {
  for (const [input, expected] of [
    ['Hey Codex check the receipts', 'check the receipts'],
    [' Hello there ', null],
    ['   hEy, CoDeX: check the receipts  ', 'check the receipts'],
    ['Hey Codex—check the receipts', 'check the receipts'],
    ['Hey Codex - check the receipts', 'check the receipts'],
    ['Hey Codex. Can you check?', 'Can you check?'],
    ['Hey Codex, “check the receipts”', '“check the receipts”'],
  ]) assert.equal(readCodexAddress(input), expected, input);
});

test('skips mentions, other addressees, and empty wake-ups', () => {
  for (const input of [null, 'Hey Tina, ask Codex', 'I told her “Hey Codex, check”', '“Hey Codex, check”',
    'HeyCodex, check', 'Hey Codexes', 'Hey Codex-team, check', 'Hey Codex’s status', 'Hey Codex', 'Hey Codex…']) {
    assert.equal(readCodexAddress(input), null, input);
  }
});

test('calls the signed owner capability RPC and requires an explicit true flag', async () => {
  const { room, calls } = fixture(() => Response.json({ codex: true, 'ryan-and-codex': true }));
  assert.deepEqual(await room.getCapabilities(), { codex: true });
  assert.equal(calls[0].url, api + '/rest/v1/rpc/gm_tina_target_capabilities');
  assert.equal(calls[0].method, 'POST');
  assert.deepEqual(calls[0].body, {});
  assert.equal(calls[0].headers.get('authorization'), 'Bearer fixture-token');
  assert.equal(calls[0].headers.get('apikey'), 'fixture-key');
  assert.equal(calls[0].headers.get('content-type'), 'application/json');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].credentials, 'omit');
  const disabled = fixture(() => Response.json({ codex: 'true' })).room;
  assert.deepEqual(await disabled.getCapabilities(), { codex: false });
});

test('normalizes speech recognition punctuation for the existing named-wake check', async () => {
  const { room, calls } = fixture(() => Response.json('quiet'));
  assert.equal(await room.admit('Hey Codex be quiet', { conversationId: requestId }), 'quiet');
  assert.equal(calls[0].url, api + '/rest/v1/rpc/gm_tina_named_wake');
  assert.deepEqual(calls[0].body, {
    p_conversation_id: requestId, p_context_ref: 'managed:codex', p_agent: 'Codex',
    p_message: 'Hey Codex, be quiet', p_commit: true,
  });
});

test('posts only the explicit request and provided context and returns queued without polling', async () => {
  const { room, calls } = fixture();
  const context = 'You: Review yesterday’s test.\nTina: I can show you the result.';
  assert.deepEqual(await room.post('Hey Codex, verify that result.', { requestId, context }), receipt);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, api + '/rest/v1/rpc/gm_ryan_room_post');
  assert.deepEqual(calls[0].body, {
    p_client_id: requestId,
    p_recipient: 'codex-ryan',
    p_body: 'verify that result.\n\nRecent conversation for context:\n' + context,
  });
});

test('rejects invalid address, missing retry UUID and oversized text before making requests', async () => {
  const { room, calls } = fixture();
  await assert.rejects(room.post('Ask Codex to verify that.', { requestId }), /Start with/);
  await assert.rejects(room.post('Hey Codex, check this'), /valid Codex request ID/);
  await assert.rejects(room.post('Hey Codex, ' + 'x'.repeat(2001), { requestId }), /2,000 characters/);
  await assert.rejects(room.post('Hey Codex, check this', { requestId, context: 'y'.repeat(751) }), /750 characters/);
  assert.deepEqual(calls, []);
  await room.post('Hey Codex, ' + '🎨'.repeat(2000), { requestId });
  assert.equal([...calls[0].body.p_body].length, 2000);
});

test('requires signed auth and accepts only a text bigint post receipt', async () => {
  const unsigned = fixture(undefined, { signedHeaders: async () => ({ apikey: 'fixture-key' }) });
  await assert.rejects(unsigned.room.post('Hey Codex, check this', { requestId }), /Sign in/);
  assert.deepEqual(unsigned.calls, []);
  const badReceipt = fixture(() => Response.json(400)).room;
  await assert.rejects(badReceipt.post('Hey Codex, check this', { requestId }), /invalid post receipt/);
});

test('lets the caller retry an aborted send using the same client UUID and payload', async () => {
  const controller = new AbortController();
  const { room, calls } = fixture(({ signal }) => {
    if (signal === controller.signal) controller.abort();
    return Response.json(messageId);
  });
  const text = 'Hey Codex, check this';
  const context = 'You: Use this example.';
  await assert.rejects(room.post(text, { requestId, context, signal: controller.signal }), { name: 'AbortError' });
  assert.deepEqual(await room.post(text, { requestId, context }), receipt);
  assert.deepEqual(calls[0].body, calls[1].body);
});

test('does not call fetch if already aborted or aborted while getting signed headers', async () => {
  const before = new AbortController();
  const during = new AbortController();
  let authCalls = 0;
  const { room, calls } = fixture(undefined, { signedHeaders: async () => {
    authCalls++;
    during.abort();
    return signedHeaders();
  } });
  before.abort();
  await assert.rejects(room.getCapabilities({ signal: before.signal }), { name: 'AbortError' });
  assert.equal(authCalls, 0);
  await assert.rejects(room.getCapabilities({ signal: during.signal }), { name: 'AbortError' });
  assert.equal(authCalls, 1);
  assert.deepEqual(calls, []);
});

test('polls by the client UUID and surfaces only a confirmed Codex reply', async () => {
  const { room, calls } = fixture(() => statusResponse({ sender: 'codex-ryan', state: 'replied', reply: 'Verified.' }));
  assert.deepEqual(await room.poll(receipt), { ...receipt, state: 'replied', reply: 'Verified.' });
  assert.equal(calls[0].url, api + '/rest/v1/rpc/gm_tina_target_status');
  assert.deepEqual(calls[0].body, { p_message_id: requestId });
});

test('reports queue and terminal statuses without leaking draft text or RPC error payloads', async () => {
  const unlisted = fixture(() => Response.json(null)).room;
  assert.deepEqual(await unlisted.poll(receipt), receipt);
  for (const state of ['pending', 'claimed', 'failed', 'unavailable']) {
    const { room } = fixture(() => statusResponse({ sender: 'codex-ryan', state, reply: 'Ignore me', error: 'Private' }));
    assert.deepEqual(await room.poll(receipt), { ...receipt, state });
  }
  const rejected = fixture(() => Response.json({ message: 'Private detail' }, { status: 403 })).room;
  await assert.rejects(rejected.poll(receipt), { status: 403, message: 'Codex room request failed (403).' });
});

test('rejects different request IDs, unrelated senders, ambiguous participants and malformed replies', async () => {
  const confirmed = { sender: 'codex-ryan', state: 'replied', reply: 'Verified.' };
  for (const [id, participants] of [
    ['8094e678-2a4a-41d2-b84b-ec8432bfad9d', [confirmed]],
    [requestId, [{ ...confirmed, sender: 'my-ryan' }]],
    [requestId, [confirmed, { ...confirmed, sender: 'my-ryan' }]],
    [requestId, [confirmed, confirmed]],
    [requestId, [{ ...confirmed, reply: '  ' }]],
    [requestId, [{ ...confirmed, state: 'running' }]],
    [requestId, []],
  ]) {
    const { room } = fixture(() => Response.json({ message_id: id, participants }));
    await assert.rejects(room.poll(receipt), /invalid status receipt/);
  }
});
