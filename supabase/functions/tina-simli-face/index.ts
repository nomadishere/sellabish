// tina-simli-face: Woz-only. POST (multipart, field "image", ?name=, ?kind=trinity|legacy) makes a Simli face. GET lists faces; ?view=generations checks Trinity generation status. Key never returned.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const J = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
async function generations(key: string): Promise<Response> {
  const reply = (value: unknown, status = 200) => {
    const response = J(value, status);
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  const upstream = await fetch("https://api.simli.ai/faces/trinity/generation_status", {
    method: "GET",
    headers: { "x-simli-api-key": key },
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (!upstream) return reply({ ok: false, error: "Could not reach Simli generation status." }, 502);
  if (!upstream.ok) {
    return reply({ ok: false, error: "Simli rejected the generation status request.", provider_status: upstream.status }, 502);
  }
  const data = await upstream.json().catch(() => null);
  if (!Array.isArray(data?.generations)) {
    return reply({ ok: false, error: "Simli returned an invalid generation list." }, 502);
  }
  const statuses = new Set(["not_found", "pending", "processing", "completed", "failed"]);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const tracked = [];
  for (const row of data.generations) {
    if (typeof row?.face_id !== "string" || !uuid.test(row.face_id) || !statuses.has(row.status)) continue;
    tracked.push({
      face_id: row.face_id,
      status: row.status,
      ...(Number.isSafeInteger(row.queue_position) && row.queue_position >= 0
        ? { queue_position: row.queue_position } : {}),
      ...(Number.isSafeInteger(row.dispatch_after) && row.dispatch_after > 0
        ? { dispatch_after: row.dispatch_after } : {}),
    });
  }
  if (data.generations.length && !tracked.length) {
    return reply({ ok: false, error: "Simli returned invalid generation records." }, 502);
  }
  return reply({ ok: true, generations: tracked });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!, svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const H = { apikey: svc, Authorization: `Bearer ${svc}`, "Content-Type": "application/json" };
  const bearer = req.headers.get("authorization") || "";
  const user = await fetch(`${url}/auth/v1/user`, { headers: { apikey: svc, Authorization: bearer } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!user?.id) return J({ ok: false, error: "Your sign-in expired. Open the Tina page, sign in, then come back." }, 401);
  const mem = await fetch(`${url}/rest/v1/members?user_id=eq.${user.id}&member=eq.Woz&select=member&limit=1`, { headers: H }).then((r) => r.json()).catch(() => []);
  if (!Array.isArray(mem) || mem[0]?.member !== "Woz") return J({ ok: false, error: "only Woz" }, 403);
  const key = await fetch(`${url}/rest/v1/rpc/gm_secret_get`, { method: "POST", headers: H, body: JSON.stringify({ p_name: "SIMLI_API_KEY" }) }).then((r) => r.json()).catch(() => null);
  if (typeof key !== "string" || key.length < 16) return J({ ok: false, error: "No Simli key saved." }, 400);
  const u = new URL(req.url);
  if (req.method === "GET") {
    if (u.searchParams.get("view") === "generations") return generations(key);
    const r = await fetch("https://api.simli.ai/faces", { headers: { "x-simli-api-key": key } });
    const t = await r.text(); return J({ ok: r.ok, status: r.status, body: t.slice(0, 4000) });
  }
  if (req.method !== "POST") return J({ ok: false, error: "GET or POST" }, 405);
  const form = await req.formData().catch(() => null);
  const img = form?.get("image");
  if (!(img instanceof File)) return J({ ok: false, error: "send an image field" }, 400);
  const out = new FormData(); out.append("image", img, img.name || "face.png");
  const name = (u.searchParams.get("name") || "Tina").slice(0, 60);
  const kind = u.searchParams.get("kind") === "legacy" ? "legacy" : "trinity";
  const r = await fetch(`https://api.simli.ai/faces/${kind}?face_name=${encodeURIComponent(name)}`, { method: "POST", headers: { "x-simli-api-key": key }, body: out }).catch(() => null);
  if (!r) return J({ ok: false, error: "Could not reach Simli." }, 502);
  const t = await r.text(); return J({ ok: r.ok, status: r.status, body: t.slice(0, 4000) });
});
