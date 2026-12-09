import { createGuestAudioPeer } from './guest-audio-peer.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const secret = /^[a-f0-9]{64}$/;
const routes = new Set(['invite_create', 'invite_status', 'invite_accept', 'signaling']);

export function readGuestInvite(hash) {
  const [id, token, ...rest] = hash.replace(/^#/, '').split('.');
  return !rest.length && uuid.test(id) && secret.test(token) ? { id, token } : null;
}

export async function createGuestInvite() {
  const toHex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))));
  return { id: crypto.randomUUID(), token, digest };
}

export function guestCallRpc(api, authorize, transport = fetch) {
  return async (route, body, { keepalive = false } = {}) => {
    if (!routes.has(route)) throw new Error('Invalid guest call route.');
    const headers = await authorize();
    const response = await transport(api + '/rest/v1/rpc/gm_tina_guest_' + route, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      keepalive,
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      throw Object.assign(new Error('Private guest access is unavailable.'), { status: response.status });
    }
    return response.json();
  };
}

export function acceptedGuestSession(receipt, role) {
  const expires = Date.parse(receipt?.expires_at);
  return Boolean(receipt?.state === 'accepted' && receipt.role === role && receipt.recording === false &&
    receipt.peer_role === (role === 'owner' ? 'guest' : 'owner') &&
    uuid.test(receipt.session_id) && expires > Date.now());
}

// Holds only an active audio graph. No media is opened by polling or by accepting an invite.
export function createGuestAudioSession({ role, rpc, capture, onRemote, onState, makePeer = createGuestAudioPeer }) {
  let active;
  const participant = role === 'owner' ? 'Alexandra' : 'Justin and Tina';

  function signal(run, operation, sdp, keepalive = false) {
    return rpc('signaling', { p_session_id: run.id, p_operation: operation, ...(sdp && { p_sdp: sdp }) }, { keepalive });
  }

  function stop({ notifyPeer = true, message = 'Guest audio ended.' } = {}) {
    const run = active;
    if (!run) return;
    active = undefined;
    clearTimeout(run.timer);
    run.abort.abort();
    run.peer?.close();
    run.lease?.release();
    onRemote(null, null);
    onState('ended', message);
    if (notifyPeer) void signal(run, 'leave', null, true).catch(() => {});
  }

  function fail(run, message) {
    if (active === run) stop({ message });
  }

  async function postSignal(run, description) {
    const response = await signal(run, description.type, description.sdp);
    if (!acceptedGuestSession(response, role) || response.session_id !== run.id) throw new Error('Guest session changed.');
  }

  async function poll(run) {
    if (active !== run) return;
    if (Date.now() >= run.expires) return fail(run, 'The guest session expired.');
    try {
      const response = await signal(run, 'read');
      if (active !== run) return;
      if (response?.state === 'closed') return stop({ notifyPeer: false, message: 'The guest session ended.' });
      if (!acceptedGuestSession(response, role) || response.session_id !== run.id) throw new Error('Guest session changed.');
      if (!run.negotiated && response.signal) {
        const expected = role === 'owner' ? 'answer' : 'offer';
        if (response.signal.type !== expected || typeof response.signal.sdp !== 'string') throw new Error('Invalid guest signal.');
        if (role === 'owner') await run.peer.applyAnswer(response.signal);
        else {
          const answer = await run.peer.answer(response.signal);
          if (active !== run) return;
          await postSignal(run, answer);
        }
        if (active !== run) return;
        run.negotiated = true;
        await signal(run, 'ack');
      }
      if (active !== run) return;
      const { connection, ice } = run.peer.state();
      if (connection === 'failed' || ice === 'failed' || connection === 'closed') {
        return fail(run, 'The browsers could not connect. Use a fresh invite on a reachable network.');
      }
      if (connection === 'connected' || ice === 'connected' || ice === 'completed') {
        if (!run.connected) onState('connected', participant + ' audio connected.');
        run.connected = true;
      } else if (Date.now() > run.deadline) {
        return fail(run, 'No audio connection was available. Use a fresh invite on a reachable network.');
      }
      run.timer = setTimeout(() => void poll(run), run.connected ? 1800 : 650);
    } catch {
      fail(run, 'Could not verify the private guest session. Audio stopped.');
    }
  }

  async function start(receipt) {
    if (active || !acceptedGuestSession(receipt, role)) return false;
    const run = active = { id: receipt.session_id, expires: Date.parse(receipt.expires_at), abort: new AbortController() };
    onState('starting', 'Opening the microphone for guest audio…');
    try {
      const lease = await capture(run.abort.signal);
      if (active !== run) { lease.release(); return false; }
      run.lease = lease;
      run.peer = makePeer(lease.stream, participant, (label, media) => {
        if (active === run) onRemote(label, media);
      });
      run.deadline = Date.now() + 25000;
      onState('connecting', 'Waiting for the other browser’s audio…');
      if (role === 'owner') {
        const offer = await run.peer.offer();
        if (active !== run) return false;
        await postSignal(run, offer);
      }
      if (active !== run) return false;
      void poll(run);
      return true;
    } catch {
      fail(run, 'Could not start guest audio. Rejoin with a fresh invite.');
      return false;
    }
  }

  return {
    start,
    stop,
    setMuted(muted) {
      if (!active?.lease) return;
      active.lease.setMuted(muted);
    },
  };
}

export async function captureGuestMicrophone() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false,
  });
  const [track] = stream.getAudioTracks();
  if (!track || stream.getTracks().length !== 1) {
    stream.getTracks().forEach(item => item.stop());
    throw new Error('An audio-only microphone is required.');
  }
  const clones = new Set();
  return {
    stream,
    setMuted: muted => { track.enabled = !muted; },
    cloneInput() {
      if (track.readyState !== 'live') throw new Error('The shared microphone ended. Choose a listening mode to reconnect.');
      for (const clone of clones) if (clone.readyState === 'ended') clones.delete(clone);
      const clone = track.clone();
      clones.add(clone);
      return new MediaStream([clone]);
    },
    release() {
      track.stop();
      for (const clone of clones) clone.stop();
      clones.clear();
    },
  };
}

export function showRemoteGuestAudio(audio, label, stream) {
  audio.pause();
  audio.srcObject = stream;
  audio.hidden = !stream;
  if (!stream) return;
  audio.setAttribute('aria-label', label + ' audio');
  void audio.play().catch(() => {});
}
