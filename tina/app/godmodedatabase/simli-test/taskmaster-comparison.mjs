import { createApproachComparison, normalizeComparisonBrief } from './approach-comparison.mjs?v=verified-receipts1';

const prefix = 'tina-compare-v1 ';
const uuidPattern = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuid = new RegExp('^' + uuidPattern + '$');
const reviewChatSuffix = new RegExp(' Review chat: ' + uuidPattern + '$');
const receiptId = /^[a-z0-9][a-z0-9_.:-]{0,63}$/i;
const sha256Id = /^[a-f0-9]{64}$/;
const isReceiptId = value => typeof value === 'string' && receiptId.test(value);

export function comparisonTask(draft) {
  if (draft?.kind !== 'taskmaster' || typeof draft.task !== 'string' ||
      !draft.task.startsWith(prefix) || draft.task.length > 2000) return;
  try {
    const task = JSON.parse(draft.task.slice(prefix.length));
    if (!uuid.test(task.comparisonId) || !uuid.test(draft.id) || !uuid.test(draft.request_id)) return;
    if (task.slot === 'review') {
      if (sha256Id.test(task.briefDigest) && Array.isArray(task.inputs) && task.inputs.length === 2) return task;
      return;
    }
    if (!['A', 'B'].includes(task.slot) || typeof task.strategy !== 'string' ||
        !task.strategy.trim() || task.strategy.length > 72) return;
    return { ...task, brief: normalizeComparisonBrief(task.brief) };
  } catch { /* Ordinary and malformed drafts are outside the comparison. */ }
}

function linkedReceipt(draft) {
  const link = draft.taskmaster;
  if (!uuid.test(link?.comparison_worker) || !/^[1-9][0-9]{0,18}$/.test(link.successor_id) ||
      !['waiting', 'claimed', 'running', 'completed', 'failed', 'stopped'].includes(link.state)) return;
  return link;
}

function sameInputs(left, right) {
  return Array.isArray(left) && left.length === right.length && left.every((input, index) =>
    input?.versionId === right[index]?.versionId && input?.sourceId === right[index]?.sourceId);
}

function verifiedPayload(slot, binding) {
  const { link, draft, task } = slot;
  if (link.state !== 'completed' || link.verification !== 'verified' ||
      !isReceiptId(link.turn_id) || !isReceiptId(link.verification_turn) ||
      link.turn_id === link.verification_turn || !Number.isFinite(Date.parse(link.verified_at)) ||
      typeof link.result !== 'string' || [...link.result].length > 900) return;
  try {
    // The dispatcher adds the actual manager chat after a VERIFIED line.
    const result = JSON.parse(link.result.replace(reviewChatSuffix, ''));
    if (result.comparisonId === binding.comparisonId && result.briefDigest === binding.briefDigest &&
        result.slot === task.slot && result.requestId === draft.request_id) return result;
  } catch { /* A free-text Taskmaster summary is not a structured comparison output. */ }
}

async function versionIdFor(link, result) {
  const bytes = new TextEncoder().encode(JSON.stringify([link.turn_id, result.version, result.summary]));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return 'output-' + Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
}

function sourceIdFor(link) {
  return 'taskmaster-' + link.successor_id + ':' + link.verification_turn;
}

function hasDistinctTurns(links) {
  const ids = links.flatMap(link => [link.turn_id, link.verification_turn]).filter(isReceiptId);
  return new Set(ids).size === ids.length;
}

async function buildComparison(comparisonId, slots, ownerId, roomId) {
  const { A, B, review } = slots;
  if (!A?.link || !B?.link || slots.ambiguous ||
      JSON.stringify(A.task.brief) !== JSON.stringify(B.task.brief) ||
      A.task.strategy.trim().toLowerCase() === B.task.strategy.trim().toLowerCase() ||
      A.link.comparison_worker === B.link.comparison_worker ||
      A.link.successor_id === B.link.successor_id || !hasDistinctTurns([A.link, B.link])) return;
  const approaches = [A, B];
  const reviewer = review?.link?.comparison_worker;
  const distinctReviewer = reviewer && approaches.every(({ link }) =>
    reviewer !== link.comparison_worker && review.link.successor_id !== link.successor_id) &&
    hasDistinctTurns([A.link, B.link, review.link]);
  const controller = await createApproachComparison({
    ownerId, roomId, comparisonId, brief: A.task.brief,
    assignments: approaches.map(({ task, draft, link }) => ({
      agentId: link.comparison_worker, label: `Approach ${task.slot} · ${task.strategy.trim()}`, requestId: draft.request_id,
    })),
    reviewer: { agentId: distinctReviewer ? reviewer : 'unassigned-reviewer', label: 'Taskmaster reviewer' },
  });
  for (const { task, draft, link } of approaches) {
    const receipt = { ...controller.binding, requestId: draft.request_id, agentId: link.comparison_worker };
    if (link.state === 'failed' || link.state === 'stopped') {
      controller.receive({ ...receipt, state: 'failed' });
      continue;
    }
    const result = verifiedPayload({ link, draft, task }, controller.binding);
    if (!result || !isReceiptId(result.version) || typeof result.summary !== 'string' || !result.summary.trim()) continue;
    controller.receive({
      ...receipt, state: 'ready', summary: result.summary,
      versionId: await versionIdFor(link, result), sourceId: sourceIdFor(link),
    });
  }
  const inputs = controller.view().approaches.map(({ versionId, sourceId }) => ({ versionId, sourceId }));
  if (distinctReviewer && inputs.every(input => input.versionId && input.sourceId) &&
      review.task.briefDigest === controller.binding.briefDigest && sameInputs(review.task.inputs, inputs)) {
    const result = verifiedPayload(review, controller.binding);
    if (result && sameInputs(result.inputs, inputs)) controller.receiveReview({
      ...controller.binding, agentId: reviewer, sourceId: sourceIdFor(review.link), inputs, findings: result.findings,
    });
  }
  const view = controller.view();
  controller.close();
  return {
    ...view,
    approaches: view.approaches.map((approach, index) => approach.state === 'pending' && approaches[index].link.state === 'completed'
      ? { ...approach, pendingText: 'Taskmaster completed this assignment. Exact comparison output is awaiting verification.' }
      : approach),
  };
}

// Supply only the drafts read through the room's signed owner RPC.
export async function readTaskmasterComparisons(drafts, { ownerId, roomId }) {
  if (!uuid.test(ownerId) || !uuid.test(roomId)) return [];
  const groups = new Map();
  for (const draft of drafts) {
    const task = comparisonTask(draft);
    if (!task) continue;
    let slots = groups.get(task.comparisonId);
    if (!slots) groups.set(task.comparisonId, slots = {});
    if (slots[task.slot]) slots.ambiguous = true;
    else slots[task.slot] = { draft, task, link: linkedReceipt(draft) };
  }
  const results = [];
  for (const [id, slots] of groups) {
    try {
      const view = await buildComparison(id, slots, ownerId, roomId);
      if (view) results.push(view);
    } catch { /* An invalid pair cannot produce a partial comparison from other drafts. */ }
  }
  return results;
}
