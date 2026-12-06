import assert from "node:assert/strict";
import test from "node:test";
import { renderVoiceTurn, resolveVoiceMode, voiceSpeedForMode } from "./voice-mode.ts";

const turn = {
  core: [
    { rule_no: 0, version: "v8", body: "First Core" },
    { rule_no: 81, version: "v2.61", body: "Guru" },
  ],
  triggered: [{ rule_no: 1153, version: "v1", body: "Listen first and wait." }],
  matched: [{ rule_no: 500, version: "v4", body: "Other eligible rule" }],
  talk_mode: { name: "ultra god mode", note: "default: no explicit mode" },
};

test("a direct Super Ultra God Mode request uses the fresh saved rule and slower synthesis", () => {
  const selected = resolveVoiceMode(turn, "Stay in Super Ultra God Mode, keep it short.");
  assert.equal(selected.name, "Super Ultra God Mode");
  assert.equal(selected.persona, "Listen first and wait.");
  assert.equal(voiceSpeedForMode(selected, 1.05), 0.7);
  assert.match(
    renderVoiceTurn(turn, selected),
    /RULE 0 \[v8\][\s\S]+RULE 81 \[v2.61\][\s\S]+TALK MODE NOW: Super Ultra God Mode[\s\S]+RULE 1153 \[v1\][\s\S]+RULE 500 \[v4\]/,
  );
});

test("Calm Freakout, quoted mode requests, and missing rule fallback stay distinct", () => {
  assert.equal(resolveVoiceMode(turn, "Enter Calm Freakout!").name, "Calm Freakout");
  assert.equal(resolveVoiceMode(turn, "She said “Enter Super Ultra God Mode.”").name, "ultra god mode");
  assert.equal(voiceSpeedForMode(turn.talk_mode, 1.05), 1.05);
  const partial = { talk_mode: turn.talk_mode };
  assert.match(renderVoiceTurn(partial, resolveVoiceMode(partial, "SUGM")), /MODE SELECTION NOTE: Fresh rule #1153 was unavailable/);
});
