import assert from 'node:assert/strict';
import test from 'node:test';
import { createApproachComparison, renderApproachComparison } from './approach-comparison.mjs';

function fixture() {
  return {
    ownerId: 'fixture-owner',
    roomId: 'room-bike-01',
    comparisonId: 'compare-11',
    brief: {
      id: 'bike-fix-day',
      version: 'b3',
      prompt: 'Create a one-screen notice for a fictional Bike Fix Day.',
      references: [{ id: 'schedule', version: 'r2', label: 'Sat 10:00–12:00 · Maple Hall · free' }],
      checklist: [
        { id: 'facts', version: 'c1', text: 'Keep the event facts exact.' },
        { id: 'action', version: 'c1', text: 'Show one primary action.' },
        { id: 'phone', version: 'c1', text: 'Fit a 320 px screen.' },
      ],
    },
    assignments: [
      { agentId: 'tina', label: 'Tina', requestId: 'tina-request' },
      { agentId: 'codex', label: 'Codex', requestId: 'codex-request' },
    ],
    reviewer: { agentId: 'reviewer', label: 'Independent tester' },
  };
}

function variant(comparison, overrides = {}) {
  return {
    ...comparison.binding,
    agentId: 'tina',
    requestId: 'tina-request',
    state: 'ready',
    versionId: 'tina-v1',
    sourceId: 'tina-receipt',
    summary: 'Checklist-first: start with the event facts, then place the RSVP action.',
    ...overrides,
  };
}

function secondVariant(comparison, overrides = {}) {
  return variant(comparison, {
    agentId: 'codex',
    requestId: 'codex-request',
    versionId: 'codex-v1',
    sourceId: 'codex-receipt',
    summary: 'Hierarchy-first: one short title and one RSVP action, with the timetable beneath.',
    ...overrides,
  });
}

function reviewFixture(comparison) {
  return {
    ...comparison.binding,
    agentId: 'reviewer',
    sourceId: 'independent-receipt',
    inputs: [
      { versionId: 'tina-v1', sourceId: 'tina-receipt' },
      { versionId: 'codex-v1', sourceId: 'codex-receipt' },
    ],
    findings: [
      { id: 'facts', text: 'Both keep the supplied timetable.' },
      { id: 'action', text: 'Both propose one RSVP action.' },
      { id: 'phone', text: 'Tina leads with details. Codex leads with the RSVP.' },
    ],
  };
}

test('freezes one brief, references, and checklist and binds exact versions to their content', async () => {
  const input = fixture();
  const first = await createApproachComparison(input);
  input.brief.prompt = 'A different request.';
  input.brief.references[0].version = 'r3';
  input.brief.checklist[0].text = 'A different criterion.';
  const changed = await createApproachComparison(input);
  assert.match(first.binding.briefDigest, /^[0-9a-f]{64}$/);
  assert.notEqual(first.binding.briefDigest, changed.binding.briefDigest);
  assert.equal(first.brief.references[0].version, 'r2');
  assert.equal(first.brief.checklist[0].text, 'Keep the event facts exact.');
  assert.ok(Object.isFrozen(first.brief.checklist));
  assert.throws(() => { first.brief.checklist[0].text = 'Mutate'; }, TypeError);
  assert.equal(first.receive(variant(changed)), false);
  assert.equal(first.receive(variant(first)), true);
});

test('preserves a ready result when the other approach fails, retries, or delivers late', async () => {
  const comparison = await createApproachComparison(fixture());
  const first = variant(comparison);
  assert.equal(comparison.receive(first), true);
  assert.equal(comparison.receive(first), true);
  assert.equal(comparison.receive(variant(comparison, { summary: 'Modified receipt.' })), false);
  assert.deepEqual(comparison.view().approaches.map(item => item.state), ['ready', 'pending']);

  assert.equal(comparison.receive(secondVariant(comparison, { state: 'failed' })), true);
  assert.deepEqual(comparison.view().approaches.map(item => item.state), ['ready', 'failed']);
  assert.equal(comparison.replaceAttempt('codex-request', 'codex-retry'), true);
  assert.equal(comparison.replaceAttempt('codex-retry', 'codex-request'), false);
  assert.equal(comparison.receive(secondVariant(comparison)), false);
  assert.equal(comparison.receive(secondVariant(comparison, { requestId: 'codex-retry' })), true);
  assert.equal(comparison.replaceAttempt('tina-request', 'try-to-replace-ready'), false);
  assert.equal(comparison.view().approaches[0].summary, first.summary);
});

