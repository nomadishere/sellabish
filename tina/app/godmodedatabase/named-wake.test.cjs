const assert = require("node:assert/strict");
const fs = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");
const createGate = require("./named-wake.js");

test("direct quiet and named wake govern both inputs to the same route", () => {
  const gate = createGate();
  const route = "same signed-in conversation and agent";

  assert.equal(gate.canSpeculate(route, "Please stop listening", "Tina"), false);
  assert.equal(gate.isQuiet(route), false);
  assert.equal(gate.commit(route, "Can you please stop listening for now?", "Tina"), "quiet");
  assert.equal(gate.canSpeculate(route, "Hey, Tina", "Tina"), false);
  assert.equal(gate.commit(route, "Can you hear me?", "Tina"), "hold");
  assert.equal(gate.commit(route, "Hey Ryan.", "Tina"), "hold");
  assert.equal(gate.commit(route, "Hey TinaBot.", "Tina"), "hold");
  assert.equal(gate.commit(route, "“Hey, Tina.”", "Tina"), "hold");
  assert.equal(gate.commit(route, "Hey, Tina.", "Tina"), "reply");
  assert.equal(gate.canSpeculate(route, "Let's continue now", "Tina"), true);
});

test("the saved just-listen instruction holds for the direct cue only", () => {
  const gate = createGate();
  assert.equal(gate.commit("tina", "She said “just listen.”", "Tina"), "reply");
  assert.equal(gate.commit("tina", "Please just listen to this example.", "Tina"), "reply");
  assert.equal(gate.commit("tina", "Just listen, please.", "Tina"), "quiet");
  assert.equal(gate.commit("tina", "Hey Claude.", "Tina"), "hold");
  assert.equal(gate.commit("tina", "Hey Tina.", "Tina"), "reply");
  assert.equal(gate.commit("tina", "Please just listen.", "Tina"), "quiet");
});

test("quoted cues and quiet in other agents, chats and accounts stay separate", () => {
  const gate = createGate();
  assert.equal(gate.commit("one", "I said be quiet yesterday", "Professor Indra"), "reply");
  assert.equal(gate.commit("one", "Hey Professor Indra, be quiet please.", "Professor Indra"), "quiet");
  for (const route of ["different agent", "different chat", "different account"]) {
    assert.equal(gate.commit(route, "Let's continue", "Professor Indra"), "reply");
    assert.equal(gate.isQuiet("one"), true);
  }
  assert.equal(gate.commit("one", "Hey Indra.", "Professor Indra"), "hold");
  assert.equal(gate.commit("one", "Hey, Professor Indra, please continue.", "Professor Indra"), "reply");
});

test("typing the cue holds committed speech until the addressed wake", async () => {
  const page = fs.readFileSync(require("node:path").join(__dirname, "index.html"), "utf8");
  const input = { value: "Please be quiet" };
  const replies = [];
  let cancelledPlayback = 0;
  const context = vm.createContext({
    window: { createNamedWakeGate: createGate },
    location: new URL("https://tina.fixture.test/tina/app/godmodedatabase/"),
    $: () => input,
    me: "Woz",
    conv: "Test conversation",
    saved: null,
    target: "Tina",
    AG: ["Tina", "Ryan"],
    live: { mode: "talk", draft: "" },
    ryanUploading: false,
    dictating: false,
    talking: true,
    recog: null,
    liveSpecCancel() {},
    liveAdopt() { return false; },
    liveSend(text) { replies.push(text); },
    cancelPlayback() { cancelledPlayback++; },
    rearmTalk() {},
    async api(path, request) {
      assert.equal(path, "/rest/v1/rpc/gm_tina_named_wake");
      const input = JSON.parse(request.body);
      assert.equal(input.p_conversation_id, "Test conversation");
      assert.equal(input.p_agent, "Tina");
      assert.equal(input.p_commit, true);
      const action = server.commit("owner test route", input.p_message, input.p_agent);
      return { ok: true, async json() { return action; } };
    },
  });
  const server = createGate();
  const composer = page.slice(page.indexOf("var messageSending=false;"), page.indexOf('$("send").onclick=function(){send()}'));
  const voiceCommit = page.slice(page.indexOf("async function liveCommit("), page.indexOf("function liveStop(){"));
  vm.runInContext(composer + voiceCommit, context);

  assert.equal(await vm.runInContext('namedWakeAction("Be quiet", "Alexandra", true)', context), "reply");
  assert.equal(await vm.runInContext('namedWakeAction("Be quiet", "ALL", true)', context), "reply");
  const pendingSend = vm.runInContext("send()", context);
  assert.equal(cancelledPlayback, 1);
  await pendingSend;
  assert.equal(cancelledPlayback, 1);
  assert.equal(input.value, "");
  await vm.runInContext('liveCommit("What do you think?")', context);
  await vm.runInContext('liveCommit("Hey Ryan.")', context);
  assert.deepEqual(replies, []);
  await vm.runInContext('liveCommit("Hey, Tina.")', context);
  assert.deepEqual(replies, ["Hey, Tina."]);
});

