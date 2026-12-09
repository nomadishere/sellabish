import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createApproachComparison } from './approach-comparison.mjs';
import { comparisonTask, readTaskmasterComparisons } from './taskmaster-comparison.mjs';

const uuid = value => '00000000-0000-4000-8000-' + String(value).padStart(12, '0');
const owner = { ownerId: uuid(1), roomId: uuid(2) };
const comparisonId = uuid(3);
const brief = {
  id: 'bike-fix-day', version: 'v3', prompt: 'Design a one-screen notice for a fictional bike workshop.',
  references: [{ id: 'schedule', version: 'v2', label: 'Saturday 10 to noon at Maple Hall' }],
  checklist: [{ id: 'schedule', version: 'v2', text: 'Preserve the exact schedule and venue.' }],
};
const receipt = async options => {
  const controller = await createApproachComparison({
    ...owner, comparisonId, brief,
    assignments: [{ agentId: uuid(4), label: 'A', requestId: uuid(5) }, { agentId: uuid(6), label: 'B', requestId: uuid(7) }],
    reviewer: { agentId: uuid(8), label: 'Reviewer' },
  });
  const { briefDigest } = controller.binding;
  const draftFor = (slot, strategy, number) => {
    const requestId = uuid(number + 10);
    return {
      id: uuid(number), request_id: requestId, kind: 'taskmaster',
      task: 'tina-compare-v1 ' + JSON.stringify({ comparisonId, slot, brief, strategy }),
      taskmaster: {
        successor_id: String(number), comparison_worker: uuid(number + 20),
        state: 'completed', verification: 'verified', turn_id: uuid(number + 30), verification_turn: uuid(number + 40),
        verified_at: '2026-12-08T23:40:00Z',
        result: JSON.stringify({
          comparisonId, slot, briefDigest, requestId, version: 'v1', summary: strategy + ' preserves the time and venue.',
        }),
      },
    };
  };
  const a = draftFor('A', 'Checklist first', 51);
  const b = draftFor('B', 'Primary action first', 52);
  const [current] = await readTaskmasterComparisons([a, b], owner);
  const inputs = current.approaches.map(({ versionId, sourceId }) => ({ versionId, sourceId }));
  const review = draftFor('review', 'Independent review', 53);
  review.task = 'tina-compare-v1 ' + JSON.stringify({ comparisonId, slot: 'review', briefDigest, inputs });
  review.taskmaster.result = JSON.stringify({
    comparisonId, slot: 'review', briefDigest, requestId: review.request_id, inputs,
    findings: [{ id: 'schedule', text: 'Both drafts preserve the times and venue.' }],
  });
  return { a, b, review, ordinary: { ...a, task: 'Verify the Talk to Tina release.' }, ...options };
};

test('renders two exact assigned results and their independently bound review from the owner work-draft feed', async () => {
  const { a, b, review, ordinary } = await receipt();
  assert.equal(comparisonTask(ordinary), undefined);
  const [comparison] = await readTaskmasterComparisons([ordinary, review, b, a], owner);
  assert.equal(comparison.brief.version, 'v3');
  assert.deepEqual(comparison.approaches.map(approach => approach.state), ['ready', 'ready']);
  assert.equal(comparison.approaches[0].sourceId, 'taskmaster-51:' + a.taskmaster.verification_turn);
  assert.equal(comparison.approaches[1].sourceId, 'taskmaster-52:' + b.taskmaster.verification_turn);
  assert.equal(comparison.review.sourceId, 'taskmaster-53:' + review.taskmaster.verification_turn);
  assert.deepEqual(comparison.review.findings, [{
    criterion: brief.checklist[0].text, text: 'Both drafts preserve the times and venue.',
  }]);
});

test('ordinary receipts, mismatched briefs, duplicate lanes, and shared workers cannot form a pair', async () => {
  const { a, b, review, ordinary } = await receipt();
  assert.deepEqual(await readTaskmasterComparisons([ordinary, review], owner), []);
  assert.deepEqual(await readTaskmasterComparisons([a, b, { ...b, id: uuid(99) }], owner), []);
  const sharedWorker = { ...b, taskmaster: { ...b.taskmaster, comparison_worker: a.taskmaster.comparison_worker } };
  assert.deepEqual(await readTaskmasterComparisons([a, sharedWorker, review], owner), []);
  const copiedResult = { ...b, taskmaster: { ...b.taskmaster, turn_id: a.taskmaster.turn_id } };
  const copiedVerification = { ...b, taskmaster: { ...b.taskmaster, verification_turn: a.taskmaster.verification_turn } };
  assert.deepEqual(await readTaskmasterComparisons([a, copiedResult, review], owner), []);
  assert.deepEqual(await readTaskmasterComparisons([a, copiedVerification, review], owner), []);
  const changed = { ...b, task: b.task.replace('"v3"', '"v4"') };
  assert.deepEqual(await readTaskmasterComparisons([a, changed, review], owner), []);
});

