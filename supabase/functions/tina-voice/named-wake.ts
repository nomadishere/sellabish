export async function checkVoiceQuiet(
  fetcher: typeof fetch,
  baseUrl: string,
  request: Request,
  turn: { conversation: string; context: string; agent: string; message: string; commitNamedWake?: true },
): Promise<"reply" | "quiet" | "unavailable"> {
  const authorization = request.headers.get("authorization");
  const apikey = request.headers.get("apikey");
  if (!authorization || !apikey) return "unavailable";
  try {
    const response = await fetcher(`${baseUrl}/rest/v1/rpc/gm_tina_named_wake`, {
      method: "POST",
      headers: { authorization, apikey, "Content-Type": "application/json" },
      signal: request.signal,
      body: JSON.stringify({
        p_conversation_id: turn.conversation,
        p_context_ref: turn.context,
        p_agent: turn.agent,
        p_message: turn.message,
        p_commit: turn.commitNamedWake === true,
      }),
    });
    if (!response.ok) return "unavailable";
    const action = await response.json();
    if (action === "reply") return "reply";
    if (action === "quiet" || action === "hold") return "quiet";
  } catch {
    return "unavailable";
  }
  return "unavailable";
}
