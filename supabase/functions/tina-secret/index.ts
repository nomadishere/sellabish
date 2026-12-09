// tina-secret: the Tina paste box saves a key here. Only the signed-in member "Woz" may call it.
// The value goes straight into the database vault. It is never logged, never returned, and never shown to any agent.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const J = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const ALLOWED = ["ELEVENLABS_API_KEY", "SIMLI_API_KEY", "LEMONSLICE_API_KEY", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET", "LIVEKIT_URL", "RUNPOD_API_KEY", "VAST_API_KEY"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" };

  // who is calling? same check the Tina page uses: auth user -> members row
  const user = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: req.headers.get("apikey") || svc, Authorization: req.headers.get("authorization") || "" },
  }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!user?.id) return J({ ok: false, error: "not signed in" }, 401);
  const mem = await fetch(`${url}/rest/v1/members?user_id=eq.${user.id}&select=member&limit=1`, { headers: H })
    .then((r) => r.json()).catch(() => []);
  if (!Array.isArray(mem) || mem[0]?.member !== "Woz") return J({ ok: false, error: "only Woz can save keys" }, 403);

  const name = new URL(req.url).searchParams.get("name") || "ELEVENLABS_API_KEY";
  if (!ALLOWED.includes(name)) return J({ ok: false, error: "name not allowed" }, 400);

  if (req.method === "GET") {
    const has = await fetch(`${url}/rest/v1/rpc/gm_secret_has`, { method: "POST", headers: H, body: JSON.stringify({ p_name: name }) })
      .then((r) => r.json()).catch(() => false);
    return J({ ok: true, name, saved: has === true });
  }

  let value = "";
  try { value = String((await req.json()).value ?? "").trim(); } catch { /* empty */ }
  if (value.length < 16 || /\s/.test(value)) return J({ ok: false, error: "That does not look like a key. Paste only the key." }, 400);

  // check the key really works before saving it
  let works = true, status = 0;
  if (name === "ELEVENLABS_API_KEY") {
    const t = await fetch("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", { method: "POST", headers: { "xi-api-key": value } }).catch(() => null);
    status = t?.status ?? 0;
    works = Boolean(t && t.ok);
  }
  if (!works) return J({ ok: false, error: "ElevenLabs did not accept that key (status " + status + "). Nothing was saved." }, 400);

  const put = await fetch(`${url}/rest/v1/rpc/gm_secret_put`, { method: "POST", headers: H, body: JSON.stringify({ p_name: name, p_value: value }) });
  if (!put.ok) return J({ ok: false, error: "Could not save (" + put.status + ")." }, 500);
  return J({ ok: true, saved: true, name, tested: true });
});
