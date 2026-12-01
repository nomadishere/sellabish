const U="https://cstozxwrwbaufyzbetba.supabase.co",K="sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO",SK="godmode_session_v1";
const board = document.getElementById("board");
const statusLine = document.getElementById("status");
const signIn = document.getElementById("signin");
let signature = "", refreshing = false;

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

const metricIds = ["count-managers","count-reviewed","count-buckets","count-sub","count-active","count-today","count-done"];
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
  const expanded = new Set(Array.from(board.querySelectorAll("details[open]"), node => node.dataset.key));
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
  reviewAvailable = false;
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
  if (refreshing || document.hidden) return;
  const session = storedSession();
  if (!session?.a) {
    clearPrivateView("Sign in to load the project view.");
    return;
  }
  refreshing = true;
  try {
    const response = await rpc(session, "gm_web_live_library");
    if (response.status === 401 || response.status === 403) {
      clearPrivateView("A valid owner session is required.");
      return;
    }
    if (!response.ok) throw Error("Library unavailable");
    const rows = await response.json();
    if (!Array.isArray(rows) || !storedSession()?.a) {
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
    await refreshReviewState(session);
    if (allView.open) await refreshAll(session);
  } catch {
    statusLine.textContent = "The Library could not be refreshed. Retrying automatically.";
    signal("library-node", false, "Refresh unavailable");
  } finally {
    refreshing = false;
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
const reviewStatus = document.getElementById("review-status");
const reviewKey = "tina_codex_project_execution_v1";
const reviewBody = "Codex, Justin clicked Go on Tina to start one project management execution pass. Identify the highest-priority already-approved task that is ready and within your access. Carry it through concrete action and verification, then advance another independent approved item if capacity allows. Respect the paused Identity/Reborn rollout and the existing boundaries on spend, deletion, private data, retirement and external communications. Do not treat permission to manage projects as approval for a new task. If an item is blocked or lacks approval, record the blocker or proposal and its owner, and pick another eligible item. Return actual completed changes, evidence, and the next owner. If you have no execution access, say exactly what is missing.";
let reviewSending = false;
let reviewAvailable = false;

function readReview() {
  try { return JSON.parse(sessionStorage.getItem(reviewKey)); }
  catch { return null; }
}

function showReview(receipt) {
  reviewStatus.textContent = receipt?.roomId
    ? "Execution request sent to Codex. Open View All to watch for its reply."
    : receipt?.clientId
      ? "Send not confirmed. Retry uses the same request."
      : reviewAvailable ? "Codex connected · ready for one execution pass" : "Codex route unavailable";
  startReview.disabled = reviewSending || !reviewAvailable || Boolean(receipt?.roomId);
}

async function refreshReviewState(session) {
  try {
    const response = await rpc(session, "gm_tina_target_capabilities");
    const data = response.ok ? await response.json() : null;
    reviewAvailable = data?.codex === true;
  } catch {
    reviewAvailable = false;
  }
  if (reviewSending) return;
  const receipt = readReview();
  const completed = receipt?.roomId && [...roomRows.values()].some(row =>
    String(row.reply_to) === receipt.roomId && row.author === "codex-ryan" && row.recipient === "justin");
  if (completed) {
    sessionStorage.removeItem(reviewKey);
    showReview(null);
    reviewStatus.textContent = "Codex execution replied. Open View All to read it.";
    return;
  }
  showReview(receipt);
}

startReview.onclick = async () => {
  const session = storedSession();
  if (!session?.a || !reviewAvailable || reviewSending) return;
  const receipt = readReview() || {clientId:crypto.randomUUID()};
  if (receipt.roomId) return;
  reviewSending = true;
  startReview.disabled = true;
  reviewStatus.textContent = "Sending the execution request to Codex…";
  try {
    sessionStorage.setItem(reviewKey, JSON.stringify(receipt));
    const response = await rpc(session, "gm_ryan_room_post", {
      p_client_id:receipt.clientId, p_recipient:"codex-ryan", p_body:reviewBody
    });
    if (!response.ok) throw Error("Execution request not confirmed");
    const roomId = String(await response.json());
    if (!/^[1-9][0-9]*$/.test(roomId)) throw Error("Execution receipt missing");
    receipt.roomId = roomId;
    sessionStorage.setItem(reviewKey, JSON.stringify(receipt));
  } catch {
    reviewStatus.textContent = "Send not confirmed. Retry uses the same request.";
  } finally {
    reviewSending = false;
    showReview(receipt);
  }
};

refresh();
setInterval(refresh, 5000);
window.addEventListener("focus", refresh);
window.addEventListener("storage", event => {
  if (event.key !== SK && event.key !== null) return;
  if (!storedSession()?.a) clearPrivateView("Sign in to load the project view.");
  else refresh();
});
