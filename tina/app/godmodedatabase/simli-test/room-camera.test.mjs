import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cameraFocus, connectRoomCamera } from './room-camera.mjs';

class Control extends EventTarget {
  hidden = false;
  open = false;
  textContent = '';
  videoWidth = 100;
  videoHeight = 80;
  readyState = 2;

  press() {
    this.dispatchEvent(new Event('click'));
  }
}

function track(kind = 'video') {
  return Object.assign(new EventTarget(), {
    kind,
    readyState: 'live',
    stops: 0,
    stop() {
      this.readyState = 'ended';
      this.stops++;
    },
  });
}

function media(...tracks) {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter(track => track.kind === 'video'),
    getAudioTracks: () => tracks.filter(track => track.kind === 'audio'),
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const offCenter = { boundingBox: { x: 10, y: 30, width: 20, height: 20 } };

function fixture(createCapture, Detector) {
  const controls = Object.fromEntries(['start-room-camera', 'stop-room-camera', 'room-camera-preview',
    'room-camera-status', 'room-camera-gaze-status'].map(id => [id, new Control()]));
  const panel = Object.assign(new Control(), { hidden: true, querySelector: id => controls[id.slice(1)] });
  const page = new Control();
  const browser = new EventTarget();
  const captures = [];
  const points = [];
  const timers = new Map();
  let owner = true;
  let expiry = 10_000;
  let canFocus = true;
  const camera = connectRoomCamera(panel, {
    isOwner: () => owner, canFocus: () => canFocus, onFocus: (...point) => points.push(point),
    mediaDevices: { getUserMedia: args => { captures.push(args); return createCapture(); } },
    Detector, document: page, window: browser, now: () => 100,
    schedule: (action, delay) => { const id = Symbol(); timers.set(id, { action, delay }); return id; },
    cancel: id => timers.delete(id),
  });
  return {
    camera, panel, page, browser, captures, points, timers,
    open() { camera.openRoom(() => expiry); panel.open = true; },
    start: controls['start-room-camera'],
    stop: controls['stop-room-camera'],
    preview: controls['room-camera-preview'],
    status: controls['room-camera-status'],
    gaze: controls['room-camera-gaze-status'],
    rejectOwner() { owner = false; },
    expire() { expiry = 0; },
    hidePortrait() { canFocus = false; },
  };
}

test('camera asks for video-only permission on its own gesture in the visible signed room', async () => {
  const video = track();
  const audio = track('audio');
  const f = fixture(async () => media(video, audio));
  f.start.press();
  assert.equal(f.captures.length, 0);
  f.open();
  assert.equal(f.captures.length, 0);
  f.start.press();
  f.start.press();
  assert.equal(f.captures.length, 1);
  assert.equal(f.captures[0].audio, false);
  assert.equal(f.captures[0].video.facingMode, 'user');
  assert.match(f.status.textContent, /permission/);
  assert.equal(f.stop.hidden, false);
  await flush();
  assert.match(f.status.textContent, /stays on this device/);
  assert.equal(f.preview.hidden, false);
  assert.equal(audio.readyState, 'ended');
  f.stop.press();
  assert.equal(video.stops, 1);
  assert.equal(f.preview.srcObject, null);
  assert.equal(f.status.textContent, 'Camera off.');
  assert.equal(f.timers.size, 0);
});

test('disallows a different owner, expired session, or hidden document before requesting media', () => {
  for (const blocked of [f => f.rejectOwner(), f => f.expire(), f => { f.page.hidden = true; }]) {
    const f = fixture(async () => media(track()));
    f.open();
    blocked(f);
    f.start.press();
    assert.equal(f.captures.length, 0);
  }
});

test('revocation is synchronous for room Stop, close, hide, sign-in change, and page exit', async () => {
  const actions = [
    f => f.camera.closeRoom(),
    f => { f.panel.open = false; f.panel.dispatchEvent(new Event('toggle')); },
    f => { f.page.hidden = true; f.page.dispatchEvent(new Event('visibilitychange')); },
    f => f.camera.signInChanged(),
    f => f.browser.dispatchEvent(new Event('pagehide')),
    f => { f.expire(); [...f.timers.values()].find(timer => timer.delay > 170).action(); },
  ];
  for (const revoke of actions) {
    const video = track();
    const f = fixture(async () => media(video));
    f.open();
    f.start.press();
    await flush();
    revoke(f);
    assert.equal(f.preview.srcObject, null);
    assert.equal(video.readyState, 'ended');
    assert.equal(f.preview.hidden, true);
    const startCount = f.captures.length;
    f.panel.dispatchEvent(new Event('toggle'));
    f.page.hidden = false;
    f.page.dispatchEvent(new Event('visibilitychange'));
    assert.equal(f.captures.length, startCount);
  }
});

test('closes a stream that arrives after stopping the browser permission prompt', async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  const f = fixture(() => pending);
  f.open();
  f.start.press();
  f.camera.closeRoom();
  const video = track();
  resolve(media(video));
  await flush();
  assert.equal(video.stops, 1);
  assert.equal(f.panel.hidden, true);
  assert.equal(f.preview.srcObject, null);
  assert.equal(f.timers.size, 0);
});

test('handles denied permission and browser-ended capture', async () => {
  const denied = fixture(async () => { throw Object.assign(new Error(), { name: 'NotAllowedError' }); });
  denied.open();
  denied.start.press();
  await flush();
  assert.match(denied.status.textContent, /denied or dismissed/);
  assert.equal(denied.start.hidden, false);

  const video = track();
  const ended = fixture(async () => media(video));
  ended.open();
  ended.start.press();
  await flush();
  video.dispatchEvent(new Event('ended'));
  assert.equal(ended.status.textContent, 'Camera ended.');
  assert.equal(ended.preview.srcObject, null);
});

test('a local single face nudges the portrait and stale detector output never reaches it', async () => {
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  let reads = 0;
  class Detector {
    detect() {
      reads++;
      return reads === 1 ? Promise.resolve([offCenter]) : pending;
    }
  }
  const f = fixture(async () => media(track()), Detector);
  f.open();
  f.start.press();
  await flush();
  assert.deepEqual(f.points.at(-1), [.6000000000000001, 0]);
  const focusPoll = [...f.timers.values()].find(timer => timer.delay === 170);
  const read = focusPoll.action();
  f.camera.signInChanged();
  resolve([offCenter]);
  await read;
  assert.deepEqual(f.points.at(-1), []);
  assert.equal(f.timers.size, 0);

  const hiddenPortrait = fixture(async () => media(track()), Detector);
  hiddenPortrait.hidePortrait();
  hiddenPortrait.open();
  hiddenPortrait.start.press();
  await flush();
  assert.equal(reads, 2);
  assert.match(hiddenPortrait.gaze.textContent, /paused/);
  assert.deepEqual(hiddenPortrait.points.at(-1), []);
});

test('only a single valid face creates a focus angle', () => {
  assert.deepEqual(cameraFocus([offCenter], 100, 80), [.6000000000000001, 0]);
  assert.deepEqual(cameraFocus([{ boundingBox: { x: 40, y: 30, width: 20, height: 20 } }], 100, 80), [0, 0]);
  assert.equal(cameraFocus([offCenter, offCenter], 100, 80), undefined);
  assert.equal(cameraFocus([offCenter], 0, 80), undefined);
  assert.equal(cameraFocus([{ boundingBox: { ...offCenter.boundingBox, x: NaN } }], 100, 80), undefined);
});
