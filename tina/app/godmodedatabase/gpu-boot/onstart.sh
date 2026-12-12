#!/bin/bash
# Tina FlashHead box builder for Vast.ai. Paste as the On-start script. Log: /workspace/boot.log
exec >> /workspace/boot.log 2>&1
set -x
R=/workspace/clone3; mkdir -p $R/in $R/live $R/models; cd $R
BASE=https://sellabish.com/tina/app/godmodedatabase/gpu-boot
export DEBIAN_FRONTEND=noninteractive
apt-get update -y; apt-get install -y git ffmpeg libgl1 libglib2.0-0 curl python3-venv python3-pip
curl -fsSL $BASE/server.py -o live/server.py
curl -fsSL $BASE/tina_sq.jpg -o in/tina_sq.jpg
echo "<html></html>" > live/page.html
[ -d SoulX-FlashHead ] || git clone https://github.com/Soul-AILab/SoulX-FlashHead.git
(cd SoulX-FlashHead && git checkout 8ca0f753181ec972eb6eff8455638f0878a74317)
if [ ! -d fh ]; then
  python3 -m venv fh; . fh/bin/activate
  pip install -U pip
  pip install torch==2.7.1 torchvision==0.22.1 --index-url https://download.pytorch.org/whl/cu128
  pip install xformers==0.0.31 diffusers==0.35.2 transformers==4.57.3 accelerate tokenizers tqdm imageio easydict ftfy imageio-ffmpeg scikit-image loguru pyloudnorm decord xfuser==0.4.3 librosa opencv-python-headless mediapipe fastapi uvicorn websockets httpx huggingface_hub
fi
. fh/bin/activate
[ -f models/.done ] || { python - <<'PY'
from huggingface_hub import snapshot_download
snapshot_download('Soul-AILab/SoulX-FlashHead-1_3B', local_dir='/workspace/clone3/models/SoulX-FlashHead-1_3B')
snapshot_download('facebook/wav2vec2-base-960h', local_dir='/workspace/clone3/models/wav2vec2-base-960h')
PY
touch models/.done; }
[ -x /usr/local/bin/cloudflared ] || { curl -fsSL https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared; chmod +x /usr/local/bin/cloudflared; }
export CUDA_VISIBLE_DEVICES=0 TORCHDYNAMO_DISABLE=1
cd $R/live
nohup python -u server.py > server.log 2>&1 &
for i in $(seq 1 120); do curl -s localhost:8000/idle.jpg -o /dev/null && break; sleep 5; done
for i in 1 2 3 4 5 6; do
  pkill -f 'cloudflared tunnel' 2>/dev/null; : > tunnel.log
  nohup cloudflared tunnel --url http://localhost:8000 > tunnel.log 2>&1 &
  sleep 15
  grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' tunnel.log | head -1 | sed 's#https://##' > host.txt
  [ -s host.txt ] && break
  sleep $((i*10))
done
echo "TINA_FACE_READY host=$(cat host.txt)"
