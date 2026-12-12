const sharp = require('sharp');
const { seamBlend, oldRadialBlend, ZONE, rr } = require('./seam-v2.js');
const SRC = '/home/claude/sellabish/tina/app/godmodedatabase/gpu-boot/tina_sq_v2.jpg';
function rnd(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function simulate(plate, w, h, p) { // shifted colour/contrast, blur, synthetic mouth, noise
  const R = rnd(7);
  const src = Buffer.from(plate); const blurred = Buffer.alloc(src.length);
  // box blur radius p.blur on a copy
  const r = p.blur; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) { let a = 0, n = 0;
    for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) { const yy = Math.min(h-1, Math.max(0, y+j)), xx = Math.min(w-1, Math.max(0, x+k)); a += src[(yy*w+xx)*4+c]; n++; }
    blurred[(y*w+x)*4+c] = a / n; }
  const g = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y*w+x)*4;
    for (let c = 0; c < 3; c++) g[i+c] = (blurred[i+c] - 128) * p.contrast[c] + 128 + p.shift[c] + (R() - 0.5) * p.noise;
    g[i+3] = 255;
    const dx = (x - ZONE.cx) / 34, dy = (y - (ZONE.cy - 5)) / 14; // synthetic mouth
    if (dx*dx + dy*dy < 1) { g[i] = 70; g[i+1] = 18; g[i+2] = 24; } }
  return g;
}
function ringErr(out, plate, w, h, rMid, px) { // mean abs diff to plate in a ~px-wide ring around contour r=rMid
  const half = px / 2 / ZONE.rx; let s = 0, n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = rr(x, y, ZONE); if (Math.abs(r - rMid) > half) continue; const i = (y*w+x)*4;
    for (let c = 0; c < 3; c++) s += Math.abs(out[i+c] - plate[i+c]); n += 3; }
  return s / n;
}
function seamStep(out, plate, w, h, rMid, px) { // gradient-jump metric: mean |grad(out)| - |grad(plate)| in ring (positive = visible seam/edge added)
  const half = px / 2 / ZONE.rx; let s = 0, n = 0;
  const lum = (a, i) => 0.3 * a[i] + 0.59 * a[i+1] + 0.11 * a[i+2];
  for (let y = 1; y < h-1; y++) for (let x = 1; x < w-1; x++) { const r = rr(x, y, ZONE); if (Math.abs(r - rMid) > half) continue; const i = (y*w+x)*4;
    const go = Math.abs(lum(out, i+4) - lum(out, i-4)) + Math.abs(lum(out, i+w*4) - lum(out, i-w*4));
    const gp = Math.abs(lum(plate, i+4) - lum(plate, i-4)) + Math.abs(lum(plate, i+w*4) - lum(plate, i-w*4)); s += Math.abs(go - gp); n++; }
  return s / n;
}
(async () => {
  const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height, plate = new Uint8ClampedArray(data);
  const cases = [
    { name: 'mild   (shift +8/+4/-6, contrast .95, blur1)', p: { shift: [8,4,-6], contrast: [.95,.95,.95], blur: 1, noise: 4 } },
    { name: 'medium (shift +18/+10/-14, contrast .85/.9/.8, blur1)', p: { shift: [18,10,-14], contrast: [.85,.9,.8], blur: 1, noise: 6 } },
    { name: 'strong (shift +35/+20/-30, contrast .7/.75/.65, blur2)', p: { shift: [35,20,-30], contrast: [.7,.75,.65], blur: 2, noise: 8 } },
    { name: 'broken (shift +90/-60/+80, contrast .4, blur2)', p: { shift: [90,-60,80], contrast: [.4,.4,.4], blur: 2, noise: 20 } },
  ];
  console.log('metrics in 6px rings; ringA = contour r=0.60 (inside feather), ringB = r=0.85 (outer feather); lower is better');
  console.log('diff = mean abs RGB diff vs plate; grad = mean |gradient(out)-gradient(plate)| (edge/seam mismatch)');
  for (const c of cases) {
    const gen = simulate(plate, w, h, c.p);
    const old = oldRadialBlend(gen, plate, w, h), nw = seamBlend(gen, plate, w, h);
    const f = (o, rm) => ringErr(o, plate, w, h, rm, 6).toFixed(2);
    const g = (o, rm) => seamStep(o, plate, w, h, rm, 6).toFixed(2);
    console.log('\n' + c.name);
    console.log('  gen-vs-plate raw ring r=0.9 : ' + ringErr(gen, plate, w, h, 0.9, 6).toFixed(2));
    console.log('  diff ringA  old ' + f(old, .6) + '  new ' + (nw.info.fallback ? 'FALLBACK ' : '') + f(nw.out, .6));
    console.log('  diff ringB  old ' + f(old, .85) + '  new ' + f(nw.out, .85));
    console.log('  grad ringA  old ' + g(old, .6) + '  new ' + g(nw.out, .6));
    console.log('  grad ringB  old ' + g(old, .85) + '  new ' + g(nw.out, .85));
    console.log('  match err before ' + nw.info.errBefore.toFixed(2) + ' after ' + nw.info.errAfter.toFixed(2) + ' fallback=' + nw.info.fallback + (nw.info.reason ? ' (' + nw.info.reason + ')' : ''));
    const mouth = (o) => { const i = (ZONE.cy - 5) * w * 4 + ZONE.cx * 4; return [o[i], o[i+1], o[i+2]].map(Math.round).join(','); };
    console.log('  mouth centre RGB old ' + mouth(old) + ' new ' + mouth(nw.out) + ' (gen ' + mouth(gen) + ')');
  }
  const t = Date.now(); seamBlend(simulate(plate, w, h, cases[1].p), plate, w, h); console.log('\nseamBlend time 512x512 (incl. simulate): ' + (Date.now() - t) + ' ms');
})();
