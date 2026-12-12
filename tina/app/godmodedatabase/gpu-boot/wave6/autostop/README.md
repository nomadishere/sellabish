# idle_watch.sh
Runs ON the Vast box. Watches mtime of /workspace/clone3/live/server.log and established
TCP connections on :8000 (`ss -tn`; if ss is missing, only the log is used). If neither shows
activity for IDLE_MIN minutes (default 10) it writes `/workspace/clone3/live/STOP_ME.flag`
(contents: idle minutes, timestamp, conns) and logs a line to `idle_watch.log`.
It does NOT stop or destroy the instance (no API key on the box). The page/agent must read
the flag (e.g. via ssh/exec cat) and stop the instance itself. Flag is cleared if activity resumes.

Run: `nohup IDLE_MIN=10 bash idle_watch.sh >/dev/null 2>&1 &`
Env: IDLE_MIN, LOG, FLAG_DIR, PORT, POLL (seconds, default 30).
Caveat: an idle websocket that stays open counts as active; a quiet-but-connected page
will keep the box alive. UNVERIFIED on a real Vast box.
