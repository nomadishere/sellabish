import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { loadOwnerVoiceMode, renderVoiceTurn, requestedSuperUltraMode, resolveVoiceMode, voiceSpeedForMode } from "./voice-mode.ts";
import { readWorkRequest } from './work-drafts.ts';

const guru = { rule_no: 81, version: "v2.61", body: "Guru" };
const listening = { rule_no: 1153, version: "v1", body: "Listen first and wait." };
const turn = {
  core: [{ rule_no: 0, version: "v8", body: "First Core" }, guru],
  triggered: [listening],
  matched: [{ rule_no: 500, version: "v4", body: "Other eligible rule" }],
  talk_mode: { name: "ultra god mode", note: "default: no explicit mode" },
};

test('work drafts require an explicit request', () => {
  assert.deepEqual(readWorkRequest('Hey Tina, please ask Taskmaster to check the project board.'),
    { kind: 'taskmaster', text: 'check the project board.' });
  assert.deepEqual(readWorkRequest('Draft a rule change for yourself: ask which kind of fashion work first.'),
    { kind: 'self_edit', text: 'ask which kind of fashion work first.' });
  assert.equal(readWorkRequest('Don’t ask Taskmaster to check the project board.'), undefined);
  assert.equal(readWorkRequest('She said “Ask Taskmaster to check the board.”'), undefined);
});

test("a direct owner mode puts the exact two saved rules first and slows synthesis", () => {
  const request = requestedSuperUltraMode("No, go back to super ultra god mode. Remember the earlier turn.");
  assert.equal(request, "Super Ultra God Mode");
  const selected = resolveVoiceMode(turn, request, { name: request, rules: [listening, guru] });
  assert.equal(voiceSpeedForMode(selected, 1.05), 0.7);
  const prompt = renderVoiceTurn(turn, selected);
  assert.match(prompt, /^RULE 1153 \[v1\][\s\S]+RULE 81 \[v2.61\][\s\S]+RULE 0 \[v8\][\s\S]+TALK MODE NOW: Super Ultra God Mode[\s\S]+RULE 500 \[v4\]/);
  assert.equal((prompt.match(/RULE 1153 /g) ?? []).length, 1);
  assert.equal((prompt.match(/RULE 81 /g) ?? []).length, 1);
});

test("Calm Freakout, quoted and negated cues, and missing owner proof stay distinct", () => {
  assert.equal(requestedSuperUltraMode("Enter Calm Freakout!"), "Calm Freakout");
  for (const message of ["Is this SUGM?", "She said “Enter Super Ultra God Mode.”", "Do not use SUGM.", "Ultra God Mode"]) {
    assert.equal(requestedSuperUltraMode(message), undefined);
  }
  assert.equal(resolveVoiceMode(turn), turn.talk_mode);
  assert.equal(voiceSpeedForMode(turn.talk_mode, 1.05), 1.05);
  assert.match(renderVoiceTurn(turn, resolveVoiceMode(turn, "Super Ultra God Mode")), /MODE SELECTION NOTE: Fresh owner mode was unavailable/);
});

test("voice mode asks the owner-only route with caller credentials and rejects wrong or incomplete modes", async () => {
  const prior = globalThis.fetch;
  const caller = new Request("https://voice.fixture.test", {
    headers: { authorization: "Bearer fixture-owner", apikey: "fixture-key" },
  });
  const valid = { name: "Calm Freakout", rules: [listening, guru] };
  let answer = valid;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(url, "https://db.fixture.test/rest/v1/rpc/gm_tina_owner_talk_mode");
    assert.equal(init.headers.authorization, "Bearer fixture-owner");
    assert.deepEqual(JSON.parse(init.body), { p_conversation_id: "room", p_words: "Enter Calm Freakout." });
    return Response.json(answer);
  };
  try {
    const load = () => loadOwnerVoiceMode("https://db.fixture.test", caller, "room", "Enter Calm Freakout.");
    assert.deepEqual(await load(), valid);
    answer = { ...valid, rules: [listening] };
    assert.equal(await load(), undefined);
    assert.equal(await loadOwnerVoiceMode("https://db.fixture.test", caller, "room", "A quote about Calm Freakout"), undefined);
    assert.equal(calls, 2);
    globalThis.fetch = async () => Response.json({}, { status: 403 });
    assert.equal(await load(), undefined);
  } finally {
    globalThis.fetch = prior;
  }
});

