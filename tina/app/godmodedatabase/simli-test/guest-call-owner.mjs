import { acceptedGuestSession, captureGuestMicrophone, createGuestAudioSession, createGuestInvite, showRemoteGuestAudio } from './guest-call.mjs?v=guest-audio1';

export function bindOwnerGuestCall(panel, { rpc, capture, roomCurrent }) {
  const field = selector => panel.querySelector(selector);
  const status = field('[role=status]');
  const create = field('#create-guest-invite');
  const link = field('#guest-invite-link');
  const start = field('#start-guest-audio');
  const mute = field('#mute-guest-audio');
  const leave = field('#leave-guest-audio');
  const audio = field('#alexandra-audio');
  let invite, session, timer;
  let muted = false;

  function reset() {
    clearTimeout(timer);
    invite = undefined;
    session = undefined;
    muted = false;
    create.disabled = false;
    link.hidden = true;
    link.value = '';
    start.hidden = true;
    mute.hidden = true;
    mute.setAttribute('aria-pressed', 'false');
    mute.textContent = 'Mute my guest mic';
    leave.hidden = true;
  }

  function revoke(message = 'Guest audio ended.') {
    const prior = invite;
    reset();
    call.stop();
    status.textContent = message;
    if (prior?.id) void rpc('invite_status', { p_invite_id: prior.id, p_revoke: true }, { keepalive: true }).catch(() => {});
  }

  const call = createGuestAudioSession({
    role: 'owner',
    rpc,
    capture: signal => capture(captureGuestMicrophone, signal),
    onRemote: (label, stream) => showRemoteGuestAudio(audio, label, stream),
    onState(state, message) {
      status.textContent = message;
      mute.hidden = state !== 'connected';
      if (state === 'ended' && invite) {
        const prior = invite;
        reset();
        void rpc('invite_status', { p_invite_id: prior.id, p_revoke: true }, { keepalive: true }).catch(() => {});
      }
    },
  });

  async function watch(current) {
    if (invite !== current) return;
    if (!roomCurrent()) return revoke();
    if (document.hidden) return;
    try {
      const receipt = await rpc('invite_status', { p_invite_id: current.id });
      if (invite !== current) return;
      if (!roomCurrent()) return revoke();
      if (document.hidden) return;
      if (acceptedGuestSession(receipt, 'owner')) {
        session = receipt;
        link.hidden = true;
        link.value = '';
        start.hidden = false;
        status.textContent = 'Alexandra has accepted. Start audio when you’re ready.';
        return;
      }
      if (receipt?.state !== 'pending' || receipt.invite_id !== current.id) {
        return revoke('The guest invitation ended.');
      }
      timer = setTimeout(() => void watch(current), 1700);
    } catch {
      if (invite === current) revoke('Could not verify the invitation. Create a fresh link.');
    }
  }

  create.addEventListener('click', async () => {
    if (!roomCurrent() || invite || document.hidden) return;
    create.disabled = true;
    const request = invite = {};
    status.textContent = 'Preparing Alexandra’s private invitation…';
    try {
      const generated = await createGuestInvite();
      if (invite !== request || !roomCurrent()) return;
      Object.assign(request, generated);
      const receipt = await rpc('invite_create', { p_invite_id: request.id, p_token_sha256: request.digest });
      if (invite !== request || !roomCurrent() || document.hidden) {
        void rpc('invite_status', { p_invite_id: request.id, p_revoke: true }, { keepalive: true }).catch(() => {});
        return;
      }
      if (receipt?.invite_id !== request.id || receipt.state !== 'pending') throw new Error('Invalid invite receipt.');
      link.value = new URL('./guest.html#' + request.id + '.' + request.token, location.href).href;
      link.hidden = false;
      leave.hidden = false;
      status.textContent = 'Private link ready. Send it yourself when Alexandra is expecting it.';
      void watch(request);
    } catch {
      if (invite === request) revoke('Could not prepare the private invite.');
    }
  });
  link.addEventListener('click', () => link.select());
  start.addEventListener('click', () => {
    if (!roomCurrent() || !acceptedGuestSession(session, 'owner')) return revoke('The invitation expired.');
    start.hidden = true;
    void call.start(session);
  });
  mute.addEventListener('click', () => {
    muted = !muted;
    call.setMuted(muted);
    mute.setAttribute('aria-pressed', String(muted));
    mute.textContent = muted ? 'Unmute my guest mic' : 'Mute my guest mic';
  });
  leave.addEventListener('click', () => revoke());
  panel.addEventListener('toggle', () => { if (!panel.open && invite) revoke(); });
  window.addEventListener('pagehide', () => { if (invite) revoke(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      clearTimeout(timer);
      if (session && start.hidden) revoke();
    } else if (invite?.id && !session) {
      void watch(invite);
    }
  });
  return {
    openRoom() { panel.hidden = !roomCurrent(); },
    closeRoom() {
      if (invite) revoke();
      panel.open = false;
      panel.hidden = true;
    },
  };
}
