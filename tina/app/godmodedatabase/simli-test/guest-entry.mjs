import { acceptedGuestSession, captureGuestMicrophone, createGuestAudioSession, guestCallRpc,
  readGuestInvite, showRemoteGuestAudio } from './guest-call.mjs';

const api = 'https://cstozxwrwbaufyzbetba.supabase.co';
const publishableKey = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const guestHousehold = '658e2e07-1727-4614-814d-da5e2562b9f5';
const sessionKey = 'godmode_session_v1';
const inviteKey = 'tina-private-guest-invite-v1';
const inviteLifetime = 15 * 60_000;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readInviteHandoff({ location, history, storage, now = Date.now(), makeId = () => crypto.randomUUID() }) {
  let saved;
  try { saved = JSON.parse(storage.getItem(inviteKey)); } catch {}
  if (location.hash) {
    const parsed = readGuestInvite(location.hash);
    history.replaceState(history.state, '', location.pathname + location.search);
    saved = parsed && { fragment: '#' + parsed.id + '.' + parsed.token, expires: now + inviteLifetime, attempt: makeId() };
  }
  const value = typeof saved?.fragment === 'string' && readGuestInvite(saved.fragment);
  if (!value || !uuid.test(saved.attempt) || !Number.isFinite(saved.expires) || saved.expires <= now ||
      saved.expires > now + inviteLifetime) {
    clearInviteHandoff(storage);
    return null;
  }
  try { storage.setItem(inviteKey, JSON.stringify(saved)); } catch {}
  return { ...value, attempt: saved.attempt, expires: saved.expires };
}

function clearInviteHandoff(storage) {
  try { storage.removeItem(inviteKey); } catch {}
}

function authClaims(token) {
  try {
    const raw = token.split('.')[1];
    const claims = JSON.parse(atob(raw.replace(/-/g, '+').replace(/_/g, '/')));
    if (uuid.test(claims.sub) && uuid.test(claims.session_id)) return claims;
  } catch {}
}

function sameSession(a, b) {
  return Boolean(a && b && a.sub === b.sub && a.session_id === b.session_id);
}

