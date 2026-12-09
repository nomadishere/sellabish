import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { makeRecipe, recipeRevision, recordSampleChange, rehearseRecipe, reopenRehearsal, runSample, validateStep } from './recipe.mjs';

const owner = { id: 'a8300000-0000-4000-8000-000000000001', role: 'Woz' };
const capture = {
  actor: owner, capturedAt: '2026-12-08T22:00:00.000Z', captureId: 'a8300000-0000-4000-8000-000000000002',
  capturedSteps: [
    { action: 'rename', value: 'Review sample changes' }, { action: 'priority', value: 'high' },
    { action: 'reviewed', value: true },
  ],
  name: 'Review a sample card',
};

test('demonstration becomes a registry-shaped draft with exact owner and source', () => {
  const recipe = makeRecipe(capture);
  assert.equal(recipe.kind, 'skill');
  assert.equal(recipe.status, 'draft');
  assert.equal(recipe.version, 'v1');
  assert.deepEqual(recipe.agents, ['Tina']);
  assert.deepEqual(recipe.trigger_words, []);
  assert.equal(recipe.source_ref, 'teach-by-doing/synthetic-review-card@v1#' + capture.captureId);
  assert.deepEqual(recipe.provenance.actor, owner);
  assert.deepEqual(recipe.provenance.demonstrated, capture.capturedSteps);
  assert.match(recipe.how_text, /1\. Rename the sample card: Review sample changes\n2\. Set priority: high\n3\. Mark the sample card reviewed/);
  assert.throws(() => { recipe.provenance.demonstrated[0].value = 'corrupted source'; }, TypeError);
  assert.throws(() => makeRecipe({...capture,actor:{...owner,role:'Alex'}}), /Owner sign-in/);
  assert.throws(() => makeRecipe({...capture,captureId:'invalid'}), /no valid receipt/);
});

test('edited recipe rehearses from a clean sample and produces stable exact evidence', async () => {
  const original = makeRecipe(capture);
  const edited = recipeRevision(original,'Review renamed sample',[
    {action:'rename', value:'Revised synthetic title'}, {action:'reviewed',value:true},
  ]);
  assert.equal(edited.version,'v2');
  assert.deepEqual(edited.provenance,original.provenance);
  assert.equal(recipeRevision(edited,edited.name,edited.steps),edited);
  const result=await rehearseRecipe(edited,owner);
  assert.equal(result.receipt.trace.length,2);
  assert.deepEqual(result.receipt.trace[1].card,{title:'Revised synthetic title',priority:'normal',reviewed:true});
  assert.deepEqual(runSample(capture.capturedSteps),{title:'Review sample changes',priority:'high',reviewed:true});
  assert.deepEqual(await rehearseRecipe(edited,owner),result);
  assert.equal(result.sha256,createHash('sha256').update(JSON.stringify(result.receipt)).digest('hex'));
  assert.notEqual((await rehearseRecipe(original,owner)).sha256,result.sha256);
  assert.deepEqual(runSample([]),{title:'Sample review',priority:'normal',reviewed:false});
});

test('guest, another actor, stale source and unknown actions fail closed', async () => {
  const recipe = makeRecipe(capture);
  await assert.rejects(rehearseRecipe(recipe,{...owner,role:'Alex'}),/Owner sign-in/);
  await assert.rejects(rehearseRecipe(recipe,{...owner,id:'a8300000-0000-4000-8000-000000000009'}),/different owner/);
  await assert.rejects(rehearseRecipe({...recipe,provenance:{...recipe.provenance,source:{...recipe.provenance.source,revision:'v2'}}},owner),/sample revision/);
  await assert.rejects(rehearseRecipe({...recipe,status:'live'},owner),/sample revision/);
  await assert.rejects(rehearseRecipe({...recipe,steps:[{action:'send',value:'https://outside.invalid'}]},owner),/valid action/);
  assert.throws(() => validateStep({action:'priority',value:'approve'}),/valid action/);
  assert.throws(() => recipeRevision(recipe,'Too many',Array(13).fill(recipe.steps[0])),/twelve sample actions/);
});

test('direct card actions record only real state changes in order', () => {
  const start = Object.freeze([]);
  assert.equal(recordSampleChange(start, { action:'rename', value:'Sample review' }), start);
  assert.equal(recordSampleChange(start, { action:'priority', value:'normal' }), start);
  let steps = start;
  for (const step of capture.capturedSteps) steps = recordSampleChange(steps, step);
  assert.deepEqual(steps, capture.capturedSteps);
  assert.equal(recordSampleChange(steps, { action:'reviewed', value:true }), steps);
  assert.equal(runSample(steps).title, 'Review sample changes');
  assert.throws(() => recordSampleChange(steps, { action:'send', value:'elsewhere' }), /valid action/);
  assert.throws(() => recordSampleChange(Array(12).fill(steps[0]), steps[1]), /twelve actions/);
});

test('a downloaded receipt reopens the exact edited version and preserves its demonstration', async () => {
  const original = makeRecipe(capture);
  const revised = recipeRevision(original, 'Review after revisions', [{ action:'rename', value:'Approved practice title' }]);
  const result = await rehearseRecipe(revised, owner);
  const persisted = JSON.parse(JSON.stringify(result));
  const reopened = await reopenRehearsal(persisted, owner);
  assert.deepEqual(reopened, result);
  assert.equal(reopened.receipt.recipe.version, 'v2');
  assert.deepEqual(reopened.receipt.recipe.provenance.demonstrated, original.steps);
  const next = recipeRevision(reopened.receipt.recipe, 'Another revision', revised.steps);
  assert.equal(next.version, 'v3');
  assert.equal(next.source_ref, original.source_ref);
  assert.equal(Object.isFrozen(reopened.receipt.recipe.steps), true);
});

test('a saved receipt rejects another owner, a different source or a rewritten trace', async () => {
  const makePersisted = async () => JSON.parse(JSON.stringify(await rehearseRecipe(makeRecipe(capture),owner)));
  const wrongOwner = { id: 'a8300000-0000-4000-8000-000000000059', role:'Woz' };
  await assert.rejects(reopenRehearsal(await makePersisted(), wrongOwner), /different owner/);

  const wrongSource = await makePersisted();
  wrongSource.receipt.recipe.provenance.source.revision = 'v2';
  wrongSource.sha256 = createHash('sha256').update(JSON.stringify(wrongSource.receipt)).digest('hex');
  await assert.rejects(reopenRehearsal(wrongSource, owner), /practice card version/);

  const changedTrace = await makePersisted();
  changedTrace.receipt.trace[0].card.title = 'Something never demonstrated';
  changedTrace.sha256 = createHash('sha256').update(JSON.stringify(changedTrace.receipt)).digest('hex');
  await assert.rejects(reopenRehearsal(changedTrace, owner), /receipt has changed/);

  const changedStep = await makePersisted();
  changedStep.receipt.recipe.steps[0].value = 'Someone edited a v1 recipe without revising it';
  await assert.rejects(reopenRehearsal(changedStep, owner), /original recipe steps/);
});
