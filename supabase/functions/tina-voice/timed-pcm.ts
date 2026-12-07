export type MouthCue = { start: number; end: number; openness: number; roundness: number };

type TimedPacket = {
  audio_base64?: unknown;
  alignment?: unknown;
  normalized_alignment?: unknown;
};

const mouthShapes: Record<string, Pick<MouthCue, 'openness' | 'roundness'>> = {
  a: { openness: .85, roundness: 0 },
  e: { openness: .40, roundness: -.65 },
  i: { openness: .43, roundness: -.60 },
  o: { openness: .62, roundness: .80 },
  u: { openness: .50, roundness: .65 },
  b: { openness: 0, roundness: 0 },
  m: { openness: 0, roundness: 0 },
  p: { openness: 0, roundness: 0 },
};

function alignmentCues(value: unknown): MouthCue[] {
  if (typeof value !== 'object' || value === null) return [];
  const { characters, character_start_times_seconds: starts, character_end_times_seconds: ends } = value as Record<string, unknown>;
  if (!Array.isArray(characters) || !Array.isArray(starts) || !Array.isArray(ends)) return [];
  if (characters.length !== starts.length || starts.length !== ends.length) return [];
  const cues: MouthCue[] = [];
  for (let i = 0; i < characters.length; i++) {
    const character = characters[i];
    const start = starts[i];
    const end = ends[i];
    if (typeof character !== 'string' || !/^[a-z]$/i.test(character)) continue;
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) continue;
    const shape = mouthShapes[character.toLowerCase()];
    if (shape) cues.push({ start, end, ...shape });
  }
  return cues;
}

function timedPacket(line: string): { bytes: string; cues: MouthCue[] } | undefined {
  if (!line.trim()) return;
  let value: TimedPacket;
  try { value = JSON.parse(line); } catch { return; }
  if (!value || typeof value !== 'object') return;
  const normalized = alignmentCues(value.normalized_alignment);
  const cues = normalized.length ? normalized : alignmentCues(value.alignment);
  const b64 = typeof value.audio_base64 === 'string' ? value.audio_base64 : '';
  let bytes = '';
  try { bytes = atob(b64); } catch { /* Invalid PCM leaves timing-only cues. */ }
  if (bytes || cues.length) return { bytes, cues };
}

// ElevenLabs sends one JSON packet per line, with timestamps relative to this request's audio.
export async function* readTimedPcm(stream: ReadableStream<Uint8Array>) {
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  let pending = '';
  let sampleTail = '';
  let complete = false;
  const frame = (line: string) => {
    const packet = timedPacket(line);
    if (!packet) return;
    const combined = sampleTail + packet.bytes;
    const bytes = combined.length - combined.length % 2;
    sampleTail = combined.slice(bytes);
    if (bytes || packet.cues.length) {
      return { b64: btoa(combined.slice(0, bytes)), samples: bytes / 2, cues: packet.cues };
    }
  };
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        complete = true;
        const packet = frame(pending);
        if (packet) yield packet;
        return;
      }
      pending += value;
      let newline: number;
      while ((newline = pending.indexOf('\n')) >= 0) {
        const packet = frame(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        if (packet) yield packet;
      }
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
