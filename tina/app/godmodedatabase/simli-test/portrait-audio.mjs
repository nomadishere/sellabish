export function createPortraitAudio(setOpenness, resetPortrait) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  const context = new Audio();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.connect(context.destination);

  const samples = new Float32Array(analyser.fftSize);
  const sources = new Set();
  let nextStart = 0;
  let frame = 0;
  let openness = 0;

  function draw() {
    if (!sources.size) {
      frame = 0;
      openness = 0;
      resetPortrait();
      return;
    }
    analyser.getFloatTimeDomainData(samples);
    let meanSquare = 0;
    for (const sample of samples) meanSquare += sample * sample;
    const rms = Math.sqrt(meanSquare / samples.length);
    const target = Math.max(0, Math.min(1, (rms - 0.012) * 7));
    openness += (target - openness) * (target > openness ? 0.65 : 0.42);
    setOpenness(openness);
    frame = requestAnimationFrame(draw);
  }

  function sendAudioData(bytes, sampleRate = 24000) {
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
    };
    source.start(start);
    if (!frame) frame = requestAnimationFrame(draw);
  }

  function clearBuffer() {
    for (const source of sources) source.stop();
    sources.clear();
    nextStart = 0;
    cancelAnimationFrame(frame);
    frame = 0;
    openness = 0;
    resetPortrait();
  }

  return {
    start: () => context.resume(),
    sendAudioData,
    clearBuffer,
    stop() {
      clearBuffer();
      return context.close();
    },
  };
}
