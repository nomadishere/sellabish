export const source = Object.freeze({
  id: 'synthetic-review-card',
  revision: 'v1',
  surface: 'teach-by-doing',
});
const startingCard = Object.freeze({ title: 'Sample review', priority: 'normal', reviewed: false });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value, limit) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit;
export const actions = Object.freeze({
  rename: 'Rename the sample card',
  priority: 'Set priority',
  reviewed: 'Mark the sample card reviewed',
});

export function validateStep(step) {
  if (step?.action === 'rename' && text(step.value, 120)) return { action: 'rename', value: step.value.trim() };
  if (step?.action === 'priority' && (step.value === 'normal' || step.value === 'high')) return { action: 'priority', value: step.value };
  if (step?.action === 'reviewed' && step.value === true) return { action: 'reviewed', value: true };
  throw new Error('Choose a valid action for the sample card.');
}

function validateSteps(steps) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 12) throw new Error('Record between one and twelve sample actions.');
  return steps.map(validateStep);
}

function applyStep(card, step) {
  if (step.action === 'rename') return { ...card, title: step.value };
  if (step.action === 'priority') return { ...card, priority: step.value };
  return { ...card, reviewed: true };
}

export function recordSampleChange(steps, raw) {
  if (steps.length >= 12) throw new Error('This demonstration already has twelve actions.');
  const change = validateStep(raw);
  const card = runSample(steps);
  const field = { rename: 'title', priority: 'priority', reviewed: 'reviewed' }[change.action];
  return card[field] === change.value ? steps : [...steps, change];
}

export function runSample(steps) {
  return steps.map(validateStep).reduce(applyStep, { ...startingCard });
}

function requireOwner(actor) {
  if (actor?.role !== 'Woz' || typeof actor.id !== 'string' || !uuid.test(actor.id)) throw new Error('Owner sign-in is required.');
}

export function makeRecipe({ actor, capturedSteps, name, captureId, capturedAt }) {
  requireOwner(actor);
  if (typeof captureId !== 'string' || !uuid.test(captureId) ||
      typeof capturedAt !== 'string' || !Number.isFinite(Date.parse(capturedAt))) throw new Error('The demonstration has no valid receipt.');
  const demonstrated = validateSteps(capturedSteps).map(Object.freeze);
  const provenance = Object.freeze({
    actor: Object.freeze({ id: actor.id, role: actor.role }),
    source,
    captureId,
    capturedAt,
    demonstrated: Object.freeze(demonstrated),
  });
  return recipeRevision({ provenance }, name, demonstrated);
}

export function recipeRevision(previous, name, steps) {
  if (!text(name, 90)) throw new Error('Enter a recipe name up to 90 characters.');
  const cleanName = name.trim();
  const cleanSteps = validateSteps(steps).map(Object.freeze);
  if (previous.name === cleanName && JSON.stringify(previous.steps) === JSON.stringify(cleanSteps)) return previous;
  const version = 'v' + (Number(previous.version?.slice(1) || 0) + 1);
  return buildRecipe(previous.provenance, cleanName, cleanSteps, version);
}

function buildRecipe(provenance, name, steps, version) {
  return Object.freeze({
    name,
    kind: 'skill',
    status: 'draft',
    version,
    agents: Object.freeze(['Tina']),
    trigger_words: Object.freeze([]),
    source_ref: `${source.surface}/${source.id}@${source.revision}#${provenance.captureId}`,
    how_text: steps.map((step, index) => {
      const value = step.action === 'reviewed' ? '' : `: ${step.value}`;
      return `${index + 1}. ${actions[step.action]}${value}`;
    }).join('\n'),
    provenance,
    steps: Object.freeze(steps),
  });
}

export async function rehearseRecipe(recipe, actor) {
  requireOwner(actor);
  const provenance = recipe?.provenance;
  if (recipe?.kind !== 'skill' || recipe.status !== 'draft' ||
      provenance?.actor?.id !== actor.id || provenance.actor.role !== actor.role ||
      provenance.source?.id !== source.id ||
      provenance.source.revision !== source.revision ||
      provenance.source.surface !== source.surface) throw new Error('The recipe belongs to a different owner or sample revision.');
  const steps = validateSteps(recipe.steps);
  const trace = [];
  let card = { ...startingCard };
  for (const step of steps) {
    card = applyStep(card, step);
    trace.push({ step, card });
  }
  const receipt = { format: 'tina-sandbox-rehearsal-v1', recipe, trace };
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(receipt)));
  const sha256 = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { receipt, sha256 };
}

export async function reopenRehearsal(file, actor) {
  requireOwner(actor);
  const input = file?.receipt?.recipe;
  if (file?.receipt?.format !== 'tina-sandbox-rehearsal-v1' || typeof file.sha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(file.sha256) || typeof input?.version !== 'string' ||
      !/^v[1-9][0-9]{0,8}$/.test(input.version) || !text(input.name, 90)) {
    throw new Error('Choose a saved Teach by doing recipe and receipt.');
  }
  const provenance = input.provenance;
  if (provenance?.actor?.id !== actor.id || provenance.actor.role !== actor.role ||
      provenance.source?.id !== source.id || provenance.source.revision !== source.revision ||
      provenance.source.surface !== source.surface) {
    throw new Error('This recipe belongs to a different owner or practice card version.');
  }
  const original = makeRecipe({
    actor, name: input.name, captureId: provenance.captureId,
    capturedAt: provenance.capturedAt, capturedSteps: provenance.demonstrated,
  });
  if (input.version === 'v1' && JSON.stringify(input.steps) !== JSON.stringify(original.steps)) {
    throw new Error('The original recipe steps do not match the demonstration.');
  }
  const recipe = buildRecipe(original.provenance, input.name.trim(), validateSteps(input.steps).map(Object.freeze), input.version);
  const rebuilt = await rehearseRecipe(recipe, actor);
  if (rebuilt.sha256 !== file.sha256 || JSON.stringify(rebuilt.receipt) !== JSON.stringify(file.receipt)) {
    throw new Error('The saved recipe or replay receipt has changed.');
  }
  return rebuilt;
}
