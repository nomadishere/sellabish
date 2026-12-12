#!/usr/bin/env python3
"""Wave 5 recorder. Run ON the box in the fh venv:  python record_session.py --out session.mp4 [--wav f.wav] [--fps 25]
Same protocol as bench_ws.py. Writes mp4 (h264 + received audio) with server-ms timestamp burned in, plus session_ts.json.
--fps 25 is UNVERIFIED (server tgt_fps comes from flash_head get_infer_params); set it to the real value after reading server.log/bench.
"""
import argparse, asyncio, json, os, subprocess, sys, tempfile, time, wave
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from bench_ws import load_pcm, parse

async def main(a):
    import websockets, cv2
    pcm = load_pcm(a.wav, a.secs); frames = []; ts = []; audio = bytearray()
    async with websockets.connect(a.url, max_size=None) as ws:
        await ws.send(json.dumps({"cmd": "pcm_begin"})); t0 = time.time()
        async def sender():
            for i in range(0, len(pcm), 1600):
                await ws.send(pcm[i:i + 1600].tobytes())
                if a.realtime: await asyncio.sleep(0.1)
            await ws.send(json.dumps({"cmd": "pcm_end"}))
        st = asyncio.create_task(sender())
        while True:
            m = await asyncio.wait_for(ws.recv(), timeout=a.timeout)
            if isinstance(m, str): continue
            if m == b'END': break
            idx, sms, nf, npcm, fr = parse(m)
            audio += m[16:16 + npcm]
            for j, f in enumerate(fr):
                frames.append(f); ts.append(dict(frame=len(frames) - 1, chunk=idx, server_ms=sms, client_ms=(time.time() - t0) * 1000))
        await st
    if not frames: sys.exit("no frames received")
    tmp = tempfile.mkdtemp(prefix='rec_'); wavp = os.path.join(tmp, 'a.wav')
    with wave.open(wavp, 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(bytes(audio))
    first = cv2.imdecode(np.frombuffer(frames[0], np.uint8), cv2.IMREAD_COLOR); h, wd = first.shape[:2]
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{wd}x{h}', '-r', str(a.fps), '-i', '-',
           '-i', wavp, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', a.out]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f, t in zip(frames, ts):
        img = cv2.imdecode(np.frombuffer(f, np.uint8), cv2.IMREAD_COLOR)
        cv2.putText(img, f"f{t['frame']} c{t['chunk']} srv{t['server_ms']}ms cli{int(t['client_ms'])}ms", (6, h - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1)
        p.stdin.write(img.tobytes())
    p.stdin.close(); rc = p.wait()
    json.dump(dict(fps_assumed=a.fps, frames=ts, audio_s=len(audio) / 32000.0), open(os.path.splitext(a.out)[0] + '_ts.json', 'w'), indent=1)
    print(f"wrote {a.out} ffmpeg_rc={rc} frames={len(frames)} video_s={len(frames)/a.fps:.2f} audio_s={len(audio)/32000.0:.2f}")

if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('--url', default='ws://localhost:8000/ws'); p.add_argument('--wav'); p.add_argument('--secs', type=float, default=6)
    p.add_argument('--out', default='session.mp4'); p.add_argument('--fps', type=int, default=25); p.add_argument('--realtime', action='store_true'); p.add_argument('--timeout', type=float, default=60)
    asyncio.run(main(p.parse_args()))
