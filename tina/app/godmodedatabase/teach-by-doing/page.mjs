import { actions, makeRecipe, recipeRevision, recordSampleChange, rehearseRecipe, reopenRehearsal, runSample } from './recipe.mjs?v=2';
import { bindRecipeTrial } from './recipe-trial.mjs?v=2';
import { readUndoPreviewOwner, undoPreviewReady } from './undo-intent.mjs';

const url = 'https://cstozxwrwbaufyzbetba.supabase.co';
const key = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const sessionKey = 'godmode_session_v1';
const $ = id => document.getElementById(id);
const currentToken = () => {
  try { return JSON.parse(localStorage.getItem(sessionKey))?.a; }
  catch { return undefined; }
};
let owner;
let captured = [];
let recipe;
let evidence;
let identityRead = 0;
let editRevision = 0;
let verifiedOwnerToken;
let verifiedTrialToken;
let requestedUndo;

function status(message) { $('teach-status').textContent = message; }
function captureState() { return `${captured.length} recorded ${captured.length === 1 ? 'action' : 'actions'}.`; }
function describe(card) {
  return `${card.title} · ${card.priority} priority · ${card.reviewed ? 'Reviewed' : 'Awaiting review'}`;
}
function option(value, text) { const item = document.createElement('option'); item.value = value; item.textContent = text; return item; }

const recipeTrial = bindRecipeTrial({
  document, currentToken, describe,
  async call(token, args) {
    const response = await fetch(url + '/rest/v1/rpc/gm_tina_recipe_batch', {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args), signal: AbortSignal.timeout(7000), cache: 'no-store', redirect: 'error',
    });
    const data = await response.json().catch(() => undefined);
    if (!response.ok) throw Object.assign(new Error('Recipe batch request failed.'), { status: response.status, code: data?.code });
    return data;
  },
});

function valueControl(action, value, change) {
  const label = document.createElement('label');
  label.className = 'field';
  if (action === 'reviewed') return { label, read: () => true };
  label.textContent = action === 'rename' ? 'Card title' : 'Priority';
  const field = document.createElement(action === 'rename' ? 'input' : 'select');
  if (action === 'priority') field.append(option('normal', 'Normal'), option('high', 'High'));
  else field.maxLength = 120;
  field.value = value ?? (action === 'priority' ? 'normal' : '');
  field.addEventListener('input', change);
  label.append(field);
  return { label, read: () => field.value };
}

function invalidateEvidence() {
  ++editRevision;
  evidence = undefined;
  recipeTrial.setRecipe();
  $('download').disabled = true;
  $('receipt').hidden = true;
}

function showCapture() {
  const card = runSample(captured);
  $('sample-card').textContent = describe(card);
  $('capture-title').value = card.title;
  $('capture-priority').value = card.priority;
  $('capture-reviewed').disabled = card.reviewed;
  $('practice-controls').disabled = captured.length >= 12 || Boolean(recipe);
  $('capture-steps').replaceChildren(...captured.map(step => {
    const li = document.createElement('li');
    li.textContent = actions[step.action] + (step.action === 'reviewed' ? '' : ' · ' + step.value);
    return li;
  }));
  $('build').disabled = !captured.length || Boolean(recipe);
  $('reset').hidden = !captured.length;
}

function reset() {
  captured = [];
  recipe = undefined;
  invalidateEvidence();
  $('recipe-name').value = '';
  $('recipe-file').value = '';
  $('recipe-steps').replaceChildren();
  $('editor').hidden = true;
  showCapture();
}

function editedSteps() {
  return [...$('recipe-steps').children].map(li => li.readStep());
}

function addEditorRow(step) {
  const row = document.createElement('li');
  const group = document.createElement('fieldset');
  const legend = document.createElement('legend');
  legend.textContent = actions[step.action];
  const field = valueControl(step.action, step.value, invalidateEvidence);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'secondary';
  remove.textContent = 'Remove step';
  remove.addEventListener('click', () => { row.remove(); invalidateEvidence(); });
  group.append(legend);
  if (step.action !== 'reviewed') group.append(field.label);
  group.append(remove);
  row.append(group);
  row.readStep = () => ({ action: step.action, value: field.read() });
  $('recipe-steps').append(row);
}

function ownerIsCurrent() {
  return Boolean(owner && verifiedOwnerToken && verifiedOwnerToken === currentToken());
}

function record(action, value) {
  if (!ownerIsCurrent() || $('practice-controls').disabled) return;
  try {
    const next = recordSampleChange(captured, { action, value });
    if (next === captured) {
      status('The card already has that value.');
    } else {
      captured = next;
      invalidateEvidence();
      status(captureState());
    }
    showCapture();
  } catch (error) { status(error.message); }
}

$('rename-form').addEventListener('submit', event => {
  event.preventDefault();
  record('rename', $('capture-title').value);
});
$('capture-priority').addEventListener('change', () => record('priority', $('capture-priority').value));
$('capture-reviewed').addEventListener('click', () => record('reviewed', true));
$('reset').addEventListener('click', () => { if (ownerIsCurrent()) { reset(); status('New demonstration ready.'); } });
$('build').addEventListener('click', () => {
  if (!ownerIsCurrent() || $('build').disabled) return;
  recipe = makeRecipe({
    actor: owner, capturedSteps: captured, name: 'Sample review workflow',
    captureId: crypto.randomUUID(), capturedAt: new Date().toISOString(),
  });
  displayRecipe();
  status('Draft recipe ready to edit.');
  $('recipe-name').focus();
});
function displayRecipe() {
  $('recipe-name').value = recipe.name;
  $('recipe-steps').replaceChildren();
  recipe.steps.forEach(addEditorRow);
  $('editor').hidden = false;
  showCapture();
}

