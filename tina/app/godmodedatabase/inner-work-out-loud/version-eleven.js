export function installVersionEleven(doc) {
 const section=doc.createElement('section');
 section.id='v11-web';
 section.innerHTML=`
 <style>
 #v11-web{color:#fff2e9;background:#110c20;border:1px solid #936781;border-radius:1.5rem;overflow:hidden;margin-bottom:2rem}
 #v11-web header,#v11-controls,#v11-detail{padding:clamp(12px,3vw,28px)}
 #v11-web h2{font:clamp(2.5rem,7vw,6rem)/1 Georgia;margin:.1em 0;color:#ffe3a9}
 #v11-stage{position:relative;min-height:280px;height:clamp(280px,55vw,650px);overflow:hidden;background:#140e26 url('https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-ten-worlds.jpg') center/cover}
 #v11-stage canvas{width:100%;height:100%;display:block;touch-action:none}
 #v11-stage canvas[hidden]{display:none}
 #v11-controls{display:flex;flex-wrap:wrap;gap:.6rem}
 #v11-web button{min-height:44px;border:1px solid #78b9b5;background:#21162f;color:#c6fff7;border-radius:2rem;padding:.5rem .9rem;font:inherit;cursor:pointer}
 #v11-web button:focus-visible{outline:2px solid #fff;outline-offset:2px}
 #v11-web button[hidden]{display:none}
 #v11-detail{margin:0;padding-top:0;min-height:4.5rem;color:#ffdbed}
 </style>
 <header><small>Inner Work, Out Loud · Version Eleven</small><h2>The Lotus Library</h2></header>
 <div id="v11-stage" aria-hidden="true"></div>
 <div id="v11-controls">
  <button type="button" id="v11-enter">Enter the library</button>
  <button type="button" id="v11-back" hidden>Return to web</button>
  <button type="button" id="v11-forward" hidden>Move forward</button>
  <button type="button" id="v11-left" hidden>Turn left</button>
  <button type="button" id="v11-right" hidden>Turn right</button>
  <button type="button" id="v11-sound" aria-pressed="false">Sound off</button>
 </div>
 <p id="v11-detail" aria-live="polite">Enter through the lotus orb. The transition holds for a beat before the library opens.</p>`;
 (doc.querySelector('main')??doc.body).prepend(section);
 const script=doc.createElement('script');
 script.type='module';script.src='https://sellabish.com/tina/app/godmodedatabase/inner-work-out-loud/version-eleven-library.js?v=1';
 section.append(script);
}
