// Own GPU face (Clone 3): SoulX-FlashHead 1.3B Lite on a rented GPU, Tina's real face.
// The God Brain reply audio (16 kHz PCM, already resampled by the room) goes up the WebSocket;
// the box returns 0.96 s chunks of {PCM, 24 JPEG frames at 25 fps}. This module plays them in sync.
// It is a face target like the portrait and Simli ones: { type, sendAudioData, clearBuffer, stop, waitUntilIdle }.
const FPS = 25;
const IDLE_END_MS = 700; // no new reply audio for this long = the reply is over

export function ownGpuUrl(search) {
  const raw = new URLSearchParams(search).get('own');
  if (!raw) return null;
  try {
    const url = new URL(raw.includes('://') ? raw : 'https://' + raw);
    if (url.protocol !== 'https:' || !/\.trycloudflare\.com$|\.sellabish\.com$/.test(url.hostname)) return null;
    url.protocol = 'wss:';
    url.pathname = '/ws';
    return url.toString();
  } catch { return null; }
}

export async function openOwnGpu({ url, stage, log = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.width = 512; canvas.height = 512;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Tina’s face, Own GPU FlashHead');
  canvas.style.cssText = 'display:block;width:auto;height:auto;max-width:100%;max-height:min(52svh,420px);aspect-ratio:1/1;object-fit:contain;border-radius:12px';
  const ctx = canvas.getContext('2d');
  const idle = new Image();
  idle.src = url.replace(/^wss:/, 'https:').replace(/\/ws$/, '/idle.jpg');
  idle.onload = () => ctx.drawImage(idle, 0, 0, 512, 512);
  stage.append(canvas);

  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Own GPU face did not answer. Is the box up?')), 15000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('Own GPU face connection failed.')); };
  });

  const ac = new AudioContext();
  await ac.resume().catch(() => {});
  let frames = [];
  let sources = [];
  let nextT = 0;
  let first = true;
  let began = 0;
  let streaming = false; // audio is flowing up to the box
  let serverDone = true; // the box has sent END for the current reply
  let endTimer;
  let closed = false;

  ws.onmessage = async event => {
    if (typeof event.data === 'string') return;
    if (event.data.byteLength === 3) { serverDone = true; return; }
    const view = new DataView(event.data);
    const index = view.getUint32(0, true);
    const count = view.getUint32(8, true);
    const audioLength = view.getUint32(12, true);
    let offset = 16;
    const pcm = new Int16Array(event.data.slice(offset, offset + audioLength));
    offset += audioLength;
    const pending = [];
    for (let i = 0; i < count; i++) {
      const length = view.getUint32(offset, true); offset += 4;
      pending.push(createImageBitmap(new Blob([event.data.slice(offset, offset + length)], { type: 'image/jpeg' })));
      offset += length;
    }
    if (first || nextT < ac.currentTime + 0.02) { nextT = ac.currentTime + 0.12; first = false; }
    const buffer = ac.createBuffer(1, pcm.length, 16000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    const source = ac.createBufferSource();
    source.buffer = buffer;
    source.connect(ac.destination);
    source.start(nextT);
    sources.push(source);
    source.onended = () => { sources = sources.filter(item => item !== source); };
    const startAt = nextT;
    nextT += pcm.length / 16000;
    const bitmaps = await Promise.all(pending);
    bitmaps.forEach((bitmap, i) => frames.push({ t: startAt + i / FPS, bitmap }));
    if (index === 0 && began) log(`Own GPU face: first video chunk ${Math.round(performance.now() - began)} ms after reply audio started.`);
  };

  let raf;
  const draw = () => {
    if (closed) return;
    while (frames.length > 1 && frames[1].t <= ac.currentTime) frames.shift().bitmap.close?.();
    if (frames.length && frames[0].t <= ac.currentTime) ctx.drawImage(frames[0].bitmap, 0, 0, 512, 512);
    raf = requestAnimationFrame(draw);
  };
  draw();

  const endStream = () => {
    clearTimeout(endTimer);
    if (!streaming) return;
    streaming = false;
    try { ws.send(JSON.stringify({ cmd: 'pcm_end' })); } catch {}
  };

  const connection = {
    type: 'own',
    // bytes: 16 kHz mono int16 little-endian, as the room already prepares for Simli.
    sendAudioData(bytes) {
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      if (!streaming) {
        streaming = true; serverDone = false; first = true; began = performance.now();
        ws.send(JSON.stringify({ cmd: 'pcm_begin' }));
      }
      ws.send(bytes);
      clearTimeout(endTimer);
      endTimer = setTimeout(endStream, IDLE_END_MS);
    },
    addMouthCues() {},
    clearBuffer() {
      endStream();
      for (const source of sources) { try { source.stop(); } catch {} }
      sources = []; frames = []; nextT = 0; first = true;
    },
    async waitUntilIdle() {
      while (!closed && (streaming || !serverDone || frames.length > 1 || ac.currentTime < nextT)) {
        await new Promise(resolve => setTimeout(resolve, 150));
      }
    },
    async stop() {
      closed = true;
      cancelAnimationFrame(raf);
      clearTimeout(endTimer);
      try { ws.close(); } catch {}
      try { await ac.close(); } catch {}
      canvas.remove();
    },
  };
  ws.onclose = () => { closed = true; };
  log('Own GPU face connected (FlashHead 1.3B Lite).');
  return connection;
}
