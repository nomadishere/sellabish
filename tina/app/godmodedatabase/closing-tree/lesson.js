const byId = id => document.getElementById(id);
const source = {
  title: "Dream Closing Protocol Version Two",
  status: "Review draft",
  sha256: "4486c31b9d402db5d1b8900c6322046522dbc5cf1ec8c7af1135bf31998e72bf"
};
const scenes = [
  ["Find the promises", "A finished chat is like a project we’re ready to put away. First, read the chat and make a list of what we said we would do."],
  ["Give the loose ends a home", "Check what really got done. If a job is still open, find out who will do it, what decision it needs, or what is blocking it. Send special moments or book ideas to Indra with the clues she’ll need."],
  ["Let Justin close the chat", "Read the list back. If something still has no home, go back and find one. Justin decides when the chat is closed. Then save a record of what happened."]
];
const responses = [
  [/nobody|no one|no.?owner|own|unfinished|left/i, "If nobody owns the job yet, the chat isn’t ready to close. Give it to someone who accepts it, or save it as a proposal in the Approval Bucket.", "Add an example of what to do when no one has accepted an unfinished job."],
  [/indra|book|moment|memory/i, "Give Indra the exact part of the chat and the links that explain why it mattered. Indra has a separate process for saving moments and experiences.", "Add a sample Indra handoff with its source and context."],
  [/close|retire|pin/i, "Justin makes the final close decision. We save what was finished and where the remaining work went. The exact rename and pin steps are still being reviewed.", "Show the final decision and the record it leaves in two distinct steps."],
  [/prove|proof|done|finish|verify/i, "Check what was promised against what actually happened. A test, a saved file, or a confirmed handoff can show what is done.", "Add a simple example of proof beside each kind of finished work."]
];
const key = "tina-closing-tree-v1-" + source.sha256;
let entries;
try {
  const stored = JSON.parse(localStorage.getItem(key) || "[]");
  entries = Array.isArray(stored) ? stored : [];
} catch { entries = []; }
let step = 0;
let pending = null;
let cloudSaving = false;
let speech = null;
const sessionStartedAt = new Date().toISOString();
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audio;
let volume;
let melodyTimer;
let noteIndex = 0;
const tune = [261.63, 329.63, 392, 440, 392, 329.63, 293.66, 0];

function silenceMusic() {
  clearInterval(melodyTimer);
  melodyTimer = null;
  if (volume && audio) volume.gain.setTargetAtTime(0, audio.currentTime, .025);
}

function playMusic() {
  if (!AudioCtx || !byId("music").checked || melodyTimer || !speech || pausedForVoice) return;
  try {
    audio ||= new AudioCtx();
    if (!volume) {
      volume = audio.createGain();
      volume.connect(audio.destination);
    }
    void audio.resume().catch(() => {});
    volume.gain.setTargetAtTime(.055, audio.currentTime, .04);
  } catch { return; }
  const pluck = () => {
    const frequency = tune[noteIndex++ % tune.length];
    if (!frequency) return;
    const oscillator = audio.createOscillator();
    const envelope = audio.createGain();
    const time = audio.currentTime;
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(.001, time);
    envelope.gain.exponentialRampToValueAtTime(.35, time + .03);
    envelope.gain.exponentialRampToValueAtTime(.001, time + .28);
    oscillator.connect(envelope).connect(volume);
    oscillator.start();
    oscillator.stop(time + .31);
  };
  pluck();
  melodyTimer = setInterval(pluck, 330);
}

byId("music-option").hidden = !AudioCtx;
byId("music").onchange = () => byId("music").checked ? playMusic() : silenceMusic();

const canNarrate = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const tree = document.querySelector(".tree");

function stopNarration() {
  if (speech) window.speechSynthesis.cancel();
  speech = null;
  pausedForVoice = false;
  silenceMusic();
  tree.classList.remove("speaking");
  byId("narrate").textContent = "Read aloud";
  byId("read-reply").textContent = "Read answer aloud";
}

