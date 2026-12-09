type ModeRule = { rule_no: number; title?: string; version?: string; body: string };
type Mode = { name: string; version?: string; description?: string; style?: string };

export type SharedVoiceModes = {
  engine: 'shared-v2';
  active: Mode[];
  rules: ModeRule[];
  generalRules?: ModeRule[];
};

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

function isModeRule(rule: ModeRule): boolean {
  return Number.isSafeInteger(rule?.rule_no) && typeof rule.body === 'string' && Boolean(rule.body.trim());
}

export async function loadSharedVoiceModes(
  baseUrl: string,
  request: Request,
  conversation: string,
  session: unknown,
  surface: unknown,
  words: string,
): Promise<SharedVoiceModes | undefined> {
  if (typeof session !== 'string' || !uuid.test(session) || !uuid.test(conversation) ||
      (surface !== 'face' && surface !== 'creative-room') || words.length > 8000) return;
  const authorization = request.headers.get('authorization');
  const apikey = request.headers.get('apikey');
  if (!authorization || !apikey) return;
  try {
    const response = await fetch(`${baseUrl}/rest/v1/rpc/gm_tina_voice_modes_v2`, {
      method: 'POST', headers: { authorization, apikey, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(2500)]),
      body: JSON.stringify({ p_conversation_id: conversation, p_session: session, p_surface: surface, p_words: words }),
    });
    if (!response.ok) return;
    const result = await response.json();
    if (result?.engine !== 'shared-v2' || !Array.isArray(result.active) || !Array.isArray(result.rules)) return;
    const active = result.active.filter((mode: Mode) => typeof mode?.name === 'string' && key.test(mode.name));
    const rules = result.rules.filter(isModeRule);
    const generalRules = surface === 'face' && Array.isArray(result.general_rules)
      ? result.general_rules.filter(isModeRule) : undefined;
    return { engine: 'shared-v2', active, rules, ...(generalRules && { generalRules }) };
  } catch { /* The established voice path remains available if the pilot loader times out. */ }
}
