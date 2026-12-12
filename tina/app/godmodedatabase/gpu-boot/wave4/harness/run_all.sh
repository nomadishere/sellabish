#!/bin/bash
# Wave 5: start FlashHead server + cloudflared tunnel on the box, wait for /idle.jpg, print HOST=.
# Pattern from gpu-boot/onstart.sh. Paths/venv/img name: UNVERIFIED on the live box until first run.
R=${R:-/workspace/clone3}
IMG=${TINA_IMG:-../in/tina_sq_v2.jpg}   # relative to $R/live (server.py chdir's to SoulX-FlashHead; repo server.py reads TINA_IMG as given)
cd "$R/live" || { echo "FAIL no $R/live"; exit 1; }
. ../fh/bin/activate || { echo "FAIL no venv ../fh"; exit 1; }
export TINA_IMG="$IMG" CUDA_VISIBLE_DEVICES=0 TORCHDYNAMO_DISABLE=1
# NOTE: repo server.py resolves TINA_IMG after os.chdir(SoulX-FlashHead); '../in/x.jpg' resolves to $R/in/x.jpg. Same one-liner as before.
[ -f "$R/in/$(basename "$IMG")" ] || echo "WARN $R/in/$(basename "$IMG") missing (server will fail)"
pkill -f 'python -u server.py' 2>/dev/null; pkill -f 'cloudflared tunnel' 2>/dev/null; sleep 2
nohup python -u server.py > server.log 2>&1 &
echo "server pid $!"
ok=0
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w '%{http_code}' localhost:8000/idle.jpg)
  [ "$code" = 200 ] && { ok=1; break; }
  kill -0 $! 2>/dev/null || { echo "FAIL server died, tail:"; tail -n 30 server.log; exit 2; }
  sleep 5
done
[ $ok = 1 ] || { echo "FAIL idle.jpg never 200 (10 min)"; tail -n 30 server.log; exit 3; }
echo "idle.jpg 200"
H=""
for i in 1 2 3 4 5 6; do
  pkill -f 'cloudflared tunnel' 2>/dev/null; : > tunnel.log
  nohup cloudflared tunnel --url http://localhost:8000 > tunnel.log 2>&1 &
  sleep 15
  H=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' tunnel.log | head -1 | sed 's#https://##')
  [ -n "$H" ] && break
  sleep $((i*10))
done
[ -n "$H" ] || { echo "FAIL no tunnel host"; tail -n 20 tunnel.log; exit 4; }
echo "$H" > host.txt
echo "HOST=$H"
