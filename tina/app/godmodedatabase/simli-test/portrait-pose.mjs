const vertexSource = `
attribute vec2 point;
uniform vec3 pose;
varying mediump vec2 texel;
void main() {
  vec2 size = vec2(1440.0, 1520.0);
  vec2 pixel = point * size;
  vec2 relative = (pixel - vec2(708.0, 522.0)) / vec2(235.0, 304.0);
  float radiusSquared = dot(relative, relative);
  // Hold the crown, hoops and high collar in the original plane.
  float jaw = smoothstep(571.0, 620.0, pixel.x) * (1.0 - smoothstep(819.0, 865.0, pixel.x));
  float trim = smoothstep(286.0, 350.0, pixel.y) * (1.0 - smoothstep(700.0, 758.0, pixel.y));
  float mask = (1.0 - smoothstep(0.49, 1.0, radiusSquared)) * trim *
               mix(1.0, jaw, smoothstep(430.0, 500.0, pixel.y));
  vec2 nose = (pixel - vec2(702.0, 569.0)) / vec2(82.0, 103.0);
  float relief = 93.0 * pow(max(0.0, 1.0 - radiusSquared), 1.65) +
                 21.0 * exp(-dot(nose, nose));
  vec2 pivot = vec2(724.0, 717.0);
  vec3 rest = vec3(pixel - pivot, relief);
  vec3 moved = rest;
  float c = cos(pose.x), s = sin(pose.x);
  moved.xz = vec2(c * moved.x + s * moved.z, -s * moved.x + c * moved.z);
  c = cos(pose.y); s = sin(pose.y);
  moved.yz = vec2(c * moved.y - s * moved.z, s * moved.y + c * moved.z);
  c = cos(pose.z); s = sin(pose.z);
  moved.xy = vec2(c * moved.x - s * moved.y, s * moved.x + c * moved.y);
  vec2 uv = (pixel + mask * (moved.xy - rest.xy)) / size;
  gl_Position = vec4(2.0 * uv.x - 1.0, 1.0 - 2.0 * uv.y, 0.0, 1.0);
  texel = point;
}`;

const fragmentSource = `
precision mediump float;
uniform sampler2D portrait;
varying mediump vec2 texel;
void main() { gl_FragColor = texture2D(portrait, texel); }
`;

function shader(gl, kind, source) {
  const result = gl.createShader(kind);
  gl.shaderSource(result, source);
  gl.compileShader(result);
  return result;
}

function mesh() {
  const vertices = [];
  const cells = 48;
  for (let row = 0; row < cells; row++) {
    const top = row / cells;
    const bottom = (row + 1) / cells;
    for (let column = 0; column < cells; column++) {
      const left = column / cells;
      const right = (column + 1) / cells;
      vertices.push(left, top, left, bottom, right, top, right, top, left, bottom, right, bottom);
    }
  }
  return new Float32Array(vertices);
}

function textureTile(source, target, left, top, right, bottom) {
  const x = target.width / source.width;
  const y = target.height / source.height;
  const column = Math.floor(left * x) - 1;
  const row = Math.floor(top * y) - 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(right * x) + 1 - column;
  canvas.height = Math.ceil(bottom * y) + 1 - row;
  const pixels = canvas.getContext('2d');
  if (!pixels) return null;
  return {
    upload(gl) {
      pixels.drawImage(source, column / x, row / y, canvas.width / x, canvas.height / y,
        0, 0, canvas.width, canvas.height);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, column, row, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    },
  };
}

