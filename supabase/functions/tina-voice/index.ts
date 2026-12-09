// tina-voice: streaming voice for Tina (Supabase Edge Function, God mode project).
// op=token   -> single-use ElevenLabs realtime speech-to-text token for the browser (key stays server-side)
// op=filler  -> a short "Mm." in the agent's voice (raw pcm 24 kHz); not used by the page now
// op=persist -> save a finished turn (words + reply) to the God DB; used after a speculative run is adopted
// op=chat    -> Server-Sent Events: streams Tina's brain text, and speaks each sentence as soon as it is ready
//               body.spec=true skips transcript saving. Explicit owner work commands save only a private draft.
// Events: {t:"text",d}  {t:"audio",n,b64,mime}  {t:"done",reply,msg_id}  {t:"error",e}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { loadOwnerVoiceMode, renderVoiceTurn, requestedSuperUltraMode, resolveVoiceMode, voiceSpeedForMode } from "./voice-mode.ts";
import { checkVoiceQuiet } from "./named-wake.ts";
import { readTimedPcm } from "./timed-pcm.ts";
import { loadSharedVoiceModes } from "./shared-modes.ts";
import { loadFaceRules, saveFaceInput, saveFaceReply } from "./face-archive.ts";
import { loadFaceFashionIntent } from "./face-fashion-rule.ts";
import { archiveRecipeUndoPreview } from "./recipe-undo-preview.ts";
import { readWorkRequest, saveWorkRequest } from "./work-drafts.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const J = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

const DEFAULT_GLM = "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast"; // fastest measured Dec 3 2026: first sound 0.7 to 0.9 s
const FALLBACK_GLM = "accounts/fireworks/models/glm-5p3"; // used if the fast model errors or returns nothing
const DEFAULT = "da93f4e2-21d9-4044-89fc-a80b279c6a36";
const VOICE_TAIL =
  "\n\nVOICE MODE: you are being spoken aloud to Woz live. Answer in one to three short sentences, plain words, no markdown, no lists, no emoji. HONESTY: in voice you cannot run tools or start work. Never say you are starting, building, running or checking something, or that you will report back, unless a line above shows it is already done. Say what you would do next, or that you will hand it to the typed side. NATURAL SPEECH: never say labels like Problem, Solution or Next out loud; fold the problem and the fix into plain talk, and use no line breaks. WARMTH: if the person sounds worried, stressed, tired or upset, or is helping someone who is, open with one calm, kind sentence that acknowledges it before any step, then give one gentle next step. Never rush or lecture.";

