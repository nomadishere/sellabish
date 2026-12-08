"use strict";

window.TinaPortrait = (() => {
  // Native coordinates for known, versioned portrait files.
  const profiles = {
    "1544x2048": {
      left: 598, top: 1056, width: 430, height: 310, x: 811, y: 1174, tilt: -.13,
      side: [115, 190], lowerRise: 36, lowerFade: [60, 131], upperRise: 20,
      upperFade: [32, 70], upperMotion: .25, closedMotion: 0, openMotion: 20,
      aperture: { left: -141, right: 140, top: -12, bottom: 25, railTop: -82, railBottom: 120 },
    },
    "880x1168": {
      left: 382, top: 526, width: 214, height: 176, x: 487, y: 604, tilt: -.237,
      side: [58, 101], lowerRise: 25, lowerFade: [35, 69], upperRise: 12,
      upperFade: [16, 41], upperMotion: .28, closedMotion: -6, openMotion: 13,
      aperture: { left: -84, right: 77, top: -16, bottom: 31, railTop: -54, railBottom: 76 },
    },
    "1440x1520": {
      left: 605, top: 596, width: 240, height: 180, x: 725, y: 675, tilt: -.20,
      side: [62, 110], lowerRise: 30, lowerFade: [42, 82], upperRise: 14,
      upperFade: [20, 47], upperMotion: .22, closedMotion: -8, openMotion: 14,
      aperture: { left: -84, right: 84, top: -14, bottom: 36, railTop: -59, railBottom: 83 },
      // Each landmark is [x, upper lid y, lower lid y] in the original image.
      eyes: [
        [[542, 508, 508], [554, 497, 512], [567, 490, 515], [581, 484, 516],
         [597, 483, 515], [612, 486, 513], [626, 492, 509], [638, 499, 506], [646, 503, 503]],
        [[736, 483, 483], [746, 470, 479], [758, 454, 476], [773, 443, 472],
         [788, 439, 468], [803, 439, 463], [818, 442, 458], [831, 447, 453], [840, 449, 449]],
      ],
    },
  };

  function smoothstep(low, high, value) {
    const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  }

  function lidCurve(x, axis, before, left, right, after) {
    const span = right[0] - left[0];
    const t = (x - left[0]) / span;
    const t2 = t * t;
    const slopeA = span * (right[axis] - before[axis]) / (right[0] - before[0]);
    const slopeB = span * (after[axis] - left[axis]) / (after[0] - left[0]);
    return left[axis] + smoothstep(0, 1, t) * (right[axis] - left[axis]) +
      t * (1 - t) ** 2 * slopeA + (t2 * t - t2) * slopeB;
  }

  function prepareEye(face, landmarks) {
    const first = landmarks[0][0];
    const last = landmarks.at(-1)[0];
    const width = last - first + 1;
    const top = Math.min(...landmarks.map(point => point[1])) - 38;
    const height = Math.max(...landmarks.map(point => point[2])) + 29 - top;
    const still = face.getImageData(first, top, width, height);
    const frame = face.createImageData(width, height);
    const columns = [];
    let segment = 0;
    for (let x = first + 1; x < last; x++) {
      while (x > landmarks[segment + 1][0]) segment++;
      const a = landmarks[segment];
      const b = landmarks[segment + 1];
      const before = landmarks[segment - 1] || a;
      const after = landmarks[segment + 2] || b;
      const upper = lidCurve(x, 1, before, a, b, after) - top;
      const lower = lidCurve(x, 2, before, a, b, after) - top;
      if (lower <= upper) continue;
      const edge = Math.min(x - first, last - x);
      const weight = (lower - upper) * smoothstep(0, 10, edge);
      columns.push({
        x: x - first, upper, lower, weight,
        railTop: Math.max(0, upper - 36), railBottom: Math.min(height - 1, lower + 27),
      });
    }
    return { first, top, width, still, frame, columns };
  }

  function createBlink(face, landmarks = []) {
    const eyes = landmarks.map(points => prepareEye(face, points));
    let lastBlink = 0;
    return amount => {
      if (!eyes.length || !Number.isFinite(amount)) return;
      const step = Math.round(100 * Math.max(0, Math.min(1, amount)));
      if (step === lastBlink) return;
      lastBlink = step;
      for (const { first, top, width, still, frame, columns } of eyes) {
        if (!step) {
          face.putImageData(still, first, top);
          continue;
        }
        const input = still.data;
        const output = frame.data;
        output.set(input);
        for (const { x, upper, lower, weight, railTop, railBottom } of columns) {
          // Lower the upper lid; the lower lid rises only slightly.
          const travel = step * weight / 100;
          const movedUpper = upper + .82 * travel;
          const movedLower = lower - .14 * travel;
          const upperScale = (upper - railTop) / (movedUpper - railTop);
          const middleScale = (lower - upper) / (movedLower - movedUpper);
          const lowerScale = (railBottom - lower) / (railBottom - movedLower);
          for (let y = Math.ceil(railTop); y < railBottom; y++) {
            let sy;
            if (y < movedUpper) sy = railTop + (y - railTop) * upperScale;
            else if (y < movedLower) sy = upper + (y - movedUpper) * middleScale;
            else sy = lower + (y - movedLower) * lowerScale;
            const row = Math.floor(sy);
            const mix = sy - row;
            const from = (row * width + x) * 4;
            const to = (y * width + x) * 4;
            for (let channel = 0; channel < 4; channel++) {
              const a = input[from + channel];
              output[to + channel] = a + (input[from + width * 4 + channel] - a) * mix;
            }
          }
        }
        face.putImageData(frame, first, top);
      }
    };
  }

  async function attach(canvas, source) {
    const portrait = typeof source === "string" ? new Image() : source;
    if (typeof source === "string") portrait.src = source;
    await portrait.decode();
    const mouth = profiles[`${portrait.naturalWidth}x${portrait.naturalHeight}`];
    if (!mouth) throw new Error("The portrait dimensions do not match the artwork.");
    canvas.width = portrait.naturalWidth;
    canvas.height = portrait.naturalHeight;
    const face = canvas.getContext("2d", {willReadFrequently: true});
    if (!face) throw new Error("Canvas drawing is unavailable.");
    face.drawImage(portrait, 0, 0);
    const setBlink = createBlink(face, mouth.eyes);
    const still = face.getImageData(mouth.left, mouth.top, mouth.width, mouth.height);
    const frame = face.createImageData(mouth.width, mouth.height);
    const weights = new Float32Array(mouth.width * mouth.height);
    let lastMotion = 0;
    let lastMouth = NaN;

    for (let y = 0; y < mouth.height; y++) {
      for (let x = 0; x < mouth.width; x++) {
        const across = mouth.left + x - mouth.x;
        const below = mouth.top + y - mouth.y - mouth.tilt * across;
        const side = 1 - smoothstep(...mouth.side, Math.abs(across));
        const lower = smoothstep(0, mouth.lowerRise, below) * (1 - smoothstep(...mouth.lowerFade, below));
        const upper = smoothstep(0, mouth.upperRise, -below) * (1 - smoothstep(...mouth.upperFade, -below));
        weights[y * mouth.width + x] = side * (lower - mouth.upperMotion * upper);
      }
    }

    function setOpenness(openness) {
      if (!Number.isFinite(openness)) return;
      // Keep the warp monotone so a large vowel cannot fold or duplicate teeth.
      const motion = mouth.closedMotion + (mouth.openMotion - mouth.closedMotion) * Math.max(0, Math.min(1, openness));
      if (Math.abs(motion - lastMotion) < .08) return;
      lastMotion = motion;
      lastMouth = NaN;
      const pixels = still.data;
      const output = frame.data;
      for (let y = 0; y < mouth.height; y++) {
        for (let x = 0; x < mouth.width; x++) {
          const index = y * mouth.width + x;
          const sourceY = Math.min(mouth.height - 1, Math.max(0, y - weights[index] * motion));
          const row = Math.floor(sourceY);
          const mix = sourceY - row;
          const from = (row * mouth.width + x) * 4;
          const next = (Math.min(row + 1, mouth.height - 1) * mouth.width + x) * 4;
          const to = index * 4;
          output[to] = pixels[from] + (pixels[next] - pixels[from]) * mix;
          output[to + 1] = pixels[from + 1] + (pixels[next + 1] - pixels[from + 1]) * mix;
          output[to + 2] = pixels[from + 2] + (pixels[next + 2] - pixels[from + 2]) * mix;
          output[to + 3] = pixels[from + 3];
        }
      }
      face.putImageData(frame, mouth.left, mouth.top);
    }

    const { left, right, top, bottom, railTop, railBottom } = mouth.aperture;
    const columns = [];
    for (let x = 0; x < mouth.width; x++) {
      const across = mouth.left + x - mouth.x;
      const span = across < 0 ? -left : right;
      if (Math.abs(across) >= span) continue;
      const side = 1 - smoothstep(span * .65, span, Math.abs(across));
      const arch = Math.sqrt(1 - (across / span) ** 2);
      const upper = top * arch;
      const lower = bottom * arch;
      const center = (upper + lower) * .5;
      const line = mouth.y + mouth.tilt * across - mouth.top;
      const first = Math.max(0, Math.ceil(line + Math.min(railTop, center - 57)));
      const end = Math.min(mouth.height, Math.ceil(line + Math.max(railBottom, center + 57)));
      const feather = new Float32Array(end - first);
      const widths = new Float32Array(end - first);
      for (let y = first; y < end; y++) {
        const margin = Math.min(x, mouth.width - 1 - x, y, mouth.height - 1 - y);
        const strength = smoothstep(0, 10, margin);
        const lipBand = 1 - smoothstep(19, 57, Math.abs(y - line - center));
        feather[y - first] = strength;
        widths[y - first] = strength * lipBand * side * across;
      }
      columns.push({ x, side, upper, lower, center, line, first, end, feather, widths });
    }

    // A second, optional motion axis lets voiced consonants close the existing
    // mouth and vowels vary lip width without replacing or painting the portrait.
    function setMouth(openness, roundness = 0) {
      if (!Number.isFinite(openness) || !Number.isFinite(roundness)) return;
      const openStep = Math.round(100 * Math.max(0, Math.min(1, openness)));
      const roundStep = Math.round(100 * Math.max(-1, Math.min(1, roundness)));
      const pose = openStep * 201 + roundStep;
      if (pose === lastMouth) return;
      lastMouth = pose;
      lastMotion = NaN;
      const open = openStep / 100;
      const round = roundStep / 100;
      const gapRatio = .07 + open * 1.22;
      const widthChange = round * (round >= 0 ? .28 : .16);
      const source = still.data;
      const output = frame.data;
      output.set(source);
      const rightEdge = mouth.width - 1;
      const bottomEdge = mouth.height - 1;
      for (const column of columns) {
        const { x, side, upper, lower, center, line, first, end, feather, widths } = column;
        const squeeze = (1 - gapRatio) * side;
        const targetUpper = upper + (center - upper) * squeeze;
        const targetLower = lower + (center - lower) * squeeze;
        const upperSlope = (upper - railTop) / (targetUpper - railTop);
        const gapSlope = (lower - upper) / (targetLower - targetUpper);
        const lowerSlope = (railBottom - lower) / (railBottom - targetLower);
        for (let y = first; y < end; y++) {
          const index = y - first;
          const below = y - line;
          let sourceBelow = below;
          if (below > railTop && below < railBottom) {
            if (below < targetUpper) {
              sourceBelow = railTop + (below - railTop) * upperSlope;
            } else if (below < targetLower) {
              sourceBelow = upper + (below - targetUpper) * gapSlope;
            } else {
              sourceBelow = lower + (below - targetLower) * lowerSlope;
            }
          }
          const shiftX = widthChange * widths[index];
          const shiftY = feather[index] * (sourceBelow - below) + mouth.tilt * shiftX;
          if (!shiftX && !shiftY) continue;
          const out = (y * mouth.width + x) * 4;
          const sy = Math.min(bottomEdge, Math.max(0, y + shiftY));
          const row = Math.floor(sy);
          const rowBelow = Math.min(row + 1, bottomEdge);
          const fractionY = sy - row;
          if (!shiftX) {
            const a = (row * mouth.width + x) * 4;
            const b = (rowBelow * mouth.width + x) * 4;
            for (let channel = 0; channel < 4; channel++) {
              output[out + channel] = source[a + channel] + (source[b + channel] - source[a + channel]) * fractionY;
            }
            continue;
          }
          const sx = Math.min(rightEdge, Math.max(0, x + shiftX));
          const col = Math.floor(sx);
          const fractionX = sx - col;
          const a = (row * mouth.width + col) * 4;
          const b = (row * mouth.width + Math.min(col + 1, rightEdge)) * 4;
          const c = (rowBelow * mouth.width + col) * 4;
          const d = c + b - a;
          for (let channel = 0; channel < 4; channel++) {
            const first = source[a + channel] + (source[b + channel] - source[a + channel]) * fractionX;
            const second = source[c + channel] + (source[d + channel] - source[c + channel]) * fractionX;
            output[out + channel] = first + (second - first) * fractionY;
          }
        }
      }
      face.putImageData(frame, mouth.left, mouth.top);
    }

    function resetMouth() {
      face.putImageData(still, mouth.left, mouth.top);
      lastMotion = 0;
      lastMouth = NaN;
    }

    function reset() {
      resetMouth();
      setBlink(0);
    }

    return {setOpenness, setMouth, setBlink, resetMouth, reset, supportsBlink: Boolean(mouth.eyes)};
  }

  return {attach};
})();
