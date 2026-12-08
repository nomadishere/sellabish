const U="https://cstozxwrwbaufyzbetba.supabase.co",K="sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO",SK="godmode_session_v1";
const board = document.getElementById("board");
const statusLine = document.getElementById("status");
const signIn = document.getElementById("signin");
let signature = "", refreshing = false, boardSessionToken = "";

function storedSession() {
  try { return JSON.parse(localStorage.getItem(SK)); }
  catch { return null; }
}

function rpc(session, name, data = {}) {
  return fetch(U + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: {"Content-Type": "application/json", apikey: K, Authorization: "Bearer " + session.a},
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000)
  });
}

function appendText(parent, tag, text) {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
}

const metricIds = ["count-managers","count-reviewed","count-pass-complete","count-buckets","count-sub","count-active","count-today","count-done"];
const closedStates = ["done","completed","closed"];
const workingStates = ["active","in_progress","running"];
const localDay = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Denver",year:"numeric",month:"2-digit",day:"2-digit"});

function writeMetric(id, value) {
  document.getElementById(id).textContent = value ?? "—";
}

function drawMetrics(items) {
  const buckets = items.filter(item => typeof item.key === "string" && item.key.startsWith("bucket-"));
  const branches = new Set(buckets.flatMap(bucket => Array.isArray(bucket.decisions) ? bucket.decisions : []));
  const tasks = items.filter(item => item.kind === "task" || item.type === "task");
  for (const bucket of buckets) {
    if (Array.isArray(bucket.tasks)) tasks.push(...bucket.tasks.filter(task => task && typeof task === "object"));
  }
  const uniqueTasks = [...new Map(tasks.map((task,index) => [task.id ?? task.key ?? Symbol(index),task])).values()];
  const active = uniqueTasks.filter(task => workingStates.includes(task.status));
  const dated = uniqueTasks.filter(task => closedStates.includes(task.status) && Number.isFinite(Date.parse(task.closed_at || task.completed_at)));
  const today = localDay.format(new Date());
  writeMetric("count-buckets", buckets.length);
  writeMetric("count-sub", branches.size);
  writeMetric("count-active", uniqueTasks.some(task => typeof task.status === "string") ? active.length : null);
  writeMetric("count-today", dated.length ? dated.filter(task => localDay.format(new Date(task.closed_at || task.completed_at)) === today).length : null);
  writeMetric("count-done", buckets.filter(bucket => closedStates.includes(bucket.status)).length);
}

function signal(id, connected, label, pulse = false) {
  const node = document.getElementById(id);
  node.dataset.state = connected ? "connected" : "offline";
  node.querySelector("span").textContent = label;
  if (pulse && !node.hasAttribute("data-pulse")) {
    node.setAttribute("data-pulse", "");
    setTimeout(() => node.removeAttribute("data-pulse"), 1900);
  }
}

const v5Bucket = "bucket-tina-awakens-v5";
const v5TaskFields = [
  ["owner", "Owner"], ["next_action", "Next action"], ["release", "Release"],
  ["acceptance", "Acceptance"], ["evidence", "Evidence"]
];

