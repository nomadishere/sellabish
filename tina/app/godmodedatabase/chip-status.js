/* Bucket 6 interface: working dot, estimated dollars, pin star on agent chips.
   Self-contained: reads the signed-in session from localStorage, calls gm_web_agent_status,
   decorates #tg buttons. Does not touch the page's own code. v1 2026-12-01 */
(function(){
  var U="https://cstozxwrwbaufyzbetba.supabase.co",K="sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO",SK="godmode_session_v1",PK="gm_pins_v1";
  var st={},busy=false,deco=false;
  var css=document.createElement("style");
  css.textContent=".cs-dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:#9aa0a6;vertical-align:middle}"+
   ".cs-dot.work{background:#1db954;animation:cspulse 1s infinite}.cs-dot.idle{background:#9aa0a6}"+
   "@keyframes cspulse{0%{box-shadow:0 0 0 0 rgba(29,185,84,.6)}100%{box-shadow:0 0 0 8px rgba(29,185,84,0)}}"+
   ".cs-cost{font-size:11px;opacity:.75;margin-left:6px}.cs-pin{cursor:pointer;margin-left:6px;opacity:.55;font-size:13px}.cs-pin.on{opacity:1}";
  document.head.appendChild(css);
  function token(){try{var s=JSON.parse(localStorage.getItem(SK)||"null");return s&&s.a}catch(e){return null}}
  function pins(){try{return JSON.parse(localStorage.getItem(PK)||"[]")}catch(e){return[]}}
  function setPins(p){try{localStorage.setItem(PK,JSON.stringify(p))}catch(e){}}
  function ago(s){if(s==null)return"never spoke";if(s<60)return s+"s ago";if(s<3600)return Math.round(s/60)+"m ago";return Math.round(s/3600)+"h ago"}
  function decorate(){
    var tg=document.getElementById("tg");if(!tg)return;
    deco=true;
    var p=pins(),btns=[].slice.call(tg.querySelectorAll("button.pill[data-t]"));
    btns.forEach(function(b){
      var a=b.dataset.t,i=st[a];if(!i||a==="ALL")return;
      var sig=(i.working?"w":"i")+"|"+i.cost_today+"|"+(p.indexOf(a)>=0?1:0)+"|"+Math.floor((i.last_s||0)/60);
      if(b.dataset.cs===sig)return;
      b.dataset.cs=sig;
      [].slice.call(b.querySelectorAll(".cs-dot,.cs-cost,.cs-pin")).forEach(function(n){n.remove()});
      var d=document.createElement("span");d.className="cs-dot "+(i.working?"work":"idle");
      d.title=(i.working?"Working now":"Idle")+", last spoke "+ago(i.last_s);
      b.insertBefore(d,b.firstChild);
      if(i.cost_today>0){var c=document.createElement("span");c.className="cs-cost";c.textContent="~$"+Number(i.cost_today).toFixed(2);c.title="Estimated spend today (characters/4 x model price)";b.appendChild(c)}
      var s=document.createElement("span");s.className="cs-pin"+(p.indexOf(a)>=0?" on":"");s.textContent="★";s.title="Pin to front";
      s.onclick=function(e){e.stopPropagation();var q=pins(),k=q.indexOf(a);if(k>=0)q.splice(k,1);else q.push(a);setPins(q);b.dataset.cs="";order();decorate()};
      b.appendChild(s);
    });
    order();deco=false;
  }
  function order(){
    var tg=document.getElementById("tg");if(!tg)return;var p=pins();if(!p.length)return;
    var first=tg.firstChild;
    p.slice().reverse().forEach(function(a){var b=tg.querySelector('button.pill[data-t="'+a+'"]');if(b&&b!==first){tg.insertBefore(b,tg.firstChild)}});
  }
  function load(){
    if(busy||document.hidden)return;var t=token();if(!t)return;busy=true;
    fetch(U+"/rest/v1/rpc/gm_web_agent_status",{method:"POST",headers:{apikey:K,Authorization:"Bearer "+t,"Content-Type":"application/json"},body:"{}"})
     .then(function(r){return r.ok?r.json():null}).then(function(j){if(j&&typeof j==="object"){st=j;decorate()}}).catch(function(){}).then(function(){busy=false});
  }
  var tg0=document.getElementById("tg");
  if(tg0)new MutationObserver(function(){if(!deco)decorate()}).observe(tg0,{childList:true});
  load();setInterval(load,3000);
})();
