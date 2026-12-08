const list = document.getElementById('workerSnapshot');
const state = document.getElementById('workerStatus');
const refresh = document.getElementById('workerRefresh');
const stale = document.getElementById('workerStale');
const checkpointLimitMs = 10 * 60 * 1000;

function add(parent, tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  parent.append(node);
  return node;
}

export function connectWorkerBoard(readSnapshot) {
  let request = 0;
  let savedAt;
  let staleTimer;

  function showAge() {
    const expired = savedAt && Date.now() - savedAt.getTime() >= checkpointLimitMs;
    stale.hidden = !expired;
    stale.textContent = expired ? 'This checkpoint is over 10 minutes old. Current worker activity is unverified.' : '';
  }

  async function load() {
    const current = ++request;
    refresh.disabled = true;
    state.textContent = 'Loading the latest saved checkpoint…';
    try {
      const snapshot = await readSnapshot();
      if (current !== request) return;
      list.replaceChildren();
      if (!snapshot) {
        savedAt = null;
        clearTimeout(staleTimer);
        showAge();
        state.textContent = 'No worker checkpoint is available for this session.';
        return;
      }
      savedAt = new Date(snapshot.savedAt);
      state.textContent = 'Saved checkpoint · ' + new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium', timeStyle: 'short',
      }).format(savedAt);
      clearTimeout(staleTimer);
      showAge();
      const remaining = checkpointLimitMs - (Date.now() - savedAt.getTime());
      if (remaining > 0) staleTimer = setTimeout(showAge, remaining);
      for (const worker of snapshot.workers) {
        const card = document.createElement('article');
        card.className = 'worker-card';
        list.append(card);
        add(card, 'h3', worker.work);
        add(card, 'p', worker.worker, 'muted');
        add(card, 'p', worker.status, 'worker-state');
        add(card, 'p', worker.lastAction);
        const evidence = document.createElement('dl');
        card.append(evidence);
        for (const [label, value] of [
          ['Assigned mode', worker.assignedMode],
          ['Rule load evidence', worker.ruleEvidence],
          ['Worker acknowledgment', worker.acknowledgment],
          ['Stop gate', worker.gate],
          ['Worker chat', worker.chat],
        ]) {
          add(evidence, 'dt', label);
          add(evidence, 'dd', value || 'Unverified');
        }
      }
    } catch {
      if (current === request) state.textContent = 'The worker checkpoint could not be verified. Try refreshing.';
    } finally {
      if (current === request) refresh.disabled = false;
    }
  }

  refresh.addEventListener('click', load);
  return load;
}
