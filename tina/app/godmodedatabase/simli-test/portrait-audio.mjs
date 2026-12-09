import { createMouthTimeline } from './mouth-timeline.mjs?v=portrait4';

function meanBandPower(spectrum, binWidth, low, high) {
  const first = Math.ceil(low / binWidth);
  const end = Math.min(Math.ceil(high / binWidth), spectrum.length);
  let power = 0;
  for (let i = first; i < end; i++) power += 10 ** (spectrum[i] / 10);
  return power / Math.max(1, end - first);
}

function createOutputClock(context) {
  let lastTime = 0;
  return () => {
    if (context.state !== 'running') return lastTime;
    const now = performance.now();
    const rendered = context.currentTime;
    const stamp = context.getOutputTimestamp?.();
    const elapsed = now - stamp?.performanceTime;
    const currentStamp = Number.isFinite(stamp?.contextTime) && stamp.contextTime >= 0 &&
      stamp.performanceTime > 0 && elapsed >= -20 && elapsed <= 250;
    // The timestamp maps the speaker position back onto the audio graph's time scale.
    const base = Number.isFinite(context.baseLatency) ? context.baseLatency : 0;
    const output = Number.isFinite(context.outputLatency) ? context.outputLatency : 0;
    const projected = currentStamp ? stamp.contextTime + elapsed / 1000 : rendered - base - output;
    lastTime = Math.max(lastTime, Math.min(rendered, projected));
    return lastTime;
  };
}

export function createPortraitAudio(setMouth, resetPortrait) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const context = new Audio();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.30;
  analyser.connect(context.destination);

  const samples = new Float32Array(analyser.fftSize);
  const spectrum = new Float32Array(analyser.frequencyBinCount);
  const binWidth = context.sampleRate / analyser.fftSize;
  const sources = new Set();
  const idleWaiters = [];
  const acousticFrames = [];
  const mouthTimeline = createMouthTimeline();
  const outputTime = createOutputClock(context);
  let nextStart = 0;
  let interruptedThrough = 0;
  let drainTimer;
  let frame = 0;
  let openness = 0;
  let roundness = 0;

  function remainingOutput() {
    return Math.max(nextStart, interruptedThrough) - outputTime();
  }

  function notifyIdle() {
    clearTimeout(drainTimer);
    if (sources.size || !idleWaiters.length) return;
    const remaining = remainingOutput();
    if (remaining > 0) {
      if (context.state === 'running') drainTimer = setTimeout(notifyIdle, Math.max(8, remaining * 1000));
      return;
    }
    idleWaiters.splice(0).forEach(resolve => resolve());
  }
  function scheduleDraw() {
    if (!frame && context.state === 'running') frame = requestAnimationFrame(draw);
  }

  function playbackStateChanged() {
    if (context.state === 'running') {
      if (nextStart) scheduleDraw();
    } else {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    notifyIdle();
  }
  context.addEventListener('statechange', playbackStateChanged);

  function draw() {
    frame = 0;
    if (context.state !== 'running') return;
    const audible = outputTime();
    const timed = mouthTimeline.at(audible);
    if (!sources.size && audible >= nextStart) {
      openness = 0;
      roundness = 0;
      acousticFrames.length = 0;
      resetPortrait();
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    let meanSquare = 0;
    for (const sample of samples) meanSquare += sample * sample;
    const rms = Math.sqrt(meanSquare / samples.length);
    const target = Math.max(0, Math.min(1, (rms - 0.012) * 7));
    openness += (target - openness) * (target > openness ? 0.65 : 0.42);

    let shape = 0;
    if (target > 0.08) {
      analyser.getFloatFrequencyData(spectrum);
      const lower = meanBandPower(spectrum, binWidth, 650, 1250);
      const upper = meanBandPower(spectrum, binWidth, 1600, 3000);
      // Bassier vowels round the mouth and brighter ones spread it. This remains an acoustic approximation.
      const contrast = Math.log10((lower + 1e-9) / (upper + 1e-9));
      shape = Math.max(-1, Math.min(1, (contrast - 0.55) * 0.55));
    }
    roundness += (shape - roundness) * 0.35;
    // Use analyser samples from the portion of the reply reaching the output device.
    const rendered = context.currentTime;
    if (acousticFrames.at(-1)?.time !== rendered) acousticFrames.push({ time: rendered, openness, roundness });
    while (acousticFrames.length > 240 || acousticFrames[1]?.time <= audible) acousticFrames.shift();
    const estimate = acousticFrames[0]?.time <= audible ? acousticFrames[0] : null;
    const mouth = timed ?? estimate;
    setMouth(mouth?.openness ?? 0, mouth?.roundness ?? 0);
    scheduleDraw();
  }

  function sendAudioData(bytes, sampleRate = 24000, sentenceId) {
    const pcm = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const sampleCount = Math.floor(pcm.byteLength / 2);
    if (!sampleCount) return;
    const audio = context.createBuffer(1, sampleCount, sampleRate);
    const channel = audio.getChannelData(0);
    for (let index = 0; index < sampleCount; index++) {
      channel[index] = pcm.getInt16(index * 2, true) / 32768;
    }

    const source = context.createBufferSource();
    source.buffer = audio;
    source.connect(analyser);
    const start = Math.max(context.currentTime + 0.025, nextStart);
    nextStart = start + audio.duration;
    sources.add(source);
    source.onended = () => {
      sources.delete(source);
      source.disconnect();
      notifyIdle();
    };
    source.start(start);
    mouthTimeline.schedule(sentenceId, start, audio.duration);
    scheduleDraw();
  }

  function clearBuffer() {
    // Already-rendered samples can still be in the host's output buffer after Stop.
    interruptedThrough = Math.max(interruptedThrough, Math.min(nextStart, context.currentTime));
    for (const source of sources) source.stop();
    sources.clear();
    mouthTimeline.clear();
    nextStart = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    openness = 0;
    roundness = 0;
    acousticFrames.length = 0;
    resetPortrait();
    notifyIdle();
  }

  function isAudioIdle() {
    return !sources.size && remainingOutput() <= 0;
  }

  function waitUntilIdle() {
    if (isAudioIdle()) return Promise.resolve();
    return new Promise(resolve => {
      idleWaiters.push(resolve);
      notifyIdle();
    });
  }

  function createGuestMix(microphone) {
    const mixer = context.createMediaStreamDestination();
    const host = context.createMediaStreamSource(microphone);
    const hostVolume = context.createGain();
    host.connect(hostVolume).connect(mixer);
    analyser.connect(mixer);
    return {
      stream: mixer.stream,
      setMuted: muted => { hostVolume.gain.value = muted ? 0 : 1; },
      stop() {
        analyser.disconnect(mixer);
        host.disconnect();
        hostVolume.disconnect();
        mixer.stream.getTracks().forEach(track => track.stop());
      },
    };
  }

  return {
    start: () => context.resume(),
    createGuestMix,
    sendAudioData,
    isAudioIdle,
    waitUntilIdle,
    addMouthCues: (sentenceId, cues) => mouthTimeline.add(sentenceId, cues, outputTime()),
    clearBuffer,
    stop() {
      clearBuffer();
      interruptedThrough = 0;
      notifyIdle();
      context.removeEventListener('statechange', playbackStateChanged);
      return context.close();
    },
  };
}