test("managed Codex uses one quiet gate for typed and transcribed text", async () => {
  const page = fs.readFileSync(require("node:path").join(__dirname, "index.html"), "utf8");
  const input = { value: "Be quiet." };
  const server = createGate();
  const dispatched = [];
  const context = vm.createContext({
    window: { createNamedWakeGate: createGate },
    location: new URL("https://tina.fixture.test/tina/app/godmodedatabase/"),
    $: () => input,
    me: "Woz",
    conv: "Main Conversation",
    saved: null,
    target: "codex",
    AG: ["Tina", "Ryan"],
    live: { mode: "talk" },
    ryanUploading: false,
    ryanQueue: [],
    dictating: false,
    talking: true,
    recog: null,
    managedRoute: () => true,
    managedChoice: () => true,
    sendManaged: async (recipient, words) => dispatched.push({ recipient, words }),
    liveSpecCancel() {},
    cancelPlayback() {},
    rearmTalk() {},
    liveSend() { assert.fail("managed Codex speech must not reach Tina Voice"); },
    liveAdopt() { assert.fail("managed Codex must not adopt a Tina Voice reply"); },
    async api(path, request) {
      assert.equal(path, "/rest/v1/rpc/gm_tina_named_wake");
      const cue = JSON.parse(request.body);
      assert.equal(cue.p_context_ref, "managed:codex");
      assert.equal(cue.p_agent, "Codex");
      assert.equal(cue.p_commit, true);
      const action = server.commit(cue.p_context_ref, cue.p_message, cue.p_agent);
      return { ok: true, async json() { return action; } };
    },
  });
  const composer = page.slice(page.indexOf("var messageSending=false;"), page.indexOf('$("send").onclick=function(){send()}'));
  const speech = page.slice(page.indexOf("function livePartial("), page.indexOf("function liveStop(){"));
  vm.runInContext(composer + speech, context);

  await vm.runInContext("send()", context);
  await vm.runInContext('liveCommit("Hey, Tina.")', context);
  await vm.runInContext('liveCommit("“Hey, Codex.”")', context);
  assert.deepEqual(dispatched, []);
  await vm.runInContext('liveCommit("Hey, Codex.")', context);
  assert.deepEqual(dispatched, [{ recipient: "codex", words: "Hey, Codex." }]);
  await vm.runInContext('liveCommit("Stop listening.")', context);
  input.value = "Keep chatting.";
  await vm.runInContext("send()", context);
  assert.equal(dispatched.length, 1);
});

test("managed group uses the recipient receipt for typed and transcribed input", async () => {
  const page = fs.readFileSync(require("node:path").join(__dirname, "index.html"), "utf8");
  const input = { value: "Stop listening." };
  const calls = [];
  const receipts = [];
  const context = vm.createContext({
    window: { createNamedWakeGate: createGate },
    location: new URL("https://tina.fixture.test/tina/app/godmodedatabase/"),
    $: () => input,
    me: "Woz",
    conv: "Main Conversation",
    DEF: "Main Conversation",
    saved: null,
    target: "ryan-and-codex",
    AG: ["Tina", "Ryan"],
    live: { mode: "talk" },
    ryanUploading: false,
    ryanQueue: [],
    dictating: false,
    talking: true,
    recog: null,
    crypto: require("node:crypto"),
    liveSpecCancel() {},
    rearmTalk() {},
    liveSend() { assert.fail("managed group speech must not reach Tina Voice"); },
  });
  const routes = page.slice(page.indexOf("var managedChoices={"), page.indexOf("async function managedRpc("));
  const sendManaged = page.slice(page.indexOf("async function sendManaged("), page.indexOf("function chips()"));
  const send = page.slice(page.indexOf("var messageSending=false;"), page.indexOf('$("send").onclick=function(){send()}'));
  const speech = page.slice(page.indexOf("function livePartial("), page.indexOf("function liveStop(){"));
  vm.runInContext(routes + sendManaged + send + speech, context);
  context.managedRpc = async (name, request) => {
    assert.equal(name, "gm_tina_managed_group_post");
    calls.push(request.p_body);
    return calls.length===1?{room_id:null,admitted:[]}:{room_id:"73",admitted:["codex-ryan"]};
  };
  context.linkManagedReplies = () => {};
  context.refreshManagedStatus = () => {};
  context.acceptManagedStatus = (message, receipt) => receipts.push(JSON.parse(JSON.stringify(receipt.participants)));
  vm.runInContext('managedCapabilities["ryan-and-codex"]=true', context);

  await vm.runInContext("send()", context);
  assert.equal(input.value, "");
  assert.deepEqual(receipts, []);
  await vm.runInContext('liveCommit("Hey, Codex.")', context);
  assert.deepEqual(calls, ["Stop listening.", "Hey, Codex."]);
  assert.deepEqual(receipts, [[{ sender: "my-ryan", state: "held" }, { sender: "codex-ryan", state: "pending" }]]);
});
