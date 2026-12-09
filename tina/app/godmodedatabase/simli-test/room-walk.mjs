import { landscapeScenes, renderLandscape } from '../landscape-scenes.mjs';

export function connectRoomWalk(page, { isOwner, reducedMotion }) {
  const get = id => page.getElementById(id);
  const view = get('walk-view');
  const scenery = get('walk-landscape');
  const controls = get('walk-settings');
  const seat = get('walk-you');
  const tinaName = get('walk-tina-name');
  const toggle = get('walk-toggle');
  const scene = get('walk-scene');
  const pause = get('walk-pause');
  const stage = get('stage');
  const originalPreview = get('room-camera-preview');
  const selfPreview = get('walk-self-preview');
  const selfStatus = get('walk-self-status');
  const tinaHidden = get('walk-tina-hidden');
  let ready = false, active = false, paused = false;

  for (const [id, label] of Object.entries(landscapeScenes)) {
    const option = page.createElement('option');
    option.value = id;
    option.textContent = label;
    scene.append(option);
  }

  function showScenery() {
    if (active) renderLandscape(scenery, scene.value, index => 'walk-layer walk-layer-' + index);
  }

  function showMotion() {
    const still = paused || reducedMotion.matches;
    view.toggleAttribute('data-moving', active && !still && !page.hidden);
    pause.disabled = reducedMotion.matches;
    pause.setAttribute('aria-pressed', String(still));
    pause.textContent = reducedMotion.matches ? 'Scenery still · Reduce Motion' :
      paused ? 'Resume scenery' : 'Pause scenery';
  }

  function showTina() {
    tinaHidden.hidden = !active || !stage.hidden;
  }

  function showSelf() {
    const stream = active && !page.hidden && isOwner() && !originalPreview.hidden
      ? originalPreview.srcObject : null;
    if (selfPreview.srcObject !== stream) {
      if (!stream) selfPreview.pause();
      selfPreview.srcObject = stream;
    }
    selfPreview.hidden = !stream;
    selfStatus.hidden = Boolean(stream);
  }

  const observer = new page.defaultView.MutationObserver(() => {
    showSelf();
    showTina();
  });

  function leave() {
    active = false;
    paused = false;
    view.removeAttribute('data-walk');
    observer.disconnect();
    scenery.replaceChildren();
    controls.hidden = scenery.hidden = seat.hidden = tinaName.hidden = true;
    toggle.setAttribute('aria-pressed', 'false');
    toggle.textContent = 'Walk beside Tina';
    showMotion();
    showSelf();
    showTina();
  }

  function enter() {
    if (!ready || !isOwner() || page.hidden) return;
    active = true;
    view.setAttribute('data-walk', '');
    controls.hidden = scenery.hidden = seat.hidden = tinaName.hidden = false;
    toggle.setAttribute('aria-pressed', 'true');
    toggle.textContent = 'Leave walk';
    observer.observe(originalPreview, { attributes: true, attributeFilter: ['hidden'] });
    observer.observe(stage, { attributes: true, attributeFilter: ['hidden'] });
    showScenery();
    showMotion();
    showSelf();
    showTina();
  }

  toggle.addEventListener('click', () => { if (active) leave(); else enter(); });
  scene.addEventListener('change', showScenery);
  pause.addEventListener('click', () => { paused = !paused; showMotion(); });
  reducedMotion.addEventListener('change', showMotion);
  page.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (!isOwner()) { leave(); return; }
    showMotion();
    showSelf();
  });

  return {
    openRoom() {
      ready = true;
      toggle.hidden = !isOwner();
    },
    closeRoom() {
      ready = false;
      leave();
      toggle.hidden = true;
    },
    signInChanged() {
      if (!ready) return;
      if (!isOwner()) {
        leave();
        toggle.hidden = true;
      } else {
        toggle.hidden = false;
        showSelf();
      }
    },
  };
}
