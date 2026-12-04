export function installVersionTen(doc) {
 const section=doc.createElement('section');
 section.id='v10-web';
 section.innerHTML=`
 <style>
 #v10-web{background:#100b1c;color:#fff2e9;border-radius:24px;overflow:hidden;border:1px solid #76546b;margin:0 0 2rem}
 #v10-web header,#v10-controls,#v10-detail{padding:clamp(14px,3vw,28px)}
 #v10-web h2{font:clamp(2.8rem,8vw,6rem)/1 Georgia;margin:.1em 0;color:#ffe3a9}
 #v10-frame{position:relative;isolation:isolate;overflow:hidden;aspect-ratio:16/9;background:#281735}
 #v10-frame img,#v10-frame canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
 #v10-frame img{transform-origin:center;will-change:transform}
 #v10-frame canvas{pointer-events:none;mix-blend-mode:screen}
 #v10-controls{display:flex;flex-wrap:wrap;gap:.55rem}
 #v10-web button{min-height:44px;border:1px solid #78b9b5;background:#22182f;color:#c6fff7;border-radius:2rem;padding:.55rem 1rem;font:inherit;cursor:pointer}
 #v10-web button[aria-pressed=true]{background:#ffe3a9;color:#301329}
 #v10-web button:focus-visible{outline:2px solid white;outline-offset:2px}
 #v10-detail{margin:0;padding-top:0;color:#ffd7ed;min-height:5rem}
 </style>
 <header><small>Inner Work, Out Loud · Version Ten</small><h2>God Brain 5.1</h2></header>
 <div id="v10-frame"><img width="1200" height="675" src="https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-ten-worlds.jpg" alt="Golden gyroscope among glass worlds and ribbons of pink and turquoise plasma"><canvas aria-hidden="true"></canvas></div>
 <div id="v10-controls"><button type="button" data-world="0" aria-pressed="true">Whole web</button><button type="button" data-world="1" aria-pressed="false">Lotus library</button><button type="button" data-world="2" aria-pressed="false">Mountain world</button><button type="button" data-world="3" aria-pressed="false">Golden nexus</button><button type="button" id="v10-sound" aria-pressed="false">Sound off</button><button type="button" id="v10-motion" aria-pressed="true">Pause motion</button></div>
 <p id="v10-detail" aria-live="polite">The whole web surrounds one gold nucleus. Choose a world to travel closer.</p>`;
 (doc.querySelector('main')??doc.body).prepend(section);
 const script=doc.createElement('script');
 script.type='module';
 script.src='https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-ten-worlds.js?v=1';
 section.append(script);
}