export function createPortraitPose(source, reducedMotion) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = Math.round(canvas.width * source.height / source.width);
  canvas.hidden = true;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', source.getAttribute('aria-label'));
  const image = document.createElement('canvas');
  image.width = canvas.width;
  image.height = canvas.height;
  const pixels = image.getContext('2d');
  // These are the only areas modified by the approved portrait's existing renderer.
  const eyes = textureTile(source, canvas, 542, 401, 841, 546);
  const mouth = textureTile(source, canvas, 605, 596, 845, 776);
  if (!pixels || !eyes || !mouth) return null;
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
  if (!gl) return null;
  const program = gl.createProgram();
  const vert = shader(gl, gl.VERTEX_SHADER, vertexSource);
  const frag = shader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  gl.useProgram(program);

  const vertices = mesh();
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, 'point');
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);

  const pose = gl.getUniformLocation(program, 'pose');
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  pixels.drawImage(source, 0, 0, image.width, image.height);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  source.after(canvas);

  const idleFrameMs = 1000 / 24;
  let frame = 0;
  let nodAt = null;
  let idleSince;
  let idleWeight = 0;
  let listenWeight = 0;
  let lastPaint;
  let side = 1;
  let eyesChanged = true;
  let mouthChanged = true;
  let stopped = false;
  let speaking = false;
  let listening = false;
  let visible = !source.parentElement.hidden;
  let gazeX = 0;
  let gazeY = 0;
  let targetX = 0;
  let targetY = 0;
  let gazeChanged = false;

  function canAnimate() {
    return !stopped && visible && !document.hidden && !reducedMotion.matches;
  }

  function schedule() {
    if (!frame && canAnimate()) {
      frame = requestAnimationFrame(paint);
    }
  }

  function paint(timestamp) {
    frame = 0;
    if (!canAnimate()) return;
    const elapsed = lastPaint === undefined ? 0 : timestamp - lastPaint;
    const idleTarget = speaking ? 0 : 1;
    const listenTarget = listening && !speaking ? 1 : 0;
    const gazeMoving = gazeX !== targetX || gazeY !== targetY;
    const keepMoving = !speaking || idleWeight !== idleTarget || listenWeight !== listenTarget || gazeMoving;
    if (!eyesChanged && !mouthChanged && !gazeChanged && nodAt === null && elapsed < idleFrameMs) {
      if (keepMoving) schedule();
      return;
    }
    if (eyesChanged) eyes.upload(gl);
    if (mouthChanged) mouth.upload(gl);
    eyesChanged = false;
    mouthChanged = false;
    gazeChanged = false;
    lastPaint = timestamp;
    idleSince ??= timestamp;
    const step = Math.min(elapsed, 65) / 550;
    idleWeight = speaking ? Math.max(0, idleWeight - step) : Math.min(1, idleWeight + step);
    listenWeight = listenTarget ? Math.min(1, listenWeight + step) : Math.max(0, listenWeight - step);
    const blend = idleWeight * idleWeight * (3 - 2 * idleWeight);
    const attention = listenWeight * listenWeight * (3 - 2 * listenWeight);
    const seconds = (timestamp - idleSince) / 1000;
    const progress = nodAt === null ? 1 : Math.min(1, Math.max(0, (timestamp - nodAt) / 1150));
    const envelope = progress === 1 ? 0 : Math.sin(Math.PI * progress) ** 2;
    const sway = blend * (1 - .7 * attention);
    const progressToGaze = Math.min(elapsed, 65) / 220;
    const settle = (from, to) => Math.abs(from - to) < .003 ? to : from + (to - from) * progressToGaze;
    gazeX = settle(gazeX, targetX);
    gazeY = settle(gazeY, targetY);
    gl.uniform3f(pose,
      sway * .12 * Math.sin(seconds * .57) + side * .056 * envelope + gazeX * .16,
      sway * .055 * Math.sin(seconds * .43) + attention * .034 - .058 * envelope + gazeY * .09,
      sway * .032 * Math.sin(seconds * .36) + attention * .018 + side * .018 * envelope,
    );
    gl.drawArrays(gl.TRIANGLES, 0, vertices.length / 2);
    source.hidden = true;
    canvas.hidden = false;
    if (progress === 1) nodAt = null;
    if (nodAt !== null || keepMoving) schedule();
  }

  function updateVisibility() {
    eyesChanged = true;
    mouthChanged = true;
    if (canAnimate()) {
      schedule();
      return;
    }
    nodAt = null;
    idleSince = undefined;
    idleWeight = 0;
    listenWeight = 0;
    gazeX = gazeY = targetX = targetY = 0;
    lastPaint = undefined;
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.hidden = true;
    source.hidden = false;
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    reducedMotion.removeEventListener('change', updateVisibility);
    document.removeEventListener('visibilitychange', updateVisibility);
    canvas.removeEventListener('webglcontextlost', loseContext);
    canvas.remove();
    gl.deleteTexture(texture);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
  }

  function loseContext() {
    stop();
    source.hidden = false;
  }

  reducedMotion.addEventListener('change', updateVisibility);
  document.addEventListener('visibilitychange', updateVisibility);
  canvas.addEventListener('webglcontextlost', loseContext);
  updateVisibility();

  return {
    refresh(area) {
      if (area !== 'mouth') eyesChanged = true;
      if (area !== 'eyes') mouthChanged = true;
      schedule();
    },
    nod() {
      if (!canAnimate() || nodAt !== null) return;
      side *= -1;
      nodAt = performance.now();
      schedule();
    },
    cancelNod() {
      if (nodAt === null) return;
      nodAt = null;
      schedule();
    },
    setSpeaking(active) {
      if (speaking === active) return;
      speaking = active;
      schedule();
    },
    setListening(active) {
      if (listening === active) return;
      listening = active;
      schedule();
    },
    setCameraFocus(x, y) {
      const reset = !Number.isFinite(x) || !Number.isFinite(y);
      const nextX = reset ? 0 : Math.max(-1, Math.min(1, x));
      const nextY = reset ? 0 : Math.max(-1, Math.min(1, y));
      if (targetX === nextX && targetY === nextY && (!reset || (!gazeX && !gazeY))) return;
      targetX = nextX;
      targetY = nextY;
      if (reset) gazeX = gazeY = 0;
      gazeChanged = true;
      schedule();
    },
    setVisible(shown) {
      visible = shown;
      updateVisibility();
    },
    stop,
  };
}
