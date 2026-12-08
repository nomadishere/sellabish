import { resampleForSimli } from './voice-stream.mjs';

const sampleRate = 16000;
const minimumSamples = 2 * sampleRate;
const talkIdleMs = 45000;
const talkReplyLimitMs = 60000;

export function createMicrophone({ getToken, onState, onTranscript }) {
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

  function watchTalkIdle(run) {
    clearTimeout(run.timer);
    run.timer = setTimeout(() => settle(run, 'Microphone stopped after a quiet period.'), talkIdleMs);
  }

  function listenForTalk(run) {
    run.state = 'listening';
    run.lastPartial = '';
    run.lastSoundAt = -Infinity;
    watchTalkIdle(run);
    onState('talk-listening', 'Listening. Pause when you finish.');
  }

  function pauseTalkForReply(run, speaker) {
    clearTimeout(run.timer);
    run.state = 'replying';
    run.timer = setTimeout(() => settle(run, `Microphone stopped while waiting for ${speaker}. Tap Talk to restart.`), talkReplyLimitMs);
    for (const track of run.media.getTracks()) track.enabled = false;
    onState('talk-replying', `Microphone paused while ${speaker} replies.`);
    let resumed = false;
    return () => {
      if (resumed || active !== run || run.state !== 'replying') return;
      resumed = true;
      for (const track of run.media.getTracks()) track.enabled = true;
      listenForTalk(run);
    };
  }

  async function start(handsFree = false) {
    const run = { request: new AbortController(), state: 'starting', parts: [], handsFree };
    active = run;
    onState(handsFree ? 'talk-starting' : 'starting', 'Starting microphone…');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone access is unavailable in this browser.');
      const Audio = window.AudioContext || window.webkitAudioContext;
      run.context = new Audio();
      const resumed = run.context.resume();
      const capture = navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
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
      const parameters = new URLSearchParams({
        model_id: 'scribe_v2_realtime', audio_format: 'pcm_16000',
        commit_strategy: handsFree ? 'vad' : 'manual', token,
      });
      if (handsFree) parameters.set('vad_silence_threshold_secs', '0.5');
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
          if (active !== run || inputCommitted || run.state === 'replying') return;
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
          let energy = 0;
          for (let index = 0; index < samples.length; index++) {
            const sample = Math.max(-1, Math.min(1, samples[index]));
            if (handsFree) energy += sample * sample;
            view.setInt16(index * 2, sample * (sample < 0 ? 32768 : 32767), true);
          }
          if (handsFree && energy > samples.length * .014 ** 2) run.lastSoundAt = performance.now();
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
          if (handsFree) {
            listenForTalk(run);
          } else {
            clearTimeout(run.timer);
            run.state = 'listening';
            onState('listening', 'Listening. Tap Send voice when you finish.');
            run.timer = setTimeout(() => finish(run), 25000);
          }
        } else if (handsFree && data.message_type === 'partial_transcript' && run.state === 'listening') {
          const text = typeof data.text === 'string' ? data.text.trim() : '';
          if (text && text !== run.lastPartial) {
            run.lastPartial = text;
            watchTalkIdle(run);
          }
        } else if (data.message_type === 'committed_transcript') {
          const text = typeof data.text === 'string' ? data.text.trim() : '';
          if (handsFree) {
            if (run.state === 'listening' && text) onTranscript(text, pauseTalkForReply(run, 'Tina'));
          } else {
            if (text) run.parts.push(text);
            if (run.state === 'finishing') {
              const transcript = run.parts.join(' ');
              settle(run, transcript ? '' : 'I didn’t catch any speech. Speak again or type a message.', transcript);
            }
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

  function cancel(message = '') {
    if (active) settle(active, message);
  }

  return {
    toggle() {
      if (active?.handsFree) cancel();
      if (!active) void start();
      else if (active.state === 'listening') finish(active);
      else if (active.state === 'starting') settle(active, 'Microphone canceled.');
    },
    toggleHandsFree() {
      if (active?.handsFree) {
        settle(active, 'Microphone stopped.');
      } else {
        cancel();
        void start(true);
      }
    },
    pauseForReply() {
      const run = active;
      if (!run?.handsFree || run.state !== 'listening' || run.lastPartial ||
          performance.now() - run.lastSoundAt < 650) return null;
      return pauseTalkForReply(run, 'Codex');
    },
    cancel,
  };
}
