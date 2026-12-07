import { isAvatarId, loadInventory, showInventory } from './avatar-inventory.mjs';
import { createMicrophone } from './microphone.mjs';
import { createPortraitAudio } from './portrait-audio.mjs';
import { decodeAudio, resampleForSimli, voiceEvents } from './voice-stream.mjs';

const api = 'https://cstozxwrwbaufyzbetba.supabase.co';
const publishableKey = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const functions = api + '/functions/v1';
const byId = id => document.getElementById(id);
const ui = Object.fromEntries([
  'audio', 'check', 'conversation', 'diagnostics', 'face', 'inventory', 'log', 'message',
  'portrait', 'prompt', 'send', 'start', 'status', 'stop', 'talk', 'video',
].map(id => [id, byId(id)]));

const requestedFace = new URLSearchParams(location.search).get('face');
if (isAvatarId(requestedFace)) {
  ui.face.append(new Option('Simli avatar from this link', requestedFace));
  ui.face.value = requestedFace;
}

let refreshInFlight;
function readSession() {
  try { return JSON.parse(localStorage.getItem('godmode_session_v1') || 'null'); } catch { return null; }
}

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
    localStorage.setItem('godmode_session_v1', JSON.stringify({
      a: next.access_token,
      r: next.refresh_token,
      e: next.expires_at || Math.floor(Date.now() / 1000) + (next.expires_in || 3600),
    }));
    return next.access_token;
  } catch { return null; }
}

async function signedHeaders() {
  const session = readSession();
  if (!session?.a) throw new Error('Sign in to God Mode Database to talk to Tina.');
  let token = session.a;
  if (session.e && session.e < Math.floor(Date.now() / 1000) + 60) {
    if (session.r && !refreshInFlight) refreshInFlight = refresh(session).finally(() => { refreshInFlight = null; });
    token = await refreshInFlight;
    if (!token) throw new Error('Your God Mode sign-in expired. Sign in and return here.');
  }
  return { apikey: publishableKey, Authorization: 'Bearer ' + token };
}

async function requireWoz(headers) {
  const options = { headers, signal: AbortSignal.timeout(10000) };
  const identity = await fetch(api + '/auth/v1/user', options);
  if (!identity.ok) throw new Error('Your God Mode sign-in expired. Sign in and return here.');
  const { id } = await identity.json();
  const response = await fetch(api + '/rest/v1/members?user_id=eq.' + encodeURIComponent(id) + '&select=member&limit=1', options);
  const members = response.ok ? await response.json() : [];
  if (members?.[0]?.member !== 'Woz') throw new Error('This Tina preview is available to Woz.');
}

function status(message, error = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
}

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
let turn;
const history = [];
async function getSpeechToken(signal) {
  const headers = await signedHeaders();
  const response = await fetch(functions + '/tina-voice?op=token', {
    method: 'POST', headers, signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  });
  const result = await response.json();
  if (!response.ok || !result.ok || !result.token) throw new Error('The speech service could not connect.');
  return result.token;
}

const microphone = createMicrophone({
  getToken: getSpeechToken,
  onState(state, message) {
    ui.talk.textContent = { idle: 'Speak', starting: 'Cancel mic', listening: 'Send voice', finishing: 'Transcribing…' }[state];
    ui.talk.disabled = !output || state === 'finishing';
    if (message) status(message);
  },
  onTranscript(text) { if (output) void sendMessage(text); },
});

// Temporary signed-in release check. Uses generated speech and the production Scribe client.
let probe;
let probeButton;
let probeInput;
if (new URLSearchParams(location.search).get('speech-check') === '1') {
  probeInput = document.createElement('input');
  probeInput.type = 'file';
  probeInput.accept = 'audio/*';
  probeInput.setAttribute('aria-label', 'Synthetic audio sample');
  probeInput.disabled = true;
  ui.prompt.after(probeInput);
  probeButton = document.createElement('button');
  probeButton.type = 'button';
  probeButton.className = 'secondary';
  probeButton.textContent = 'Run synthetic speech check';
  probeButton.disabled = true;
  ui.stop.after(probeButton);
  probeInput.addEventListener('change', () => {
    probeButton.disabled = output?.type !== 'portrait' || !probeInput.files.length;
  });
  probeButton.addEventListener('click', () => {
    const fixture = probeInput.files[0];
    if (output?.type !== 'portrait' || !fixture || fixture.size > 1500000) return;
    microphone.cancel();
    interrupt();
    let reader;
    let finish;
    probe = createMicrophone({
      getToken: getSpeechToken,
      async openAudio(context) {
        const destination = context.createMediaStreamDestination();
        reader = context.createBufferSource();
        reader.buffer = await context.decodeAudioData(await fixture.arrayBuffer());
        if (reader.buffer.duration > 10) throw new Error('Use a synthetic sample under ten seconds.');
        reader.connect(destination);
        return destination.stream;
      },
      onState(state, message) {
        if (state === 'idle') {
          clearTimeout(finish);
          probeButton.disabled = output?.type !== 'portrait' || !probeInput.files.length;
          probeInput.disabled = output?.type !== 'portrait';
        } else {
          probeButton.disabled = true;
          probeInput.disabled = true;
        }
        if (message) status(message);
        if (state === 'listening') {
          reader.start();
          finish = setTimeout(() => probe.toggle(), reader.buffer.duration * 1000 + 80);
          log(`Synthetic ${reader.buffer.duration.toFixed(2)} s speech sent through the live microphone pipeline.`);
        }
      },
      onTranscript(text) { if (output) void sendMessage(text); },
    });
    probe.toggle();
  });
}

