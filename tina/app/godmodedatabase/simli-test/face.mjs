import '../named-wake.js?v=2';
import { isAvatarId, loadInventory, showInventory } from './avatar-inventory.mjs?v=portrait2';
import { createMicrophone } from './microphone.mjs?v=guest-audio1';
import { createAmbientMicrophone } from './ambient-microphone.mjs?v=guest-audio1';
import { createPortraitAudio } from './portrait-audio.mjs?v=guest-audio1';
import { startPortraitBlink } from './portrait-blink.mjs?v=portrait6';
import { decodeAudio, resampleForSimli, voiceEvents } from './voice-stream.mjs';
import { openOwnGpu, ownGpuUrl } from './own-gpu-face.mjs?v=flashhead2';
import { formatModeReceipt } from './mode-receipt.mjs?v=1';
import { createCodexRoom, isCodexAddress, readCodexAddress } from './codex-room.mjs?v=3';
import { renderApproachComparison } from './approach-comparison.mjs?v=verified-receipts1';
import { connectPortraitImpact } from './portrait-impact.mjs';
import { comparisonTask, readTaskmasterComparisons } from './taskmaster-comparison.mjs?v=verified-receipts1';
import { isUndoBatchIntent, isUndoPreviewMessage, undoBatchSource, undoPreviewReady, undoPreviewRequest } from '../teach-by-doing/undo-intent.mjs?v=2';
import { connectRoomCamera } from './room-camera.mjs';
import { browserCommand, connectRoomBrowser } from './room-browser.mjs?v=1';
import { connectRoomScreenSnapshot, screenSnapshotCommand } from './room-screen-snapshot.mjs?v=voice1';
import { connectPointWorkbench } from './point-workbench.mjs';
import { connectRoomWalk } from './room-walk.mjs';
import { guestCallRpc } from './guest-call.mjs?v=guest-audio1';
import { bindOwnerGuestCall } from './guest-call-owner.mjs?v=guest-audio1';

const api = 'https://cstozxwrwbaufyzbetba.supabase.co';
const options = new URLSearchParams(location.search);
const motion = options.get('motion');
const handsFree = options.get('turns') === 'hands-free';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const publishableKey = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const functions = api + '/functions/v1';
const codexRoom = options.get('codexRoom') === '0' ? null : createCodexRoom({ api, signedHeaders });
const conversationId = 'da93f4e2-21d9-4044-89fc-a80b279c6a36';
const portraitDigest = '6653e133937e48cfdc90d419e7d3aee06f086063a4c6675dc4889336a7d122d9';
const codexV2Portrait = {
  url: '/img/tina-face-v2-display.jpg',
  digest: '9c44d429d2af888cf1b9115d8fbc2b290d4fbf0ddc560036dcde670a2399ed96',
  label: 'Codex Version Two Avatar',
};
const sessionKey = 'godmode_session_v1';
const byId = id => document.getElementById(id);
const ui = Object.fromEntries([
  'audio', 'check', 'conversation', 'diagnostics', 'eye', 'face', 'inventory', 'log', 'message',
  'portrait', 'prompt', 'room-sign-in', 'send', 'stage', 'start', 'status', 'stop', 'talk', 'video',
].map(id => [id, byId(id)]));
const ear = byId('ear-mode');
const codexWakeStatus = byId('codex-wake-status');
const workDrafts = byId('work-drafts');
const teachWorkbench = byId('teach-workbench');
const teachFrame = byId('teach-frame');
let readyTeachDocument;
let queuedUndoPreview;
let undoArchiveTurn;
const workDraftList = byId('work-draft-list');
const taskmasterResults = byId('taskmaster-results');
const comparisonPanel = byId('room-comparisons');
const releaseCheckStatus = byId('release-check-status');
const downloadPortrait = byId('download-portrait');

const requestedFace = options.get('face');
if (isAvatarId(requestedFace)) {
  ui.face.append(new Option('Simli avatar from this link', requestedFace));
  ui.face.value = requestedFace;
} else if (requestedFace === 'flashhead') {
  ui.face.value = 'flashhead';
} else if (options.get('avatar') === 'codex-v2') {
  ui.face.value = 'portrait-v2';
}

let refreshInFlight;
function readSession() {
  try { return JSON.parse(localStorage.getItem(sessionKey) || 'null'); } catch { return null; }
}

class RoomSignInRequired extends Error {}

async function refresh(session) {
  try {
    const response = await fetch(api + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.r }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const next = await response.json();
    if (!next.access_token) return null;
    localStorage.setItem(sessionKey, JSON.stringify({
      a: next.access_token,
      r: next.refresh_token,
      e: next.expires_at || Math.floor(Date.now() / 1000) + (next.expires_in || 3600),
    }));
    return next.access_token;
  } catch { return null; }
}

async function signedHeaders() {
  const session = readSession();
  if (!session?.a) throw new RoomSignInRequired('Sign in to open this room.');
  let token = session.a;
  if (session.e && session.e < Math.floor(Date.now() / 1000) + 60) {
    if (session.r && !refreshInFlight) refreshInFlight = refresh(session).finally(() => { refreshInFlight = null; });
    token = await refreshInFlight;
    if (!token) throw new RoomSignInRequired('Your God Mode sign-in expired.');
  }
  return { apikey: publishableKey, Authorization: 'Bearer ' + token };
}

async function requireWoz(headers) {
  const options = { headers, signal: AbortSignal.timeout(10000) };
  const identity = await fetch(api + '/auth/v1/user', options);
  if (identity.status === 401 || identity.status === 403) throw new RoomSignInRequired('Your God Mode sign-in expired.');
  if (!identity.ok) throw new Error('Could not verify your God Mode sign-in. Try again.');
  const { id } = await identity.json();
  if (typeof id !== 'string' || !id) throw new RoomSignInRequired('Your God Mode sign-in expired.');
  const response = await fetch(api + '/rest/v1/members?user_id=eq.' + encodeURIComponent(id) + '&select=member&limit=1', options);
  if (response.status === 401) throw new RoomSignInRequired('Your God Mode sign-in expired.');
  if (!response.ok) throw new Error('Could not verify room access. Try again.');
  const members = await response.json();
  if (members?.[0]?.member !== 'Woz') throw new Error('This Tina preview is available to Woz.');
  return id;
}

function portraitPath(owner) {
  return ['tina-ryan-attachments', owner, 'tina-live-face', 'approved-master-6653e133.png']
    .map(encodeURIComponent).join('/');
}

async function matchingPortrait(blob, expected = portraitDigest) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
  return hex === expected;
}

async function readPrivatePortrait(headers, owner) {
  return fetch(api + '/storage/v1/object/authenticated/' + portraitPath(owner), {
    headers, signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'error',
  });
}

async function approvedPortraitBlob(headers, owner) {
  const response = await readPrivatePortrait(headers, owner);
  if (!response.ok) throw new Error('Approved portrait unavailable.');
  const blob = await response.blob();
  if (!await matchingPortrait(blob)) throw new Error('Approved portrait checksum mismatch.');
  return blob;
}

const isPortrait = value => value === 'portrait' || value === 'portrait-v2';

function limitFaceChoices(toPortraits) {
  for (const option of ui.face.options) {
    option.disabled = toPortraits && !isPortrait(option.value);
  }
}