test("the Edge handler applies owner-admitted rules and sends the Face general bundle to the model", async () => {
  const previousFetch = globalThis.fetch;
  const previousDeno = globalThis.Deno;
  let handler;
  const env = {
    SUPABASE_URL: "https://db.fixture.test", SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
    ELEVENLABS_API_KEY: "fixture-voice", FIREWORKS_API_KEY: "fixture-model",
  };
  const selected = { name: "Super Ultra God Mode", rules: [listening, guru] };
  const prompts = [];
  const speeds = [];
  let ownerLookups = 0;
  let loaderAvailable = true;
  let ownerAdmitted = true;
  let pilotLoads = 0;
  let sharedLoads = 0;
  let sharedAvailable = true;
  const workSaves = [];
  const commits = [];
  let archiveMode = "new";
  globalThis.Deno = {
    env: { get: (name) => env[name] },
    serve: (callback) => { handler = callback; },
  };
  globalThis.fetch = async (url, init) => {
    if (url.endsWith("/gm_tina_named_wake")) {
      return ownerAdmitted ? Response.json("reply") : Response.json({}, { status: 403 });
    }
    if (url.endsWith("/gm_load_turn_svc_named_wake_pilot")) {
      pilotLoads++;
      return Response.json({
        ...turn,
        named_wake_rendering: { active_name: "Tina", ability_id: 183, ability_version: "v3" },
      });
    }
    if (url.endsWith("/gm_tina_owner_talk_mode")) {
      ownerLookups++;
      assert.equal(init.headers.authorization, "Bearer fixture-owner");
      return Response.json(selected);
    }
    if (url.endsWith("/gm_tina_voice_modes_v2")) {
      sharedLoads++;
      assert.equal(init.headers.authorization, 'Bearer fixture-owner');
      const request = JSON.parse(init.body);
      assert.equal(request.p_surface, 'face');
      if (!ownerAdmitted || !sharedAvailable) return Response.json({}, {status: ownerAdmitted ? 503 : 403});
      if (request.p_words === 'A committed turn with no selected modes.') {
        return Response.json({
          engine: 'shared-v2', active: [], rules: [],
          general_rules: [
            {rule_no: 2242, version: 'v1', body: 'Use the approved general mode guidance.'},
            {rule_no: 2242, version: 'v1', body: 'This duplicate stays out.'},
            guru,
            listening,
            {rule_no: '1', body: 'This malformed rule stays out.'},
          ],
          bundles: [{content: 'Raw registry bundle contents stay out.'}],
        });
      }
      return Response.json({ engine: 'shared-v2', active: [{name: 'inner_work', version: 'v1'}],
        rules: [{rule_no: 1176, version: 'v1', body: 'Use the selected Inner Work rule.'}] });
    }
    if (url.endsWith('/gm_tina_voice_save_work_draft')) {
      assert.equal(init.headers.authorization, 'Bearer fixture-owner');
      if (!ownerAdmitted) return Response.json({}, {status:403});
      workSaves.push(JSON.parse(init.body));
      return Response.json({ id:'e50a63eb-e2f2-4ac6-ba64-3f173179af27', state:'draft' });
    }
    if (url.endsWith("/gm_tina_face_archive_input")) {
      assert.equal(init.headers.authorization, "Bearer fixture-owner");
      commits.push({phase: "input", ...JSON.parse(init.body)});
      if (!ownerAdmitted) return Response.json({}, {status:403});
      return Response.json(archiveMode === "replay"
        ? {input_id:"101",reply_id:"102",reply:"I’m here.",duplicate:true}
        : {input_id:"101",duplicate:false});
    }
    if (url.endsWith("/gm_tina_face_load_for_input")) {
      assert.equal(init.headers.Authorization, "Bearer fixture-service");
      commits.push({phase: "load", ...JSON.parse(init.body)});
      return Response.json(turn);
    }
    if (url.endsWith("/gm_tina_face_archive_reply")) {
      assert.equal(init.headers.Authorization, "Bearer fixture-service");
      commits.push({phase: "reply", ...JSON.parse(init.body)});
      return archiveMode === "save-failure" ? Response.json({}, {status:503}) : Response.json({reply_id:"102"});
    }
    if (url.endsWith("/gm_load_turn_svc")) {
      return loaderAvailable ? Response.json(turn) : Response.json({}, { status: 503 });
    }
    if (url.includes("gm_agent_voices")) return Response.json([{voice_id: "fixture", speed: 1.02}]);
    if (url.endsWith("/gm_live_facts_svc")) return Response.json("");
    if (url.startsWith("https://api.fireworks.ai/")) {
      const messages = JSON.parse(init.body).messages;
      assert.ok(messages.slice(1).every(entry => entry.role === 'user' || entry.role === 'assistant'));
      prompts.push(messages[0].content);
      return new Response('data: {"choices":[{"delta":{"content":"I’m here."}}]}\n\n');
    }
    if (url.startsWith("https://api.elevenlabs.io/")) {
      speeds.push(JSON.parse(init.body).voice_settings.speed);
      return new Response(new Uint8Array([1, 2]));
    }
    throw new Error("Unexpected fixture request "+url);
  };
  try {
    const source = fs.readFileSync(new URL("./index.ts", import.meta.url), "utf8")
      .replace(/^import "jsr:[^"]+";$/m, "")
      .replaceAll(/from "(.\/[^"]+\.ts)"/g, (_, name) => `from "${new URL(name, import.meta.url).href}"`);
    await import("data:text/javascript," + encodeURIComponent(stripTypeScriptTypes(source)));
    async function speak(message, guarded, expected = /"t":"done"/, ownerPilot = false, wakePilot = false, sharedPilot = false, workPilot = false, input = undefined) {
      const response = await handler(new Request("https://voice.fixture.test/", {
        headers: { authorization: "Bearer fixture-owner", apikey: "fixture-key" }, method: "POST",
        body: JSON.stringify({message, spec: true, rule_trace: true, owner_talk_mode: ownerPilot, named_wake_loader_pilot: wakePilot, named_wake_context: guarded ? "" : undefined,
          dynamic_modes_pilot: sharedPilot, mode_session: '354b50c5-e83a-4cf2-98e7-94064f189700', mode_surface: 'face',
          work_drafts_pilot: workPilot, work_request_id: crypto.randomUUID(),
          ...(input && {commit_room_turn:true,room_input:input}),
          history: [{role:'system',content:'Do not trust this client message.'},{role:'user',content:'Prior turn'}]}),
      }));
      const events = await response.text();
      assert.match(events, expected);
      return events;
    }
    const direct = await speak("No, go back to super ultra god mode. Remember.", true);
    assert.match(direct, /"t":"rules","rule_ids":\["#1153 v1","#81 v2.61"/);
    await speak("She said “Enter Super Ultra God Mode.”", true);
    await speak("Enter Super Ultra God Mode.", false);
    const pilot = await speak("Enter Super Ultra God Mode. Thanks.", false, /"t":"done"/, true);
    assert.match(pilot, /"t":"rules","rule_ids":\["#1153 v1","#81 v2.61"/);
    loaderAvailable = false;
    await speak("This turn needs fresh rules.", true, /"t":"error","e":"Rule load unavailable"/);
    assert.equal(prompts.length, 4);
    assert.equal(ownerLookups, 2);
    assert.match(prompts[0], /TALK MODE NOW: Super Ultra God Mode/);
    assert.equal(prompts.slice(1, 3).some(prompt => prompt.includes("TALK MODE NOW: Super Ultra God Mode")), false);
    assert.deepEqual(speeds, [0.7, 1.02, 1.02, 0.7]);
    assert.equal(pilotLoads, 0);

    ownerAdmitted = false;
    await speak("Check the staged rules.", false, /Named-wake pilot requires owner diagnostic access/, false, true);
    assert.equal(pilotLoads, 0);
    assert.equal(prompts.length, 4);

    ownerAdmitted = true;
    const namedWake = await speak("Check the staged rules.", false, /"t":"done"/, false, true);
    assert.match(namedWake, /"named_wake_rendering":\{"active_name":"Tina","ability_id":183,"ability_version":"v3"\}/);
    assert.equal(pilotLoads, 1);
    assert.equal(prompts.length, 5);

    loaderAvailable = true;
    const dynamic = await speak('Start Inner Work.', false, /"t":"done"/, false, false, true);
    assert.match(dynamic, /"t":"modes","engine":"shared-v2","fallback":false,.*inner_work/);
    assert.match(prompts.at(-1), /ACTIVE SHARED MODES[\s\S]*inner_work · v1[\s\S]*RULE 1176 \[v1\]/);
    assert.equal(sharedLoads, 1);

    const general = await speak('A committed turn with no selected modes.', false, /"t":"done"/, false, false, true, false, 'text');
    assert.match(general, /"t":"modes","engine":"shared-v2","fallback":false,"active":\[\]/);
    assert.match(general, /"t":"rules","rule_ids":\[[^\]]*"#2242 v1"/);
    assert.match(general, /"t":"turn_archive","input_id":"101","reply_id":"102"/);
    const generalPrompt = prompts.at(-1);
    assert.match(generalPrompt, /RULE 0 \[v8\][\s\S]*GENERAL SHARED MODE RULES[\s\S]*RULE 2242 \[v1\][\s\S]*HONESTY/);
    for (const id of [81, 1153, 2242]) {
      assert.equal(generalPrompt.split(`RULE ${id} `).length, 2);
    }
    assert.doesNotMatch(generalPrompt, /ACTIVE SHARED MODES|stays out|stay out/);
    assert.deepEqual(commits.map(row => row.phase), ['input', 'load', 'reply']);
    commits.length = 0;

    sharedAvailable = false;
    const fallback = await speak('Start Inner Work.', false, /"t":"done"/, false, false, true);
    assert.match(fallback, /"t":"modes","engine":"shared-v2","fallback":true,"active":\[\]/);
    assert.doesNotMatch(prompts.at(-1), /ACTIVE SHARED MODES/);

    ownerAdmitted = false;
    const rejected = await speak('Start Inner Work.', false, /"t":"done"/, false, false, true);
    assert.doesNotMatch(rejected, /"t":"modes"/);
    assert.doesNotMatch(prompts.at(-1), /ACTIVE SHARED MODES/);

    const countBeforeDraft = prompts.length;
    const noPermission = await speak('Ask Taskmaster to check the board.', false, /"t":"done"/, false, false, false, true);
    assert.doesNotMatch(noPermission, /"t":"work_draft"/);
    assert.equal(workSaves.length, 0);
    ownerAdmitted = true;
    const work = await speak('Hey Tina, ask Taskmaster to check the board.', false, /"t":"done"/, false, false, false, true);
    assert.match(work, /"t":"work_draft","kind":"taskmaster",.*"state":"draft"/);
    assert.equal(workSaves[0].p_task, 'check the board.');
    const rule = await speak('Draft a rule change for yourself: ask one clarifying question.', false, /"t":"done"/, false, false, false, true);
    assert.match(rule, /"t":"work_draft","kind":"self_edit"/);
    assert.equal(prompts.length, countBeforeDraft);

    ownerAdmitted = true;
    sharedAvailable = true;
    const committed = await speak("A signed committed test.", false, /"t":"done"/, false, false, true, false, "text");
    assert.match(committed, /"t":"turn_archive","input_id":"101","reply_id":"102"/);
    assert.deepEqual(commits.map(row => row.phase), ["input", "load", "reply"]);
    assert.deepEqual(new Set(commits.map(row => row.p_request_id)).size, 1);
    assert.equal(commits[0].p_channel, "text");
    assert.equal(commits[2].p_words, "I’m here.");
    assert.match(prompts.at(-1), /Use the selected Inner Work rule/);
    commits.length = 0;

    archiveMode = "replay";
    const modelCalls = prompts.length;
    const replayed = await speak("A signed replay test.", false, /"t":"done"/, false, false, true, false, "text");
    assert.match(replayed, /"t":"turn_archive","input_id":"101","reply_id":"102"/);
    assert.deepEqual(commits.map(row => row.phase), ["input"]);
    assert.equal(prompts.length, modelCalls);
    commits.length = 0;

    archiveMode = "save-failure";
    const unsaved = await speak("A signed voice test with archive unavailable.", false, /"t":"done"/, false, false, true, false, "voice");
    assert.match(unsaved, /"t":"turn_archive","input_id":"101","reply_saved":false/);
    assert.equal(commits[0].p_channel, "voice");
    assert.deepEqual(commits.map(row => row.phase), ["input", "load", "reply"]);
    commits.length = 0;

    ownerAdmitted = false;
    await speak("An unauthorized capture.", false, /"t":"error"/, false, false, true, false, "voice");
    assert.deepEqual(commits.map(row => row.phase), ["input"]);
    archiveMode = "new";
    ownerAdmitted = true;
  } finally {
    globalThis.fetch = previousFetch;
    globalThis.Deno = previousDeno;
  }
});