function clean(s: string): string {
  return s.replace(/\b(Problem|Solution|Next step|Next)\s*[:\-—]\s*/gi, "").replace(/[*_#`>~]/g, "").replace(/\[[^\]]*\]\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
}

// Pull the next speakable chunk off the front of the buffer, or null if not ready yet.
function takeChunk(buf: string, first: boolean): [string, string] | null {
  const min = first ? 14 : 28;
  for (let i = min; i < buf.length; i++) {
    const c = buf[i];
    const next = buf[i + 1];
    const sentenceEnd = (c === "." || c === "!" || c === "?" || c === "…") && (next === " " || next === "\n");
    const nl = c === "\n";
    const clause = first && (c === "," || c === ";" || c === ":" || c === "—") && i >= 24 && next === " ";
    if (sentenceEnd || nl || clause) return [buf.slice(0, i + 1), buf.slice(i + 1)];
  }
  return null;
}

function b64(bytes: Uint8Array): string {
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(s);
}

// ElevenLabs key: a function secret if set, otherwise the one Woz pasted into the Tina paste box (stored in the database vault).
let elCache: { v: string | null; t: number } = { v: null, t: 0 };
async function elKey(url: string, H: Record<string, string>): Promise<string | null> {
  const e = Deno.env.get("ELEVENLABS_API_KEY");
  if (e) return e;
  if (elCache.v && Date.now() - elCache.t < 300000) return elCache.v;
  const r = await fetch(`${url}/rest/v1/rpc/gm_secret_get`, { method: "POST", headers: H, body: JSON.stringify({ p_name: "ELEVENLABS_API_KEY" }) })
    .then((x) => (x.ok ? x.json() : null)).catch(() => null);
  if (typeof r === "string" && r) { elCache = { v: r, t: Date.now() }; return r; }
  return null;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const op = new URL(req.url).searchParams.get("op") ?? "chat";
  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" };
  if (op === "recipe-undo-preview") {
    const result = await archiveRecipeUndoPreview(url, req, H, DEFAULT);
    return J(result.body, result.status);
  }
  const EL = await elKey(url, H);

  if (op === "status") return J({ ok: true, elevenlabs: Boolean(EL), fireworks: Boolean(Deno.env.get("FIREWORKS_API_KEY")) });

  if (op === "token") {
    if (!EL) return J({ ok: false, error: "ELEVENLABS_API_KEY not set" });
    const r = await fetch("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", { method: "POST", headers: { "xi-api-key": EL } });
    const d = await r.json().catch(() => ({}));
    return J({ ok: r.ok && Boolean(d.token), token: d.token ?? null, status: r.status });
  }

  if (op === "filler") {
    if (!EL) return J({ ok: false, error: "no voice key" });
    const ag = new URL(req.url).searchParams.get("agent") || "Tina";
    let vid = "vHECJvIyq0uejb0FPW09", stab = 0.35;
    const vv = await fetch(`${url}/rest/v1/gm_agent_voices?agent=eq.${encodeURIComponent(ag)}&select=voice_id,stability&limit=1`, { headers: H }).then((r) => r.json()).catch(() => []);
    if (Array.isArray(vv) && vv[0]) { vid = vv[0].voice_id; stab = Number(vv[0].stability) || stab; }
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${vid}?output_format=pcm_24000`, {
      method: "POST", headers: { "xi-api-key": EL, "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Mm.", model_id: "eleven_flash_v2_5", voice_settings: { stability: stab } }),
    }).catch(() => null);
    if (!r || !r.ok) return J({ ok: false, error: "tts " + (r ? r.status : "fail") });
    return J({ ok: true, rate: 24000, b64: b64(new Uint8Array(await r.arrayBuffer())) });
  }

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const agent: string = body.agent || "Tina";
  const message: string = String(body.message || "").trim();
  const history = Array.isArray(body.history) ? body.history.slice(-8)
    .filter((entry: any) => (entry?.role === 'user' || entry?.role === 'assistant') && typeof entry.content === 'string')
    .map(({ role, content }: { role: string; content: string }) => ({ role, content: content.slice(0, 8000) })) : [];
  const conversation: string = body.conversation_id || DEFAULT;
  const chat_ref: string = body.chat_ref || "tina-live";
  const chat_title: string = body.chat_title || "Tina live voice";
  const ownerVoice = typeof body.named_wake_context === "string";
  if (ownerVoice) {
    const outcome = await checkVoiceQuiet(fetch, url, req, {
      conversation, context: body.named_wake_context, agent, message,
    });
    if (outcome === "unavailable") return J({ ok: false, error: "quiet status unavailable" }, 503);
    if (outcome === "quiet") {
      if (op === "persist") return J({ ok: true, suppressed: true, msg_id: null });
      return new Response('data: {"t":"quiet"}\n\n', {
        headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
      });
    }
  }
  if (op === "persist") {
    const rp = String(body.reply || "").trim();
    if (!message || !rp) return J({ ok: false, error: "empty" }, 400);
    const sv = (speaker: string, words: string) =>
      fetch(`${url}/rest/v1/rpc/gm_save_turn_svc`, { method: "POST", headers: H, body: JSON.stringify({ p_speaker: speaker, p_words: words, p_chat_ref: chat_ref, p_chat_title: chat_title, p_channel: "voice" }) }).catch(() => null);
    sv("woz", message); sv("claude", rp);
    const ins = await fetch(`${url}/rest/v1/messages`, {
      method: "POST", headers: { ...H, Prefer: "return=representation" },
      body: JSON.stringify([{ conversation_id: conversation, speaker_name: "Woz (live)", words: message }, { conversation_id: conversation, speaker_name: agent, words: rp }]),
    }).then((r) => r.json()).catch(() => []);
    return J({ ok: true, msg_id: Array.isArray(ins) && ins[1] ? ins[1].id : null });
  }
  const spec: boolean = body.spec === true; // speculative run while the person is still finishing: nothing is saved
  if (!message) return J({ ok: false, error: "empty message" }, 400);
  const workRequest = agent === 'Tina' && spec && body.mode_surface === 'face' && body.work_drafts_pilot === true
    ? readWorkRequest(message) : undefined;

  const commitFace = agent === 'Tina' && spec && body.mode_surface === 'face' && body.commit_room_turn === true;
  const key = Deno.env.get("FIREWORKS_API_KEY");
  if (!key && !workRequest) return J({ ok: false, error: "FIREWORKS_API_KEY not set" }, 200);
  const reqModel = typeof body.model === "string" && (body.model.startsWith("accounts/fireworks/models/") || body.model.startsWith("accounts/fireworks/routers/")) ? body.model : "";
  const model = reqModel || Deno.env.get("TINA_VOICE_MODEL") || DEFAULT_GLM;
  const pcm = body.pcm === true;
  const timedPcm = pcm && body.mouth === true && agent === "Tina";
  const timingAbort = timedPcm ? new AbortController() : null;
  const timingSignal = timingAbort ? AbortSignal.any([req.signal, timingAbort.signal]) : undefined;

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => { try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(o)}\n\n`)); } catch { /* closed */ } };
      const save = (speaker: string, words: string) =>
        fetch(`${url}/rest/v1/rpc/gm_save_turn_svc`, {
          method: "POST", headers: H,
          body: JSON.stringify({ p_speaker: speaker, p_words: words, p_chat_ref: chat_ref, p_chat_title: chat_title, p_channel: "voice" }),
        }).catch(() => null);
      try {
        const t0 = Date.now();
        // voice for this agent
        let voiceId = "vHECJvIyq0uejb0FPW09", stability = 0.35, speed = 1.0;
        const wantsSharedModes = !workRequest && body.dynamic_modes_pilot === true && agent === 'Tina';
        const traceAllowed = body.rule_trace === true
          ? checkVoiceQuiet(fetch, url, req, { conversation, context: "voice-rule-receipt", agent, message: "" })
          : null;
        const wantsWakePilot = !workRequest && spec && agent === "Tina" && body.named_wake_loader_pilot === true;
        const useWakePilot = wantsWakePilot && await traceAllowed === "reply";
        if (wantsWakePilot && !useWakePilot) {
          send({ t: "error", e: "Named-wake pilot requires owner diagnostic access" });
          ctrl.close();
          return;
        }
        const fashionIntent = wantsSharedModes
          ? await loadFaceFashionIntent(Deno.env.get("TINA_FACE_FASHION_INTENT_ACTIVATION"), url, req, {
            agent, surface: body.mode_surface, spec, words: message, conversation,
          }) : undefined;
        if (fashionIntent === "quiet") {
          send({ t: "quiet" });
          ctrl.close();
          return;
        }
        const fashionModes = fashionIntent
          ? await loadSharedVoiceModes(url, req, conversation, body.mode_session, body.mode_surface, message)
          : undefined;
        if (fashionModes?.active.some(mode => mode.name === "quiet")) {
          send({ t: "quiet" });
          ctrl.close();
          return;
        }
        const archive = commitFace
          ? await saveFaceInput(url, req, conversation, body.work_request_id, message, body.room_input)
          : undefined;
        if (archive) {
          send({ t: 'turn_archive', input_id: archive.p_input_id });
          if (archive.duplicate && !archive.reply) {
            send({ t: 'error', e: 'This request is already in the archive. Say it again to start another turn.' });
            ctrl.close();
            return;
          }
        }
        const loader = useWakePilot ? "gm_load_turn_svc_named_wake_pilot" : "gm_load_turn_svc";
        const rulesP = workRequest || archive?.reply ? Promise.resolve({ core: [] })
          : archive ? loadFaceRules(url, H, archive, useWakePilot, req.signal).catch(() => null) : fetch(`${url}/rest/v1/rpc/${loader}`, {
          method: "POST", headers: H,
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(4_000)]),
          body: JSON.stringify({ p_words: message, p_agent: agent }),
        }).then((response) => response.ok ? response.json() : null)
          .catch(() => null);
        const voiceP = fetch(`${url}/rest/v1/gm_agent_voices?agent=eq.${encodeURIComponent(agent)}&select=voice_id,stability,speed&limit=1`, { headers: H }).then((r) => r.json()).catch(() => []);
        const factsP = workRequest ? Promise.resolve('') : fetch(`${url}/rest/v1/rpc/gm_live_facts_svc`, { method: "POST", headers: H, body: JSON.stringify({ p_words: message }) }).then((r) => r.text()).then((t) => { try { return JSON.parse(t); } catch { return ""; } }).catch(() => "");
        const requestedMode = !workRequest && !archive?.reply && (ownerVoice || body.owner_talk_mode === true)
          ? requestedSuperUltraMode(message) : undefined;
        const ownerModeP = requestedMode ? loadOwnerVoiceMode(url, req, conversation, message) : undefined;
        const sharedModesP = wantsSharedModes && !archive?.reply
          ? fashionIntent ? Promise.resolve(fashionModes)
            : loadSharedVoiceModes(url, req, conversation, body.mode_session, body.mode_surface, message)
          : undefined;
        const savedInput = spec ? null : save("woz", message);
        const lr = await rulesP;
        if (!lr || !Array.isArray(lr.core) ||
            (useWakePilot && !archive?.reply && lr.named_wake_rendering?.active_name !== agent)) {
          await savedInput;
          send({ t: "error", e: "Rule load unavailable" });
          ctrl.close();
          return;
        }
        const selectedMode = resolveVoiceMode(lr, requestedMode, await ownerModeP);
        const sharedModes = await sharedModesP;
        const fashionRule = sharedModes && !archive?.reply ? fashionIntent : undefined;
        const promptTurn = fashionRule && ![
          ...lr.core, ...(lr.triggered ?? []), ...(lr.matched ?? []), ...(selectedMode?.rules ?? []),
          ...(sharedModes?.rules ?? []), ...(sharedModes?.generalRules ?? []),
        ].some(rule => String(rule.rule_no) === String(fashionRule.rule_no))
          ? { ...lr, matched: [...(lr.matched ?? []), fashionRule] } : lr;
        const vr: any = await voiceP;
        const facts: string = String(await Promise.race([factsP, new Promise((res) => setTimeout(() => res(""), 300))]) || "");
        if (Array.isArray(vr) && vr[0]) { voiceId = vr[0].voice_id; stability = Number(vr[0].stability) || stability; speed = Number(vr[0].speed) || speed; }
        speed = voiceSpeedForMode(selectedMode, speed);
        const tLoaded = Date.now() - t0;
        const appliedRules = new Set<string>();
        const renderRules = renderVoiceTurn(promptTurn, selectedMode, traceAllowed ? (rule) => {
          if (/^[0-9]+$/.test(String(rule.rule_no))) {
            const version = typeof rule.version === "string" && /^[a-z0-9._-]{1,32}$/i.test(rule.version)
              ? ` ${rule.version}` : "";
            appliedRules.add(`#${rule.rule_no}${version}`);
          }
        } : undefined, sharedModes);
        const sys = `You are ${agent}. Obey these rules from the God mode database:\n\n${renderRules}${facts ? "\n\n" + facts + "State live facts plainly from the line above; never say you need to check them.\n" : ""}${VOICE_TAIL}`;

        const callModel = (mdl: string) => fetch("https://api.fireworks.ai/inference/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          ...(timingSignal ? { signal: timingSignal } : {}),
          body: JSON.stringify({
            model: mdl, stream: true, max_tokens: 400,
            ...(body.service_tier === "priority" ? { service_tier: "priority" } : {}),
            ...(mdl.includes("glm") ? { reasoning_effort: body.reasoning_effort ?? Deno.env.get("TINA_REASONING") ?? "low" } : {}),
            messages: [{ role: "system", content: sys }, ...history, { role: "user", content: message }],
          }),
        });
        let m: Response;
        if (archive?.reply && !workRequest) {
          m = new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: archive.reply } }] })}\n\n`);
        } else if (workRequest) {
          const receipt = await saveWorkRequest(url, req, conversation, body.work_request_id, workRequest);
          if (receipt) send({ t: 'work_draft', kind: workRequest.kind, ...receipt });
          const reply = !receipt ? 'I couldn’t confirm a saved private draft.' : workRequest.kind === 'taskmaster'
            ? 'I saved a private Taskmaster draft for review.' : 'I saved a private rule-change request for review.';
          m = new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: reply } }] })}\n\n`);
        } else {
          m = await callModel(model);
          if ((!m.ok || !m.body) && model !== FALLBACK_GLM) m = await callModel(FALLBACK_GLM);
        }
        if (!m.ok || !m.body) { send({ t: "error", e: "model " + m.status }); ctrl.close(); return; }
        if (!workRequest && (sharedModes || (wantsSharedModes && traceAllowed && await traceAllowed === 'reply'))) {
          send({
            t: 'modes', engine: 'shared-v2', fallback: !sharedModes,
            active: sharedModes?.active.map(({ name, version }) => ({ name, version })) ?? [],
          });
        }

        let n = 0, buf = "", full = "", firstTok = 0;
        let chain: Promise<void> = Promise.resolve();
        const speak = (raw: string) => {
          const text = clean(raw);
          if (!text || !EL) return;
          const idx = n++;
          const fmt = pcm ? "pcm_24000" : "mp3_44100_64";
          const fetchVoice = (timed: boolean) => {
            const endpoint = timed ? "stream/with-timestamps" : "stream";
            return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/${endpoint}?output_format=${fmt}&optimize_streaming_latency=3`, {
              method: "POST",
              headers: { "xi-api-key": EL, "Content-Type": "application/json" },
              body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", voice_settings: { stability, speed } }),
              ...(timingSignal ? { signal: timingSignal } : {}),
            }).catch(() => null);
          };
          const resP = fetchVoice(timedPcm).then(async (response) => {
            if (timedPcm && response && [400, 404, 415, 422].includes(response.status) && !timingSignal?.aborted) {
              await response.body?.cancel().catch(() => {});
              return { response: await fetchVoice(false), timed: false };
            }
            return { response, timed: timedPcm };
          });
          chain = chain.then(async () => {
            const { response: r, timed } = await resP;
            if (!r || !r.ok || !r.body) return;
            if (!pcm) { send({ t: "audio", n: idx, b64: b64(new Uint8Array(await r.arrayBuffer())), mime: "audio/mpeg", ms: Date.now() - t0 }); return; }
            if (timed) {
              let seq = 0;
              let samples = 0;
              let cueCount = 0;
              let lastCueEnd = 0;
              for await (const packet of readTimedPcm(r.body)) {
                if (timingSignal?.aborted) return;
                samples += packet.samples;
                cueCount += packet.cues.length;
                for (const cue of packet.cues) lastCueEnd = Math.max(lastCueEnd, cue.end);
                if (packet.b64) {
                  send({ t: "pcm", n: idx, seq: seq++, b64: packet.b64, rate: 24000, ms: Date.now() - t0,
                    ...(packet.cues.length ? { cues: packet.cues } : {}) });
                } else if (packet.cues.length) {
                  send({ t: "mouth", n: idx, cues: packet.cues });
                }
              }
              send({ t: "mouth_stats", n: idx, packets: seq, cueCount, audioSeconds: samples / 24000, lastCueEnd });
              return;
            }
            // pieces go out the moment ElevenLabs makes them (raw 16-bit mono 24 kHz), in sentence order
            const rd = r.body.getReader();
            let carry: Uint8Array | null = null, seq = 0;
            while (true) {
              const { value, done } = await rd.read();
              if (done) break;
              if (!value || !value.length) continue;
              let chunk: Uint8Array = value;
              if (carry) { const m2 = new Uint8Array(carry.length + chunk.length); m2.set(carry); m2.set(chunk, carry.length); chunk = m2; carry = null; }
              if (chunk.length % 2) { carry = chunk.slice(chunk.length - 1); chunk = chunk.slice(0, chunk.length - 1); }
              if (chunk.length) send({ t: "pcm", n: idx, seq: seq++, b64: b64(chunk), rate: 24000, ms: Date.now() - t0 });
            }
          });
        };

        const consume = async (mm: Response) => {
        const reader = mm.body!.getReader();
        const dec = new TextDecoder();
        let sse = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sse += dec.decode(value, { stream: true });
          let nl;
          while ((nl = sse.indexOf("\n")) >= 0) {
            const line = sse.slice(0, nl).trim();
            sse = sse.slice(nl + 1);
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload === "[DONE]") continue;
            let j: any;
            try { j = JSON.parse(payload); } catch { continue; }
            const delta: string = j.choices?.[0]?.delta?.content ?? "";
            if (!delta) continue;
            if (!firstTok) { firstTok = Date.now() - t0; send({ t: "meta", first_token_ms: firstTok, rules_ms: tLoaded }); }
            full += delta; buf += delta;
            send({ t: "text", d: delta });
            let c;
            while ((c = takeChunk(buf, n === 0))) { buf = c[1]; speak(c[0]); }
          }
        }
        };
        await consume(m);
        if (!full.trim() && !archive?.reply && !workRequest && model !== FALLBACK_GLM) {
          const m2 = await callModel(FALLBACK_GLM);
          if (m2.ok && m2.body) await consume(m2);
        }
        if (buf.trim() && !timingSignal?.aborted) speak(buf);
        await chain;
        if (timingSignal?.aborted) return;

        // persist transcript rows (speaker "Woz (live)" so the old wake queue does not answer twice)
        let msgId: number | null = null;
        if (archive && full.trim()) {
          try {
            const replyId = archive.replyId || await saveFaceReply(url, H, archive, full.trim());
            send({ t: 'turn_archive', input_id: archive.p_input_id, reply_id: replyId });
          } catch {
            send({ t: 'turn_archive', input_id: archive.p_input_id, reply_saved: false });
          }
        }
        if (full.trim() && !spec) {
          save("claude", full.trim());
          const ins = await fetch(`${url}/rest/v1/messages`, {
            method: "POST", headers: { ...H, Prefer: "return=representation" },
            body: JSON.stringify([
              { conversation_id: conversation, speaker_name: "Woz (live)", words: message },
              { conversation_id: conversation, speaker_name: agent, words: full.trim() },
            ]),
          }).then((r) => r.json()).catch(() => []);
          if (Array.isArray(ins) && ins[1]) msgId = ins[1].id;
        }
        if (!workRequest && traceAllowed && await traceAllowed === "reply") {
          send({
            t: "rules", rule_ids: [...appliedRules],
            ...(useWakePilot && { named_wake_rendering: lr.named_wake_rendering }),
          });
        }
        send({ t: "done", reply: full.trim(), msg_id: msgId, first_token_ms: firstTok, total_ms: Date.now() - t0, audio: Boolean(EL) });
        ctrl.close();
      } catch (e) {
        send({ t: "error", e: String(e) });
        try { ctrl.close(); } catch { /* closed */ }
      }
    },
    cancel() { timingAbort?.abort(); },
  });
  return new Response(stream, { headers: { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
});
