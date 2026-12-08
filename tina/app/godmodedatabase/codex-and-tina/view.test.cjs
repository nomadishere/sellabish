const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const {join} = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const page = readFileSync(join(__dirname, "view.js"), "utf8");
const source = page.slice(page.indexOf("async function refresh()"), page.indexOf("const exchange ="));

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return {promise, resolve};
}

function libraryRows(label) {
  return [{title: "Ryan Awakens Decision Log", body: JSON.stringify([{title: label}])}];
}

function fixture() {
  let token = "fixture-signed-owner-a";
  let shown = null;
  const requests = [];
  const drawn = [];
  const cleared = [];
  const context = vm.createContext({
    boardSessionToken: "",
    refreshing: false,
    signature: "",
    statusLine: {},
    signIn: {},
    document: {hidden: false},
    storedSession: () => ({a: token}),
    rpc(session, method) {
      assert.equal(method, "gm_web_live_library");
      const response = deferred();
      requests.push({token: session.a, reply: response.resolve});
      return response.promise;
    },
    draw(items) {
      shown = items[0].title;
      drawn.push(shown);
    },
    clearPrivateView(message) {
      context.signature = "";
      shown = null;
      cleared.push(message);
    },
    drawMetrics() {},
    signal() {},
    showCompletedAudit() {},
    allView: {open: false},
    async refreshExchange() {},
  });
  vm.runInContext(source, context);
  return {
    refresh: context.refresh,
    use(tokenName) { token = tokenName; },
    get shown() { return shown; },
    requests,
    drawn,
    cleared,
  };
}

test("a token swap before the first Library response discards old private records and fetches for the new token", async () => {
  const board = fixture();
  const first = board.refresh();
  assert.equal(board.requests[0].token, "fixture-signed-owner-a");
  board.use("fixture-signed-owner-b");
  board.requests[0].reply({ok: true, json: async () => libraryRows("Owner A only")});
  await first;
  assert.deepEqual(board.drawn, []);
  assert.equal(board.requests.length, 2);
  assert.equal(board.requests[1].token, "fixture-signed-owner-b");
  board.requests[1].reply({ok: true, json: async () => libraryRows("Owner B only")});
  await new Promise(setImmediate);
  assert.deepEqual(board.drawn, ["Owner B only"]);
});

test("a token swap during Library JSON parsing clears the open view and prevents the old body from rendering", async () => {
  const board = fixture();
  const initial = board.refresh();
  board.requests[0].reply({ok: true, json: async () => libraryRows("Previously rendered Owner A")});
  await initial;
  assert.equal(board.shown, "Previously rendered Owner A");

  const jsonStarted = deferred();
  const oldBody = deferred();
  const pending = board.refresh();
  board.requests[1].reply({ok: true, json: () => {
    jsonStarted.resolve();
    return oldBody.promise;
  }});
  await jsonStarted.promise;
  board.use("fixture-signed-other-user");
  await board.refresh();
  assert.equal(board.shown, null);
  assert.deepEqual(board.cleared, ["Checking the Library owner session…"]);
  assert.equal(board.requests.length, 2);

  oldBody.resolve(libraryRows("Owner A only"));
  await pending;
  assert.equal(board.shown, null);
  assert.equal(board.requests[2].token, "fixture-signed-other-user");
  board.requests[2].reply({ok: false, status: 403});
  await new Promise(setImmediate);
  assert.deepEqual(board.drawn, ["Previously rendered Owner A"]);
  assert.equal(board.cleared.at(-1), "A valid owner session is required.");
});
