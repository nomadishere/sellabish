export function installVersionNineOne(doc) {
  const section = doc.createElement('section');
  section.id = 'memory-web-v91';
  section.innerHTML = `
    <style>
      #memory-web-v91{color:#fff5ed;background:#07081a;border:1px solid #6e4a65;border-radius:1.4rem;overflow:hidden;margin:0 0 1.5rem}
      #memory-web-v91 header{padding:clamp(12px,2.5vw,24px) clamp(14px,3vw,28px) 0}
      #memory-web-v91 h2{font:clamp(1.9rem,5vw,3.4rem)/1.05 Georgia,serif;color:#ffe2ad;margin:.2rem 0}
      #memory-web-v91 small{color:#ffd1e8}
      #v91-wrap{position:relative;margin-top:.6rem}
      #v91-stage{height:clamp(320px,62vw,720px);background:radial-gradient(ellipse at 48% 52%,#4a2a55 0%,#1a1538 40%,#06071a 82%)}
      #v91-stage canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
      #v91-tip{position:absolute;pointer-events:none;max-width:min(26ch,70%);padding:.4rem .65rem;border-radius:.6rem;background:rgba(14,10,30,.88);border:1px solid #99e8e2;color:#f7eff8;font:.85rem/1.3 system-ui;opacity:0;transition:opacity .15s;z-index:2}
      #v91-caption{position:absolute;left:clamp(12px,3vw,28px);bottom:.7rem;max-width:60%;color:#ffd1e8;font:.8rem/1.35 system-ui;text-shadow:0 1px 6px #000;pointer-events:none}
      #v91-tools{display:flex;flex-wrap:wrap;gap:.55rem;padding:.7rem clamp(14px,3vw,28px) .4rem}
      #v91-tools button{min-height:44px;padding:.45rem .85rem;border:1px solid #729a99;background:#191d31;color:#b9fff1;border-radius:2rem;font:inherit;cursor:pointer}
      #v91-tools button[aria-pressed=true]{background:#ffe1a9;color:#271723}
      #v91-tools button:focus-visible{outline:2px solid #fff;outline-offset:2px}
      #v91-status{margin:0;padding:0 clamp(14px,3vw,28px) .8rem;color:#f4d1e7;font-size:.85rem}
    </style>
    <header><small>Inner Work, Out Loud · Version 9.1 · between Nine and Ten</small><h2>The Living Memory Web</h2></header>
    <div id="v91-wrap">
      <div id="v91-stage" aria-hidden="true"></div>
      <div id="v91-tip"></div>
      <div id="v91-caption">Centre world: guru funny mode — sticky notes, cousin finders and a good scream.</div>
    </div>
    <div id="v91-tools"><button type="button" id="v91-motion" aria-pressed="true">Pause motion</button><button type="button" id="v91-reset">Reset view</button></div>
    <p id="v91-status" role="status">Drag to orbit, scroll or pinch to zoom, hover an orb to read it, tap an orb to open its moment. To go back to the old view use the V7 chip.</p>`;
  (doc.querySelector('main') ?? doc.body).prepend(section);
  const script = doc.createElement('script');
  script.type = 'module';
  script.src = 'https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-nine-one-scene.js?v=6';
  section.append(script);
}
