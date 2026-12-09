import { resampleForSimli } from './voice-stream.mjs';

const sampleRate = 16000;
const frameSamples = sampleRate / 10;
const minimumSamples = 2 * sampleRate;
const maxFrames = 150;
const preRollFrames = 5;
const quietFrames = 6;
const muteGraceMs = 1200;
const speechRms = 0.014;
const failureMessage = 'The speech service could not transcribe that turn. Try speaking again.';

export function createAmbientMicrophone({ getToken, onState, onTranscript, getMedia = constraints => navigator.mediaDevices.getUserMedia(constraints) }) {
  let active;

  function clearClip(run, clip) {
    if (!clip || run.clip !== clip) return;
    run.clip = undefined;
    clearTimeout(clip.timer);
    clip.request.abort();
    clip.socket?.close();
  }

  function flush(clip) {
    if (!clip.ready || clip.committed || clip.socket.readyState !== WebSocket.OPEN) return;
    const send = (bytes, commit = false) => {
      clip.socket.send(JSON.stringify({
        message_type: 'input_audio_chunk', audio_base_64: btoa(String.fromCharCode(...bytes)),
        sample_rate: sampleRate, commit,
      }));
      clip.samplesSent += bytes.length / 2;
    };
    for (const frame of clip.frames.splice(0)) send(frame);
    if (!clip.finished) return;
    while (clip.samplesSent < minimumSamples) {
      send(new Uint8Array(Math.min(minimumSamples - clip.samplesSent, frameSamples) * 2));
    }
    clip.committed = true;
    send([], true);
  }

  async function connect(run, clip) {
    const fail = () => {
      if (run.clip !== clip) return;
      clearClip(run, clip);
      // Re-arm locally. A connection is opened again only after another speech onset.
      run.requiresQuiet = true;
      onState('listening', failureMessage);
    };
    try {
      clip.timer = setTimeout(fail, 25000);
      const token = await getToken(clip.request.signal);
      if (run.clip !== clip) return;
      const params = new URLSearchParams({
        model_id: 'scribe_v2_realtime', audio_format: 'pcm_16000', commit_strategy: 'manual', token,
      });
      const socket = clip.socket = new WebSocket('wss://api.elevenlabs.io/v1/speech-to-text/realtime?' + params);
      socket.onerror = socket.onclose = fail;
      socket.onmessage = event => {
        if (run.clip !== clip) return;
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.message_type === 'session_started') {
          clip.ready = true;
          flush(clip);
        } else if (data.message_type === 'committed_transcript' && clip.committed) {
          clearClip(run, clip);
          const text = typeof data.text === 'string' ? data.text.trim() : '';
          onState('listening');
          if (text) onTranscript(text);
        } else if (/error|rate_limited|quota|invalid_request|unaccepted_terms|commit_throttled|queue_overflow/i.test(data.message_type || '')) {
          fail();
        }
      };
    } catch {
      fail();
    }
  }

  function capture(run, samples) {
    if (run.pauses || !(samples instanceof Float32Array) || run.clip?.finished) return;
    const pcm = new Uint8Array(samples.length * 2);
    const view = new DataView(pcm.buffer);
    let energy = 0;
    for (let index = 0; index < samples.length; index++) {
      const sample = Math.max(-1, Math.min(1, samples[index]));
      energy += sample * sample;
      view.setInt16(index * 2, sample * (sample < 0 ? 32768 : 32767), true);
    }
    const speech = Math.sqrt(energy / samples.length) >= speechRms;
    if (run.requiresQuiet) {
      if (!speech) run.requiresQuiet = false;
      return;
    }
    const frame = run.resample(pcm, run.context.sampleRate);
    const clip = run.clip;
    if (clip) {
      clip.frames.push(frame);
      clip.silent = speech ? 0 : clip.silent + 1;
      clip.finished = ++clip.frameCount === maxFrames || clip.silent >= quietFrames;
      if (clip.frameCount === maxFrames) run.requiresQuiet = true;
      flush(clip);
      return;
    }
    run.preRoll.push(frame);
    if (run.preRoll.length > preRollFrames) run.preRoll.shift();
    run.speechFrames = speech ? run.speechFrames + 1 : 0;
    if (run.speechFrames !== 2) return;
    const frames = run.preRoll.splice(0);
    run.speechFrames = 0;
    run.clip = { request: new AbortController(), frames, frameCount: frames.length, silent: 0, samplesSent: 0 };
    void connect(run, run.clip);
  }

  function stop(message) {
    if (!active) return;
    const run = active;
    active = undefined;
    clearTimeout(run.muteTimer);
    clearClip(run, run.clip);
    run.media?.getTracks().forEach(track => track.stop());
    run.source?.disconnect();
    run.node?.disconnect();
    if (run.context && run.context.state !== 'closed') void run.context.close().catch(() => {});
    onState('idle', message);
  }

  function watchMute(run) {
    clearTimeout(run.muteTimer);
    if (active !== run || run.pauses || !run.media?.getAudioTracks().some(track => track.muted)) return;
    run.muteTimer = setTimeout(() => {
      if (active === run && !run.pauses && run.media.getAudioTracks().some(track => track.muted)) {
        stop('The microphone is muted. Choose a listening mode to reconnect.');
      }
    }, muteGraceMs);
  }

  async function start() {
    if (active) return;
    const run = active = { preRoll: [], speechFrames: 0, pauses: 0, resample: resampleForSimli() };
    onState('starting');
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) throw new Error('This browser cannot start the microphone.');
      const context = run.context = new Audio();
      const captureMedia = getMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      }).then(media => {
        if (active !== run) media.getTracks().forEach(track => track.stop());
        else run.media = media;
      });
      await Promise.all([context.resume(), captureMedia]);
      if (active !== run) return;
      await context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url));
      if (active !== run) return;
      const source = run.source = context.createMediaStreamSource(run.media);
      const node = run.node = new AudioWorkletNode(context, 'tina-portrait-mic');
      node.port.onmessage = event => {
        if (active === run) capture(run, event.data);
      };
      node.connect(context.destination);
      source.connect(node);
      for (const track of run.media.getTracks()) {
        track.enabled = !run.pauses;
        track.addEventListener('mute', () => watchMute(run));
        track.addEventListener('unmute', () => watchMute(run));
        track.addEventListener('ended', () => {
          if (active === run) stop('The microphone disconnected. Choose a listening mode to reconnect.');
        });
      }
      onState(run.pauses ? 'paused' : 'listening');
      watchMute(run);
    } catch (error) {
      if (active !== run) return;
      const denied = error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError';
      stop(denied ? 'Allow microphone access for this site and try again.' : 'The microphone could not start.');
    }
  }

  function pause() {
    const run = active;
    if (!run) return () => {};
    if (++run.pauses === 1) {
      clearTimeout(run.muteTimer);
      clearClip(run, run.clip);
      run.preRoll.length = 0;
      run.speechFrames = 0;
      run.media?.getTracks().forEach(track => { track.enabled = false; });
      onState('paused');
    }
    let resumed = false;
    return () => {
      if (resumed || active !== run) return;
      resumed = true;
      if (--run.pauses) return;
      run.media?.getTracks().forEach(track => { track.enabled = true; });
      if (run.node) onState('listening');
      watchMute(run);
    };
  }

  return {
    start, stop, pause,
    hasSpeechInProgress() { return Boolean(active?.clip || active?.speechFrames); },
  };
}
