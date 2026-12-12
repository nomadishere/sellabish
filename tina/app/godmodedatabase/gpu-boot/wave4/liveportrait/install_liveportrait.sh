#!/usr/bin/env bash
# install_liveportrait.sh - LivePortrait as a head-motion driver test (box clone3, RTX 4090).
# Idempotent. Never deletes anything. Installs only under $LP_ROOT. Logs to $LOGDIR.
# Usage: bash install_liveportrait.sh [--dry] [--no-smoke] [--smoke-only]
# Sources: https://github.com/KwaiVGI/LivePortrait  (MIT)  weights: https://huggingface.co/KlingTeam/LivePortrait
set -u
BASE=/workspace/clone3
LP_ROOT=$BASE/liveportrait
REPO=$LP_ROOT/LivePortrait
VENV=$BASE/fh
LOGDIR=$BASE/logs
IMG=$BASE/in/tina_sq_v2.jpg
OUT=$LP_ROOT/smoke_out
REPO_URL=https://github.com/KwaiVGI/LivePortrait.git
DRY=0; SMOKE=1; ONLY_SMOKE=0
for a in "$@"; do case "$a" in
  --dry) DRY=1;; --no-smoke) SMOKE=0;; --smoke-only) ONLY_SMOKE=1;;
  -h|--help) sed -n 2,5p "$0"; exit 0;; *) echo "unknown arg $a"; exit 2;; esac; done

TS=$(date +%Y%m%d-%H%M%S)
LOG=$LOGDIR/install_liveportrait-$TS.log
if [ $DRY -eq 0 ]; then mkdir -p "$LOGDIR" && exec > >(tee -a "$LOG") 2>&1; fi
say(){ echo "[$(date +%H:%M:%S)] $*"; }
run(){ if [ $DRY -eq 1 ]; then echo "DRY> $*"; else say "RUN> $*"; "$@"; fi; }

say "LivePortrait install start (dry=$DRY) log=$LOG"
say "GUARD: install root $LP_ROOT only; no deletes in this script."

# 0. preflight
if [ $DRY -eq 0 ]; then
  [ -x "$VENV/bin/python" ] || { say "FAIL: venv python missing at $VENV/bin/python"; exit 1; }
  command -v git >/dev/null || { say "FAIL: git missing"; exit 1; }
  nvidia-smi --query-gpu=name,memory.free --format=csv,noheader || say "WARN: nvidia-smi failed"
  "$VENV/bin/python" - <<'PY' || say "WARN: torch check failed (UNVERIFIED that fh has CUDA torch)"
import torch;print("torch",torch.__version__,"cuda",torch.version.cuda,"avail",torch.cuda.is_available())
PY
fi
PIP="$VENV/bin/python -m pip"

if [ $ONLY_SMOKE -eq 0 ]; then
# 1. clone (skip if present; never re-clone, never delete)
if [ -d "$REPO/.git" ]; then say "SKIP clone: $REPO exists"; else
  run mkdir -p "$LP_ROOT"; run git clone --depth 1 "$REPO_URL" "$REPO"; fi
[ $DRY -eq 0 ] && [ -d "$REPO/.git" ] && say "repo HEAD: $(git -C "$REPO" rev-parse HEAD)"

# 2. python deps. Does NOT reinstall torch. No -U / no pins, so existing packages in fh are not changed.
# Upstream pins (requirements_base.txt) include numpy==1.26.4, gradio==5.1.0: deliberately NOT applied to avoid
# disturbing the shared venv. UNVERIFIED: whether unpinned latest versions work with this code.
DEPS="pyyaml opencv-python-headless tyro rich tqdm scipy imageio imageio-ffmpeg lmdb ffmpeg-python scikit-image pykalman huggingface_hub onnx"
run $PIP install $DEPS
# optional ONNX runtime GPU for landmark.onnx path (only needed for cropping, not for this smoke test)
say "NOTE: onnxruntime-gpu not installed (not needed for smoke). Upstream pin: onnxruntime-gpu==1.18.0"

# 3. weights: ONLY motion models. Excludes insightface/ and landmark.onnx (non-commercial face detector).
W=$REPO/pretrained_weights
if [ -f "$W/liveportrait/base_models/motion_extractor.pth" ] && [ -f "$W/liveportrait/retargeting_models/stitching_retargeting_module.pth" ]; then
  say "SKIP weights: already present"
