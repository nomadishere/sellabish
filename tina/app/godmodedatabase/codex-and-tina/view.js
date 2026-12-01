const U="https://cstozxwrwbaufyzbetba.supabase.co",K="sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO",SK="godmode_session_v1";
const board = document.getElementById("board");
const statusLine = document.getElementById("status");
const signIn = document.getElementById("signin");
let signature = "", refreshing = false;

function storedSession() {
  try { return JSON.parse(localStorage.getItem(SK)); }
  catch { return null; }
}

function library(session) {
  return fetch(U + "/rest/v1/rpc/gm_web_live_library", {
    method: "POST",
    headers: {"Content-Type": "application/json", apikey: K, Authorization: "Bearer " + session.a},
    body: "{}",
    signal: AbortSignal.timeout(10000)
  });
}

function appendText(parent, tag, text) {
  const child = document.createElement(tag);
  child.textContent = text;
  parent.append(child);
  return child;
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
    const response = await library(session);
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
    if (next !== signature) {
      draw(items);
      signature = next;
    }
    signIn.hidden = true;
    statusLine.textContent = "Library connected";
  } catch {
    statusLine.textContent = "The Library could not be refreshed. Retrying automatically.";
  } finally {
    refreshing = false;
  }
}
refresh();
setInterval(refresh, 5000);
window.addEventListener("focus", refresh);
window.addEventListener("storage", event => {
  if (event.key !== SK && event.key !== null) return;
  if (!storedSession()?.a) clearPrivateView("Sign in to load the project view.");
  else refresh();
});
