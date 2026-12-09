import test from 'node:test';
import assert from 'node:assert/strict';
import { createHeldDraft, holdDraft, readHeldDraft, reference, sample, verifySample } from '../rehearsal.mjs';

const owner = '75ecd23e-68f0-420c-8655-fd9c5fd9496a';
const synthetic = () => ({
  moments: [{ atMs: 4500, note: 'Quiet comparison' }, { atMs: 3500, note: 'Voiced moment' }],
  critic: { reviewer: 'Codex', source: 'Independent local fixture', note: 'Head position is almost constant.' },
  selectedEdit: { atMs: 4500, body: '  Subtle movement from 04.419 to 04.889.\nKeep mouth timing.  ' },
});

test('binds exact copy and critic provenance to the selected moment and immutable media', () => {
  const input = synthetic();
  const held = createHeldDraft(input);
  assert.deepEqual(held.moments.map(moment => moment.atMs), [3500, 4500]);
  assert.deepEqual(held.critic, input.critic);
  assert.deepEqual(held.selectedEdit, input.selectedEdit);
  assert.equal(held.reference, reference);
  assert.equal(held.sample, sample);
  assert.equal(held.state, 'held');
  assert.throws(() => createHeldDraft({ ...input, selectedEdit: { atMs: 3510, body: 'Elsewhere' } }), /marked moment/);
  assert.throws(() => createHeldDraft({ ...input, critic: { ...input.critic, reviewer: 'Woz' } }), /separate reviewer/);
  assert.throws(() => createHeldDraft({ ...input, critic: { ...input.critic, source: ' ' } }), /separate reviewer/);
  assert.throws(() => createHeldDraft({ ...input, moments: [input.moments[0], input.moments[0]] }), /distinct times/);
  assert.throws(() => createHeldDraft({ ...input, moments: [{ atMs: 5293, note: 'Past the end' }] }), /distinct times/);
});

test('private create, duplicate retry and readback never update or use the shared Ideas route', async () => {
  const entries = new Map();
  const requests = [];
  const request = async (route, options) => {
    requests.push([route, options?.method || 'GET']);
    const name = route.split('/').at(-1);
    if (options?.method === 'POST') {
      assert.equal(options.headers['x-upsert'], 'false');
      assert.ok(route.startsWith('/storage/v1/object/tina-private-creative-rehearsals/' + owner + '/creative-rehearsals/'));
      if (entries.has(name)) return Response.json({ statusCode: '409', error: 'Duplicate' }, { status: 400 });
      entries.set(name, options.body);
      return Response.json({ Key: name });
    }
    assert.ok(route.startsWith('/storage/v1/object/authenticated/tina-private-creative-rehearsals/' + owner + '/creative-rehearsals/'));
    return entries.has(name) ? new Response(entries.get(name)) : new Response(null, { status: 404 });
  };
  const access = { owner, request };
  const first = await holdDraft(access, synthetic());
  assert.match(first.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(first.draft, createHeldDraft(synthetic()));
  assert.deepEqual(first, await holdDraft(access, synthetic()));
  assert.equal(entries.size, 1);
  assert.deepEqual(requests.map(([, verb]) => verb), ['POST', 'GET', 'POST', 'GET']);
  await assert.rejects(readHeldDraft({ owner: '../alex', request }, first.digest), /Verified owner/);
  entries.set(first.digest + '.json', new Blob(['corrupted']));
  await assert.rejects(readHeldDraft(access, first.digest), /checksum/);
});

test('rejects files whose bytes do not match the pinned rehearsal sample', async () => {
  await assert.rejects(verifySample(new Blob(['other material'])), /exact greeting preview/);
});
