const stage = document.querySelector('#v9-stage');
const choices = document.querySelector('#v9-memories');
const detail = document.querySelector('#v9-detail');
const evidence = document.querySelector('#v9-evidence');
const status = document.querySelector('#v9-status');
const orbitButton = document.querySelector('#v9-orbit');
const soundButton = document.querySelector('#v9-sound');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const records = [
  ['Traveling Light', 'The complete joke and pointer, with links to the belief and purpose that emerged.', 0xf9c574, -4, 0.8, 1],
  ['Faith is trust', 'A belief linked to its source and to the purpose of helping people awaken and grow.', 0xf9aacf, 3.6, 2.1, 0.5],
  ['Roles and Nuance', 'What a line did in the moment and the different meanings it held.', 0x6cf2dc, 2.7, -1.9, 2],
  ['One Mind', 'A teaching about unity consciousness and the Unifier.', 0xafadff, -2.6, -2.3, -1.8],
  ['Parallel Change', 'How older and newer versions connect while preserving access and history.', 0x79bdfd, .5, 2.9, -2.6],
];
let selected = 0;
let audio;
let audible = false;
let sceneControls;
function chime(index) {
  if (!audible || audio?.state !== 'running') return;
  const time = audio.currentTime;
  [1, 1.5, 2].forEach((ratio, i) => {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    const start = time + i * .055;
    tone.type = i === 0 ? 'sine' : 'triangle';
    tone.frequency.value = [196, 220, 261.63, 293.66, 329.63][index] * ratio;
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(.035 / (i + 1), start + .06);
    gain.gain.exponentialRampToValueAtTime(.001, start + .6);
    tone.connect(gain).connect(audio.destination);
    tone.start(start);
    tone.stop(start + .61);
  });
}
function select(index, interactive = true) {
  selected = index;
  detail.textContent = records[index][1];
  evidence.hidden = index !== 0;
  [...choices.children].forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  if (interactive) {
    sceneControls?.focus(index);
    chime(index);
  }
}
records.forEach(([label], index) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.addEventListener('click', () => select(index));
  choices.append(button);
});
select(0, false);
soundButton.addEventListener('click', async () => {
  if (!audible) {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      audio ||= new Audio();
      await audio.resume();
    } catch {
      soundButton.textContent = 'Sound unavailable';
      return;
    }
  }
  audible = !audible;
  soundButton.textContent = audible ? 'Sound on' : 'Sound off';
  soundButton.setAttribute('aria-pressed', String(audible));
  if (audible) chime(selected);
});
orbitButton.hidden = true;
const resetButton = document.querySelector('#v9-reset');
resetButton.hidden = true;
resetButton.addEventListener('click', () => sceneControls?.reset());

