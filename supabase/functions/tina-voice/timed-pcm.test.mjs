import assert from 'node:assert/strict';
import test from 'node:test';
import { readTimedPcm } from './timed-pcm.ts';

function input(pieces) {
  return new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
}

const alignment = (character, start, end) => ({
  characters: [character], character_start_times_seconds: [start], character_end_times_seconds: [end],
});

test('streaming voice retains each frame and the provider request clock', async () => {
  const first = JSON.stringify({ audio_base64: 'AAAAAA==', alignment: alignment('m', 0, .10) });
  const next = JSON.stringify({ audio_base64: 'AQACAAMA',
    normalized_alignment: alignment('o', .14, .28), alignment: alignment('i', 0, .14) });
  const packets = [];
  for await (const packet of readTimedPcm(input([first.slice(0, 30), first.slice(30) + '\r\n\n', next]))) packets.push(packet);
  assert.deepEqual(packets, [
    { b64: 'AAAAAA==', samples: 2, cues: [{ start: 0, end: .10, openness: 0, roundness: 0 }] },
    { b64: 'AQACAAMA', samples: 3, cues: [{ start: .14, end: .28, openness: .62, roundness: .80 }] },
  ]);
});

test('a PCM sample split across timing records plays exactly once', async () => {
  const records = ['AQID', 'BA=='].map(audio_base64 => JSON.stringify({ audio_base64 })).join('\n');
  const packets = [];
  for await (const packet of readTimedPcm(input([records]))) packets.push(packet);
  assert.deepEqual(packets, [ { b64: 'AQI=', samples: 1, cues: [] }, { b64: 'AwQ=', samples: 1, cues: [] } ]);
});

test('invalid timing leaves PCM playable and a valid timing-only line still survives', async () => {
  const invalid = JSON.stringify({ audio_base64: 'AAA=', alignment: alignment('o', 5, 3) });
  const timing = JSON.stringify({ audio_base64: '', normalized_alignment: alignment('e', .02, .12) });
  const packets = [];
  for await (const packet of readTimedPcm(input(['garbage\n{}\n', invalid + '\n', timing + '\n']))) packets.push(packet);
  assert.deepEqual(packets, [
    { b64: 'AAA=', samples: 1, cues: [] },
    { b64: '', samples: 0, cues: [{ start: .02, end: .12, openness: .40, roundness: -.65 }] },
  ]);
});

test('stopping iteration cancels the underlying stream', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"audio_base64":"AAA="}\n')); },
    cancel() { cancelled = true; },
  });
  for await (const _packet of readTimedPcm(stream)) break;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cancelled, true);
});