function taskText(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function appendV5Tasks(parent, tasks, expanded) {
  if (!Array.isArray(tasks) || !tasks.length) return;
  appendText(parent, "h3", "Tasks");
  const list = document.createElement("div");
  list.style.paddingInlineStart = "0.75rem";
  for (const task of tasks) {
    if (!task || typeof task !== "object" || Array.isArray(task)) continue;
    const number = taskText(task.number);
    const title = taskText(task.title) || "Untitled task";
    const status = taskText(task.status) || "Status not recorded";
    const detail = document.createElement("details");
    detail.dataset.v5Task = number;
    detail.open = Boolean(number && expanded.has(number));
    const summary = appendText(detail, "summary", number ? number + ". " + title : title);
    appendText(summary, "span", " · " + status);
    for (const [field, label] of v5TaskFields) {
      const text = taskText(task[field]);
      if (!text) continue;
      const description = appendText(detail, "p", label + " · " + text);
      description.style.whiteSpace = "pre-wrap";
    }
    list.append(detail);
  }
  parent.append(list);
}

function draw(items) {
  const groups = new Map([
    ["Approval Bucket", []], ["Approved plans", []], ["In Motion", []],
    ["Justin Needs to Do", []], ["Done", []]
  ]);
  for (const item of items) {
    if (typeof item.key !== "string") continue;
    if (!item.key.startsWith("bucket-")) {
      if (item.status === "open") groups.get("Justin Needs to Do").push(item);
      continue;
    }
    let group = "Approval Bucket";
    if (["done","completed","closed"].includes(item.status)) group = "Done";
    else if (["active","in_progress","running","blocked"].includes(item.status)) group = "In Motion";
    else if (item.plan_status === "approved") group = "Approved plans";
    groups.get(group).push(item);
  }
  const expanded = new Set(Array.from(board.querySelectorAll("details[data-key][open]"), node => node.dataset.key));
  const expandedV5 = new Set(Array.from(board.querySelectorAll("details[data-v5-task][open]"), node => node.dataset.v5Task));
  board.replaceChildren();
  for (const [label, records] of groups) {
    const section = document.createElement("section");
    appendText(section, "h2", label + " · " + records.length);
    if (!records.length) appendText(section, "p", "No records in this view.");
    for (const record of records) {
      const detail = document.createElement("details");
      detail.dataset.key = record.key;
      detail.open = expanded.has(record.key);
      appendText(detail, "summary", record.title || "Decision " + record.number);
      if (record.owner) appendText(detail, "p", "Owner · " + record.owner);
      if (record.text) appendText(detail, "p", record.text);
      if (record.disposition) appendText(detail, "p", record.disposition);
      if (record.key === v5Bucket) appendV5Tasks(detail, record.tasks, expandedV5);
      section.append(detail);
    }
    board.append(section);
  }
}

function clearPrivateView(message) {
  signature = "";
  board.replaceChildren();
  resetExchange();
  startReview.disabled = true;
  reviewStatus.textContent = "Sign in to start execution.";
  dispatchState = null;
  dispatchRead++;
  renderCircuit(null, [], [], "Sign in to see live activity");
  dispatchSummary.textContent = "Sign in to see the queue.";
  document.getElementById("dispatch-next").textContent = "";
  dispatchJobs.replaceChildren();
  liveManagers.replaceChildren();
  successorList.replaceChildren();
  successorSubmit.disabled = true;
  successorSignature = "";
  managerSignature = "";
  writeMetric("count-live-managers",null);
  dispatchSignature = "";
  stopDispatch.disabled = true;
  document.getElementById("count-dispatched").textContent = "—";
  managerTree.replaceChildren();
  metricIds.forEach(id => writeMetric(id, null));
  signal("library-node", false, "Sign-in required");
  signal("exchange-node", false, "Sign-in required");
  allMessages.replaceChildren();
  allStatus.textContent = "";
  statusLine.textContent = message;
  signIn.hidden = false;
}

async function refresh() {
  const session = storedSession();
  if (!session?.a) {
    boardSessionToken = "";
    clearPrivateView("Sign in to load the project view.");
    return;
  }
  if (boardSessionToken && boardSessionToken !== session.a) {
    clearPrivateView("Checking the Library owner session…");
  }
  boardSessionToken = session.a;
  if (refreshing || document.hidden) return;
  const current = () => storedSession()?.a === session.a;
  refreshing = true;
  try {
    const response = await rpc(session, "gm_web_live_library");
    if (!current()) return;
    if (response.status === 401 || response.status === 403) {
      clearPrivateView("A valid owner session is required.");
      return;
    }
    if (!response.ok) throw Error("Library unavailable");
    const rows = await response.json();
    if (!current()) return;
    if (!Array.isArray(rows)) {
      clearPrivateView("The Project Board is available to the Library owner.");
      return;
    }
    const source = rows.find(row => row.title === "Ryan Awakens Decision Log");
    const items = source ? JSON.parse(source.body) : [];
    if (!Array.isArray(items)) throw Error("Invalid project records");
    const next = JSON.stringify(items);
    const updated = next !== signature;
    if (updated) {
      draw(items);
      signature = next;
    }
    signIn.hidden = true;
    statusLine.textContent = "Library connected";
    drawMetrics(items);
    signal("library-node", true, updated ? "Records updated" : "Connected", updated);
    showCompletedAudit();
    await refreshExchange(session);
    if (current() && allView.open) await refreshAll(session);
  } catch {
    if (!current()) return;
    statusLine.textContent = "The Library could not be refreshed. Retrying automatically.";
    signal("library-node", false, "Refresh unavailable");
  } finally {
    refreshing = false;
    if (!current()) void refresh();
  }
}
const exchange = document.getElementById("exchange");
const exchangeStatus = document.getElementById("exchange-status");
const roomRows = new Map();
const names = {justin:"Juicy", "codex-relay":"Codex, on behalf of Juicy", "my-ryan":"Ryan", "codex-ryan":"Codex"};
let cursor = 0n, exchangeSignature = "";

function resetExchange() {
  cursor = 0n;
  exchangeSignature = "";
  roomRows.clear();
  exchange.replaceChildren();
  exchangeStatus.textContent = "Waiting for Library sign-in…";
}

async function refreshExchange(session) {
  try {
    let after = cursor > 32n ? cursor - 32n : 0n;
    while (true) {
      const response = await rpc(session, "gm_ryan_room_read", {p_after:after.toString()});
      if (!response.ok) throw Error("Exchange unavailable");
      const rows = await response.json();
      if (!Array.isArray(rows) || storedSession()?.a !== session.a) return;
      let next = after;
      for (const row of rows) {
        const id = String(row.id);
        if (!/^[1-9][0-9]*$/.test(id)) continue;
        roomRows.set(id, row);
        if (BigInt(id) > next) next = BigInt(id);
      }
      if (next > cursor) cursor = next;
      if (rows.length !== 100 || next === after) break;
      after = next;
    }
    const sorted = [...roomRows.values()].sort((a,b) => BigInt(a.id) < BigInt(b.id) ? -1 : 1);
    const parents = sorted.filter(row => row.reply_to == null && row.recipient === "both" &&
      (row.author === "justin" || row.author === "codex-relay")).slice(-18);
    const parentIds = new Set(parents.map(row => String(row.id)));
    const shown = sorted.filter(row => parentIds.has(String(row.id)) ||
      (parentIds.has(String(row.reply_to)) && row.recipient === "justin" &&
        (row.author === "my-ryan" || row.author === "codex-ryan")));
    const nextSignature = JSON.stringify(shown);
    const changed = nextSignature !== exchangeSignature;
    if (changed) {
      const nearBottom = exchange.scrollHeight - exchange.scrollTop - exchange.clientHeight < 48;
      exchange.replaceChildren();
      for (const row of shown) {
        const article = document.createElement("article");
        appendText(article, "h3", names[row.author]);
        appendText(article, "p", row.body || "");
        exchange.append(article);
      }
      if (nearBottom) exchange.scrollTop = exchange.scrollHeight;
      exchangeSignature = nextSignature;
    }
    signal("exchange-node", true, changed && shown.length ? "New exchange records" : "Connected", changed && shown.length > 0);
    exchangeStatus.textContent = shown.length ? "Watching the combined Tina conversation" : "No combined messages yet.";
  } catch {
    exchangeStatus.textContent = "Exchange unavailable. Retrying automatically.";
    signal("exchange-node", false, "Refresh unavailable");
  }
}

const managerTree = document.getElementById("manager-tree");
const completedAudit = [
  ["Tina manager", ["Ryan Awakens V3","Software Engineering","Agent Collaboration","Conversation"]],
  ["Library manager", ["V10 Memory Hunter","Codex V8","Indra facilitator","V7 Manager"]],
  ["Release manager", ["Ryan Room Relay","V9 Improver","Agent Reliability","End-to-End Execution"]],
  ["Coordination manager", ["Ryan Awakens 1","Ryan Awakens 2","Ryan Awakens 3","Ryan Awakens 4"]]
];

function showCompletedAudit() {
  if (managerTree.childElementCount) return;
  writeMetric("count-managers", completedAudit.length);
  writeMetric("count-reviewed", completedAudit.reduce((total, entry) => total + entry[1].length, 0));
  for (const [manager, chats] of completedAudit) {
    const branch = document.createElement("details");
    appendText(branch, "summary", manager + " · " + chats.length);
    const list = document.createElement("ul");
    for (const label of chats) appendText(list, "li", label);
    branch.append(list);
    managerTree.append(branch);
  }
}

const allView = document.getElementById("view-all");
const allMessages = document.getElementById("all-messages");
const allStatus = document.getElementById("all-status");
const tinaConversation = "da93f4e2-21d9-4044-89fc-a80b279c6a36";
if (location.hash === "#view-all") allView.open = true;
allView.addEventListener("toggle", () => { if (allView.open) refresh(); });

async function getConversationMessages(session, conversation) {
  const query = new URLSearchParams({
    conversation_id: "eq." + conversation.id,
    order: "id.desc", limit: "12", select: "speaker_name,words,created_at"
  });
  const reply = await fetch(U + "/rest/v1/messages?" + query, {
    headers: {apikey:K, Authorization:"Bearer " + session.a}, signal:AbortSignal.timeout(10000)
  });
  if (!reply.ok) throw Error("Conversation unavailable");
  const rows = await reply.json();
  return rows.filter(row => !String(row.words).startsWith("[[ctx:")).map(row => ({
    label: conversation.name || "Tina", speaker: row.speaker_name, text: row.words, time: row.created_at
  }));
}

async function refreshAll(session) {
  try {
    const reply = await rpc(session, "gm_web_convs");
    if (!reply.ok) throw Error("Conversation list unavailable");
    const listed = await reply.json();
    if (!Array.isArray(listed)) throw Error("Conversation list unavailable");
    const routes = new Map(listed.filter(row => typeof row.id === "string").map(row => [row.id, row]));
    if (!routes.has(tinaConversation)) routes.set(tinaConversation, {id:tinaConversation,name:"Tina"});
    const jobs = [...routes.values()];
    const recent = [];
    let unavailable = 0;
    for (let i = 0; i < jobs.length; i += 6) {
      const results = await Promise.allSettled(jobs.slice(i, i + 6).map(route => getConversationMessages(session, route)));
      for (const result of results) {
        if (result.status === "fulfilled") recent.push(...result.value);
        else unavailable++;
      }
    }
    if (!allView.open || storedSession()?.a !== session.a) return;
    const room = [...roomRows.values()].slice(-40).map(row => ({
      label: "Ryan Room", speaker: names[row.author] || row.author, text: row.body, time: row.created_at
    }));
    const rows = [...recent, ...room].sort((a,b) => (Date.parse(b.time)||0)-(Date.parse(a.time)||0)).slice(0,50);
    const tag = JSON.stringify(rows);
    if (allMessages.dataset.snapshot !== tag || !allMessages.firstChild) {
      allMessages.replaceChildren();
      for (const row of rows) {
        const article = document.createElement("article");
        appendText(article, "strong", row.label + " · " + row.speaker);
        appendText(article, "p", row.text || "");
        allMessages.append(article);
      }
      allMessages.dataset.snapshot = tag;
    }
    allStatus.textContent = rows.length ? rows.length + " recent messages" : "No messages available.";
    if (unavailable) allStatus.textContent += " · " + unavailable + " conversations unavailable";
  } catch {
    allStatus.textContent = "Connected conversations unavailable. Retrying automatically.";
  }
}


const startReview = document.getElementById("start-review");
const stopDispatch = document.getElementById("stop-dispatch");
const reviewStatus = document.getElementById("review-status");
const dispatchSummary = document.getElementById("dispatch-summary");
const dispatchJobs = document.getElementById("dispatch-jobs");
const liveManagers = document.getElementById("live-managers");
let managerSignature = "";
let dispatchState = null, dispatchBusy = false, dispatchSignature = "";
let dispatchRead = 0;
const pendingStates = ["queued","claimed","running"];
const labels = {queued:"Queued",claimed:"Starting",running:"Running",completed:"Turn completed",failed:"Needs attention",stopped:"Stopped",host_wait:"Waiting for host connection",waiting:"Approved · waiting for handoff"};

function renderDispatch(data) {
  dispatchState = data;
  const jobs = Array.isArray(data.jobs) ? data.jobs : [];
  const queued = jobs.filter(job => job.state === "queued").length;
  const active = jobs.filter(job => job.state === "running" || job.state === "claimed").length;
  const complete = jobs.filter(job => job.state === "completed").length;
  const failed = jobs.filter(job => job.state === "failed").length;
  const stopped = jobs.filter(job => job.state === "stopped").length;
  const hosted = jobs.filter(job => job.state === "host_wait").length;
  dispatchSummary.textContent = jobs.length
    ? active + " active · " + queued + " queued · " + complete + " completed · " + failed + " needs attention · " + stopped + " stopped" + (hosted ? " · " + hosted + " waiting for host" : "")
    : "No pass started. Go queues the connected roster.";
  writeMetric("count-pass-complete",jobs.length ? complete : null);
  if (jobs.length) writeMetric("count-active", active);
  document.getElementById("count-dispatched").textContent = data.total_completed ?? "—";
  const next = JSON.stringify(jobs);
  if (next === dispatchSignature) return;
  dispatchSignature = next;
  const expanded = new Set([...dispatchJobs.querySelectorAll("details[open]")].map(el => el.dataset.group));
  dispatchJobs.replaceChildren();
  const groups = new Map();
  for (const job of jobs) {
    const slot = Math.floor((job.ordinal - 1) / 4) + 1;
    if (!groups.has(slot)) groups.set(slot, []);
    groups.get(slot).push(job);
  }
  for (const [slot, group] of groups) {
    const details = document.createElement("details");
    const groupId = String(slot);
    details.dataset.group = groupId;
    details.open = expanded.has(groupId) || group.some(job => job.state === "running");
    appendText(details,"summary","Dispatch group " + groupId + " · " + group.filter(job => pendingStates.includes(job.state)).length + " pending");
    const list = document.createElement("ul");
    for (const job of group) {
      const item = document.createElement("li");
      item.dataset.state = job.state;
      const link = appendText(item,"a",job.title);
      if (/^[0-9a-f-]{36}$/i.test(job.thread_id)) link.href = "codex://threads/" + job.thread_id;
      appendText(item,"span",labels[job.state] || job.state);
      if (job.outcome) appendText(item,"span",job.outcome);
      list.append(item);
    }
    details.append(list);
    dispatchJobs.append(details);
  }
}

function renderManagers(managers) {
  writeMetric("count-live-managers",managers.filter(m => m.layer === 1 && ["claimed","running"].includes(m.state)).length);
  const next = JSON.stringify(managers);
  if (next === managerSignature) return;
  managerSignature = next;
  const expanded = new Set([...liveManagers.querySelectorAll("details[open]")].map(el => el.dataset.slot));
  liveManagers.replaceChildren();
  function addManager(parent, manager, name) {
    const row = document.createElement("div");
    const title = appendText(row,manager.thread_id ? "a" : "strong",name);
    if (manager.thread_id && /^[0-9a-f-]{36}$/i.test(manager.thread_id)) title.href = "codex://threads/" + manager.thread_id;
    appendText(row,"span"," · " + (labels[manager.state] || manager.state));
    if (manager.outcome) appendText(row,"p",manager.outcome);
    parent.append(row);
  }
  for (const branch of managers.filter(m => m.layer === 2)) {
    const children = managers.filter(m => m.layer === 1 && Math.floor((m.slot-1)/4)+1 === branch.slot);
    const details = document.createElement("details");
    details.dataset.slot = String(branch.slot);
    details.open = expanded.has(details.dataset.slot) || children.some(m => m.state === "running");
    appendText(details,"summary","Branch " + branch.slot + " · " + children.length + " workstream managers");
    addManager(details,branch,"Branch manager " + branch.slot);
    const list = document.createElement("ul");
    for (const child of children) {
      const item = document.createElement("li");
      addManager(item,child,"Workstream manager " + child.slot + " · dispatch group " + child.slot);
      list.append(item);
    }
    details.append(list);
    liveManagers.append(details);
  }
}

const successorForm = document.getElementById("successor-form");
const successorList = document.getElementById("successor-list");
const successorManager = document.getElementById("successor-manager");
const successorTarget = document.getElementById("successor-target");
const successorSubmit = document.getElementById("successor-submit");
const successorStatus = document.getElementById("successor-status");
const successorBucket = document.getElementById("successor-bucket");
const bucketFromLibrary = new URL(location.href).searchParams.get("bucket");
if (/^bucket-[a-z0-9-]{1,64}$/.test(bucketFromLibrary || "")) {
  successorBucket.value = bucketFromLibrary;
  successorBucket.required = true;
  document.getElementById("successor-bucket-label").hidden = false;
  successorForm.closest("details").open = true;
  successorSubmit.textContent = "Approve, pin on board and queue";
}
let successorSignature = "", optionSignature = "", successorBusy = false;

function setOptions(select, values) {
  const current = select.value;
  select.replaceChildren();
  for (const [value, label] of values) {
    const option = appendText(select,"option",label);
    option.value = value;
  }
  if (values.some(([value]) => value === current)) select.value = current;
}

function renderSuccessors(data, managers) {
  const eligibleManagers = managers.filter(m => !["failed","stopped"].includes(m.state));
  const choices = eligibleManagers.map(m => [
    [m.run_id,m.layer,m.slot].join(":"),
    (m.layer === 1 ? "Workstream " : "Branch ") + m.slot + " · " + (labels[m.state] || m.state)
  ]);
  const targets = (data.targets || []).map(t => [t.id,t.title]);
  const nextOptions = JSON.stringify([choices,targets]);
  if (nextOptions !== optionSignature) {
    optionSignature = nextOptions;
    setOptions(successorManager,choices);
    setOptions(successorTarget,targets);
  }
  successorSubmit.disabled = successorBusy || !choices.length || !targets.length;
  const items = data.items || [];
  const jobs = dispatchState?.jobs || [];
  const active = jobs.some(j => pendingStates.includes(j.state)) || managers.some(m => pendingStates.includes(m.state)) ||
    items.some(item => pendingStates.includes(item.state));
  const waiting = items.filter(item => item.state === "waiting");
  const hosted = jobs.filter(job => job.state === "host_wait").length;
  const reason = active ? "Work is moving. Open the live hierarchy for owners and receipts."
    : waiting.length ? "Approved assignments are waiting for a verified handoff or an available slot."
    : hosted ? "Local queue is clear. " + hosted + " remote chats need an authenticated sender. Go does not connect those hosts."
    : jobs.length ? "Idle: no approved successor is queued. A completed turn does not close the project."
    : "Ready: no dispatch pass has started.";
  document.getElementById("dispatch-next").textContent = reason;
  const next = JSON.stringify(items);
  if (next === successorSignature) return;
  successorSignature = next;
  successorList.replaceChildren();
  if (!items.length) appendText(successorList,"p","No approved successor queued in this pass.");
  for (const item of items) {
    const row = document.createElement("article");
    row.dataset.state = item.state;
    const title = appendText(row,"a",item.title);
    if (/^[0-9a-f-]{36}$/i.test(item.thread_id)) title.href = "codex://threads/" + item.thread_id;
    if (item.bucket_key) {
      row.dataset.pinned = "true";
      appendText(row,"p","Pinned work · " + item.bucket_key + " · retained through closeout");
      appendText(row,"p",item.native_pin_verified_at
        ? "Codex sidebar pin verified"
        : "Waiting for a confirmed Codex sidebar pin.");
    }
    appendText(row,"p",(labels[item.state] || item.state) + " · after " + (item.layer === 1 ? "workstream " : "branch ") + item.slot);
    appendText(row,"p",item.scope);
    if (item.depends_on) appendText(row,"p","After manager verifies handoff #" + item.depends_on);
    if (item.turn_id) appendText(row,"p","Codex turn receipt · " + item.turn_id);
    if (item.verification_state === "running") {
      row.dataset.state = "running";
      appendText(row,"p","Manager verification in progress");
    }
    if (item.verification_state === "blocked") appendText(row,"p","Manager verification needs attention");
    if (item.verification_turn) appendText(row,"p","Manager verification receipt · " + item.verification_turn);
    if (item.verification_result) appendText(row,"p",item.verification_result);
    if (item.outcome) appendText(row,"p",item.outcome);
    successorList.append(row);
  }
}

successorForm.onsubmit = async event => {
  event.preventDefault();
  const session = storedSession();
  if (!session?.a || successorBusy) return;
  const [run,layer,slot] = successorManager.value.split(":").map(Number);
  if (!run || !layer || !slot || !successorTarget.value) return;
  const scope = document.getElementById("successor-scope");
  const approval = document.getElementById("successor-approval");
  successorBusy = true;
  successorSubmit.disabled = true;
  try {
    const bucket = successorBucket.value.trim();
    const payload = {p_run:run,p_layer:layer,p_slot:slot,
      p_thread:successorTarget.value,p_scope:scope.value.trim(),p_approval:approval.value.trim()};
    if (bucket) payload.p_bucket = bucket;
    const response = await rpc(session,bucket ? "gm_project_pin_approved_bucket" : "gm_project_successors",payload);
    if (!response.ok) throw Error("Approval not recorded");
    const receipt = bucket ? await response.json() : null;
    scope.value = "";
    approval.value = "";
    successorStatus.textContent = receipt?.reused ? "Reused existing handoff #" + receipt.id + "."
      : bucket ? "Approved. Waiting for the Codex sidebar pin before the worker can start."
      : "Approval recorded. The worker will start it after the handoff.";
  } catch {
    successorStatus.textContent = "Approval was not confirmed. Your scope is still here.";
  } finally {
    successorBusy = false;
    refreshDispatch(session);
  }
};

function renderCircuit(data, managers, items, status) {
  document.getElementById("circuit-status").textContent = status;
  const jobs = data?.jobs || [];
  const count = (rows, ...states) => rows.filter(row => states.includes(row.state)).length;
  const live = count(jobs, "claimed", "running");
  const managerLive = count(managers, "claimed", "running");
  const successorLive = count(items, "claimed", "running");
  const verificationLive = items.filter(item => item.verification_state === "running").length;
  const activeTurns = live + successorLive;
  const activeManagers = managerLive + verificationLive;
  const queuedChats = count(jobs, "queued");
  const queuedManagers = count(managers, "queued");
  const queuedSuccessors = count(items, "waiting");
  const queued = queuedChats + queuedManagers + queuedSuccessors;
  const hostWait = count(jobs, "host_wait");
  const failed = count([...jobs, ...managers, ...items], "failed");
  const metrics = {
    queue: [queued, queuedChats + " chats · " + queuedManagers + " manager reviews · " + queuedSuccessors + " handoffs", queued > 0],
    work: [activeTurns, live + " direct · " + successorLive + " successor" +
      (data?.execution_capacity ? " · " + data.execution_capacity + " configured slots" : ""), activeTurns > 0],
    managers: [activeManagers, managerLive + " manager reviews · " + verificationLive + " verifications" +
      (data?.manager_capacity ? " · " + data.manager_capacity + " configured" : ""), activeManagers > 0],
    handoffs: [successorLive, count(items, "waiting") + " waiting", successorLive > 0],
    receipts: [data?.total_completed, "Dispatcher total", false],
    attention: [failed + hostWait, hostWait + " waiting for host", failed + hostWait > 0],
  };
  for (const chip of document.querySelectorAll(".circuit-chip")) {
    const [value, detail, lit] = metrics[chip.dataset.chip];
    const number = chip.querySelector("strong");
    const shown = data ? String(value ?? "—") : "—";
    if (number.textContent !== shown) {
      if (number.textContent !== "—" && shown !== "—" && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
        number.animate([{ opacity: .45 }, { opacity: 1 }], { duration: 360 });
      }
      number.textContent = shown;
    }
    chip.querySelector("small").textContent = data ? detail : "Status unavailable";
    const newReceipt = chip.dataset.chip === "receipts" && shown !== "—"
      && Number(shown) > Number(chip.dataset.lastValue);
    chip.dataset.lastValue = shown;
    if (newReceipt) {
      clearTimeout(chip.receiptTimer);
      chip.setAttribute("data-lit", "");
      chip.receiptTimer = setTimeout(() => chip.removeAttribute("data-lit"), 1800);
    } else if (chip.dataset.chip !== "receipts" || !data) {
      chip.toggleAttribute("data-lit", Boolean(data && lit));
    }
    chip.style.setProperty("--load", Math.min(5, Math.max(1, Number(value) || 1)));
  }
}

async function refreshDispatch(session, action = "status") {
  if (dispatchBusy && action === "status") return;
  const read = ++dispatchRead;
  const current = () => read === dispatchRead && storedSession()?.a === session.a;
  try {
    const dispatchResponse = await rpc(session,"gm_project_dispatch",{p_action:action});
    if (!dispatchResponse.ok) throw Error("Dispatch unavailable");
    const [managerResponse, successorResponse] = await Promise.all([
      rpc(session,"gm_project_dispatch_managers"),rpc(session,"gm_project_successors")
    ]);
    if (!managerResponse.ok || !successorResponse.ok) throw Error("Hierarchy unavailable");
    const [data, managers, successors] = await Promise.all([
      dispatchResponse.json(), managerResponse.json(), successorResponse.json()
    ]);
    if (!current()) return;
    renderDispatch(data);
    renderManagers(managers);
    renderSuccessors(successors, managers);
    const items = successors.items || [];
    const rows = [...(data.jobs || []), ...managers, ...items];
    const running = rows.some(row => ["claimed","running"].includes(row.state));
    const localWaiting = rows.some(row => ["queued","waiting"].includes(row.state));
    const hostWaiting = rows.some(row => row.state === "host_wait");
    const state = !data.enabled ? "Dispatch paused"
      : !data.online ? "Dispatch enabled · waiting for local worker" : running ? "Work in progress"
      : localWaiting ? "Enabled · approved work waiting" : hostWaiting ? "Enabled · remote hosts waiting"
      : "Enabled · ready for the next approval";
    startReview.disabled = Boolean(data.enabled);
    stopDispatch.disabled = !data.enabled;
    reviewStatus.textContent = action === "stop"
      ? "Stop received. In-flight turns can finish. · " + state : state;
    renderCircuit(data, managers, items, state + " · Updated " + new Date().toLocaleTimeString());
  } catch {
    if (!current()) return;
    startReview.disabled = true;
    stopDispatch.disabled = true;
    reviewStatus.textContent = action === "status" ? "Dispatcher status unavailable" : "Request or status could not be confirmed";
    renderCircuit(null, [], [], "Status unavailable");
  } finally {
    if (action !== "status") dispatchBusy = false;
  }
}

async function changeDispatch(action) {
  const session = storedSession();
  if (!session?.a || dispatchBusy || (action === "start" && startReview.disabled)) return;
  dispatchBusy = true;
  startReview.disabled = true;
  stopDispatch.disabled = true;
  reviewStatus.textContent = action === "start" ? "Sending Go…" : "Sending Stop…";
  await refreshDispatch(session, action);
}
startReview.onclick = () => changeDispatch("start");
stopDispatch.onclick = () => changeDispatch("stop");

function refreshLivePage() {
  refresh();
  const session = storedSession();
  if (session?.a && !document.hidden) refreshDispatch(session);
}

async function checkBoardRelease() {
  if (document.hidden || dispatchBusy || successorBusy) return;
  const fieldHasDraft = [...successorForm.querySelectorAll("textarea,input")].some(field => field.value.trim());
  if (fieldHasDraft || successorForm.contains(document.activeElement)) return;
  try {
    const url = new URL(location.href);
    url.hash = "";
    url.searchParams.delete("release");
    const response = await fetch(url, {cache:"no-store"});
    if (!response.ok) return;
    const documentSource = new DOMParser().parseFromString(await response.text(),"text/html");
    const revision = documentSource.querySelector('meta[name="tina-board-release"]')?.content;
    const current = document.querySelector('meta[name="tina-board-release"]')?.content;
    const draftNow = [...successorForm.querySelectorAll("textarea,input")].some(field => field.value.trim());
    if (!revision || revision === current || draftNow || successorForm.contains(document.activeElement)
        || dispatchBusy || successorBusy || document.hidden) return;
    const next = new URL(location.href);
    next.searchParams.set("release",revision);
    location.replace(next);
  } catch {
    // Keep the current page available while the release check retries.
  }
}

refreshLivePage();
setInterval(refreshLivePage, 5000);
setInterval(checkBoardRelease, 30000);
window.addEventListener("focus", () => {
  refreshLivePage();
  checkBoardRelease();
});
window.addEventListener("storage", event => {
  if (event.key !== SK && event.key !== null) return;
  refresh();
});
