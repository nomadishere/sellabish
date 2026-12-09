import type { SharedVoiceModes } from './shared-modes.ts';

type Rule = {
  rule_no: number;
  title?: string;
  body?: string;
  version?: string;
};

type LoadedMode = {
  name?: string;
  persona?: string;
  voice_hint?: string;
  length_hint?: string;
  note?: string;
  rules?: Rule[];
};

type LoadedTurn = {
  core?: Rule[];
  triggered?: Rule[];
  matched?: Rule[];
  talk_mode?: LoadedMode;
  digest?: unknown;
  rule_index?: string[];
};

export function requestedSuperUltraMode(message: string): string | undefined {
  const bare = /^(super ultra god mode|sugm|calm freakout)[.!]?$/i;
  const directive = /^(?:no,\s+)?(?:please\s+)?(?:enter|stay in|go back to|switch to|use)\s+(super ultra god mode|sugm|calm freakout)(?=$|[,.!])/i;
  const text = message.trim();
  const name = (bare.exec(text) ?? directive.exec(text))?.[1].toLowerCase();
  if (name === "calm freakout") return "Calm Freakout";
  if (name) return "Super Ultra God Mode";
}

export async function loadOwnerVoiceMode(
  baseUrl: string,
  request: Request,
  conversation: string,
  message: string,
): Promise<LoadedMode | undefined> {
  const requested = requestedSuperUltraMode(message);
  if (!requested) return;
  const authorization = request.headers.get("authorization");
  const apikey = request.headers.get("apikey");
  if (!authorization || !apikey) return;
  try {
    const response = await fetch(`${baseUrl}/rest/v1/rpc/gm_tina_owner_talk_mode`, {
      method: "POST",
      headers: { authorization, apikey, "Content-Type": "application/json" },
      signal: request.signal,
      body: JSON.stringify({ p_conversation_id: conversation, p_words: message }),
    });
    if (!response.ok) return;
    const mode = await response.json();
    if (mode?.name !== requested || !Array.isArray(mode.rules) || mode.rules.length !== 2 ||
        String(mode.rules[0]?.rule_no) !== "1153" || String(mode.rules[1]?.rule_no) !== "81" ||
        !mode.rules.every((rule: Rule) => typeof rule.body === "string" && rule.body.trim())) return;
    return mode;
  } catch {
    return;
  }
}

export function resolveVoiceMode(turn: LoadedTurn, requested?: string, ownerMode?: LoadedMode): LoadedMode | undefined {
  if (!requested) return turn.talk_mode;
  if (ownerMode) return ownerMode;
  return {
    ...turn.talk_mode,
    note: `Fresh owner mode was unavailable for ${requested}. ${turn.talk_mode?.note ?? ""}`.trim(),
  };
}

export function voiceSpeedForMode(mode: LoadedMode | undefined, configuredSpeed: number): number {
  if (mode?.name === "Super Ultra God Mode" || mode?.name === "Calm Freakout") {
    // The supported ElevenLabs Flash speed range is 0.7 through 1.2.
    return 0.7;
  }
  return configuredSpeed;
}

export function renderVoiceTurn(
  turn: LoadedTurn,
  mode: LoadedMode | undefined,
  onRule?: (rule: Rule) => void,
  shared?: SharedVoiceModes,
): string {
  const out: string[] = [];
  function renderRule(rule: Rule) {
    onRule?.(rule);
    const version = rule.version ? ` [${rule.version}]` : "";
    return `RULE ${rule.rule_no}${version} ${rule.title ?? ""}: ${rule.body ?? ""}`;
  }
  const ownerRuleIds = new Set(mode?.rules?.map((rule) => String(rule.rule_no)));
  for (const rule of mode?.rules ?? []) out.push(renderRule(rule));
  for (const rule of turn.core ?? []) {
    if (!ownerRuleIds.has(String(rule.rule_no))) out.push(renderRule(rule));
  }
  if (mode?.name) {
    out.push(`TALK MODE NOW: ${mode.name}. ${mode.persona ?? ""} Voice: ${mode.voice_hint ?? ""}. Length: ${mode.length_hint ?? ""}.`);
  }
  if (mode?.note) out.push(`MODE SELECTION NOTE: ${mode.note}`);
  const alreadyRendered = new Set([...ownerRuleIds, ...(turn.core ?? []).map(rule => String(rule.rule_no))]);
  if (shared?.active.length) {
    out.push('ACTIVE SHARED MODES FOR THIS TURN. Apply together within Tina’s existing privacy and voice rules.');
    for (const active of shared.active) {
      out.push([active.name, active.version, active.description, active.style].filter(Boolean).join(' · '));
    }
    for (const rule of shared.rules) {
      const id = String(rule.rule_no);
      if (alreadyRendered.has(id)) continue;
      out.push(renderRule(rule));
      alreadyRendered.add(id);
    }
  }
  const selectedRules = [...(turn.triggered ?? []), ...(turn.matched ?? [])];
  if (shared?.generalRules?.length) {
    const selectedRuleIds = new Set(selectedRules.map(rule => String(rule.rule_no)));
    const general: string[] = [];
    for (const rule of shared.generalRules) {
      const id = String(rule.rule_no);
      if (alreadyRendered.has(id) || selectedRuleIds.has(id)) continue;
      general.push(renderRule(rule));
      alreadyRendered.add(id);
    }
    if (general.length) {
      out.push('GENERAL SHARED MODE RULES. Apply within Tina’s existing privacy and voice rules.', ...general);
    }
  }
  if (turn.digest) out.push("YESTERDAY AND TODAY DIGEST: " + JSON.stringify(turn.digest));
  for (const rule of selectedRules) {
    if (!(shared?.active.length ? alreadyRendered : ownerRuleIds).has(String(rule.rule_no))) out.push(renderRule(rule));
  }
  if (turn.rule_index) out.push("RULE INDEX (titles only):\n" + turn.rule_index.join("\n"));
  return out.join("\n\n");
}
