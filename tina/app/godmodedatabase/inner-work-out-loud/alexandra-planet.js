// Alexandra's planet: a walkable golden-hour valley with her photos and clips floating like sticky notes.
// Her media is chosen from a folder ON THIS DEVICE (thumb/, phone/, full/). It is never uploaded and never lives in the repo.
const css = `
.ap-layer{position:absolute;inset:0;z-index:30;background:#0b0710;color:#fff;font:14px system-ui,sans-serif;overflow:hidden}
.ap-layer canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none}
.ap-bar{position:absolute;top:10px;left:10px;right:10px;display:flex;gap:8px;align-items:center;z-index:3;pointer-events:none}
.ap-bar>*{pointer-events:auto}
.ap-btn{background:rgba(20,10,25,.7);color:#fff;border:1px solid #1ee8d8;border-radius:10px;padding:8px 12px;cursor:pointer;font:inherit}
.ap-hint{margin-left:auto;background:rgba(20,10,25,.55);padding:6px 10px;border-radius:10px;font-size:12px;max-width:60%}
.ap-intro{position:absolute;inset:0;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;background:radial-gradient(circle at 50% 40%,#3a1636,#0b0710);padding:20px}
.ap-intro h2{margin:0;font-weight:600;color:#ff8ccf;font-size:26px}
.ap-intro p{margin:0;max-width:420px;opacity:.85}
.ap-win{position:absolute;z-index:6;left:12%;top:12%;width:min(62%,720px);height:min(70%,460px);min-width:240px;min-height:160px;background:#12091a;border:1px solid #1ee8d8;border-radius:12px;display:flex;flex-direction:column;resize:both;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.6)}
.ap-win header{cursor:move;padding:6px 10px;display:flex;justify-content:space-between;align-items:center;background:rgba(255,140,207,.18);user-select:none;touch-action:none}
.ap-win .ap-x{background:none;border:0;color:#fff;font-size:18px;cursor:pointer}
.ap-win video,.ap-win img{flex:1;min-height:0;width:100%;object-fit:contain;background:#000}
`;

function noise(seed) {
  const h = (x, y) => { let n = Math.sin(x * 127.1 + y * 311.7 + seed) * 43758.5453; return n - Math.floor(n); };
  const v = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy; };
  return (x, y) => { let a = .5, s = 0; for (let i = 0; i < 5; i++) { s += a * v(x, y); x = x * 2.02 + 7.3; y = y * 2.02 + 3.1; a *= .5; } return s; };
}
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

async function readFolder(handle) {
  const files = { thumb: {}, phone: {}, full: {} };
  for (const size of Object.keys(files)) {
    try { const dir = await handle.getDirectoryHandle(size); for await (const [name, h] of dir.entries()) if (h.kind === 'file') files[size][name] = await h.getFile(); } catch {}
  }
  return files;
}
function readInput(list) {
  const files = { thumb: {}, phone: {}, full: {} };
  for (const f of list) { const parts = (f.webkitRelativePath || '').split('/'); const size = parts[parts.length - 2]; if (files[size]) files[size][f.name] = f; }
  return files;
}

