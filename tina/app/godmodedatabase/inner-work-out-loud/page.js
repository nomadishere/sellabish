import { installVersionEleven } from "./version-eleven.js?v=1";
import { installVersionNineOne } from "./version-nine-one.js?v=2";
import { installVersionTen } from "./version-ten.js?v=1";
import { installVersionNine } from "./version-nine.js?v=2";
import { addSceneLab } from "./scene-lab.js?v=addons";

import { addResearch } from "./research.js";

import { installPortal } from './portal.js';
import { installGyroscope } from './gyroscope.js';

const origin = 'https://cstozxwrwbaufyzbetba.supabase.co';
const key = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const bucket = 'inner-work-out-loud';
const sessionKey = 'godmode_session_v1';
const gate = document.querySelector('#gate');
const status = document.querySelector('#status');
const page = document.querySelector('#page');
const retry = document.querySelector('#retry');
const parameters = new URLSearchParams(location.search);
const rewindParam = parameters.get('rewind') || (parameters.get('version') ? null : '2026-12-09');
const topLines = {'2026-12-09': 'Guru funny mode: sticky notes, cousin finders and a good scream, the call Woz does not want to lose'};
const decemberFive = rewindParam === '2026-12-05';
const decemberSeven = rewindParam === '2026-12-07';
const dayLabel = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
const rewindDays = ['2026-12-11','2026-12-10','2026-12-09','2026-12-08','2026-12-07','2026-12-06','2026-12-05','2026-12-04','2026-12-03','2026-12-02','2026-12-01','2026-11-30','2026-11-29','2026-11-28','2026-11-27','2026-11-26'];
const extraDay = rewindDays.includes(rewindParam) && !['2026-12-05','2026-12-07'].includes(rewindParam) ? rewindParam : null;
const homeDay = extraDay || (decemberSeven ? '2026-12-07' : '2026-12-05');
const requestedMoment = (decemberFive || decemberSeven || extraDay) && /^[1-9]\d{0,8}$/.test(parameters.get('moment') ?? '')
  ? Number(parameters.get('moment')) : null;

function session() {
  try {
    return JSON.parse(localStorage.getItem(sessionKey));
  } catch {
    return null;
  }
}

async function accessToken() {
  const renew = async () => {
    const saved = session();
    if (!saved?.a) return null;
    if (saved.e > Date.now() / 1000 + 30) return saved.a;
    if (!saved.r) return null;

    const response = await fetch(origin + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: saved.r }),
    });
    if (session()?.a !== saved.a) return session()?.a ?? null;
    if (!response.ok) return null;

    const next = await response.json();
    if (session()?.a !== saved.a) return session()?.a ?? null;
    localStorage.setItem(sessionKey, JSON.stringify({
      a: next.access_token, r: next.refresh_token, e: next.expires_at,
    }));
    return next.access_token;
  };

  return navigator.locks ? navigator.locks.request(sessionKey, renew) : renew();
}

