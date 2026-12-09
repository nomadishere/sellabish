import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { matchesRoundSelection, previewRoundSelection, selectRoundSummary } from '../round-selection.mjs';

const round = {
  id: 21, round_no: 14, version_no: 7, board_version: 'source-7',
  summary: 'First 🌿. Keep the copper border. Keep the copper border.',
};
const selected = 'the copper border';
const start = round.summary.lastIndexOf(selected);
const end = start + selected.length;
const replacement = 'the silver border';

test('binds the exact repeated span, current version, replacement and adjacent content', async () => {
  const selection = selectRoundSummary(round, start, end);
  assert.equal(selection.excerpt, selected);
  const proposal = await previewRoundSelection(selection, round, replacement);
  assert.deepEqual(proposal.target, {
    artifact: 'creative-round-summary', rowId: 21, round: 14, version: 7,
    revision: 'source-7', start, end,
  });
  assert.equal(proposal.candidate, 'First 🌿. Keep the copper border. Keep the silver border.');
  assert.match(proposal.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(await previewRoundSelection(selection, round, replacement), proposal);
  assert.notEqual((await previewRoundSelection(selection, round, 'a gray border')).sha256, proposal.sha256);
  assert.equal(await previewRoundSelection(selection, round, selected), undefined);

  for (const stale of [
    { ...round, id: 22 }, { ...round, version_no: 8 }, { ...round, board_version: 'source-8' },
    { ...round, summary: round.summary + ' A change outside the selected span.' },
    { ...round, round_no: 15 },
  ]) {
    assert.equal(matchesRoundSelection(selection, stale), false);
    assert.equal(await previewRoundSelection(selection, stale, replacement), undefined);
  }
  assert.equal(selectRoundSummary(round, 7, 8), undefined, 'cannot split an emoji surrogate pair');
});

test('actual room preview rechecks version and owner and never applies a source write', async () => {
  const source = readFileSync(new URL('../room.js', import.meta.url), 'utf8');
  const block = source.slice(source.indexOf('let pinnedSummary;'), source.indexOf('function buildRound('));
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const nodes = new Map();
  const $ = id => {
    assert.ok(html.includes('id="' + id + '"'), 'fixture uses actual room markup for ' + id);
    if (!nodes.has(id)) nodes.set(id, { textContent: '', hidden: id === 'gate', addEventListener() {}, removeAttribute() {} });
    return nodes.get(id);
  };
  const roundColumns = 'id,round_no,version_no,title,summary,status,board_version,saved_at';
  const S = { me: 'Woz', modeSession: 'owner-session', rounds: [round] };
  let currentRow = round;
  let member = 'Woz';
  let requests = 0;
  const context = createContext({
    $, round, roundColumns, S, selected, replacement, start, end,
    session: () => ({ a: 'synthetic-owner-token' }),
    selectRoundSummary, matchesRoundSelection, previewRoundSelection,
    getJSON: async path => {
      assert.equal(path, '/rest/v1/room_rounds?select=' + roundColumns + '&round_no=eq.14&order=version_no.desc,id.desc&limit=1');
      requests++;
      return [currentRow];
    },
    post: async path => {
      assert.equal(path, '/rest/v1/rpc/room_member');
      return member;
    },
  });
  const run = text => runInContext(text, context);
  run(block);
  const pin = () => run('pinnedSummary = selectRoundSummary(round, start, end)');
  const propose = () => run("handleSummaryAction({action:'preview-summary-edit', replacement}, pinnedSummary, 'owner-session')");
  pin();
  await propose();
  assert.equal($('selectionStatus').textContent, 'Release preview ready.');
  assert.equal($('selectionReplacement').textContent, replacement);
  assert.match($('selectionDigest').textContent, /^[0-9a-f]{64}$/);
  currentRow = { ...round, id: 22, version_no: 8 };
  await propose();
  assert.equal($('selectionStatus').textContent, 'The round changed. Select the current summary.');
  assert.equal($('selectionDiff').hidden, true);
  assert.equal($('selectionReplacement').textContent, '');

  currentRow = round;
  pin();
  member = 'Alex';
  await propose();
  assert.equal($('selectionPreview').hidden, true);
  pin();
  S.me = 'Alex';
  await propose();
  assert.equal(requests, 3, 'guest path does not read or display a revision preview');
});
