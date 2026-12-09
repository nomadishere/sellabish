import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { selectRoundSummary } from '../creative-room/round-selection.mjs';
import { pointEditId, pointEditPin, readPointEdit } from '../point-edit.mjs';
import { connectPointWorkbench } from './point-workbench.mjs';

const id = '43400000-0000-4000-8000-000000000001';
const original = 'A 🌙 gold circle, then gold trim.';
const start = original.lastIndexOf('gold');
const row = {id:10, round_no:7, version_no:5, board_version:'v5', summary:original};

test('handoff carries only a UUID and binds the selected occurrence to the exact revision', async () => {
  assert.equal(pointEditId('#point-edit=' + id),id);
  assert.equal(pointEditId('#point-edit=' + id + '&text=gold'),undefined);
  const selection = selectRoundSummary(row,start,start+4);
  const pin = await pointEditPin(selection);
  assert.deepEqual(pin, {
    row:10, round:7, version:5, board_version:'v5', start:start-1, span:4,
    source_sha:createHash('sha256').update(original).digest('hex'),
  });
  assert.equal(readPointEdit(id,{...pin,id,state:'ready',revision:0,excerpt:'gold',selected_text:'altered'}),undefined);
  assert.equal(readPointEdit(id,{...pin,id,state:'preview',revision:0,excerpt:'gold',before:'gold',after:'silver',
    operation:'undo',preview_sha:'a'.repeat(64)}),undefined);
});

test('the workbench ignores late private data after clearing the displayed room', async () => {
  class Element extends EventTarget {
    set textContent(value) { this.text = value; }
    get textContent() { return this.text; }
    value = '';
  }
  const nodes = new Map();
  const panel = { querySelector(selector) {
    const id = selector.match(/"([^"]+)"/)[1];
    if (!nodes.has(id)) nodes.set(id,new Element());
    return nodes.get(id);
  } };
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const pin = await pointEditPin(selectRoundSummary(row,start,start+4));
  const workbench = connectPointWorkbench(panel,{
    readHash:()=> '#point-edit=' + id, clearHash() {}, room:()=> 'verified-room',
    request: async () => pending,
  });
  const loading = workbench.load();
  assert.equal(panel.hidden,false);
  workbench.clear();
  finish(Response.json({...pin,id,state:'ready',revision:0,excerpt:'gold',selected_text:'gold'}));
  await loading;
  assert.equal(panel.hidden,true);
  assert.equal(workbench.context(),undefined);
});
