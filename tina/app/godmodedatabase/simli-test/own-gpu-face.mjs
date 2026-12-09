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
  const wrap = document.createElement('div');
  wrap.className = 'own-face-wrap';
  wrap.style.cssText = 'position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;width:100%';
  const bar = document.createElement('div');
  bar.style.cssText = 'position:absolute;left:8px;right:8px;bottom:8px;display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:999px;background:rgba(10,6,14,.62);backdrop-filter:blur(6px);z-index:2';
  const vol = document.createElement('input');
  vol.type = 'range'; vol.min = '0'; vol.max = '1'; vol.step = '0.01';
  let savedVol = 1;
  try { const v = parseFloat(localStorage.getItem('tinaFaceVolume')); if (v >= 0 && v <= 1) savedVol = v; } catch {}
  vol.value = String(savedVol);
  vol.setAttribute('aria-label', 'Tina volume');
  vol.style.cssText = 'flex:1;min-width:0;accent-color:#ffb3d9';
  const speaker = document.createElement('span');
  speaker.textContent = '🔊'; speaker.setAttribute('aria-hidden', 'true');
  const full = document.createElement('button');
  full.type = 'button'; full.textContent = '⛶'; full.setAttribute('aria-label', 'Full screen');
  full.style.cssText = 'border:0;border-radius:8px;padding:4px 10px;font-size:18px;cursor:pointer;background:#ffb3d9;color:#1a0f1e';
  bar.append(speaker, vol, full);
  wrap.append(canvas, bar);
  stage.append(wrap);
  const style = document.createElement('style');
  style.textContent = '.own-face-wrap.own-full{position:fixed!important;inset:0;width:100vw!important;height:100dvh;background:#000;z-index:9999}.own-face-wrap.own-full canvas{max-width:100vw!important;max-height:100dvh!important;width:min(100vw,100dvh)!important;height:min(100vw,100dvh)!important;border-radius:0!important}.own-face-wrap.own-full div{bottom:max(14px,env(safe-area-inset-bottom))!important}';
  document.head.append(style);
  const setFull = on => {
    wrap.classList.toggle('own-full', on);
    full.textContent = on ? '✕' : '⛶';
    full.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    if (on) { try { wrap.requestFullscreen?.().catch(() => {}); } catch {} }
    else if (document.fullscreenElement) { try { document.exitFullscreen().catch(() => {}); } catch {} }
  };
  full.addEventListener('click', () => setFull(!wrap.classList.contains('own-full')));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && wrap.classList.contains('own-full')) setFull(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && wrap.classList.contains('own-full')) setFull(false); });

  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Own GPU face did not answer. Is the box up?')), 15000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('Own GPU face connection failed.')); };
  });

  const ac = new AudioContext();
  await ac.resume().catch(() => {});
  const gain = ac.createGain();
  gain.gain.value = savedVol;
  gain.connect(ac.destination);
  vol.addEventListener('input', () => {
    gain.gain.value = Number(vol.value);
    speaker.textContent = Number(vol.value) === 0 ? '🔇' : '🔊';
    try { localStorage.setItem('tinaFaceVolume', vol.value); } catch {}
  });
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
    source.connect(gain);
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
      wrap.remove();
      style.remove();
    },
  };
  ws.onclose = () => { closed = true; };
  log('Own GPU face connected (FlashHead 1.3B Lite).');
  return connection;
}
