#!/usr/bin/env bash
# install_leaptalk.sh -- one-command LeapTalk install on top of an existing SoulX-FlashHead box.
# Target: Linux, RTX 4090, /workspace/clone3 with FlashHead venv at /workspace/clone3/fh.
# Usage:  bash install_leaptalk.sh [--dry] [--skip-smoke]
# Env overrides (all optional unless a step says UNVERIFIED):
#   LEAPTALK_COMMIT   git commit to pin (REQUIRED: no verified pin exists; script stops without it)
#   LEAPTALK_AUDIO_PROJ_FILE  default audio_proj_step_10400.pt (from LeapTalk README inf.sh)
#   FH_WEIGHTS        existing SoulX-FlashHead-1_3B dir to reuse (else downloaded into leaptalk/models)
#   FPS               output video fps (REQUIRED for smoke test, unverified)
#   CHUNK_FRAMES      frames per generated chunk (REQUIRED for ms/chunk, unverified)
#   SMOKE_AUDIO       sample wav (else a 1s synthetic tone is made; lips will not mean anything)
#   SMOKE_IMAGE       reference portrait (else repo's assets/photo.jpg)
# Rules: never deletes anything; writes only under /workspace/clone3/leaptalk (plus the log file
# under /workspace/clone3/logs, as requested). Sources: see SOURCES at bottom.
set -uo pipefail

DRY=0; SKIP_SMOKE=0
for a in "$@"; do
  case "$a" in
    --dry) DRY=1 ;;
    --skip-smoke) SKIP_SMOKE=1 ;;
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) echo "unknown arg: $a"; exit 64 ;;
  esac
done

ROOT=/workspace/clone3
LT=$ROOT/leaptalk
LOGDIR=$ROOT/logs
TS=$(date +%Y%m%d-%H%M%S)
LOG=$LOGDIR/install_leaptalk-$TS.log
REPO_URL=https://github.com/zhangrongxiang/LeapTalk
REPO_DIR=$LT/LeapTalk
VENV=$LT/venv
MODELS=$LT/models
COMMIT=${LEAPTALK_COMMIT:-}
AUDIO_PROJ_FILE=${LEAPTALK_AUDIO_PROJ_FILE:-audio_proj_step_10400.pt}
UNVERIFIED_LIST=()

# ---------- logging ----------
if [ "$DRY" -eq 0 ]; then
  mkdir -p "$LOGDIR" "$LT" || { echo "cannot create $LOGDIR / $LT"; exit 1; }
  exec > >(tee -a "$LOG") 2>&1