async function loadPortrait(canvas, headers, owner, variant, allowFallback) {
  if (variant === 'portrait-v2') {
    const response = await fetch(codexV2Portrait.url, {
      signal: AbortSignal.timeout(8000), cache: 'no-store', redirect: 'error',
    });
    if (!response.ok) throw new Error('Codex Version Two Avatar could not load.');
    const blob = await response.blob();
    if (!await matchingPortrait(blob, codexV2Portrait.digest)) {
      throw new Error('Codex Version Two Avatar did not match its saved image.');
    }
    const url = URL.createObjectURL(blob);
    try {
      return { face: await window.TinaPortrait.attach(canvas, url), label: codexV2Portrait.label };
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  try {
    const url = URL.createObjectURL(await approvedPortraitBlob(headers, owner));
    try {
      const face = await window.TinaPortrait.attach(canvas, url);
      return { face, label: 'Codex Version One Avatar' };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch (error) {
    if (!allowFallback) throw error;
    const face = await window.TinaPortrait.attach(canvas, '../tina-liquid-gold.png');
    return { face, label: 'fallback portrait' };
  }
}

async function preparePortrait(headers, owner, variant, allowFallback = false) {
  const canvas = ui.portrait.cloneNode(false);
  const portrait = await loadPortrait(canvas, headers, owner, variant, allowFallback);
  let createPose;
  if (motion === 'head' && portrait.face.supportsBlink) {
    try {
      ({ createPortraitPose: createPose } = await import('./portrait-pose.mjs?v=portrait21'));
    } catch {
      // The 2D portrait can still speak and blink.
    }
  }
  return { ...portrait, canvas, createPose };
}

function status(message, error = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
}

function showRoomSignIn(required, message = 'Sign in to open this room.') {
  ui['room-sign-in'].hidden = !required;
  ui.start.hidden = required;
  ui.check.disabled = required;
  downloadPortrait.disabled = required;
  status(required ? message : 'Start when you’re ready.', required);
}

if (ui.face.value === 'portrait-v2') {
  ui['room-sign-in'].setAttribute('href', '../?return=codex-avatar-v2');
} else if (codexRoom) {
  ui['room-sign-in'].setAttribute('href', '../?return=codex-face');
}
showRoomSignIn(!readSession()?.a);

downloadPortrait.addEventListener('click', async () => {
  downloadPortrait.disabled = true;
  try {
    const headers = await signedHeaders();
    const owner = await requireWoz(headers);
    const url = URL.createObjectURL(await approvedPortraitBlob(headers, owner));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Tina-Codex-Version-One-Avatar.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    ui.inventory.textContent = 'Downloaded Codex Version One Avatar.';
  } catch (error) {
    if (error instanceof RoomSignInRequired) showRoomSignIn(true, error.message);
    ui.inventory.textContent = 'The approved portrait could not be downloaded.';
  } finally {
    downloadPortrait.disabled = !ui['room-sign-in'].hidden;
  }
});

function log(message) {
  ui.diagnostics.hidden = false;
  const row = document.createElement('div');
  row.textContent = message;
  ui.log.append(row);
  if (ui.log.childElementCount > 25) ui.log.firstElementChild.remove();
}

ui.check.addEventListener('click', async () => {
  ui.check.disabled = true;
  ui.inventory.textContent = 'Checking Simli…';
  try {
    const inventory = await loadInventory(functions + '/tina-simli-face', await signedHeaders());
    showInventory(inventory, ui.face, ui.inventory);
  } catch (error) {
    ui.inventory.textContent = error.message;
  } finally {
    ui.check.disabled = false;
  }
});

let output;
let modeSession;
let turn;
let micState = 'idle';
let earMode = 'off';
let ambientListening = false;
let wakeTimer;
let screenLock;
let listeningRevision = 0;
let conversationOwner;
let codexWakeTimer;
let codexJob;
let stopCodexSpeech;
let reportedCodexVoice;
const roomCamera = connectRoomCamera(byId('room-camera'), {
  isOwner: () => Boolean(output && conversationOwner && workDraftSessionMatches(readSession()?.a)),
  canFocus: () => Boolean(output?.canCameraFocus?.() && !reducedMotion.matches && !ui.stage.hidden),
  onFocus: (...position) => output?.setCameraFocus?.(...position),
});
const roomScreenSnapshot = connectRoomScreenSnapshot(byId('room-screen-snapshot'), {
  currentRoom() {
    const session = readSession();
    return output && session?.e > Date.now() / 1000 && workDraftSessionMatches(session.a) ? modeSession : undefined;
  },
  roomExpiresAt: () => Number(readSession()?.e) * 1000,
  getCredentials: signedHeaders,
  async request(action, headers, data, { signal, keepalive = false }) {
    const response = await fetch(api + '/rest/v1/rpc/gm_tina_room_screen_snapshot', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_conversation_id: conversationId, p_action: action, ...data }),
      cache: 'no-store', redirect: 'error', signal, keepalive,
    });
    if (!response.ok) throw new Error('Private screen snapshot request failed.');
    return response.json();
  },
});
const roomWalk = connectRoomWalk(document, {
  isOwner() {
    const session = readSession();
    return Boolean(output && session?.e > Date.now() / 1000 && workDraftSessionMatches(session.a));
  },
  reducedMotion,
});
const pointWorkbench = connectPointWorkbench(byId('point-workbench'), {
  readHash: () => location.hash,
  clearHash: () => window.history.replaceState(window.history.state, '', location.pathname + location.search),
  room() {
    const session = readSession();
    return output && session?.e > Date.now() / 1000 && workDraftSessionMatches(session.a) ? modeSession : undefined;
  },
  async request(path, opts) {
    const headers = await signedHeaders();
    return fetch(api + path, { ...opts, headers: { ...headers, 'Content-Type': 'application/json' } });
  },
});
const roomBrowser = connectRoomBrowser(document, {
  room() {
    const session = readSession();
    return output && session?.e > Date.now() / 1000 && workDraftSessionMatches(session.a) ? modeSession : undefined;
  },
});
const history = [];
const wakeGate = window.createNamedWakeGate();
const wakeRoute = 'face-preview';
const quietStatus = 'Tina is quiet. Say or type “Hey Tina” to resume.';
const listeningStatus = codexRoom ? 'Listening for “Hey Tina” or “Hey Codex.”' : 'Listening for “Hey Tina.”';
const maxHistory = 80;
if (codexRoom) {
  ui.message.labels[0].textContent = 'Message Tina or Codex';
  byId('listening-help').textContent = 'In Wake-only, say “Hey Tina” or “Hey Codex,” then ask your question. Detected speech goes to the speech service. Listening stops when this page is hidden.';
}
async function getSpeechToken(signal) {
  const headers = await signedHeaders();
  const response = await fetch(functions + '/tina-voice?op=token', {
    method: 'POST', headers, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  const result = await response.json();
  if (!response.ok || !result.ok || !result.token) throw new Error('The speech service could not connect.');
  return result.token;
}

let guestMic;
const guestRoomCurrent = () => Boolean(output?.createGuestMix && conversationOwner &&
  workDraftSessionMatches(readSession()?.a));

const roomGuest = bindOwnerGuestCall(byId('private-guest'), {
  rpc: guestCallRpc(api, signedHeaders),
  roomCurrent: guestRoomCurrent,
  async capture(openMicrophone, signal) {
    const target = output;
    const claim = guestMic = {};
    const releasePendingCapture = () => {
      if (guestMic === claim) guestMic = undefined;
    };
    signal.addEventListener('abort', releasePendingCapture, { once: true });
    stopListening();
    microphone.cancel();
    let lease;
    try {
      lease = await openMicrophone();
      if (signal.aborted || output !== target || guestMic !== claim || !guestRoomCurrent() || document.hidden) {
        throw new Error('The guest room ended.');
      }
      const mix = target.createGuestMix(lease.stream);
      claim.lease = lease;
      lease.stream.getAudioTracks()[0].addEventListener('ended', () => {
        if (guestMic === claim) roomGuest.closeRoom();
      }, { once: true });
      return {
        stream: mix.stream,
        setMuted: mix.setMuted,
        release() {
          if (guestMic === claim) {
            guestMic = undefined;
            stopListening();
            microphone.cancel();
          }
          mix.stop();
          lease.release();
        },
      };
    } catch (error) {
      releasePendingCapture();
      lease?.release();
      throw error;
    } finally {
      signal.removeEventListener('abort', releasePendingCapture);
    }
  },
});

async function getRoomMicrophone(constraints) {
  if (guestMic && !guestMic.lease) throw new Error('Wait for guest audio, then choose a listening mode.');
  return guestMic ? guestMic.lease.cloneInput() : navigator.mediaDevices.getUserMedia(constraints);
}

function handsFreeAvailable() {
  return handsFree && (output?.type === 'portrait' || output?.type === 'own');
}

function showMicrophone() {
  ui.talk.textContent = {
    idle: handsFreeAvailable() ? 'Talk hands-free' : 'Speak',
    starting: 'Cancel mic',
    listening: 'Send voice',
    finishing: 'Transcribing…',
    'talk-starting': 'Cancel mic',
    'talk-listening': 'Stop mic',
    'talk-replying': 'Stop mic',
  }[micState];
  ui.talk.hidden = earMode !== 'off';
  ui.talk.disabled = !output || micState === 'finishing';
  ear.disabled = !output || (output.type !== 'portrait' && output.type !== 'own');
  ear.value = earMode;
  updatePortraitListening();
}

function updatePortraitListening() {
  const capturing = ambientListening || micState === 'listening' || micState === 'talk-listening';
  output?.setListening?.(capturing && !turn);
}

const microphone = createMicrophone({
  getMedia: getRoomMicrophone,
  getToken: getSpeechToken,
  onState(state, message) {
    micState = state;
    showMicrophone();
    if (message) {
      const listening = state === 'listening' || state === 'talk-listening';
      status(listening && wakeGate.isQuiet(wakeRoute) ? quietStatus : message);
    }
  },
  async onTranscript(text, resume) {
    const target = output;
    if (!target) return;
    await sendMessage(text, { waitForPlayback: Boolean(resume) });
    if (resume && output === target) resume();
  },
});

function clearWake() {
  clearTimeout(wakeTimer);
  wakeTimer = undefined;
}

function clearCodexWake() {
  clearTimeout(codexWakeTimer);
  codexWakeTimer = undefined;
  if (codexWakeStatus) {
    codexWakeStatus.hidden = true;
    codexWakeStatus.textContent = '';
  }
}

function earStatus() {
  if (earMode === 'wake-only') return wakeTimer ? 'Go ahead. I’m listening.' : listeningStatus;
  return wakeGate.isQuiet(wakeRoute) ? quietStatus : 'Listening. Pause when you finish.';
}

const ambient = createAmbientMicrophone({
  getMedia: getRoomMicrophone,
  getToken: getSpeechToken,
  onState(state, message) {
    ambientListening = earMode !== 'off' && state === 'listening';
    updatePortraitListening();
    if (earMode === 'off') return;
    if (state === 'idle') {
      stopListening();
      if (message) status(message, true);
    } else if (state === 'listening' && !turn) {
      if (message || !ui.status.classList.contains('error')) status(message || earStatus(), Boolean(message));
    } else if (state === 'starting') {
      status('Starting microphone…');
    }
  },
  onTranscript(text) {
    if (earMode === 'off' || !output) return;
    if (codexRoom && codexAddressed(text)) {
      void sendMessage(text, { fromAmbient: true });
      return;
    }
    if (earMode === 'open') {
      void sendMessage(text, { fromAmbient: true });
      return;
    }
    const address = /^hey[\s,]+tina(?=$|[\s,.!?;:—-])/i.exec(text);
    if (!address && !wakeTimer) return;
    clearWake();
    if (address) {
      const request = text.slice(address[0].length).replace(/^[\s,.!?;:—-]+/, '');
      if (!request) {
        wakeGate.commit(wakeRoute, 'Hey Tina', 'Tina');
        wakeTimer = setTimeout(() => {
          wakeTimer = undefined;
          if (earMode === 'wake-only' && !turn) status(listeningStatus);
        }, 15000);
        status(earStatus());
        return;
      }
      void sendMessage('Hey Tina, ' + request, { fromAmbient: true, displayText: text });
      return;
    }
    void sendMessage(text, { fromAmbient: true });
  },
});

function stopListening(message = '') {
  listeningRevision++;
  earMode = 'off';
  clearWake();
  clearCodexWake();
  ambient.stop();
  const previous = screenLock;
  screenLock = undefined;
  void previous?.release().catch(() => {});
  showMicrophone();
  if (message) status(message);
}

ear.addEventListener('change', () => {
  if (!output || (output.type !== 'portrait' && output.type !== 'own')) return;
  const selected = ear.value;
  if (selected === 'off') {
    stopListening('Microphone off.');
    microphone.cancel();
    return;
  }
  const starting = earMode === 'off';
  earMode = selected;
  clearWake();
  if (earMode === 'open') wakeGate.setQuiet(wakeRoute, false);
  microphone.cancel();
  showMicrophone();
  if (!starting) {
    if (!turn) status(earStatus());
    return;
  }
  interrupt();
  ambient.start();
  const revision = ++listeningRevision;
  void navigator.wakeLock?.request('screen').then(lock => {
    if (revision !== listeningRevision || earMode === 'off' || document.hidden) return lock.release();
    screenLock = lock;
  }).catch(() => {});
});

ui.eye.addEventListener('click', () => {
  const shown = ui.eye.getAttribute('aria-pressed') !== 'true';
  ui.eye.setAttribute('aria-pressed', String(shown));
  ui.stage.hidden = !shown;
  output?.showPose?.(shown);
});

ui.talk.addEventListener('click', () => {
  if (!output) return;
  if (handsFreeAvailable()) {
    if (micState === 'idle') interrupt();
    microphone.toggleHandsFree();
    return;
  }
  interrupt();
  microphone.toggle();
});

function enableConversation(ready) {
  for (const control of [ui.message, ui.send, ui.stop]) control.disabled = !ready;
  workDrafts.hidden = !ready;
  if (!ready) {
    queuedUndoPreview = undefined;
    readyTeachDocument = undefined;
    undoArchiveTurn = undefined;
    workDrafts.open = false;
    if (teachWorkbench && teachFrame) {
      teachWorkbench.open = false;
      teachFrame.removeAttribute('src');
    }
    resetWorkDrafts();
  }
  showMicrophone();
}

const workDraftPollMs = 10000;
const taskmasterStates = {
  waiting: 'Approved',
  claimed: 'Claimed',
  running: 'Working',
  completed: 'Awaiting verification',
  failed: 'Failed',
  stopped: 'Stopped',
  unavailable: 'Unavailable',
};
const watchingTaskmaster = new Map();
const visibleTaskmasterResults = new Map();
const releaseCheckRequests = new Map();
let workDraftTimer;
let workDraftRead;
let readWorkDraftsAgain = false;
let previousWorkDraftLabels;
let comparisonRead = 0;
let comparisonSnapshot;

function clearRoomComparisons() {
  comparisonRead++;
  comparisonSnapshot = undefined;
  comparisonPanel.replaceChildren();
  comparisonPanel.hidden = true;
}

async function showRoomComparisons(drafts, token) {
  if (readSession()?.a !== token || !workDraftSessionMatches(token)) {
    clearRoomComparisons();
    return;
  }
  const ownerId = conversationOwner;
  const session = modeSession;
  const relevant = drafts.filter(comparisonTask);
  const snapshot = JSON.stringify([ownerId, session, relevant]);
  if (snapshot === comparisonSnapshot) return;
  clearRoomComparisons();
  const read = comparisonRead;
  const views = await readTaskmasterComparisons(relevant, { ownerId, roomId: conversationId });
  if (read !== comparisonRead || ownerId !== conversationOwner || session !== modeSession || readSession()?.a !== token ||
      !output || document.hidden) return;
  comparisonSnapshot = snapshot;
  const cards = views.map(view => {
    const card = document.createElement('div');
    renderApproachComparison(card, view);
    return card;
  });
  comparisonPanel.replaceChildren(...cards);
  comparisonPanel.hidden = !cards.length;
}

function verifiedTaskmasterResult(draft) {
  const receipt = draft.taskmaster;
  if (draft.kind !== 'taskmaster' || receipt?.state !== 'completed' ||
      receipt.verification !== 'verified' || !/^[1-9][0-9]{0,18}$/.test(receipt.successor_id) ||
      typeof receipt.turn_id !== 'string' || !receipt.turn_id.trim() ||
      typeof receipt.verification_turn !== 'string' || !receipt.verification_turn.trim() ||
      receipt.turn_id.trim() === receipt.verification_turn.trim() ||
      !Number.isFinite(Date.parse(receipt.verified_at)) ||
      typeof receipt.result !== 'string' || !receipt.result.trim()) return;
  return receipt;
}

function watchTaskmasterDraft(id) {
  if (typeof id !== 'string' || watchingTaskmaster.has(id)) return;
  if (watchingTaskmaster.size >= 12) watchingTaskmaster.delete(watchingTaskmaster.keys().next().value);
  watchingTaskmaster.set(id, false);
}

function showTaskmasterResult(draft, receipt) {
  const previous = visibleTaskmasterResults.get(draft.id);
  if (previous?.receipt.verification_turn === receipt.verification_turn && previous.receipt.result === receipt.result) return;
  const card = document.createElement('article');
  const heading = document.createElement('strong');
  heading.textContent = `Taskmaster · Verified · Assignment #${receipt.successor_id}`;
  const result = document.createElement('p');
  result.textContent = receipt.result;
  card.append(heading, result);
  if (output?.isAudioIdle && window.speechSynthesis && window.SpeechSynthesisUtterance) {
    const play = document.createElement('button');
    const feedback = document.createElement('p');
    play.type = 'button';
    play.className = 'secondary';
    play.textContent = 'Read result aloud';
    feedback.setAttribute('role', 'status');
    play.addEventListener('click', () => {
      if (!output?.isAudioIdle?.() || turn || stopCodexSpeech || document.hidden ||
          earMode !== 'off' || micState !== 'idle' || window.speechSynthesis.speaking ||
          wakeGate.isQuiet(wakeRoute)) {
        feedback.textContent = 'Available when the room is idle, the microphone is off, and Quiet is off.';
        return;
      }
      const failed = () => { feedback.textContent = 'Device playback is unavailable.'; };
      feedback.textContent = '';
      if (!speakCodex(receipt.result, failed, 'Taskmaster')) failed();
    });
    card.append(play, feedback);
  }
  if (previous) previous.card.replaceWith(card);
  else taskmasterResults.append(card);
  visibleTaskmasterResults.set(draft.id, { card, receipt });
  taskmasterResults.hidden = false;
}

function renderWorkDrafts(drafts) {
  const labels = [];
  const returned = new Set();
  for (const draft of drafts) {
    returned.add(draft.id);
    const taskmaster = draft.kind === 'taskmaster';
    const watched = watchingTaskmaster.has(draft.id);
    const existing = visibleTaskmasterResults.get(draft.id);
    const state = draft.taskmaster?.state;
    const comparison = comparisonTask(draft);
    const receipt = verifiedTaskmasterResult(draft);
    if (receipt) {
      if (!comparison && (watched || existing || workDrafts.open)) showTaskmasterResult(draft, receipt);
      watchingTaskmaster.delete(draft.id);
    } else {
      if (existing) {
        existing.card.remove();
        visibleTaskmasterResults.delete(draft.id);
      }
      if (['failed', 'stopped', 'unavailable'].includes(state)) watchingTaskmaster.delete(draft.id);
      else if (watched || (taskmaster && workDrafts.open && state)) {
        watchTaskmasterDraft(draft.id);
        watchingTaskmaster.set(draft.id, true);
      }
    }
    const phase = receipt ? 'Verified' : (taskmasterStates[state] || 'Draft');
    const taskLabel = comparison
      ? comparison.slot === 'review' ? 'Independent comparison review' : `Approach ${comparison.slot} · ${comparison.strategy}`
      : draft.task;
    labels.push(`${taskmaster ? 'Taskmaster' : 'Rule change'} · ${phase} · ${taskLabel}`);
  }
  // The RPC exposes only the twelve newest rows. A previously seen draft
  // which leaves that list cannot produce a receipt through this view.
  for (const [id, seen] of watchingTaskmaster) {
    if (seen && !returned.has(id)) watchingTaskmaster.delete(id);
  }
  for (const [id, view] of visibleTaskmasterResults) {
    if (returned.has(id)) continue;
    view.card.remove();
    visibleTaskmasterResults.delete(id);
  }
  taskmasterResults.hidden = !visibleTaskmasterResults.size;
  const labelKey = JSON.stringify(labels);
  if (!workDrafts.open || labelKey === previousWorkDraftLabels) return;
  previousWorkDraftLabels = labelKey;
  const rows = labels.map(text => {
    const row = document.createElement('p');
    row.textContent = text;
    return row;
  });
  workDraftList.replaceChildren(...(rows.length ? rows : ['No work drafts yet.']));
}

function stopWorkDraftRead() {
  clearTimeout(workDraftTimer);
  const pending = workDraftRead;
  workDraftRead = undefined;
  readWorkDraftsAgain = false;
  pending?.abort();
}

function resetWorkDrafts() {
  stopWorkDraftRead();
  for (const request of releaseCheckRequests.values()) request.abort();
  releaseCheckRequests.clear();
  releaseCheckStatus.textContent = '';
  watchingTaskmaster.clear();
  visibleTaskmasterResults.clear();
  previousWorkDraftLabels = undefined;
  workDraftList.replaceChildren();
  taskmasterResults.replaceChildren();
  taskmasterResults.hidden = true;
  clearRoomComparisons();
  clearPortraitImpact();
}

function isTaskmasterReleaseCheck(message) {
  const command = message.replace(/^hey[ ,]+tina[\s,.!?:—-]+/i, '');
  return /^(?:please\s+)?(?:ask\s+|tell\s+)?taskmaster(?:\s+to\s+|\s*:\s*)(?:check|verify) the Talk to Tina release[.!?]?$/i.test(command);
}

async function dispatchReleaseCheck(id, headers) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
      releaseCheckRequests.has(id)) return;
  const request = new AbortController();
  releaseCheckRequests.set(id, request);
  releaseCheckStatus.textContent = 'Checking Taskmaster availability…';
  let message = 'Could not confirm the release check. Its status will appear in Work drafts.';
  try {
    const response = await fetch(api + '/rest/v1/rpc/gm_tina_voice_dispatch_release_check', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_conversation_id: conversationId, p_draft_id: id }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
    });
    const receipt = response.ok && await response.json();
    if (receipt?.state === 'linked') message = 'Release check linked to Taskmaster.';
    else if (receipt?.state === 'draft') message = 'Release check saved as a draft.';
    else if (receipt?.state === 'already_registered') message = 'A release check is already registered. This request stays a draft.';
    else if (receipt?.state === 'dispatcher_unavailable') message = 'Taskmaster is unavailable. The release check was saved as a draft.';
  } catch { /* The owner can still track the durable draft after a lost response. */ }
  if (!request.signal.aborted) {
    releaseCheckStatus.textContent = message;
    void refreshWorkDrafts();
  }
}

