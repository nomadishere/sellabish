const maxBytes = 262144;
const maxAge = 300_000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const stopTracks = stream => stream?.getTracks().forEach(track => {
  if (track.readyState !== 'ended') track.stop();
});

async function capturePixels(stream, signal, document) {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  const canvas = document.createElement('canvas');
  const frameReady = new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    video.addEventListener('loadeddata', resolve, { once: true });
    video.addEventListener('error', () => reject(new Error('Display preview failed.')), { once: true });
    for (const track of stream.getVideoTracks()) track.addEventListener('ended', () => {
      reject(new Error('Display sharing ended.'));
    }, { once: true });
  });
  try {
    video.srcObject = stream;
    await Promise.all([frameReady, video.play()]);
    signal.throwIfAborted();
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
    if (!video.videoWidth || !video.videoHeight) throw new Error('No display frame was available.');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  } finally {
    stopTracks(stream);
    video.srcObject = null;
  }
  for (const quality of [.84, .68, .48]) {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob?.type === 'image/jpeg' && blob.size <= maxBytes) return blob;
  }
  throw new Error('That frame is too large. Choose a smaller window.');
}

async function encodeJPEG(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  }
  return btoa(binary);
}

function readState(data) {
  if (!Number.isSafeInteger(data?.revision) || data.revision < 0 ||
    !Number.isInteger(data.ttl_ms) || data.ttl_ms < 0 || data.ttl_ms > maxAge ||
    !(data.snapshot_id === null || uuid.test(data.snapshot_id)) ||
    Boolean(data.ttl_ms) !== Boolean(data.snapshot_id)) throw new Error('Unexpected snapshot response.');
  return data;
}