function bindGuestScreen(page, browser, fetcher = fetch) {
  const field = id => page.getElementById(id);
  const storage = browser.sessionStorage;
  let invitation = readInviteHandoff({ location: browser.location, history: browser.history, storage });
  let guestIdentity, lastHeaders, receipt, refreshInFlight, timer;
  let busy = false, muted = false, started = false;
  let generation = 0;
  const status = field('guest-status');
  const signIn = field('guest-sign-in');
  const consent = field('guest-consent');
  const allow = field('allow-guest-audio');
  const accept = field('accept-guest-invite');
  const start = field('start-guest-mic');
  const mute = field('mute-guest-mic');
  const leave = field('leave-guest-call');
  const audio = field('guest-remote-audio');

  const say = text => { status.textContent = text; };
  const session = () => {
    try { return JSON.parse(browser.localStorage.getItem(sessionKey) || 'null'); }
    catch { return null; }
  };
  const headersFor = access => ({ apikey: publishableKey, Authorization: 'Bearer ' + access });

  async function refresh(prior) {
    const response = await fetcher(api + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: publishableKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: prior.r }),
      redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error('Session expired.');
    const next = await response.json();
    if (!sameSession(authClaims(prior.a), authClaims(next.access_token)) || session()?.a !== prior.a) {
      throw new Error('Sign-in changed.');
    }
    const e = next.expires_at || Math.floor(Date.now() / 1000) + (next.expires_in || 3600);
    browser.localStorage.setItem(sessionKey, JSON.stringify({ a: next.access_token, r: next.refresh_token, e }));
    return next.access_token;
  }

  function signedAsGuest() {
    return sameSession(guestIdentity, authClaims(session()?.a));
  }

  async function authorize() {
    const saved = session();
    if (!saved?.a || !sameSession(guestIdentity, authClaims(saved.a))) throw new Error('Sign in as Alexandra.');
    let access = saved.a;
    if (!Number.isFinite(saved.e) || saved.e - Date.now() / 1000 < 60) {
      if (!saved.r) throw new Error('Session expired.');
      refreshInFlight ||= refresh(saved).finally(() => { refreshInFlight = undefined; });
      access = await refreshInFlight;
    }
    if (!signedAsGuest()) throw new Error('Sign-in changed.');
    return lastHeaders = headersFor(access);
  }

  const rpc = guestCallRpc(api, authorize, fetcher);
  function closeServer(value, headers = lastHeaders) {
    if (!acceptedGuestSession(value, 'guest') || !headers) return;
    const end = guestCallRpc(api, async () => headers, fetcher);
    void end('signaling', { p_session_id: value.session_id, p_operation: 'leave' }, { keepalive: true }).catch(() => {});
  }

  function endCall(message = 'You left the guest call. Ask Justin for a fresh invitation to rejoin.', notifyPeer = true) {
    const outgoing = receipt;
    generation++;
    receipt = undefined;
    started = false;
    muted = false;
    start.hidden = true;
    mute.hidden = true;
    leave.hidden = true;
    consent.hidden = true;
    clearTimeout(timer);
    if (invitation) timer = setTimeout(expire, Math.max(0, invitation.expires - Date.now()));
    call.stop({ notifyPeer: false, message });
    if (notifyPeer) closeServer(outgoing);
    say(message);
  }

  const call = createGuestAudioSession({
    role: 'guest', rpc, capture: captureGuestMicrophone,
    onRemote: (label, stream) => showRemoteGuestAudio(audio, label, stream),
    onState(state, message) {
      say(message);
      if (state === 'ended' && receipt) {
        endCall(message, false);
        return;
      }
      mute.hidden = !['connecting', 'connected'].includes(state);
    },
  });

  function expire() {
    if (!invitation) return;
    generation++;
    invitation = undefined;
    clearInviteHandoff(storage);
    consent.hidden = true;
    signIn.hidden = true;
    say('This invitation expired. Ask Justin for a fresh link.');
  }

  async function checkInvitation() {
    if (!invitation) {
      say('Open the private guest link Justin shared with you.');
      return;
    }
    timer = setTimeout(expire, Math.max(0, invitation.expires - Date.now()));
    const requested = generation;
    const claims = authClaims(session()?.a);
    if (!claims) {
      signIn.hidden = false;
      say('Sign in to verify your private invitation.');
      return;
    }
    guestIdentity = claims;
    try {
      const headers = await authorize();
      const settings = { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(7000) };
      const response = await fetcher(api + '/auth/v1/user', settings);
      if (!response.ok) throw new Error('Session verification failed.');
      const user = await response.json();
      if (user.id !== claims.sub || user.is_anonymous) throw new Error('Guest account required.');
      const path = '/rest/v1/members?select=member&conversation_id=eq.' + guestHousehold +
        '&user_id=eq.' + encodeURIComponent(user.id) + '&limit=2';
      const membership = await fetcher(api + path, settings);
      if (!membership.ok) throw new Error('Guest membership verification failed.');
      const rows = await membership.json();
      if (requested !== generation || !signedAsGuest()) return;
      if (rows.length !== 1 || rows[0].member !== 'Alexandra') {
        say('This invitation requires Alexandra’s God Mode account. Use a browser signed in to her account.');
        return;
      }
      consent.hidden = false;
      say('Invitation ready for Alexandra.');
    } catch {
      if (requested !== generation) return;
      signIn.hidden = false;
      say('Sign in again to verify your private invitation.');
    }
  }

  allow.addEventListener('change', () => { accept.disabled = !allow.checked || busy; });
  accept.addEventListener('click', async () => {
    if (!allow.checked || busy || consent.hidden || !invitation || !signedAsGuest() || page.hidden) return;
    if (invitation.expires <= Date.now()) return expire();
    busy = true;
    accept.disabled = true;
    const requested = generation;
    say('Checking your consent and invitation…');
    try {
      const value = await rpc('invite_accept', { p_invite_id: invitation.id, p_token: invitation.token,
        p_join_attempt_id: invitation.attempt, p_audio_consent: true });
      if (!acceptedGuestSession(value, 'guest')) throw new Error('Invalid guest receipt.');
      if (requested !== generation || !signedAsGuest() || page.hidden) {
        closeServer(value);
        return;
      }
      receipt = value;
      invitation = undefined;
      clearInviteHandoff(storage);
      clearTimeout(timer);
      consent.hidden = true;
      start.hidden = false;
      leave.hidden = false;
      timer = setTimeout(() => endCall('The guest session expired.'), Date.parse(value.expires_at) - Date.now());
      say('Invitation accepted. Start your microphone when you’re ready.');
    } catch {
      if (requested === generation) say('The invitation could not be confirmed. Try again or ask Justin for a fresh link.');
    } finally {
      busy = false;
      accept.disabled = !allow.checked;
    }
  });
  start.addEventListener('click', () => {
    if (started || page.hidden || !signedAsGuest() || !acceptedGuestSession(receipt, 'guest')) return;
    started = true;
    start.hidden = true;
    void call.start(receipt);
  });
  mute.addEventListener('click', () => {
    if (!started || mute.hidden) return;
    muted = !muted;
    call.setMuted(muted);
    mute.setAttribute('aria-pressed', String(muted));
    mute.textContent = muted ? 'Unmute my microphone' : 'Mute my microphone';
  });
  leave.addEventListener('click', () => endCall());
  page.addEventListener('visibilitychange', () => { if (page.hidden && (receipt || busy)) endCall('Guest audio stopped when this page was hidden.'); });
  browser.addEventListener('pagehide', () => { if (receipt || busy) endCall(); });
  browser.addEventListener('storage', event => {
    if (event.key === sessionKey && guestIdentity && !signedAsGuest()) {
      endCall('Guest audio stopped because your sign-in changed.');
      if (invitation && invitation.expires > Date.now()) signIn.hidden = false;
    }
  });
  void checkInvitation();
}

if (typeof document !== 'undefined' && document.getElementById('guest-status')) bindGuestScreen(document, window);