function workDraftSessionMatches(token) {
  try {
    // This only invalidates cached private UI. The RPC still checks the signed owner.
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).sub === conversationOwner;
  } catch {
    return false;
  }
}

async function refreshWorkDrafts() {
  clearTimeout(workDraftTimer);
  if (!output || document.hidden) return;
  if (workDraftRead) {
    readWorkDraftsAgain = true;
    return;
  }
  const request = new AbortController();
  workDraftRead = request;
  try {
    const headers = await signedHeaders();
    if (request.signal.aborted) return;
    const response = await fetch(api + '/rest/v1/rpc/gm_tina_voice_work_drafts', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_conversation_id: conversationId }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(5000)]),
    });
    if (workDraftRead === request && (response.status === 401 || response.status === 403)) clearRoomComparisons();
    const data = response.ok && await response.json();
    if (!Array.isArray(data?.drafts)) throw new Error('Drafts unavailable');
    if (workDraftRead === request && !document.hidden) {
      renderWorkDrafts(data.drafts);
      void showRoomComparisons(data.drafts, headers.Authorization?.slice(7));
    }
  } catch {
    if (workDraftRead === request && workDrafts.open && previousWorkDraftLabels === undefined) {
      workDraftList.textContent = 'Could not load your work drafts.';
    }
  } finally {
    if (workDraftRead === request) {
      workDraftRead = undefined;
      if (readWorkDraftsAgain) {
        readWorkDraftsAgain = false;
        void refreshWorkDrafts();
      } else if (watchingTaskmaster.size && !document.hidden) {
        workDraftTimer = setTimeout(refreshWorkDrafts, workDraftPollMs);
      }
    }
  }
}

