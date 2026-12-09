import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  comparisonBriefDigest, normalizeComparisonBrief,
} from '../tina/app/godmodedatabase/simli-test/approach-comparison.mjs';
import {
  comparisonTask, readTaskmasterComparisons,
} from '../tina/app/godmodedatabase/simli-test/taskmaster-comparison.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const isUuid = value => typeof value === 'string' && uuid.test(value);
const verifiedLine = 'After independently checking the exact worker turn, end with VERIFIED: followed by one compact JSON object of at most 840 characters. Copy comparisonId, slot, requestId and briefDigest verbatim. ';
const approachReceipt = verifiedLine + 'Include version and summary of the actual deliverable. Otherwise end with BLOCKED: and the reason.';
const reviewReceipt = verifiedLine + 'Include the ordered inputs and one finding {id,text} per checklist criterion in order. Otherwise end with BLOCKED: and the reason.';

function bigintId(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return;
  if (typeof value !== 'number' && typeof value !== 'string') return;
  const id = String(value);
  if (/^[1-9][0-9]{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n) return id;
}

function assignmentFor(input, slot) {
  if (!isUuid(input?.requestId) || !isUuid(input.workerId) ||
      !Number.isInteger(input.layer) || input.layer < 1 || input.layer > 32767 ||
      !Number.isInteger(input.managerSlot) || input.managerSlot < 1 || input.managerSlot > 2147483647) {
    throw new TypeError('Supply the exact request, worker thread and manager assignment.');
  }
  const strategy = typeof input.strategy === 'string' ? input.strategy.trim() : '';
  if (slot !== 'review' && (!strategy || strategy.length > 72)) {
    throw new TypeError('Supply a strategy of up to 72 characters for each approach.');
  }
  return { ...input, slot, strategy };
}

function makeTask(fields) {
  const task = 'tina-compare-v1 ' + JSON.stringify(fields);
  if (task.length > 2000) throw new RangeError('The exact Taskmaster draft exceeds 2,000 characters.');
  return task;
}

function lanePlan(context, assignment, fields, drafts, successors) {
  const { ownerId, roomId, runId } = context;
  const { slot, requestId, workerId, layer, managerSlot } = assignment;
  const base = { slot, requestId, workerId };
  const task = makeTask({ ...fields, slot, requestId });
  const saveDraft = { p_conversation_id: roomId, p_request_id: requestId, p_kind: 'taskmaster', p_task: task };
  const candidateDrafts = drafts.filter(draft => {
    if (draft?.request_id === requestId) return true;
    const existing = comparisonTask(draft);
    return existing?.comparisonId === fields.comparisonId && existing.slot === slot;
  });
  if (!candidateDrafts.length) return { ...base, state: 'save-draft', saveDraft };
  const [draft] = candidateDrafts;
  if (candidateDrafts.length !== 1 || draft.request_id !== requestId || !isUuid(draft.id) ||
      draft.kind !== 'taskmaster' || draft.task !== task) {
    return { ...base, state: 'blocked', reason: 'The draft, slot or request ID already has different content.' };
  }

  const approval = 'tina-voice-taskmaster-v1:' + [ownerId, roomId, draft.id].join(':');
  const matchesCoordinates = item => bigintId(item.run_id) === runId &&
    item.layer === layer && item.slot === managerSlot && item.thread_id === workerId && item.scope === task;
  const candidates = successors.filter(item => item.approval_ref === approval || matchesCoordinates(item));
  const linkedId = draft.taskmaster?.successor_id;
  const withDraft = { ...base, draftId: draft.id };
  if (!candidates.length) {
    if (linkedId != null) {
      return { ...withDraft, state: 'blocked', reason: 'Re-read the linked successor before retrying.' };
    }
    return {
      ...withDraft,
      state: 'owner-approval-required',
      admissionAfterApproval: {
        p_run: runId, p_layer: layer, p_slot: managerSlot, p_thread: workerId, p_scope: task, p_approval: approval,
      },
    };
  }

  const [successor] = candidates;
  const successorId = bigintId(successor.id);
  if (candidates.length !== 1 || !matchesCoordinates(successor) || successor.approval_ref !== approval ||
      !successorId || !Number.isFinite(Date.parse(successor.approved_at)) ||
      (successor.bucket_key != null && !successor.native_pin_verified_at) ||
      (linkedId != null && bigintId(linkedId) !== successorId)) {
    return { ...withDraft, state: 'blocked', reason: 'The registered successor or its approval does not match.' };
  }
  const linked = { ...withDraft, successorId, workerState: successor.state };
  if (linkedId != null) return { ...linked, state: 'linked' };
  return {
    ...linked, state: 'link-registered',
    link: { p_conversation_id: roomId, p_draft_id: draft.id, p_successor_id: successorId },
  };
}

// The operator reads the snapshots on the existing signed owner routes. This
// planner only produces RPC arguments and never approves, sends or retries work.
export async function planTaskmasterComparison({ ownerId, roomId, comparisonId, runId, brief, A, B, review }, snapshots) {
  if (![ownerId, roomId, comparisonId].every(isUuid) || !bigintId(runId) ||
      !Array.isArray(snapshots?.drafts) || !Array.isArray(snapshots.successors)) {
    throw new TypeError('An exact signed owner scope, run and both snapshots are required.');
  }
  const context = { ownerId, roomId, runId: bigintId(runId) };
  const assignments = [assignmentFor(A, 'A'), assignmentFor(B, 'B'), assignmentFor(review, 'review')];
  if (new Set(assignments.map(lane => lane.requestId)).size !== 3 ||
      new Set(assignments.map(lane => lane.workerId)).size !== 3 ||
      assignments[0].strategy.toLowerCase() === assignments[1].strategy.toLowerCase()) {
    throw new TypeError('Use distinct strategies, requests and worker threads for each role.');
  }
  const shared = normalizeComparisonBrief(brief);
  const briefDigest = await comparisonBriefDigest(shared);
  const { drafts, successors } = snapshots;
  const approaches = assignments.slice(0, 2).map(assignment =>
    lanePlan(context, assignment, {
      comparisonId, briefDigest, brief: shared, strategy: assignment.strategy, verification: approachReceipt,
    }, drafts, successors));
  let reviewer = { slot: 'review', state: 'waiting-for-exact-approaches' };
  if (approaches.every(lane => lane.state === 'linked')) {
    const assignedDrafts = drafts.filter(draft => approaches.some(lane => lane.draftId === draft.id &&
      lane.workerId === draft.taskmaster?.comparison_worker));
    const [pair] = await readTaskmasterComparisons(assignedDrafts, { ownerId, roomId });
    if (pair?.approaches.every(approach => approach.state === 'ready')) {
      const inputs = pair.approaches.map(({ versionId, sourceId }) => ({ versionId, sourceId }));
      const summaries = pair.approaches.map(({ summary }) => summary);
      try {
        reviewer = lanePlan(context, assignments[2], {
          comparisonId, briefDigest, inputs, checklist: shared.checklist, summaries, verification: reviewReceipt,
        }, drafts, successors);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        reviewer = { slot: 'review', state: 'blocked', reason: 'The exact review scope exceeds the Taskmaster draft limit.' };
      }
    }
  }
  return { comparisonId, briefDigest, approaches, reviewer };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { manifest, snapshots } = JSON.parse(readFileSync(0, 'utf8'));
    console.log(JSON.stringify(await planTaskmasterComparison(manifest, snapshots), null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Invalid handoff input JSON.' : error.message);
    process.exitCode = 1;
  }
}