function showScene() {
  stopNarration();
  byId("step").textContent = "Step " + (step + 1) + " of " + scenes.length;
  byId("scene-title").textContent = scenes[step][0];
  byId("scene-copy").textContent = scenes[step][1];
  byId("previous").disabled = step === 0;
  byId("next").disabled = step === scenes.length - 1;
  tree.dataset.branch = String(step + 1);
}

byId("previous").onclick = () => { step--; showScene(); };
byId("next").onclick = () => { step++; showScene(); };
function narrate(text, button) {
  if (speech) { stopNarration(); return; }
  if (recognition && !listeningAlong) recognition.stop();
  const utterance = new SpeechSynthesisUtterance(text);
  const localVoice = window.speechSynthesis.getVoices().find(voice => voice.localService && voice.lang.startsWith("en"));
  if (localVoice) utterance.voice = localVoice;
  utterance.rate = .91;
  utterance.pitch = 1.17;
  utterance.onstart = () => { if (speech === utterance) tree.classList.add("speaking"); };
  const finish = () => { if (speech === utterance) stopNarration(); };
  utterance.onend = finish;
  utterance.onerror = finish;
  speech = utterance;
  button.textContent = "Stop reading";
  window.speechSynthesis.speak(utterance);
  playMusic();
}

if (canNarrate) {
  byId("narrate").onclick = event => narrate(scenes[step].join(". "), event.currentTarget);
  byId("read-reply").onclick = event => narrate(byId("reply").textContent, event.currentTarget);
} else byId("narrate").hidden = true;

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let listeningAlong = false;
let pausedForVoice = false;
let resumeTimer;

function stopListening() {
  if (recognition) recognition.abort();
}

function pauseForVoice() {
  clearTimeout(resumeTimer);
  window.cartoon?.hold();
  if (!speech || pausedForVoice) return;
  pausedForVoice = true;
  window.speechSynthesis.pause();
  tree.classList.remove("speaking");
  silenceMusic();
}

function resumeAfterVoice() {
  clearTimeout(resumeTimer);
  resumeTimer = setTimeout(() => {
    window.cartoon?.release();
    if (!speech || !pausedForVoice) return;
    pausedForVoice = false;
    window.speechSynthesis.resume();
    tree.classList.add("speaking");
    playMusic();
  }, 700);
}

function startListening(along) {
  if (recognition) return;
  if (!along) stopNarration();
  const input = new Recognition();
  input.lang = "en-US";
  input.continuous = along;
  input.interimResults = false;
  let receivedText = false;
  input.onspeechstart = () => {
    if (!along) return;
    pauseForVoice();
    byId("listen-status").textContent = "Listening to your question…";
  };
  input.onspeechend = () => {
    if (!along) return;
    resumeAfterVoice();
    byId("listen-status").textContent = "Listening along. Ask or save a question whenever you’re ready.";
  };
  input.onresult = event => {
    const parts = [];
    for (let i = event.resultIndex || 0; i < event.results.length; i++) {
      const result = event.results[i];
      if (result.isFinal === false) continue;
      parts.push(result[0].transcript);
    }
    if (parts.length) {
      receivedText = true;
      const field = byId("question");
      field.value = (field.value + " " + parts.join(" ")).trim().slice(0, 500);
    }
  };
  let failure = false;
  input.onerror = event => {
    if (event.error === "aborted") return;
    failure = true;
    byId("listen-status").textContent = "Browser speech recognition was unavailable. You can type your question.";
  };
  input.onend = () => {
    if (recognition !== input) return;
    recognition = null;
    listeningAlong = false;
    byId("dictate").textContent = "Dictate a question";
    byId("dictate").disabled = false;
    byId("listen").disabled = false;
    byId("listen").setAttribute("aria-pressed", "false");
    byId("listen").textContent = "Listen along";
    if (!failure) byId("listen-status").textContent = receivedText
      ? "Microphone off. Review the question before asking."
      : "Microphone off.";
    resumeAfterVoice();
  };
  try {
    input.start();
    recognition = input;
    listeningAlong = along;
    byId("dictate").disabled = along;
    byId("listen").disabled = !along;
    byId("dictate").textContent = along ? "Dictate a question" : "Stop dictation";
    byId("listen").textContent = along ? "Stop listening" : "Listen along";
    byId("listen").setAttribute("aria-pressed", String(along));
    byId("listen-status").textContent = along ? "Listening along. You can start narration now." : "Recording a question…";
  } catch {
    byId("listen-status").textContent = "Browser speech recognition was unavailable. You can type your question.";
  }
}

