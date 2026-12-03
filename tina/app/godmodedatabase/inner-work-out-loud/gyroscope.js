const orbitCode = `
const orbitPaths = [0.18, 1.15, 2.13].map((tilt, index) =>
  Array.from({length: 49}, (_, step) => {
    const angle = step * Math.PI / 24, radius = 1.46 + index * .26;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius * .54;
    return [x * Math.cos(tilt) - y * Math.sin(tilt),
      x * Math.sin(tilt) + y * Math.cos(tilt), Math.sin(angle) * radius * .8];
  }));
const orbitPoint = [0, 0, 0, 0];
let pulseStarted = -Infinity;

function drawGyroscope(project) {
  orbitPaths.forEach((vertices, index) => {
    for (const front of [false, true]) {
      ctx.beginPath();
      let previous = null;
      for (const vertex of vertices) {
        project(vertex, orbitPoint);
        if ((orbitPoint[2] >= 0) !== front) { previous = null; continue; }
        if (!previous) ctx.moveTo(orbitPoint[0], orbitPoint[1]);
        else ctx.lineTo(orbitPoint[0], orbitPoint[1]);
        previous = vertex;
      }
      ctx.strokeStyle = front ? 'rgba(255,201,109,.56)' : 'rgba(196,135,71,.19)';
      ctx.lineWidth = front ? 1.3 : .8;
      ctx.stroke();
    }
    const marker = vertices[Math.floor((clock * .012 + index * 13) % 48)];
    project(marker, orbitPoint);
    ctx.fillStyle = '#ffe5a5';
    ctx.beginPath();
    ctx.arc(orbitPoint[0], orbitPoint[1], orbitPoint[2] > 0 ? 2.1 : 1.3, 0, Math.PI * 2);
    ctx.fill();
  });
  const [x, y] = positions[0];
  const radius = Math.max(19, Math.min(43, width * .06));
  const halo = ctx.createRadialGradient(x,y,1,x,y,radius);
  halo.addColorStop(0,'rgba(255,220,144,.82)');
  halo.addColorStop(.32,'rgba(239,158,61,.24)');
  halo.addColorStop(1,'rgba(239,158,61,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(x-radius,y-radius,radius*2,radius*2);
}

function drawPulse(time, from, to) {
  const progress = (time - pulseStarted) / 760;
  if (progress < 0 || progress > 1) return;
  ctx.lineCap = 'round';
  for (let layer = 0; layer < 2; layer++) {
    ctx.beginPath();
    for (let step = 0; step <= 16; step++) {
      const t = Math.max(0, progress - .24 + step * .015);
      const bend = Math.sin(t * Math.PI);
      const x = from[0] + (to[0]-from[0])*t + bend*6;
      const y = from[1] + (to[1]-from[1])*t - bend*7 +
        Math.sin(t*39-time*.026)*bend*(layer ? 2 : 4);
      if (step) ctx.lineTo(x,y); else ctx.moveTo(x,y);
    }
    ctx.strokeStyle = layer ? '#d4fff8' : 'rgba(49,236,214,.35)';
    ctx.lineWidth = layer ? 1.4 : 7;
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}
`;

export function installGyroscope(doc) {
  const script = [...doc.scripts].find(node => node.textContent.includes('const occupied=[]'));
  const original = script?.textContent ?? '';
  const patches = [
    ['function choose(i){selected=i;', orbitCode + 'function choose(i){selected=i;if(i && enabled && !reduce.matches)pulseStarted=performance.now();'],
    ['const loc=positions;loc.forEach', 'drawGyroscope(project);const loc=positions;loc.forEach'],
    ["'rgba(246,156,220,.86)':'rgba(140,174,243,.43)'", "'rgba(99,250,224,.8)':'rgba(119,158,174,.30)'"],
    ['const occupied=[];', 'if(enabled && selected)drawPulse(t,loc[data[selected][4]],loc[selected]);const occupied=[];'],
    ["i===selected?'#ff9bd9':'rgba(171,207,255,.7)'", "i===0?'#fff3bc':i===selected?'#b8fff2':'rgba(148,224,221,.76)'"],
    ['const dt=Math.min(40,t-(last||t));', 
      'if(enabled && !fingers.size && t>quietUntil && t-pulseStarted>760 && last && t-last<31){wake();return;}const dt=Math.min(40,t-(last||t));'],
  ];
  if (patches.some(([source]) => !original.includes(source))) return false;
  script.textContent = patches.reduce((body,[source,replacement]) =>
    body.replace(source,replacement),original);
  doc.title = 'The Living Memory Web · Version Six';
  const heading = [...doc.querySelectorAll('h2,h3')].find(node => node.textContent === 'Version 5');
  if (heading) heading.textContent = 'Version 6 · Codex and Juicy’s First Web';
  const style = doc.createElement('style');
  style.textContent = `
    #indra-fast .space {background:radial-gradient(ellipse at 49% 46%,#242139 0%,#101a2a 40%,#070b15 78%)}
    #indra-fast [data-point][aria-pressed="true"] {color:#fff2ca;border-color:#c99450;background:#242635}
  `;
  doc.head.append(style);
  return true;
}
