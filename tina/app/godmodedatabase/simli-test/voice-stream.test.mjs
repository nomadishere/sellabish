import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeAudio, resampleForSimli, voiceEvents } from './voice-stream.mjs';

test('Tina events survive split UTF-8, CRLF, and a final event without a newline', async () => {
  const bytes = new TextEncoder().encode('data: {"t":"text","d":"Hi 👋"}\r\n\r\ndata: {"t":"done"}');
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
  const events = [];
  for await (const event of voiceEvents(new Response(stream))) events.push(event);
  assert.deepEqual(events, [{ t: 'text', d: 'Hi 👋' }, { t: 'done' }]);
});

test('PCM resampling preserves the sample phase across arbitrary stream chunks', () => {
  const pcm = Buffer.alloc(74);
  for (let sample = 0; sample < 37; sample++) pcm.writeInt16LE(sample * 20 - 360, sample * 2);
  const expected = resampleForSimli()(pcm, 24000);
  const next = resampleForSimli();
  const actual = Buffer.concat([0, 6, 40, 54, pcm.length].slice(1).map((end, index) => {
    const start = [0, 6, 40, 54][index];
    return next(pcm.subarray(start, end), 24000);
  }));
  assert.deepEqual(actual, Buffer.from(expected));
  assert.equal(actual.length / 2, 24);
  assert.equal(actual.readInt16LE(2), -330);
  assert.deepEqual(Array.from(decodeAudio(pcm.toString('base64'))), Array.from(pcm));
});
