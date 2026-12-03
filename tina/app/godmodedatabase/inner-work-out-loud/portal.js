export function installPortal(doc) {
  const script = [...doc.scripts].find(node => node.textContent.includes('function drawPulse'));
  const panel = doc.querySelector('#indra-fast section');
  if (!script || !panel) return false;

  const source = script.textContent;
  const patches = [
    ['let pulseStarted = -Infinity;', `let pulseStarted = -Infinity;
let portalFlight = null;
const portalButton = panel.querySelector('[data-portal]');
function travel(home = false) {
  const point = positions[selected];
  const zoom = home ? 1 : 1.65;
  const multiplier = zoom / camera.zoom;
  const xOffset = point[0] - width/2 - camera.panX;
  const yOffset = point[1] - height*.49 - camera.panY;
  const target = [zoom, home ? 0 : -xOffset * multiplier, home ? 0 : -yOffset * multiplier];
  const initial = [camera.zoom, camera.panX, camera.panY];
  if(reduce.matches) {
    [camera.zoom,camera.panX,camera.panY] = target;
    wake();
    return;
  }
  portalFlight = {start:performance.now(),initial,target};
  quietUntil=performance.now()+2600;
  wake();
}
portalButton.addEventListener('click', () => travel());
el.addEventListener('keydown', event => {
  if(event.key==='Escape') { event.preventDefault(); travel(true); }
});
`],
    ['selected=i;if(i', 'selected=i;portalButton.hidden=i===0;if(i'],
    ['if(enabled && !fingers.size && t>quietUntil', 'if(!portalFlight && enabled && !fingers.size && t>quietUntil'],
    ['last=t;if(enabled', `last=t;
if(portalFlight) {
  const {start,initial,target}=portalFlight;
  const progress=Math.min(1,(t-start)/620);
  const eased=1-(1-progress)**3;
  [camera.zoom,camera.panX,camera.panY]=initial.map((value,index)=>value+(target[index]-value)*eased);
  if(progress===1)portalFlight=null;
}
if(enabled`],
    ["space.addEventListener('pointerdown',e=>{", "space.addEventListener('pointerdown',e=>{portalFlight=null;"],
    ["space.addEventListener('wheel',e=>{", "space.addEventListener('wheel',e=>{portalFlight=null;"],
    ["addEventListener('click',()=>{Object.assign(camera", "addEventListener('click',()=>{portalFlight=null;Object.assign(camera"],
    ['if(enabled)wake();}', 'if(enabled||portalFlight)wake();}'],
  ];
  if (patches.some(([needle]) => !source.includes(needle))) return false;

  const focus = doc.createElement('button');
  focus.type = 'button';
  focus.hidden = true;
  focus.dataset.portal = '';
  focus.textContent = 'Enter memory';
  panel.append(focus);
  script.textContent = patches.reduce((body, [needle, replacement]) =>
    body.replace(needle, replacement), source);
  doc.title = 'The Living Memory Web · Version Seven';
  const heading = [...doc.querySelectorAll('h2,h3')].find(node => node.textContent.startsWith('Version 6 ·'));
  if (heading) heading.textContent = 'Version 7 · The Memory Portal';
  return true;
}
