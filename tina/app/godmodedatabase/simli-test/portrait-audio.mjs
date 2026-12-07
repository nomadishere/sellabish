import { createMouthTimeline } from './mouth-timeline.mjs?v=portrait4';

function meanBandPower(spectrum, binWidth, low, high) {
  const first = Math.ceil(low / binWidth);
  const end = Math.min(Math.ceil(high / binWidth), spectrum.length);
  let power = 0;
  for (let i = first; i < end; i++) power += 10 ** (spectrum[i] / 10);
  return power / Math.max(1, end - first);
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
  const mouthTimeline = createMouthTimeline();
  let nextStart = 0;
  let frame = 0;
  let openness = 0;
  let roundness = 0;

  function notifyIdle() {
    if (!sources.size) idleWaiters.splice(0).forEach(resolve => resolve());
  }

  function draw() {
    const timed = mouthTimeline.at(context.currentTime);
    if (!sources.size) {
      frame = 0;
      openness = 0;
      roundness = 0;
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
    setMouth(timed?.openness ?? openness, timed?.roundness ?? roundness);
    frame = requestAnimationFrame(draw);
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
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function clearBuffer() {
    for (const source of sources) source.stop();
    sources.clear();
    notifyIdle();
    mouthTimeline.clear();
    nextStart = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    openness = 0;
    roundness = 0;
    resetPortrait();
  }

  return {
    start: () => context.resume(),
    sendAudioData,
    waitUntilIdle: () => sources.size ? new Promise(resolve => idleWaiters.push(resolve)) : Promise.resolve(),
    addMouthCues: (sentenceId, cues) => mouthTimeline.add(sentenceId, cues, context.currentTime),
    clearBuffer,
    stop() {
      clearBuffer();
      return context.close();
    },
  };
}