function showRehearsal(result) {
  evidence = result;
  recipeTrial.setRecipe(recipe);
  $('receipt-summary').textContent = `${recipe.name} · ${recipe.version} · ${recipe.source_ref}`;
  $('receipt-list').replaceChildren(...result.receipt.trace.map(({ card }) => {
    const li = document.createElement('li');
    li.textContent = describe(card);
    return li;
  }));
  $('receipt-hash').textContent = result.sha256;
  $('receipt').hidden = false;
  $('download').disabled = false;
}

$('reopen-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!ownerIsCurrent()) return;
  const input = $('recipe-file');
  const file = input.files[0];
  if (!file || file.size > 65536) {
    status('Choose a Teach by doing receipt file under 64 KiB.');
    return;
  }
  const edit = ++editRevision;
  const actor = owner;
  const token = verifiedOwnerToken;
  const current = () => edit === editRevision && actor === owner && token === currentToken();
  try {
    const saved = JSON.parse(await file.text());
    const result = await reopenRehearsal(saved, actor);
    if (!current()) return;
    captured = result.receipt.recipe.provenance.demonstrated;
    recipe = result.receipt.recipe;
    displayRecipe();
    showRehearsal(result);
    $('reopen').open = false;
    status('Recipe reopened and replay verified.');
  } catch (error) {
    if (current()) status(error instanceof SyntaxError ? 'Choose a saved Teach by doing JSON receipt.' : error.message);
  } finally {
    if (input.files[0] === file) input.value = '';
  }
});
$('recipe-name').addEventListener('input', invalidateEvidence);

$('rehearse').addEventListener('click', async () => {
  if (!ownerIsCurrent() || !recipe) return;
  invalidateEvidence();
  const edit = editRevision;
  const actor = owner;
  try {
    recipe = recipeRevision(recipe, $('recipe-name').value, editedSteps());
    const result = await rehearseRecipe(recipe, actor);
    if (edit !== editRevision || actor !== owner || !ownerIsCurrent()) return;
    showRehearsal(result);
    status('Sandbox rehearsal complete.');
  } catch (error) { if (edit === editRevision) status(error.message); }
});
$('download').addEventListener('click', () => {
  if (!ownerIsCurrent() || !evidence) return;
  const localUrl = URL.createObjectURL(new Blob([JSON.stringify(evidence, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = localUrl;
  link.download = `tina-sandbox-recipe-${recipe.version}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(localUrl), 1000);
});

async function checkOwner() {
  const read = ++identityRead;
  const token = currentToken();
  verifiedOwnerToken = undefined;
  verifiedTrialToken = undefined;
  if (requestedUndo?.token !== token) requestedUndo = undefined;
  $('workbench').hidden = true;
  recipeTrial.close();
  if (!token) { owner = undefined; reset(); status('Sign in to God Mode as the owner to open this workbench.'); return; }
  try {
    const headers = { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    const signal = AbortSignal.timeout(5000);
    const [identity, membership] = await Promise.all([
      fetch(url + '/auth/v1/user', { headers, signal }),
      fetch(url + '/rest/v1/rpc/room_member', { method: 'POST', body: '{}', headers, signal }),
    ]);
    if (!identity.ok || !membership.ok) throw new Error('Owner sign-in is required.');
    const [user, role] = await Promise.all([identity.json(), membership.json()]);
    if (read !== identityRead || token !== currentToken()) return;
    if (role !== 'Woz' || typeof user?.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) throw new Error('Owner sign-in is required.');
    if (owner?.id !== user.id) { reset(); owner = { id: user.id, role }; }
    verifiedOwnerToken = token;
    $('workbench').hidden = false;
    status('Owner signed in.');
    await recipeTrial.open(token, evidence ? recipe : undefined);
    if (read !== identityRead || token !== currentToken()) return;
    verifiedTrialToken = token;
    showRequestedUndo();
  } catch {
    if (read !== identityRead) return;
    requestedUndo = undefined;
    owner = undefined;
    reset();
    status('Sign in to God Mode as the owner to open this workbench.');
  }
}

function showRequestedUndo() {
  if (!requestedUndo?.token || requestedUndo.token !== verifiedTrialToken || requestedUndo.token !== currentToken()) return;
  const matchesOwner = requestedUndo.ownerId === owner?.id;
  requestedUndo = undefined;
  if (matchesOwner) void recipeTrial.previewCurrentUndo();
}

function talkRoomParent() {
  if (window.parent === window) return;
  try {
    const path = window.parent.location.pathname;
    const room = new URL('../simli-test/', location.href).pathname;
    if (path === room || path === room + 'index.html') return window.parent;
  } catch { /* An external embedding has no access to the workbench intent. */ }
}

const roomParent = talkRoomParent();
if (roomParent) {
  window.addEventListener('message', event => {
    const ownerId = readUndoPreviewOwner(event, roomParent, location.origin);
    if (!ownerId) return;
    requestedUndo = { ownerId, token: currentToken() };
    showRequestedUndo();
  });
  roomParent.postMessage(undoPreviewReady, location.origin);
}
window.addEventListener('storage', event => { if (event.key === sessionKey) void checkOwner(); });
void checkOwner();
