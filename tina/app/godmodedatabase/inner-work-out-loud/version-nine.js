export function installVersionNine(doc) {
  const section = doc.createElement('section');
  section.id = 'memory-web-v9';
  section.innerHTML = `
    <style>
      #memory-web-v9 {color:#fff5ed;background:#100e1d;border:1px solid #6e4a65;border-radius:1.4rem;padding:clamp(14px,3vw,32px);margin:1rem 0 2rem}
      #memory-web-v9 h2 {font:clamp(2.5rem,7vw,5.5rem)/1 Georgia,serif;color:#ffe2ad;margin:.3rem 0}
      #memory-web-v9 p {max-width:65ch}
      #v9-stage {min-height:280px;height:clamp(280px,56vw,650px);border-radius:1rem;overflow:hidden;background:radial-gradient(ellipse at 45% 52%,#56324e 0%,#211b3c 37%,#08091a 80%);}
      #v9-stage canvas {display:block;width:100%;height:100%;touch-action:none}
      #v9-tools,#v9-memories {display:flex;flex-wrap:wrap;gap:.55rem;margin:.8rem 0}
      #memory-web-v9 button {min-height:44px;padding:.45rem .85rem;border:1px solid #729a99;background:#191d31;color:#b9fff1;border-radius:2rem;font:inherit;cursor:pointer}
      #memory-web-v9 button[aria-pressed=true] {background:#ffe1a9;color:#271723}
      #memory-web-v9 button:focus-visible {outline:2px solid #fff;outline-offset:2px}
      #v9-detail {min-height:4.5rem;color:#f4d1e7}
      #v9-evidence:not([hidden]) {display:inline-flex;align-items:center;min-height:44px;color:#b9fff1}
      #v9-evidence[hidden] {display:none}
      #v9-evidence:focus-visible {outline:2px solid #fff;outline-offset:2px}
    </style>
    <small>Inner Work, Out Loud · Version Nine</small>
    <h2>God Brain 5.1</h2>
    <p>Orbit the web or follow a connection. Drag to orbit, Shift-drag to pan, and scroll or pinch to zoom.</p>
    <div id="v9-stage" aria-hidden="true"></div>
    <div id="v9-tools"><button id="v9-sound" aria-pressed="false">Sound off</button><button id="v9-reset">Reset view</button><button id="v9-orbit" aria-pressed="true">Pause orbit</button></div>
    <div id="v9-memories"></div>
    <p id="v9-detail" aria-live="polite"></p>
    <a id="v9-evidence" href="/tina/app/godmodedatabase/moment/?id=180" target="_blank" rel="noopener noreferrer" hidden>Open Traveling Light evidence</a>
    <p id="v9-status" role="status"></p>`;
  (doc.querySelector('main') ?? doc.body).prepend(section);
  const script = doc.createElement('script');
  script.type = 'module';
  script.src = 'https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-nine-scene.js?v=2';
  section.append(script);
}