fi
say()  { echo "[$(date +%H:%M:%S)] $*"; }
unverified() {   # hard stop for real runs; recorded and continued for --dry
  say "UNVERIFIED: $*"
  UNVERIFIED_LIST+=("$*")
  if [ "$DRY" -eq 0 ]; then say "hard stop (log: $LOG)"; exit 3; fi
}
run() {          # run "<description>" cmd...
  local d="$1"; shift
  if [ "$DRY" -eq 1 ]; then say "DRY would: $d :: $*"; return 0; fi
  say "RUN: $d"
  "$@" || { say "FAILED: $d (exit $?)"; exit 4; }
}
safe_path() {    # refuse any write target outside leaptalk dir
  case "$1" in "$LT"|"$LT"/*|"$LOGDIR"/*) ;; *) say "REFUSED write outside $LT: $1"; exit 5 ;; esac
}

say "install_leaptalk start dry=$DRY log=$LOG"

# ---------- 0. preflight (read-only) ----------
step0() {
  say "STEP 0 preflight"
  if [ "$DRY" -eq 1 ]; then
    say "DRY would check: $ROOT exists, $ROOT/fh/bin/python exists, nvidia-smi shows RTX 4090, git, ffmpeg, python3.12, >=30GB free"
    return
  fi
  [ -d "$ROOT" ] || { say "missing $ROOT"; exit 1; }
  [ -x "$ROOT/fh/bin/python" ] || { say "missing FlashHead venv $ROOT/fh"; exit 1; }
  nvidia-smi --query-gpu=name,memory.total --format=csv,noheader | tee -a "$LOG"
  nvidia-smi --query-gpu=name --format=csv,noheader | grep -qi 4090 || unverified "GPU is not an RTX 4090; speed/VRAM untested on this card"
  command -v git >/dev/null    || { say "git missing"; exit 1; }
  command -v ffmpeg >/dev/null || { say "ffmpeg missing"; exit 1; }
  command -v ffprobe >/dev/null|| { say "ffprobe missing"; exit 1; }
  # LeapTalk README says Python 3.12 (conda). Find a 3.12 interpreter; do NOT touch the fh venv.
  PY312=$(command -v python3.12 || true)
  [ -n "$PY312" ] || unverified "no python3.12 on box (README requires 3.12; installing one is not scripted)"
  local free_gb; free_gb=$(df -BG --output=avail "$ROOT" | tail -1 | tr -dc 0-9)
  [ "${free_gb:-0}" -ge 30 ] || unverified "free disk ${free_gb}GB < 30GB (weights size not published; 30GB is a guess)"
}
step0

# ---------- 1. pin check ----------
step1() {
  say "STEP 1 commit pin"
  [ -n "$COMMIT" ] || unverified "no verified commit hash for $REPO_URL (README page showed '13 commits', no hash). Set LEAPTALK_COMMIT=<sha> after reviewing the repo"
}
step1

# ---------- 2. clone repo (idempotent) ----------
step2() {
  say "STEP 2 clone repo"
  safe_path "$REPO_DIR"
  if [ "$DRY" -eq 0 ] && [ -d "$REPO_DIR/.git" ]; then say "repo present, skipping clone"
  else run "clone" git clone "$REPO_URL" "$REPO_DIR"; fi
  # checkout only changes the working tree of OUR clone (nothing of FlashHead is touched)
  [ -n "$COMMIT" ] && run "pin commit" git -C "$REPO_DIR" checkout --detach "$COMMIT"
}
step2

# ---------- 3. separate venv (leaves /workspace/clone3/fh untouched) ----------
step3() {
  say "STEP 3 venv + pinned torch"
  safe_path "$VENV"
  if [ "$DRY" -eq 0 ] && [ -x "$VENV/bin/python" ]; then say "venv present"
  else run "make venv" "${PY312:-python3.12}" -m venv "$VENV"; fi
  # torch pins are from the README (torch 2.7.1 / torchvision 0.22.1 / torchaudio 2.7.1).
  # CUDA wheel index is NOT stated in the README -> default PyPI wheel used; verify CUDA works below.
  if [ "$DRY" -eq 0 ] && "$VENV/bin/python" -c 'import torch;assert torch.__version__.startswith("2.7.1")' 2>/dev/null; then
    say "torch 2.7.1 present"
  else
    run "install torch pins" "$VENV/bin/pip" install torch==2.7.1 torchvision==0.22.1 torchaudio==2.7.1
  fi
  run "install requirements.txt (unpinned inside repo; versions as repo ships)" \
      "$VENV/bin/pip" install -r "$REPO_DIR/requirements.txt"
  run "huggingface_hub cli" "$VENV/bin/pip" install "huggingface_hub[cli]"
  if [ "$DRY" -eq 0 ]; then
    "$VENV/bin/python" -c 'import torch;assert torch.cuda.is_available(), "CUDA not available"; print("cuda ok", torch.version.cuda)' \
      || unverified "torch CUDA not available in new venv (README gives no CUDA wheel index)"
  fi
}
step3

# ---------- 4. weights (README lists exactly these three repos) ----------
hf_get() {  # repo localdir  -- idempotent: hf download resumes/skips complete files, never deletes
  local repo="$1" dest="$2"; safe_path "$dest"
  run "weights $repo" "$VENV/bin/hf" download "$repo" --local-dir "$dest" 2>/dev/null \
   || run "weights $repo (legacy cli)" "$VENV/bin/huggingface-cli" download "$repo" --local-dir "$dest"
}
step4() {
  say "STEP 4 weights"
  mkdir -p "$MODELS" 2>/dev/null
  # 4a FlashHead base: reuse existing if user points to it; else try common spots; else download.
  local fh=${FH_WEIGHTS:-}
  if [ -z "$fh" ] && [ "$DRY" -eq 0 ]; then
    for c in "$ROOT"/models/SoulX-FlashHead-1_3B "$ROOT"/SoulX-FlashHead*/models/SoulX-FlashHead-1_3B "$ROOT"/*/models/SoulX-FlashHead-1_3B; do
      [ -d "$c" ] && { fh=$c; break; }
    done
  fi
  if [ -n "$fh" ] && [ -d "$fh" ]; then
    say "reusing existing FlashHead weights: $fh (symlink; original untouched)"
    [ -e "$MODELS/SoulX-FlashHead-1_3B" ] || run "link FH weights" ln -s "$fh" "$MODELS/SoulX-FlashHead-1_3B"
    # UNVERIFIED that the existing copy is the 1_3B checkpoint LeapTalk expects.
    [ -n "${FH_WEIGHTS_CONFIRMED:-}" ] || unverified "existing FlashHead weights at $fh not confirmed to be Soul-AILab/SoulX-FlashHead-1_3B (set FH_WEIGHTS_CONFIRMED=1 to accept, or unset FH_WEIGHTS and let it download a fresh copy)"
  else
    hf_get Soul-AILab/SoulX-FlashHead-1_3B "$MODELS/SoulX-FlashHead-1_3B"
  fi
  hf_get facebook/wav2vec2-base-960h "$MODELS/wav2vec2-base-960h"
  hf_get z-rx/leaptalk               "$MODELS/leaptalk"
  if [ "$DRY" -eq 0 ]; then
    [ -f "$MODELS/leaptalk/$AUDIO_PROJ_FILE" ] || unverified "expected $AUDIO_PROJ_FILE not in z-rx/leaptalk (HF card lists no file names)"
  fi
}
step4

# ---------- 5. smoke test: 24 frames, ms per chunk ----------
step5() {
  [ "$SKIP_SMOKE" -eq 1 ] && { say "STEP 5 skipped"; return; }
  say "STEP 5 smoke test"
  [ -n "${FPS:-}" ]          || unverified "output FPS not documented; set FPS=<n> (needed to cut audio to 24 frames)"
  [ -n "${CHUNK_FRAMES:-}" ] || unverified "frames per chunk not documented; set CHUNK_FRAMES=<n> (needed for ms per chunk)"
  local out=$LT/smoke; safe_path "$out"
  run "mkdir smoke" mkdir -p "$out"
  local img=${SMOKE_IMAGE:-$REPO_DIR/assets/photo.jpg}
  local aud=${SMOKE_AUDIO:-}
  if [ "$DRY" -eq 1 ]; then
    say "DRY would: cut audio to 24/FPS s, run inf.sh with COND_IMAGE/AUDIO_PATH/LITE=1 NUM_INFERENCE_STEPS=1 COMPILE=off, ffprobe frame count, print ms per chunk = wall_ms / ceil(frames/CHUNK_FRAMES)"
    return
  fi
  local secs; secs=$(awk -v f="$FPS" 'BEGIN{printf "%.4f", 24/f}')
  if [ -z "$aud" ]; then
    aud=$out/tone.wav
    ffmpeg -y -loglevel error -f lavfi -i "sine=frequency=220:duration=$secs" -ar 16000 -ac 1 "$aud" || exit 4
    say "NOTE: no SMOKE_AUDIO given, using synthetic tone (timing only, not lip quality)"
  fi
  local cut=$out/smoke24.wav
  ffmpeg -y -loglevel error -i "$aud" -t "$secs" -ar 16000 -ac 1 "$cut" || exit 4
  # inf.sh writes its output somewhere the README summary did not name -> we find newest mp4 after the run.
  local mark=$out/.mark; touch "$mark"
  local t0 t1; t0=$(date +%s%N)
  ( cd "$REPO_DIR" && \
    env CKPT_DIR="$MODELS/SoulX-FlashHead-1_3B" WAV2VEC_DIR="$MODELS/wav2vec2-base-960h" \
    LORA_DIR="$MODELS/leaptalk" AUDIO_PROJ="$MODELS/leaptalk/$AUDIO_PROJ_FILE" \
    COMPILE=off NUM_INFERENCE_STEPS=1 LITE=1 COND_IMAGE="$img" AUDIO_PATH="$cut" \
    PATH="$VENV/bin:$PATH" bash inf.sh )
  local rc=$?
  t1=$(date +%s%N)
  [ $rc -eq 0 ] || { say "inf.sh failed rc=$rc"; exit 4; }
  local vid; vid=$(find "$REPO_DIR" "$out" -name '*.mp4' -newer "$mark" 2>/dev/null | head -1)
  [ -n "$vid" ] || unverified "inf.sh produced no mp4 findable under $REPO_DIR (output path undocumented)"
  local frames; frames=$(ffprobe -v error -count_frames -select_streams v:0 -show_entries stream=nb_read_frames -of csv=p=0 "$vid")
  local wall_ms=$(( (t1 - t0) / 1000000 ))
  local chunks=$(( (frames + CHUNK_FRAMES - 1) / CHUNK_FRAMES ))
  say "RESULT frames=$frames (want 24) video=$vid"
  say "RESULT wall_ms=$wall_ms (INCLUDES model load; first-run warmup) chunks=$chunks"
  say "RESULT ms_per_chunk_incl_load=$(( wall_ms / chunks ))"
  say "NOTE: true steady-state ms/chunk needs in-process timing; inf.sh timing is not exposed (UNVERIFIED how)"
  [ "$frames" -eq 24 ] || say "WARN: frame count != 24, check FPS/CHUNK_FRAMES assumptions"
}
step5

if [ "${#UNVERIFIED_LIST[@]}" -gt 0 ]; then
  say "DONE with ${#UNVERIFIED_LIST[@]} unverified item(s):"; printf '  UNVERIFIED: %s\n' "${UNVERIFIED_LIST[@]}"
  exit 2
fi
say "DONE ok"

# SOURCES
# https://github.com/zhangrongxiang/LeapTalk (README: py3.12, torch 2.7.1, 3 HF repos, inf.sh, 200 FPS Lite claim, Apache-2.0)
# https://huggingface.co/z-rx/leaptalk (Apache-2.0, safetensors, paper arXiv 2608.00079)
# https://comfy.icu/extension/hiroki-abe-58__ComfyUI-LeapTalk (community wrapper, pins commit+revisions, 5090 timings)
# https://context7.com/zhangrongxiang/leaptalk/llms.txt (install/download commands)