else
  run $VENV/bin/python -c "from huggingface_hub import snapshot_download as s; s('KlingTeam/LivePortrait', local_dir='$W', allow_patterns=['liveportrait/base_models/*','liveportrait/retargeting_models/*'])"
fi
fi

# 4. smoke test script (written only if absent or differs; never deleted)
SMOKE_PY=$LP_ROOT/smoke_headturn.py
if [ $DRY -eq 1 ]; then echo "DRY> write $SMOKE_PY ; run it (bypasses insightface: no face detect/crop; image resized to 256x256)"; else
cat > "$SMOKE_PY.new" <<'PY'
# Smoke: animate tina_sq_v2.jpg with a synthetic head-turn (yaw sweep, small pitch/roll) driving the source's own
# implicit keypoints. No driving video, no InsightFace. Prints ms/frame (GPU-synced), saves 3 PNGs.
import sys, time, math, os
sys.path.insert(0, sys.argv[1])
import numpy as np, cv2, torch
from src.config.inference_config import InferenceConfig
from src.live_portrait_wrapper import LivePortraitWrapper
img_path, out_dir = sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)
cfg = InferenceConfig(flag_use_half_precision=True, flag_do_torch_compile=False)
w = LivePortraitWrapper(inference_cfg=cfg)
bgr = cv2.imread(img_path); assert bgr is not None, img_path
rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
h0, ww = rgb.shape[:2]; s = min(h0, ww)           # center square crop, then 256 (UNVERIFIED: face is centered in tina_sq_v2)
rgb = rgb[(h0-s)//2:(h0-s)//2+s, (ww-s)//2:(ww-s)//2+s]
x = w.prepare_source(cv2.resize(rgb, (256, 256), interpolation=cv2.INTER_AREA))
kp = w.get_kp_info(x)
f3d = w.extract_feature_3d(x)
kp_s = w.transform_keypoint(kp)
N = 60
def frame(i, warm=False):
    t = i / (N - 1)
    yaw = 20 * math.sin(2 * math.pi * t); pitch = 6 * math.sin(4 * math.pi * t); roll = 3 * math.sin(2 * math.pi * t)
    d = {k: (v.clone() if torch.is_tensor(v) else v) for k, v in kp.items()}
    d['yaw'] = kp['yaw'] + yaw; d['pitch'] = kp['pitch'] + pitch; d['roll'] = kp['roll'] + roll
    kd = w.transform_keypoint(d)
    out = w.warp_decode(f3d, kp_s, kd)['out']
    return out
for i in range(5): frame(i)                         # warmup
torch.cuda.synchronize(); t0 = time.perf_counter(); outs = []
for i in range(N): outs.append(frame(i))
torch.cuda.synchronize(); dt = (time.perf_counter() - t0) * 1000 / N
print(f"MS_PER_FRAME warp+decode (no paste-back, fp16, eager) = {dt:.2f} ms  ({1000/dt:.1f} fps) over {N} frames")
for name, idx in (("left", N // 4), ("center", 0), ("right", 3 * N // 4)):
    im = w.parse_output(outs[idx])[0]
    p = os.path.join(out_dir, f"headturn_{name}.png"); cv2.imwrite(p, cv2.cvtColor(im, cv2.COLOR_RGB2BGR)); print("saved", p)
PY
if [ ! -f "$SMOKE_PY" ]; then mv "$SMOKE_PY.new" "$SMOKE_PY"
elif cmp -s "$SMOKE_PY.new" "$SMOKE_PY"; then say "smoke script unchanged"; mv "$SMOKE_PY.new" "$SMOKE_PY.same-$TS"
else mv "$SMOKE_PY.new" "$SMOKE_PY.v$TS"; SMOKE_PY=$SMOKE_PY.v$TS; say "existing smoke script kept; new version $SMOKE_PY"; fi
fi

if [ $SMOKE -eq 1 ]; then
  [ $DRY -eq 0 ] && [ ! -f "$IMG" ] && { say "FAIL: $IMG missing"; exit 1; }
  run $VENV/bin/python "$SMOKE_PY" "$REPO" "$IMG" "$OUT"
fi
say "done. Results: $OUT ; log: $LOG"
