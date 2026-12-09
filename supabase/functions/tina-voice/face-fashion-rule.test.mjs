import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import { faceFashionIntent, loadFaceFashionIntent, verifiedFashionActivation } from './face-fashion-rule.ts';

const exact = faceFashionIntent;
const digest = (text) => createHash('sha256').update(text).digest('hex');
const conversation = 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
const headers = { authorization: 'Bearer fixture-owner', apikey: 'fixture-public' };
const baseUrl = 'https://private-db.fixture.invalid';

function activeRecord(body) {
  const evidence = { candidate_sha256: exact.candidate_sha256, report_sha256: exact.report_sha256 };
  return {
    status: 'active', subject: exact.subject, owner_scope: 'tina:face:owner', version: exact.version, body,
    source: {doc_id: exact.doc_id, doc_version: exact.doc_version, doc_md5: exact.doc_md5},
    ...evidence,
    sandy_review: {reviewer: 'Sandy', decision: 'clear', receipt: 'synthetic-review', ...evidence},
    owner_approval: {channel: 'text', decision: 'approve', turn_id: '9000000001', ...evidence},
    restore_point: {baseline_sha256: exact.baseline_sha256, receipt: 'synthetic-restore'},
    risk_note_receipt: 'synthetic-risk-note',
  };
}

test('activation requires the exact scope, version, digests, typed receipt, Sandy check, and restore point', async () => {
  const synthetic = 'A fixture body, unrelated to the private proposal.'.padEnd(535, ' ');
  const fixture = {...exact, body_sha256: digest(synthetic)};
  const approval = activeRecord(synthetic);
  const read = value => verifiedFashionActivation(JSON.stringify(value), fixture);
  assert.equal((await read(approval)).body, synthetic);
  for (const change of [
    {status: 'draft'},
    {version: 'v2'},
    {subject: 'tina:global:fashion-intent'},
    {owner_scope: 'tina:creative-room:owner'},
    {source: {...approval.source, doc_version: 2}},
    {candidate_sha256: '0'.repeat(64)},
    {report_sha256: '0'.repeat(64)},
    {sandy_review: {...approval.sandy_review, reviewer: 'Other'}},
    {sandy_review: {...approval.sandy_review, decision: 'clash'}},
    {owner_approval: {...approval.owner_approval, channel: 'voice'}},
    {owner_approval: {...approval.owner_approval, turn_id: 'unbound'}},
    {restore_point: {...approval.restore_point, baseline_sha256: '0'.repeat(64)}},
    {risk_note_receipt: undefined},
    {body: 'B' + synthetic.slice(1)},
  ]) assert.equal(await read({...approval, ...change}), undefined);
  assert.equal(await verifiedFashionActivation(JSON.stringify(approval), exact), undefined);
});

test('disabled and out-of-scope requests skip projection before any owner quiet lookup', async () => {
  const request = new Request('https://face.fixture.invalid', {headers});
  const scope = {
    agent: 'Tina', surface: 'face', spec: true, words: 'Let us work on fashion.', conversation,
  };
  const fetchBefore = globalThis.fetch;
  let network = 0;
  globalThis.fetch = async () => { network++; throw new Error('Unexpected quiet lookup'); };
  try {
    assert.equal(await loadFaceFashionIntent(undefined, baseUrl, request, scope), undefined);
    assert.equal(await loadFaceFashionIntent('undefined', baseUrl, request, scope), undefined);
    const config = JSON.stringify(activeRecord('x'.repeat(535)));
    for (const change of [
      {surface: 'creative-room'}, {agent: 'Codex'}, {spec: false}, {conversation: 'other'},
      {words: 'Switch to Inner Work.'},
    ]) assert.equal(await loadFaceFashionIntent(config, baseUrl, request, {...scope, ...change}), undefined);
    assert.equal(await loadFaceFashionIntent(config, baseUrl, request, scope), undefined);
    assert.equal(network, 0);
  } finally { globalThis.fetch = fetchBefore; }
});