function jpegBlob(value) {
  if (typeof value !== 'string' || value.length > 349528) throw new Error('Invalid screen frame.');
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  if (bytes.length < 4 || bytes.length > maxBytes || bytes[0] !== 255 || bytes[1] !== 216 ||
    bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw new Error('Invalid screen frame.');
  return new Blob([bytes], { type: 'image/jpeg' });
}

export function screenSnapshotCommand(value) {
  const words = value.trim().toLowerCase()
    .replace(/^(?:hey[ ,]+tina[ ,.!?:]+|tina[,.!?:][ ,.!?:]*)/, '')
    .replace(/^please\s+/, '').replace(/[.!?]+$/, '');
  if (/^(?:take|capture) (?:a )?(?:screenshot|screen snapshot)(?: of my screen)?$/.test(words)) return 'prepare';
  if (/^(?:open|show)(?: me)? (?:my|the) shared (?:screenshot|screen snapshot|frame)$/.test(words)) return 'read';
}

export function connectRoomScreenSnapshot(panel, {
  currentRoom, roomExpiresAt, getCredentials, request, mediaDevices = navigator.mediaDevices,
  document: page = document, window: browser = window, capture = capturePixels,
  createUrl = blob => URL.createObjectURL(blob), revokeUrl = url => URL.revokeObjectURL(url),
  makeId = () => crypto.randomUUID(), schedule = setTimeout, cancel = clearTimeout,
}) {
  const get = id => panel.querySelector('#' + id);
  const choose = get('choose-screen');
  const cancelCapture = get('cancel-screen-capture');
  const draftImage = get('screen-draft');
  const discard = get('discard-screen');
  const send = get('send-screen');
  const sharedImage = get('screen-shared');
  const read = get('read-screen');
  const revoke = get('revoke-screen');
  const status = get('screen-status');
  let captureController;
  let stream;
  let draft;
  let draftUrl;
  let shared;
  let sharedUrl;
  let poll;
  let expire;
  let ownerExpiry;
  let operation;
  let pendingSend;
  let ownShare;
  let generation = 0;

  const say = text => { if (text !== status.textContent) status.textContent = text; };
  const visible = () => !panel.hidden && panel.open && !page.hidden && Boolean(currentRoom());
  const active = original => original === generation && visible();

  function clearDraft() {
    if (draftUrl) revokeUrl(draftUrl);
    draftImage.removeAttribute('src');
    draftImage.hidden = true;
    discard.hidden = true;
    send.hidden = true;
    draftUrl = undefined;
    draft = undefined;
  }

  function clearShared() {
    cancel(poll);
    cancel(expire);
    if (sharedUrl) revokeUrl(sharedUrl);
    sharedImage.removeAttribute('src');
    sharedImage.hidden = true;
    revoke.hidden = true;
    sharedUrl = undefined;
    shared = undefined;
  }

  function stopCapture() {
    captureController?.abort();
    captureController = undefined;
    stopTracks(stream);
    stream = undefined;
    choose.hidden = false;
    cancelCapture.hidden = true;
  }

  function cancelWork() {
    generation++;
    operation?.abort();
    operation = undefined;
    stopCapture();
    clearDraft();
    clearShared();
    send.disabled = false;
    discard.disabled = false;
    read.disabled = false;
    revoke.disabled = false;
  }

  async function chooseFrame() {
    if (!visible() || captureController || operation) return;
    if (!mediaDevices?.getDisplayMedia) {
      say('Screen capture is unavailable in this browser.');
      return;
    }
    clearDraft();
    const controller = captureController = new AbortController();
    const original = generation;
    choose.hidden = true;
    cancelCapture.hidden = false;
    say('Choose one screen, app, or browser tab.');
    try {
      const selected = await mediaDevices.getDisplayMedia({ video: true, audio: false, selfBrowserSurface: 'exclude' });
      if (!active(original) || captureController !== controller) {
        stopTracks(selected);
        if (captureController === controller) stopCapture();
        return;
      }
      selected.getAudioTracks().forEach(track => track.stop());
      stream = selected;
      say('Capturing one frame…');
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]);
      const image = await capture(selected, signal, page);
      if (captureController !== controller) return;
      stopCapture();
      if (!active(original)) return;
      draft = image;
      draftUrl = createUrl(image);
      draftImage.src = draftUrl;
      draftImage.hidden = false;
      discard.hidden = false;
      send.hidden = false;
      say('Screen sharing ended. Review the frame before sending.');
    } catch (error) {
      if (captureController !== controller) return;
      stopCapture();
      say(error?.name === 'NotAllowedError' ? 'Screen picker dismissed.' : 'A screen frame could not be captured.');
    }
  }

  function revokeIntent(intent, background = false) {
    if (!intent) return Promise.resolve();
    return request('revoke', intent.credentials, {
      p_snapshot_id: intent.id, p_expected_revision: intent.revision,
    }, { keepalive: background, signal: AbortSignal.timeout(5000) }).then(readState);
  }

  function stopRoom() {
    cancelWork();
    const intent = pendingSend || ownShare;
    const previous = ownShare;
    pendingSend = undefined;
    ownShare = undefined;
    void revokeIntent(intent, true).catch(() => {});
    if (previous && intent !== previous) void revokeIntent(previous, true).catch(() => {});
  }

  function closePreview() {
    cancelWork();
    const intent = pendingSend;
    pendingSend = undefined;
    void revokeIntent(intent, true).catch(() => {});
  }

  function showShared(info, image, credentials) {
    clearShared();
    shared = { id: info.snapshot_id, revision: info.revision, credentials };
    sharedUrl = createUrl(image);
    sharedImage.src = sharedUrl;
    sharedImage.hidden = false;
    revoke.hidden = false;
    const original = generation;
    const shown = shared;
    expire = schedule(() => {
      if (active(original) && shared === shown) {
        clearShared();
        say('Shared frame expired.');
      }
    }, info.ttl_ms);
    async function check() {
      if (!active(original) || shared !== shown) return;
      try {
        const credentials = await getCredentials();
        if (!active(original) || shared !== shown) return;
        const current = readState(await request('status', credentials, {}, { signal: AbortSignal.timeout(4000) }));
        if (!active(original) || shared !== shown) return;
        if (current.snapshot_id !== shown.id) {
          clearShared();
          say('That shared frame is no longer available.');
          return;
        }
      } catch {
        if (!active(original) || shared !== shown) return;
        clearShared();
        say('Access to the shared frame could not be confirmed.');
        return;
      }
      poll = schedule(check, 2000);
    }
    poll = schedule(check, 2000);
  }

  async function transfer(action) {
    if (!visible() || operation || captureController || (action === 'send' && !draft) ||
      (action === 'revoke' && !shared)) return;
    const original = generation;
    const controller = operation = new AbortController();
    for (const control of [send, discard, read, revoke]) control.disabled = true;
    const shown = shared;
    if (action === 'revoke') clearShared();
    try {
      const credentials = await getCredentials();
      if (!active(original) || operation !== controller) return;
      if (action === 'revoke') {
        await revokeIntent({ ...shown, credentials });
        if (!active(original)) return;
        if (ownShare?.id === shown.id) ownShare = undefined;
        say('Shared frame revoked.');
        return;
      }
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]);
      if (action === 'read') {
        const info = readState(await request('read', credentials, {}, { signal }));
        if (!active(original)) return;
        if (info.snapshot_id) {
          showShared(info, jpegBlob(info.jpeg), credentials);
          say('One frame is visible in this private room.');
        } else {
          clearShared();
          say('There is no shared frame in this room.');
        }
        return;
      }
      const image = draft;
      const current = readState(await request('status', credentials, {}, { signal }));
      const encoded = await encodeJPEG(image);
      if (!active(original) || operation !== controller) return;
      const intent = pendingSend = { id: makeId(), revision: current.revision, credentials };
      const info = readState(await request('send', credentials, {
        p_snapshot_id: intent.id, p_expected_revision: intent.revision, p_jpeg: encoded,
      }, { signal }));
      if (!active(original)) return;
      if (info.result !== 'ok' || info.snapshot_id !== intent.id) {
        say('The room frame changed. Review yours and try sending again.');
        return;
      }
      ownShare = { ...intent, revision: info.revision };
      clearDraft();
      showShared(info, image, credentials);
      say('One frame sent to this private room. Access expires in five minutes.');
    } catch {
      if (active(original)) {
        if (action === 'send' && pendingSend) void revokeIntent(pendingSend, true).catch(() => {});
        say(action === 'revoke' ? 'Revocation could not be confirmed. Access expires within five minutes.'
          : 'The room could not confirm the screen frame.');
      }
    } finally {
      if (operation === controller) {
        operation = undefined;
        pendingSend = undefined;
        for (const control of [send, discard, read, revoke]) control.disabled = false;
      }
    }
  }

  choose.addEventListener('click', chooseFrame);
  cancelCapture.addEventListener('click', () => { stopCapture(); say('Capture canceled.'); });
  discard.addEventListener('click', () => { clearDraft(); say('Unsent frame discarded.'); });
  send.addEventListener('click', () => void transfer('send'));
  read.addEventListener('click', () => void transfer('read'));
  revoke.addEventListener('click', () => void transfer('revoke'));
  panel.addEventListener('toggle', () => {
    if (!panel.open && !panel.hidden) {
      closePreview();
      say('Screen capture off.');
    }
  });
  page.addEventListener('visibilitychange', () => {
    if (page.hidden && !panel.hidden) {
      closePreview();
      say('Screen capture stopped while this page is hidden.');
    }
  });
  browser.addEventListener('pagehide', stopRoom);

  function closeRoom() {
    cancel(ownerExpiry);
    stopRoom();
    panel.hidden = true;
    panel.open = false;
  }

  function watchOwner() {
    cancel(ownerExpiry);
    if (!currentRoom()) { closeRoom(); return; }
    const remaining = roomExpiresAt() - Date.now();
    if (remaining > 0) ownerExpiry = schedule(watchOwner, Math.min(remaining + 1, 2_147_483_647));
  }

  async function run(command) {
    if (panel.hidden || page.hidden || !currentRoom()) return;
    panel.open = true;
    if (command === 'prepare') {
      const message = !mediaDevices?.getDisplayMedia
        ? 'Screen capture is unavailable in this browser. You can open a frame shared from your other device.'
        : 'Choose a screen or tab in Screen snapshot, then review the frame before sending it.';
      if (!captureController && !operation) say(message);
      return status.textContent;
    }
    if (command === 'read') {
      if (operation || captureController) return 'Finish the current screen action first.';
      const original = generation;
      await transfer('read');
      if (active(original)) return status.textContent;
    }
  }

  return {
    run,
    openRoom() {
      panel.hidden = false;
      say('Screen capture off.');
      watchOwner();
    },
    closeRoom,
    signInChanged() {
      stopRoom();
      watchOwner();
      say('Screen capture stopped because sign-in changed.');
    },
  };
}
