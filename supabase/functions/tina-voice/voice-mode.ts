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
  const directive = /^(?:please )?(?:enter|stay in|go back to|switch to|use) (super ultra god mode|sugm|calm freakout)(?=$|[,.!])/i;
  const text = message.trim();
  const name = (bare.exec(text) ?? directive.exec(text))?.[1].toLowerCase();
  if (name === "calm freakout") return "Calm Freakout";
  if (name) return "Super Ultra God Mode";
}

export function resolveVoiceMode(turn: LoadedTurn, message: string): LoadedMode | undefined {
  const requested = requestedSuperUltraMode(message);
  if (!requested) return turn.talk_mode;
  const rule = [...(turn.core ?? []), ...(turn.triggered ?? []), ...(turn.matched ?? [])]
    .find((entry) => String(entry.rule_no) === "1153" && entry.body);
  if (!rule) {
    return {
      ...turn.talk_mode,
      note: `Fresh rule #1153 was unavailable for ${requested}. ${turn.talk_mode?.note ?? ""}`.trim(),
    };
  }
  return {
    name: requested,
    persona: rule.body,
    voice_hint: "Slow, with a deliberate pause before speaking",
    length_hint: "Short replies on one topic",
  };
}

export function voiceSpeedForMode(mode: LoadedMode | undefined, configuredSpeed: number): number {
  if (mode?.name === "Super Ultra God Mode" || mode?.name === "Calm Freakout") {
    // The supported ElevenLabs Flash speed range is 0.7 through 1.2.
    return 0.7;
  }
  return configuredSpeed;
}

export function renderVoiceTurn(turn: LoadedTurn, mode: LoadedMode | undefined): string {
  const out: string[] = [];
  function renderRule(rule: Rule) {
    const version = rule.version ? ` [${rule.version}]` : "";
    return `RULE ${rule.rule_no}${version} ${rule.title ?? ""}: ${rule.body ?? ""}`;
  }
  for (const rule of turn.core ?? []) out.push(renderRule(rule));
  if (mode?.name) {
    out.push(`TALK MODE NOW: ${mode.name}. ${mode.persona ?? ""} Voice: ${mode.voice_hint ?? ""}. Length: ${mode.length_hint ?? ""}.`);
  }
  if (mode?.note) out.push(`MODE SELECTION NOTE: ${mode.note}`);
  if (turn.digest) out.push("YESTERDAY AND TODAY DIGEST: " + JSON.stringify(turn.digest));
  for (const rule of [...(turn.triggered ?? []), ...(turn.matched ?? [])]) out.push(renderRule(rule));
  if (turn.rule_index) out.push("RULE INDEX (titles only):\n" + turn.rule_index.join("\n"));
  return out.join("\n\n");
}
