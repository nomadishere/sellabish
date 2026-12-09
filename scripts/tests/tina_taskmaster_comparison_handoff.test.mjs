import assert from 'node:assert/strict';
import test from 'node:test';
import { planTaskmasterComparison } from '../tina_taskmaster_comparison_handoff.mjs';
import { readTaskmasterComparisons } from '../../tina/app/godmodedatabase/simli-test/taskmaster-comparison.mjs';

const id = number => '00000000-0000-4000-8000-' + String(number).padStart(12, '0');
const manifest = {
  ownerId: id(1), roomId: id(2), comparisonId: id(3), runId: '5',
  brief: {
    id: 'bike-workshop', version: 'v3', prompt: 'Draft a notice for the fictional bike workshop.',
    references: [{ id: 'schedule', version: 'v2', label: 'Saturday 10 to noon at Maple Hall' }],
    checklist: [{ id: 'schedule', version: 'v2', text: 'Keep the scheduled time and venue.' }],
  },
  A: { requestId: id(11), workerId: id(21), strategy: 'Checklist first', layer: 1, managerSlot: 2 },
  B: { requestId: id(12), workerId: id(22), strategy: 'Primary action first', layer: 1, managerSlot: 3 },
  review: { requestId: id(13), workerId: id(23), layer: 2, managerSlot: 1 },
};
const empty = () => ({ drafts: [], successors: [] });
const taskData = scope => JSON.parse(scope.slice('tina-compare-v1 '.length));

function fixtureSave(snapshots, { saveDraft }, number) {
  snapshots.drafts.push({
    id: id(number), request_id: saveDraft.p_request_id,
    kind: saveDraft.p_kind, task: saveDraft.p_task,
  });
}

function fixtureRegister(snapshots, { admissionAfterApproval: args }, successorId) {
  const successor = {
    id: String(successorId), run_id: args.p_run, layer: args.p_layer, slot: args.p_slot,
    thread_id: args.p_thread, scope: args.p_scope, approval_ref: args.p_approval,
    approved_at: '2026-12-08T23:00:00Z', state: 'waiting',
  };
  snapshots.successors.push(successor);
  return successor;
}

function fixtureLink(snapshots, { link }, result) {
  const draft = snapshots.drafts.find(row => row.id === link.p_draft_id);
  const successor = snapshots.successors.find(row => row.id === link.p_successor_id);
  const number = Number(successor.id);
  const { comparisonId, slot, requestId, briefDigest } = taskData(draft.task);
  const payload = JSON.stringify({ comparisonId, slot, requestId, briefDigest, ...result }) +
    ' Review chat: ' + id(number + 300);
  assert.ok([...payload].length <= 900);
  successor.state = 'completed';
  draft.taskmaster = {
    successor_id: successor.id, comparison_worker: successor.thread_id, state: 'completed',
    verification: 'verified', turn_id: id(number + 100), verification_turn: id(number + 200),
    verified_at: '2026-12-08T23:40:00Z', result: payload,
  };
}

async function completedApproaches() {
  const snapshots = empty();
  const draftPlan = await planTaskmasterComparison(manifest, snapshots);
  draftPlan.approaches.forEach((lane, index) => fixtureSave(snapshots, lane, index + 51));
  const admissionPlan = await planTaskmasterComparison(manifest, snapshots);
  admissionPlan.approaches.forEach((lane, index) => fixtureRegister(snapshots, lane, index + 61));
  const linkPlan = await planTaskmasterComparison(manifest, snapshots);
  linkPlan.approaches.forEach((lane, index) => fixtureLink(snapshots, lane, {
    version: 'v' + (index + 1), summary: 'Fictional approach ' + lane.slot + ' preserves the schedule and venue.',
  }));
  return snapshots;
}

test('prepares two canonical draft saves with stable retry IDs and holds the third assignment', async () => {
  const snapshots = empty();
  const plan = await planTaskmasterComparison(manifest, snapshots);
  assert.deepEqual(plan, await planTaskmasterComparison(manifest, snapshots));
  assert.deepEqual(snapshots, empty());
  assert.deepEqual(plan.approaches.map(lane => lane.state), ['save-draft', 'save-draft']);
  const scopes = plan.approaches.map(lane => taskData(lane.saveDraft.p_task));
  assert.deepEqual(scopes.map(scope => scope.brief), [manifest.brief, manifest.brief]);
  assert.deepEqual(scopes.map(scope => scope.briefDigest), [plan.briefDigest, plan.briefDigest]);
  assert.deepEqual(scopes.map(scope => scope.requestId), [manifest.A.requestId, manifest.B.requestId]);
  assert.ok(scopes.every(scope => scope.verification.includes('VERIFIED:')));
  assert.equal(plan.reviewer.state, 'waiting-for-exact-approaches');
  await assert.rejects(planTaskmasterComparison({ ...manifest, review: { ...manifest.review, workerId: manifest.A.workerId } }, snapshots), /distinct/i);
  await assert.rejects(planTaskmasterComparison({ ...manifest, brief: { ...manifest.brief, prompt: 'a'.repeat(1900) } }, snapshots), /2,000/);
});

