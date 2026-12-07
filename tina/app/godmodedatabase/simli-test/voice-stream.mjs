export function decodeAudio(base64) {
  const binary = atob(base64);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

// Retain the next unconsumed input position across chunk boundaries.
export function resampleForSimli() {
  let remaining = new Int16Array();
  let position = 0;
  return (bytes, rate) => {
    const pcm = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples = new Int16Array(remaining.length + Math.floor(bytes.byteLength / 2));
    samples.set(remaining);
    for (let i = remaining.length; i < samples.length; i++) samples[i] = pcm.getInt16((i - remaining.length) * 2, true);
    const step = rate / 16000;
    const count = Math.max(0, Math.ceil((samples.length - 1 - position) / step));
    const output = new Uint8Array(count * 2);
    const result = new DataView(output.buffer);
    for (let i = 0; i < count; i++) {
      const index = Math.floor(position);
      const fraction = position - index;
      result.setInt16(i * 2, Math.round(samples[index] + (samples[index + 1] - samples[index]) * fraction), true);
      position += step;
    }
    const consumed = Math.min(Math.floor(position), samples.length);
    remaining = samples.slice(consumed);
    position -= consumed;
    return output;
  };
}

export async function* voiceEvents(response) {
  if (!response.ok || !response.body) throw new Error(`Tina voice returned HTTP ${response.status}.`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let data = [];
  let finished = false;
  try {
    while (!finished) {
      const { value, done } = await reader.read();
      finished = done;
      pending += decoder.decode(value, { stream: !done });
      if (done) pending += '\n\n';
      let end;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end).replace(/\r$/, '');
        pending = pending.slice(end + 1);
        if (line.startsWith('data:')) data.push(line.slice(5).trimStart());
        if (!line && data.length) {
          let parsed;
          try { parsed = JSON.parse(data.join('\n')); } catch {}
          data = [];
          if (parsed) yield parsed;
        }
      }
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