export async function openPlanet(T, wrap, onClose) {
  const style = document.createElement('style'); style.textContent = css;
  const layer = document.createElement('div'); layer.className = 'ap-layer';
  layer.innerHTML = `<canvas></canvas>
  <div class="ap-bar"><button class="ap-btn" data-a="close">Leave planet</button><button class="ap-btn" data-a="folder">Choose her folder</button><div class="ap-hint">Drag to look · W A S D or arrows to walk · R / F up and down · hover a clip for its sound · click to open it</div></div>
  <div class="ap-intro"><h2>Alexandra's planet</h2><p>Choose the folder <b>alexandra-planet-2026-12-12</b> from your Google Drive MEDIA folder. Her photos and clips stay on this device and are never uploaded.</p>
  <button class="ap-btn" data-a="pick">Choose her folder</button><button class="ap-btn" data-a="empty">Walk the planet without media</button></div>`;
  wrap.append(style, layer);
  const canvas = layer.querySelector('canvas'), intro = layer.querySelector('.ap-intro');
  const renderer = new T.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new T.Scene();
  scene.fog = new T.FogExp2(0xe9b8a0, 0.0065);
  const camera = new T.PerspectiveCamera(65, 1, .1, 1200);
  const sunDir = new T.Vector3(-.5, .28, -.8).normalize();

  // sky
  const sky = new T.Mesh(new T.SphereGeometry(900, 32, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, fog: false,
    uniforms: { uSun: { value: sunDir }, uTime: { value: 0 } },
    vertexShader: 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform vec3 uSun;uniform float uTime;varying vec3 d;
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
    float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p=p*2.03+5.1;a*=.5;}return s;}
    void main(){vec3 v=normalize(d);float y=max(v.y,0.);
     vec3 hor=vec3(1.,.72,.55),mid=vec3(.98,.55,.5),top=vec3(.22,.36,.78);
     vec3 c=mix(hor,mid,smoothstep(0.,.18,y));c=mix(c,top,smoothstep(.12,.75,y));
     float s=max(dot(v,normalize(uSun)),0.);c+=vec3(1.,.8,.5)*pow(s,6.)*.55+vec3(1.,.95,.8)*pow(s,400.)*3.;
     vec2 q=v.xz/(v.y+.25)*1.4+vec2(uTime*.01,0.);float cl=smoothstep(.45,.85,fb(q*1.5))*smoothstep(0.,.25,v.y);
     c=mix(c,vec3(1.,.85,.78)+vec3(.15,.05,0.)*pow(s,2.),cl*.75);
     gl_FragColor=vec4(c,1.);}`
  }));
  scene.add(sky);
  scene.add(new T.HemisphereLight(0xffd9c0, 0x4b5a3a, .85));
  const sun = new T.DirectionalLight(0xffcf9a, 2.4); sun.position.copy(sunDir).multiplyScalar(100); scene.add(sun);

  // terrain
  const nz = noise(3.7);
  const lake = { x: 46, z: -34, r: 20 };
  const height = (x, z) => {
    const d = Math.hypot(x, z);
    let h = (nz(x * .012, z * .012) - .38) * 34 * smooth(10, 70, d);
    h += (nz(x * .04 + 9, z * .04) - .5) * 2.2;
    h += smooth(150, 260, d) * 60 * nz(x * .008 + 20, z * .008);
    h -= 11 * Math.exp(-(((x - lake.x) ** 2 + (z - lake.z) ** 2) / (lake.r * lake.r)));
    return h;
  };
  const SEG = 220, SIZE = 700;
  const tg = new T.PlaneGeometry(SIZE, SIZE, SEG, SEG); tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position, col = new Float32Array(pos.count * 3), cc = new T.Color();
  for (let i = 0; i < pos.count; i++) pos.setY(i, height(pos.getX(i), pos.getZ(i)));
  tg.computeVertexNormals();
  const nrm = tg.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), slope = 1 - nrm.getY(i), x = pos.getX(i), z = pos.getZ(i);
    const mixv = nz(x * .06, z * .06);
    cc.setRGB(.2 + .12 * mixv, .38 + .18 * mixv, .12 + .05 * mixv);
    if (y < -1.1) cc.setRGB(.72, .64, .45);
    else if (y < -.2) cc.lerp(new T.Color(.72, .64, .45), .5);
    if (slope > .22) cc.lerp(new T.Color(.42, .38, .36), smooth(.22, .45, slope));
    if (y > 26) cc.lerp(new T.Color(.95, .95, 1), smooth(26, 34, y));
    col.set([cc.r, cc.g, cc.b], i * 3);
  }
  tg.setAttribute('color', new T.BufferAttribute(col, 3));
  scene.add(new T.Mesh(tg, new T.MeshStandardMaterial({ vertexColors: true, roughness: .95, metalness: 0 })));
  const water = new T.Mesh(new T.CircleGeometry(lake.r * 1.8, 64).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x3aa7b5, roughness: .08, metalness: .6, transparent: true, opacity: .82 }));
  water.position.set(lake.x, -1.6, lake.z); scene.add(water);

  // trees and wildflowers
  const rnd = (() => { let s = 42; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const treeSpots = [];
  for (let i = 0; i < 2600 && treeSpots.length < 520; i++) {
    const x = (rnd() - .5) * 560, z = (rnd() - .5) * 560, y = height(x, z);
    if (Math.hypot(x, z) < 12 || y < -.4 || y > 20) continue;
    if (Math.hypot(x - lake.x, z - lake.z) < lake.r * 1.1) continue;
    if (nz(x * .03 + 40, z * .03) < .46) continue;
    treeSpots.push([x, y, z, .8 + rnd() * 1.4]);
  }
  const trunk = new T.InstancedMesh(new T.CylinderGeometry(.2, .3, 2, 6), new T.MeshStandardMaterial({ color: 0x4a3426 }), treeSpots.length);
  const crown = new T.InstancedMesh(new T.ConeGeometry(1.6, 6, 7), new T.MeshStandardMaterial({ color: 0x1f5a34, roughness: .9 }), treeSpots.length);
  const m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3();
  treeSpots.forEach(([x, y, z, s], i) => {
    m.compose(new T.Vector3(x, y + s, z), q, sc.set(s, s, s)); trunk.setMatrixAt(i, m);
    m.compose(new T.Vector3(x, y + s * 4.2, z), q, sc.set(s, s, s)); crown.setMatrixAt(i, m);
  });
  scene.add(trunk, crown);
  const fl = new T.InstancedMesh(new T.SphereGeometry(.045, 6, 5), new T.MeshStandardMaterial({ color: 0xffffff, emissive: 0x552244 }), 2500);
  for (let i = 0; i < 2500; i++) {
    const a = rnd() * 6.283, r = 4 + rnd() * 70, x = Math.cos(a) * r, z = Math.sin(a) * r, y = height(x, z);
    m.compose(new T.Vector3(x, y + .25, z), q, sc.set(1, 1, 1)); fl.setMatrixAt(i, m);
    fl.setColorAt(i, new T.Color().setHSL([.92, .08, .13, .55][i % 4], .85, .65));
  }
  scene.add(fl);
  // pollen
  const pg = new T.BufferGeometry(), pp = new Float32Array(600 * 3);
  for (let i = 0; i < 600; i++) { pp[i * 3] = (rnd() - .5) * 90; pp[i * 3 + 1] = rnd() * 14; pp[i * 3 + 2] = (rnd() - .5) * 90; }
  pg.setAttribute('position', new T.BufferAttribute(pp, 3));
  const pollen = new T.Points(pg, new T.PointsMaterial({ color: 0xfff0c0, size: .12, transparent: true, opacity: .8 }));
  scene.add(pollen);

  // player
  const me = { x: 0, z: 12, yaw: 0, pitch: -.08, lift: 1.7 };
  const keys = new Set();
  const down = e => { keys.add(e.key.toLowerCase()); if (e.key === 'Escape') close(); };
  const up = e => keys.delete(e.key.toLowerCase());
  addEventListener('keydown', down); addEventListener('keyup', up);
  let drag = null, dragMoved = false;
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY }; dragMoved = false; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    aimAt(e);
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
    if (Math.abs(dx) + Math.abs(dy) > 1) dragMoved = true;
    me.yaw -= dx * .005; me.pitch = Math.max(-1.2, Math.min(1.2, me.pitch - dy * .005));
  });
  const ray = new T.Raycaster(), ptr = new T.Vector2();
  function aimAt(e) { const r = canvas.getBoundingClientRect(); ptr.set(2 * (e.clientX - r.left) / r.width - 1, 1 - 2 * (e.clientY - r.top) / r.height); }

  // media notes
  const notes = []; const urls = [];
  const holder = { files: null };
  function buildNotes(files) {
    notes.forEach(n => { scene.remove(n); n.userData.dispose(); }); notes.length = 0;
    const names = Object.keys(files.thumb).sort();
    names.forEach((name, i) => {
      const isVid = name.endsWith('.mp4'); const url = URL.createObjectURL(files.thumb[name]); urls.push(url);
      let tex, ar = .75, video = null;
      const mat = new T.MeshBasicMaterial({ side: T.DoubleSide, toneMapped: false });
      const geo = new T.PlaneGeometry(1, 1);
      const mesh = new T.Mesh(geo, mat);
      if (isVid) {
        video = document.createElement('video'); video.src = url; video.loop = true; video.muted = true; video.playsInline = true; video.crossOrigin = 'anonymous';
        video.addEventListener('loadedmetadata', () => { ar = video.videoWidth / video.videoHeight || .56; mesh.scale.set(2.4 * ar, 2.4, 1); });
        video.play().catch(() => {});
        tex = new T.VideoTexture(video);
      } else {
        tex = new T.TextureLoader().load(url, t => { ar = t.image.width / t.image.height; mesh.scale.set(2.4 * ar, 2.4, 1); });
      }
      tex.colorSpace = T.SRGBColorSpace; mat.map = tex;
      mesh.scale.set(2.4 * ar, 2.4, 1);
      const a = i / Math.max(names.length, 1) * Math.PI * 2 + (i % 3) * .3, r = 7 + (i % 5) * 3.2 + Math.floor(i / 8) * 4;
      const bx = Math.cos(a) * r, bz = Math.sin(a) * r + 6;
      mesh.userData = { name, isVid, video, base: new T.Vector3(bx, height(bx, bz) + 2.2 + (i % 4) * 1.5, bz), ph: i * 1.7, hover: 0, tex,
        dispose() { tex.dispose(); mat.dispose(); geo.dispose(); video && video.pause(); } };
      scene.add(mesh); notes.push(mesh);
    });
    holder.files = files;
  }

  // hover audio
  let hoverNote = null, hoverAudio = null;
  function startHover(n) {
    if (!n.userData.isVid || !holder.files) return;
    const f = holder.files.phone[n.userData.name]; if (!f) return;
    hoverAudio = document.createElement('video'); hoverAudio.src = URL.createObjectURL(f); hoverAudio.volume = 1; hoverAudio.playsInline = true;
    hoverAudio.currentTime = n.userData.video ? n.userData.video.currentTime : 0;
    hoverAudio.play().catch(() => {});
  }
  function stopHover() { if (hoverAudio) { hoverAudio.pause(); URL.revokeObjectURL(hoverAudio.src); hoverAudio = null; } }

  // draggable window for the full-size item
  let win = null;
  function openWindow(n) {
    if (!holder.files) return;
    const f = holder.files.full[n.userData.name]; if (!f) return;
    closeWindow(); stopHover();
    win = document.createElement('div'); win.className = 'ap-win';
    const u = URL.createObjectURL(f);
    win.innerHTML = `<header><span>${n.userData.name}</span><button class="ap-x" aria-label="Close">×</button></header>${n.userData.isVid ? `<video src="${u}" controls autoplay playsinline></video>` : `<img src="${u}" alt="">`}`;
    layer.append(win); win.dataset.u = u;
    const hd = win.querySelector('header'); let off = null;
    hd.addEventListener('pointerdown', e => { if (e.target.closest('.ap-x')) return; off = { x: e.clientX - win.offsetLeft, y: e.clientY - win.offsetTop }; hd.setPointerCapture(e.pointerId); });
    hd.addEventListener('pointermove', e => { if (!off) return; win.style.left = Math.max(0, e.clientX - off.x) + 'px'; win.style.top = Math.max(0, e.clientY - off.y) + 'px'; });
    hd.addEventListener('pointerup', () => { off = null; });
    win.querySelector('.ap-x').addEventListener('click', closeWindow);
  }
  function closeWindow() { if (!win) return; const v = win.querySelector('video'); v && v.pause(); URL.revokeObjectURL(win.dataset.u); win.remove(); win = null; }
  canvas.addEventListener('pointerup', e => {
    const wasDrag = dragMoved; drag = null;
    if (wasDrag) return;
    aimAt(e); ray.setFromCamera(ptr, camera);
    const hit = ray.intersectObjects(notes, false)[0];
    if (hit) openWindow(hit.object);
  });

  // folder picking
  async function pickFolder() {
    try {
      let files;
      if (window.showDirectoryPicker) files = await readFolder(await window.showDirectoryPicker({ mode: 'read' }));
      else {
        files = await new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true; i.multiple = true; i.onchange = () => res(readInput(i.files)); i.click(); });
      }
      if (!Object.keys(files.thumb).length) { intro.querySelector('p').textContent = 'No thumb folder found there. Pick the folder that contains thumb, phone and full.'; return; }
      buildNotes(files); intro.style.display = 'none';
    } catch (err) { if (err && err.name !== 'AbortError') intro.querySelector('p').textContent = 'That folder could not be read on this device.'; }
  }
  layer.__build = buildNotes;
  layer.querySelector('[data-a=pick]').addEventListener('click', pickFolder);
  layer.querySelector('[data-a=folder]').addEventListener('click', pickFolder);
  layer.querySelector('[data-a=empty]').addEventListener('click', () => { intro.style.display = 'none'; });
  layer.querySelector('[data-a=close]').addEventListener('click', () => close());

  const ro = new ResizeObserver(() => { const w = layer.clientWidth, h = layer.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); });
  ro.observe(layer);
  let running = true, frame = 0, last = performance.now(), clock = 0;
  const fwd = new T.Vector3(), right = new T.Vector3();
  function render(now) {
    if (!running) return; frame = requestAnimationFrame(render);
    const dt = Math.min((now - last) / 1000, .1); last = now; clock += dt;
    const sp = (keys.has('shift') ? 11 : 5.5) * dt;
    const f = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
    const s = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    me.x += (-Math.sin(me.yaw) * f + Math.cos(me.yaw) * s) * sp; me.z += (-Math.cos(me.yaw) * f - Math.sin(me.yaw) * s) * sp;
    if (keys.has('r')) me.lift = Math.min(40, me.lift + dt * 8); if (keys.has('f')) me.lift = Math.max(1.7, me.lift - dt * 8);
    me.x = Math.max(-300, Math.min(300, me.x)); me.z = Math.max(-300, Math.min(300, me.z));
    const gy = Math.max(height(me.x, me.z), -1.2) + me.lift;
    camera.position.set(me.x, gy, me.z);
    camera.rotation.set(me.pitch, me.yaw, 0, 'YXZ');
    sky.position.copy(camera.position); sky.material.uniforms.uTime.value = clock;
    water.position.y = -1.6 + Math.sin(clock * .8) * .04;
    const pa = pg.attributes.position; for (let i = 0; i < 600; i++) { pa.array[i * 3 + 1] += Math.sin(clock + i) * .003 + .002; if (pa.array[i * 3 + 1] > 14) pa.array[i * 3 + 1] = 0; } pa.needsUpdate = true;
    pollen.position.set(me.x, 0, me.z);
    ray.setFromCamera(ptr, camera);
    const hv = !drag && !win ? ray.intersectObjects(notes, false)[0] : null; const hn = hv ? hv.object : null;
    if (hn !== hoverNote) { stopHover(); hoverNote = hn; if (hn) startHover(hn); canvas.style.cursor = hn ? 'pointer' : 'grab'; }
    notes.forEach(n => { const d = n.userData;
      d.hover += ((n === hoverNote ? 1 : 0) - d.hover) * Math.min(1, dt * 8);
      n.position.set(d.base.x + Math.sin(clock * .3 + d.ph) * .8, d.base.y + Math.sin(clock * .7 + d.ph) * .5, d.base.z + Math.cos(clock * .3 + d.ph) * .8);
      n.lookAt(camera.position.x, n.position.y, camera.position.z);
      const k = 1 + d.hover * .35, im = d.tex.image, w = im && (im.videoWidth || im.width), h = im && (im.videoHeight || im.height), ar = w && h ? w / h : .75;
      n.scale.set(2.4 * k * ar, 2.4 * k, 1);
    });
    renderer.render(scene, camera);
  }
  frame = requestAnimationFrame(render);

  function close() {
    if (!running) return; running = false; cancelAnimationFrame(frame); ro.disconnect();
    removeEventListener('keydown', down); removeEventListener('keyup', up);
    stopHover(); closeWindow(); notes.forEach(n => n.userData.dispose()); urls.forEach(u => URL.revokeObjectURL(u));
    scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    renderer.dispose(); layer.remove(); style.remove(); onClose();
  }
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); close(); });
  return close;
}
