/* Bucket 5: live push. Opens a Supabase Realtime socket on public.messages (RLS applies, so you only
   hear rows you may read). On any new message it asks the page to refresh the open chat at once.
   The 1.5 s refresh stays as the fallback. v1 2026-12-01 */
(function(){
  var U="https://cstozxwrwbaufyzbetba.supabase.co",K="sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO",SK="godmode_session_v1";
  var ws=null,ref=0,hb=null,retry=1000,last=0;
  function token(){try{var s=JSON.parse(localStorage.getItem(SK)||"null");return s&&s.a}catch(e){return null}}
  function send(o){try{ws&&ws.readyState===1&&ws.send(JSON.stringify(o))}catch(e){}}
  function open(){
    var t=token();if(!t){setTimeout(open,3000);return}
    try{ws=new WebSocket(U.replace("https","wss")+"/realtime/v1/websocket?apikey="+K+"&vsn=1.0.0")}catch(e){return}
    ws.onopen=function(){retry=1000;
      send({topic:"realtime:gm-msgs",event:"phx_join",ref:String(++ref),join_ref:"1",payload:{config:{broadcast:{self:false},presence:{key:""},postgres_changes:[{event:"INSERT",schema:"public",table:"messages"}]},access_token:t}});
      clearInterval(hb);hb=setInterval(function(){send({topic:"phoenix",event:"heartbeat",payload:{},ref:String(++ref)});var n=token();if(n&&n!==t){t=n;send({topic:"realtime:gm-msgs",event:"access_token",payload:{access_token:n},ref:String(++ref)})}},25000)};
    ws.onmessage=function(m){var d;try{d=JSON.parse(m.data)}catch(e){return}
      if(d.event==="postgres_changes"||(d.payload&&d.payload.data&&d.payload.data.type==="INSERT")){
        var now=Date.now();if(now-last<250)return;last=now;
        try{window.gmPoll&&window.gmPoll(false)}catch(e){}}};
    ws.onclose=function(){clearInterval(hb);setTimeout(open,retry);retry=Math.min(retry*2,30000)};
    ws.onerror=function(){try{ws.close()}catch(e){}};
  }
  open();
})();
