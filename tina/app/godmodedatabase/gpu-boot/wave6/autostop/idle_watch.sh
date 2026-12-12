#!/usr/bin/env bash
# idle_watch.sh - run ON the Vast box. Writes STOP_ME.flag after N idle minutes.
# It NEVER stops/destroys the instance (no API key here). The page/agent reads the flag.
# Env: IDLE_MIN (default 10), LOG (server.log), FLAG_DIR, PORT (8000), POLL (30s), DRY_RUN
IDLE_MIN="${IDLE_MIN:-10}"
LOG="${LOG:-/workspace/clone3/live/server.log}"
FLAG_DIR="${FLAG_DIR:-/workspace/clone3/live}"
PORT="${PORT:-8000}"
POLL="${POLL:-30}"
FLAG="$FLAG_DIR/STOP_ME.flag"
WATCHLOG="$FLAG_DIR/idle_watch.log"
mkdir -p "$FLAG_DIR"
say() { echo "$(date -u +%FT%TZ) idle_watch: $*" | tee -a "$WATCHLOG"; }

conns() {  # established connections on :PORT; prints -1 if ss unavailable
  command -v ss >/dev/null 2>&1 || { echo -1; return; }
  ss -tn state established "( sport = :$PORT )" 2>/dev/null | tail -n +2 | grep -c .
}
mtime() { stat -c %Y "$LOG" 2>/dev/null || echo 0; }

rm -f "$FLAG"
last_active=$(date +%s)
last_m=$(mtime)
say "started IDLE_MIN=$IDLE_MIN log=$LOG port=$PORT"
while true; do
  now=$(date +%s); m=$(mtime); c=$(conns)
  if [ "$m" != "$last_m" ] || [ "$c" -gt 0 ]; then
    last_active=$now; last_m=$m
    [ -e "$FLAG" ] && { rm -f "$FLAG"; say "activity resumed (conns=$c); flag cleared"; }
  fi
  idle=$(( (now - last_active) / 60 ))
  if [ "$idle" -ge "$IDLE_MIN" ] && [ ! -e "$FLAG" ]; then
    echo "idle_minutes=$idle at=$(date -u +%FT%TZ) conns=$c" > "$FLAG"
    say "IDLE ${idle}m >= ${IDLE_MIN}m; wrote $FLAG (instance NOT stopped by this script)"
  fi
  [ -n "$ONCE" ] && break
  sleep "$POLL"
done
