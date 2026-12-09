const identifiers = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

function requireId(value) {
  if (typeof value !== 'string' || !identifiers.test(value)) {
    throw new TypeError('Comparison identifiers must be stable and nonempty.');
  }
  return value;
}

function requireText(value, limit) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) {
    throw new TypeError('The comparison contains missing or oversized text.');
  }
  return value;
}

function immutableList(items, normalize, max) {
  if (!Array.isArray(items) || !items.length || items.length > max) {
    throw new TypeError('The comparison list is empty or exceeds its size limit.');
  }
  const normalized = items.map(normalize);
  if (new Set(normalized.map(item => item.id)).size !== normalized.length) {
    throw new TypeError('Comparison lists require distinct identifiers.');
  }
  return Object.freeze(normalized);
}

// The host supplies authenticated, owner-scoped receipts. This controller
// verifies their binding to the supplied comparison; it performs no dispatch.
export function normalizeComparisonBrief(brief) {
  return Object.freeze({
    id: requireId(brief.id),
    version: requireId(brief.version),
    prompt: requireText(brief.prompt, 4000),
    references: immutableList(brief.references, entry => Object.freeze({
      id: requireId(entry.id), version: requireId(entry.version), label: requireText(entry.label, 200),
    }), 12),
    checklist: immutableList(brief.checklist, entry => Object.freeze({
      id: requireId(entry.id), version: requireId(entry.version), text: requireText(entry.text, 400),
    }), 12),
  });
}

export async function comparisonBriefDigest(brief) {
  const bytes = new TextEncoder().encode(JSON.stringify(brief));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function createApproachComparison({ ownerId, roomId, comparisonId, brief, assignments, reviewer }) {
  const scope = Object.freeze({
    ownerId: requireId(ownerId),
    roomId: requireId(roomId),
    comparisonId: requireId(comparisonId),
  });
  const shared = normalizeComparisonBrief(brief);
  if (!Array.isArray(assignments) || assignments.length !== 2) {
    throw new TypeError('Exactly two assignments are required.');
  }
  const approaches = assignments.map(assignment => Object.freeze({
    agentId: requireId(assignment.agentId),
    label: requireText(assignment.label, 100),
    requestId: requireId(assignment.requestId),
    state: 'pending',
  }));
  const assignedReviewer = Object.freeze({
    agentId: requireId(reviewer.agentId),
    label: requireText(reviewer.label, 100),
  });
  const usedRequests = new Set(approaches.map(approach => approach.requestId));
  if (usedRequests.size !== 2 || new Set([...approaches.map(approach => approach.agentId), assignedReviewer.agentId]).size !== 3) {
    throw new TypeError('Use distinct requests, agents, and reviewer.');
  }

  const briefDigest = await comparisonBriefDigest(shared);
  const binding = Object.freeze({ ...scope, briefDigest });
  const isBound = receipt => receipt?.briefDigest === briefDigest &&
    receipt.ownerId === scope.ownerId && receipt.roomId === scope.roomId &&
    receipt.comparisonId === scope.comparisonId;
  let review;
  let closed = false;

  function receive(receipt) {
    if (closed || !isBound(receipt) || !['ready', 'failed'].includes(receipt.state)) return false;
    const index = approaches.findIndex(approach => approach.requestId === receipt.requestId && approach.agentId === receipt.agentId);
    if (index < 0) return false;
    const current = approaches[index];
    const other = approaches[1 - index];
    let result;
    try {
      result = Object.freeze({
        agentId: current.agentId,
        label: current.label,
        requestId: current.requestId,
        state: receipt.state,
        ...(receipt.state === 'ready' && {
          versionId: requireId(receipt.versionId),
          sourceId: requireId(receipt.sourceId),
          summary: requireText(receipt.summary, 8000),
        }),
      });
    } catch {
      return false;
    }
    if (result.state === 'ready' && (other.versionId === result.versionId || other.sourceId === result.sourceId)) return false;
    if (current.state !== 'pending') return JSON.stringify(current) === JSON.stringify(result);
    approaches[index] = result;
    return true;
  }

  function replaceAttempt(previousRequestId, requestId) {
    const index = approaches.findIndex(approach => approach.requestId === previousRequestId);
    if (closed || index < 0 || approaches[index].state === 'ready' || usedRequests.has(requestId)) return false;
    requireId(requestId);
    const { agentId, label } = approaches[index];
    approaches[index] = Object.freeze({ agentId, label, requestId, state: 'pending' });
    usedRequests.add(requestId);
    return true;
  }

  function receiveReview(receipt) {
    if (closed || !isBound(receipt) || receipt.agentId !== assignedReviewer.agentId ||
        !Array.isArray(receipt.inputs) || receipt.inputs.length !== approaches.length ||
        !approaches.every((approach, index) => approach.state === 'ready' &&
          receipt.inputs[index]?.versionId === approach.versionId &&
          receipt.inputs[index]?.sourceId === approach.sourceId) ||
        !Array.isArray(receipt.findings) || receipt.findings.length !== shared.checklist.length) return false;

    let next;
    try {
      next = Object.freeze({
        label: assignedReviewer.label,
        sourceId: requireId(receipt.sourceId),
        findings: Object.freeze(shared.checklist.map((criterion, index) => {
          const finding = receipt.findings[index];
          if (finding?.id !== criterion.id) throw new TypeError('The review must use the shared checklist.');
          return Object.freeze({ criterion: criterion.text, text: requireText(finding.text, 1200) });
        })),
      });
    } catch {
      return false;
    }
    if (approaches.some(approach => approach.sourceId === next.sourceId)) return false;
    if (review) return JSON.stringify(review) === JSON.stringify(next);
    review = next;
    return true;
  }

  return Object.freeze({
    binding,
    brief: shared,
    receive,
    replaceAttempt,
    receiveReview,
    close() { closed = true; },
    view: () => Object.freeze({ brief: shared, approaches: Object.freeze([...approaches]), review }),
  });
}

export function renderApproachComparison(container, { brief, approaches, review }) {
  const document = container.ownerDocument;
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  };
  const list = (entries, text) => {
    const element = node('ul');
    element.append(...entries.map(entry => node('li', text(entry))));
    return element;
  };
  const section = node('section');
  section.className = 'approach-comparison';
  section.setAttribute('aria-label', 'Two approaches');
  section.append(
    node('h2', 'Two approaches'),
    node('h3', 'Shared brief'),
    node('p', brief.prompt),
    node('h3', 'References'),
    list(brief.references, ref => ref.label + ' · ' + ref.id + ' ' + ref.version),
    node('h3', 'Checklist'),
    list(brief.checklist, criterion => criterion.text),
  );
  const variants = node('div');
  variants.className = 'approach-comparison-variants';
  for (const approach of approaches) {
    const card = node('article');
    card.append(node('h3', approach.label));
    if (approach.state === 'ready') {
      card.append(
        node('p', approach.summary),
        node('p', 'Version ' + approach.versionId + ' · Source ' + approach.sourceId),
      );
    } else {
      card.append(node('p', approach.state === 'failed' ? 'This approach could not be completed.' :
        approach.pendingText ?? 'Waiting for this approach.'));
    }
    variants.append(card);
  }
  section.append(variants);
  if (review) {
    section.append(
      node('h3', 'Independent review · ' + review.label),
      list(review.findings, finding => finding.criterion + ' · ' + finding.text),
      node('p', 'Review source ' + review.sourceId),
    );
  } else if (approaches.every(approach => approach.state === 'ready')) {
    section.append(node('p', 'Independent review pending.'));
  }
  container.replaceChildren(section);
}
