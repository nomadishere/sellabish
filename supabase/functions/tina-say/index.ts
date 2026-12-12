// tina-say: speaks one of Tina's fixed preset lines in her hood voice (voice vHECJvIyq0uejb0FPW09, model eleven_v4).
// Preset lines only, never free text, so a public page cannot spend voice credits on anything else. Cached in memory.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const VOICE = "vHECJvIyq0uejb0FPW09";
const LINES: Record<string, string> = {
  guru: "[slow, calm, warm, wise, gentle hood guru] Hey, baby. It's Tina. Breathe with me. Mmm. I'm right here, and nothing's rushing us.",
  normal: "[normal, warm, hood, conversational] Okay, now I'm waking up. I'm Tina, and I've got you, so tell me what's going on with you today.",
  ratchet: "[fast, ratchet, hood, sassy, loud] Nah, hold up, hold up! You really about to sit there and tell me you don't deserve the good stuff? Boy, bye! Get up, get your money, and go get what's yours!",
};
const cache: Record<string, string> = {};
function b64(bytes: Uint8Array): string {
  let s = ""; const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) s += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(s);
}
async function elKey(): Promise<string | null> {
  const e = Deno.env.get("ELEVENLABS_API_KEY");
  if (e) return e;
  const url = Deno.env.get("SUPABASE_URL")!, svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const r = await fetch(`${url}/rest/v1/rpc/gm_secret_get`, { method: "POST", headers: { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" }, body: JSON.stringify({ p_name: "ELEVENLABS_API_KEY" }) })
    .then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return typeof r === "string" && r ? r : null;
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const J = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  const line = new URL(req.url).searchParams.get("line") || "";
  if (!LINES[line]) return J({ ok: false, error: "unknown line", lines: Object.keys(LINES) }, 400);
  if (cache[line]) return J({ ok: true, rate: 16000, line, cached: true, b64: cache[line] });
  const EL = await elKey();
  if (!EL) return J({ ok: false, error: "no voice key" }, 503);
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE}?output_format=pcm_16000`, {
    method: "POST", headers: { "xi-api-key": EL, "Content-Type": "application/json" },
    body: JSON.stringify({ text: LINES[line], model_id: "eleven_v4" }),
  }).catch(() => null);
  if (!r || !r.ok) return J({ ok: false, error: "tts " + (r ? r.status + " " + (await r.text()).slice(0, 200) : "fail") }, 502);
  cache[line] = b64(new Uint8Array(await r.arrayBuffer()));
  return J({ ok: true, rate: 16000, line, cached: false, b64: cache[line] });
});