const canReadPortraitImpact = () => Boolean(output && workDrafts.open && !workDrafts.hidden &&
    !document.hidden && workDraftSessionMatches(readSession()?.a));
const clearPortraitImpact = connectPortraitImpact(byId('portrait-impact'), {
  canRead: canReadPortraitImpact,
  async readTrace(signal) {
    const owner = conversationOwner, session = modeSession;
    const headers = await signedHeaders();
    const token = headers.Authorization.slice(7);
    const current = () => !signal.aborted && canReadPortraitImpact() && owner === conversationOwner &&
      session === modeSession && token === readSession()?.a;
    if (!current()) return null;
    const response = await fetch(api + '/rest/v1/rpc/gm_tina_portrait_impact_preview', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_conversation_id: conversationId }),
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    });
    if (!response.ok) throw new Error('Portrait impact unavailable.');
    const trace = await response.json();
    return current() ? trace : null;
  },
});

workDrafts.addEventListener('toggle', () => {
  if (workDrafts.open) void refreshWorkDrafts();
  else clearPortraitImpact();
});

function loadTeachWorkbench() {
  if (output && !workDrafts.hidden && teachWorkbench.open && !teachFrame.hasAttribute('src')) {
    teachFrame.src = '../teach-by-doing/?v=verified-recipe1';
  }
}
teachWorkbench?.addEventListener('toggle', loadTeachWorkbench);