const sourcePath = process.env.TINA_FASHION_PREACTIVATION_FIXTURE;
test('the actual Edge renders the exact private body only for the admitted Face path, including cold Fashion', {
  skip: !sourcePath && 'Supply the owner-only captured #573 fixture to check the exact private body.',
}, async () => {
  const {document} = JSON.parse(readFileSync(sourcePath, 'utf8'));
  const body = document.body.split('Proposed exact rule text\n\n')[1].split('\n\nSource:')[0];
  assert.equal(digest(body), exact.body_sha256);
  assert.equal(createHash('md5').update(document.body).digest('hex'), exact.doc_md5);
  const originalDeno = globalThis.Deno, originalFetch = globalThis.fetch;
  let handler, activation, quiet = 'reply', activeModes = [];
  const authority = {rule_no: 1031, body: 'Keep higher-priority rules.'};
  let core = [authority], generalRules;
  const prompts = [], quietReads = [], modeReads = [], requests = [];
  const providerVoice = [];
  const env = {SUPABASE_URL: baseUrl, SUPABASE_SERVICE_ROLE_KEY: 'fixture-private',
    ELEVENLABS_API_KEY: 'fixture-voice', FIREWORKS_API_KEY: 'fixture-model'};
  globalThis.Deno = {
    env: {get: key => key === 'TINA_FACE_FASHION_INTENT_ACTIVATION' ? activation : env[key]},
    serve: callback => { handler = callback; },
  };
  globalThis.fetch = async (url, init) => {
    requests.push(url);
    if (url.endsWith('/gm_tina_face_archive_input')) assert.fail('Quiet input reached the archive');
    if (url.endsWith('/gm_load_turn_svc')) return Response.json({core});
    if (url.endsWith('/gm_tina_voice_modes_v2')) {
      const scope = JSON.parse(init.body);
      modeReads.push(scope);
      if (init.headers.authorization !== headers.authorization || scope.p_conversation_id !== conversation) {
        return Response.json({}, {status: 403});
      }
      return Response.json({
        engine: 'shared-v2', active: activeModes, rules: [],
        ...(scope.p_surface === 'face' && generalRules && {general_rules: generalRules}),
      });
    }
    if (url.endsWith('/gm_tina_named_wake')) {
      if (init.headers.authorization !== headers.authorization) return Response.json({}, {status: 403});
      const check = JSON.parse(init.body);
      quietReads.push(check);
      if (quiet === 'hold' && check.p_commit && check.p_message.startsWith('Hey Tina,')) quiet = 'reply';
      return Response.json(quiet);
    }
    if (url.includes('/gm_agent_voices?')) return Response.json([]);
    if (url.endsWith('/gm_live_facts_svc')) return Response.json('');
    if (url.startsWith('https://api.fireworks.ai/')) {
      const input = JSON.parse(init.body);
      prompts.push(input.messages[0].content);
      return new Response('data: {"choices":[{"delta":{"content":"Fixture answer."}}]}\n\n');
    }
    if (url.startsWith('https://api.elevenlabs.io/')) {
      providerVoice.push(url);
      return new Response(null);
    }
    throw new Error('Unexpected fixture URL ' + url);
  };
  try {
    const entry = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
      .replace(/^import "jsr:[^"]+";$/m, '')
      .replaceAll(/from "(.\/[^"]+\.ts)"/g, (_, name) => 'from "' + new URL(name, import.meta.url).href + '"');
    await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(entry)));
    const send = async (flags = {}, identity = headers, expected = 'done') => {
      const previousPrompts = prompts.length, previousVoice = providerVoice.length;
      const response = await handler(new Request('https://face.fixture.invalid/?op=chat', {
        method: 'POST', headers: identity, body: JSON.stringify({
          agent: 'Tina', spec: true, mode_surface: 'face', dynamic_modes_pilot: true,
          mode_session: '00000000-0000-4000-8000-000000000001', conversation_id: conversation,
          message: 'Let us work on fashion.', ...flags,
        }),
      }));
      const events = await response.text();
      if (expected === 'quiet') {
        assert.equal(events, 'data: {"t":"quiet"}\n\n');
        assert.equal(prompts.length, previousPrompts);
        assert.equal(providerVoice.length, previousVoice);
        return;
      }
      assert.match(events, /"t":"done"/);
      return prompts.at(-1);
    };
    const baseline = await send();
    const baselineRequests = requests.splice(0).sort();
    assert.ok(!baseline.includes(body));
    assert.equal(quietReads.length, 0);
    generalRules = [{rule_no: 2242, version: 'v1', body: 'Canonical general fixture.'}];
    const modeReadsBeforeGeneral = modeReads.length;
    const disabledWithGeneral = await send();
    assert.ok(disabledWithGeneral.includes('RULE 2242 [v1]') && !disabledWithGeneral.includes(body));
    assert.equal(quietReads.length, 0);
    assert.equal(modeReads.length, modeReadsBeforeGeneral + 1);
    assert.deepEqual(requests.splice(0).sort(), baselineRequests);
    generalRules = undefined;
    activation = JSON.stringify(activeRecord(body));
    const enabled = await send();
    assert.ok(enabled.includes(body));
    assert.ok(enabled.indexOf('RULE 1031') < enabled.indexOf(body));
    assert.equal(quietReads[0].p_context_ref, 'face-preview');
    assert.equal(quietReads[0].p_commit, false);
    assert.ok((await send({message: 'What should I wear?'})).includes(body));
    assert.ok((await send({message: 'Help me style this look.'})).includes(body));
    assert.ok(!(await send({message: 'Help dress this wound.'})).includes(body));
    activeModes = [{name:'creative_fashion_engine', version:'v1'}];
    const engine = await send({message: 'Hoodie mode.'});
    assert.ok(engine.includes(body) && engine.includes('creative_fashion_engine · v1'));
    activeModes = [{name:'quiet', version:'v1'}];
    await send({commit_room_turn: true, room_input: 'text'}, headers, 'quiet');
    activeModes = [];
    core = [authority, {rule_no: String(exact.rule_no), body: 'Resident rule with the same ID.'}];
    const collision = await send();
    assert.ok(!collision.includes(body) && collision.includes('Resident rule with the same ID.'));
    core = [authority];
    generalRules = [{rule_no: exact.rule_no, body: 'Canonical general rule with the same ID.'}];
    const generalCollision = await send();
    assert.ok(!generalCollision.includes(body) && generalCollision.includes('Canonical general rule with the same ID.'));
    assert.equal(generalCollision.split(`RULE ${exact.rule_no} `).length, 2);
    generalRules = undefined;
    assert.ok(!(await send({mode_surface: 'creative-room'})).includes(body));
    assert.ok(!(await send({agent: 'Codex'})).includes(body));
    assert.ok(!(await send({message: 'Switch to Inner Work.'})).includes(body));
    assert.ok(!(await send({}, {...headers, authorization: 'Bearer fixture-guest'})).includes(body));
    assert.ok(!(await send({conversation_id: '00000000-0000-4000-8000-000000000002'})).includes(body));
    quiet = 'hold';
    const modeReadsBeforeHold = modeReads.length;
    await send({commit_room_turn: true, room_input: 'text'}, headers, 'quiet');
    assert.equal(modeReads.length, modeReadsBeforeHold);
    const named = await send({message: 'Hey Tina, let us work on fashion.'});
    assert.ok(named.includes(body));
    assert.equal(quietReads.at(-1).p_commit, true);
    activation = undefined;
    assert.equal(await send(), baseline);
    assert.equal(quietReads.length, 9);
    assert.ok(modeReads.some(read => read.p_surface === 'creative-room'));
  } finally { globalThis.Deno = originalDeno; globalThis.fetch = originalFetch; }
});
