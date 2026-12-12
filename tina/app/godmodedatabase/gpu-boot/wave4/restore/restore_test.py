#!/usr/bin/env python3
"""restore_test.py - 512x512 face restore, 55% blend, plate HF transfer, ~1% grain, timing, side-by-side.
Backends: trt (ORT TensorRT EP fp16, falls back to CUDA EP), cuda, cpu, identity (bicubic stand-in, for logic tests only).
ASSUMPTION: 'plate' = the original input frame (override with --plate). HF = image minus gaussian blur."""
import argparse, os, sys, time, datetime
import numpy as np, cv2

ROOT = "/workspace/clone3"; RESTORE = f"{ROOT}/restore"; LOGS = f"{ROOT}/logs"

def log(msg, fh):
    line = f"{datetime.datetime.now().isoformat(timespec='seconds')} {msg}"
    print(line)
    if fh: fh.write(line + "\n"); fh.flush()

def make_runner(a, fh):
    if a.backend == "identity":
        return lambda img: cv2.resize(cv2.resize(img, (img.shape[1]*4, img.shape[0]*4), interpolation=cv2.INTER_CUBIC),
                                      (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA)
    if a.model == "gfpgan":
        from gfpgan import GFPGANer  # UNVERIFIED on box
        g = GFPGANer(model_path=f"{RESTORE}/weights/GFPGANv1.4.pth", upscale=1, arch="clean", channel_multiplier=2, bg_upsampler=None)
        return lambda img: g.enhance(img, has_aligned=True, only_center_face=False, paste_back=False)[1][0]
    import onnxruntime as ort
    onnx = a.onnx or f"{RESTORE}/weights/realesr-general-x4v3.onnx"
    prov = {"trt": [("TensorrtExecutionProvider", {"trt_fp16_enable": True, "trt_engine_cache_enable": True,
                     "trt_engine_cache_path": f"{RESTORE}/trt_cache"}), "CUDAExecutionProvider", "CPUExecutionProvider"],
            "cuda": ["CUDAExecutionProvider", "CPUExecutionProvider"], "cpu": ["CPUExecutionProvider"]}[a.backend]
    s = ort.InferenceSession(onnx, providers=prov)
    log(f"ort providers in use: {s.get_providers()}", fh)
    def run(img):  # img BGR uint8 512x512
        if a.mode == "lowres":
            small = cv2.resize(img, (128, 128), interpolation=cv2.INTER_AREA)
        else:
            small = img
        x = small[:, :, ::-1].astype(np.float32).transpose(2, 0, 1)[None] / 255.0
        y = s.run(None, {"input": x})[0][0].transpose(1, 2, 0)[:, :, ::-1]
        y = (np.clip(y, 0, 1) * 255.0 + 0.5).astype(np.uint8)
        return cv2.resize(y, (img.shape[1], img.shape[0]), interpolation=cv2.INTER_AREA)
    return run

def hf_transfer(base, plate, sigma, amt):
    b = base.astype(np.float32); p = plate.astype(np.float32)
    low = cv2.GaussianBlur(b, (0, 0), sigma)
    hf_p = p - cv2.GaussianBlur(p, (0, 0), sigma)
    hf_b = b - low
    return low + amt * hf_p + (1 - amt) * hf_b

def pipeline(img, plate, run, a, rng):
    restored = run(img)
    blended = (a.blend * restored.astype(np.float32) + (1 - a.blend) * img.astype(np.float32))
    out = hf_transfer(blended, plate, a.sigma, a.hf)
    out = out + rng.normal(0, a.grain * 255.0, out.shape).astype(np.float32)
    return np.clip(out + 0.5, 0, 255).astype(np.uint8), restored

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("image"); ap.add_argument("--plate"); ap.add_argument("--out", default=f"{RESTORE}/out")
    ap.add_argument("--backend", default="trt", choices=["trt", "cuda", "cpu", "identity"])
    ap.add_argument("--model", default="realesr", choices=["realesr", "gfpgan"])
    ap.add_argument("--mode", default="full", choices=["full", "lowres"], help="full: 512->x4->area down; lowres: 128->x4=512")
    ap.add_argument("--onnx"); ap.add_argument("--blend", type=float, default=0.55)
    ap.add_argument("--hf", type=float, default=0.6, help="plate HF weight 0..1"); ap.add_argument("--sigma", type=float, default=2.0)
    ap.add_argument("--grain", type=float, default=0.01); ap.add_argument("--runs", type=int, default=100)
    ap.add_argument("--dry", action="store_true", help="print plan, run nothing")
    a = ap.parse_args()
    if a.dry:
        print(f"[dry] would read {a.image}, backend={a.backend} model={a.model} mode={a.mode}, blend={a.blend}, hf={a.hf}, "
              f"grain={a.grain}, runs={a.runs}, write side-by-side to {a.out}, log to {LOGS}"); return 0
    os.makedirs(a.out, exist_ok=True); os.makedirs(LOGS, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    fh = open(f"{LOGS}/restore_test-{stamp}.log", "a")
    img = cv2.imread(a.image, cv2.IMREAD_COLOR)
    if img is None: log(f"ERROR cannot read {a.image}", fh); return 1
    if img.shape[:2] != (512, 512): log(f"WARN input is {img.shape[1]}x{img.shape[0]}, resizing to 512x512", fh); img = cv2.resize(img, (512, 512), interpolation=cv2.INTER_AREA)
    plate = img if not a.plate else cv2.resize(cv2.imread(a.plate), (512, 512))
    run = make_runner(a, fh); rng = np.random.default_rng(0)
    for _ in range(5): pipeline(img, plate, run, a, rng)  # warmup (TRT engine build happens here on first ever run)
    ts = []
    for _ in range(a.runs):
        t = time.perf_counter(); out, restored = pipeline(img, plate, run, a, rng); ts.append((time.perf_counter() - t) * 1000)
    ts = np.array(ts)
    log(f"ms/frame over {a.runs} runs (full pipeline, CPU post incl.): mean={ts.mean():.2f} median={np.median(ts):.2f} p95={np.percentile(ts,95):.2f} min={ts.min():.2f}", fh)
    base = os.path.splitext(os.path.basename(a.image))[0]
    path = f"{a.out}/{base}-{a.backend}-{stamp}-sbs.png"   # timestamped: never overwrites
    cv2.imwrite(path, np.hstack([img, restored, out])); log(f"side-by-side (input | raw restore | final): {path}", fh)
    return 0

if __name__ == "__main__": sys.exit(main())
