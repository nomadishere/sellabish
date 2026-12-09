export const reference = Object.freeze({
  ledger: 909,
  name: 'Approved gold Tina portrait',
  sha256: '6653e133937e48cfdc90d419e7d3aee06f086063a4c6675dc4889336a7d122d9',
});
export const sample = Object.freeze({
  ledger: 910,
  name: 'Tina-Codex-Version-Two-Avatar-Talking-Preview.mp4',
  sha256: '8c2afcc49f40d983f90eff924aed859d26fde479e01e03333a3837bbf9ab92be',
  durationMs: 5292,
});

const attachmentBucket = 'tina-ryan-attachments';
const rehearsalBucket = 'tina-private-creative-rehearsals';
const digestPattern = /^[a-f0-9]{64}$/;
const ownerPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reviewers = new Set(['Alex', 'Claude', 'Codex', 'Gemini', 'Indra', 'Michelle', 'Professor Indra']);
const exactText = (value, max) => typeof value === 'string' && value.trim() && value.length <= max;

export async function sha256(blob) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function pathFor(bucket, owner, ...parts) {
  if (!ownerPattern.test(owner)) throw new Error('Verified owner required.');
  return [bucket, owner, ...parts].map(encodeURIComponent).join('/');
}

export async function readReference({ owner, request }) {
  const path = pathFor(attachmentBucket, owner, 'tina-live-face', 'approved-master-6653e133.png');
  const response = await request('/storage/v1/object/authenticated/' + path);
  if (!response.ok) throw new Error('Approved portrait unavailable.');
  const blob = await response.blob();
  if (await sha256(blob) !== reference.sha256) throw new Error('Approved portrait did not match its reference.');
  return blob;
}

export async function verifySample(file) {
  if (!file || file.size > 2_000_000 || await sha256(file) !== sample.sha256) {
    throw new Error('Choose the exact greeting preview listed above.');
  }
  return file;
}

export function createHeldDraft({ moments, critic, selectedEdit }) {
  if (!Array.isArray(moments) || moments.length < 1 || moments.length > 6) {
    throw new Error('Mark one to six moments.');
  }
  const ordered = moments.map(({ atMs, note }) => ({ atMs, note })).sort((a, b) => a.atMs - b.atMs);
  if (ordered.some(({ atMs, note }, i) => !Number.isInteger(atMs) || atMs < 0 ||
    atMs > sample.durationMs || !exactText(note, 500) || atMs === ordered[i - 1]?.atMs)) {
    throw new Error('Mark distinct times on this clip and give each one a note.');
  }
  if (!reviewers.has(critic?.reviewer) || !exactText(critic.source, 300) || !exactText(critic.note, 2500)) {
    throw new Error('Enter the separate reviewer, their source receipt and their notes.');
  }
  if (!ordered.some(moment => moment.atMs === selectedEdit?.atMs) || !exactText(selectedEdit.body, 2500)) {
    throw new Error('Choose a marked moment and enter the exact edit to hold.');
  }
  return {
    type: 'creative-rehearsal', version: 1, state: 'held',
    creator: 'Woz', reference, sample,
    moments: ordered,
    critic: { reviewer: critic.reviewer, source: critic.source, note: critic.note },
    selectedEdit: { atMs: selectedEdit.atMs, body: selectedEdit.body },
  };
}

export async function readHeldDraft({ owner, request }, digest) {
  if (!digestPattern.test(digest)) throw new Error('Enter the full receipt SHA-256.');
  const path = pathFor(rehearsalBucket, owner, 'creative-rehearsals', digest + '.json');
  const response = await request('/storage/v1/object/authenticated/' + path);
  if (!response.ok) throw new Error('Private rehearsal receipt unavailable.');
  const blob = await response.blob();
  if (await sha256(blob) !== digest) throw new Error('Private rehearsal receipt did not match its checksum.');
  const parsed = JSON.parse(await blob.text());
  const checked = createHeldDraft(parsed);
  if (JSON.stringify(parsed) !== JSON.stringify(checked)) throw new Error('Unrecognized rehearsal receipt.');
  return checked;
}

export async function holdDraft(access, input) {
  const draft = createHeldDraft(input);
  const body = new Blob([JSON.stringify(draft)], { type: 'application/json' });
  const digest = await sha256(body);
  const path = pathFor(rehearsalBucket, access.owner, 'creative-rehearsals', digest + '.json');
  const response = await access.request('/storage/v1/object/' + path, {
    method: 'POST', headers: { 'x-upsert': 'false' }, body,
  });
  if (!response.ok && response.status !== 409) {
    const failure = response.status === 400 ? await response.json().catch(() => null) : null;
    if (String(failure?.statusCode) !== '409' && failure?.error !== 'Duplicate') {
      throw new Error('Private rehearsal could not be saved.');
    }
  }
  return { digest, draft: await readHeldDraft(access, digest) };
}

