import { resampleForSimli } from './voice-stream.mjs';

const sampleRate = 16000;
const minimumSamples = 2 * sampleRate;
function openMicrophone() {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is unavailable in this browser.');
  return navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

export function createMicrophone({ getToken, onState, onTranscript, openAudio = openMicrophone }) {
  let active;

  function release(run) {
    clearTimeout(run.timer);
    run.media?.getTracks().forEach(track => track.stop());
    if (run.context && run.context.state !== 'closed') void run.context.close().catch(() => {});
    run.socket?.close();
    run.request.abort();
  }

  function settle(run, message, text = '') {
    if (active !== run) return;
    active = null;
    release(run);
    onState('idle', message);
    if (text) onTranscript(text);
  }

  function finish(run) {
    if (active !== run || run.state !== 'listening') return;
    clearTimeout(run.timer);
    run.state = 'finishing';
    onState('finishing', 'Transcribing your message…');
    run.media.getTracks().forEach(track => track.stop());
    run.node.port.postMessage('flush');
    run.timer = setTimeout(() => settle(run, 'Speech took too long. Speak again or type a message.'), 8000);
    // The worklet delivers queued samples before the flush acknowledgement.
  }

  async function start() {
    const run = { request: new AbortController(), state: 'starting', parts: [] };
    active = run;
    onState('starting', 'Starting microphone…');
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      run.context = new Audio();
      const resumed = run.context.resume();
      const capture = openAudio(run.context);
      const [, media] = await Promise.all([resumed, capture.then(stream => {
        if (active !== run) stream.getTracks().forEach(track => track.stop());
        else run.media = stream;
        return stream;
      })]);
      if (active !== run) return;
      await run.context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
      if (active !== run) return;
      const token = await getToken(run.request.signal);
      if (active !== run) return;
      const parameters = new URLSearchParams({ model_id: 'scribe_v2_realtime', audio_format: 'pcm_16000', commit_strategy: 'manual', token });
      const socket = run.socket = new WebSocket('wss://api.elevenlabs.io/v1/speech-to-text/realtime?' + parameters);
      const resample = resampleForSimli();
      let sentSamples = 0;
      let inputCommitted = false;
      const send = (bytes, commit = false) => {
        if (socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({
          message_type: 'input_audio_chunk', audio_base_64: btoa(String.fromCharCode(...bytes)), sample_rate: sampleRate, commit,
        }));
        sentSamples += bytes.length / 2;
      };
      const commitAudio = () => {
        if (!sentSamples) {
          settle(run, 'I didn’t catch any speech. Speak again or type a message.');
          return;
        }
        // Scribe buffers two seconds before transcribing. Keep short turns intact with trailing silence.
        for (let remaining = minimumSamples - sentSamples; remaining > 0; remaining -= 1600) {
          send(new Uint8Array(Math.min(remaining, 1600) * 2));
        }
        send([], true);
      };
      const connectWorklet = () => {
        const source = run.context.createMediaStreamSource(media);
        const node = run.node = new AudioWorkletNode(run.context, 'tina-portrait-mic');
        node.port.onmessage = message => {
          if (active !== run || inputCommitted) return;
          if (message.data === 'flushed') {
            inputCommitted = true;
            source.disconnect();
            node.disconnect();
            commitAudio();
            return;
          }
          const samples = message.data;
          const pcm = new Uint8Array(samples.length * 2);
          const view = new DataView(pcm.buffer);
          for (let index = 0; index < samples.length; index++) {
            const sample = Math.max(-1, Math.min(1, samples[index]));
            view.setInt16(index * 2, sample * (sample < 0 ? 32768 : 32767), true);
          }
          send(resample(pcm, run.context.sampleRate));
        };
        // Only the message port carries microphone samples. The audio output is silent.
        node.connect(run.context.destination);
        source.connect(node);
      };
      socket.onmessage = event => {
        if (active !== run) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.message_type === 'session_started' && run.state === 'starting') {
          try { connectWorklet(); } catch {
            settle(run, 'The audio processor could not start. Speak again or type a message.');
            return;
          }
          clearTimeout(run.timer);
          run.state = 'listening';
          onState('listening', 'Listening. Tap Send voice when you finish.');
          run.timer = setTimeout(() => finish(run), 25000);
        } else if (data.message_type === 'committed_transcript') {
          if (typeof data.text === 'string' && data.text.trim()) run.parts.push(data.text.trim());
          if (run.state === 'finishing') {
            const text = run.parts.join(' ');
            settle(run, text ? '' : 'I didn’t catch any speech. Speak again or type a message.', text);
          }
        } else if (/error|rate_limited|quota|invalid_request|unaccepted_terms|commit_throttled|queue_overflow/i.test(data.message_type || '')) {
          settle(run, 'The speech service could not transcribe this turn. Speak again or type a message.');
        }
      };
      socket.onclose = socket.onerror = () => settle(run, 'The speech connection closed. Speak again or type a message.');
      run.timer = setTimeout(() => settle(run, 'The speech service did not connect. Try again.'), 8000);
    } catch (error) {
      const denied = error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError';
      settle(run, denied ? 'Allow microphone access for this site and try again.' : (error.message || 'Could not start the microphone.'));
    }
  }

  return {
    toggle() {
      if (!active) void start();
      else if (active.state === 'listening') finish(active);
      else if (active.state === 'starting') settle(active, 'Microphone canceled.');
    },
    cancel() {
      if (active) settle(active, '');
    },
  };
}