async function startScene() {
  const { WebGLRenderer, Scene, PerspectiveCamera, Group, Color, Vector2, Vector3,
    SphereGeometry, Mesh, MeshPhysicalMaterial, TorusGeometry, MeshBasicMaterial,
    BufferGeometry, Float32BufferAttribute, Points, PointsMaterial, Line, LineBasicMaterial,
    CatmullRomCurve3, AmbientLight, PointLight, Raycaster, ACESFilmicToneMapping
  } = await import('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js');
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  stage.append(renderer.domElement);
  const view = new Scene();
  const camera = new PerspectiveCamera(43, 1, .1, 100);
  const world = new Group();
  view.add(world, new AmbientLight(0xf4daff, 1.4));
  const lamp = new PointLight(0xffd2a1, 115);
  lamp.position.set(-3, 4, 5);
  view.add(lamp);
  const sphere = new SphereGeometry(1, 24, 16);
  const nucleus = new Mesh(sphere, new MeshPhysicalMaterial({color:0xffcb79, emissive:0xf88522, emissiveIntensity:.9, roughness:.22, clearcoat:1}));
  nucleus.scale.setScalar(.82);
  world.add(nucleus);
  const rings = [1.45,1.75,2.04].map((r,i) => {
    const ring = new Mesh(new TorusGeometry(r,.016,6,88),new MeshBasicMaterial({color:0xf8cc82,transparent:true,opacity:.72}));
    ring.rotation.set(.42+i*.62,.8-i*.45,.2+i*.9);
    world.add(ring);
    return ring;
  });
  const stars = [];
  for (let i=0;i<740;i++) stars.push((Math.random()-.5)*60,(Math.random()-.5)*46,(Math.random()-.65)*50);
  const starGeometry = new BufferGeometry().setAttribute('position',new Float32BufferAttribute(stars,3));
  view.add(new Points(starGeometry,new PointsMaterial({color:0xd6c9f9,size:.08,transparent:true,opacity:.7})));
  const nodes = [];
  const trails = [];
  records.forEach(([, ,color,x,y,z],i) => {
    const node = new Mesh(sphere,new MeshPhysicalMaterial({color,emissive:color,emissiveIntensity:.22,roughness:.22,clearcoat:1}));
    node.position.set(x,y,z);
    node.userData.index=i;
    nodes.push(node);
    world.add(node);
    const end = node.position.clone();
    const curve = new CatmullRomCurve3([new Vector3(), end.clone().multiplyScalar(.28).add(new Vector3(0,.35,.25)),end.clone().multiplyScalar(.65).add(new Vector3(.2,-.38,-.26)),end]);
    const line = new Line(new BufferGeometry().setFromPoints(curve.getPoints(36)),new LineBasicMaterial({color,transparent:true,opacity:.48}));
    const pulse = new Mesh(sphere,new MeshBasicMaterial({color}));
    pulse.scale.setScalar(.065);
    trails.push({curve,line,pulse});
    world.add(line,pulse);
  });
  const pointers = new Map();
  const ray = new Raycaster();
  const pointer = new Vector2();
  const center = new Vector3();
  const target = new Vector3();
  let yaw=0,pitch=0,distance=13,orbit=!reduced,visible=true,moved=false,frame=0;
  function resize() {
    const w=stage.clientWidth,h=stage.clientHeight;
    if (!w || !h) return;
    camera.aspect=w/h;
    camera.fov=w/h<1.2?59:43;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  new IntersectionObserver(([entry])=>{visible=entry.isIntersecting}).observe(stage);
  function zoom(value) {distance=Math.max(5,Math.min(24,distance+value))}
  const canvas=renderer.domElement;
  const gap=()=>{const [a,b]=pointers.values();return Math.hypot(a.x-b.x,a.y-b.y)};
  canvas.addEventListener('pointerdown',event=>{
    canvas.setPointerCapture(event.pointerId);
    if (!pointers.size) moved=false;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY,startX:event.clientX,startY:event.clientY});
  });
  canvas.addEventListener('pointermove',event=>{
    const p=pointers.get(event.pointerId);
    if (!p) return;
    const oldGap=pointers.size===2?gap():0;
    const dx=event.clientX-p.x,dy=event.clientY-p.y;
    p.x=event.clientX;p.y=event.clientY;
    if (pointers.size===2) {zoom((oldGap-gap())*.035);moved=true;return}
    if (pointers.size!==1||Math.hypot(p.x-p.startX,p.y-p.startY)<5&&!moved) return;
    moved=true;
    if(event.shiftKey){target.x-=dx*.018;target.y+=dy*.018}
    else {yaw-=dx*.006;pitch=Math.max(-1.3,Math.min(1.3,pitch+dy*.006))}
  });
  canvas.addEventListener('pointerup',event=>{
    pointers.delete(event.pointerId);
    if(moved) return;
    const rect=canvas.getBoundingClientRect();
    pointer.set(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height);
    ray.setFromCamera(pointer,camera);
    const hit=ray.intersectObjects(nodes)[0];
    if(hit) select(hit.object.userData.index);
  });
  canvas.addEventListener('pointercancel',event=>pointers.delete(event.pointerId));
  canvas.addEventListener('wheel',event=>{event.preventDefault();zoom(event.deltaY*.011)},{passive:false});
  function orbitState() {
    orbitButton.textContent=orbit?'Pause orbit':'Resume orbit';
    orbitButton.setAttribute('aria-pressed',String(orbit));
  }
  orbitButton.hidden=false;
  resetButton.hidden=false;
  orbitState();
  orbitButton.addEventListener('click',()=>{orbit=!orbit;orbitState()});
  sceneControls={
    focus(i){target.copy(nodes[i].position).multiplyScalar(.6);distance=9},
    reset(){target.set(0,0,0);yaw=0;pitch=0;distance=13}
  };
  const position=new Vector3();
  function render(ms) {
    frame=requestAnimationFrame(render);
    if(!visible||document.hidden) return;
    const t=ms*.001;
    if(orbit&&!pointers.size) yaw+=.0014;
    center.lerp(target,reduced?1:.06);
    position.set(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).multiplyScalar(distance).add(center);
    camera.position.lerp(position,reduced?1:.09);
    camera.lookAt(center);
    rings.forEach((ring,i)=>{if(!reduced)ring.rotation.z=t*(.11+i*.025)});
    nodes.forEach((node,i)=>{
      node.scale.setScalar((i===selected?.47:.34)+(reduced?0:Math.sin(t*1.8+i)*.035));
      trails[i].line.material.opacity=i===selected?.85:.32;
      trails[i].pulse.position.copy(trails[i].curve.getPoint(reduced?.65:(t*.24+i*.17)%1));
    });
    renderer.render(view,camera);
  }
  camera.position.set(0,0,13);
  frame=requestAnimationFrame(render);
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault();
    cancelAnimationFrame(frame);
    status.textContent='3D paused. The memory controls are still available.';
  });
}
startScene().catch(()=>{status.textContent='3D is unavailable on this device. Explore the memories with the buttons above.'});