function sendQueuedUndoPreview() {
  const request = queuedUndoPreview;
  if (!request) return;
  if (output !== request.target || modeSession !== request.session || conversationOwner !== request.ownerId ||
      readSession()?.a !== request.token ||
      wakeGate.isQuiet(wakeRoute) || !teachWorkbench.open || !workDrafts.open) {
    queuedUndoPreview = undefined;
    return;
  }
  if (!readyTeachDocument || teachFrame.contentDocument !== readyTeachDocument) return;
  queuedUndoPreview = undefined;
  teachFrame.contentWindow.postMessage({ type: undoPreviewRequest, ownerId: request.ownerId }, location.origin);
}

window.addEventListener('message', event => {
  if (!isUndoPreviewMessage(event, teachFrame?.contentWindow, location.origin, undoPreviewReady)) return;
  readyTeachDocument = teachFrame.contentDocument;
  sendQueuedUndoPreview();
});

async function openRecipeUndoPreview(target) {
  const session = modeSession;
  try {
    const headers = await signedHeaders();
    const token = headers.Authorization?.slice(7);
    if (output !== target || session !== modeSession || wakeGate.isQuiet(wakeRoute)) return;
    if (!session || !teachWorkbench || !teachFrame || workDrafts.hidden ||
        token !== readSession()?.a || !workDraftSessionMatches(token)) throw new Error('Owner room required.');
    queuedUndoPreview = { target, session, token, ownerId: conversationOwner };
    workDrafts.open = true;
    teachWorkbench.open = true;
    loadTeachWorkbench();
    teachWorkbench.scrollIntoView({ block: 'nearest' });
    status('Opening Teach by doing for the undo preview.');
    sendQueuedUndoPreview();
  } catch {
    if (output === target && session === modeSession && !wakeGate.isQuiet(wakeRoute)) {
      status('Could not open the signed undo preview.', true);
    }
  }
}

