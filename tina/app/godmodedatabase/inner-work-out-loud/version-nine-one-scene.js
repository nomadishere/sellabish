const stage = document.querySelector('#v91-stage');
const tip = document.querySelector('#v91-tip');
const status = document.querySelector('#v91-status');
const motionButton = document.querySelector('#v91-motion');
const resetButton = document.querySelector('#v91-reset');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const PALETTE = [0xf9c574, 0xf9aacf, 0x6cf2dc, 0xafadff, 0x79bdfd, 0xff8fb8, 0x8cf5c8, 0xffd98a];
const FALLBACK = ['Guru funny mode', 'Sticky notes', 'Cousin finders', 'A good scream', 'The call Woz does not want to lose'].map(title => ({ title, el: null }));

const VERT = `varying vec3 vPos;varying vec3 vN;varying vec3 vV;
void main(){vPos=position;vN=normalize(normalMatrix*normal);vec4 mv=modelViewMatrix*vec4(position,1.);vV=-mv.xyz;gl_Position=projectionMatrix*mv;}`;
const PLASMA = `uniform float uTime;uniform vec3 uColor;uniform float uSeed;uniform float uBoost;
varying vec3 vPos;varying vec3 vN;varying vec3 vV;
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p*=2.03;a*=.5;}return s;}
void main(){
 vec3 p=normalize(vPos)*2.2+uSeed;
 float w=fbm(p*1.6-vec3(0.,uTime*.08,uTime*.05));
 float n=fbm(p+vec3(0.,uTime*.14,0.)+w*1.4);
 vec3 base=mix(uColor*.28,uColor*1.35,n);
 float vein=pow(1.-abs(n*2.-1.),7.);
 vec3 col=base+vec3(1.,.93,.82)*vein*.75*uBoost;
 float fres=pow(1.-max(dot(normalize(vN),normalize(vV)),0.),2.4);
 col+=uColor*fres*1.7+vec3(.9,.6,1.)*fres*fres*.5;
 gl_FragColor=vec4(col,1.);
}`;
const HALO = `uniform vec3 uColor;uniform float uBoost;varying vec3 vPos;varying vec3 vN;varying vec3 vV;
void main(){float f=pow(max(0.,1.-abs(dot(normalize(vN),normalize(vV)))),3.);gl_FragColor=vec4(uColor*f*1.8*uBoost,f*.85);}`;
const LINK_FRAG = `uniform float uTime;uniform vec3 uColor;uniform float uSeed;uniform float uPower;varying vec2 vUv;
void main(){
 float p=fract(vUv.x*2.2-uTime*.3*uPower+uSeed);float g=exp(-pow((p-.5)*5.5,2.));
 float p2=fract(vUv.x*5.-uTime*.55*uPower+uSeed*2.);float g2=exp(-pow((p2-.5)*9.,2.))*.6;
 float a=.26+g*.85+g2*.5;vec3 c=uColor*(.7+g*1.8+g2*1.2);gl_FragColor=vec4(c,a);}`;
const LINK_VERT = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

