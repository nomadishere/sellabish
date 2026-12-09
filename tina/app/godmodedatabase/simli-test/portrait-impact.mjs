const subject = 'mini.rules#1166@1';
const approvalPlan = 'mini.docs#553@5';
const approvalTurn = 9000003267;
const assetKey = 'portrait:approved-original';
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Denver', dateStyle: 'medium', timeStyle: 'short',
});
const relationshipNames = {
  widens: 'Widens',
  extends: 'Extends',
  references_owner_pilot: 'References the owner pilot',
  documents_original: 'Documents the original',
};
const unknownNames = {
  linked_screen_and_thumbnail: 'Screen and thumbnail lineage',
  currently_selected_room_avatar: 'Current room avatar',
  external_sharing_or_provider_use: 'External sharing and provider use',
  hosted_intake_automation: 'Hosted intake automation',
};

const node = (document, tag, text) => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

function appendList(container, heading, entries) {
  const { ownerDocument } = container;
  const list = ownerDocument.createElement('ul');
  for (const text of entries) list.append(node(ownerDocument, 'li', text));
  container.append(node(ownerDocument, 'h3', heading), list);
}

export function portraitImpactView(trace) {
  if (trace?.schema_version !== 1 || trace.subject !== subject || trace.approval_plan !== approvalPlan ||
    !['partial', 'source_mismatch'].includes(trace.status) ||
    !Number.isFinite(Date.parse(trace.observed_at)) || typeof trace.proposed_change !== 'string' ||
    (trace.approval_receipt && trace.approval_receipt.id !== approvalTurn) ||
    !['nodes', 'edges', 'permissions', 'unknown_edges', 'impact'].every(key => Array.isArray(trace[key]))) {
    throw new Error('Unexpected portrait impact evidence.');
  }

  const sources = new Map(trace.nodes.map(source => [source.key, source]));
  const evidence = trace.nodes.map(source => {
    const identity = source.key === assetKey ? 'mini.docs#220@2' : source.key;
    return `${source.title} · ${identity}${source.status ? ' · ' + source.status : ''}`;
  });
  const relationships = trace.edges.map(edge =>
    `${sources.get(edge.from)?.title || edge.from} · ${relationshipNames[edge.relationship] || edge.relationship} · ` +
    `${sources.get(edge.to)?.title || edge.to} · Evidence ${edge.receipt}`);
  const unknown = trace.unknown_edges.map(edge => `${unknownNames[edge.relationship] || edge.relationship} · ${edge.reason}`);
  const areas = trace.impact.map(item => `${item.affected} · ${item.review} · Evidence ${item.basis}`);
  const asset = sources.get(assetKey);

  return {
    state: trace.status,
    checkedAt: dateFormat.format(new Date(trace.observed_at)) + ' Mountain time',
    change: trace.proposed_change,
    approval: trace.approval_receipt ? 'Plan #553 v5 · Woz approval turn #9000003267' : 'Plan #553 v5 · approval evidence unavailable',
    asset: /^[a-f0-9]{64}$/.test(asset?.sha256 || '') ? asset.sha256 : '',
    ownerRead: trace.permissions.some(permission => permission.status === 'recorded_owner_read'),
    evidence, relationships, unknown, areas,
  };
}

export function renderPortraitImpact(container, trace) {
  const view = portraitImpactView(trace);
  const { ownerDocument } = container;
  const body = ownerDocument.createDocumentFragment();
  body.append(
    node(ownerDocument, 'h3', 'Rule #1166 · v1'),
    node(ownerDocument, 'p', view.change),
    node(ownerDocument, 'p', 'Evidence checked ' + view.checkedAt),
    node(ownerDocument, 'p', view.approval),
  );
  if (view.asset) {
    const pin = node(ownerDocument, 'p', 'Approved original SHA-256 ');
    pin.append(node(ownerDocument, 'code', view.asset));
    body.append(pin);
  }
  if (view.ownerRead) {
    body.append(node(ownerDocument, 'p', 'Recorded access · The portrait’s authenticated read policy requires the account’s own Storage folder.'));
  }
  appendList(body, 'Areas to review', view.areas);
  appendList(body, 'Recorded relationships', view.relationships.length ? view.relationships : ['Recorded relationships unavailable.']);
  appendList(body, 'Versioned sources', view.evidence.length ? view.evidence : ['Versioned sources unavailable.']);
  appendList(body, 'Unknown dependencies', view.unknown);
  container.replaceChildren(body);
  return view.state;
}

export function connectPortraitImpact(panel, { canRead, readTrace }) {
  const target = panel.querySelector('[data-impact-content]');
  const feedback = panel.querySelector('[data-impact-status]');
  const reload = panel.querySelector('[data-impact-refresh]');
  let active;

  function clear() {
    active?.abort();
    active = undefined;
    feedback.textContent = '';
    reload.disabled = false;
    target.replaceChildren();
  }

  async function load() {
    if (!panel.open || !canRead()) return;
    clear();
    const request = new AbortController();
    active = request;
    const current = () => active === request && panel.open && canRead();
    reload.disabled = true;
    feedback.textContent = 'Checking impact evidence…';
    try {
      const trace = await readTrace(request.signal);
      if (!current()) return;
      if (!trace) {
        clear();
        return;
      }
      const state = renderPortraitImpact(target, trace);
      feedback.textContent = state === 'partial'
        ? 'Partial dependency evidence.'
        : 'Some expected sources no longer match.';
    } catch {
      if (current()) feedback.textContent = 'Impact evidence is unavailable. Try again.';
    } finally {
      if (active === request) reload.disabled = false;
    }
  }

  panel.addEventListener('toggle', () => {
    if (panel.open) void load();
    else clear();
  });
  reload.addEventListener('click', () => { void load(); });

  return () => {
    clear();
    panel.open = false;
  };
}
