const el=id=>document.getElementById('v11-'+id);
const stage=el('stage'), detail=el('detail');
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const cadence={hold:.36,arrival:1.52,bloom:1.86};
let audio, sound=false, view, entering=false;
let gsap;
import('https://cdn.jsdelivr.net/npm/gsap@3.15.1/index.js').then(m=>gsap=m.gsap??m.default).catch(()=>{});
const chord=(notes,at)=>{
 if(!sound||audio?.state!=='running')return;
 notes.forEach((note,i)=>{
  const tone=audio.createOscillator(),gain=audio.createGain();
  const start=at+i*.07;
  tone.type=i===0?'sine':'triangle';tone.frequency.value=note;
  gain.gain.setValueAtTime(.001,start);
  gain.gain.exponentialRampToValueAtTime(.036/(i+1),start+.12);
  gain.gain.exponentialRampToValueAtTime(.001,start+.95);
  tone.connect(gain).connect(audio.destination);tone.start(start);tone.stop(start+1);
 });
};
el('sound').onclick=async()=>{
 try{
  if(!sound){const Audio=window.AudioContext||window.webkitAudioContext;audio||=new Audio();await audio.resume()}
  sound=!sound;
  el('sound').textContent=sound?'Sound on':'Sound off';
  el('sound').setAttribute('aria-pressed',String(sound));
  if(sound)chord([196,293.66],audio.currentTime);
 }catch{el('sound').textContent='Sound unavailable'}
};
async function build(){
 const T=await import('https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js');
 const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'low-power'});
 renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));
 renderer.toneMapping=T.ACESFilmicToneMapping;
 const canvas=renderer.domElement;canvas.hidden=true;stage.append(canvas);
 const scene=new T.Scene();scene.background=new T.Color(0x160c2b);scene.fog=new T.FogExp2(0x160c2b,.036);
 const camera=new T.PerspectiveCamera(58,1,.1,60);camera.rotation.order='YXZ';
 const position=new T.Vector3(0,1.55,7.2);
 camera.position.copy(position);
 let yaw=0, active=false, visible=true;
 scene.add(new T.HemisphereLight(0xffcbea,0x154649,1.7));
 const lamp=new T.PointLight(0xffaa72,75,24);lamp.position.set(0,4,0);scene.add(lamp);
 const teal=new T.PointLight(0x63f4db,48,18);teal.position.set(0,2,-9);scene.add(teal);
 const wood=new T.MeshStandardMaterial({color:0x352039,roughness:.55});
 const gold=new T.MeshStandardMaterial({color:0xd79549,metalness:.54,roughness:.27,emissive:0x432313});
 const floor=new T.MeshStandardMaterial({color:0x231630,roughness:.42,metalness:.22});
 const books=[0xaf6088,0x266064,0x93584e,0x645985,0xd5a058].map(color=>new T.MeshStandardMaterial({color,roughness:.72}));
 const boxGeo=new T.BoxGeometry(1,1,1);
 function box(x,y,z,w,h,d,material){
  const obj=new T.Mesh(boxGeo,material);obj.position.set(x,y,z);obj.scale.set(w,h,d);scene.add(obj);return obj;
 }
 box(0,-.1,-4,17,.2,29,floor);
 box(0,5.6,-4,17,.2,29,wood);
 box(-8,2.7,-4,.2,5.6,29,wood);box(8,2.7,-4,.2,5.6,29,wood);
 for(let bay=0;bay<7;bay++){
  const z=4-bay*3.4;
  for(const sign of [-1,1]){
   const x=sign*6.4;
   box(x,2.25,z,1.4,4.5,2.8,wood);
   for(let shelf=0;shelf<5;shelf++){
    const y=.44+shelf*.77;
    box(x-sign*.09,y,z,1.55,.06,2.85,gold);
    for(let j=0;j<10;j++)box(x-sign*.72,y+.28,z-1.15+j*.24,.44,.4+((j*7+bay)%5)*.043,.18,books[(j+bay+shelf)%5]);
   }
  }
 }
 for(let i=0;i<7;i++){
  const ring=new T.Mesh(new T.TorusGeometry(4,.026,5,70,Math.PI),gold);
  ring.position.set(0,1.25,5-i*3.4);scene.add(ring);
  box(-4,1.2,5-i*3.4,.055,2.4,.055,gold);box(4,1.2,5-i*3.4,.055,2.4,.055,gold);
 }
 const portal=new T.Mesh(new T.PlaneGeometry(7,4),new T.MeshBasicMaterial({color:0x814b75,side:T.DoubleSide}));
 portal.position.set(0,2.15,8.9);scene.add(portal);
 new T.TextureLoader().load('https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-ten-worlds.jpg',tex=>{
  tex.colorSpace=T.SRGBColorSpace;portal.material.color.set(0xffffff);portal.material.map=tex;portal.material.needsUpdate=true;
 },undefined,()=>{});
 const petalGeo=new T.SphereGeometry(.14,9,6);
 const lotus=new T.MeshStandardMaterial({color:0xf89fcd,emissive:0xa13370,emissiveIntensity:.7});
 for(let i=0;i<12;i++)for(let j=0;j<7;j++){
  const a=j*Math.PI*2/7,obj=new T.Mesh(petalGeo,lotus);
  obj.position.set((i%2?1:-1)*1.8+Math.sin(a)*.15,.13,-i*1.6+5+Math.cos(a)*.15);
  obj.scale.set(.56,.42,1.3);obj.rotation.y=a;scene.add(obj);
 }
 function resize(){
  const w=stage.clientWidth,h=stage.clientHeight;if(!w||!h)return;
  renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();
 }
 new ResizeObserver(resize).observe(stage);resize();
 new IntersectionObserver(([entry])=>visible=entry.isIntersecting).observe(stage);
 function move(steps){
  position.x=T.MathUtils.clamp(position.x-Math.sin(yaw)*steps,-4.9,4.9);
  position.z=T.MathUtils.clamp(position.z-Math.cos(yaw)*steps,-16,7.35);
 }
 let drag=null;
 canvas.addEventListener('pointerdown',e=>{canvas.setPointerCapture(e.pointerId);drag=e.clientX});
 canvas.addEventListener('pointermove',e=>{if(drag===null)return;yaw-=(e.clientX-drag)*.007;drag=e.clientX});
 for(const event of ['pointerup','pointercancel'])canvas.addEventListener(event,()=>drag=null);
 function render(){
  requestAnimationFrame(render);
  if(!active||!visible||document.hidden)return;
  camera.position.lerp(position,reduced?1:.11);
  camera.rotation.y=yaw;
  renderer.render(scene,camera);
 }
 render();
 return {
  enter(){
   active=true;canvas.hidden=false;
   camera.position.set(0,1.55,7.2);position.copy(camera.position);yaw=0;
   lamp.intensity=45;
   if(gsap&&!reduced)gsap.to(lamp,{intensity:75,duration:.7,delay:cadence.bloom-cadence.arrival});
   else lamp.intensity=75;
  },
  leave(){active=false;canvas.hidden=true},
  move, turn(n){yaw+=n}
 };
}
el('enter').onclick=async()=>{
 if(entering)return;
 entering=true;el('enter').disabled=true;
 try{
  view||=await build();
  detail.textContent='A quiet beat. Then the library opens.';
  const soundAt=audio?.currentTime;
  if(soundAt!==undefined){
   chord([196],soundAt+cadence.hold);
   chord([261.63,392,523.25],soundAt+cadence.arrival);
  }
  if(!reduced) await new Promise(resolve=>setTimeout(resolve,cadence.arrival*1000));
  view.enter();
  el('enter').hidden=true;
  for(const id of ['back','forward','left','right'])el(id).hidden=false;
  detail.textContent='Follow the lotus lights between the shelves. Turn around to see the memory web through the doorway.';
  el('forward').focus();
 }catch{
  detail.textContent='The 3D library is unavailable on this device. The concept view is still here.';
 }finally{entering=false;el('enter').disabled=false}
};
el('back').onclick=()=>{
 view?.leave();
 for(const id of ['back','forward','left','right'])el(id).hidden=true;
 el('enter').hidden=false;el('enter').focus();
 detail.textContent='Back at the whole web.';
};
el('forward').onclick=()=>view?.move(1.25);
el('left').onclick=()=>view?.turn(.43);
el('right').onclick=()=>view?.turn(-.43);