async function load() {
  retry.disabled = true;
  status.textContent = 'Checking your God Mode session…';
  try {
    const token = await accessToken();
    if (!token) {
      status.textContent = 'Sign in to God Mode, then return here.';
      return;
    }

    const headers = { apikey: key, Authorization: 'Bearer ' + token };
    const storage = origin + '/storage/v1';
    const read = path => fetch(storage + '/object/authenticated/' + bucket + '/' + path, {
      headers, cache: 'no-store',
    });
    const [source, inventory] = await Promise.all([read('index.html'), read('manifest.json')]);
    if (!source.ok || !inventory.ok) {
      status.textContent = 'This page requires the owner’s God Mode login.';
      return;
    }

    const [html, manifest] = await Promise.all([source.text(), inventory.json()]);
    const paths = Object.keys(manifest.files).filter(path => path !== 'index.html');
    const signed = await fetch(storage + '/object/sign/' + bucket, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths, expiresIn: 3600 }),
      cache: 'no-store',
    });
    if (!signed.ok) throw new Error('Asset access failed');
    const assets = await signed.json();
    if (assets.length !== paths.length || assets.some(asset => !asset.signedURL)) {
      throw new Error('An archived asset is unavailable');
    }

    const urls = new Map(assets.map(asset => [asset.path, storage + asset.signedURL]));
    const markup = html.replace(/(?:images|twelve-ways)\/[a-z0-9-]+\.(?:jpg|png)/g,
      path => urls.get(path) ?? path);
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const noReferrer = doc.createElement('meta');
    noReferrer.name = 'referrer';
    noReferrer.content = 'no-referrer';
    doc.head.prepend(noReferrer);
    const versionRequest = new URLSearchParams(location.search).get('version');
    const v91 = versionRequest === '9.1' || (!versionRequest && new URLSearchParams(location.search).get('v91') !== 'off');
    const gyroscope = versionRequest !== '5' && installGyroscope(doc);
    if (gyroscope && versionRequest !== '6') installPortal(doc);
    const nav = doc.querySelector('nav');
    if (nav) {
      const brain = doc.createElement('a');
      brain.href = 'https://supabase.com/dashboard/project/cstozxwrwbaufyzbetba/editor/53022?schema=mini&filter=id%3Aeq%3A6';
      brain.textContent = 'God Brain experience';
      brain.className = 'nav-chip';
      nav.append(brain);
      const versions = doc.createElement('nav');
      versions.className = 'animation-version-row';
      versions.setAttribute('aria-label', 'Codex web animation versions');
      const label = doc.createElement('span');
      label.textContent = 'Codex web animation';
      versions.append(label);
      const archive = 'https://chatgpt.com/space/page_0b15d194404c819181b70955fb0ee24e';
      for (let number = 1; number <= 11; number += 1) {
        const link = doc.createElement('a');
        const url = new URL('./', location.href);
        if (number < 5) {
          link.href = archive + '#:~:text=' + encodeURIComponent('Version ' + number);
        } else if (number === 8) {
          link.href = new URL('version-ten-worlds.jpg', url).href;
          link.setAttribute('aria-label', 'V8 concept still');
        } else {
          if (number !== 7) url.searchParams.set('version', number);
          else url.searchParams.set('v91', 'off');
          if (rewindParam && number !== 7) url.searchParams.set('rewind', rewindParam);
          link.href = url.href;
        }
        if (number === 10) {
          const nine = doc.createElement('a');
          const nu = new URL('./', location.href);
          nu.searchParams.set('version', '9.1');
          if (rewindParam) nu.searchParams.set('rewind', rewindParam);
          nine.href = nu.href;
          nine.textContent = 'V9.1';
          nine.className = 'nav-chip';
          if (v91) { nine.classList.add('current'); nine.setAttribute('aria-current', 'page'); }
          versions.append(nine);
        }
        link.textContent = 'V' + number;
        link.className = 'nav-chip';
        if (!v91 && (versionRequest || '7') === String(number)) {
          link.classList.add('current');
          link.setAttribute('aria-current', 'page');
        }
        versions.append(link);
      }
      const style = doc.createElement('style');
      style.textContent = 'header nav.animation-version-row{display:flex;flex-wrap:nowrap;align-items:center;gap:.45rem;max-width:100%;overflow-x:auto;padding:.35rem .2rem .5rem;margin-top:.3rem} .animation-version-row>*{flex:none;white-space:nowrap} header .animation-version-row .nav-chip{min-width:44px;min-height:44px;justify-content:center;padding:.25rem .45rem} .animation-version-row span{color:#ffd1e8;font-size:.8rem}';
      doc.head.append(style);
      nav.after(versions);
    }
    const rewindNonce = crypto.randomUUID();
    if (!versionRequest || decemberFive || decemberSeven || extraDay || rewindParam === '2026-12-03') {
      const panel = doc.createElement('section');
      panel.setAttribute('aria-labelledby', 'december-rewind');
      const heading = doc.createElement('h2');
      heading.id = 'december-rewind';
      heading.textContent = extraDay ? dayLabel(extraDay) + ', 2026' : decemberSeven ? 'December 7, 2026' : decemberFive ? 'December 5, 2026' : 'December 3, 2026';
      const intro = doc.createElement('p');
      intro.textContent = extraDay ? dayLabel(extraDay) + ' moments, each shown with what it links to.' : decemberSeven ? 'December 7 moments, each shown with what it links to.' : decemberFive ? 'December 5 moments and open carryovers from December 3–4.' : 'December 4 · Inner Work, Out Loud';
      const tasks = doc.createElement('ol');
      for (const label of [
        'Read the halving ladder in order and agree on Level One.',
        'Verify original turns, then close books, moments and experiences.',
        'Verify Indra and Professor Indra with separate live receipts.',
        'Complete and verify God Brain 5.1 mappings in both directions.',
        'Review the Living Memory Web animation against the approved concept.',
        'Reconcile Codex, Claude and Tina closeout evidence.',
        'Review and approve the exact Agentic Work Upgrade revision.',
        'Verify current dispatch state and evidence of assignment release.'
      ]) {
        const item = doc.createElement('li');
        item.textContent = label;
        tasks.append(item);
      }
      const checklist = doc.createElement('a');
      checklist.href = 'https://chatgpt.com/space/page_09e569008c88819183edbc5fe2094200';
      checklist.textContent = 'Morning Closeout Checklist';
      const handoff = doc.createElement('li');
      handoff.textContent = 'Review Claude’s handoff before committing Indra’s closing method.';
      tasks.insertBefore(handoff, tasks.children[2]);
      const memoryStatus = doc.createElement('p');
      memoryStatus.id = 'december-rewind-status';
      memoryStatus.textContent = 'Connecting to God Brain moments…';
      const minutes = doc.createElement('div');
      minutes.id = 'december-rewind-memories';
      const rules = doc.createElement('style');
      rules.textContent = '#december-rewind-memories details{margin:.5rem 0;padding:.35rem .65rem;border:1px solid #545369;border-radius:.65rem} #december-rewind-memories summary{cursor:pointer;padding:.55rem 0} .rewind-wiring{max-height:18rem;max-width:100%;overflow:auto} .rewind-wiring th,.rewind-wiring td{padding:.5rem;vertical-align:top;overflow-wrap:anywhere;text-align:left}';
      rules.textContent += ".moment-v5{display:grid;gap:.8rem;color:var(--foreground)}\n.moment-v5 .viz-row{gap:.4rem}\n.moment-v5 .space{position:relative;isolation:isolate;height:clamp(470px,74vw,630px);overflow:hidden;touch-action:none;user-select:none;border-radius:1.1rem;background:radial-gradient(ellipse at 55% 44%,#21183c 0%,#141b33 39%,#080d1d 78%);color:#f9efff}\n.moment-v5 canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}\n.moment-v5 .point{position:absolute;left:0;top:0;max-width:min(14rem,34%);display:flex;align-items:center;gap:.36rem;padding:.22rem .36rem;border:1px solid transparent;border-radius:.4rem;background:rgba(12,17,35,.83);color:inherit;font-size:clamp(11px,1.85vw,14px);line-height:1.2;text-align:left;will-change:transform}\n.moment-v5 .point span{overflow-wrap:anywhere}\n.moment-v5 .point i{flex:none;width:.44rem;height:.44rem;border-radius:50%;background:var(--light,#a7ddff);box-shadow:0 0 .8rem var(--light,#a7ddff)}\n.moment-v5 .point[data-type=\"Call\"],.moment-v5 .point[data-type=\"Gestalt candidate\"]{--light:#ff93ce;font-weight:650}\n.moment-v5 .point[data-type=\"Snapshot\"],.moment-v5 .point[data-type=\"Nested experience\"]{--light:#ffdc99}\n.moment-v5 .point[data-type=\"Core word\"]{--light:#9df3da}\n.moment-v5 .point[data-type^=\"Future\"]{--light:#b8acf3}\n.moment-v5 .point[aria-pressed=true]{border-color:var(--light,#a7ddff);background:#252348}\n.moment-v5 section{display:grid;gap:.35rem;min-height:0}\n.moment-v5 .space{height:clamp(320px,62vw,490px)} .moment-v5 .controls{display:flex;gap:.5rem;flex-wrap:wrap} .moment-v5 .controls button{min-height:44px} .moment-v5 .point:focus-visible{outline:2px solid #fff}";
      rules.textContent += "\n.rewind-wiring-map{margin:1rem 0;color:#dbf0ff}\n.rewind-wiring-hub{display:table;margin:0 auto;padding:.5rem 1rem;border:1px solid #78bdff;border-radius:999px;background:#11355d;text-align:center}\n.rewind-wiring-trunk{width:2px;height:1rem;margin:auto;background:#75bdff}\n.rewind-wiring-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr));align-items:start;gap:1rem}\n#december-rewind-memories .rewind-wiring-card{margin:0;min-width:0;padding:.5rem .65rem;border:1px solid #5a9fe0;border-radius:1rem;background:#122a4a;box-shadow:0 .45rem 1.5rem #030e29}\n#december-rewind-memories .rewind-wiring-card summary{min-height:44px;color:#bde6ff}\n.rewind-wiring-card .rewind-wiring{max-height:18rem;overflow:scroll;scrollbar-gutter:stable;border-radius:.4rem;background:#0c2038}\n.rewind-wiring-card table{width:max-content;min-width:100%;border-collapse:collapse}\n.rewind-wiring-card th{position:sticky;top:0;background:#19395b;z-index:1}\n.rewind-wiring-card td:nth-child(2){max-width:23rem;white-space:normal}\n.rewind-edge{display:inline-flex;align-items:center;gap:.35rem;min-width:4rem;color:#c5e7ff;font-variant-numeric:tabular-nums}\n.rewind-edge i{display:block;width:2rem;height:var(--edge-size);background:#66b7ff;border-radius:999px}\n";
      rules.textContent += "\n.rewind-wiring-map{position:relative;isolation:isolate;padding-inline:.75rem}\n.rewind-wiring-hub,.rewind-wiring-cards{position:relative;z-index:1}\n.rewind-wiring-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0}\n.rewind-wiring-trunk{width:auto;height:28px;background:none}\n.rewind-wiring-cards{gap:1.65rem}\n.rewind-wiring-card .rewind-wiring{overflow:auto;scrollbar-gutter:auto;scrollbar-color:#78bdff #183252}\n.rewind-wiring-card .rewind-wiring[data-x=true]{overflow-x:scroll}\n.rewind-wiring-card .rewind-wiring[data-y=true]{overflow-y:scroll}\n.rewind-scroll-hint,.rewind-wiring-legend{margin:.25rem 0 .5rem;color:#bbe0ff;font-size:.85rem}\n";
      rules.textContent += "\n#december-rewind-memories .rewind-card-move{font:inherit;font-size:.82rem;min-height:44px;color:#cbe9ff;border:1px solid #5a9fe0;border-radius:.55rem;background:#19395b;padding:.3rem .7rem;cursor:grab;touch-action:none}\n#december-rewind-memories .rewind-card-move:active{cursor:grabbing}\n.rewind-wiring-card:has(.rewind-card-move:active){border-color:#e1f4ff!important}\n";
      rules.textContent += "\n.rewind-dates{display:flex;flex-wrap:wrap;gap:.5rem;margin-block:.4rem}.rewind-dates a{display:inline-flex;align-items:center;min-height:44px}.rewind-dates [aria-current=page]{font-weight:700}";
      doc.head.append(rules);
      const receiver = doc.createElement('script');
      receiver.textContent = mountV5.toString() + '\n(' + receiveRewind.toString() + ')(' +
        [location.origin, rewindNonce, requestedMoment, homeDay].map(value => JSON.stringify(value)).join(',') + ');';
      doc.body.append(receiver);
      const dayNav = doc.createElement('nav');
      dayNav.setAttribute('aria-label', 'Rewind dates');
      dayNav.className = 'rewind-dates';
      for (const day of [...rewindDays].reverse()) {
        const link = doc.createElement('a');
        const url = new URL(location.pathname, location.origin);
        url.searchParams.set('rewind',day);
        link.href = url.href;
        link.className = 'nav-chip';
        link.textContent = dayLabel(day);
        if ((extraDay || (decemberSeven ? '2026-12-07' : decemberFive ? '2026-12-05' : '2026-12-03')) === day) link.setAttribute('aria-current','page');
        dayNav.append(link);
      }
      const topLineText = topLines[extraDay || (decemberSeven ? '2026-12-07' : decemberFive ? '2026-12-05' : '2026-12-03')];
      if (topLineText) {
        const topLine = doc.createElement('p');
        topLine.id = 'rewind-top-line';
        topLine.style.cssText = 'margin:.2rem 0 .6rem;padding:.55rem .8rem;border-left:3px solid #99e8e2;border-radius:.4rem;background:#171e30;color:#f7eff8;font-weight:600';
        topLine.textContent = topLineText;
        panel.append(topLine);
      }
      panel.append(heading, dayNav, intro);
      {
        const bookDay = extraDay || (decemberSeven ? '2026-12-07' : decemberFive ? '2026-12-05' : '2026-12-03');
        const books = doc.createElement('nav');
        books.setAttribute('aria-label', dayLabel(bookDay) + ' book editions');
        books.className = 'rewind-dates';
        const bookLinks = [['#today-' + bookDay, dayLabel(bookDay) + ' day book']];
        if (decemberFive) bookLinks.push(
          ['#today-2026-12-05-draft-midnight-level-1', 'Midnight draft'],
          ['#today-2026-12-05-draft-late-level-1', '12:46 a.m. draft']
        );
        if (['2026-12-03', '2026-12-06', '2026-12-07'].includes(bookDay)) {
          bookLinks.push(['#today-' + bookDay + '-draft-working-level-1', 'Working day book']);
        }
        for (const [path, label] of bookLinks) {
          const link = doc.createElement('a');
          link.href = new URL('../' + path, location.href).href;
          link.className = 'nav-chip';
          link.textContent = label;
          books.append(link);
        }
        panel.append(books);
      }
      if (!decemberFive) panel.append(tasks, checklist);
      panel.append(memoryStatus, minutes);
      const main = doc.querySelector('main') ?? doc.body;
      main.prepend(panel);
    }
    if (versionRequest === '9') installVersionNine(doc);
    if (v91) installVersionNineOne(doc);
    if (versionRequest === '10') installVersionTen(doc);
    if (versionRequest === '11') installVersionEleven(doc);
    if (!versionRequest || versionRequest === "7") { addResearch(doc); addSceneLab(doc); }

    for (const link of doc.querySelectorAll('a[href^="https://"]')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    if (!session()?.a) return;
    rewindPort?.close();
    rewindPort = null;
    currentRewindNonce = rewindNonce;
    page.srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
    document.title = doc.title;
    page.hidden = false;
    gate.hidden = true;
  } catch {
    status.textContent = 'The archive could not load. Try again.';
  } finally {
    retry.disabled = false;
  }
}

