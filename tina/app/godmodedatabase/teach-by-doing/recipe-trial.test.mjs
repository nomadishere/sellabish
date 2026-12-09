import assert from 'node:assert/strict';
import test from 'node:test';
import { bindRecipeTrial } from './recipe-trial.mjs';

const uuid = id => '00000000-0000-4000-8000-' + String(id).padStart(12, '0');
const source = { title: 'Review payroll notes', priority: 'normal', reviewed: false };
const change = { title: 'Review corrected notes', priority: 'high', reviewed: true };
const recipe = { name: 'Review notes', version: 'v2', source_ref: 'teach-by-doing/synthetic-review-card@v1#' + uuid(50),
  steps: [{ action: 'rename', value: change.title }, { action: 'priority', value: 'high' }, { action: 'reviewed', value: true }] };

class Element {
  listeners = {};
  hidden = false;
  disabled = false;
  textContent = '';
  value = '';
  addEventListener(method, listener) { this.listeners[method] = listener; }
  async send(method) {
    this.listeners[method]();
    await new Promise(setImmediate);
  }
}

function fixture(options = {}) {
  let token = 'fixture-a';
  let revision = 0;
  let card = source;
  let checkpoint = null;
  let id = 1;
  const calls = [];
  const events = new Map();
  const elements = new Map();
  const getElementById = key => {
    if (!elements.has(key)) elements.set(key, new Element());
    return elements.get(key);
  };
  const trial = bindRecipeTrial({
    document: { getElementById },
    currentToken: () => token,
    describe: value => [value.title, value.priority, value.reviewed].join(' · '),
    nextId: () => uuid(id++),
    async call(signed, input) {
      assert.equal(signed, token);
      calls.push(input);
      const action = input.p_action;
      if (action === 'read') return { revision, card, checkpoint };
      if (action.startsWith('preview_')) {
        const operation = action.slice(8), undo = operation === 'undo';
        if (options.previewGate) await options.previewGate;
        return {
          status: 'preview', event_id: input.p_event_id, operation, name: input.p_checkpoint_name,
          target_checkpoint_id: input.p_target_checkpoint_id ?? null, current_revision: revision,
          recipe: input.p_recipe ?? null, before: card, after: undo ? source : change,
          sha256: (undo ? 'b' : 'a').repeat(64),
        };
      }
      const old = events.get(input.p_event_id);
      if (old) return { status: 'replayed', ...old };
      if (options.stale) {
        card = { ...source, title: 'New saved revision' };
        revision++;
        throw Object.assign(new Error('Stale'), { code: '40001' });
      }
      revision++;
      card = action === 'undo' ? source : change;
      checkpoint = action === 'undo' ? null : { event_id: input.p_event_id, name: input.p_checkpoint_name, revision };
      const receipt = { event_id: input.p_event_id, revision, card, is_current: true };
      events.set(input.p_event_id, receipt);
      if (options.loseFirstCommit) throw new Error('Lost response');
      return { status: 'recorded', ...receipt };
    },
  });
  const element = id => getElementById('trial-' + id);
  return {
    element, calls, events, trial,
    changeToken(next) { token = next; },
    replaceCheckpoint(next) { revision = next.revision; card = next.card; checkpoint = next.checkpoint; },
  };
}

async function begin(f) {
  await f.trial.open('fixture-a', recipe);
  f.element('name').value = 'July review';
  await f.element('name').send('input');
  await f.element('preview-apply').send('click');
}

