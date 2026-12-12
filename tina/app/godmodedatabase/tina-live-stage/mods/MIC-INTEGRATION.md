# mic.js integration (index.html)

Existing line 72: `let micOn=false, micLevel=0, userQuestion=false;` (read at line ~146 by the listening step).

1. Load the mod next to the other mods (before the main script):
```html
<script src="mods/mic.js"></script>
```
2. Replace/extend line 72 (keep the `let`, add the instance + button wiring after it):
```js
let micOn=false, micLevel=0, userQuestion=false;
const tinaMic = TinaMic.create({
  onLevel:    (lvl, speaking) => { micLevel = lvl; },      // 0..1 smoothed RMS
  onQuestion: (q)             => { userQuestion = q; }      // true ~2s after a rising-pitch utterance ends
});
async function setMic(on){
  if(on){ micOn = await tinaMic.start(); }                  // permission prompt appears HERE only
  else  { tinaMic.stop(); micOn = false; micLevel = 0; userQuestion = false; }
  micBtn.textContent = micOn ? 'Mic: on' : 'Mic: off';
}
micBtn.addEventListener('click', () => setMic(!micOn));    // must be a real user click; add a <button id="micBtn">Mic: off</button>
addEventListener('pagehide', () => setMic(false));          // release tracks on leave
```
3. Line ~146 needs no change: `userSpeaking: micOn && micLevel > 0.1` works as-is. If you prefer the VAD gate over a fixed
   0.1, use `userSpeaking: micOn && tinaMic.speaking` (hysteresis, no flicker).

Notes: nothing starts on load; denied permission leaves `micOn=false` (`tinaMic.error === 'NotAllowedError'`).
Audio never leaves the browser (analyser only, not routed to speakers, no network code). Needs HTTPS or localhost.
Test: `node mods/mic.test.js` (mock mic). Question detector limits are documented at the top of mic.js.
