const hash = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

function isCard(card) {
  return typeof card?.title === 'string' && card.title.trim().length > 0 &&
    ['normal', 'high'].includes(card.priority) && typeof card.reviewed === 'boolean';
}

function sameCard(a, b) {
  return isCard(a) && isCard(b) && a.title === b.title && a.priority === b.priority && a.reviewed === b.reviewed;
}

function sameRecipe(a, b) {
  return a?.name === b.name && a?.version === b.version && a?.source_ref === b.source_ref &&
    Array.isArray(a.steps) && a.steps.length === b.steps.length &&
    a.steps.every((step, index) => step.action === b.steps[index].action && step.value === b.steps[index].value);
}

class StaleTrial extends Error {}

export function bindRecipeTrial({ document, currentToken, call, describe, nextId = () => crypto.randomUUID() }) {
  const element = id => document.getElementById('trial-' + id);
  const section = element('section');
  const name = element('name');
  let token;
  let state;
  let recipe;
  let plan;
  let pending;
  let edit = 0;

  const status = message => { element('status').textContent = message; };
  const current = () => Boolean(token && token === currentToken());
  const isActive = request => current() && pending === request && token === request.token;

  function render() {
    element('card').textContent = state ? 'Revision ' + state.revision + ' · ' + describe(state.card) : '';
    element('checkpoint').textContent = state?.checkpoint ? 'Checkpoint · ' + state.checkpoint.name : '';
    name.disabled = Boolean(pending);
    element('preview-apply').disabled = !current() || !state || !recipe || !name.value.trim() || Boolean(pending);
    element('preview-undo').disabled = !current() || !state?.checkpoint || Boolean(pending);
    element('refresh').disabled = !current() || Boolean(pending);
    element('preview').hidden = !plan;
    if (!plan) {
      for (const id of ['preview-name', 'before', 'after']) element(id).textContent = '';
      return;
    }
    element('preview-name').textContent = plan.proof.name;
    element('before').textContent = describe(plan.proof.before);
    element('after').textContent = describe(plan.proof.after);
    element('commit').textContent = plan.proof.operation === 'undo' ? 'Undo batch' : 'Commit batch';
    element('commit').disabled = !current() || Boolean(pending);
    element('cancel').disabled = Boolean(pending);
  }

  function clearPreview() {
    edit++;
    if (plan) status('');
    plan = undefined;
    render();
  }

  function close() {
    token = undefined;
    state = undefined;
    recipe = undefined;
    pending = undefined;
    section.hidden = true;
    name.value = '';
    status('');
    clearPreview();
  }

  function setRecipe(value) {
    recipe = value ? { name: value.name, version: value.version, source_ref: value.source_ref, steps: value.steps } : undefined;
    clearPreview();
  }

  async function refresh(request) {
    const result = await call(request.token, { p_action: 'read' });
    if (!isActive(request)) return;
    if (!Number.isSafeInteger(result?.revision) || result.revision < 0 || !isCard(result.card) ||
        (result.checkpoint !== null && (!uuid.test(result.checkpoint?.event_id) ||
          typeof result.checkpoint.name !== 'string' || result.checkpoint.revision !== result.revision))) {
      throw new Error('The current practice card could not be confirmed.');
    }
    state = result;
    return state;
  }

  async function run(work, retryMessage = 'The saved practice card is unavailable.') {
    if (!current() || pending) return;
    const request = pending = { token, edit };
    render();
    try {
      await work(request);
    } catch (error) {
      if (!isActive(request)) return;
      if ([401, 403].includes(error?.status) || error?.code === '42501') {
        close();
        return;
      }
      if (error instanceof StaleTrial || error?.code === '40001') {
        state = undefined;
        clearPreview();
        try { await refresh(request); }
        catch { /* A later explicit refresh can recover the current card. */ }
        if (isActive(request)) status('The saved card changed. Preview the current revision again.');
      } else {
        status(retryMessage);
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        render();
      }
    }
  }

  async function preview(operation) {
    const checkpoint = state?.checkpoint;
    if (!current() || pending || !state || (operation === 'apply' && (!recipe || !name.value.trim())) ||
        (operation === 'undo' && !checkpoint)) return;
    clearPreview();
    const before = state;
    const args = { p_event_id: nextId(), p_checkpoint_name: operation === 'undo' ? checkpoint.name : name.value.trim() };
    if (operation === 'apply') args.p_recipe = recipe;
    else args.p_target_checkpoint_id = checkpoint.event_id;
    await run(async request => {
      const proof = await call(request.token, { ...args, p_action: 'preview_' + operation });
      if (!isActive(request) || request.edit !== edit) return;
      if (proof?.current_revision !== before.revision || !sameCard(proof.before, before.card)) throw new StaleTrial();
      if (proof.status !== 'preview' || proof.event_id !== args.p_event_id || proof.operation !== operation ||
          proof.name !== args.p_checkpoint_name || proof.target_checkpoint_id !== (args.p_target_checkpoint_id ?? null) ||
          (args.p_recipe ? !sameRecipe(proof.recipe, args.p_recipe) : proof.recipe !== null) ||
          !hash.test(proof.sha256) || !isCard(proof.after)) throw new Error('Invalid preview.');
      plan = { args, proof };
      status(operation === 'undo' ? 'Review the values to restore.' : 'Review the values to commit.');
    }, 'Could not verify the preview. Check the checkpoint name and try again.');
  }

  async function commit() {
    if (!plan) return;
    const { args, proof } = plan;
    await run(async request => {
      const result = await call(request.token, { ...args, p_action: proof.operation, p_preview_sha256: proof.sha256 });
      if (!isActive(request)) return;
      if (!['recorded', 'replayed'].includes(result?.status) || result.event_id !== proof.event_id ||
          result.revision !== proof.current_revision + 1 || !sameCard(result.card, proof.after)) {
        throw new Error('Invalid commit receipt.');
      }
      const readback = await refresh(request);
      if (!isActive(request)) return;
      if (!result.is_current || readback.revision !== result.revision || !sameCard(readback.card, proof.after)) throw new StaleTrial();
      clearPreview();
      status(proof.operation === 'undo' ? 'Restored and verified at revision ' + readback.revision + '.' :
        'Committed and verified at revision ' + readback.revision + '.');
    }, 'The save could not be verified. Retry this same preview.');
  }

  async function read() {
    if (!current() || pending) return;
    state = undefined;
    clearPreview();
    await run(async request => {
      await refresh(request);
      if (isActive(request)) status('');
    });
  }

  async function previewCurrentUndo() {
    if (!current() || pending) return;
    const requestToken = token;
    await read();
    if (!current() || token !== requestToken || pending || !state) return;
    if (!state.checkpoint) {
      status('There is no saved batch to undo.');
      return;
    }
    await preview('undo');
  }

  name.addEventListener('input', clearPreview);
  element('preview-apply').addEventListener('click', () => void preview('apply'));
  element('preview-undo').addEventListener('click', () => void preview('undo'));
  element('refresh').addEventListener('click', () => void read());
  element('commit').addEventListener('click', () => void commit());
  element('cancel').addEventListener('click', clearPreview);

  return {
    close,
    previewCurrentUndo,
    open(sessionToken, rehearsedRecipe) {
      close();
      token = sessionToken;
      section.hidden = false;
      status('Reading the saved practice card…');
      setRecipe(rehearsedRecipe);
      return read();
    },
    setRecipe,
  };
}
