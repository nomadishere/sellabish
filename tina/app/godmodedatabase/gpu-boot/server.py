import os, sys, struct, threading, time, json, asyncio
from collections import deque
import numpy as np, cv2, librosa
os.chdir('/workspace/clone3/SoulX-FlashHead'); sys.path.insert(0, '/workspace/clone3/SoulX-FlashHead')
from fastapi import FastAPI, WebSocket
from fastapi.responses import HTMLResponse, FileResponse
import uvicorn
from loguru import logger
from flash_head.inference import get_pipeline, get_base_data, get_infer_params, get_audio_embedding, run_pipeline
CK='../models/SoulX-FlashHead-1_3B'; W2V='../models/wav2vec2-base-960h'; IMG=os.environ.get('TINA_IMG','../in/tina_sq.jpg')
VOICE=os.environ.get('TINA_VOICE','bHfau1mCBaYKBl7gyPhq'); EL=os.environ.get('ELEVEN_API_KEY','')
class Engine:
    def __init__(s):
        s.pipeline=get_pipeline(world_size=1, ckpt_dir=CK, wav2vec_dir=W2V, model_type='lite')
        get_base_data(s.pipeline, cond_image_path_or_dir=IMG, base_seed=42, use_face_crop=False)
        p=get_infer_params(); s.sr=p['sample_rate']; s.fps=p['tgt_fps']; cad=p['cached_audio_duration']
        fn=p['frame_num']; s.mf=p['motion_frames_num']; sl=fn-s.mf
        s.slice=sl*s.sr//s.fps; s.cached=s.sr*cad; s.end=cad*s.fps; s.start=s.end-fn
        s.lock=threading.Lock()
    def reset(s):
        get_base_data(s.pipeline, cond_image_path_or_dir=IMG, base_seed=42, use_face_crop=False)
    def chunk(s, dq, pcm):
        dq.extend(pcm.tolist()); arr=np.array(dq)
        emb=get_audio_embedding(s.pipeline, arr, s.start, s.end)
        v=run_pipeline(s.pipeline, emb)[s.mf:]
        return v.cpu().numpy().astype(np.uint8)
E=None
def pack(idx, t0, frames, pcm):
    a=(np.clip(pcm,-1,1)*32767).astype('<i2').tobytes()
    out=[struct.pack('<IIII', idx, int((time.time()-t0)*1000), len(frames), len(a)), a]
    for f in frames:
        ok,j=cv2.imencode('.jpg', cv2.cvtColor(f, cv2.COLOR_RGB2BGR), [cv2.IMWRITE_JPEG_QUALITY, 82]); b=j.tobytes()
        out.append(struct.pack('<I', len(b))); out.append(b)
    return b''.join(out)
def job(kind, arg, emit):
    with E.lock:
        t0=time.time(); E.reset(); dq=deque([0.0]*E.cached, maxlen=E.cached); buf=np.zeros(0,dtype=np.float32); idx=[0]
        def feed(x):
            nonlocal buf
            buf=np.concatenate([buf,x])
            while len(buf)>=E.slice:
                s,buf=buf[:E.slice],buf[E.slice:]
                fr=E.chunk(dq,s); emit(pack(idx[0],t0,fr,s)); idx[0]+=1
        if kind=='file':
            y,_=librosa.load(arg, sr=E.sr, mono=True); feed(y)
        elif kind=='queue':
            import queue as _q
            while True:
                x=arg.get()
                if x is None: break
                feed(x)
        elif kind=='say':
            import httpx
            url=f'https://api.elevenlabs.io/v1/text-to-speech/{VOICE}/stream?output_format=pcm_16000'
            rest=b''
            with httpx.stream('POST', url, headers={'xi-api-key':EL}, json={'text':arg,'model_id':'eleven_flash_v2_5'}, timeout=60) as r:
                if r.status_code!=200: logger.error(f'TTS {r.status_code} {r.read()[:200]}'); return
                for c in r.iter_bytes():
                    rest+=c; n=len(rest)//2*2
                    if n: feed(np.frombuffer(rest[:n],dtype='<i2').astype(np.float32)/32768); rest=rest[n:]
        if len(buf): feed(np.zeros(E.slice-len(buf),dtype=np.float32)) if False else feed(np.concatenate([np.zeros(0,dtype=np.float32), np.zeros(E.slice-len(buf),dtype=np.float32)]))
        emit(b'END'); logger.info(f'job {kind} done {time.time()-t0:.2f}s chunks {idx[0]}')
app=FastAPI()
@app.get('/')
def home(): return HTMLResponse(open('/workspace/clone3/live/page.html').read())
@app.get('/idle.jpg')
def idle(): return FileResponse(IMG)
@app.websocket('/ws')
async def ws(w: WebSocket):
    await w.accept(); loop=asyncio.get_event_loop(); q=asyncio.Queue()
    emit=lambda b: loop.call_soon_threadsafe(q.put_nowait,b)
    async def pump():
        while True: await w.send_bytes(await q.get())
    pt=asyncio.create_task(pump())
    sq=None
    try:
        while True:
            raw=await w.receive()
            if raw.get('type')=='websocket.disconnect': break
            if raw.get('bytes') is not None:
                if sq is not None: sq.put(np.frombuffer(raw['bytes'],dtype='<i2').astype(np.float32)/32768)
                continue
            m=json.loads(raw['text'])
            if m['cmd']=='pcm_begin':
                import queue as _q; sq=_q.Queue(); threading.Thread(target=job,args=('queue',sq,emit),daemon=True).start()
            elif m['cmd']=='pcm_end':
                if sq is not None: sq.put(None); sq=None
            elif m['cmd']=='demo': threading.Thread(target=job,args=('file','/workspace/clone3/in/tina5a.wav',emit),daemon=True).start()
            elif m['cmd']=='say' and EL: threading.Thread(target=job,args=('say',m['text'],emit),daemon=True).start()
            elif m['cmd']=='say': await w.send_text('no_key')
    except Exception as e: logger.info(f'ws closed {e}')
    finally: pt.cancel()
if __name__=='__main__':
    E=Engine(); logger.info('engine ready')
    uvicorn.run(app, host='0.0.0.0', port=8000, log_level='warning')