retry.addEventListener('click', load);
window.addEventListener('storage', event => {
  if (event.key === sessionKey && !session()?.a) location.reload();
});
function mountV5(el, data) { const space=el.querySelector('.space'),canvas=el.querySelector('canvas'),ctx=canvas.getContext('2d'),points=[...el.querySelectorAll('[data-point]')],motion=el.querySelector('[data-motion]'),panel=el.querySelector('section');if(!ctx)return;
const reduce=matchMedia('(prefers-reduced-motion: reduce)');const fingers=new Map();const camera={yaw:-.16,pitch:.09,zoom:1,panX:0,panY:0};const backdrop=document.createElement('canvas'),bg=backdrop.getContext('2d');const measures=points.map(()=>[0,0]);const positions=data.map(()=>[0,0,0,0]);const order=data.map((_,i)=>i);const written=points.map(()=>({}));let raf=0,inView=true;
function wake(){if(!raf&&inView&&!document.hidden)raf=requestAnimationFrame(frame);}
let selected=0,width=1,height=1,ratio=1,enabled=!reduce.matches,quietUntil=0,clock=0,last=0,dragged=false;const stars=Array.from({length:105},(_,i)=>[(Math.sin(i*79.21)*10000)%1,(Math.sin(i*21.331)*10000)%1,(i%7+1)/7]);
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));const wait=()=>{quietUntil=performance.now()+2300;wake();};const setZoom=f=>{camera.zoom=clamp(camera.zoom*f,.68,2.75);wait();};function size(){const r=space.getBoundingClientRect();width=Math.max(1,r.width);height=Math.max(1,r.height);ratio=Math.min(devicePixelRatio||1,1.5);canvas.width=backdrop.width=Math.ceil(width*ratio);canvas.height=backdrop.height=Math.ceil(height*ratio);ctx.setTransform(ratio,0,0,ratio,0,0);bg.setTransform(ratio,0,0,ratio,0,0);stars.forEach(([x,y,a],i)=>{bg.fillStyle='rgba(182,192,251,'+(.14+a*.38)+')';bg.beginPath();bg.arc((x+1)*.5*width,(y+1)*.5*height,i%13===0?1.35:.65,0,Math.PI*2);bg.fill();});points.forEach((point,i)=>{measures[i][0]=point.offsetWidth;measures[i][1]=point.offsetHeight;});wake();}
function choose(i){selected=i;wake();points.forEach((e,j)=>e.setAttribute('aria-pressed',String(i===j)));const type=panel.querySelector('[data-type-label]');type.hidden=i===0;type.textContent=i===0?'':data[i][1];panel.querySelector('h3').textContent=data[i][0];panel.querySelector('[data-detail]').textContent=data[i][2];const link=panel.querySelector('a');link.hidden=!data[i][3];link.dataset.row=data[i][3];}
function frame(t){raf=0;if(!inView||document.hidden){last=0;return;}const dt=Math.min(40,t-(last||t));last=t;if(enabled&&t>quietUntil&&!fingers.size){camera.yaw+=dt*.00010;clock+=dt;}ctx.clearRect(0,0,width,height);const cy=Math.cos(camera.yaw),sy=Math.sin(camera.yaw),cx=Math.cos(camera.pitch),sx=Math.sin(camera.pitch),scale=Math.min(width/6.55,height/5.1)*camera.zoom*(1+(enabled?Math.sin(clock*.00024)*.035:0));const project=([x,y,z],out)=>{let rx=x*cy+z*sy,rz=z*cy-x*sy,ry=y*cx-rz*sx;rz=rz*cx+y*sx;let k=7/(7-rz);out[0]=width/2+camera.panX+rx*scale*k;out[1]=height*.49+camera.panY+ry*scale*k;out[2]=rz;out[3]=k;};ctx.drawImage(backdrop,0,0,width,height);data.forEach((v,i)=>project(v[5],positions[i]));const loc=positions;loc.forEach(([x,y,z],i)=>{const parent=data[i][4];if(parent<0)return;const q=loc[parent];ctx.strokeStyle=i===selected||parent===selected?'rgba(246,156,220,.86)':'rgba(170,200,255,.85)';ctx.lineWidth=i===selected?2.2:1.5;ctx.beginPath();ctx.moveTo(q[0],q[1]);ctx.quadraticCurveTo((q[0]+x)/2+12,(q[1]+y)/2-14,x,y);ctx.stroke();});
const occupied=[];order.sort((a,b)=>((b===selected?20:b<3?10:0)+loc[b][2])-((a===selected?20:a<3?10:0)+loc[a][2])).forEach(i=>{const [x,y,z,k]=loc[i],e=points[i],w=measures[i][0],h=measures[i][1];let left=clamp(x-5,2,Math.max(2,width-w-2)),top=y-h/2;let found=false;for(const offset of [0,-h-3,h+3,-2*h-6,2*h+6,-3*h-9,3*h+9,-4*h-12,4*h+12,-5*h-15,5*h+15]){let yy=top+offset;if(yy<1||yy+h>height||occupied.some(q=>left<q[0]+q[2]+3&&left+w+3>q[0]&&yy<q[1]+q[3]+3&&yy+h+3>q[1]))continue;top=yy;found=true;break;}const state=written[i];if(!found){found=true;}const visibility='visible';if(state.visibility!==visibility)e.style.visibility=state.visibility=visibility;if(found){occupied.push([left,top,w,h]);const position='translate('+Math.round(left)+'px,'+Math.round(top)+'px)';const zIndex=String(25+Math.round(z*5)+(i===selected?50:0));const opacity=i===selected?1:Math.round(clamp(.88+z*.08,.68,1)*20)/20;if(state.position!==position)e.style.transform=state.position=position;if(state.z!==zIndex)e.style.zIndex=state.z=zIndex;if(state.opacity!==opacity)e.style.opacity=state.opacity=opacity;}ctx.fillStyle=i===selected?'#ff9bd9':'rgba(171,207,255,.7)';ctx.beginPath();ctx.arc(x,y,i===selected?4:Math.max(1,k*2),0,Math.PI*2);ctx.fill();if(found&&Math.abs(top+h/2-y)>8){ctx.strokeStyle='rgba(190,214,255,.7)';ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(left+5,top+h/2);ctx.stroke();}});
if(enabled)wake();}
function gap(){let [a,b]=[...fingers.values()];return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0;}
space.addEventListener('pointerdown',e=>{if(!fingers.size)dragged=false;fingers.set(e.pointerId,{x:e.clientX,y:e.clientY,target:e.target});if(fingers.size>1)dragged=true;wait();});
space.addEventListener('pointermove',e=>{const old=fingers.get(e.pointerId);if(!old)return;const before=gap(),dx=e.clientX-old.x,dy=e.clientY-old.y;if(Math.abs(dx)+Math.abs(dy)>2)dragged=true;if(dragged&&!space.hasPointerCapture(e.pointerId))space.setPointerCapture(e.pointerId);fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});const after=gap();if(before&&after)setZoom(after/before);else if(dragged&&e.shiftKey){camera.panX+=dx;camera.panY+=dy;}else if(dragged){camera.yaw+=dx*.008;camera.pitch=clamp(camera.pitch+dy*.006,-1,1);}wait();});
for(const event of ['pointerup','pointercancel','lostpointercapture'])space.addEventListener(event,e=>{fingers.delete(e.pointerId);wait();});
space.addEventListener('pointerleave',e=>{if(!space.hasPointerCapture(e.pointerId))fingers.delete(e.pointerId);});
space.addEventListener('wheel',e=>{e.preventDefault();setZoom(Math.exp(-clamp(e.deltaY,-150,150)*.003));},{passive:false});
points.forEach((e,i)=>e.addEventListener('click',event=>{if(event.detail===0||!dragged)choose(i);}));

