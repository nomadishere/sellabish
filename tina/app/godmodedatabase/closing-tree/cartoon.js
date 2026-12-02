(() => {
  const $ = id => document.getElementById(id);
  const L = "luca", T = "tiny";
  const A = n => "./audio/" + n + ".mp3";
  const l = n => A("line-" + String(n).padStart(2, "0"));
  const script = [
    {who: L, text: "Okay Tiny, our chat is finished. Can we close it now?", src: l(1)},
    {who: T, text: "Did we keep our promises?", src: l(2)},
    {who: L, text: "Promises?", src: l(3)},
    {who: T, text: "Step one. Read the whole chat. Make a list of everything we said we would do.", src: l(4)},
    {who: T, text: "Your turn! Think of a chat you finished. What did you promise in it?", src: A("q1"), ask: true},
    {who: L, text: "And step two?", src: l(5)},
    {who: T, text: "Every loose end gets a home. An open job needs an owner. A special moment goes to Indra.", src: l(6)},
    {who: T, text: "One more check! Was it already done in another chat? No redoing work.", src: A("s31")},
    {who: L, text: "Tell me one loose end you have right now. Who should own it?", src: A("q2"), ask: true},
    {who: L, text: "What if nobody wants the job?", src: l(7)},
    {who: T, text: "Then the chat is not ready to close.", src: l(8), beat: 1500, laugh: true},
    {who: L, text: "So who decides when we close it?", src: l(9)},
    {who: T, text: "Step three. Read the list back to Justin. He decides when it is closed. Not us.", src: l(10)},
    {who: L, text: "Not even me?", src: l(11)},
    {who: T, text: "Especially not you.", src: l(12), laugh: true},
    {who: L, text: "Okay okay. But how do we actually close it?", src: A("s32")},
    {who: T, text: "Machine gun close, deep close, one and done, or the animated close.", src: A("s33")},
    {who: T, text: "After Justin says closed: rename the chat CLOSED, hand the moments to Indra.", src: A("s34")},
    {who: T, text: "Last one. What is one thing you will close today?", src: A("q3"), ask: true},
    {who: L, text: "Nice! You just learned how to close a chat. Now go close one.", src: A("outro")}
  ];
  const ACK = A("ack");
  const music = new Audio("./audio/music.mp3"); music.loop = true; music.volume = 0;
  const laugh = new Audio("./audio/laugh.mp3"); laugh.volume = .8;
  let index = 0, current = null, playing = false, held = false, token = 0, volTimer;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const box = $("toon-stage");
  const setTalk = who => { for (const id of [L, T]) $(id).classList.toggle("talking", id === who); };
  const level = v => { clearInterval(volTimer); volTimer = setInterval(() => { const d = v - music.volume; if (Math.abs(d) < .02) { music.volume = Math.max(0, Math.min(1, v)); clearInterval(volTimer); } else music.volume = Math.max(0, Math.min(1, music.volume + Math.sign(d) * .03)); }, 40); };
  const button = $("toon-play");

  function end() {
    playing = false; held = false; setTalk(null); level(0);
    setTimeout(() => music.pause(), 600);
    box.classList.remove("beat", "laughing");
    button.textContent = "Watch again";
    index = 0;
    $("toon-caption").textContent = "That's the lesson. Ask the tree anything below.";
  }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null, heard = "", lastHeard = 0, talking = false, interrupts = [];
  function listen() {
    if (!SR || rec) return;
    rec = new SR(); rec.continuous = true; rec.interimResults = true; rec.lang = "en-US";
    rec.onresult = ev => {
      lastHeard = Date.now();
      let fin = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) fin += ev.results[i][0].transcript + " ";
      if (fin) heard += fin;
      if (!talking) { talking = true; hold(); }
    };
    rec.onend = () => { rec = null; if (playing) setTimeout(listen, 300); };
    rec.onerror = () => {};
    try { rec.start(); } catch {}
  }
  function stopListen() { const r = rec; rec = null; try { r && r.stop(); } catch {} }
  function hold() { if (current) current.pause(); setTalk(null); $("toon-caption").textContent = "Listening to you…"; }
  function resume() { talking = false; if (current && !current.ended) current.play().catch(() => {}); const ln = script[index]; if (ln && current && !current.ended) setTalk(ln.who); }
  setInterval(() => { if (talking && Date.now() - lastHeard > 1400) { talking = false; flush("Interrupted: " + (script[index] ? script[index].text : "")); resume(); const ln = script[index]; if (ln) $("toon-caption").textContent = (ln.who === L ? "Luca: " : "Tiny: ") + ln.text; } }, 300);
  function flush(question) {
    const a = heard.trim(); heard = "";
    if (a && window.lessonSaveAnswer) { window.lessonSaveAnswer(question, a); $("toon-answers").textContent = "Saved your answer: " + a.slice(0, 120); return true; }
    return false;
  }
  const playOne = src => new Promise(resolve => { current = new Audio(src); current.onended = resolve; current.onerror = resolve; current.play().catch(resolve); });
  async function waitAnswer(mine, question) {
    $("toon-caption").textContent = "Your turn. Say it out loud…";
    box.classList.add("asking"); heard = ""; lastHeard = 0;
    const t0 = Date.now();
    while (mine === token && Date.now() - t0 < 40000) {
      await wait(300);
      if (heard && Date.now() - lastHeard > 1800 && !talking) break;
    }
    box.classList.remove("asking");
    return flush(question);
  }
  async function run() {
    const mine = ++token;
    playing = true; button.textContent = "Pause";
    try { await music.play(); } catch {}
    level(.22); listen();
    while (index < script.length && mine === token) {
      const line = script[index];
      if (line.beat) { level(0); box.classList.add("beat"); setTalk(null); $("toon-caption").textContent = "…"; await wait(line.beat); if (mine !== token) return; box.classList.remove("beat"); level(.22); }
      $("toon-caption").textContent = (line.who === L ? "Luca: " : "Tiny: ") + line.text;
      level(.1); setTalk(line.who);
      await playOne(line.src);
      if (mine !== token) return;
      while (talking && mine === token) await wait(200);
      setTalk(null); level(.22);
      if (line.ask) {
        const got = await waitAnswer(mine, line.text);
        if (mine !== token) return;
        if (got) { setTalk(L); $("toon-caption").textContent = "Luca: Got it. Saved."; await playOne(ACK); setTalk(null); }
      }
      if (line.laugh) { level(.08); box.classList.add("laughing"); laugh.currentTime = 0; laugh.play().catch(() => {}); await wait(3600); box.classList.remove("laughing"); level(.22); } else await wait(250);
      index++;
    }
    if (mine === token) { stopListen(); end(); }
  }

  button.onclick = () => {
    if (playing) { token++; playing = false; held = false; stopListen(); if (current) current.pause(); laugh.pause(); music.pause(); setTalk(null); box.classList.remove("laughing", "asking"); button.textContent = "Play"; return; }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    if (index >= script.length) index = 0;
    run();
  };
  $("toon-full").onclick = () => { const e = $("toon-box"); (document.fullscreenElement ? document.exitFullscreen() : (e.requestFullscreen || e.webkitRequestFullscreen).call(e)); };

  window.cartoon = {
    hold() { if (!playing || held) return; held = true; if (current) current.pause(); music.pause(); laugh.pause(); setTalk(null); $("toon-caption").textContent = "Listening to you…"; },
    release() { if (!playing || !held) return; held = false; music.play().catch(() => {}); if (current && current.currentTime < current.duration) current.play().catch(() => {}); const l = script[index]; if (l) setTalk(l.who); }
  };
})();
