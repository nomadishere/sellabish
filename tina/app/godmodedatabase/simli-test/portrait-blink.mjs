function ease(value) {
  return value * value * (3 - 2 * value);
}

// Blink only while the portrait is visible, with no permanent animation loop while idle.
export function startPortraitBlink(setBlink, reducedMotion) {
  let timer = 0;
  let frame = 0;
  let began = 0;
  const visible = () => !document.hidden && !reducedMotion.matches;

  function clearBlink() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    timer = 0;
    frame = 0;
    setBlink(0);
  }

  function queueBlink() {
    timer = setTimeout(() => {
      timer = 0;
      if (!visible()) return;
      began = performance.now();
      frame = requestAnimationFrame(draw);
    }, 3700 + Math.random() * 3200);
  }

  function draw(now) {
    if (!visible()) {
      clearBlink();
      return;
    }
    const elapsed = now - began;
    if (elapsed >= 180) {
      frame = 0;
      setBlink(0);
      queueBlink();
      return;
    }
    const closure = elapsed < 65 ? ease(Math.max(0, elapsed) / 65)
      : elapsed < 85 ? 1 : 1 - ease((elapsed - 85) / 95);
    setBlink(closure);
    frame = requestAnimationFrame(draw);
  }

  function update() {
    clearBlink();
    if (visible()) queueBlink();
  }

  document.addEventListener('visibilitychange', update);
  reducedMotion.addEventListener('change', update);
  update();
  return () => {
    document.removeEventListener('visibilitychange', update);
    reducedMotion.removeEventListener('change', update);
    clearBlink();
  };
}
