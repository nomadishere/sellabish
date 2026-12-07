/* Tina style v2 loader. Default on. ?style=old or the switch (bottom left) returns to the previous look. */
(function(){
 var KEY='tina_style',h=document.documentElement,q=new URLSearchParams(location.search).get('style'),v;
 try{if(q==='old'||q==='v2')localStorage.setItem(KEY,q==='old'?'old':'v2');v=localStorage.getItem(KEY)||'v2'}catch(e){v=q==='old'?'old':'v2'}
 function apply(x){if(x==='old'){h.removeAttribute('data-tina-style')}else{h.setAttribute('data-tina-style','v2')}}
 var l=document.createElement('link');l.rel='stylesheet';l.href='/tina/app/style/tina-style-v2.css';document.head.appendChild(l);
 apply(v);
 function mk(){if(document.getElementById('tina-style-switch')||!document.body)return;var d=document.createElement('div');d.id='tina-style-switch';
  var b=document.createElement('button');b.type='button';b.setAttribute('aria-label','Switch interface style');function t(){b.textContent=h.getAttribute('data-tina-style')==='v2'?'Style: new':'Style: old'}t();
  b.onclick=function(){var n=h.getAttribute('data-tina-style')==='v2'?'old':'v2';try{localStorage.setItem(KEY,n)}catch(e){}apply(n);t()};d.appendChild(b);document.body.appendChild(d)}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mk);else mk();
})();