test('changed output, changed request, and changed brief reject stale evidence', async () => {
  const { a, b, review } = await receipt();
  const editedResult = { ...a, taskmaster: { ...a.taskmaster, result: a.taskmaster.result.replace('preserves', 'includes') } };
  const [edited] = await readTaskmasterComparisons([editedResult, b, review], owner);
  assert.deepEqual(edited.approaches.map(approach => approach.state), ['ready', 'ready']);
  assert.equal(edited.review, undefined);
  const wrongRequest = { ...a, request_id: uuid(98) };
  const [wrong] = await readTaskmasterComparisons([wrongRequest, b, review], owner);
  assert.deepEqual(wrong.approaches.map(approach => approach.state), ['pending', 'ready']);
  assert.equal(wrong.review, undefined);
  const [revised] = await readTaskmasterComparisons(
    [a, b].map(draft => ({ ...draft, task: draft.task.replace('"v3"', '"v4"') })), owner,
  );
  assert.deepEqual(revised.approaches.map(approach => approach.state), ['pending', 'pending']);
});

test('accepts the dispatcher review-chat suffix without accepting loose or truncated verification text', async () => {
  const { a, b, review } = await receipt();
  const append = (draft, ending) => ({
    ...draft, taskmaster: { ...draft.taskmaster, result: draft.taskmaster.result + ending },
  });
  const exactSuffix = ' Review chat: ' + uuid(80);
  const [wrapped] = await readTaskmasterComparisons([a, b, review].map(row => append(row, exactSuffix)), owner);
  assert.deepEqual(wrapped.approaches.map(approach => approach.state), ['ready', 'ready']);
  assert.equal(wrapped.review.sourceId, 'taskmaster-53:' + review.taskmaster.verification_turn);
  for (const extra of [' Review chat: incomplete', exactSuffix + ' additional text']) {
    const [rejected] = await readTaskmasterComparisons([append(a, extra), b], owner);
    assert.deepEqual(rejected.approaches.map(approach => approach.state), ['pending', 'ready']);
  }
  const truncated = { ...a, taskmaster: { ...a.taskmaster, result: a.taskmaster.result.slice(0, -2) + exactSuffix } };
  const [incomplete] = await readTaskmasterComparisons([truncated, b], owner);
  assert.deepEqual(incomplete.approaches.map(approach => approach.state), ['pending', 'ready']);
});

test('failures, incomplete proofs, and a non-independent reviewer stay explicit', async () => {
  const { a, b, review } = await receipt();
  const failed = { ...a, taskmaster: { ...a.taskmaster, state: 'failed' } };
  const incomplete = { ...b, taskmaster: { ...b.taskmaster, turn_id: undefined } };
  const [missing] = await readTaskmasterComparisons([failed, incomplete], owner);
  assert.deepEqual(missing.approaches.map(approach => approach.state), ['failed', 'pending']);
  assert.match(missing.approaches[1].pendingText, /awaiting verification/i);
  const reusedReviewer = { ...review, taskmaster: { ...review.taskmaster, comparison_worker: b.taskmaster.comparison_worker } };
  const [unreviewed] = await readTaskmasterComparisons([a, b, reusedReviewer], owner);
  assert.equal(unreviewed.review, undefined);
  const reusedTurn = { ...review, taskmaster: { ...review.taskmaster, verification_turn: b.taskmaster.verification_turn } };
  const [unverifiedReview] = await readTaskmasterComparisons([a, b, reusedTurn], owner);
  assert.equal(unverifiedReview.review, undefined);
  assert.deepEqual(await readTaskmasterComparisons([a, b, review], { ...owner, ownerId: '' }), []);
});

test('the actual room hook refuses delayed compare data after a token change and clears on stop', async () => {
  const source = readFileSync(new URL('./face.mjs', import.meta.url), 'utf8');
  const scoped = source.slice(source.indexOf('let comparisonRead'), source.indexOf('function verifiedTaskmasterResult'));
  let token = 'fixture-token-one';
  let release;
  const comparisonPanel = {
    hidden: true, children: [],
    replaceChildren(...children) { this.children = children; },
  };
  const context = vm.createContext({
    comparisonPanel,
    readSession: () => ({ a: token }),
    workDraftSessionMatches: value => value === token,
    conversationOwner: owner.ownerId, conversationId: owner.roomId, modeSession: uuid(33),
    output: {},
    document: { hidden: false, createElement: () => ({}) },
    comparisonTask,
    readTaskmasterComparisons: () => new Promise(resolve => { release = resolve; }),
    renderApproachComparison: (node, view) => { node.view = view; },
  });
  vm.runInContext(scoped, context);
  const { a, b } = await receipt();
  const stale = context.showRoomComparisons([a, b], token);
  token = 'fixture-token-two';
  release(['stale comparison']);
  await stale;
  assert.equal(comparisonPanel.hidden, true);
  assert.deepEqual(comparisonPanel.children, []);

  const current = context.showRoomComparisons([a, b], token);
  release(['current comparison']);
  await current;
  assert.equal(comparisonPanel.hidden, false);
  assert.equal(comparisonPanel.children[0].view, 'current comparison');
  context.clearRoomComparisons();
  assert.equal(comparisonPanel.hidden, true);
  assert.deepEqual(comparisonPanel.children, []);
});