ui.talk.addEventListener('click', () => {
  if (output) {
    probe?.cancel();
    interrupt();
    microphone.toggle();
  }
});

function enableConversation(ready) {
  for (const control of [ui.message, ui.send, ui.stop, ui.talk]) control.disabled = !ready;
  if (probeButton) {
    probeInput.disabled = !ready || output?.type !== 'portrait';
    probeButton.disabled = probeInput.disabled || !probeInput.files.length;
  }
}

function interrupt() {
  turn?.abort();
  turn = null;
  output?.clearBuffer();
}

async function stopSession(message = 'Session stopped.') {
  const old = output;
  interrupt();
  output = null;
  microphone.cancel();
  probe?.cancel();
  enableConversation(false);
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
  const selected = ui.face.value;
  const usingPortrait = selected === 'portrait';
  ui.start.disabled = true;
  ui.face.disabled = true;
  ui.log.replaceChildren();
  status(usingPortrait ? 'Opening Tina’s portrait…' : 'Connecting Simli…');
  let local;
  try {
    if (usingPortrait) {
      let face;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
      local = createPortraitAudio(value => {
        if (reducedMotion.matches) face?.reset();
        else face?.setOpenness(value);
      }, () => face?.reset());
      await Promise.all([local.start(), signedHeaders().then(requireWoz)]);
      face = await window.TinaPortrait.attach(ui.portrait, '../tina-liquid-gold.png');
      output = { ...local, type: 'portrait' };
      ui.portrait.hidden = false;
    } else {
      output = await openSimli(selected, await signedHeaders());
    }
    enableConversation(true);
    status(usingPortrait ? 'Tina is ready · animated portrait' : 'Tina is ready · live Simli video');
  } catch (error) {
    if (local) await local.stop().catch(() => {});
    status(error.message || 'Could not start Tina.', true);
    ui.start.disabled = false;
    ui.face.disabled = false;
  }
});
ui.stop.addEventListener('click', () => { void stopSession(); });

function addLine(name, text) {
  const line = document.createElement('p');
  const label = document.createElement('strong');
  label.textContent = name + ': ';
  const content = document.createElement('span');
  content.textContent = text;
  line.append(label, content);
  ui.conversation.append(line);
  while (ui.conversation.childElementCount > 20) ui.conversation.firstElementChild.remove();
  return content;
}

async function sendMessage(value) {
  const message = value.trim();
  const target = output;
  if (!message || !target) return;
  interrupt();
  const request = new AbortController();
  turn = request;
  addLine('You', message);
  const caption = addLine('Tina', '…');
  const began = performance.now();
  const resample = resampleForSimli();
  let reply = '';
  let gotAudio = false;
  status('Tina is thinking…');
  try {
    const headers = await signedHeaders();
    const response = await fetch(functions + '/tina-voice?op=chat', {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      signal: request.signal,
      body: JSON.stringify({ message, agent: 'Tina', history: history.slice(-8), spec: true, pcm: true }),
    });
    for await (const event of voiceEvents(response)) {
      if (turn !== request || output !== target) return;
      if (event.t === 'text') {
        reply += event.d;
        caption.textContent = reply;
      } else if (event.t === 'pcm' && event.b64) {
        const rate = event.rate || 24000;
        const audio = decodeAudio(event.b64);
        if (target.type === 'simli') {
          const frames = resample(audio, rate);
          for (let offset = 0; offset < frames.length; offset += 6000) {
            target.sendAudioData(frames.subarray(offset, offset + 6000));
          }
        } else {
          target.sendAudioData(audio, rate);
        }
        if (!gotAudio) {
          log(`First reply audio received in ${Math.round(performance.now() - began)} ms.`);
          status('Tina is replying…');
        }
        gotAudio = true;
      } else if (event.t === 'done') {
        reply = event.reply || reply;
        caption.textContent = reply || '…';
        if (reply) history.push({ role: 'user', content: message }, { role: 'assistant', content: reply });
        if (history.length > 8) history.splice(0, history.length - 8);
      } else if (event.t === 'quiet') {
        caption.textContent = 'Tina is listening.';
        break;
      } else if (event.t === 'error') {
        throw new Error('Tina’s voice service returned an error.');
      }
    }
    if (turn === request) status(gotAudio ? 'You can speak again.' : (reply ? 'Tina replied in text. Voice audio was unavailable.' : 'Tina is listening.'));
  } catch (error) {
    if (turn === request && error.name !== 'AbortError') {
      status(error.message || 'Tina’s connection was lost.', true);
      if (!reply) caption.textContent = 'Connection lost.';
    }
  } finally {
    if (turn === request) turn = null;
    if (request.signal.aborted && !reply) caption.textContent = 'Interrupted.';
  }
}

ui.prompt.addEventListener('submit', event => {
  event.preventDefault();
  if (!output || !ui.message.value.trim()) return;
  microphone.cancel();
  probe?.cancel();
  void sendMessage(ui.message.value);
  ui.message.value = '';
});
window.addEventListener('pagehide', () => { void stopSession(); });
