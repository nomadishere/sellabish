/* Bucket 6: green "Listening" light. Shows whenever this page has a live microphone
   (getUserMedia audio track) or browser dictation running. Display only; sends nothing. v1 2026-12-01 */
(function(){
  var live=0,rec=0;
  var el=document.createElement("div");
  el.setAttribute("role","status");el.style.cssText="position:fixed;left:10px;bottom:10px;z-index:99999;display:none;align-items:center;gap:6px;padding:5px 10px;border-radius:14px;background:rgba(0,0,0,.72);color:#fff;font:600 12px system-ui;pointer-events:none";
  el.innerHTML='<span style="width:10px;height:10px;border-radius:50%;background:#1db954;box-shadow:0 0 8px #1db954"></span><span>Listening</span>';
  document.addEventListener("DOMContentLoaded",function(){document.body.appendChild(el)});
  function show(){el.style.display=(live>0||rec>0)?"flex":"none"}
  try{
    var md=navigator.mediaDevices,orig=md&&md.getUserMedia&&md.getUserMedia.bind(md);
    if(orig)md.getUserMedia=function(c){return orig(c).then(function(st){
      st.getAudioTracks().forEach(function(t){
        if(t.__cl)return;t.__cl=1;live++;show();
        var done=function(){if(t.__cl){t.__cl=0;live=Math.max(0,live-1);show()}};
        t.addEventListener("ended",done);
        var st0=t.stop.bind(t);t.stop=function(){st0();done()};
      });
      return st})};
  }catch(e){}
  try{
    var SR=window.SpeechRecognition||window.webkitSpeechRecognition;
    if(SR&&SR.prototype){var s0=SR.prototype.start,e0=SR.prototype.stop,a0=SR.prototype.abort;
      SR.prototype.start=function(){if(!this.__cl){this.__cl=1;rec++;show();var me=this;this.addEventListener("end",function(){if(me.__cl){me.__cl=0;rec=Math.max(0,rec-1);show()}})}return s0.apply(this,arguments)};
    }
  }catch(e){}
})();
