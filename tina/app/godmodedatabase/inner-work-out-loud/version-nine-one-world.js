// The guru funny world: opens when the centre world is clicked in V9.1.
const NOISE2 = `float h2(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm2(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n2(p);p=p*2.02+7.3;a*=.5;}return s;}`;
const TERRAIN_VERT = `uniform float uTime;uniform vec2 uSP;uniform float uST;varying float vH;varying vec3 vW;varying float vWave;
${NOISE2}
void main(){
 vec3 p=position;float d=length(p.xz);
 float h=(fbm2(p.xz*.07)-.38)*14.*smoothstep(6.,34.,d);
 float wave=0.;
 if(uST>=0.){float r=uST*30.;float dd=length(p.xz-uSP);wave=exp(-pow((dd-r)*.35,2.))*3.2*exp(-uST*.7);}
 p.y=h+wave-2.+sin(uTime*.4+d*.2)*.15;
 vH=p.y;vWave=wave;vW=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`;
const TERRAIN_FRAG = `uniform float uTime;varying float vH;varying vec3 vW;varying float vWave;
void main(){
 float d=length(vW.xz);
 float t=clamp((vH+2.)/9.,0.,1.);
 vec3 col=mix(vec3(.05,.03,.14),vec3(.55,.2,.5),t);
 float c=min(fract(vH*.8),1.-fract(vH*.8));float line=1.-smoothstep(0.,.07,c);
 vec3 lc=mix(vec3(.4,.95,.9),vec3(1.,.6,.85),t);
 col+=lc*line*(.55+.35*sin(uTime*1.5+d*.15));
 col+=vec3(1.,.85,.95)*vWave*.55;
 float f=1.-exp(-d*d*.00042);
 col=mix(col,vec3(.55,.3,.5),f);
 gl_FragColor=vec4(col,1.);}`;
