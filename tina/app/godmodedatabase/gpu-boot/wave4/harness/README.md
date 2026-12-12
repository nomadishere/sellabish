# Wave 5 test harness (written offline; nothing here has run yet)

Files: run_all.sh, bench_ws.py, record_session.py. Copy all three to /workspace/clone3/live/ on the box.
Protocol was read from repo gpu-boot/server.py (text cmd pcm_begin / binary int16 16k PCM / pcm_end; reply header <IIII idx,server_ms,nframes,pcm_bytes> + pcm + (<I len + jpeg) per frame; final b'END').

## Order
1. Box on, SSH in. Confirm /workspace/clone3/{fh,models,SoulX-FlashHead,in/tina_sq_v2.jpg} exist. (tina_sq_v2.jpg is in the repo gpu-boot dir; onstart.sh only downloads tina_sq.jpg, so curl v2 into in/ if missing. UNVERIFIED it is on the box.)
2. Put the repo's current server.py at /workspace/clone3/live/server.py (box copy may differ from repo; UNVERIFIED).
3. `bash run_all.sh` -> waits for /idle.jpg 200, prints HOST=xxxx.trycloudflare.com (also host.txt). Exit codes 1-4 mean failure; tail of log is printed.
4. `. ../fh/bin/activate; python bench_ws.py --out out_bench` (burst) then `python bench_ws.py --realtime --secs 10 --out out_bench_rt`. Check out_bench/metrics.json: first_chunk_ms, steady_ms_per_chunk, realtime_factor (<1 = keeps up), dropped_chunks, frames_per_chunk (expect 24). Look at contact_sheet.png.
5. Use a real speech wav (16k mono s16) via --wav for a true mouth-motion test; default audio is synthetic.
6. `python record_session.py --out session.mp4 --realtime --fps <real tgt_fps>` ; watch burned-in timestamps for stalls.
7. Open https://HOST/ in a browser for the live page; note page.html on the box is the stub from onstart.sh unless replaced (UNVERIFIED).
8. Pull results (out_bench*/, session.mp4, session_ts.json) off the box before stopping it. Stop the box.

## Unverified / caveats
- Server runs single-job (E.lock): run bench and record one at a time.
- Server `say` needs ELEVEN_API_KEY on box; harness does not use it. `demo` needs in/tina5a.wav; not used.
- fps default 25, 24 frames/chunk, venv has websockets/cv2/numpy (onstart.sh installs websockets, opencv-headless; numpy via deps) and ffmpeg (apt in onstart.sh): all UNVERIFIED on box.
- cloudflared quick tunnels sometimes need retries; script retries 6x.
