function validSentence(id) {
  return Number.isSafeInteger(id) && id >= 0;
}

export function createMouthTimeline() {
  const sentences = new Map();
  const chunks = [];

  function sentence(id) {
    let track = sentences.get(id);
    if (!track) {
      track = { scheduledDuration: 0, playedThrough: 0, cues: [] };
      sentences.set(id, track);
    }
    return track;
  }

  function advance(now) {
    while (chunks[0]?.end <= now) {
      const { track, offset, duration } = chunks.shift();
      track.playedThrough = offset + duration;
    }
    const chunk = chunks[0];
    if (!chunk || now < chunk.start) return;
    chunk.track.playedThrough = chunk.offset + (now - chunk.start);
    return chunk.track;
  }

  return {
    // Each chunk has two clocks. Playback time can include network gaps.
    schedule(id, start, duration) {
      if (!validSentence(id)) return;
      const track = sentence(id);
      const offset = track.scheduledDuration;
      track.scheduledDuration += duration;
      chunks.push({ track, start, end: start + duration, duration, offset });
    },
    // A later delivery can fill in cues for any part of the sentence still to play.
    add(id, cues, now) {
      if (!validSentence(id) || !Array.isArray(cues)) return;
      advance(now);
      const track = sentence(id);
      const merged = new Map(
        track.cues.filter(cue => cue.end > track.playedThrough).map(cue => [cue.start, cue]),
      );
      for (const cue of cues) {
        const { start, end, openness, roundness } = cue ?? {};
        if (!Number.isFinite(start) || start < 0 || !Number.isFinite(end) || end <= start ||
            end <= track.playedThrough || !Number.isFinite(openness) || openness < 0 || openness > 1 ||
            !Number.isFinite(roundness) || roundness < -1 || roundness > 1) continue;
        merged.set(start, { start, end, openness, roundness });
      }
      track.cues = [...merged.values()].sort((a, b) => a.start - b.start);
    },
    at(now) {
      const track = advance(now);
      if (!track) return;
      const position = track.playedThrough;
      let left = 0;
      let right = track.cues.length;
      while (left < right) {
        const center = Math.floor((left + right) / 2);
        if (track.cues[center].start <= position) left = center + 1;
        else right = center;
      }
      const cue = track.cues[left - 1];
      if (cue && position < cue.end) return cue;
    },
    clear() {
      chunks.length = 0;
      sentences.clear();
    },
  };
}
