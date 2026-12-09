import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectRoomScreenSnapshot, screenSnapshotCommand } from './room-screen-snapshot.mjs';

const id = '00000000-0000-4000-8000-000000000004';
const bytes = new Blob([Uint8Array.of(255, 216, 255, 217)], { type: 'image/jpeg' });
const flush = () => new Promise(resolve => setImmediate(resolve));
class Element extends EventTarget {
  hidden = false;
  press() { this.dispatchEvent(new Event('click')); }
  removeAttribute(name) { delete this[name]; }
}
function media() {
  const track = { readyState: 'live', stop() { this.readyState = 'ended'; } };
  return { track, getTracks: () => [track], getAudioTracks: () => [] };
}

function harness(options = {}) {
  const names = ['choose-screen', 'cancel-screen-capture', 'screen-draft', 'discard-screen',
    'send-screen', 'screen-shared', 'read-screen', 'revoke-screen', 'screen-status'];
  const controls = Object.fromEntries(names.map(name => [name, new Element()]));
  for (const name of ['cancel-screen-capture', 'screen-draft', 'discard-screen', 'send-screen', 'screen-shared', 'revoke-screen']) {
    controls[name].hidden = true;
  }
  const panel = Object.assign(new Element(), { hidden: true, querySelector: id => controls[id.slice(1)] });
  const document = new Element();
  const window = new Element();
  const streams = [];
  const constraints = [];
  const calls = [];
  const timers = new Map();
  let signed = true;
  let receipt = { revision: 0, snapshot_id: null, ttl_ms: 0, result: 'ok', jpeg: null };
  const screen = connectRoomScreenSnapshot(panel, {
    document, window, currentRoom: () => signed ? 'room' : undefined,
    roomExpiresAt: () => Date.now() + 900000,
    getCredentials: async () => 'owner-sign-in',
    makeId: () => id,
    createUrl: () => 'blob:synthetic',
    revokeUrl() {},
    schedule: (work, delay) => { const key = Symbol(); timers.set(key, { work, delay }); return key; },
    cancel: key => timers.delete(key),
    mediaDevices: { async getDisplayMedia(config) {
      constraints.push(config);
      const captured = options.choose ? await options.choose() : media();
      streams.push(captured);
      return captured;
    } },
    capture: async stream => { stream.track.stop(); return bytes; },
    request: async (action, credentials, body) => {
      assert.equal(credentials, 'owner-sign-in');
      calls.push({ action, body });
      if (action === 'send' && options.send) return options.send();
      if (action === 'send') receipt = { ...receipt, revision: 1, snapshot_id: body.p_snapshot_id, ttl_ms: 300000, jpeg: body.p_jpeg };
      if (action === 'revoke') receipt = { ...receipt, revision: 2, snapshot_id: null, ttl_ms: 0, jpeg: null };
      return receipt;
    },
  });
  return { controls, panel, document, window, streams, constraints, calls, timers, screen,
    open() { screen.openRoom(); panel.open = true; },
    unauthorize() { signed = false; screen.signInChanged(); },
  };
}

test('takes one local frame on the picker gesture and sends only after separate review', async () => {
  const f = harness();
  f.controls['choose-screen'].press();
  assert.equal(f.streams.length, 0);
  f.open();
  assert.equal(f.calls.length, 0);
  f.controls['choose-screen'].press();
  await flush();
  assert.equal(f.constraints.length, 1);
  assert.equal(f.constraints[0].audio, false);
  assert.equal(f.streams[0].track.readyState, 'ended');
  assert.equal(f.controls['screen-draft'].hidden, false);
  assert.deepEqual(f.calls, []);
  f.controls['send-screen'].press();
  await flush();
  assert.deepEqual(f.calls.map(({action}) => action), ['status', 'send']);
  assert.deepEqual(f.calls[1].body, {p_expected_revision: 0, p_snapshot_id: id, p_jpeg: '/9j/2Q=='});
  assert.equal(f.controls['screen-draft'].hidden, true);
  assert.equal(f.controls['screen-shared'].hidden, false);
  f.document.hidden = true;
  f.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.controls['screen-shared'].hidden, true);
  assert.deepEqual(f.calls.map(({action}) => action), ['status', 'send']);
  f.screen.closeRoom();
  assert.equal(f.calls.at(-1).action, 'revoke');
});

test('revokes a live slot explicitly and removes the shown image at expiration', async () => {
  const f = harness();
  f.open();
  for (const action of ['choose-screen', 'send-screen']) {
    f.controls[action].press();
    await flush();
  }
  const expiry = [...f.timers.values()].find(({ delay }) => delay === 300000);
  expiry.work();
  assert.equal(f.controls['screen-shared'].hidden, true);
  assert.equal(f.controls['screen-status'].textContent, 'Shared frame expired.');
  f.controls['read-screen'].press();
  await flush();
  f.controls['revoke-screen'].press();
  assert.equal(f.controls['screen-shared'].hidden, true);
  await flush();
  assert.equal(f.controls['screen-shared'].hidden, true);
  assert.equal(f.calls.at(-1).action, 'revoke');
});

test('closes the picker even if permission arrives after Stop or sign-in loss', async () => {
  for (const stop of [f => f.screen.closeRoom(), f => f.unauthorize()]) {
    const picker = Promise.withResolvers();
    const f = harness({choose: () => picker.promise});
    f.open();
    f.controls['choose-screen'].press();
    stop(f);
    const capture = media();
    picker.resolve(capture);
    await flush();
    assert.equal(capture.track.readyState, 'ended');
    assert.equal(f.controls['screen-draft'].hidden, true);
    assert.equal(f.panel.hidden, true);
    assert.deepEqual(f.calls, []);
  }
});

test('Stop cancels an unconfirmed send with its original authorization and revision', async () => {
  const response = Promise.withResolvers();
  const f = harness({send: () => response.promise});
  f.open();
  for (const action of ['choose-screen', 'send-screen']) {
    f.controls[action].press();
    await flush();
  }
  assert.equal(f.calls.at(-1).action, 'send');
  f.screen.closeRoom();
  assert.deepEqual(f.calls.at(-1), { action: 'revoke', body: {p_expected_revision: 0, p_snapshot_id: id} });
  response.resolve({revision: 1,snapshot_id:id,ttl_ms:299900,result:'ok'});
  await flush();
  assert.equal(f.controls['screen-shared'].hidden, true);
});

test('typed or transcribed commands reveal the chooser without capturing or sharing', async () => {
  assert.equal(screenSnapshotCommand('Hey, Tina, please take a screenshot.'), 'prepare');
  assert.equal(screenSnapshotCommand('Show me the shared screenshot.'), 'read');
  assert.equal(screenSnapshotCommand('The phrase is “take a screenshot”'), undefined);
  const f = harness();
  assert.equal(await f.screen.run('prepare'), undefined);
  f.screen.openRoom();
  assert.match(await f.screen.run('prepare'), /Choose a screen or tab/);
  assert.equal(f.panel.open, true);
  assert.deepEqual(f.constraints, []);
  assert.deepEqual(f.calls, []);
  assert.equal(await f.screen.run('read'), 'There is no shared frame in this room.');
  assert.deepEqual(f.calls.map(({action}) => action), ['read']);
  for (const action of ['choose-screen', 'send-screen']) {
    f.controls[action].press();
    await flush();
  }
  assert.equal(await f.screen.run('read'), 'One frame is visible in this private room.');
  assert.equal(f.controls['screen-shared'].hidden, false);
  f.unauthorize();
  assert.equal(await f.screen.run('read'), undefined);
  assert.equal(f.controls['screen-shared'].hidden, true);
});
