const frame=document.querySelector('#v10-frame');
const art=frame.querySelector('img');
const canvas=frame.querySelector('canvas');
const ctx=canvas.getContext('2d');
const detail=document.querySelector('#v10-detail');
const soundButton=document.querySelector('#v10-sound');
const motionButton=document.querySelector('#v10-motion');
const buttons=[...document.querySelectorAll('[data-world]')];
const worlds=[
 [1,50,50,'The whole web surrounds one gold nucleus. Choose a world to travel closer.'],
 [2.1,20,33,'Lotus library · A doorway into stories, books, and the moments they came from.'],
 [2.05,97,49,'Mountain world · Turquoise light traces connections through a world inside one orb.'],
 [1.78,54,38,'Golden nexus · The gyroscope wraps the central experience as its other worlds gather around it.']
];
let focus=0, audio, sound=false, visible=true;
const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
let motion=!reduce, gsap;
import('https://cdn.jsdelivr.net/npm/gsap@3.15.1/index.js').then(m=>{gsap=m.gsap??m.default}).catch(()=>{});
function chime(index){
 if(!sound||audio?.state!=='running')return;
 const base=[196,261.63,220,329.63][index];
 [1,1.5,2,2.5].forEach((ratio,i)=>{
  const start=audio.currentTime+i*.07;
  const osc=audio.createOscillator(),gain=audio.createGain();
  osc.frequency.value=base*ratio;
  gain.gain.setValueAtTime(.001,start);
  gain.gain.exponentialRampToValueAtTime(.043/(i+1),start+.055);
  gain.gain.exponentialRampToValueAtTime(.001,start+.72);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);osc.stop(start+.73);
 });
}
function select(index){
 focus=index;
 const [scale,x,y,text]=worlds[index];
 const tx=(50-x)*(scale-1),ty=(50-y)*(scale-1);
 if(gsap&&motion) gsap.to(art,{scale,xPercent:tx,yPercent:ty,duration:1.4,ease:'power3.inOut',overwrite:true});
 else {
  art.style.transition=motion?'transform 1.4s cubic-bezier(.2,.65,.25,1)':'none';
  art.style.transform=`translate(${tx}%,${ty}%) scale(${scale})`;
 }
 detail.textContent=text;
 buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(index===i)));
 chime(index);
}
buttons.forEach((button,i)=>button.addEventListener('click',()=>select(i)));
soundButton.addEventListener('click',async()=>{
 try {
  if(!sound){
   const Audio=window.AudioContext||window.webkitAudioContext;
   audio||=new Audio();await audio.resume();
  }
  sound=!sound;soundButton.textContent=sound?'Sound on':'Sound off';
  soundButton.setAttribute('aria-pressed',String(sound));chime(focus);
 }catch{soundButton.textContent='Sound unavailable'}
});
function showMotion(){
 motionButton.textContent=motion?'Pause motion':'Resume motion';
 motionButton.setAttribute('aria-pressed',String(motion));
}
showMotion();
motionButton.addEventListener('click',()=>{motion=!motion;showMotion();if(!motion){gsap?.killTweensOf(art);select(focus)}});
if(ctx){
 new ResizeObserver(()=>{
  const dpr=Math.min(devicePixelRatio,1.5);
  canvas.width=Math.round(frame.clientWidth*dpr);
  canvas.height=Math.round(frame.clientHeight*dpr);
 }).observe(frame);
 new IntersectionObserver(([entry])=>{visible=entry.isIntersecting}).observe(frame);
 const colors=['#ffc76b','#ff82be','#72fbe6'];
 const ribbons=[
  [[.02,.15],[.32,.21],[.44,.49],[.56,.37]],
  [[.54,.38],[.70,.28],[.76,.49],[.95,.43]],
  [[.51,.43],[.55,.73],[.67,.80],[.91,.69]]
 ];
 function render(ms){
  requestAnimationFrame(render);
  if(!visible||document.hidden)return;
  const w=canvas.width,h=canvas.height,t=motion?ms*.001:0;
  ctx.clearRect(0,0,w,h);
  if(focus!==0)return;
  ribbons.forEach((points,i)=>{
   ctx.strokeStyle=colors[i];ctx.shadowColor=colors[i];ctx.shadowBlur=11;
   ctx.lineWidth=1.3;ctx.globalAlpha=.34;
   const [a,b,c,d]=points;
   ctx.beginPath();ctx.moveTo(a[0]*w,a[1]*h);
   ctx.bezierCurveTo(b[0]*w,(b[1]+Math.sin(t+i)*.013)*h,c[0]*w,c[1]*h,d[0]*w,d[1]*h);ctx.stroke();
   const u=(t*.14+i*.22)%1,v=1-u;
   const val=j=>v**3*a[j]+3*v*v*u*b[j]+3*v*u*u*c[j]+u**3*d[j];
   ctx.fillStyle=colors[i];ctx.globalAlpha=.8;ctx.beginPath();ctx.arc(val(0)*w,val(1)*h,3,0,2*Math.PI);ctx.fill();
  });
  ctx.shadowBlur=0;ctx.globalAlpha=1;
 }
 requestAnimationFrame(render);
}
