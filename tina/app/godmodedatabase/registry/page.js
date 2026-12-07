const origin='https://cstozxwrwbaufyzbetba.supabase.co';
const key='sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const sessionKey='godmode_session_v1';
const $=s=>document.querySelector(s);
const gate=$('#gate'),status=$('#status'),app=$('#app');
const esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const session=()=>{try{return JSON.parse(localStorage.getItem(sessionKey))}catch{return null}};
async function accessToken(){
  const renew=async()=>{
    const s=session();if(!s?.a)return null;
    if(s.e>Date.now()/1000+30)return s.a;
    if(!s.r)return null;
    const r=await fetch(origin+'/auth/v1/token?grant_type=refresh_token',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({refresh_token:s.r})});
    if(!r.ok)return null;const n=await r.json();
    localStorage.setItem(sessionKey,JSON.stringify({a:n.access_token,r:n.refresh_token,e:n.expires_at}));return n.access_token;
  };
  return navigator.locks?navigator.locks.request(sessionKey,renew):renew();
}
const CK='registry_cache_'; 
async function load(){
  status.textContent='Checking your God Mode session…';
  const token=await accessToken();
  if(!token){status.textContent='Sign in to God Mode, then return here.';return}
  const cached=sessionStorage.getItem(CK);if(cached){try{render(JSON.parse(cached))}catch{}}
  const r=await fetch(origin+'/rest/v1/rpc/gm_registry_page',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
  if(!r.ok){if(!cached)status.textContent='This page requires the owner’s God Mode login.';return}
  const d=await r.json();try{sessionStorage.setItem(CK,JSON.stringify(d))}catch{}
  render(d);
}
let D,sel=null,q='';
function render(d){
  D=d;gate.hidden=true;app.hidden=false;
  const skills=d.abilities.filter(a=>a[2]==='skill'),procs=d.abilities.filter(a=>a[2]==='process'),abil=d.abilities.filter(a=>a[2]==='ability'),eng=d.abilities.filter(a=>a[2]==='engine');
  const redir=new Map(d.redirects.map(r=>[r[0],r[1]]));
  const trig=d.triggers.reduce((s,t)=>s+(t[2]||[]).length,0);
  app.innerHTML=`<header><h1>God Brain Registry</h1><input id="q" type="search" placeholder="Search a rule number, trigger word, alias, skill, engine…" aria-label="Search"></header>
<section><div class="counts">
${[['rules',d.rules.length],['triggers',d.triggers.length],['aliases',d.aliases.length],['skills',skills.length],['processes',procs.length],['abilities',abil.length],['engine abilities',eng.length],['engines',d.engines.length],['redirects',d.redirects.length],['rule-to-trigger links',trig]].map(([a,b])=>`<span class="pill"><b>${b}</b> ${a}</span>`).join('')}</div>
<h2>Wiring: rule → trigger → ability → engine</h2>
<p style="color:var(--mut);font-size:.88rem;margin:0">Tap anything. Pink is what you picked, turquoise is wired to it. Old rule numbers point to the newest.</p>
<div id="detail" class="detail" hidden></div>
<div class="board" id="board"><svg id="wires"></svg>
<div class="col"><h3>Rules (${d.rules.length})</h3><div class="list" id="c0"></div></div>
<div class="col"><h3>Trigger words (${d.triggers.length})</h3><div class="list" id="c1"></div></div>
<div class="col"><h3>Skills, processes, abilities (${d.abilities.length})</h3><div class="list" id="c2"></div></div>
<div class="col"><h3>Engines (${d.engines.length})</h3><div class="list" id="c3"></div></div>
<div class="col"><h3>Tools (<span id="tcount">0</span>)</h3><div class="list" id="c4"></div></div></div>
<h2>Old version → newest</h2><div class="chain">${d.redirects.map(r=>`<span class="chip">rule ${r[0]}</span><span class="ar">→</span><span class="chip" style="border-color:var(--pink)">rule ${r[1]}</span><span style="width:1.2rem"></span>`).join('')}</div>
<p style="color:var(--mut);font-size:.85rem">Rules with status superseded: ${d.rules.filter(r=>r[2]==='superseded').length}. Ability old versions kept: ${d.ability_history.length} rows.</p>
<h2>Aliases (${d.aliases.length})</h2><div class="chips" id="aliases"></div>
<h2>Where it lives</h2><table><thead><tr><th>Table</th><th>Rows</th><th>Role / which is current</th></tr></thead><tbody>${d.where.map(w=>`<tr><td>${esc(w[0])}</td><td class="n">${w[1]}</td><td>${esc(w[2])}</td></tr>`).join('')}
<tr><td>Claude Project docs</td><td class="n">980</td><td>Lives in the claude.ai Project; not readable from the database or this page</td></tr>
<tr><td>Other schemas (self_brain, tina_private, tina)</td><td class="n">0</td><td>No tables with rule, skill, ability, engine, trigger or alias in the name. Old DB wwqjoagdnclaylllzcut not reached from here.</td></tr></tbody></table></section>
<footer>Nothing is deleted. Old locations stay as they are and point here. Read-only, owner sign-in only.</footer>`;
  $('#q').addEventListener('input',e=>{q=e.target.value.toLowerCase();draw()});
  $('#board').addEventListener('click',e=>{const n=e.target.closest('.node');if(!n)return;sel=sel&&sel.k===n.dataset.k&&sel.i===n.dataset.i?null:{k:n.dataset.k,i:n.dataset.i};draw()});
  addEventListener('resize',wires);
  $('#aliases').innerHTML=d.aliases.map(a=>`<span class="chip" data-s="${esc(a[0]).toLowerCase()}">${esc(a[0])} <small style="color:var(--mut)">${esc(a[3]||'')}</small></span>`).join('');
  draw();
}
function links(){
  // returns Set of keys lit for current selection
  const lit=new Set(),E=[];
  const R=D.rules,T=D.triggers,A=D.abilities,G=D.engines;
  const redir=new Map(D.redirects.map(r=>[r[0],r[1]]));
  const ruleNew=n=>redir.get(n)??n;
  const tr=(i)=>(T[i][2]||[]).map(ruleNew);
  const ab=(i)=>A[i][5]!=null?ruleNew(Number(A[i][5])):null;
  const eAb=(a,g)=>{const n=A[a][1].toLowerCase();return A[a][2]==='engine'&&n.includes(G[g][1].toLowerCase().split(' (')[0])};
  const ri=n=>R.findIndex(r=>r[0]===n);
  for(let i=0;i<T.length;i++)for(const n of tr(i)){const r=ri(n);if(r>=0)E.push(['0',r,'1',i])}
  for(let a=0;a<A.length;a++){const n=ab(a);if(n!=null){const r=ri(n);if(r>=0)E.push(['0',r,'2',a])}}
  for(let a=0;a<A.length;a++)for(let g=0;g<G.length;g++)if(eAb(a,g))E.push(['2',a,'3',g]);
  for(const l of D.engine_links){const x=G.findIndex(g=>g[0]===l[0]),y=G.findIndex(g=>g[0]===l[1]);if(x>=0&&y>=0)E.push(['3',x,'3',y])}
  for(let t=0;t<(window.TL||[]).length;t++)for(const n of (window.TL[t][7]||[])){const r=ri(ruleNew(Number(n)));if(r>=0)E.push(['4',t,'0',r])}
  // old rule numbers link to their new rule
  for(const [o,n] of redir){const x=ri(o),y=ri(n);if(x>=0&&y>=0)E.push(['0',x,'0',y])}
  return E;
}
function draw(){
  const E=links();const sk=sel?sel.k+':'+sel.i:null;const lit=new Set();
  if(sk)for(const [a,b,c,d] of E){const x=a+':'+b,y=c+':'+d;if(x===sk)lit.add(y);if(y===sk)lit.add(x)}
  const match=s=>!q||s.toLowerCase().includes(q);
  const cols=[
    D.rules.map(r=>[r[0],`<b>${r[0]}</b> ${esc(r[1]||'')}<small>${esc(r[2])} ${esc(r[3])}</small>`,r[2]==='superseded',r[0]+' '+(r[1]||'')+' '+(r[5]||'')]),
    D.triggers.map(t=>[0,`${esc(t[0])}<small>${esc(t[1]||'')} · rules ${(t[2]||[]).join(', ')}</small>`,false,t[0]+' '+(t[1]||'')+' '+(t[2]||[]).join(' ')]),
    D.abilities.map(a=>[0,`${esc(a[1])}<small>${esc(a[2])} · ${esc(a[3]||'')} v${a[4]??''}${a[5]!=null?' · rule '+a[5]:''}</small>`,false,a[1]+' '+a[2]+' '+(a[6]||[]).join(' ')]),
    D.engines.map(g=>[0,`${esc(g[1])}<small>${esc(g[3])}</small>`,false,g[1]]),
    (window.TL||[]).map(t=>[0,`${esc(t[1])}<small>${esc(t[2]||'')} · ${esc(t[3]||'')}${(t[7]||[]).length?' · rules '+t[7].join(', '):''}</small>`,t[3]==='wanted',t[1]+' '+(t[2]||'')+' '+(t[3]||'')])];
  const tc=$('#tcount');if(tc)tc.textContent=(window.TL||[]).length;
  cols.forEach((c,k)=>{$('#c'+k).innerHTML=c.map((n,i)=>{const key=k+':'+i;return match(n[3])?`<button class="node${sk===key?' on':lit.has(key)?' lit':''}${n[2]?' old':''}" data-k="${k}" data-i="${i}">${n[1]}</button>`:''}).join('')});
  document.querySelectorAll('#aliases .chip').forEach(c=>c.hidden=!!q&&!c.dataset.s.includes(q));
  const det=$('#detail');
  if(sel){const k=+sel.k,i=+sel.i;let t='';
    if(k===0){const r=D.rules[i];t=`<b>Rule ${r[0]}</b> ${esc(r[1]||'')}<br>${esc(r[5]||'')}`}
    if(k===1){const r=D.triggers[i];t=`<b>${esc(r[0])}</b> bundle ${esc(r[1]||'')}`}
    if(k===2){const r=D.abilities[i];t=`<b>${esc(r[1])}</b> (${esc(r[2])})<br>${esc(r[7]||'')}<br><small>words: ${esc((r[6]||[]).join(', '))}</small>`}
    if(k===3){const r=D.engines[i];t=`<b>${esc(r[1])}</b> ${esc(r[3])}`}
    if(k===4){const r=window.TL[i];t=`<b>${esc(r[1])}</b> (${esc(r[2]||'')}, ${esc(r[3]||'')})<br>${esc(r[4]||'')}`}
    det.hidden=false;det.innerHTML=t}else det.hidden=true;
  wires(E);
}
let lastE;
function wires(E){
  E=E||lastE||[];lastE=E;const svg=$('#wires');if(!svg||!sel){if(svg)svg.innerHTML='';return}
  const b=$('#board').getBoundingClientRect(),sk=sel.k+':'+sel.i;let p='';
  const pos=k=>{const el=document.querySelector(`.node[data-k="${k.split(':')[0]}"][data-i="${k.split(':')[1]}"]`);if(!el)return null;const r=el.getBoundingClientRect(),l=el.closest('.list').getBoundingClientRect();if(r.bottom<l.top||r.top>l.bottom)return null;return r};
  for(const [a,bb,c,d] of E){const x=a+':'+bb,y=c+':'+d;if(x!==sk&&y!==sk)continue;const A=pos(x),B=pos(y);if(!A||!B)continue;
    const [L,Rr]=A.left<=B.left?[A,B]:[B,A];const x1=L.right-b.left,y1=L.top+L.height/2-b.top,x2=Rr.left-b.left,y2=Rr.top+Rr.height/2-b.top,m=(x1+x2)/2;
    p+=`<path d="M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}"/>`}
  svg.innerHTML=p;
}
document.addEventListener('scroll',()=>wires(),true);
$('#retry').addEventListener('click',()=>load().catch(e=>status.textContent='Could not load: '+e.message));
load().catch(e=>status.textContent='Could not load: '+e.message);

// ---- Buckets and modes (added Dec 7 2026, additive; reads gm_registry_buckets)
async function loadBuckets(){
  try{
    const token=await accessToken();if(!token)return;
    const r=await fetch(origin+'/rest/v1/rpc/gm_registry_buckets',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
    if(!r.ok)return;const b=await r.json();
    let host=document.getElementById('bm');
    if(!host){host=document.createElement('section');host.id='bm';const f=document.querySelector('#app footer');(f?f.parentNode:document.getElementById('app')).insertBefore(host,f||null)}
    const kinds=['rule','ability','process'];
    const ts=Object.entries(b.trigger_status||{}).map(([k,v])=>esc(k)+': '+v).join(' · ');
    host.innerHTML=`<h2>Buckets and sub-buckets <small style="color:var(--mut)">draft, sorted by keyword, waiting for your agreement</small></h2>`
     +kinds.map(k=>`<h3 style="margin:.9rem 0 .3rem">${esc(k)} buckets</h3><div class="chips">`+b.buckets.filter(x=>x[0]===k).map(x=>`<span class="chip" title="${esc(x[2]||'')}">${esc(x[1])} <small style="color:var(--mut)">${x[4]}</small></span>`).join('')+`</div>`).join('')
     +`<h2>Modes (${b.modes.length}) <small style="color:var(--mut)">live and proposed</small></h2><table><thead><tr><th>Mode</th><th>Status</th><th>Talk style</th><th>Rules loaded</th><th>Say</th></tr></thead><tbody>`
     +b.modes.map(m=>`<tr><td>${esc(m[0])}</td><td>${esc(m[1])}</td><td>${esc(m[5]||'')}</td><td>${(m[4]||[]).join(', ')}</td><td>${esc(m[3]||'')}</td></tr>`).join('')
     +`</tbody></table><p style="color:var(--mut);font-size:.88rem">Trigger phrases by agreement status — ${ts||'none yet'}</p>`;
  }catch(e){}
}
setTimeout(loadBuckets,1500);setInterval(()=>{if(!document.getElementById("app").hidden&&!document.getElementById("bm"))loadBuckets()},3000);

// ---- Toolbox (added Dec 7 2026): every tool listed, always shown; reads gm_registry_tools
async function loadTools(){
  try{
    const token=await accessToken();if(!token)return;
    const r=await fetch(origin+'/rest/v1/rpc/gm_registry_tools',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'});
    if(!r.ok)return;const d=await r.json();const t=d.tools||[];window.TL=t;if(typeof D!=='undefined'&&D&&document.getElementById('c4')&&JSON.stringify(t.map(x=>x[0]))!==window.__tl)try{window.__tl=JSON.stringify(t.map(x=>x[0]));draw()}catch(e){}
    let host=document.getElementById('tb');
    if(!host){host=document.createElement('section');host.id='tb';const bm=document.getElementById('bm');const f=document.querySelector('#app footer');(bm?bm.parentNode:(f?f.parentNode:document.getElementById('app'))).insertBefore(host,bm?bm.nextSibling:(f||null))}
    host.innerHTML=`<h2>Toolbox (${t.length} tools) <small style="color:var(--mut)">tools in use + creative mode decide which rules load · <a href="../toolkit/">open Toolbox page</a></small></h2><table><thead><tr><th>Tool</th><th>Kind</th><th>Status</th><th>Where</th><th>Rules it loads</th><th>Uses</th><th>Last used</th></tr></thead><tbody>`
     +t.map(x=>`<tr><td>${esc(x[1])}${x[5]?' <small style="color:var(--mut)">'+esc(x[5])+'</small>':''}</td><td>${esc(x[2]||'')}</td><td>${esc(x[3]||'')}</td><td>${esc(x[4]||'')}</td><td>${(x[7]||[]).join(', ')||'—'}</td><td>${x[8]}</td><td>${x[9]?esc(String(x[9]).slice(0,16).replace('T',' ')):'—'}</td></tr>`).join('')
     +`</tbody></table>`;
  }catch(e){}
}
setTimeout(loadTools,2000);setInterval(()=>{if(!document.getElementById("app").hidden&&!document.getElementById("tb"))loadTools()},3000);
