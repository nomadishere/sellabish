#!/usr/bin/env bash
# install_restore.sh - restore stack for 4090 box. Idempotent, never deletes.
# Usage: install_restore.sh [--dry] [--with-alternates] [--with-codeformer-NO]
# Installs ONLY under /workspace/clone3/restore (venv /workspace/clone3/fh is used, packages added to it).
set -euo pipefail

ROOT=/workspace/clone3
VENV=$ROOT/fh
RESTORE=$ROOT/restore
LOGS=$ROOT/logs
W=$RESTORE/weights
DRY=0; ALT=0
for a in "$@"; do
  case "$a" in
    --dry) DRY=1;;
    --with-alternates) ALT=1;;
    -h|--help) sed -n 2,4p "$0"; exit 0;;
    *) echo "unknown arg $a" >&2; exit 2;;
  esac
done

# URLs (license check done from public pages; see report)
URL_RESRGAN=https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth   # BSD-3-Clause
URL_GFPGAN=https://github.com/TencentARC/GFPGAN/releases/download/v1.3.0/GFPGANv1.4.pth                    # Apache-2.0 code; URL UNVERIFIED
# RestoreFormer++ weights: README points to a SharePoint folder (manual download) - UNVERIFIED direct URL
# CodeFormer: S-Lab License 1.0, NON-COMMERCIAL. Deliberately NOT installed by this script.

TS=$(date +%Y%m%d-%H%M%S)
LOG=$LOGS/install_restore-$TS.log
run() {  # run or print
  if [ "$DRY" = 1 ]; then echo "[dry] $*"; else echo "+ $*"; "$@"; fi
}
if [ "$DRY" = 1 ]; then echo "[dry] would log to $LOG"; else mkdir -p "$LOGS"; exec > >(tee -a "$LOG") 2>&1; fi
echo "== install_restore $TS dry=$DRY alternates=$ALT"

[ "$DRY" = 1 ] || [ -x "$VENV/bin/python" ] || { echo "ERROR: venv $VENV missing (python not found)"; exit 1; }
PY=$VENV/bin/python; PIP="$VENV/bin/python -m pip"

run mkdir -p "$RESTORE" "$W" "$RESTORE/trt_cache" "$RESTORE/out"

# python deps (pip is idempotent; skips satisfied packages)
PKGS="numpy pillow opencv-python-headless onnx onnxruntime-gpu"
echo "-- python packages: $PKGS (torch must already be in venv for ONNX export; TensorRT libs: UNVERIFIED present)"
run $PIP install --quiet $PKGS

fetch() { # url dest
  local url=$1 dest=$2
  if [ -s "$dest" ]; then echo "have $dest (kept)"; return 0; fi
  run curl -fL --retry 3 -C - -o "$dest.part" "$url"
  [ "$DRY" = 1 ] || mv "$dest.part" "$dest"
}
fetch "$URL_RESRGAN" "$W/realesr-general-x4v3.pth"

# export script (written only if absent)
EXP=$RESTORE/export_onnx.py
if [ -e "$EXP" ]; then echo "have $EXP (kept)"; elif [ "$DRY" = 1 ]; then echo "[dry] would write $EXP"; else
cat > "$EXP" <<'PYEOF'
# Export realesr-general-x4v3 (SRVGGNetCompact) to ONNX, dynamic H/W, opset 17.
import sys, torch, torch.nn as nn, torch.nn.functional as F
class SRVGGNetCompact(nn.Module):
    def __init__(s, num_in_ch=3, num_out_ch=3, num_feat=64, num_conv=32, upscale=4):
        super().__init__(); s.upscale = upscale
        s.body = nn.ModuleList([nn.Conv2d(num_in_ch, num_feat, 3, 1, 1), nn.PReLU(num_parameters=num_feat)])
        for _ in range(num_conv):
            s.body.append(nn.Conv2d(num_feat, num_feat, 3, 1, 1)); s.body.append(nn.PReLU(num_parameters=num_feat))
        s.body.append(nn.Conv2d(num_feat, num_out_ch * upscale * upscale, 3, 1, 1))
        s.upsampler = nn.PixelShuffle(upscale)
    def forward(s, x):
        o = x
        for l in s.body: o = l(o)
        return s.upsampler(o) + F.interpolate(x, scale_factor=s.upscale, mode='nearest')
pth, out = sys.argv[1], sys.argv[2]
m = SRVGGNetCompact(); sd = torch.load(pth, map_location='cpu'); sd = sd.get('params', sd)
m.load_state_dict(sd, strict=True); m.eval()
x = torch.rand(1, 3, 128, 128)
torch.onnx.export(m, x, out, opset_version=17, input_names=['input'], output_names=['output'],
                  dynamic_axes={'input': {2: 'h', 3: 'w'}, 'output': {2: 'H', 3: 'W'}})
print('wrote', out)
PYEOF
fi
ONNX=$W/realesr-general-x4v3.onnx
if [ -s "$ONNX" ]; then echo "have $ONNX (kept)"; else run "$PY" "$EXP" "$W/realesr-general-x4v3.pth" "$ONNX"; fi

if [ "$ALT" = 1 ]; then
  echo "-- alternates (commercial-safe code licenses; see report for caveats)"
  fetch "$URL_GFPGAN" "$W/GFPGANv1.4.pth"
  run $PIP install --quiet gfpgan   # UNVERIFIED: basicsr/torchvision compat may need pins
  echo "RestoreFormer++: download weights manually from the SharePoint link in the repo README into $W (UNVERIFIED direct URL)."
fi
echo "== done. Test: $PY $RESTORE/restore_test.py face.png --dry   (copy restore_test.py to $RESTORE first)"