test('recovers an admitted successor by its exact approval and never suggests another admission on retry', async () => {
  const snapshots = empty();
  const { approaches: initial } = await planTaskmasterComparison(manifest, snapshots);
  fixtureSave(snapshots, initial[0], 51);
  const { approaches: [pending] } = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(pending.state, 'owner-approval-required');
  assert.equal(pending.admissionAfterApproval.p_approval, 'tina-voice-taskmaster-v1:' + [manifest.ownerId, manifest.roomId, id(51)].join(':'));
  const successor = fixtureRegister(snapshots, pending, 61);
  const { approaches: [registered] } = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(registered.state, 'link-registered');
  assert.deepEqual(registered.link, { p_conversation_id: manifest.roomId, p_draft_id: id(51), p_successor_id: '61' });
  assert.equal(registered.admissionAfterApproval, undefined);
  fixtureLink(snapshots, registered, { version: 'v1', summary: 'Fixture result.' });
  const { approaches: [linked] } = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(linked.state, 'linked');
  assert.equal(linked.link, undefined);
  successor.approval_ref = 'unrelated-owner-approval';
  const { approaches: [conflict] } = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(conflict.state, 'blocked');
  assert.equal(conflict.link, undefined);
  snapshots.successors = [];
  const hidden = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(hidden.approaches[0].state, 'blocked');
  assert.equal(hidden.approaches[0].admissionAfterApproval, undefined);
});

test('feeds exact verified A and B versions into a separately assigned reviewer, then renders all three receipts', async () => {
  const snapshots = await completedApproaches();
  const { reviewer } = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(reviewer.state, 'save-draft');
  const review = taskData(reviewer.saveDraft.p_task);
  const [pair] = await readTaskmasterComparisons(snapshots.drafts, manifest);
  assert.equal(review.slot, 'review');
  assert.deepEqual(review.inputs, pair.approaches.map(({ versionId, sourceId }) => ({ versionId, sourceId })));
  assert.deepEqual(review.summaries, pair.approaches.map(approach => approach.summary));
  assert.deepEqual(review.checklist, manifest.brief.checklist);
  assert.match(review.verification, /one finding \{id,text\} per checklist criterion/);
  fixtureSave(snapshots, reviewer, 53);
  let next = await planTaskmasterComparison(manifest, snapshots);
  fixtureRegister(snapshots, next.reviewer, 63);
  next = await planTaskmasterComparison(manifest, snapshots);
  fixtureLink(snapshots, next.reviewer, {
    inputs: review.inputs, findings: [{ id: 'schedule', text: 'Both preserve Saturday 10 to noon at Maple Hall.' }],
  });
  const [result] = await readTaskmasterComparisons(snapshots.drafts, manifest);
  assert.deepEqual(result.approaches.map(approach => approach.state), ['ready', 'ready']);
  assert.equal(result.review.sourceId, 'taskmaster-63:' + id(263));
  assert.equal((await planTaskmasterComparison(manifest, snapshots)).reviewer.state, 'linked');
  snapshots.drafts[0].taskmaster.result = snapshots.drafts[0].taskmaster.result.replace('preserves', 'mentions');
  const stale = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(stale.reviewer.state, 'blocked');
  assert.equal(stale.reviewer.saveDraft, undefined);
});

test('free text, duplicate lanes, or a changed worker never become an independent review', async () => {
  const snapshots = await completedApproaches();
  snapshots.drafts[0].taskmaster.result = 'Verified the output.';
  const waiting = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(waiting.reviewer.state, 'waiting-for-exact-approaches');
  snapshots.drafts.push({ ...snapshots.drafts[0], id: id(80), request_id: id(81) });
  const duplicate = await planTaskmasterComparison(manifest, snapshots);
  assert.equal(duplicate.approaches[0].state, 'blocked');
  const fresh = await completedApproaches();
  fresh.drafts[0].taskmaster.comparison_worker = manifest.B.workerId;
  assert.equal((await planTaskmasterComparison(manifest, fresh)).reviewer.state, 'waiting-for-exact-approaches');
});
