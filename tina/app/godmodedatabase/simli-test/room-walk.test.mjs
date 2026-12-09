import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectRoomWalk } from './room-walk.mjs';

class Control extends EventTarget {
  hidden = true;
  children = [];
  attributes = new Map();
  srcObject = null;

  click() { this.dispatchEvent(new Event('click')); }
  replaceChildren(...children) { this.children = children; }
  append(child) { this.children.push(child); }
  pause() {}
  setAttribute(key, value) { this.attributes.set(key, value); }
  removeAttribute(key) { this.attributes.delete(key); }
  toggleAttribute(key, on) {
    if (on) this.setAttribute(key, '');
    else this.removeAttribute(key);
  }
}

function fixture() {
  const ids = ['walk-view', 'walk-landscape', 'walk-settings', 'walk-you', 'walk-tina-name',
    'walk-toggle', 'walk-scene', 'walk-pause', 'stage', 'room-camera-preview', 'walk-self-preview',
    'walk-self-status', 'walk-tina-hidden'];
  const elements = Object.fromEntries(ids.map(id => [id, new Control()]));
  const page = Object.assign(new Control(), {
    hidden: false,
    getElementById: id => elements[id],
    createElement: () => new Control(),
  });
  const targets = new Set();
  let observedChange;
  page.defaultView = { MutationObserver: class {
    constructor(callback) { observedChange = callback; }
    observe(target) { targets.add(target); }
    disconnect() { targets.clear(); }
  } };
  const reducedMotion = Object.assign(new EventTarget(), { matches: false });
  let owner = true;
  elements['walk-landscape'].ownerDocument = page;
  elements['walk-scene'].value = 'montana';
  const room = connectRoomWalk(page, { isOwner: () => owner, reducedMotion });
  return {
    room, page, elements, reducedMotion, targets,
    change(id) {
      if (targets.has(elements[id])) observedChange();
    },
    revoke() { owner = false; room.signInChanged(); },
  };
}

test('owner can enter and leave an in-room walk with scenery and without taking camera ownership', () => {
  const f = fixture();
  const view = f.elements['walk-view'];
  const toggle = f.elements['walk-toggle'];
  const landscape = f.elements['walk-landscape'];
  const camera = f.elements['room-camera-preview'];
  const mirror = f.elements['walk-self-preview'];
  toggle.click();
  assert.equal(view.attributes.has('data-walk'), false);
  f.room.openRoom();
  toggle.click();
  assert.equal(view.attributes.has('data-walk'), true);
  assert.equal(mirror.srcObject, null);
  assert.equal(landscape.children.length, 4);
  assert.match(landscape.children[0].innerHTML, /id="mt"/);
  f.elements['walk-scene'].value = 'costa-rica';
  f.elements['walk-scene'].dispatchEvent(new Event('change'));
  assert.match(landscape.children[0].innerHTML, /id="cr"/);

  const stream = { getTracks() { throw new Error('Walk does not manage camera tracks'); } };
  camera.srcObject = stream;
  camera.hidden = false;
  f.change('room-camera-preview');
  assert.equal(mirror.srcObject, stream);
  assert.equal(f.elements['walk-self-status'].hidden, true);
  toggle.click();
  assert.equal(mirror.srcObject, null);
  assert.equal(camera.srcObject, stream);
  assert.equal(f.targets.size, 0);
  assert.deepEqual(landscape.children, []);
  assert.equal(view.attributes.has('data-walk'), false);
});

test('pausing, Reduce Motion, visibility, eye control and sign-out apply without altering the stage', () => {
  const f = fixture();
  const view = f.elements['walk-view'];
  const stage = f.elements.stage;
  const toggle = f.elements['walk-toggle'];
  const camera = f.elements['room-camera-preview'];
  const mirror = f.elements['walk-self-preview'];
  const pause = f.elements['walk-pause'];
  stage.hidden = false;
  f.room.openRoom();
  toggle.click();
  assert.equal(view.attributes.has('data-moving'), true);
  pause.click();
  assert.equal(view.attributes.has('data-moving'), false);
  pause.click();
  f.reducedMotion.matches = true;
  f.reducedMotion.dispatchEvent(new Event('change'));
  assert.equal(pause.disabled, true);
  assert.equal(view.attributes.has('data-moving'), false);
  assert.equal(f.elements['walk-tina-hidden'].hidden, true);
  stage.hidden = true;
  f.change('stage');
  assert.equal(f.elements['walk-tina-hidden'].hidden, false);

  camera.srcObject = {};
  camera.hidden = false;
  f.change('room-camera-preview');
  f.page.hidden = true;
  f.page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(mirror.srcObject, null);
  f.page.hidden = false;
  f.page.dispatchEvent(new Event('visibilitychange'));
  assert.equal(mirror.srcObject, camera.srcObject);
  f.revoke();
  assert.equal(toggle.hidden, true);
  assert.equal(mirror.srcObject, null);
  assert.equal(stage.hidden, true);
  assert.equal(view.attributes.has('data-walk'), false);
  toggle.click();
  assert.equal(view.attributes.has('data-walk'), false);
});