async function readUndoArchive(job, headers, current) {
  const body = JSON.stringify({ message: job.message, request_id: job.id, source: job.source });
  for (const attempt of [1, 2]) {
    if (!current()) return;
    let response;
    try {
      response = await fetch(functions + '/tina-voice?op=recipe-undo-preview', {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(7000), cache: 'no-store', redirect: 'error', body,
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (attempt === 2) throw error;
      continue;
    }
    if (response?.status < 500) break;
  }
  throw new Error('Could not confirm the undo preview exchange.');
}

async function archiveRecipeUndo(target, message, source, displayText) {
  const session = modeSession;
  const prior = undoArchiveTurn;
  if (!session || prior?.pending) return;
  const job = prior?.target === target && prior.session === session && prior.source === source
    ? prior : { target, session, message, source, displayText, id: crypto.randomUUID() };
  undoArchiveTurn = job;
  job.pending = true;
  const roomCurrent = () => undoArchiveTurn === job && output === target && modeSession === session && !wakeGate.isQuiet(wakeRoute);
  try {
    const headers = await signedHeaders();
    const token = headers.Authorization?.slice(7);
    const current = () => roomCurrent() && readSession()?.a === token && workDraftSessionMatches(token);
    if (!current()) return;
    const receipt = await readUndoArchive(job, headers, current);
    if (!current()) return;
    if (receipt?.quiet === true) {
      undoArchiveTurn = undefined;
      status(quietStatus);
      return;
    }
    if (receipt?.ok !== true || receipt.request_id !== job.id || typeof receipt.input_id !== 'string' ||
        typeof receipt.reply_id !== 'string' || !/^[1-9][0-9]{0,18}$/.test(receipt.input_id) ||
        !/^[1-9][0-9]{0,18}$/.test(receipt.reply_id) || receipt.input_id === receipt.reply_id ||
        typeof receipt.reply !== 'string' || !receipt.reply.trim() || receipt.reply.length > 500) {
      throw new Error('Invalid undo preview receipt.');
    }
    undoArchiveTurn = undefined;
    addLine('You', job.displayText);
    saveLine('user', job.displayText);
    addLine('Tina', receipt.reply);
    saveLine('assistant', receipt.reply);
    log('God Brain saved turns #' + receipt.input_id + ' and #' + receipt.reply_id + '.');
    await openRecipeUndoPreview(target);
  } catch {
    if (roomCurrent()) status('Could not confirm the saved undo reply. Repeat the same command to retry.', true);
  } finally {
    job.pending = false;
  }
}

function interrupt() {
  turn?.abort();
  turn = null;
  output?.clearBuffer();
  output?.cancelNod?.();
  stopCodexSpeech?.();
  updatePortraitListening();
}

async function stopSession(message = 'Session stopped.') {
  const old = output;
  pointWorkbench.clear();
  roomBrowser.stop();
  roomWalk.closeRoom();
  roomGuest.closeRoom();
  roomCamera.closeRoom();
  roomScreenSnapshot.closeRoom();
  interrupt();
  codexJob?.controller?.abort();
  codexJob = undefined;
  output = null;
  modeSession = undefined;
  stopListening();
  microphone.cancel();
  enableConversation(false);
  limitFaceChoices(false);
  ui.face.disabled = false;
  ui.start.disabled = false;
  ui.video.hidden = true;
  ui.portrait.hidden = true;
  status(message);
  if (old) await old.stop().catch(() => {});
}

async function openSimli(selected, headers) {
  const url = 'https://esm.sh/simli-client@3.2.0';
  const began = performance.now();
  const [{ SimliClient, LogLevel }, response] = await Promise.all([
    import(url),
    fetch(functions + '/tina-simli-token', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(isAvatarId(selected) ? { faceId: selected } : {}),
      signal: AbortSignal.timeout(15000),
    }),
  ]);
  const result = await response.json();
  if (!response.ok || !result.ok || !result.session_token) {
    throw new Error(result.error || `Simli rejected the session (HTTP ${response.status}).`);
  }
  log(`Simli token ready in ${Math.round(performance.now() - began)} ms.`);
  const client = new SimliClient(result.session_token, ui.video, ui.audio, null, LogLevel.ERROR);
  const connection = {
    type: 'simli',
    sendAudioData: bytes => client.sendAudioData(bytes),
    clearBuffer: () => { try { client.ClearBuffer(); } catch {} },
    stop: async () => client.stop(),
  };
  client.on('stop', () => {
    if (output === connection) void stopSession('Simli session ended. Start again or choose Tina’s portrait.');
  });
  try {
    await client.start();
  } catch (error) {
    await connection.stop().catch(() => {});
    throw error;
  }
  ui.video.hidden = false;
  log(`Simli connected in ${Math.round(performance.now() - began)} ms.`);
  return connection;
}

ui.start.addEventListener('click', async () => {
  if (codexRoom) window.speechSynthesis?.getVoices();
  const selected = ui.face.value;
  const usingPortrait = isPortrait(selected);
  ui.start.disabled = true;
  ui.face.disabled = true;
  ui.diagnostics.hidden = true;
  ui.log.replaceChildren();
  reportedCodexVoice = undefined;
  status(usingPortrait ? 'Opening Tina’s portrait…' : 'Connecting Simli…');
  let local;
  let readyLabel = 'live Simli video';
  try {
    if (usingPortrait) {
      let face;
      let pose;
      let stopBlink;
      let speaking = false;
      local = createPortraitAudio((openness, roundness) => {
        if (reducedMotion.matches) face?.resetMouth();
        else face?.setMouth(openness, roundness);
        if (!speaking) pose?.nod();
        speaking = true;
        pose?.setSpeaking(true);
        pose?.refresh('mouth');
      }, () => {
        speaking = false;
        face?.resetMouth();
        pose?.setSpeaking(false);
        pose?.refresh('mouth');
      });
      const [, account] = await Promise.all([
        local.start(),
        signedHeaders().then(async headers => ({ headers, owner: await requireWoz(headers) })),
      ]);
      function showPortrait({ canvas, face: renderer, label, createPose }) {
        stopBlink?.();
        pose?.stop();
        ui.portrait.replaceWith(canvas);
        ui.portrait = canvas;
        ui.portrait.hidden = false;
        ui.portrait.setAttribute('aria-label', label);
        face = renderer;
        try { pose = createPose?.(canvas, reducedMotion); } catch { pose = undefined; }
        pose?.setSpeaking(speaking);
        stopBlink = face.supportsBlink ? startPortraitBlink(amount => {
          face.setBlink(amount);
          pose?.refresh('eyes');
        }, reducedMotion) : undefined;
        updatePortraitListening();
      }

      const portrait = await preparePortrait(account.headers, account.owner, selected, true);
      if (!readSession()?.a) throw new RoomSignInRequired('Sign in to open this room.');
      restoreConversation(account.owner);
      readyLabel = portrait.label;
      showPortrait(portrait);
      const connection = {
        ...local,
        type: 'portrait',
        portraitVariant: selected,
        setListening: active => pose?.setListening(active),
        canCameraFocus: () => Boolean(pose),
        setCameraFocus: (x, y) => pose?.setCameraFocus(x, y),
        cancelNod: () => pose?.cancelNod(),
        showPose: shown => pose?.setVisible(shown),
        async switchPortrait(variant) {
          if (variant === connection.portraitVariant) return;
          if (!isPortrait(variant)) {
            ui.face.value = connection.portraitVariant;
            return;
          }
          ui.face.disabled = true;
          ui.inventory.textContent = 'Changing avatar…';
          try {
            const next = await preparePortrait(await signedHeaders(), account.owner, variant);
            if (output !== connection || !readSession()?.a) return;
            showPortrait(next);
            connection.portraitVariant = variant;
            ui.inventory.textContent = next.label + ' is active.';
            if (!turn && earMode === 'off' && micState === 'idle') {
              status(wakeGate.isQuiet(wakeRoute) ? quietStatus : 'Tina is ready · ' + next.label);
            }
          } catch {
            if (output !== connection) return;
            ui.face.value = connection.portraitVariant;
            ui.inventory.textContent = 'That avatar could not load. Your conversation is still open.';
          } finally {
            if (output === connection) ui.face.disabled = false;
          }
        },
        stop() {
          stopBlink?.();
          pose?.stop();
          return local.stop();
        },
      };
      output = connection;
      limitFaceChoices(true);
      ui.face.disabled = false;
    } else {
      const headers = await signedHeaders();
      restoreConversation(await requireWoz(headers));
      if (selected === 'flashhead') {
        const url = ownGpuUrl(location.search);
        if (!url) throw new Error('FlashHead needs the box link: add &own=<the trycloudflare address> to this page address.');
        output = await openOwnGpu({ url, stage: ui.stage, log });
        readyLabel = 'FlashHead face';
      } else {
        output = await openSimli(selected, headers);
      }
    }
    modeSession = crypto.randomUUID();
    enableConversation(true);
    roomCamera.openRoom(() => Number(readSession()?.e) * 1000);
    roomScreenSnapshot.openRoom();
    roomWalk.openRoom();
    roomGuest.openRoom();
    void pointWorkbench.load();
    roomBrowser.sync();
    status(wakeGate.isQuiet(wakeRoute) ? quietStatus : `Tina is ready · ${readyLabel}`);
  } catch (error) {
    if (local) await local.stop().catch(() => {});
    if (error instanceof RoomSignInRequired) showRoomSignIn(true, error.message);
    else status(error.message || 'Could not start Tina.', true);
    ui.start.disabled = false;
    ui.face.disabled = false;
  }
});
ui.stop.addEventListener('click', () => { void stopSession(); });
ui.face.addEventListener('change', () => {
  void output?.switchPortrait?.(ui.face.value);
});

function addLine(name, text) {
  const line = document.createElement('p');
  const label = document.createElement('strong');
  label.textContent = name + ': ';
  const content = document.createElement('span');
  content.textContent = text;
  line.append(label, content);
  ui.conversation.append(line);
  line.dataset.speaker = name;
  while (ui.conversation.childElementCount > maxHistory) ui.conversation.firstElementChild.remove();
  return content;
}

function conversationKey() {
  return 'tina-face-conversation:' + conversationOwner;
}

function restoreConversation(owner) {
  if (conversationOwner === owner) return;
  conversationOwner = owner;
  history.length = 0;
  ui.conversation.replaceChildren();
  try {
    const saved = JSON.parse(localStorage.getItem(conversationKey()) || '[]');
    if (!Array.isArray(saved)) return;
    for (const entry of saved.slice(-maxHistory)) {
      if (!['user', 'assistant'].includes(entry?.role) || typeof entry.content !== 'string' || !entry.content.trim()) continue;
      const content = entry.content.slice(0, 8000);
      const speaker = entry.role === 'user' ? 'You' : entry.speaker === 'Codex' ? 'Codex' : 'Tina';
      history.push({ role: entry.role, content, speaker });
      addLine(speaker, content);
    }
  } catch { /* A fresh conversation still works when this browser disables storage. */ }
}

function saveLine(role, content, speaker = role === 'user' ? 'You' : 'Tina') {
  history.push({ role, content, speaker });
  if (history.length > maxHistory) history.splice(0, history.length - maxHistory);
  try { localStorage.setItem(conversationKey(), JSON.stringify(history)); } catch {}
}

function codexAddressed(text) {
  if (isCodexAddress(text)) return true;
  if (/^hey[\s,]+tina\b/i.test(text)) clearCodexWake();
  return codexWakeTimer !== undefined;
}

function speakCodex(text, onFailure, speaker = 'Codex') {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance || turn ||
      ambient.hasSpeechInProgress() || document.hidden) return false;
  const synth = window.speechSynthesis;
  const voices = synth.getVoices().filter(voice => voice.localService && /^en\b/i.test(voice.lang));
  const voice = voices.find(voice => voice.lang === 'en-GB') || voices[0];
  if (!voice) return false;
  stopCodexSpeech?.();
  const resume = micState === 'idle' ? ambient.pause() : microphone.pauseForReply();
  if (!resume) return false;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  const finish = () => {
    if (stopCodexSpeech !== cancel) return;
    stopCodexSpeech = undefined;
    clearTimeout(startTimeout);
    clearTimeout(timeout);
    resume();
  };
  const cancel = () => { finish(); synth.cancel(); };
  const startTimeout = setTimeout(() => {
    if (stopCodexSpeech !== cancel) return;
    cancel();
    onFailure?.();
  }, 2200);
  const timeout = setTimeout(cancel, 60000);
  stopCodexSpeech = cancel;
  utterance.onstart = () => {
    if (stopCodexSpeech !== cancel) return;
    clearTimeout(startTimeout);
    const playbackVoice = `${voice.name} (${voice.lang})`;
    if (speaker === 'Codex' && reportedCodexVoice !== playbackVoice) {
      reportedCodexVoice = playbackVoice;
      log(`Codex playback voice: ${playbackVoice}.`);
    }
  };
  utterance.onend = finish;
  utterance.onerror = () => {
    if (stopCodexSpeech !== cancel) return;
    finish();
    onFailure?.();
  };
  try { synth.speak(utterance); } catch { finish(); return false; }
  return true;
}

