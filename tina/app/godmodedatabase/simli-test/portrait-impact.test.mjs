import assert from 'node:assert/strict';
import { test } from 'node:test';
import { portraitImpactView } from './portrait-impact.mjs';

const approvedGraph = {
  schema_version: 1, subject: 'mini.rules#1166@1', approval_plan: 'mini.docs#553@5',
  approval_receipt: { id: 9000003267 }, status: 'partial',
  observed_at: '2026-12-09T00:30:00Z', proposed_change: 'Revise the linked rendition requirement in rule 1166.',
  nodes: [
    { key: 'mini.rules#1166@1', title: 'Portrait archive rule', status: 'live', path: 'private-rule-path' },
    { key: 'portrait:approved-original', title: 'Approved private portrait original', sha256: 'a'.repeat(64),
      drive_file_id: 'private-drive-id', storage_path_suffix: 'private-storage-suffix' },
  ],
  edges: [
    { from: 'mini.rules#1166@1', to: 'portrait:approved-original', relationship: 'documents_original',
      receipt: 'mini.docs#220@2' },
  ],
  permissions: [{ status: 'recorded_owner_read' }],
  unknown_edges: [
    { relationship: 'linked_screen_and_thumbnail', reason: 'No exact matching rendition was checked.', status: 'unknown' },
    { relationship: 'hosted_intake_automation', reason: 'Hosted consumption was not checked.', status: 'unknown' },
  ],
  impact: [{ affected: 'Portrait intake', review: 'Preserve the original.', basis: 'mini.docs#489@1' }],
};

test('keeps exact source versions, partial status and unknown dependencies visible', () => {
  const view = portraitImpactView(approvedGraph);
  assert.equal(view.state, 'partial');
  assert.match(view.checkedAt, /Dec 8, 2026.*5:30 PM Mountain time/);
  assert.equal(view.asset, 'a'.repeat(64));
  assert.equal(view.ownerRead, true);
  assert.match(view.evidence[0], /mini.rules#1166@1/);
  assert.match(view.relationships[0], /mini.docs#220@2/);
  assert.match(view.unknown[0], /Screen and thumbnail lineage/);
  assert.match(view.unknown[1], /Hosted intake automation/);
  assert.match(view.areas[0], /mini.docs#489@1/);
  assert.doesNotMatch(JSON.stringify(view), /private-rule-path|private-drive-id|private-storage-suffix/);
});

test('surfaces source mismatch and rejects unpinned graph data', () => {
  const view = portraitImpactView({
    ...approvedGraph, status: 'source_mismatch', approval_receipt: null, permissions: [], edges: [],
  });
  assert.equal(view.state, 'source_mismatch');
  assert.match(view.approval, /approval evidence unavailable/);
  assert.equal(view.ownerRead, false);
  assert.deepEqual(view.relationships, []);
  for (const input of [
    { ...approvedGraph, subject: 'mini.rules#1166@2' },
    { ...approvedGraph, approval_plan: 'mini.docs#553@6' },
    { ...approvedGraph, approval_receipt: { id: 20 } },
    { ...approvedGraph, schema_version: 2 },
    { ...approvedGraph, observed_at: '' },
  ]) assert.throws(() => portraitImpactView(input), /Unexpected/);
});