async function start() {
  const T = await import('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js');
  const renderer = new T.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setClearColor(0x06071a, 1);
  stage.append(renderer.domElement);
  const canvas = renderer.domElement;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(45, 1, .1, 200);
  const time = { value: 0 };

  // reflections for the metal: a painted studio sky
  const sky = document.createElement('canvas');
  sky.width = 1024; sky.height = 512;
  const sc = sky.getContext('2d');
  const grad = sc.createLinearGradient(0, 0, 0, 512);
  [[0, '#1b1340'], [.42, '#6b3d6e'], [.55, '#ffcf9a'], [1, '#2a1a3a']].forEach(([s, c]) => grad.addColorStop(s, c));
  sc.fillStyle = grad; sc.fillRect(0, 0, 1024, 512);
  [['rgba(255,255,255,.95)', 120, 90, 170, 26], ['rgba(255,255,255,.9)', 620, 60, 230, 18], ['#7ff5e4', 380, 150, 40, 210], ['#ff9fd0', 800, 190, 130, 110], ['#ffe9b0', 40, 300, 260, 14]]
    .forEach(([c, x, y, w, h]) => { sc.fillStyle = c; sc.fillRect(x, y, w, h); });
  const skyTex = new T.CanvasTexture(sky);
  skyTex.mapping = T.EquirectangularReflectionMapping;
  skyTex.colorSpace = T.SRGBColorSpace;
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(skyTex).texture;

  const dotCanvas = document.createElement('canvas');
  dotCanvas.width = dotCanvas.height = 64;
  const dc = dotCanvas.getContext('2d');
  const dg = dc.createRadialGradient(32, 32, 0, 32, 32, 32);
  dg.addColorStop(0, 'rgba(255,255,255,1)'); dg.addColorStop(.35, 'rgba(255,255,255,.55)'); dg.addColorStop(1, 'rgba(255,255,255,0)');
  dc.fillStyle = dg; dc.fillRect(0, 0, 64, 64);
  const dot = new T.CanvasTexture(dotCanvas);

  // space: three star layers and soft nebula clouds
  const starLayers = [];
  function stars(count, size, spread, color) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = spread * (.35 + Math.random() * .65), th = Math.random() * 6.2832, ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.cos(ph) * .8; pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3));
    const pts = new T.Points(g, new T.PointsMaterial({ color, size, map: dot, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
    starLayers.push(pts); scene.add(pts);
  }
  stars(900, .5, 80, 0xd9ccff); stars(260, 1.1, 70, 0xffd9ee); stars(180, .9, 75, 0x9ffff0);
  function cloud(color, scale, x, y, z, opacity) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const cx = c.getContext('2d'); const g = cx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, color); g.addColorStop(.5, color.replace(/[\d.]+\)$/, '.25)')); g.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = g; cx.fillRect(0, 0, 256, 256);
    const s = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c), transparent: true, opacity, blending: T.AdditiveBlending, depthWrite: false }));
    s.scale.setScalar(scale); s.position.set(x, y, z); scene.add(s); return s;
  }
  const clouds = [
    cloud('rgba(255,120,190,.9)', 60, -26, 10, -34, .5), cloud('rgba(90,235,215,.8)', 55, 30, -8, -30, .4),
    cloud('rgba(150,120,255,.9)', 70, 0, 18, -42, .5), cloud('rgba(255,190,120,.8)', 50, -22, -16, 30, .25),
    cloud('rgba(255,120,190,.8)', 55, 28, 14, 34, .2),
  ];

  function plasma(color, seed, boost = 1) {
    return new T.ShaderMaterial({ uniforms: { uTime: time, uColor: { value: new T.Color(color) }, uSeed: { value: seed }, uBoost: { value: boost } }, vertexShader: VERT, fragmentShader: PLASMA });
  }
  function halo(color, boost = 1) {
    return new T.ShaderMaterial({ uniforms: { uColor: { value: new T.Color(color) }, uBoost: { value: boost } }, vertexShader: VERT, fragmentShader: HALO, side: T.BackSide, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
  }
  function link(color, seed, power) {
    return new T.ShaderMaterial({ uniforms: { uTime: time, uColor: { value: new T.Color(color) }, uSeed: { value: seed }, uPower: { value: power } }, vertexShader: LINK_VERT, fragmentShader: LINK_FRAG, transparent: true, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide });
  }
  const sphere = new T.SphereGeometry(1, 48, 32);

  scene.add(new T.AmbientLight(0xffe6f5, .6));
  const key = new T.PointLight(0xffd2a1, 90, 0, 2); key.position.set(-6, 7, 8); scene.add(key);
  const fill = new T.PointLight(0x7ff5e4, 50, 0, 2); fill.position.set(8, -4, 5); scene.add(fill);

  // centre world: guru funny mode, inside a glass shell
  const centre = new T.Group(); scene.add(centre);
  const coreMesh = new T.Mesh(sphere, plasma(0xffb86b, 4.2, 1.3)); coreMesh.scale.setScalar(.62); centre.add(coreMesh);
  const shell = new T.Mesh(sphere, new T.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: .16, roughness: .04, metalness: 0, clearcoat: 1, envMapIntensity: 1.8, depthWrite: false, side: T.DoubleSide }));
  shell.scale.setScalar(1.6); shell.userData.centre = true; centre.add(shell);
  const shellHalo = new T.Mesh(sphere, halo(0xffa7d0, 1.2)); shellHalo.scale.setScalar(1.95); centre.add(shellHalo);
  const noteColors = [0xffe36e, 0xff9fc9, 0x7ff5e4, 0xffe36e, 0xc9b6ff, 0xff9fc9, 0x7ff5e4, 0xffe36e, 0xffc27a, 0x9fd8ff];
  const notes = noteColors.map((color, i) => {
    const m = new T.Mesh(new T.PlaneGeometry(.34, .34), new T.MeshBasicMaterial({ color, side: T.DoubleSide }));
    m.userData = { r: .9 + Math.random() * .4, s: .25 + Math.random() * .4, ph: i * 0.63, tilt: (Math.random() - .5) * .8 };
    centre.add(m); return m;
  });
  const flies = 64, flyPos = new Float32Array(flies * 3), flyData = Array.from({ length: flies }, () => ({ r: .75 + Math.random() * .7, s: .3 + Math.random() * .9, ph: Math.random() * 6.28, y: Math.random() * 2 - 1 }));
  const flyGeo = new T.BufferGeometry(); flyGeo.setAttribute('position', new T.BufferAttribute(flyPos, 3));
  centre.add(new T.Points(flyGeo, new T.PointsMaterial({ color: 0xfff0b0, size: .16, map: dot, transparent: true, depthWrite: false, blending: T.AdditiveBlending })));
  const scream = [0xffc0e0, 0x7ff5e4].map(color => {
    const m = new T.Mesh(new T.RingGeometry(.97, 1, 96), new T.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false }));
    scene.add(m); return m;
  });

  // gyroscope: three nested metal rings, each spinning on its own axis
  const metal = new T.MeshStandardMaterial({ color: 0xe9b866, metalness: 1, roughness: .26, envMapIntensity: 1.6 });
  const glowRing = new T.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: .13, blending: T.AdditiveBlending, depthWrite: false });
  function ring(radius, tilt) {
    const g = new T.Group();
    const m = new T.Mesh(new T.TorusGeometry(radius, .05, 20, 140), metal);
    const gl = new T.Mesh(new T.TorusGeometry(radius, .13, 12, 140), glowRing);
    const bead = new T.Mesh(sphere, new T.MeshBasicMaterial({ color: 0x7ff5e4 })); bead.scale.setScalar(.09); bead.position.set(radius, 0, 0);
    const pivot = new T.Group(); pivot.rotation.set(tilt[0], tilt[1], tilt[2]); pivot.add(m, gl, bead); g.add(pivot);
    return { g, bead, radius };
  }
  const r1 = ring(2.55, [0, 0, 0]), r2 = ring(2.15, [Math.PI / 2, 0, 0]), r3 = ring(1.82, [0, Math.PI / 2, 0]);
  r1.g.add(r2.g); r2.g.add(r3.g); centre.add(r1.g);

  // floating artifacts, not connected to anything yet
  const crystalMat = new T.MeshStandardMaterial({ color: 0xffd3ec, metalness: .9, roughness: .12, envMapIntensity: 2, flatShading: true });
  const teal = new T.MeshStandardMaterial({ color: 0x8ff5e6, metalness: .85, roughness: .15, envMapIntensity: 2, flatShading: true });
  const artifacts = [];
  for (let i = 0; i < 9; i++) {
    const geo = [new T.OctahedronGeometry(1), new T.IcosahedronGeometry(1, 0), new T.TorusKnotGeometry(.7, .22, 80, 10)][i % 3];
    const m = new T.Mesh(geo, i % 2 ? teal : crystalMat);
    const a = i * 2.4, rad = 11 + (i % 4) * 2;
    m.position.set(Math.cos(a) * rad, (i % 5 - 2) * 2.2, Math.sin(a) * rad);
    m.scale.setScalar(.32 + (i % 3) * .14);
    m.userData = { sp: .15 + (i % 4) * .08, base: m.position.clone(), ph: i };
    artifacts.push(m); scene.add(m);
  }
  const farWorlds = [[0xff8fb8, -17, 5, -14, 1.6], [0x6cf2dc, 18, -6, -12, 1.2]].map(([c, x, y, z, s], i) => {
    const g = new T.Group(); g.position.set(x, y, z);
    const w = new T.Mesh(sphere, plasma(c, i * 9.1, .9)); w.scale.setScalar(s); g.add(w);
    const h = new T.Mesh(sphere, halo(c, 1)); h.scale.setScalar(s * 1.5); g.add(h);
    const rg = new T.Mesh(new T.TorusGeometry(s * 1.9, .03, 8, 100), metal); rg.rotation.x = 1.15; g.add(rg);
    scene.add(g); return g;
  });

  // memory orbs and their plasma connections, rebuilt whenever the moments change
  const orbGroup = new T.Group(); scene.add(orbGroup);
  let orbs = [];
  function disposeGroup(g) {
    g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
    g.clear();
  }
  // placeholder animation: the being swaying inside a small world, until a real clip is attached
  function drawBeing(d, t) {
    const c = d.bc.getContext('2d'), W = 128;
    const g = c.createLinearGradient(0, 0, 0, W); g.addColorStop(0, 'hsl(' + d.hue + ',55%,18%)'); g.addColorStop(.7, 'hsl(' + (d.hue + 40) + ',60%,38%)'); g.addColorStop(1, '#0e1a22');
    c.fillStyle = g; c.fillRect(0, 0, W, W);
    c.fillStyle = '#fff8'; for (let k = 0; k < 9; k++) c.fillRect((k * 53 + d.hue) % W, (k * 29) % 60, 1.5, 1.5);
    c.fillStyle = '#0b1219'; c.beginPath(); c.moveTo(0, 100); c.quadraticCurveTo(64, 86 + Math.sin(t) * 3, W, 100); c.lineTo(W, W); c.lineTo(0, W); c.fill();
    const sway = Math.sin(t * 1.3 + d.hue) * 5, ax = 64 + sway;
    c.fillStyle = '#ffe2ad'; c.beginPath(); c.arc(ax, 52 + Math.sin(t * 2) * 1.5, 11, 0, 7); c.fill();
    c.strokeStyle = '#ffe2ad'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(ax, 64); c.lineTo(ax - sway * .4, 92); c.moveTo(ax, 72); c.lineTo(ax - 14 + Math.sin(t * 2.2) * 6, 82); c.moveTo(ax, 72); c.lineTo(ax + 14 - Math.sin(t * 2.2) * 6, 82); c.stroke();
    c.fillStyle = '#fff'; c.font = 'bold 15px Georgia,serif'; c.textAlign = 'center'; c.fillText(d.name, 64, 120);
    d.bt.needsUpdate = true;
  }
  function buildOrbs(items) {
    disposeGroup(orbGroup); orbs = [];
    const n = items.length;
    items.forEach((item, i) => {
      const y = 1 - (i + .5) * 2 / n, rr = Math.sqrt(1 - y * y), phi = i * 2.39996, R = 5.6 + ((i * 37) % 5) * .55;
      const pos = new T.Vector3(Math.cos(phi) * rr * R, y * R * .8, Math.sin(phi) * rr * R);
      const color = PALETTE[i % PALETTE.length];
      const isBeing = item.title.includes('\u2726');
      const bc = isBeing ? document.createElement('canvas') : null;
      if (bc) { bc.width = bc.height = 128; }
      const bt = bc ? new T.CanvasTexture(bc) : null;
      const orb = new T.Mesh(sphere, bt ? new T.MeshBasicMaterial({ map: bt }) : plasma(color, i * 3.7 + 1, 1));
      const base = isBeing ? .85 : .5 + ((i * 53) % 7) * .05;
      orb.position.copy(pos); orb.scale.setScalar(base);
      const hl = new T.Mesh(sphere, halo(color, 1)); hl.scale.setScalar(1.5); orb.add(hl);
      orb.userData = { item, base, ph: i * 1.3, pos: pos.clone(), hover: 0, being: isBeing, bc, bt, name: item.title.replace(/^.*\u2726\s*/, ''), hue: (i * 47) % 360 };
      orbGroup.add(orb); orbs.push(orb);
      const dir = pos.clone().normalize();
      const mid1 = dir.clone().multiplyScalar(R * .35).add(new T.Vector3(Math.sin(i) * .7, Math.cos(i * 1.7) * .6, Math.cos(i) * .7));
      const mid2 = dir.clone().multiplyScalar(R * .7).add(new T.Vector3(Math.cos(i * 2.1) * .6, Math.sin(i * 1.3) * .7, Math.sin(i) * .6));
      const curve = new T.CatmullRomCurve3([dir.clone().multiplyScalar(1.6), mid1, mid2, pos.clone().sub(dir.clone().multiplyScalar(base))]);
      const thick = .014 + (i % 4) * .008;
      orbGroup.add(new T.Mesh(new T.TubeGeometry(curve, 64, thick, 6, false), link(i % 2 ? 0xff8fd0 : 0x7ff5e4, (i * .137) % 1, .8 + (i % 3) * .35)));
    });
    orbs.forEach((orb, i) => {
      const next = orbs[(i + 1) % orbs.length];
      if (next === orb) return;
      const a = orb.userData.pos, b = next.userData.pos;
      const midp = a.clone().add(b).multiplyScalar(.5).multiplyScalar(1.12);
      const curve = new T.CatmullRomCurve3([a.clone(), midp, b.clone()]);
      orbGroup.add(new T.Mesh(new T.TubeGeometry(curve, 40, .008, 5, false), link(0xc9b6ff, (i * .21) % 1, .6)));
    });
  }
  buildOrbs(FALLBACK);

  // read the day's real moments from the page and show them as orbs
  function readMoments() {
    return [...document.querySelectorAll('#december-rewind-memories details')]
      .map(el => ({ el, title: (el.querySelector('summary')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 110) }))
      .filter(x => x.title);
  }
  let lastKey = '', ticks = 0;
  const poll = setInterval(() => {
    const items = readMoments(), key = items.map(x => x.title).join('|');
    if (key && key !== lastKey) { lastKey = key; buildOrbs(items.slice(0, 60)); status.textContent = items.length + ' moments from this day are orbs now. Hover to read, tap to open.'; }
    if (++ticks > 160) clearInterval(poll);
  }, 1500);

  // camera and pointer
  const pointers = new Map(), ray = new T.Raycaster(), pointer = new T.Vector2();
  const target = new T.Vector3(), centreV = new T.Vector3(), position = new T.Vector3();
  let yaw = .5, pitch = .18, distance = 15, auto = !reduced, visible = true, moved = false, frame = 0, hovered = null, worldOpen = false;
  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h; camera.fov = w / h < 1.2 ? 62 : 45; camera.updateProjectionMatrix(); renderer.setSize(w, h, false);
  }
  new ResizeObserver(resize).observe(stage); resize();
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(stage);
  const zoom = v => { distance = Math.max(5, Math.min(30, distance + v)); };
  const gap = () => { const [a, b] = pointers.values(); return Math.hypot(a.x - b.x, a.y - b.y); };
  function pick(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    ray.setFromCamera(pointer, camera);
    const hit = ray.intersectObjects([...orbs, shell], false)[0];
    return hit ? hit.object : null;
  }
  function showTip(obj, event) {
    if (!obj) { tip.style.opacity = 0; canvas.style.cursor = 'grab'; return; }
    const rect = stage.getBoundingClientRect();
    tip.textContent = obj.userData.centre ? 'Guru funny mode: sticky notes, cousin finders and a good scream. Click to enter this world.' : obj.userData.item.title;
    tip.style.left = Math.min(event.clientX - rect.left + 14, rect.width - 160) + 'px';
    tip.style.top = Math.max(event.clientY - rect.top - 10, 4) + 'px';
    tip.style.opacity = 1; canvas.style.cursor = 'pointer';
  }
  canvas.addEventListener('pointerdown', event => {
    canvas.setPointerCapture(event.pointerId);
    if (!pointers.size) moved = false;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, sx: event.clientX, sy: event.clientY });
  });
  canvas.addEventListener('pointermove', event => {
    const p = pointers.get(event.pointerId);
    if (!p) { hovered = pick(event); showTip(hovered, event); return; }
    const old = pointers.size === 2 ? gap() : 0, dx = event.clientX - p.x, dy = event.clientY - p.y;
    p.x = event.clientX; p.y = event.clientY;
    if (pointers.size === 2) { zoom((old - gap()) * .04); moved = true; return; }
    if (Math.hypot(p.x - p.sx, p.y - p.sy) < 5 && !moved) return;
    moved = true; showTip(null);
    if (event.shiftKey) { target.x -= dx * .02; target.y += dy * .02; }
    else { yaw -= dx * .006; pitch = Math.max(-1.3, Math.min(1.3, pitch + dy * .006)); }
  });
  canvas.addEventListener('pointerup', event => {
    pointers.delete(event.pointerId);
    if (moved) return;
    const obj = pick(event);
    if (obj && obj.userData.centre && !worldOpen) {
      worldOpen = true; showTip(null);
      import('./version-nine-one-world.js?v=1').then(m => { m.openWorld(T, document.querySelector('#v91-wrap'), () => { worldOpen = false; }); }).catch(() => { worldOpen = false; status.textContent = 'The inner world could not open on this device.'; });
      return;
    }
    if (obj && obj.userData.being && obj.userData.name === 'Alexandra' && !worldOpen) {
      worldOpen = true; showTip(null);
      import('./alexandra-planet.js?v=1').then(m => m.openPlanet(T, document.querySelector('#v91-wrap'), () => { worldOpen = false; })).catch(() => { worldOpen = false; status.textContent = 'Alexandra\'s planet could not open on this device.'; });
      return;
    }
    if (obj && !obj.userData.centre) {
      const el = obj.userData.item.el;
      if (el) { el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
      target.copy(obj.userData.pos).multiplyScalar(.5); distance = 11;
    }
  });
  canvas.addEventListener('pointerleave', () => showTip(null));
  canvas.addEventListener('pointercancel', event => pointers.delete(event.pointerId));
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoom(event.deltaY * .012); }, { passive: false });
  motionButton.addEventListener('click', () => {
    auto = !auto; motionButton.textContent = auto ? 'Pause motion' : 'Resume motion'; motionButton.setAttribute('aria-pressed', String(auto));
  });
  resetButton.addEventListener('click', () => { target.set(0, 0, 0); yaw = .5; pitch = .18; distance = 15; });

  let clock = 0, last = 0;
  function render(ms) {
    frame = requestAnimationFrame(render);
    if (!visible || document.hidden || worldOpen) { last = ms; return; }
    const dt = Math.min((ms - last) / 1000, .1); last = ms;
    if (auto) clock += dt;
    const t = clock; time.value = t;
    if (auto && !pointers.size) yaw += dt * .06;
    centreV.lerp(target, .06);
    position.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(distance).add(centreV);
    camera.position.lerp(position, .1); camera.lookAt(centreV);
    starLayers.forEach((s, i) => { s.rotation.y = t * (.004 + i * .002); });
    clouds.forEach((c, i) => { c.material.rotation = t * (.01 + i * .004); });
    coreMesh.rotation.y = t * .3;
    notes.forEach(n => {
      const d = n.userData, a = d.ph + t * d.s;
      n.position.set(Math.cos(a) * d.r, Math.sin(t * .7 + d.ph) * .38, Math.sin(a) * d.r);
      n.rotation.set(d.tilt + t * .5, -a + Math.PI / 2, Math.sin(t + d.ph) * .6);
    });
    for (let i = 0; i < flies; i++) {
      const d = flyData[i], a = d.ph + t * d.s;
      flyPos[i * 3] = Math.cos(a) * d.r; flyPos[i * 3 + 1] = d.y * .9 + Math.sin(t + d.ph) * .08; flyPos[i * 3 + 2] = Math.sin(a) * d.r * (.8 + .2 * Math.sin(d.ph));
    }
    flyGeo.attributes.position.needsUpdate = true;
    r1.g.rotation.y = t * .32; r2.g.rotation.x = t * .5; r3.g.rotation.z = t * .78;
    [r1, r2, r3].forEach((r, i) => { r.bead.scale.setScalar(.085 + Math.sin(t * 2 + i) * .02); });
    scream.forEach((m, i) => {
      const ph = ((t - i * .25) % 6.5) / 2.6;
      if (ph >= 0 && ph < 1) { m.visible = true; m.scale.setScalar(1.7 + ph * 9); m.material.opacity = (1 - ph) * .55; m.quaternion.copy(camera.quaternion); } else m.visible = false;
    });
    artifacts.forEach(a => {
      const d = a.userData; a.rotation.x = t * d.sp; a.rotation.y = t * d.sp * 1.3;
      a.position.y = d.base.y + Math.sin(t * .5 + d.ph) * .5;
    });
    farWorlds.forEach((w, i) => { w.rotation.y = t * (.05 + i * .02); });
    orbs.forEach(o => {
      const d = o.userData; d.hover += ((hovered === o ? 1 : 0) - d.hover) * .15;
      o.position.y = d.pos.y + Math.sin(t * .6 + d.ph) * .18;
      o.scale.setScalar(d.base * (1 + d.hover * .35) * (1 + Math.sin(t * 1.4 + d.ph) * .03));
      o.rotation.y = d.being ? 0 : t * .1;
      if (d.being && frame % 3 === 0) drawBeing(d, t);
    });
    renderer.render(scene, camera);
  }
  camera.position.set(0, 2.5, 15);
  frame = requestAnimationFrame(render);
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault(); cancelAnimationFrame(frame); clearInterval(poll);
    status.textContent = '3D paused on this device. The moments below still work.';
  });
}
start().catch(() => { status.textContent = '3D is unavailable on this device. The moments below still work.'; });