const SKY_VERT = `varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const SKY_FRAG = `uniform float uTime;varying vec3 vDir;
${NOISE2}
float h3(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
void main(){
 vec3 d=normalize(vDir);float y=d.y;
 vec3 col=mix(vec3(1.,.62,.55),vec3(.25,.12,.45),smoothstep(-.05,.5,y));
 col=mix(col,vec3(.03,.03,.12),smoothstep(.35,1.,y));
 float a=pow(n2(vec2(d.x*3.+uTime*.05,y*8.-uTime*.1)),3.)*smoothstep(.12,.5,y)*(1.-smoothstep(.5,.95,y));
 col+=mix(vec3(.2,1.,.8),vec3(1.,.4,.8),d.x*.5+.5)*a*2.4;
 col+=vec3(1.,.5,.4)*exp(-pow((y-.06)*6.,2.))*.5;
 float s=step(.9965,h3(floor(d*230.)))*smoothstep(0.,.3,y);
 col+=vec3(s);
 gl_FragColor=vec4(col,1.);}`;

const WORDS = ['guru funny mode', 'sticky note', 'cousin finders', 'a good scream', 'the call', 'do not lose it', 'ha!', 'yes', 'love', 'pause', 'listen'];
const COLORS = ['#ffe36e', '#ff9fc9', '#7ff5e4', '#c9b6ff', '#ffc27a', '#9fd8ff'];

export function openWorld(T, wrap, onClose) {
  const layer = document.createElement('div');
  layer.id = 'v91-world';
  layer.style.cssText = 'position:absolute;inset:0;z-index:5;background:#06071a';
  layer.innerHTML = `<div style="position:absolute;left:clamp(12px,3vw,28px);top:.8rem;z-index:2;color:#ffe2ad;font:clamp(1.2rem,3vw,1.9rem)/1.1 Georgia,serif;text-shadow:0 2px 12px #000;pointer-events:none">Guru Funny Mode<div style="font:.8rem/1.4 system-ui;color:#ffd1e8;margin-top:.3rem;max-width:34ch">Click anywhere to let out a good scream. Move around and the cousin finders follow you. Click a sticky note.</div></div>
  <div style="position:absolute;right:clamp(10px,2vw,20px);top:.8rem;z-index:2;display:flex;gap:.5rem"><button type="button" data-w="sound" aria-pressed="false">Sound off</button><button type="button" data-w="close">Leave world (Esc)</button></div>`;
  layer.querySelectorAll('button').forEach(b => { b.style.cssText = 'min-height:44px;padding:.4rem .85rem;border:1px solid #729a99;background:rgba(25,29,49,.85);color:#b9fff1;border-radius:2rem;font:inherit;cursor:pointer'; });
  wrap.append(layer);
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;cursor:crosshair';
  layer.prepend(renderer.domElement);
  const canvas = renderer.domElement;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(60, 1, .1, 400);
  const time = { value: 0 };
  const scr = { sp: { value: new T.Vector2() }, st: { value: -1 } };

  scene.add(new T.Mesh(new T.SphereGeometry(180, 32, 20), new T.ShaderMaterial({ uniforms: { uTime: time }, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: T.BackSide, depthWrite: false })));
  const terrainGeo = new T.PlaneGeometry(170, 170, 200, 200); terrainGeo.rotateX(-Math.PI / 2);
  scene.add(new T.Mesh(terrainGeo, new T.ShaderMaterial({ uniforms: { uTime: time, uSP: scr.sp, uST: scr.st }, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG })));

  // sticky notes
  const textures = [];
  COLORS.forEach((color, ci) => {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'); x.fillStyle = color; x.fillRect(0, 0, 256, 256);
    const g = x.createLinearGradient(0, 160, 256, 256); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.18)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    x.fillStyle = '#2a1830'; x.font = 'italic 40px Georgia,serif'; x.textAlign = 'center';
    const word = WORDS[(ci * 2) % WORDS.length].split(' ');
    word.forEach((w, i) => x.fillText(w, 128, 120 + (i - (word.length - 1) / 2) * 48));
    textures.push(new T.CanvasTexture(c));
  });
  const noteGeo = new T.PlaneGeometry(1.5, 1.5);
  const notes = [];
  for (let i = 0; i < 38; i++) {
    const tex = new T.CanvasTexture((() => { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'); const ci = i % COLORS.length; x.fillStyle = COLORS[ci]; x.fillRect(0, 0, 256, 256); const g = x.createLinearGradient(0, 160, 256, 256); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.18)'); x.fillStyle = g; x.fillRect(0, 0, 256, 256); x.fillStyle = '#2a1830'; x.font = 'italic 40px Georgia,serif'; x.textAlign = 'center'; const words = WORDS[(i * 3) % WORDS.length].split(' '); words.forEach((w, k) => x.fillText(w, 128, 120 + (k - (words.length - 1) / 2) * 48)); return c; })());
    const m = new T.Mesh(noteGeo, new T.MeshBasicMaterial({ map: tex, side: T.DoubleSide }));
    const a = Math.random() * 6.283, r = 3 + Math.random() * 13;
    m.userData = { base: new T.Vector3(Math.cos(a) * r, 1.5 + Math.random() * 9, Math.sin(a) * r * .8 - 4), vel: new T.Vector3(), off: new T.Vector3(), ph: Math.random() * 6.28, sp: .3 + Math.random() * .5, spin: (Math.random() - .5) * 1.4 };
    m.position.copy(m.userData.base); m.scale.setScalar(.8 + Math.random() * .7);
    notes.push(m); scene.add(m);
  }
  textures.forEach(t => t.dispose());

  // cousin finders
  const dotC = document.createElement('canvas'); dotC.width = dotC.height = 64;
  const dx = dotC.getContext('2d'); const dg = dx.createRadialGradient(32, 32, 0, 32, 32, 32);
  dg.addColorStop(0, 'rgba(255,255,255,1)'); dg.addColorStop(.35, 'rgba(255,255,255,.55)'); dg.addColorStop(1, 'rgba(255,255,255,0)');
  dx.fillStyle = dg; dx.fillRect(0, 0, 64, 64);
  const dotTex = new T.CanvasTexture(dotC);
  const N = 160, fp = new Float32Array(N * 3), fv = Array.from({ length: N }, () => new T.Vector3());
  for (let i = 0; i < N; i++) { fp[i * 3] = (Math.random() - .5) * 14; fp[i * 3 + 1] = 2 + Math.random() * 6; fp[i * 3 + 2] = (Math.random() - .5) * 10; }
  const fg = new T.BufferGeometry(); fg.setAttribute('position', new T.BufferAttribute(fp, 3));
  scene.add(new T.Points(fg, new T.PointsMaterial({ color: 0xfff0b0, size: .55, map: dotTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending })));

  // pointer, scream, camera
  const ray = new T.Raycaster(), ptr = new T.Vector2(), mouse = { x: 0, y: 0 }, target = new T.Vector3(0, 5, 0);
  const groundPlane = new T.Plane(new T.Vector3(0, 1, 0), 1);
  let shake = 0, camZ = 17, running = true, frame = 0, audio = null, audible = false, last = performance.now(), clock = 0;
  function resize() { const w = layer.clientWidth, h = layer.clientHeight; if (!w || !h) return; camera.aspect = w / h; camera.fov = w / h < 1.2 ? 72 : 60; camera.updateProjectionMatrix(); renderer.setSize(w, h, false); }
  const ro = new ResizeObserver(resize); ro.observe(layer); resize();
  function screamSound() {
    if (!audible || !audio) return;
    const t0 = audio.currentTime, o = audio.createOscillator(), g = audio.createGain(), lfo = audio.createOscillator(), lg = audio.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(260, t0); o.frequency.exponentialRampToValueAtTime(880, t0 + .35); o.frequency.exponentialRampToValueAtTime(120, t0 + 1.1);
    lfo.frequency.value = 14; lg.gain.value = 24; lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(.0001, t0); g.gain.exponentialRampToValueAtTime(.09, t0 + .08); g.gain.exponentialRampToValueAtTime(.0001, t0 + 1.1);
    o.connect(g).connect(audio.destination); o.start(t0); lfo.start(t0); o.stop(t0 + 1.12); lfo.stop(t0 + 1.12);
  }
  function scream(x, z) {
    scr.sp.value.set(x, z); scr.st.value = 0; shake = 1; screamSound();
    notes.forEach(n => {
      const d = n.userData, dir = new T.Vector3(n.position.x - x, 2, n.position.z - z), dist = dir.length();
      dir.normalize().multiplyScalar(9 / (1 + dist * .18)); d.vel.add(dir);
    });
  }
  function aim(event) {
    const rect = canvas.getBoundingClientRect();
    ptr.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    mouse.x = ptr.x; mouse.y = ptr.y;
    ray.setFromCamera(ptr, camera);
  }
  let downAt = null;
  canvas.addEventListener('pointermove', aim);
  canvas.addEventListener('pointerdown', e => { downAt = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', e => {
    if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 8) return;
    aim(e);
    const hit = ray.intersectObjects(notes, false)[0];
    if (hit) { scream(hit.object.position.x, hit.object.position.z); hit.object.userData.vel.y += 6; return; }
    const p = new T.Vector3();
    if (ray.ray.intersectPlane(groundPlane, p)) scream(Math.max(-40, Math.min(40, p.x)), Math.max(-40, Math.min(20, p.z)));
    else scream(0, -6);
  });
  canvas.addEventListener('wheel', e => { e.preventDefault(); camZ = Math.max(8, Math.min(26, camZ + e.deltaY * .012)); }, { passive: false });
  function close() {
    if (!running) return;
    running = false; cancelAnimationFrame(frame); ro.disconnect(); removeEventListener('keydown', key);
    scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { (o.material.map) && o.material.map.dispose(); o.material.dispose(); } });
    renderer.dispose(); layer.remove(); onClose();
  }
  const key = e => { if (e.key === 'Escape') close(); };
  addEventListener('keydown', key);
  layer.querySelector('[data-w=close]').addEventListener('click', close);
  const soundBtn = layer.querySelector('[data-w=sound]');
  soundBtn.addEventListener('click', async () => {
    if (!audible) { try { const A = window.AudioContext || window.webkitAudioContext; audio ||= new A(); await audio.resume(); } catch { soundBtn.textContent = 'Sound unavailable'; return; } }
    audible = !audible; soundBtn.textContent = audible ? 'Sound on' : 'Sound off'; soundBtn.setAttribute('aria-pressed', String(audible));
  });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); close(); });

  const aimPoint = new T.Vector3(), tmp = new T.Vector3();
  function render(now) {
    if (!running) return;
    frame = requestAnimationFrame(render);
    const dt = Math.min((now - last) / 1000, .1); last = now; clock += dt; time.value = clock;
    if (scr.st.value >= 0) { scr.st.value += dt; if (scr.st.value > 5) scr.st.value = -1; }
    shake *= Math.pow(.02, dt);
    ray.setFromCamera(new T.Vector2(mouse.x, mouse.y), camera);
    ray.ray.at(camZ * .9, aimPoint);
    camera.position.x += (mouse.x * 3 - camera.position.x) * .04 + (Math.random() - .5) * shake * .25;
    camera.position.y += (3 + mouse.y * 1.2 - camera.position.y) * .04 + (Math.random() - .5) * shake * .2;
    camera.position.z += (camZ - camera.position.z) * .05;
    target.set(mouse.x * 1.6, 4.5 + mouse.y * 1.2, 0); camera.lookAt(target);
    notes.forEach(n => {
      const d = n.userData;
      d.off.addScaledVector(d.vel, dt); d.vel.multiplyScalar(Math.pow(.25, dt)); d.off.multiplyScalar(Math.pow(.55, dt));
      n.position.set(d.base.x + Math.sin(clock * d.sp + d.ph) * 1.2 + d.off.x, d.base.y + Math.sin(clock * d.sp * 1.3 + d.ph) * .8 + d.off.y, d.base.z + Math.cos(clock * d.sp + d.ph) * 1.2 + d.off.z);
      n.rotation.set(Math.sin(clock * d.sp + d.ph) * .4, clock * d.spin + d.ph, Math.cos(clock * d.sp + d.ph) * .3);
    });
    for (let i = 0; i < N; i++) {
      const v = fv[i]; tmp.set(fp[i * 3], fp[i * 3 + 1], fp[i * 3 + 2]);
      const toward = aimPoint.clone().sub(tmp); const dist = toward.length();
      toward.normalize().multiplyScalar(Math.min(dist, 6) * .55 * dt * 6);
      v.add(toward); v.x += Math.sin(clock * 2 + i) * .02; v.y += Math.cos(clock * 1.7 + i * .7) * .02; v.z += Math.sin(clock * 1.3 + i * 1.3) * .02;
      v.multiplyScalar(Math.pow(.18, dt));
      fp[i * 3] += v.x * dt * 6; fp[i * 3 + 1] = Math.max(-.5, fp[i * 3 + 1] + v.y * dt * 6); fp[i * 3 + 2] += v.z * dt * 6;
    }
    fg.attributes.position.needsUpdate = true;
    renderer.render(scene, camera);
  }
  camera.position.set(0, 3, 17);
  frame = requestAnimationFrame(render);
  return close;
}
