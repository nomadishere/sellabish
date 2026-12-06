import assert from "node:assert/strict";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { checkVoiceQuiet } from "./named-wake.ts";

const turn = { conversation: "owner room", context: "private note", agent: "Tina", message: "room conversation" };
const caller = { authorization: "Bearer fixture-user", apikey: "fixture-publishable" };

test("the voice gate checks the signed-in caller without changing quiet state", async () => {
  const request = new Request("https://voice.fixture.test/", { headers: caller });
  const result = await checkVoiceQuiet(async (url, options) => {
    assert.equal(url, "https://db.fixture.test/rest/v1/rpc/gm_tina_named_wake");
    assert.equal(options.headers.authorization, caller.authorization);
    assert.equal(options.headers.apikey, caller.apikey);
    assert.deepEqual(JSON.parse(options.body), {
      p_conversation_id: turn.conversation,
      p_context_ref: turn.context,
      p_agent: turn.agent,
      p_message: turn.message,
      p_commit: false,
    });
    return Response.json("hold");
  }, "https://db.fixture.test", request, turn);
  assert.equal(result, "quiet");
  assert.equal(await checkVoiceQuiet(async () => Response.json("reply"), "https://db.fixture.test", request, turn), "reply");
  assert.equal(await checkVoiceQuiet(async () => Response.json({}, { status: 403 }), "https://db.fixture.test", request, turn), "unavailable");
  assert.equal(await checkVoiceQuiet(() => { throw Error("should not call"); }, "https://db.fixture.test", new Request("https://voice.fixture.test/"), turn), "unavailable");
});

test("the actual Edge handler suppresses model and transcript writes while quiet", async () => {
  const oldFetch = globalThis.fetch;
  const oldDeno = globalThis.Deno;
  let handler;
  const env = {
    SUPABASE_URL: "https://db.fixture.test",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-server",
    ELEVENLABS_API_KEY: "fixture-unused",
  };
  const calls = [];
  globalThis.Deno = {
    env: { get: (key) => env[key] },
    serve: (callback) => { handler = callback; },
  };
  globalThis.fetch = async (target) => {
    calls.push(String(target));
    return Response.json("hold");
  };
  try {
    const source = fs.readFileSync(new URL("./index.ts", import.meta.url), "utf8")
      .replace(/^import "jsr:[^"]+";$/m, "")
      .replaceAll(/from "(.\/[^"]+\.ts)"/g, (_, name) => `from "${new URL(name, import.meta.url).href}"`);
    await import("data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(source)));
    const invoke = (op, headers = caller) => handler(new Request("https://voice.fixture.test/?op=" + op, {
      headers, method: "POST",
      body: JSON.stringify({ agent: turn.agent, conversation_id: turn.conversation, named_wake_context: turn.context, message: turn.message, reply: "A pending reply" }),
    }));
    assert.equal(await (await invoke("chat")).text(), 'data: {"t":"quiet"}\n\n');
    assert.deepEqual(await (await invoke("persist")).json(), { ok: true, suppressed: true, msg_id: null });
    assert.equal((await invoke("chat", {})).status, 503);
    assert.deepEqual(calls, Array(2).fill("https://db.fixture.test/rest/v1/rpc/gm_tina_named_wake"));
  } finally {
    globalThis.fetch = oldFetch;
    globalThis.Deno = oldDeno;
  }
});