test('rejects wrong owner, room, comparison, assignment, and copied provenance', async () => {
  const comparison = await createApproachComparison(fixture());
  for (const overrides of [
    { ownerId: 'different-owner' },
    { roomId: 'different-room' },
    { comparisonId: 'different-comparison' },
    { agentId: 'codex' },
    { requestId: 'different-request' },
    { sourceId: '' },
  ]) assert.equal(comparison.receive(variant(comparison, overrides)), false);
  assert.deepEqual(comparison.view().approaches.map(item => item.state), ['pending', 'pending']);
  assert.equal(comparison.receive(variant(comparison)), true);
  assert.equal(comparison.receive(secondVariant(comparison, { sourceId: 'tina-receipt' })), false);
  assert.equal(comparison.receive(secondVariant(comparison, { versionId: 'tina-v1' })), false);
  assert.equal(comparison.receive(secondVariant(comparison)), true);
});

test('only accepts a review by the assigned reviewer for both exact results and the shared checklist', async () => {
  const comparison = await createApproachComparison(fixture());
  const review = reviewFixture(comparison);
  assert.equal(comparison.receiveReview(review), false);
  comparison.receive(variant(comparison));
  comparison.receive(secondVariant(comparison));
  assert.equal(comparison.receiveReview({ ...review, agentId: 'tina' }), false);
  assert.equal(comparison.receiveReview({ ...review, inputs: [...review.inputs].reverse() }), false);
  assert.equal(comparison.receiveReview({ ...review, findings: review.findings.slice(0, 2) }), false);
  assert.equal(comparison.receiveReview({ ...review, sourceId: 'codex-receipt' }), false);
  assert.equal(comparison.receiveReview(review), true);
  assert.equal(comparison.receiveReview(review), true);
  assert.equal(comparison.view().review.sourceId, 'independent-receipt');
  assert.deepEqual(comparison.view().review.findings.map(item => item.criterion),
    comparison.brief.checklist.map(item => item.text));
});

test('requires distinct agents and requests, and ignores all receipts after closing', async () => {
  const repeated = fixture();
  repeated.assignments[1].agentId = repeated.assignments[0].agentId;
  await assert.rejects(createApproachComparison(repeated), /distinct/);
  const comparison = await createApproachComparison(fixture());
  const candid = variant(comparison);
  comparison.receive(candid);
  comparison.close();
  assert.equal(comparison.receive(secondVariant(comparison)), false);
  assert.equal(comparison.receiveReview(reviewFixture(comparison)), false);
  assert.equal(comparison.replaceAttempt('codex-request', 'fresh-request'), false);
  assert.equal(comparison.view().approaches[0].sourceId, candid.sourceId);
});

test('renders one shared brief, distinct card statuses and literal result text', async () => {
  const comparison = await createApproachComparison(fixture());
  class Element {
    children = [];
    textContent = '';
    constructor(tag) { this.tag = tag; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute() {}
  }
  const container = new Element('main');
  container.ownerDocument = { createElement: tag => new Element(tag) };
  const nodes = element => [element, ...element.children.flatMap(nodes)];
  const snapshotText = () => nodes(container).map(element => element.textContent).join(' ');
  comparison.receive(variant(comparison, { summary: '<em>Literal result</em>' }));
  renderApproachComparison(container, comparison.view());
  assert.equal(nodes(container).filter(element => element.tag === 'article').length, 2);
  assert.equal(nodes(container).some(element => element.tag === 'em'), false);
  assert.match(snapshotText(), /<em>Literal result<\/em>/);
  assert.match(snapshotText(), /Tina .*Version tina-v1 · Source tina-receipt/);
  assert.match(snapshotText(), /Codex Waiting for this approach/);

  comparison.receive(secondVariant(comparison));
  renderApproachComparison(container, comparison.view());
  assert.match(snapshotText(), /Independent review pending/);
  assert.equal(snapshotText().split(comparison.brief.prompt).length - 1, 1);
  comparison.receiveReview(reviewFixture(comparison));
  renderApproachComparison(container, comparison.view());
  assert.match(snapshotText(), /Independent review · Independent tester/);
  assert.match(snapshotText(), /Review source independent-receipt/);
});