el.querySelector('[data-reset]').addEventListener('click',()=>{Object.assign(camera,{yaw:-.16,pitch:.09,zoom:1,panX:0,panY:0});choose(0);wait();});
function toggle(state){enabled=state;last=0;motion.textContent=state?'Pause orbit':'Resume orbit';wake();}
motion.addEventListener('click',()=>toggle(!enabled));
const controller=new AbortController();
reduce.addEventListener('change',()=>{if(reduce.matches)toggle(false);},{signal:controller.signal});
const resize=new ResizeObserver(size);resize.observe(space);
const viewport=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting;last=0;if(inView)wake();});viewport.observe(space);
document.addEventListener('visibilitychange',()=>{last=0;if(!document.hidden)wake();},{signal:controller.signal});
choose(0);toggle(enabled);size();
return ()=>{controller.abort();viewport.disconnect();resize.disconnect();cancelAnimationFrame(raf);};
}


function receiveRewind(parentOrigin, nonce, requested, homeDay) {
  const panel = document.getElementById('december-rewind-memories');
  const status = document.getElementById('december-rewind-status');
  const create = (name, value) => {
    const element = document.createElement(name);
    if (value != null) element.textContent = value;
    return element;
  };
  function configureBookLink(link, url) {
    link.href = url.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    if (!(url.origin === parentOrigin && url.pathname === '/tina/app/godmodedatabase/' && !url.search && /^#today-\d{4}-\d{2}-\d{2}(?:-draft-(?:working|alternate|late|midnight))?-level-\d+$/.test(url.hash))) return;
    link.addEventListener('click', event => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      channel.port1.postMessage({ type: 'open-rewind-book', hash: url.hash });
    });
  }
  const branch = (key, label) => {
    const element = create('details');
    element.dataset.key = key;
    element.append(create('summary', label));
    return element;
  };
  const columns = ['term', 'weight', 'kind', 'target', 'gestalt', 'turn', 'confidence', 'set_by'];
  const labels = ['Word or phrase', 'Weight', 'Link kind', 'Target', 'Gestalt', 'Source turn', 'Confidence', 'Recorded by'];
  const disposers = [];
  function addWeb(item, moment) {
    const scene = create('div');
    scene.className = 'moment-v5';
    const controls = create('div');
    controls.className = 'controls';
    for (const [name, label] of [['motion', 'Pause orbit'], ['reset', 'Reset view']]) {
      const button = create('button', label);
      button.type = 'button';
      button.dataset[name] = '';
      controls.append(button);
    }
    const space = create('div');
    space.className = 'space';
    space.setAttribute('aria-label', 'V5 memory web for ' + moment.title);
    const canvas = create('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    space.append(canvas);
    const detail = create('section');
    const type = create('p');
    type.dataset.typeLabel = '';
    const description = create('p');
    description.dataset.detail = '';
    const jump = create('a', 'Show wiring row');
    jump.href = '#';
    jump.addEventListener('click', event => {
      event.preventDefault();
      const row = document.getElementById(jump.dataset.row);
      if (!row) return;
      row.closest('details').open = true;
      row.scrollIntoView({block: 'nearest'});
    });
    detail.append(type, create('h3'), description, jump);
    const links = [...moment.links].sort((a, b) =>
      Number(Boolean(b.table || b.gestalt || b.turn)) - Number(Boolean(a.table || a.gestalt || a.turn)) ||
      (b.weight ?? 0) - (a.weight ?? 0)
    ).slice(0, 12);
    const nodes = [[moment.title, 'Call', 'V5 memory web · ' + links.length + ' of ' + moment.links.length + ' links shown (' + links.map(l => (l.term || l.kind || 'link').slice(0, 28)).join(' · ') + '). Full wiring below.', '', -1, [0, 0, 0]]];
    links.forEach((link, index) => {
      const angle = 2 * Math.PI * index / links.length;
      const radius = index % 2 ? 2.2 : 1.55;
      nodes.push([link.term || link.kind || 'Linked record', link.kind === 'root' ? 'Core word' : link.kind || 'Linked record',
        'Stored weight ' + (link.weight ?? '—') + (link.table ? ' · ' + link.table : ''), 'rewind-link-' + link.id,
        0, [Math.cos(angle) * radius, Math.sin(angle) * radius * .8, index % 2 ? .55 : -.55]]);
    });
    nodes.forEach(([name, kind], index) => {
      const point = create('button');
      point.type = 'button';
      point.className = 'point';
      point.dataset.point = index;
      point.dataset.type = kind;
      const light = create('i');
      light.setAttribute('aria-hidden', 'true');
      point.append(light, create('span', name));
      space.append(point);
    });
    scene.append(controls, space, detail);
    item.append(scene);
    const start = () => {
      if (!item.open || scene.dataset.mounted) return;
      scene.dataset.mounted = 'true';
      const dispose = mountV5(scene, nodes);
      if (dispose) disposers.push(dispose);
    };
    item.addEventListener('toggle', start);
    requestAnimationFrame(start);
  }

  const cardOrders = new Map();
  function connectWiring(item, wiring, hub, cards) {
    const canvas = create('canvas');
    canvas.className = 'rewind-wiring-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    wiring.prepend(canvas);
    const context = canvas.getContext('2d');
    if (!context) return;

    let frame = 0;
    const observer = new ResizeObserver(schedule);
    function schedule() {
      if (!frame && item.open && wiring.isConnected) frame = requestAnimationFrame(draw);
    }
    function draw() {
      frame = 0;
      const area = wiring.getBoundingClientRect();
      if (!area.width || !area.height) return;
      const scale = Math.min(devicePixelRatio || 1, 2);
      canvas.width = Math.ceil(area.width * scale);
      canvas.height = Math.ceil(area.height * scale);
      context.setTransform(scale, 0, 0, scale, 0, 0);
      const root = hub.getBoundingClientRect();
      const startX = (root.left + root.right) / 2 - area.left;
      const startY = root.bottom - area.top;
      for (const card of cards.children) {
        const box = card.getBoundingClientRect();
        const endX = (box.left + box.right) / 2 - area.left;
        const endY = box.top - area.top;
        const weight = card.dataset.maxWeight;
        const edgeX = Math.max(6, box.left - area.left - 9);
        context.strokeStyle = '#62bbf5';
        context.lineWidth = 1 + Math.min(10, Math.max(0, Number(weight) || 0)) * .4;
        context.beginPath();
        context.moveTo(startX, startY);
        context.bezierCurveTo(startX, startY + 16, edgeX, startY + 16, edgeX, startY + 22);
        context.lineTo(edgeX, endY - 10);
        context.quadraticCurveTo(edgeX, endY - 5, edgeX + 8, endY - 5);
        context.lineTo(endX, endY - 5);
        context.lineTo(endX, endY);
        context.stroke();

        const label = weight === '' ? '—' : weight;
        context.font = '600 11px system-ui';
        const labelWidth = context.measureText(label).width + 10;
        context.fillStyle = '#102848';
        context.fillRect(endX - labelWidth / 2, endY - 19, labelWidth, 15);
        context.fillStyle = '#d3eeff';
        context.textAlign = 'center';
        context.fillText(label, endX, endY - 8);
      }
      for (const scroll of wiring.querySelectorAll('.rewind-wiring')) {
        if (!scroll.clientHeight || !scroll.clientWidth) continue;
        let x = scroll.scrollWidth > scroll.clientWidth + 1;
        let y = scroll.scrollHeight > scroll.clientHeight + 1;
        scroll.dataset.x = String(x);
        scroll.dataset.y = String(y);
        const hint = scroll.previousElementSibling;
        const message = x && y ? 'Scroll ↔ and ↕' : x ? 'Scroll ↔ for more columns' : y ? 'Scroll ↕ for more rows' : 'All rows and columns visible';
        if (hint.textContent !== message) hint.textContent = message;
      }
    }
    observer.observe(wiring);
    for (const card of cards.children) {
      observer.observe(card);
      observer.observe(card.querySelector('table'));
      card.addEventListener('toggle', schedule);
      const handle = card.querySelector('.rewind-card-move');
      function move(next, after) {
        if (!next || next === card) return;
        if (after) next.after(card);
        else next.before(card);
        cardOrders.set(item.dataset.key, [...cards.children].map(entry => entry.dataset.key));
        schedule();
      }
      handle.addEventListener('pointerdown', event => {
        if (event.button === 0) handle.setPointerCapture(event.pointerId);
      });
      handle.addEventListener('pointermove', event => {
        if (!handle.hasPointerCapture(event.pointerId)) return;
        const next = document.elementFromPoint(event.clientX, event.clientY)?.closest('.rewind-wiring-card');
        if (!next || next.parentElement !== cards || next === card) return;
        const siblings = [...cards.children];
        move(next, siblings.indexOf(next) > siblings.indexOf(card));
      });
      handle.addEventListener('keydown', event => {
        const backwards = event.key === 'ArrowUp' || event.key === 'ArrowLeft';
        if (!backwards && event.key !== 'ArrowDown' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        move(backwards ? card.previousElementSibling : card.nextElementSibling, !backwards);
        handle.focus({preventScroll: true});
      });
    }
    item.addEventListener('toggle', schedule);
    disposers.push(() => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    });
    schedule();
  }

  const channel = new MessageChannel();
  let snapshot;
  let jumpPending = requested !== null;
  channel.port1.onmessage = event => {
    const { moments } = event.data;
    if (!Array.isArray(moments)) {
      status.textContent = 'Could not sync. Retrying automatically.';
      return;
    }
    const open = moments.filter(moment => moment.status === 'open').length;
    status.textContent = moments.length + ' moments' + (open ? ' · '+open+' open' : '') + ' · updates automatically';
    const current = JSON.stringify(moments);
    if (current === snapshot) return;
    snapshot = current;

    const expanded = new Set(Array.from(panel.querySelectorAll('details[open]'), element => element.dataset.key));
    const positions = new Map(Array.from(panel.querySelectorAll('.rewind-wiring'), element => [
      element.dataset.key, [element.scrollTop, element.scrollLeft]
    ]));
    const viewport = [window.scrollX, window.scrollY];
    for (const dispose of disposers.splice(0)) dispose();
    const next = document.createDocumentFragment();
    for (const moment of moments) {
      const badge = moment.status ? moment.status[0].toUpperCase()+moment.status.slice(1)+' · ' : '';
      const item = branch('moment-' + moment.id, badge+moment.title);
      item.id = 'rewind-moment-' + moment.id;
      item.append(create('h3', moment.title), create('p', 'Moment weight ' + (moment.weight ?? '—')));
      if (moment.day && moment.day !== homeDay) item.append(create('p','Carryover from '+moment.day));
      if (moment.source_turns?.length) {
        const source = create('details');
        source.append(create('summary', 'Recorded source turns · ' + moment.source_turns.length));
        for (const turn of moment.source_turns) {
          const label = create('p', (turn.archive ? turn.archive + ' · ' : '') + 'Turn ' + turn.number + ' · ' + turn.speaker);
          label.id = 'recorded-moment-turn-' + turn.id;
          const quote = create('blockquote', turn.body);
          quote.setAttribute('aria-labelledby', label.id);
          source.append(label, quote);
        }
        item.append(source);
      }
      if (moment.source_revision_changed) item.append(create('p', 'A saved source has been revised. Its original attachment needs review.'));
      for (const source of moment.review_sources || []) {
        const label = { candidate: 'Candidate source', disputed: 'Disputed source', verified: 'Verified source' }[source.status];
        if (!label || typeof source.note !== 'string') continue;
        const note = create('p', source.note + ' ');
        const url = URL.parse(source.url);
        if (url?.protocol === 'https:') {
          const link = create('a', label);
          configureBookLink(link, url);
          note.append(link);
        }
        item.append(note);
      }
      const draftLabels = {
        working: 'Working day book',
        alternate: 'Revised halvings',
        late: '12:46 a.m. draft',
        midnight: 'Midnight draft',
      };
      if (moment.related_source_books?.length) {
        const books = create('nav');
        books.setAttribute('aria-label', 'Books with this source turn');
        books.className = 'rewind-dates';
        for (const book of moment.related_source_books) {
          const version = draftLabels[book.cutoff] ?? 'Saved day book';
          const link = create('a', book.title + ' · ' + version);
          const url = new URL('/tina/app/godmodedatabase/', parentOrigin);
          url.hash = 'today-' + book.day + (book.cutoff ? '-draft-' + book.cutoff : '') + '-level-0';
          configureBookLink(link, url);
          books.append(link);
        }
        item.append(books);
      }
      if (moment.edition_links?.length) {
        const editions = create('nav');
        editions.setAttribute('aria-label', 'Book editions using this moment');
        editions.className = 'rewind-dates';
        for (const edition of moment.edition_links) {
          const title = draftLabels[edition.cutoff];
          const link = create('a', 'Level ' + edition.level + ' · ' + (title ?? 'Saved day book'));
          const url = new URL('/tina/app/godmodedatabase/', parentOrigin);
          url.hash = 'today-' + edition.day + (title ? '-draft-' + edition.cutoff : '') + '-level-' + edition.level;
          configureBookLink(link, url);
          editions.append(link);
        }
        item.append(editions);
      }
      addWeb(item, moment);
      const wiring = create('section');
      wiring.className = 'rewind-wiring-map';
      const hub = create('h4', moment.title + ' · table wiring');
      hub.className = 'rewind-wiring-hub';
      const trunk = create('div');
      trunk.className = 'rewind-wiring-trunk';
      trunk.setAttribute('aria-hidden', 'true');
      const cards = create('div');
      cards.className = 'rewind-wiring-cards';
      wiring.append(hub, trunk, cards);
      item.append(create('p', 'Table lines show the highest saved link weight in each card. Each row shows its own weight.'), wiring);
      const groups = new Map();
      for (const link of moment.links) {
        const table = link.table ? link.table.replaceAll('_', ' ') :
          link.gestalt ? 'gestalts' : link.turn ? 'source turns' :
          ({root: 'core words', kind: 'kinds', quality: 'qualities', 'trigger word': 'recall phrases'}[link.kind] ?? (link.kind || 'other links'));
        if (!groups.has(table)) groups.set(table, []);
        groups.get(table).push(link);
      }
      for (const [table, links] of groups) {
        const key = moment.id + ':' + table;
        const group = branch(key, table + ' · ' + links.length + ' links');
        group.className = 'rewind-wiring-card';
        const scroll = create('div');
        scroll.className = 'rewind-wiring';
        scroll.dataset.key = key;
        scroll.tabIndex = 0;
        scroll.setAttribute('role', 'region');
        scroll.setAttribute('aria-label', table + ' wiring');
        const grid = create('table');
        const keys = grid.createTHead().insertRow();
        keys.append(create('th', 'Weighted link'));
        for (const label of labels) keys.append(create('th', label));
        const body = grid.createTBody();
        for (const link of links) {
          const row = body.insertRow();
          row.id = 'rewind-link-' + link.id;
          const edge = create('span');
          edge.className = 'rewind-edge';
          const line = create('i');
          const weight = link.weight;
          line.setAttribute('aria-hidden', 'true');
          line.style.setProperty('--edge-size', (1 + Math.min(10, Math.max(0, Number(weight) || 0)) * .55) + 'px');
          edge.append(line, create('span', weight ?? '—'));
          row.insertCell().append(edge);
          for (const column of columns) row.insertCell().textContent = link[column] ?? '—';
        }
        scroll.append(grid);
        const handle = create('button', '↕ Move table');
        handle.type = 'button';
        handle.className = 'rewind-card-move';
        handle.setAttribute('aria-label', 'Move ' + table + ' table with arrow keys or drag');
        group.append(handle, scroll);
        const weights = links.map(link => link.weight).filter(Number.isFinite);
        group.dataset.maxWeight = weights.length ? Math.max(...weights) : '';
        const hint = create('p');
        hint.className = 'rewind-scroll-hint';
        group.insertBefore(hint, scroll);
        cards.append(group);
      }
      for (const key of cardOrders.get(item.dataset.key) ?? []) {
        const card = [...cards.children].find(entry => entry.dataset.key === key);
        if (card) cards.append(card);
      }
      connectWiring(item, wiring, hub, cards);
      next.append(item);
    }
    for (const element of next.querySelectorAll('details')) element.open = expanded.has(element.dataset.key);
    panel.replaceChildren(next);
    for (const element of panel.querySelectorAll('.rewind-wiring')) {
      const position = positions.get(element.dataset.key);
      if (position) element.scrollTo(...position);
    }
    if (expanded.size) window.scrollTo(...viewport);
    const selected = jumpPending && document.getElementById('rewind-moment-' + requested);
    if (selected) {
      jumpPending = false;
      selected.open = true;
      selected.querySelector('summary').focus({preventScroll:true});
      selected.scrollIntoView({block:'start'});
    }
  };
  window.parent.postMessage({type:'inner-work-rewind-ready',nonce},parentOrigin,[channel.port2]);
}

let rewindPort = null;
let currentRewindNonce = null;
let rewindBusy = false;

function clearPrivateRewind(port) {
  if (rewindPort !== port) return;
  port.close();
  rewindPort = null;
  page.hidden = true;
  page.srcdoc = '';
  gate.hidden = false;
  status.textContent = 'Sign in to God Mode, then return here.';
}

async function syncRewind() {
  if (!rewindPort || rewindBusy || document.hidden) return;
  const port = rewindPort;
  rewindBusy = true;
  let moments = null;
  try {
    const token = await accessToken();
    if (!token) { clearPrivateRewind(port); return; }
    const selectedDay = extraDay || (decemberSeven ? '2026-12-07' : decemberFive ? '2026-12-05' : null);
    const route = selectedDay ? 'inner_work_day_rewind_v4' : 'inner_work_december_rewind';
    const response = await fetch(origin + '/rest/v1/rpc/' + route, {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(selectedDay ? { day_text: selectedDay } : {})
    });
    if (response.status === 401 || response.status === 403) { clearPrivateRewind(port); return; }
    if (response.ok) {
      moments = await response.json();
      if (moments === null || !session()?.a) { clearPrivateRewind(port); return; }
      if (session()?.a !== token) moments = null;
    }
  } catch {
    // Retain the last successful snapshot during a connection failure.
  } finally {
    rewindBusy = false;
    if (port === rewindPort) port.postMessage({moments});
  }
}

window.addEventListener('message', event => {
  if (event.source !== page.contentWindow || event.origin !== 'null' ||
      event.data?.type !== 'inner-work-rewind-ready' || event.data.nonce !== currentRewindNonce ||
      !event.ports[0]) return;
  rewindPort?.close();
  const port = event.ports[0];
  rewindPort = port;
  port.onmessage = ({ data }) => {
    if (port !== rewindPort || page.hidden || !session()?.a || data?.type !== 'open-rewind-book' ||
        typeof data.hash !== 'string' || !/^#today-\d{4}-\d{2}-\d{2}(?:-draft-(?:working|alternate|late|midnight))?-level-\d+$/.test(data.hash)) return;
    const book = new URL('/tina/app/godmodedatabase/', location.origin);
    book.hash = data.hash;
    location.assign(book.href);
  };
  void syncRewind();
});
window.addEventListener('storage', event => {
  if (event.key === sessionKey && !session()?.a && rewindPort) clearPrivateRewind(rewindPort);
});
window.addEventListener('online', syncRewind);
document.addEventListener('visibilitychange', syncRewind);
window.setInterval(syncRewind, 5000);

load();