async function pollCodex(job, receipt) {
  const signal = job.controller.signal;
  let current = receipt;
  while (!signal.aborted && codexJob === job) {
    if (current.state === 'replied') {
      const reply = current.reply;
      job.caption.textContent = reply;
      saveLine('assistant', reply, 'Codex');
      const showPlay = () => {
        if (modeSession !== job.sessionId || !window.speechSynthesis || !job.caption.isConnected) return;
        const play = document.createElement('button');
        play.className = 'secondary';
        play.type = 'button';
        play.textContent = 'Play Codex reply';
        play.addEventListener('click', () => {
          if (modeSession !== job.sessionId) return;
          if (speakCodex(reply, showPlay)) play.remove();
          else status('Codex’s reply is in the conversation. Try audio when the microphone is quiet.');
        });
        job.caption.after(play);
      };
      if (!speakCodex(reply, showPlay)) showPlay();
      codexJob = undefined;
      return;
    }
    if (current.state === 'quiet' || current.state === 'hold') {
      job.caption.parentElement?.remove();
      stopCodexSpeech?.();
      codexJob = undefined;
      return;
    }
    if (current.state === 'failed') {
      job.caption.textContent = current.error === 'usage_unavailable'
        ? 'Included Codex usage is unavailable. No extra provider was used.'
        : 'Codex could not take this turn.';
      codexJob = undefined;
      return;
    }
    job.caption.textContent = current.state === 'claimed' ? 'Codex is working.' : 'Waiting for Codex.';
    await new Promise(resolve => setTimeout(resolve, 2500));
    if (!signal.aborted) current = await codexRoom.poll(current, { signal: AbortSignal.any([signal, AbortSignal.timeout(7000)]) });
  }
}

async function sendToCodex(text) {
  clearWake();
  const addressed = isCodexAddress(text) ? text : 'Hey Codex, ' + text;
  const request = readCodexAddress(addressed);
  clearCodexWake();
  if (!request) {
    codexWakeTimer = setTimeout(() => {
      clearCodexWake();
      if (output && !turn) status(earMode === 'off' ? 'Tina is ready.' : earStatus());
    }, 15000);
    status('Listening for your Codex question.');
    if (codexWakeStatus) {
      codexWakeStatus.hidden = false;
      codexWakeStatus.textContent = 'Ready for your Codex question.';
    }
    return;
  }
  if (wakeGate.isQuietCue(request, 'Codex')) {
    codexJob?.controller?.abort();
    codexJob?.caption.parentElement?.remove();
    codexJob = undefined;
    stopCodexSpeech?.();
    addLine('You', text);
    saveLine('user', text);
    await codexRoom.post(addressed, {
      requestId: crypto.randomUUID(), sessionId: modeSession, signal: AbortSignal.timeout(7000),
    }).catch(() => {});
    return;
  }
  if (codexJob?.controller) {
    status('Codex already has a turn in progress.');
    return;
  }
  if (codexJob && codexJob.text !== addressed) {
    status('Retry the original Codex request or stop this session.');
    return;
  }
  if (!codexJob) {
    const context = history.slice(-4).map(({ speaker, content }) => `${speaker}: ${[...content].slice(0, 145).join('')}`).join('\n');
    addLine('You', text);
    saveLine('user', text);
    codexJob = { text: addressed, context, requestId: crypto.randomUUID(), sessionId: modeSession, caption: addLine('Codex', 'Connecting to Codex…') };
  }
  const job = codexJob;
  const controller = job.controller = new AbortController();
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]);
  try {
    job.receipt ??= await codexRoom.post(job.text, { requestId: job.requestId, sessionId: job.sessionId, context: job.context, signal });
    void pollCodex(job, job.receipt).catch(() => markCodexRetry(job));
  } catch {
    markCodexRetry(job);
  }
}

function markCodexRetry(job) {
  if (codexJob !== job || job.controller.signal.aborted) return;
  job.controller = undefined;
  job.caption.textContent = 'Could not confirm the Codex connection. Repeat the same request to retry.';
}

