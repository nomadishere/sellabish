import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const ownerHeaders = { authorization: 'Bearer fixture-owner', apikey: 'fixture-publishable' };
const room = 'da93f4e2-21d9-4044-89fc-a80b279c6a36';

test('deterministic Edge undo archives the exact signed input and Tina reply once without spending or restoring', async () => {
  const previousDeno = globalThis.Deno, previousFetch = globalThis.fetch;
  let handler, quiet = false, failReply = false;
  const visits = [], inputs = new Map(), replies = new Map();
  globalThis.Deno = {
    env: { get: key => ({ SUPABASE_URL: 'https://db.fixture.invalid', SUPABASE_SERVICE_ROLE_KEY: 'fixture-service' })[key] },
    serve: callback => { handler = callback; },
  };
  globalThis.fetch = async (url, init) => {
    const path = new URL(url).pathname;
    const name = path.split('/').at(-1);
    assert.equal(new URL(url).origin, 'https://db.fixture.invalid');
    const body = JSON.parse(init.body);
    visits.push(name);
    assert.equal(body.p_conversation_id, room);
    if (name === 'gm_tina_named_wake') {
      assert.equal(body.p_context_ref, 'face-preview');
      assert.equal(body.p_agent, 'Tina');
      const named = /^hey tina,/i.test(body.p_message);
      assert.equal(body.p_commit, named);
      if (init.headers.authorization !== ownerHeaders.authorization) return Response.json({}, {status: 403});
      if (quiet && named && body.p_commit) quiet = false;
      return Response.json(quiet ? 'hold' : 'reply');
    }
    if (name === 'gm_tina_face_archive_input') {
      assert.equal(init.headers.authorization, ownerHeaders.authorization);
      const existing = inputs.get(body.p_request_id);
      if (existing) {
        assert.equal(existing.p_words, body.p_words);
        assert.equal(existing.p_channel, body.p_channel);
        return Response.json({input_id: existing.input_id, duplicate: true, ...replies.get(body.p_request_id)});
      }
      const input_id = String(inputs.size + 100);
      inputs.set(body.p_request_id, {...body, input_id});
      return Response.json({input_id, duplicate: false});
    }
    if (name === 'gm_tina_face_archive_reply') {
      assert.equal(init.headers.Authorization, 'Bearer fixture-service');
      assert.equal(body.p_input_id, inputs.get(body.p_request_id)?.input_id);
      assert.match(body.p_words, /review the preview and confirm there/);
      assert.doesNotMatch(body.p_words, /already restored|untrusted caller/);
      if (failReply) return Response.json({}, {status: 503});
      assert.equal(replies.has(body.p_request_id), false);
      const stored = {reply: body.p_words, reply_id: String(200 + replies.size)};
      replies.set(body.p_request_id, stored);
      return Response.json({reply_id: stored.reply_id});
    }
    throw new Error('Unexpected provider or execution route ' + name);
  };
  try {
    const entry = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
      .replace(/^import "jsr:[^"]+";$/m, '')
      .replaceAll(/from "(.\/[^"]+\.ts)"/g, (_, name) => 'from "' + new URL(name, import.meta.url).href + '"');
    await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(entry)));
    const undo = (body, headers = ownerHeaders) => handler(new Request('https://voice.fixture.invalid?op=recipe-undo-preview', {
      method: 'POST', headers, body: JSON.stringify(body),
    }));
    const typed = {message: 'Undo that batch.', source: 'typed', request_id: uuid(1), reply: 'untrusted caller'};
    const first = await undo(typed);
    assert.equal(first.status, 200);
    const firstReceipt = await first.json();
    assert.equal(firstReceipt.request_id, typed.request_id);
    assert.equal(firstReceipt.input_id, '100');
    assert.equal(firstReceipt.reply_id, '200');
    assert.equal(inputs.get(typed.request_id).p_words, typed.message);
    assert.equal(inputs.get(typed.request_id).p_channel, 'text');
    assert.deepEqual(await (await undo(typed)).json(), firstReceipt);
    assert.equal(inputs.size, 1);
    assert.equal(replies.size, 1);

    const voice = {message: 'Hey Tina, undo that batch.', source: 'named-wake', request_id: uuid(2)};
    failReply = true;
    assert.equal((await undo(voice)).status, 503);
    assert.equal(inputs.size, 2);
    assert.equal(replies.size, 1);
    failReply = false;
    assert.equal((await undo(voice)).status, 200);
    assert.equal(inputs.get(voice.request_id).p_channel, 'voice');
    assert.equal(inputs.size, 2);
    assert.equal(replies.size, 2);

    const directMic = {message: 'undo that batch', source: 'push-to-talk', request_id: uuid(3)};
    assert.equal((await undo(directMic)).status, 200);
    assert.equal(inputs.get(directMic.request_id).p_channel, 'voice');
    for (const input of [
      {...voice, message: 'undo that batch', request_id: uuid(4)},
      {...voice, source: 'ambient', request_id: uuid(5)},
      {...typed, message: 'Undo that batch and send it', request_id: uuid(6)},
    ]) assert.equal((await undo(input)).status, 400);
    assert.equal((await undo({...typed, request_id: uuid(7)}, {...ownerHeaders, authorization: 'Bearer guest'})).status, 403);
    quiet = true;
    assert.deepEqual(await (await undo({...typed, request_id: uuid(8)})).json(), {ok: true, quiet: true});
    assert.equal((await undo({...voice, request_id: uuid(9)})).status, 200);
    assert.equal(quiet, false);
    assert.deepEqual([...new Set(visits)], ['gm_tina_named_wake', 'gm_tina_face_archive_input', 'gm_tina_face_archive_reply']);
    assert.equal(inputs.size, 4);
    assert.equal(replies.size, 4);
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.Deno = previousDeno;
  }
});
