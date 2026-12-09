import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readInviteHandoff } from './guest-entry.mjs';

const inviteId = '10000000-0000-4000-8000-000000000003';
const attempt = '10000000-0000-4000-8000-000000000004';
const token = 'a'.repeat(64);
const fragment = '#' + inviteId + '.' + token;
const path = '/simli-test/guest.html';
const now = Date.parse('2026-12-09T01:00:00Z');

function tab() {
  const values = new Map();
  const addressReplacements = [];
  const storage = {
    getItem: key => values.get(key),
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
  const read = (hash, time = now) => readInviteHandoff({
    location: { hash, pathname: path, search: '?v=fixture' },
    history: { replaceState: (state, title, address) => addressReplacements.push(address) },
    storage, now: time, makeId: () => attempt,
  });
  return { values, read, addressReplacements };
}

test('scrubs the invite and preserves its short retry identity only in the original tab', () => {
  const original = tab();
  const value = original.read(fragment);
  assert.deepEqual(value, { id: inviteId, token, attempt, expires: now + 15 * 60_000 });
  assert.deepEqual(original.addressReplacements, [path + '?v=fixture']);
  assert.deepEqual(original.read('', now + 3000), value);
  assert.equal(tab().read(''), null);
  assert.equal(original.read('', now + 15 * 60_000), null);
  assert.equal(original.values.size, 0);
});

test('clears a malformed fragment rather than restoring the earlier private invite', () => {
  const original = tab();
  original.read(fragment);
  assert.equal(original.read('#untrusted'), null);
  assert.equal(original.read(''), null);
  assert.equal(original.values.size, 0);
});
