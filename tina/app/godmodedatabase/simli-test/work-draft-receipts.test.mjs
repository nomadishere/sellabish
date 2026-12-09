import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';
import { comparisonTask } from './taskmaster-comparison.mjs';
const source = readFileSync(new URL('./face.mjs', import.meta.url),'utf8');
const receiptCode = source.slice(source.indexOf('function enableConversation('),source.indexOf('function interrupt()'));
const visibilityCode = source.slice(source.indexOf("document.addEventListener('visibilitychange'"),source.indexOf("window.addEventListener('storage'"));
const workDraftBranch = source.slice(source.indexOf("} else if (event.t === 'work_draft'"),source.indexOf("} else if (event.t === 'done')",source.indexOf("} else if (event.t === 'work_draft'")));
const fixtureSend = 'function draftEvent(event,message,headers){ if (false) {' + workDraftBranch + '}}';
class Element {
  constructor(tag) { this.tag=tag; this.children=[]; this.listeners={}; this.attrs={}; this.parent=null; this.hidden=false; }
  append(...nodes) { for(const node of nodes) { if(typeof node==='object')node.parent=this; this.children.push(node); } }
  replaceChildren(...nodes){this.children=[];this.append(...nodes);}
  remove(){this.parent.children.splice(this.parent.children.indexOf(this),1);}
  replaceWith(node){node.parent=this.parent;this.parent.children.splice(this.parent.children.indexOf(this),1,node);}
  set textContent(text){this.replaceChildren(text);}
  get textContent(){return this.children.map(x=>typeof x==='string'?x:x.textContent).join('');}
  setAttribute(name,value){this.attrs[name]=value;}
  addEventListener(name,fn){this.listeners[name]=fn;}
}
const drafts=new Element('details'), list=new Element('div'), results=new Element('section'), releaseStatus=new Element('p');
const handlers=new Map(), scheduled=new Map(), input=new Element('input'), sent=new Element('button'), stopped=new Element('button');
const pDraft='17900000-0000-4000-8000-000000000001', headers={Authorization:'Bearer exact-owner'};
const result='Verified result <img src=x onerror=alert(1)>';
const pending={successor_id:'10',state:'running',turn_id:'worker-turn'};
const proof={...pending,state:'completed',verification:'verified',verification_turn:'different-review-turn',verified_at:'2026-12-08T22:00:00Z',result};
const row=taskmaster=>({id:pDraft,kind:'taskmaster',task:'check the Talk to Tina release',taskmaster});
const taskmasterDraft={t:'work_draft',state:'draft',kind:'taskmaster',id:pDraft};
const requests=[],spoken=[];
let operatorResponses=[row(pending)];
let heldRead, heldDispatch;
let interval=0, audioBusy=false, clear=0;
const document={hidden:false,createElement:tag=>new Element(tag),addEventListener:(name,fn)=>handlers.set(name,fn)};
const context=createContext({
  document, workDrafts:drafts,workDraftList:list,taskmasterResults:results,releaseCheckStatus:releaseStatus,
  teachWorkbench:undefined,teachFrame:undefined,comparisonPanel:new Element('section'),comparisonTask,
  queuedUndoPreview:undefined,readyTeachDocument:undefined,undoArchiveTurn:undefined,
  byId:()=>new Element('details'),connectPortraitImpact:()=>()=>{},
  readSession:()=>({a:headers.Authorization.slice(7)}),
  output:{isAudioIdle:()=>!audioBusy,clearBuffer(){clear++}},
  ui:{message:input,send:sent,stop:stopped}, api:'https://fixture.invalid',conversationId:'owner-room',
  conversationOwner:'expected-owner', signedHeaders:async()=>headers,
  AbortController,AbortSignal,atob,btoa,
  turn:null,stopCodexSpeech:undefined,earMode:'off',micState:'idle',wakeGate:{isQuiet:()=>false},wakeRoute:'test-room',
  showMicrophone(){}, stopListening(){throw new Error('mic was unexpectedly changed');},
  microphone:{cancel(){throw new Error('mic was unexpectedly cancelled');}},
  window:{addEventListener(){},speechSynthesis:{speaking:false},SpeechSynthesisUtterance:function(){}},
  speakCodex:(text,_onFailure,speaker)=>{spoken.push({text,speaker});return true;},
  setTimeout(fn){scheduled.set(++interval,fn);return interval;},
  clearTimeout(id){scheduled.delete(id);},
  fetch:async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(options.headers.Authorization,headers.Authorization);
    assert.equal(body.p_conversation_id,'owner-room');
    requests.push({url,options,body});
    if(url.endsWith('_work_drafts')){
      if(heldRead)await heldRead.promise;
      return {ok:true,json:async()=>({drafts:operatorResponses})};
    }
    assert.equal(url,'https://fixture.invalid/rest/v1/rpc/gm_tina_voice_dispatch_release_check');
    assert.deepEqual(body,{p_conversation_id:'owner-room',p_draft_id:pDraft});
    if(heldDispatch)await heldDispatch.promise;
    return {ok:true,json:async()=>({state:'linked'})};
  },
});
const run = code=>runInContext(code,context);
const settle = ()=>new Promise(resolve=>setImmediate(resolve));
const admitCalls=()=>requests.filter(r=>r.url.endsWith('_release_check'));
const nextPoll=async()=>{
  const [id,fn]=scheduled.entries().next().value;
  scheduled.delete(id);
  await fn();
};
test('tracks approved Taskmaster drafts and admits only the explicit release check', async () => {
  run(receiptCode+visibilityCode+fixtureSend);
  run('enableConversation(true)');
  assert.equal(drafts.hidden,false);
  assert.equal(requests.length,0);
  context.taskmasterDraft=taskmasterDraft;
  context.headers=headers;
  context.nonmatch={...taskmasterDraft,id:'17900000-0000-4000-8000-000000000010'};
  run("draftEvent(nonmatch,'Ask Taskmaster to read another project',headers)");
  run("draftEvent({...nonmatch,kind:'self_edit'},'Ask Taskmaster to check the Talk to Tina release',headers)");
  assert.equal(admitCalls().length,0);
  assert.equal(drafts.open,true);
  await settle();
  heldDispatch=Promise.withResolvers();
  context.turn={abort(){clear++;}};
  run("draftEvent(taskmasterDraft,'Hey, Tina. Please ask Taskmaster to verify the Talk to Tina release!',headers)");
  assert.equal(admitCalls().length,1);
  assert.equal(releaseStatus.textContent,'Checking Taskmaster availability…');
  run("draftEvent(taskmasterDraft,'Ask Taskmaster to check the Talk to Tina release',headers)");
  assert.equal(admitCalls().length,1);
  assert.equal(clear,0);
  heldDispatch.resolve();
  await settle();
  assert.equal(releaseStatus.textContent,'Release check linked to Taskmaster.');
  assert.equal(results.children.length,0);
  assert.ok(list.textContent.includes('Working'));

  drafts.open=false;
  operatorResponses=[row({...proof,verification_turn:proof.turn_id})];
  await nextPoll();
  assert.equal(results.children.length,0);
  operatorResponses=[row(proof)];
  await nextPoll();
  assert.equal(results.children.length,1);
  assert.equal(results.children[0].children[1].textContent,result);
  assert.equal(results.children[0].children.some(e=>e.tag==='img'),false);
  assert.equal(clear,0);
  assert.equal(spoken.length,0);
  const readButton=results.children[0].children[2];
  readButton.listeners.click();
  assert.equal(spoken.length,0);
  context.turn=null;
  audioBusy=true;
  readButton.listeners.click();
  assert.equal(spoken.length,0);
  audioBusy=false;
  readButton.listeners.click();
  assert.deepEqual(spoken,[{speaker:'Taskmaster',text:result}]);
  drafts.open=true;
  await run('refreshWorkDrafts()');
  await run('refreshWorkDrafts()');
  assert.equal(results.children.length,1);
  assert.equal(results.children[0].children[2],readButton);
  assert.equal(spoken.length,1);

  heldRead=Promise.withResolvers();
  const inFlight=run('refreshWorkDrafts()');
  await settle();
  document.hidden=true;
  handlers.get('visibilitychange')();
  assert.equal(requests.at(-1).options.signal.aborted,true);
  assert.equal(scheduled.size,0);
  heldRead.resolve();
  await inFlight;
  assert.equal(results.children.length,1);
  heldRead=undefined;
  operatorResponses=[row({successor_id:'10',state:'unavailable'})];
  document.hidden=false;
  handlers.get('visibilitychange')();
  await settle();
  assert.equal(results.children.length,0);
  assert.equal(results.hidden,true);

  assert.equal(run("workDraftSessionMatches('x.'+btoa(JSON.stringify({sub:'expected-owner'}))+'.x')"),true);
  assert.equal(run("workDraftSessionMatches('x.'+btoa(JSON.stringify({sub:'other'}))+'.x')"),false);
  run('enableConversation(false)');
  assert.equal(releaseStatus.textContent,'');
  assert.equal(drafts.hidden,true);
  assert.equal(clear,0);
});