if (Recognition) {
  byId("dictate").hidden = false;
  byId("mic-note").hidden = false;
  byId("listen").hidden = false;
  byId("listen-note").hidden = false;
  byId("dictate").onclick = () => recognition ? stopListening() : startListening(false);
  byId("listen").onclick = () => recognition ? stopListening() : startListening(true);
}

byId("ask").onsubmit = event => {
  event.preventDefault();
  const question = byId("question").value.trim();
  if (!question) return;
  const match = responses.find(([pattern]) => pattern.test(question));
  const reply = match?.[1] || "That’s a question worth keeping. The lesson doesn’t have an answer yet, but you can save it for review.";
  const proposal = match?.[2] || "Review this open question and propose an answer.";
  pending = {question, reply, proposal, scene: scenes[step][0], sessionStartedAt, clientId: (crypto.randomUUID ? crypto.randomUUID() : null)};
  byId("reply").textContent = reply;
  byId("read-reply").hidden = !canNarrate;
  byId("save").hidden = false;
  byId("status").textContent = "";
};

function renderBranch() {
  const list = byId("branch");
  list.replaceChildren();
  byId("export").disabled = !entries.length;
  byId("data-settings").hidden = !entries.length;
  if (!entries.length) {
    const item = document.createElement("li");
    item.textContent = "No saved questions yet.";
    list.append(item);
  }
  for (const entry of entries) {
    const item = document.createElement("li");
    const question = document.createElement("strong");
    question.textContent = String(entry.question);
    const proposal = document.createElement("p");
    proposal.textContent = String(entry.proposal);
    item.append(question, proposal);
    if (entry.cloudPending && entry.clientId) {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.textContent = "Retry God Mode save";
      retry.disabled = cloudSaving;
      retry.onclick = () => saveToGodMode(entry);
      item.append(retry);
    }
    list.append(item);
  }
}


const SB = "https://cstozxwrwbaufyzbetba.supabase.co";
const SBK = "sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO";
async function cloudToken() {
  async function getToken() {
    const session = JSON.parse(localStorage.getItem("godmode_session_v1") || "null");
    if (session?.a && session.e > Math.floor(Date.now() / 1000) + 30) return session.a;
    if (!session?.r) return null;
    const response = await fetch(SB + "/auth/v1/token?grant_type=refresh_token", {
      method: "POST",
      headers: {apikey: SBK, "Content-Type": "application/json"},
      body: JSON.stringify({refresh_token: session.r})
    });
    if (!response.ok) return null;
    const updated = await response.json();
    const current = JSON.parse(localStorage.getItem("godmode_session_v1") || "null");
    if (current?.r !== session.r) return current?.a || null;
    localStorage.setItem("godmode_session_v1", JSON.stringify({
      a: updated.access_token, r: updated.refresh_token,
      e: updated.expires_at || Math.floor(Date.now() / 1000) + (updated.expires_in || 3600)
    }));
    return updated.access_token;
  }
  try {
    if (navigator.locks) return await navigator.locks.request("tina-auth-refresh", getToken);
    return await getToken();
  } catch { return null; }
}
async function cloud(fn, body) {
  const token = await cloudToken();
  if (!token) return {ok: false, why: "signin"};
  try {
    const r = await fetch(SB + "/rest/v1/rpc/" + fn, {method: "POST", headers: {apikey: SBK, Authorization: "Bearer " + token, "Content-Type": "application/json"}, body: JSON.stringify(body)});
    const j = await r.json().catch(() => null);
    return {ok: r.ok, data: j};
  } catch { return {ok: false, why: "network"}; }
}
async function cloudSaveEntry(e) {
  return cloud("gm_lesson_save", {p_client_id: e.clientId, p_lesson: source.title, p_scene: e.scene, p_question: e.question, p_reply: e.reply, p_proposal: e.proposal, p_session: e.sessionStartedAt});
}
async function cloudLoad() {
  const r = await cloud("gm_lesson_read", {p_lesson: source.title});
  if (!r.ok || !Array.isArray(r.data)) return;
  const have = new Map(entries.map(entry => [entry.clientId, entry]));
  for (const row of r.data) {
    const existing = have.get(row.client_id);
    if (existing) {
      existing.cloudPending = false;
      continue;
    }
    entries.push({question: row.question, reply: row.reply, proposal: row.proposal, scene: row.scene, sessionStartedAt: row.session_started_at, savedAt: row.saved_at, status: row.status, clientId: row.client_id});
  }
  renderBranch();
}

