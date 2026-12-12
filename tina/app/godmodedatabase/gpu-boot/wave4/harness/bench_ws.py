#!/usr/bin/env python3
"""Wave 5 bench. Run ON the box inside the fh venv:  python bench_ws.py [--wav f.wav] [--secs 6] [--out out_bench]
Protocol (read from gpu-boot/server.py): text {"cmd":"pcm_begin"}, binary int16 LE 16kHz mono PCM, text {"cmd":"pcm_end"}.
Server replies binary: <IIII idx, server_ms_since_job_start, nframes, pcm_bytes> + int16 pcm + nframes*(<I len + jpeg); final b'END'.
"""
import argparse, asyncio, json, os, struct, sys, time, wave
import numpy as np

def load_pcm(path, secs):
    if path:
        with wave.open(path) as w:
            assert w.getframerate() == 16000 and w.getnchannels() == 1 and w.getsampwidth() == 2, "need 16k mono s16 wav"
            return np.frombuffer(w.readframes(w.getnframes()), dtype='<i2')
    t = np.arange(int(16000 * secs)) / 16000.0   # synthetic speech-like: syllable-gated harmonics (NOT real speech; mouth motion UNVERIFIED)
    env = (np.sin(2 * np.pi * 3.5 * t) > -0.2) * (0.5 + 0.5 * np.sin(2 * np.pi * 0.7 * t))
    f0 = 120 + 25 * np.sin(2 * np.pi * 0.5 * t)
    ph = 2 * np.pi * np.cumsum(f0) / 16000
    x = sum(np.sin(k * ph) / k for k in range(1, 8)) * env * 0.25
    return (x * 32767).astype('<i2')

def parse(msg):
    idx, sms, nf, npcm = struct.unpack_from('<IIII', msg, 0)
    off = 16 + npcm; frames = []
    for _ in range(nf):
        (n,) = struct.unpack_from('<I', msg, off); off += 4
        frames.append(msg[off:off + n]); off += n
    return idx, sms, nf, npcm, frames

async def main(a):
    import websockets, cv2
    os.makedirs(a.out, exist_ok=True)
    pcm = load_pcm(a.wav, a.secs)
    arrivals = []; allframes = []; t_send0 = None
    async with websockets.connect(a.url, max_size=None) as ws:
        t_conn = time.time()
        await ws.send(json.dumps({"cmd": "pcm_begin"}))
        t_send0 = time.time()
        step = 16000 // 10 * 2 // 2  # 1600 samples = 100 ms
        async def sender():
            for i in range(0, len(pcm), step):
                await ws.send(pcm[i:i + step].tobytes())
                if a.realtime: await asyncio.sleep(0.1)
            await ws.send(json.dumps({"cmd": "pcm_end"}))
        st = asyncio.create_task(sender())
        while True:
            try: m = await asyncio.wait_for(ws.recv(), timeout=a.timeout)
            except asyncio.TimeoutError: print("TIMEOUT waiting for server"); break
            if isinstance(m, str): print("text msg:", m); continue
            if m == b'END': break
            now = time.time()
            idx, sms, nf, npcm, fr = parse(m)
            arrivals.append(dict(idx=idx, client_ms=(now - t_send0) * 1000, server_ms=sms, nframes=nf, pcm_samples=npcm // 2))
            allframes.extend(fr)
        await st
    n = len(arrivals)
    gaps = [arrivals[i]['client_ms'] - arrivals[i - 1]['client_ms'] for i in range(1, n)]
    idxs = [r['idx'] for r in arrivals]
    dropped = (max(idxs) + 1 - len(set(idxs))) if idxs else 0
    out_of_order = sum(1 for i in range(1, n) if idxs[i] < idxs[i - 1])
    nf0 = arrivals[0]['nframes'] if n else 0
    chunk_audio_ms = (arrivals[0]['pcm_samples'] / 16.0) if n else 0
    steady = gaps[1:] if len(gaps) > 1 else gaps
    m = dict(chunks=n, frames=len(allframes), frames_per_chunk=nf0, chunk_audio_ms=chunk_audio_ms,
             first_chunk_ms_client=arrivals[0]['client_ms'] if n else None,
             first_chunk_ms_server=arrivals[0]['server_ms'] if n else None,
             steady_ms_per_chunk_mean=float(np.mean(steady)) if steady else None,
             steady_ms_per_chunk_p95=float(np.percentile(steady, 95)) if steady else None,
             steady_ms_per_frame=(float(np.mean(steady)) / nf0) if steady and nf0 else None,
             realtime_factor=(float(np.mean(steady)) / chunk_audio_ms) if steady and chunk_audio_ms else None,  # <1.0 = faster than realtime
             dropped_chunks=dropped, out_of_order=out_of_order, audio_sent_s=len(pcm) / 16000.0, realtime_send=a.realtime,
             wav=a.wav or 'synthetic', per_chunk=arrivals,
             notes="frames_per_chunk read from server header (24 expected, UNVERIFIED); dropped = gaps in idx sequence; sending bursts unless --realtime")
    json.dump(m, open(os.path.join(a.out, 'metrics.json'), 'w'), indent=1)
    # 30 PNGs (evenly spaced) + contact sheet
    pick = np.linspace(0, len(allframes) - 1, min(30, len(allframes))).astype(int) if allframes else []
    thumbs = []
    for k, i in enumerate(pick):
        img = cv2.imdecode(np.frombuffer(allframes[i], np.uint8), cv2.IMREAD_COLOR)
        cv2.imwrite(os.path.join(a.out, f'frame_{k:02d}_f{i:04d}.png'), img)
        t = cv2.resize(img, (170, 170)); cv2.putText(t, str(i), (4, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 1); thumbs.append(t)
    if thumbs:
        cols = 6; rows = (len(thumbs) + cols - 1) // cols
        sheet = np.zeros((rows * 170, cols * 170, 3), np.uint8)
        for k, t in enumerate(thumbs): sheet[(k // cols) * 170:(k // cols + 1) * 170, (k % cols) * 170:(k % cols + 1) * 170] = t
        cv2.imwrite(os.path.join(a.out, 'contact_sheet.png'), sheet)
    print(json.dumps({k: v for k, v in m.items() if k != 'per_chunk'}, indent=1))

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--url', default='ws://localhost:8000/ws'); p.add_argument('--wav'); p.add_argument('--secs', type=float, default=6)
    p.add_argument('--out', default='out_bench'); p.add_argument('--realtime', action='store_true'); p.add_argument('--timeout', type=float, default=60)
    asyncio.run(main(p.parse_args()))