async function sendMessage(value, { waitForPlayback = false, fromComposer = false, fromAmbient = false, displayText } = {}) {
  const message = value.trim();
  const target = output;
  if (!message || !target) return;
  if (codexRoom && codexAddressed(message)) {
    await sendToCodex(message);
    return;
  }
  const action = wakeGate.commit(wakeRoute, message, 'Tina');
  if (action !== 'reply') {
    queuedUndoPreview = undefined;
    undoArchiveTurn = undefined;
    if (action === 'quiet') {
      interrupt();
      clearWake();
      if (earMode === 'open') {
        earMode = 'wake-only';
        showMicrophone();
      }
    }
    status(quietStatus);
    return;
  }
  const browser = browserCommand(message);
  const screen = screenSnapshotCommand(message);
  if (browser || screen) {
    if (fromComposer) {
      microphone.cancel();
      clearWake();
    }
    interrupt();
    const session = modeSession;
    const words = displayText || message;
    addLine('You', words);
    saveLine('user', words);
    const receipt = browser ? await roomBrowser.run(browser) : await roomScreenSnapshot.run(screen);
    if (!receipt || output !== target || modeSession !== session) return;
    addLine('Tina', receipt);
    saveLine('assistant', receipt);
    status(earMode === 'off' ? receipt : earStatus());
    return;
  }
  if (isUndoBatchIntent(message)) {
    const source = undoBatchSource(message, fromComposer, fromAmbient);
    if (!source) return;
    if (fromComposer) clearWake();
    await archiveRecipeUndo(target, message, source, displayText || message);
    return;
  }
  if (fromComposer) microphone.cancel();
  if (fromComposer) clearWake();
  const resumeAmbient = earMode !== 'off' ? ambient.pause() : undefined;
  interrupt();
  const request = new AbortController();
  turn = request;
  updatePortraitListening();
  const point = pointWorkbench.context();
  const recent = history.slice(point ? -6 : -8).map(({ role, content, speaker }) => ({
    role, content: speaker === 'Codex' ? 'Codex (room participant): ' + content : content,
  }));
  if (point) recent.unshift({ role: 'user', content: point.text }, { role: 'assistant', content: 'I have the pinned text.' });
  addLine('You', displayText || message);
  saveLine('user', displayText || message);
  const caption = addLine('Tina', '…');
  const began = performance.now();
  const archiveSetting = options.get('archivePilot');
  const archiveTurn = archiveSetting === '1' || (archiveSetting !== '0' && fromComposer);
  const resample = resampleForSimli();
  let reply = '';
  let gotAudio = false;
  let gotMouthTiming = false;
  status('Tina is thinking…');
  try {
    const headers = await signedHeaders();
    const response = await fetch(functions + '/tina-voice?op=chat', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: request.signal,
      body: JSON.stringify({
        message, agent: 'Tina', history: recent, spec: true, pcm: true, rule_trace: true, owner_talk_mode: true,
        dynamic_modes_pilot: true, mode_session: modeSession, mode_surface: 'face',
        work_drafts_pilot: true, work_request_id: crypto.randomUUID(),
        ...(archiveTurn && {
          commit_room_turn: true, room_input: fromComposer ? 'text' : 'voice',
        }),
        ...(new URLSearchParams(location.search).get('namedWakePilot') === '1' && { named_wake_loader_pilot: true }),
        ...(motion !== 'audio' && !reducedMotion.matches && target.type === 'portrait' && { mouth: true }),
      }),
    });
    for await (const event of voiceEvents(response)) {
      if (turn !== request || output !== target) return;
      if (event.t === 'text') {
        reply += event.d;
        caption.textContent = reply;
      } else if (event.t === 'mouth') {
        target.addMouthCues?.(event.n, event.cues);
      } else if (event.t === 'mouth_stats') {
        if (motion === 'timed' && Number.isFinite(event.audioSeconds) && Number.isFinite(event.lastCueEnd)) {
          log(`Mouth timing: ${event.cueCount} cues, ${event.packets} packets, ${event.audioSeconds.toFixed(2)} s audio, last cue ${event.lastCueEnd.toFixed(2)} s.`);
        } else if (!gotMouthTiming && event.cueCount > 0) {
          log('Mouth motion is using the voice timing.');
          gotMouthTiming = true;
        }
      } else if (event.t === 'pcm' && event.b64) {
        const rate = event.rate || 24000;
        const audio = decodeAudio(event.b64);
        if (target.type === 'simli' || target.type === 'own') {
          const frames = resample(audio, rate);
          for (let offset = 0; offset < frames.length; offset += 6000) {
            target.sendAudioData(frames.subarray(offset, offset + 6000));
          }
        } else {
          target.addMouthCues(event.n, event.cues);
          target.sendAudioData(audio, rate, event.n);
        }
        if (!gotAudio) {
          log(`First reply audio received in ${Math.round(performance.now() - began)} ms.`);
          status('Tina is replying…');
        }
        gotAudio = true;
      } else if (event.t === 'rules' && Array.isArray(event.rule_ids)) {
        log('Registry rules in this reply: ' + (event.rule_ids.join(', ') || 'none listed') + '.');
        if (event.named_wake_rendering?.active_name === 'Tina') {
          log(`Named-wake pilot loaded for Tina (#${event.named_wake_rendering.ability_id} ${event.named_wake_rendering.ability_version}).`);
        }
      } else if (event.t === 'modes') {
        const receipt = formatModeReceipt(event);
        if (receipt) log(receipt);
      } else if (event.t === 'turn_archive') {
        if (event.reply_saved === false) log('Tina’s reply could not be confirmed in God Brain.');
        else if (/^[1-9]\d*$/.test(event.input_id) && /^[1-9]\d*$/.test(event.reply_id)) {
          log(`God Brain saved turns #${event.input_id} and #${event.reply_id}.`);
        }
      } else if (event.t === 'work_draft' && event.state === 'draft') {
        if (event.kind === 'taskmaster') {
          watchTaskmasterDraft(event.id);
          if (isTaskmasterReleaseCheck(message)) void dispatchReleaseCheck(event.id, headers);
        }
        if (workDrafts.open) void refreshWorkDrafts();
        else workDrafts.open = true;
      } else if (event.t === 'done') {
        reply = event.reply || reply;
        caption.textContent = reply || '…';
        if (reply) {
          saveLine('assistant', reply);
          point?.remember(reply);
        }
      } else if (event.t === 'quiet') {
        caption.textContent = 'Tina is listening.';
        break;
      } else if (event.t === 'error') {
        throw new Error('Tina’s voice service returned an error.');
      }
    }
    if (turn === request && !waitForPlayback && !fromAmbient && !resumeAmbient) {
      status(gotAudio ? 'You can speak again.' : (reply ? 'Tina replied in text. Voice audio was unavailable.' : 'Tina is listening.'));
    }
  } catch (error) {
    if (turn === request && error.name !== 'AbortError') {
      status(error.message || 'Tina’s connection was lost.', true);
      if (!reply) caption.textContent = 'Connection lost.';
    }
  } finally {
    if (waitForPlayback || resumeAmbient) await target.waitUntilIdle?.();
    if (turn === request) {
      turn = null;
      updatePortraitListening();
    }
    if (resumeAmbient && output === target) resumeAmbient();
    if (request.signal.aborted && !reply) caption.textContent = 'Interrupted.';
  }
}

ui.prompt.addEventListener('submit', event => {
  event.preventDefault();
  if (!output || !ui.message.value.trim()) return;
  void sendMessage(ui.message.value, { fromComposer: true });
  ui.message.value = '';
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (workDrafts.open || watchingTaskmaster.size) void refreshWorkDrafts();
    return;
  }
  stopWorkDraftRead();
  clearPortraitImpact();
  stopCodexSpeech?.();
  if (earMode !== 'off') stopListening('Microphone off while this page is hidden. Choose a mode to resume.');
  if (micState !== 'idle') microphone.cancel('Microphone stopped while this page is hidden.');
});
window.addEventListener('storage', event => {
  if (event.key !== sessionKey) return;
  roomCamera.signInChanged();
  roomScreenSnapshot.signInChanged();
  roomWalk.signInChanged();
  roomBrowser.sync();
  if (!guestRoomCurrent()) roomGuest.closeRoom();
  void pointWorkbench.load();
  const session = readSession();
  clearPortraitImpact();
  if (session?.a) {
    if (output && !workDraftSessionMatches(session.a)) {
      stopCodexSpeech?.();
      resetWorkDrafts();
    }
    if (!output && ui.start.hidden) showRoomSignIn(false);
    return;
  }
  conversationOwner = undefined;
  history.length = 0;
  ui.conversation.replaceChildren();
  ui.log.replaceChildren();
  ui.diagnostics.hidden = true;
  if (output) void stopSession();
  showRoomSignIn(true);
});
window.addEventListener('hashchange', () => { void pointWorkbench.load(); });
window.addEventListener('pageshow', event => {
  if (event.persisted && !output) showRoomSignIn(!readSession()?.a);
});
window.addEventListener('pagehide', () => { void stopSession(); });