function retain() {
  try {
    localStorage.setItem(key, JSON.stringify(entries));
    return true;
  } catch { return false; }
}

async function saveToGodMode(entry) {
  if (cloudSaving) return;
  cloudSaving = true;
  byId("status").textContent = "Saving to God Mode…";
  byId("save").disabled = true;
  renderBranch();
  try {
    const result = await cloudSaveEntry(entry);
    if (result.ok) entry.cloudPending = false;
    const local = retain();
    byId("status").textContent = result.ok ? "Saved to God Mode."
      : result.why === "signin" ? "Sign in to God Mode, then retry this question."
      : local ? "God Mode could not save this question. You can retry from your lesson branch."
      : "God Mode could not save this question. Download your branch to keep a copy.";
  } finally {
    cloudSaving = false;
    byId("save").disabled = false;
    renderBranch();
  }
}

byId("save").onclick = () => {
  if (!pending || cloudSaving) return;
  const entry = {...pending, savedAt: new Date().toISOString(), status: "Proposed", cloudPending: true};
  entries.push(entry);
  pending = null;
  byId("save").hidden = true;
  retain();
  void saveToGodMode(entry);
};

byId("clear").onclick = () => {
  entries = [];
  if (retain()) byId("status").textContent = "This browser’s branch was cleared.";
  else byId("status").textContent = "The session was cleared. This browser couldn’t update its stored copy.";
  renderBranch();
};

byId("export").onclick = () => {
  const sessions = new Map();
  for (const entry of entries) {
    const start = entry.sessionStartedAt || entry.savedAt;
    if (!sessions.has(start)) sessions.set(start, []);
    const {cloudPending, ...question} = entry;
    sessions.get(start).push(question);
  }
  const experiences = [...sessions].map(([startedAt, questions]) => ({
    title: "Watching Closing Tree", parent: "Dream Closing Protocol Version Two",
    startedAt, status: "Reviewed questions saved for further review", questions
  }));
  const content = {format: "Tina lesson branch", source, lesson: "Closing Tree", experiences};
  const url = URL.createObjectURL(new Blob([JSON.stringify(content, null, 2) + "\n"], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "closing-tree-lesson-branch.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

function closeMedia() {
  stopListening();
  stopNarration();
}
window.addEventListener("pagehide", closeMedia);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) closeMedia();
});
for (const [title, text] of scenes) {
  const item = document.createElement("li");
  item.textContent = title + ". " + text;
  byId("script").append(item);
}
showScene();
renderBranch();

window.lessonSaveAnswer = (question, answer) => {
  const entry = {question: String(question).slice(0, 500), reply: String(answer).slice(0, 1000), proposal: "Spoken answer recorded in the cartoon lesson.", scene: "Cartoon lesson", sessionStartedAt, clientId: (crypto.randomUUID ? crypto.randomUUID() : null), savedAt: new Date().toISOString(), status: "Answer", cloudPending: true};
  entries.push(entry);
  retain();
  renderBranch();
  return cloudSaveEntry(entry).then(r => { if (r.ok) { entry.cloudPending = false; retain(); renderBranch(); } return r; });
};

cloudLoad();