export function connectRehearsal(authorize) {
  const get = id => document.getElementById('rehearsal' + id);
  const panel = get('Panel'), player = get('Video'), still = get('Still');
  const status = text => { get('Status').textContent = text; };
  const receipt = get('Receipt');
  let active = false, generation = 0, sourceAttempt = 0, clipAttempt = 0, stillUrl, clipUrl, moments = [];

  function clearMedia() {
    for (const url of [stillUrl, clipUrl]) if (url) URL.revokeObjectURL(url);
    stillUrl = clipUrl = undefined;
    still.removeAttribute('src');
    player.removeAttribute('src');
    player.load();
    player.hidden = still.hidden = true;
    get('Clip').value = '';
    get('Fields').disabled = true;
  }

  function showMoments() {
    const records = moments.map(({ atMs, note }) =>
      new Option((atMs / 1000).toFixed(3) + 's · ' + note, String(atMs)));
    get('MomentList').replaceChildren(...records);
  }

  function showReceipt(saved) {
    receipt.hidden = false;
    get('Digest').textContent = saved.digest;
    const { selectedEdit, critic } = saved.draft;
    get('SavedEdit').textContent = selectedEdit.body;
    get('SavedContext').textContent = (selectedEdit.atMs / 1000).toFixed(3) + 's · ' +
      critic.reviewer + ' · ' + critic.source + '\n' + critic.note;
  }

  panel.addEventListener('toggle', async () => {
    const attempt = ++sourceAttempt;
    if (!active || !panel.open || stillUrl) return;
    status('Checking the approved portrait…');
    try {
      const blob = await readReference(await authorize());
      if (!active || attempt !== sourceAttempt || !panel.open) return;
      stillUrl = URL.createObjectURL(blob);
      still.src = stillUrl;
      still.hidden = false;
      get('Fields').disabled = !clipUrl;
      status('Approved portrait verified.');
    } catch (error) {
      if (active && attempt === sourceAttempt) status(error.message);
    }
  });

  get('Clip').addEventListener('change', async event => {
    const attempt = ++clipAttempt;
    if (clipUrl) URL.revokeObjectURL(clipUrl);
    clipUrl = undefined;
    player.removeAttribute('src');
    player.load();
    player.hidden = true;
    get('Fields').disabled = true;
    try {
      const blob = await verifySample(event.target.files[0]);
      if (!active || attempt !== clipAttempt) return;
      clipUrl = URL.createObjectURL(blob);
      player.src = clipUrl;
      player.hidden = false;
      get('Fields').disabled = !stillUrl;
      status('Greeting preview verified.');
    } catch (error) {
      if (active && attempt === clipAttempt) status(error.message);
    }
  });

  get('Mark').onclick = () => {
    if (!stillUrl || !clipUrl || !Number.isFinite(player.duration) || player.seeking) return;
    const atMs = Math.round(player.currentTime * 1000);
    const note = get('MomentNote').value;
    if (!exactText(note, 500) || moments.length === 6 || moments.some(x => x.atMs === atMs)) {
      status('Add a note at a new time. You can mark up to six moments.');
      return;
    }
    moments.push({ atMs, note });
    showMoments();
    get('MomentList').value = String(atMs);
    get('MomentNote').value = '';
    status('Marked ' + (atMs / 1000).toFixed(3) + 's.');
  };
  get('Remove').onclick = () => {
    moments = moments.filter(moment => String(moment.atMs) !== get('MomentList').value);
    showMoments();
  };

  get('Form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!active || !clipUrl || !stillUrl) return;
    const attempt = generation;
    const button = get('Hold');
    if (button.disabled) return;
    const input = {
      moments: moments.map(moment => ({ ...moment })),
      critic: { reviewer: get('Reviewer').value, source: get('CriticSource').value, note: get('CriticNote').value },
      selectedEdit: { atMs: Number(get('MomentList').value), body: get('Edit').value },
    };
    button.disabled = true;
    status('Saving the private handoff…');
    try {
      createHeldDraft(input);
      const access = await authorize();
      if (attempt !== generation) return;
      const saved = await holdDraft(access, input);
      if (attempt !== generation) return;
      showReceipt(saved);
      status('Held privately. Receipt verified.');
    } catch (error) {
      if (attempt === generation) status(error.message);
    } finally {
      if (attempt === generation) button.disabled = false;
    }
  });

  get('Restore').addEventListener('submit', async event => {
    event.preventDefault();
    if (!active) return;
    const attempt = generation, digest = get('Lookup').value.trim();
    try {
      const draft = await readHeldDraft(await authorize(), digest);
      if (attempt !== generation) return;
      showReceipt({ digest, draft });
      status('Private receipt verified.');
    } catch (error) {
      if (attempt === generation) status(error.message);
    }
  });

  return ownerActive => {
    active = ownerActive;
    ++generation;
    ++sourceAttempt;
    ++clipAttempt;
    panel.hidden = !active;
    panel.open = false;
    clearMedia();
    moments = [];
    showMoments();
    get('Form').reset();
    get('Restore').reset();
    get('Hold').disabled = false;
    receipt.hidden = true;
    for (const id of ['Digest', 'SavedEdit', 'SavedContext']) get(id).textContent = '';
    status('');
  };
}