test('the owner sees current, proposed, and verified restored fields under the same named checkpoint', async () => {
  const f = fixture();
  await begin(f);
  assert.equal(f.element('preview-name').textContent, 'July review');
  assert.equal(f.element('before').textContent, 'Review payroll notes · normal · false');
  assert.equal(f.element('after').textContent, 'Review corrected notes · high · true');
  assert.equal(f.events.size, 0);
  await f.element('commit').send('click');
  assert.equal(f.element('status').textContent, 'Committed and verified at revision 1.');
  assert.equal(f.element('preview').hidden, true);
  await f.element('preview-undo').send('click');
  assert.equal(f.element('commit').textContent, 'Undo batch');
  assert.equal(f.element('after').textContent, 'Review payroll notes · normal · false');
  assert.equal(f.events.size, 1);
  await f.element('commit').send('click');
  assert.equal(f.element('status').textContent, 'Restored and verified at revision 2.');
  assert.equal(f.element('card').textContent, 'Revision 2 · Review payroll notes · normal · false');
  assert.deepEqual(f.calls.map(call => call.p_action), ['read', 'preview_apply', 'apply', 'read', 'preview_undo', 'undo', 'read']);
  assert.equal(f.calls[4].p_target_checkpoint_id, f.calls[1].p_event_id);
  assert.equal(f.calls[5].p_preview_sha256, 'b'.repeat(64));
});

test('stale responses clear the preview and refresh the current revision', async () => {
  const f = fixture({ stale: true });
  await begin(f);
  await f.element('commit').send('click');
  assert.equal(f.element('preview').hidden, true);
  assert.match(f.element('status').textContent, /saved card changed/i);
  assert.match(f.element('card').textContent, /Revision 1 · New saved revision/i);
  assert.equal(f.events.size, 0);
});

test('a lost receipt retries the same event and preview without a duplicate append', async () => {
  const f = fixture({ loseFirstCommit: true });
  await begin(f);
  await f.element('commit').send('click');
  assert.equal(f.element('preview').hidden, false);
  assert.match(f.element('status').textContent, /Retry this same preview/);
  await f.element('commit').send('click');
  const commits = f.calls.filter(call => call.p_action === 'apply');
  assert.deepEqual(commits[0], commits[1]);
  assert.equal(f.events.size, 1);
  assert.match(f.element('status').textContent, /verified at revision 1/);
});

test('an edited recipe or changed signed session discards late preview data', async () => {
  for (const change of ['edit', 'session']) {
    let release;
    const previewGate = new Promise(resolve => { release = resolve; });
    const f = fixture({ previewGate });
    await begin(f);
    if (change === 'edit') f.trial.setRecipe();
    else {
      f.changeToken('fixture-b');
      f.trial.close();
    }
    release();
    await new Promise(setImmediate);
    assert.equal(f.element('preview').hidden, true);
    assert.equal(f.element('after').textContent, '');
    if (change === 'session') assert.equal(f.element('card').textContent, '');
    assert.equal(f.events.size, 0);
  }
});

test('the room command freshly reads the exact named batch and requests a preview without committing', async () => {
  const f = fixture();
  await f.trial.open('fixture-a', recipe);
  f.replaceCheckpoint({revision: 7, card: change, checkpoint: {event_id: uuid(21), name: 'A later owner batch', revision: 7}});
  await f.trial.previewCurrentUndo();
  assert.deepEqual(f.calls.map(call => call.p_action), ['read', 'read', 'preview_undo']);
  assert.equal(f.calls[2].p_target_checkpoint_id, uuid(21));
  assert.equal(f.calls[2].p_checkpoint_name, 'A later owner batch');
  assert.equal(f.element('preview-name').textContent, 'A later owner batch');
  assert.equal(f.element('before').textContent, 'Review corrected notes · high · true');
  assert.equal(f.element('after').textContent, 'Review payroll notes · normal · false');
  assert.equal(f.events.size, 0);
});

test('the room command reads without sending a preview if there is no current checkpoint', async () => {
  const f = fixture();
  await f.trial.open('fixture-a', recipe);
  await f.trial.previewCurrentUndo();
  assert.deepEqual(f.calls.map(call => call.p_action), ['read', 'read']);
  assert.equal(f.element('preview').hidden, true);
  assert.equal(f.element('status').textContent, 'There is no saved batch to undo.');
});
