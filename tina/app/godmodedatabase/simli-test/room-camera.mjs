const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

export function cameraFocus(faces, width, height) {
  const bounds = faces?.length === 1 && faces[0]?.boundingBox;
  if (!bounds || !(width > 0 && height > 0) || bounds.width <= 0 || bounds.height <= 0) return;
  const x = (bounds.x + bounds.width / 2) / width;
  const y = (bounds.y + bounds.height / 2) / height;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) return;
  const direction = value => {
    const offset = 2 * (value - .5);
    return Math.abs(offset) < .08 ? 0 : offset;
  };
  // Match the mirrored front-camera preview.
  return [direction(1 - x), direction(y)];
}

export function connectRoomCamera(panel, {
  isOwner, canFocus, onFocus, mediaDevices = navigator.mediaDevices, Detector = globalThis.FaceDetector,
  document: page = document, window: browser = window, now = Date.now, schedule = setTimeout, cancel = clearTimeout,
} = {}) {
  const button = panel.querySelector('#start-room-camera');
  const stopButton = panel.querySelector('#stop-room-camera');
  const preview = panel.querySelector('#room-camera-preview');
  const status = panel.querySelector('#room-camera-status');
  const gazeStatus = panel.querySelector('#room-camera-gaze-status');
  let epoch = 0;
  let active = false;
  let stream;
  let gazePoll;
  let expiry;
  let roomExpiry = () => 0;

  function say(text) {
    if (status.textContent !== text) status.textContent = text;
  }

  function clearGaze() {
    cancel(gazePoll);
    gazePoll = undefined;
    gazeStatus.hidden = true;
    gazeStatus.textContent = '';
    onFocus();
  }

  function stop(message = 'Camera off.') {
    epoch++;
    active = false;
    cancel(expiry);
    expiry = undefined;
    clearGaze();
    stopTracks(stream);
    stream = undefined;
    preview.srcObject = null;
    preview.hidden = true;
    button.hidden = false;
    stopButton.hidden = true;
    say(message);
  }

  function roomIsCurrent() {
    return !panel.hidden && panel.open && !page.hidden && isOwner() && roomExpiry() > now();
  }

  function startFocus(version) {
    let detector;
    if (typeof Detector === 'function') {
      try { detector = new Detector({ fastMode: true, maxDetectedFaces: 2 }); }
      catch { /* The camera preview remains available without a local detector. */ }
    }
    const gaze = text => {
      gazeStatus.hidden = false;
      if (gazeStatus.textContent !== text) gazeStatus.textContent = text;
    };
    if (!detector) {
      gaze('Portrait tracking is unavailable in this browser.');
      return;
    }

    async function sample() {
      if (epoch !== version) return;
      if (!roomIsCurrent()) { stop(); return; }
      if (canFocus() && preview.readyState >= 2 && preview.videoWidth && preview.videoHeight) {
        try {
          const faces = await detector.detect(preview);
          if (epoch !== version) return;
          if (!roomIsCurrent()) { stop(); return; }
          const focus = canFocus() && cameraFocus(faces, preview.videoWidth, preview.videoHeight);
          if (focus) {
            onFocus(...focus);
            gaze('Tina follows your position on this device.');
          } else {
            onFocus();
            gaze('Face the camera on your own for portrait tracking.');
          }
        } catch {
          if (epoch === version) {
            onFocus();
            gaze('Portrait tracking is unavailable in this browser.');
          }
          return;
        }
      } else {
        onFocus();
        gaze('Portrait tracking is paused.');
      }
      gazePoll = schedule(sample, 170);
    }
    void sample();
  }

  async function start() {
    if (active || !roomIsCurrent()) return;
    if (!mediaDevices?.getUserMedia) {
      say('Camera access is unavailable on this page.');
      return;
    }
    const version = ++epoch;
    active = true;
    button.hidden = true;
    stopButton.hidden = false;
    say('Waiting for camera permission…');
    function expire() {
      if (epoch !== version) return;
      const remaining = roomExpiry() - now();
      if (!roomIsCurrent()) {
        stop('Camera off. Sign in and start Tina to use it again.');
      } else {
        expiry = schedule(expire, Math.max(1, Math.min(remaining, 2_147_483_647)));
      }
    }
    expire();
    try {
      const next = await mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 },
      } });
      const tracks = next.getVideoTracks();
      if (epoch !== version || !roomIsCurrent()) {
        stopTracks(next);
        if (epoch === version) stop();
        return;
      }
      next.getAudioTracks().forEach(track => track.stop());
      if (!tracks.length || tracks.some(track => track.readyState !== 'live')) {
        stopTracks(next);
        stop('Camera unavailable.');
        return;
      }
      stream = next;
      for (const track of tracks) track.addEventListener('ended', () => {
        if (epoch === version) stop('Camera ended.');
      }, { once: true });
      preview.srcObject = stream;
      preview.hidden = false;
      say('Camera on · stays on this device');
      startFocus(version);
    } catch (error) {
      if (epoch === version) stop(error?.name === 'NotAllowedError'
        ? 'Camera permission denied or dismissed.'
        : 'Camera unavailable.');
    }
  }

  button.addEventListener('click', start);
  stopButton.addEventListener('click', () => stop());
  panel.addEventListener('toggle', () => { if (!panel.open) stop(); });
  page.addEventListener('visibilitychange', () => { if (page.hidden && active) stop('Camera off while this page is hidden.'); });
  browser.addEventListener('pagehide', () => stop());

  function closeRoom() {
    stop();
    panel.open = false;
    panel.hidden = true;
    roomExpiry = () => 0;
  }

  return {
    openRoom(sessionExpiry) {
      roomExpiry = sessionExpiry;
      panel.hidden = false;
    },
    closeRoom,
    signInChanged() {
      if (!isOwner()) closeRoom();
      else if (active) stop('Camera off after your sign-in changed.');
    },
  };
}
