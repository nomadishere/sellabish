"use strict";

window.TinaPortrait = (() => {
  // Native coordinates for the exact Liquid Gold and Nov 16 approved portraits.
  const profiles = {
    "880x1168": {
      left: 382, top: 526, width: 214, height: 176, x: 487, y: 604, tilt: -.237,
      side: [58, 101], lowerRise: 25, lowerFade: [35, 69], upperRise: 12,
      upperFade: [16, 41], upperMotion: .28, closedMotion: -6, openMotion: 13,
    },
    "1440x1520": {
      left: 605, top: 596, width: 240, height: 180, x: 725, y: 675, tilt: -.20,
      side: [62, 110], lowerRise: 30, lowerFade: [42, 82], upperRise: 14,
      upperFade: [20, 47], upperMotion: .22, closedMotion: -8, openMotion: 14,
    },
  };

  function smoothstep(low, high, value) {
    const t = Math.max(0, Math.min(1, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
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
    const still = face.getImageData(mouth.left, mouth.top, mouth.width, mouth.height);
    const frame = face.createImageData(mouth.width, mouth.height);
    const weights = new Float32Array(mouth.width * mouth.height);
    let lastMotion = 0;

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

    function reset() {
      face.putImageData(still, mouth.left, mouth.top);
      lastMotion = 0;
    }

    return {setOpenness, reset};
  }

  return {attach};
})();
