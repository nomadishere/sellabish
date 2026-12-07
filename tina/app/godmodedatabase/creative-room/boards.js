// Rounds board for the Creative Room: a pannable, zoomable wall of round frames (like the Claude Design canvas),
// plus single and list views, lightbox, compare, day/night with scenes, and a voice/typed command API.
// Private room: pictures come through signed URLs made with the signed-in user's token. DB text goes in with textContent only.
const TEST = window.__RB_TEST__ || null;
const origin = 'https://cstozxwrwbaufyzbetba.supabase.co';
const key = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const SK = 'godmode_session_v1';
const BOARD = 'HB mission and marks';
const BUCKET = 'room-board';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

/* ---------- day / night: same mechanism and key as Tina (html[data-mode], localStorage gm_day) ---------- */
const SCENES = { montana: 'Montana river and mountains', 'costa-rica': 'Costa Rica jungle and beach', meadow: 'Mountain meadow' };
const isDay = () => lsGet('gm_day') === '1';
const scene = () => (SCENES[lsGet('rb_scene')] ? lsGet('rb_scene') : 'montana');
function applyMode() { document.documentElement.dataset.mode = isDay() ? 'day' : 'night'; }
applyMode();

/* ---------- auth: same sign-in as the room ---------- */
const session = () => { try { return JSON.parse(localStorage.getItem(SK)); } catch { return null; } };
async function accessToken() {
  const renew = async () => {
    const s = session();
    if (!s?.a) return null;
    if (s.e > Date.now() / 1000 + 30) return s.a;
    if (!s.r) return null;
    const r = await fetch(origin + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.r }) });
    if (session()?.a !== s.a) return session()?.a ?? null;
    if (!r.ok) return null;
    const n = await r.json();
    lsSet(SK, JSON.stringify({ a: n.access_token, r: n.refresh_token, e: n.expires_at }));
    return n.access_token;
  };
  return navigator.locks ? navigator.locks.request(SK, renew) : renew();
}
async function api(path, opt = {}) {
  const t = await accessToken();
  if (!t) throw new Error('signed out');
  return fetch(origin + path, { ...opt, headers: { apikey: key, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
}
const getJSON = async (path) => { if (TEST) return TEST.get(path); const r = await api(path); if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); };
const rpc = async (fn, body) => { if (TEST) return TEST.rpc(fn, body); const r = await api('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw new Error(fn + ' ' + r.status); return r.json(); };

/* ---------- signed picture URLs (private bucket) ---------- */
const urlCache = new Map();
async function sign(paths) {
  const need = [...new Set(paths.filter(Boolean))].filter((p) => !(urlCache.get(p)?.exp > Date.now() + 60000));
  if (need.length) {
    if (TEST) need.forEach((p) => urlCache.set(p, { url: TEST.sign(p), exp: Date.now() + 3.6e6 }));
    else {
      const r = await api(`/storage/v1/object/sign/${BUCKET}`, { method: 'POST', body: JSON.stringify({ expiresIn: 3600, paths: need }) });
      if (!r.ok) throw new Error('sign ' + r.status);
      (await r.json()).forEach((x) => { if (x.signedURL) urlCache.set(x.path, { url: origin + '/storage/v1' + x.signedURL, exp: Date.now() + 3.4e6 }); });
    }
  }
  return paths.map((p) => urlCache.get(p)?.url || null);
}

/* ---------- state ---------- */
const B = { open: false, mode: 'wall', rounds: [], byRound: new Map(), media: new Map(), notes: new Map(), lastNote: 0, me: null, sig: new Map(), cur: null, k: 0.5, x: 0, y: 0, timer: null, built: false };
let R = {}; // refs

const sigOf = (o) => JSON.stringify(o);
const fmtDate = (s) => { try { return new Date(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); } catch { return ''; } };
const statusClass = (s) => (/wrong|reject|do not use/i.test(s || '') ? 'bad' : /approv|locked|live|done/i.test(s || '') ? 'ok' : /draft|propos|await|pending/i.test(s || '') ? 'warn' : 'open');
const safeUrl = (u) => (/^https:\/\//.test(u || '') ? u : null);

/* ---------- data ---------- */
async function loadRounds() {
  const rows = await getJSON('/rest/v1/room_rounds?select=id,round_no,title,summary,status,board_version,saved_at,mistakes,rules,board_url,version_no&order=round_no.desc,version_no.desc&limit=1000');
  const g = new Map();
  rows.forEach((r) => { if (!g.has(r.round_no)) g.set(r.round_no, []); g.get(r.round_no).push(r); });
  B.byRound = g; B.rounds = [...g.keys()].sort((a, b) => b - a);
}
async function loadMedia() {
  const rows = await getJSON('/rest/v1/room_board_media?select=id,round_no,version_no,kind,caption,storage_path,phone_path,thumb_path,poster_path,width,height,sort&order=round_no.desc,version_no.desc,sort.asc,id.asc&limit=2000');
  const m = new Map();
  rows.forEach((r) => { if (!m.has(r.round_no)) m.set(r.round_no, []); m.get(r.round_no).push(r); });
  B.media = m;
}
async function loadNotes(first) {
  const rows = await getJSON(`/rest/v1/room_round_notes?board_name=eq.${encodeURIComponent(BOARD)}&id=gt.${first ? 0 : B.lastNote}&order=id.asc&limit=1000`);
  rows.forEach((n) => { B.lastNote = Math.max(B.lastNote, n.id); if (!B.notes.has(n.round_no)) B.notes.set(n.round_no, []); const a = B.notes.get(n.round_no); const i = a.findIndex((x) => x.id === n.id); if (i < 0) a.push(n); else a[i] = n; });
}
const shown = (rn) => (B.byRound.get(rn) || [])[0];
const mediaOf = (rn) => { const a = B.media.get(rn) || []; if (!a.length) return []; const v = shown(rn)?.version_no; const top = a.some((x) => x.version_no === v) ? v : Math.max(...a.map((x) => x.version_no)); return a.filter((x) => x.version_no === top); };
const roundSig = (rn) => sigOf([B.byRound.get(rn), mediaOf(rn).map((m) => [m.id, m.caption, m.storage_path]), (B.notes.get(rn) || []).map((n) => [n.id, n.status, n.answer])]);

/* ---------- image tiers: thumb for tiny, phone for normal, full in the lightbox ---------- */
const pathFor = (m, tier) => (tier === 'thumb' ? m.thumb_path || m.phone_path || m.storage_path : tier === 'phone' ? m.phone_path || m.storage_path : m.storage_path);
const TIER = { thumb: 1, phone: 2, full: 3 };
function wantTier() { const w = B.mode === 'wall' ? 380 * B.k : 380; return w < 170 ? 'thumb' : 'phone'; }
const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { es.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); fillImg(e.target); } }); }, { rootMargin: '700px' }) : null;
async function fillImg(box) {
  const m = box._m; if (!m || box._busy) return;
  const tier = wantTier(); if (box._tier && TIER[box._tier] >= TIER[tier]) return;
  box._busy = true;
  try {
    const p = pathFor(m, tier);
    const [u] = await sign([p]); if (!u) throw 0;
    if (m.kind === 'video') {
      if (!box._poster && m.poster_path) { const [pu] = await sign([m.poster_path]); box._poster = pu; }
      if (!box.firstChild) { const im = el('img'); im.alt = ''; im.decoding = 'async'; im.onload = () => { im.classList.add('ld'); box.classList.remove('sk'); }; im.src = box._poster || u; box.appendChild(im); }
    } else {
      const im = box.querySelector('img') || el('img'); im.alt = m.caption || ''; im.decoding = 'async'; im.draggable = false;
      im.onload = () => { im.classList.add('ld'); box.classList.remove('sk'); };
      im.onerror = () => { box.classList.remove('sk'); };
      im.src = u; if (!im.parentNode) box.appendChild(im);
    }
    box._tier = tier;
  } catch { box.classList.remove('sk'); }
  box._busy = false;
}
function upgradeTiers() { if (!R.stage) return; R.stage.querySelectorAll('.rb-ph').forEach((b) => { if (b._tier && b._tier !== wantTier() && TIER[wantTier()] > TIER[b._tier]) fillImg(b); }); }

/* ---------- a round frame ---------- */
function buildFrame(rn) {
  const versions = B.byRound.get(rn) || []; const r = versions[0]; if (!r) return null;
  const f = el('article', 'rb-frame'); f.dataset.round = rn;
  const tb = el('div', 'rb-tb');
  tb.appendChild(el('span', 'rb-no', 'ROUND ' + rn));
  const ti = el('button', 'rb-ti', r.title || ('Round ' + rn)); ti.type = 'button'; ti.title = 'Open large'; ti.onclick = () => RoomBoards.run({ action: 'open', round: rn });
  tb.appendChild(ti);
  const ex = el('button', 'rb-ic', '⤢'); ex.type = 'button'; ex.title = 'Open large'; ex.setAttribute('aria-label', 'Open round ' + rn + ' large'); ex.onclick = () => RoomBoards.run({ action: 'open', round: rn });
  const dl = el('button', 'rb-ic', '↓'); dl.type = 'button'; dl.title = 'Download the full-size pictures'; dl.setAttribute('aria-label', 'Download round ' + rn); dl.onclick = () => downloadRound(rn);
  tb.append(ex, dl); f.appendChild(tb);
  const meta = el('div', 'rb-meta');
  if (r.saved_at) meta.appendChild(el('span', 'rb-badge', fmtDate(r.saved_at) + ' · Round ' + rn));
  if (r.status) meta.appendChild(el('span', 'rb-chip ' + statusClass(r.status), r.status));
  if (versions.length > 1) meta.appendChild(el('span', 'rb-chip', 'v' + r.version_no));
  if (r.board_version) meta.appendChild(el('span', 'rb-chip', r.board_version));
  f.appendChild(meta);
  const media = mediaOf(rn);
  if (media.length) {
    const gal = el('div', 'rb-gal n' + Math.min(media.length, 9));
    media.forEach((m, i) => {
      const fig = el('figure', 'rb-fig'); const ph = el('button', 'rb-ph sk' + (m.kind === 'video' ? ' vid' : '')); ph.type = 'button';
      if (m.width && m.height) ph.style.setProperty('--ar', m.width + '/' + m.height);
      ph._m = m; ph.setAttribute('aria-label', m.caption || 'picture'); ph.onclick = () => { if (!B.moved) openLightbox(rn, i); };
      fig.appendChild(ph); if (m.caption) fig.appendChild(el('figcaption', 'rb-cap', m.caption));
      gal.appendChild(fig); if (io) io.observe(ph); else fillImg(ph);
    });
    f.appendChild(gal);
  }
  if (r.summary) f.appendChild(el('div', 'rb-txt', r.summary));
  [['Mistakes and lessons', r.mistakes], ['Rules', r.rules]].forEach(([h, t]) => { if (t) { const d = el('details', 'rb-strip'); d.appendChild(el('summary', null, h)); d.appendChild(el('div', null, t)); f.appendChild(d); } });
  const notes = B.notes.get(rn) || [];
  if (notes.length) { const nb = el('div', 'rb-notes'); notes.slice(-6).forEach((n) => { const d = el('div', 'rb-note'); d.appendChild(el('small', null, (n.author || '') + (n.kind ? ' · ' + n.kind : '') + ': ')); d.appendChild(document.createTextNode(n.words || '')); if (n.answer) d.appendChild(el('div', null, '↳ ' + n.answer)); nb.appendChild(d); }); f.appendChild(nb); }
  const add = el('div', 'rb-add'); const inp = el('input'); inp.type = 'text'; inp.maxLength = 500; inp.placeholder = 'Note on this round'; inp.setAttribute('aria-label', 'Note on round ' + rn);
  const sv = el('button', 'rb-btn', 'Save'); sv.type = 'button'; const go = () => { const t = inp.value.trim(); if (t) { inp.value = ''; RoomBoards.run({ action: 'note', round: rn, text: t }); } };
  sv.onclick = go; inp.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  ['pointerdown', 'wheel'].forEach((ev) => add.addEventListener(ev, (e) => e.stopPropagation(), { passive: true }));
  add.append(inp, sv); f.appendChild(add);
  const foot = el('div', 'rb-foot'); const u = safeUrl(r.board_url);
  if (u) { const a = el('a', null, 'Open on the canvas'); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; foot.appendChild(a); }
  if (foot.firstChild) f.appendChild(foot);
  if (versions.length > 1) { const d = el('details', 'rb-ver'); d.appendChild(el('summary', null, 'Earlier versions (' + (versions.length - 1) + ')')); versions.slice(1).forEach((v) => { const x = el('div'); x.appendChild(el('b', null, 'v' + v.version_no + ' · ' + (v.title || ''))); x.appendChild(el('div', 'rb-cap', (v.status || '') + (v.saved_at ? ' · ' + fmtDate(v.saved_at) : ''))); if (v.summary) x.appendChild(el('div', 'rb-cap', v.summary.slice(0, 400))); d.appendChild(x); }); f.appendChild(d); }
  f._sig = roundSig(rn);
  return f;
}
function enter(nodes) {
  if (reduced()) return;
  nodes.forEach((n, i) => { try { n.animate([{ opacity: 0, transform: 'translateY(26px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: 650, delay: Math.min(i, 14) * 55, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'backwards' }); } catch {} });
}

/* ---------- rendering the three modes ---------- */
function frames() { return [...R.stage.querySelectorAll('.rb-frame')]; }
function renderAll() {
  if (!R.stage) return;
  const empty = !B.rounds.length;
  R.empty.hidden = !empty;
  [R.wall, R.single, R.list].forEach((c) => { c.hidden = true; });
  R.track.textContent = ''; R.single.textContent = ''; R.list.textContent = '';
  if (empty) return;
  const make = (rns, parent) => { const ns = rns.map(buildFrame).filter(Boolean); ns.forEach((n) => parent.appendChild(n)); enter(ns); return ns; };
  if (B.mode === 'wall') { R.wall.hidden = false; make(B.rounds, R.track); if (!B.fitted) { B.fitted = true; requestAnimationFrame(() => flyTo(B.rounds[0], 0.55, true)); } else applyView(); }
  else if (B.mode === 'single') { R.single.hidden = false; if (B.cur == null) B.cur = B.rounds[0]; make([B.cur], R.single); R.single.scrollTop = 0; }
  else { R.list.hidden = false; make(B.rounds, R.list); if (B.cur != null) scrollListTo(B.cur, true); }
  R.tabs.forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.mode === B.mode)));
  R.zoomWrap.hidden = B.mode !== 'wall'; R.gridBtn.hidden = B.mode !== 'wall';
  drawScrub(); upgradeTiers();
}
function patchChanged() {
  if (!R.stage || !B.open) return;
  const ns = new Map(); frames().forEach((f) => ns.set(+f.dataset.round, f));
  const want = B.mode === 'single' ? [B.cur] : B.rounds;
  if (want.length !== ns.size || want.some((r) => !ns.has(r))) { renderAll(); return; }
  const fresh = [];
  want.forEach((rn) => { const old = ns.get(rn); if (old._sig !== roundSig(rn)) { const nf = buildFrame(rn); if (nf) { old.replaceWith(nf); fresh.push(nf); } } });
  if (fresh.length) { enter(fresh); drawScrub(); }
}

/* ---------- wall: pan, pinch, wheel, fly ---------- */
function applyView() { R.track.style.transform = `translate3d(${B.x}px,${B.y}px,0) scale(${B.k})`; R.pct.textContent = Math.round(B.k * 100) + '%'; R.track.classList.toggle('rb-tiny', B.k < 0.16); }
const clampK = (k) => Math.min(2, Math.max(0.02, k));
function zoomAt(cx, cy, f) { const k = clampK(B.k * f), r = k / B.k; B.x = cx - (cx - B.x) * r; B.y = cy - (cy - B.y) * r; B.k = k; applyView(); debUpgrade(); }
let upT; const debUpgrade = () => { clearTimeout(upT); upT = setTimeout(upgradeTiers, 220); };
function vp() { const b = R.wall.getBoundingClientRect(); return { w: b.width, h: b.height }; }
function anim(to, ms) {
  if (reduced() || !ms) { Object.assign(B, to); applyView(); debUpgrade(); return; }
  const from = { x: B.x, y: B.y, k: B.k }, t0 = performance.now(); cancelAnimationFrame(B.raf);
  const step = (n) => { const p = Math.min(1, (n - t0) / ms), e = 1 - Math.pow(1 - p, 3); B.x = from.x + (to.x - from.x) * e; B.y = from.y + (to.y - from.y) * e; B.k = from.k + (to.k - from.k) * e; applyView(); if (p < 1) B.raf = requestAnimationFrame(step); else debUpgrade(); };
  B.raf = requestAnimationFrame(step);
}
function fitAll() { const { w, h } = vp(); const tw = R.track.offsetWidth, th = R.track.offsetHeight; const k = clampK(Math.min(w / tw, h / th) * 0.96); anim({ k, x: (w - tw * k) / 2, y: (h - th * k) / 2 }, 500); }
function flyTo(rn, k, instant) {
  const f = R.track.querySelector(`.rb-frame[data-round="${rn}"]`); if (!f) return; const { w, h } = vp();
  const fw = f.offsetWidth, fh = Math.min(f.offsetHeight, h / (k || 0.55)); const kk = clampK(k || Math.min(w / (fw + 100), h / (fh + 80)));
  const cx = f.offsetLeft + fw / 2, top = f.offsetTop;
  anim({ k: kk, x: w / 2 - cx * kk, y: Math.max(16, (h - Math.min(f.offsetHeight, h / kk) * kk) / 2) - top * kk }, instant ? 0 : 600);
  B.cur = rn; markHot(rn); drawScrub();
}
function markHot(rn) { R.stage.querySelectorAll('.rb-frame.hot').forEach((x) => x.classList.remove('hot')); const f = R.stage.querySelector(`.rb-frame[data-round="${rn}"]`); if (f) { f.classList.add('hot'); setTimeout(() => f.classList.remove('hot'), 1800); } }
function wireWall() {
  const w = R.wall, P = new Map(); let last = null, startPinch = null;
  w.addEventListener('pointerdown', (e) => { if (e.target.closest('input,button.rb-ic,a,summary,.rb-add')) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY }); B.moved = false; B.sx = e.clientX; B.sy = e.clientY; cancelAnimationFrame(B.raf); if (P.size === 2) { const [a, b] = [...P.values()]; startPinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: B.k }; } });
  w.addEventListener('pointermove', (e) => {
    const p = P.get(e.pointerId); if (!p) return;
    if (P.size === 2 && startPinch) { p.x = e.clientX; p.y = e.clientY; const [a, b] = [...P.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); const r = w.getBoundingClientRect(); zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, (startPinch.k * d / startPinch.d) / B.k); B.moved = true; return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (!B.moved && Math.hypot(e.clientX - B.sx, e.clientY - B.sy) < 7) return;
    if (!B.moved) { B.moved = true; w.classList.add('drag'); try { w.setPointerCapture(e.pointerId); } catch {} }
    B.x += dx; B.y += dy; applyView();
  });
  const up = (e) => { P.delete(e.pointerId); if (P.size < 2) startPinch = null; if (!P.size) { w.classList.remove('drag'); setTimeout(() => { B.moved = false; }, 60); } };
  w.addEventListener('pointerup', up); w.addEventListener('pointercancel', up);
  w.addEventListener('wheel', (e) => { if (e.target.closest('.rb-add')) return; e.preventDefault(); const r = w.getBoundingClientRect(); if (e.shiftKey) { B.x -= e.deltaY; applyView(); } else zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
}
function zoomBy(f) { const { w, h } = vp(); zoomAt(w / 2, h / 2, f); }

/* ---------- scrubber ---------- */
function drawScrub() {
  if (!R.scrub) return; R.scrub.textContent = '';
  B.rounds.forEach((rn) => { const b = el('button', B.cur === rn ? 'cur' : '', String(rn)); b.type = 'button'; b.setAttribute('aria-label', 'Round ' + rn); b.onclick = () => goRound(rn); R.scrub.appendChild(b); });
  const c = R.scrub.querySelector('.cur'); if (c && c.scrollIntoView) { try { c.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } catch {} }
}
function scrollListTo(rn, instant) { const f = R.list.querySelector(`.rb-frame[data-round="${rn}"]`); if (f) { R.list.scrollTo({ top: f.offsetTop - 8, behavior: instant || reduced() ? 'auto' : 'smooth' }); markHot(rn); } }
function goRound(rn) {
  B.cur = rn;
  if (B.mode === 'wall') flyTo(rn);
  else if (B.mode === 'single') { renderAll(); }
  else { scrollListTo(rn); drawScrub(); }
}
function stepRound(d) {
  const i = Math.max(0, B.rounds.indexOf(B.cur ?? B.rounds[0])); const n = B.rounds[Math.min(B.rounds.length - 1, Math.max(0, i + d))]; goRound(n); return n;
}

/* ---------- lightbox: swipe, arrows, pinch zoom ---------- */
const LB = { list: [], i: 0, k: 1, x: 0, y: 0 };
async function openLightbox(rn, i) {
  LB.list = mediaOf(rn); LB.i = i; LB.round = rn; R.lb.hidden = false; showLB();
}
async function showLB() {
  const m = LB.list[LB.i]; if (!m) return; LB.k = 1; LB.x = 0; LB.y = 0; R.lbSt.querySelectorAll('img,video').forEach((n) => n.remove());
  R.lbCap.textContent = (m.caption || '') + '  (' + (LB.i + 1) + '/' + LB.list.length + ')';
  R.lbNav[0].hidden = R.lbNav[1].hidden = LB.list.length < 2;
  try {
    const [u] = await sign([m.storage_path]); if (LB.list[LB.i] !== m) return;
    let n;
    if (m.kind === 'video') { n = el('video'); n.controls = true; n.playsInline = true; n.preload = 'metadata'; if (m.poster_path) { const [pu] = await sign([m.poster_path]); n.poster = pu; } n.src = u; }
    else { n = el('img'); n.alt = m.caption || ''; n.draggable = false; n.src = u; }
    R.lbSt.appendChild(n); lbApply();
  } catch { R.lbCap.textContent = 'Could not load this picture.'; }
}
function lbApply() { const n = R.lbSt.querySelector('img,video'); if (n) n.style.transform = `translate(-50%,-50%) translate(${LB.x}px,${LB.y}px) scale(${LB.k})`; }
function lbMove(d) { if (LB.list.length < 2) return; LB.i = (LB.i + d + LB.list.length) % LB.list.length; showLB(); }
function lbClose() { R.lb.hidden = true; R.lbSt.querySelectorAll('video').forEach((v) => v.pause()); R.lbSt.querySelectorAll('img,video').forEach((n) => n.remove()); }
function wireLB() {
  const st = R.lbSt, P = new Map(); let pin = null, sw = null, lastTap = 0;
  st.addEventListener('pointerdown', (e) => { if (e.target.closest('video')) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY }); sw = { x: e.clientX, y: e.clientY, t: Date.now() }; if (P.size === 2) { const [a, b] = [...P.values()]; pin = { d: Math.hypot(a.x - b.x, a.y - b.y), k: LB.k }; } });
  st.addEventListener('pointermove', (e) => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (P.size === 2 && pin) { const [a, b] = [...P.values()]; LB.k = Math.min(6, Math.max(1, pin.k * Math.hypot(a.x - b.x, a.y - b.y) / pin.d)); lbApply(); } else if (LB.k > 1) { LB.x += dx; LB.y += dy; lbApply(); } });
  const up = (e) => {
    P.delete(e.pointerId); if (P.size < 2) pin = null;
    if (!P.size && sw) { const dx = e.clientX - sw.x, dy = e.clientY - sw.y; if (LB.k <= 1.05 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) lbMove(dx < 0 ? 1 : -1); else if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && !e.target.closest('video')) { const now = Date.now(); if (now - lastTap < 320) { LB.k = LB.k > 1 ? 1 : 2.5; LB.x = LB.y = 0; lbApply(); } lastTap = now; } sw = null; }
  };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  st.addEventListener('wheel', (e) => { e.preventDefault(); LB.k = Math.min(6, Math.max(1, LB.k * Math.exp(-e.deltaY * 0.002))); if (LB.k === 1) LB.x = LB.y = 0; lbApply(); }, { passive: false });
}

/* ---------- download ---------- */
async function downloadRound(rn) {
  const list = mediaOf(rn); if (!list.length) { toast('No pictures saved for round ' + rn + ' yet'); return; }
  toast('Downloading ' + list.length + ' from round ' + rn + '...');
  for (let i = 0; i < list.length; i++) {
    try {
      const [u] = await sign([list[i].storage_path]); const blob = await (await fetch(u)).blob();
      const ext = (list[i].storage_path.match(/\.(\w{2,4})$/) || [, 'jpg'])[1];
      const a = el('a'); a.href = URL.createObjectURL(blob); a.download = `round${rn}-${String(i + 1).padStart(2, '0')}.${ext}`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      await new Promise((r) => setTimeout(r, 350));
    } catch { toast('A picture did not download'); }
  }
}

/* ---------- compare ---------- */
function openCompare(a, b) {
  R.cmpCols.textContent = '';
  [a, b].forEach((rn) => { const c = el('div'); const f = buildFrame(rn); if (f) { f.style.width = '100%'; c.appendChild(f); } else c.appendChild(el('p', 'rb-cap', 'Round ' + rn + ' not found')); R.cmpCols.appendChild(c); });
  R.cmpTitle.textContent = `Round ${a} next to round ${b}`; R.cmp.hidden = false;
}

/* ---------- toast ---------- */
let tT; function toast(t) { if (!R.toast) return; R.toast.textContent = t; R.toast.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => R.toast.classList.remove('on'), 2600); }

/* ---------- backgrounds ---------- */
const SVG = {
  montana: ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="mt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9fc7e8"/><stop offset=".7" stop-color="#f4e4c8"/></linearGradient></defs><rect width="1200" height="700" fill="url(#mt)"/><circle cx="930" cy="170" r="52" fill="#fff4cf" opacity=".9"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 470L150 330 260 420 420 250 560 400 700 300 860 430 1010 280 1200 420V700H0Z" fill="#8aa4c0"/><path d="M420 250l40 50-25-10-20 25-25-30z M1010 280l35 48-22-8-18 22-20-26z" fill="#fff" opacity=".85"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 520L180 430 340 500 520 420 720 510 900 440 1200 520V700H0Z" fill="#5f8c78"/><g fill="#3f6b58"><path d="M100 520l20-70 20 70z M150 530l16-56 16 56z M880 500l22-76 22 76z M940 510l17-58 17 58z M1060 520l19-66 19 66z"/></g></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V560C240 540 360 600 560 590S900 520 1200 560V700Z" fill="#7aa86a"/><path d="M420 700C470 640 560 610 640 580S800 540 820 500C840 560 760 610 700 650S560 690 520 700Z" fill="#7fc0d6" opacity=".9"/></svg>'],
  'costa-rica': ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="cr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd4e6"/><stop offset=".6" stop-color="#ffe9b8"/></linearGradient></defs><rect width="1200" height="700" fill="url(#cr)"/><circle cx="260" cy="150" r="56" fill="#fff0b8" opacity=".9"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><rect y="430" width="1200" height="90" fill="#4fb8c9"/><path d="M0 430C200 410 400 440 600 425S1000 410 1200 430V450H0Z" fill="#a8e6ee" opacity=".7"/><path d="M0 440L140 340 280 420 430 320 600 430V470H0Z" fill="#4c8f6a"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V540C300 520 500 580 760 560S1050 520 1200 550V700Z" fill="#f0dca4"/><g stroke="#6b4a2c" stroke-width="10" fill="none"><path d="M180 600C190 520 210 440 235 360"/><path d="M1000 620C1015 540 1040 470 1060 400"/></g><g fill="#2f8a52"><path d="M235 360C180 330 140 340 100 370C160 350 200 355 235 360Z M235 360C290 320 330 330 370 360C300 345 270 350 235 360Z M235 360C200 300 215 270 240 240C240 290 238 320 235 360Z"/><path d="M1060 400C1005 370 965 380 925 410C985 390 1025 395 1060 400Z M1060 400C1115 360 1155 370 1195 400C1125 385 1095 390 1060 400Z M1060 400C1025 340 1040 310 1065 280C1065 330 1063 360 1060 400Z"/></g></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V610C200 590 420 640 640 625S1000 590 1200 615V700Z" fill="#e9cf92"/><path d="M0 700V660C240 650 480 680 700 670S1000 650 1200 668V700Z" fill="#66c3d1" opacity=".55"/></svg>'],
  meadow: ['<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="md" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9d8f0"/><stop offset=".65" stop-color="#fdf0d6"/></linearGradient></defs><rect width="1200" height="700" fill="url(#md)"/><ellipse cx="300" cy="140" rx="110" ry="26" fill="#fff" opacity=".7"/><ellipse cx="860" cy="200" rx="140" ry="30" fill="#fff" opacity=".6"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 460L200 340 380 430 600 300 820 430 1000 350 1200 450V700H0Z" fill="#a3b6cf"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V500C250 450 450 520 700 490S1000 450 1200 500V700Z" fill="#8bbd6a"/></svg>',
    '<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMax slice"><path d="M0 700V590C300 560 520 620 760 600S1050 570 1200 600V700Z" fill="#6aa550"/><g><circle cx="140" cy="640" r="7" fill="#f3a8c8"/><circle cx="260" cy="660" r="6" fill="#fff"/><circle cx="420" cy="630" r="7" fill="#f7d65a"/><circle cx="640" cy="665" r="6" fill="#f3a8c8"/><circle cx="800" cy="640" r="7" fill="#fff"/><circle cx="980" cy="660" r="7" fill="#f7d65a"/><circle cx="1100" cy="635" r="6" fill="#f3a8c8"/></g></svg>']
};
function drawScene() {
  if (!R.scene) return; R.scene.textContent = '';
  (SVG[scene()] || SVG.montana).forEach((s, i) => { const d = el('div', 'ly l' + Math.min(i, 3)); d.innerHTML = s; R.scene.appendChild(d); }); // trusted static strings only
  R.sceneSel.value = scene();
}
// starfield: three parallax layers on one small canvas, ~30 fps, paused when hidden or reduced motion
const stars = { raf: 0, list: [], w: 0, h: 0, last: 0 };
function starsInit() {
  const c = R.stars, dpr = Math.min(devicePixelRatio || 1, 1.5), b = R.bg.getBoundingClientRect(); c.width = Math.max(1, b.width * dpr); c.height = Math.max(1, b.height * dpr); stars.w = c.width; stars.h = c.height;
  const n = Math.round(Math.min(160, (b.width * b.height) / 9000)); stars.list = Array.from({ length: n }, () => ({ x: Math.random() * stars.w, y: Math.random() * stars.h, z: 1 + Math.floor(Math.random() * 3), r: (0.5 + Math.random() * 1.1) * dpr, p: Math.random() * 6.28, c: Math.random() < 0.18 ? '#E4458F' : Math.random() < 0.3 ? '#3FD6C4' : '#ffffff' }));
  starsDraw(0);
}
function starsDraw(t) {
  const g = R.stars.getContext('2d'); g.clearRect(0, 0, stars.w, stars.h);
  stars.list.forEach((s) => { const tw = 0.55 + 0.45 * Math.sin(t / 1400 + s.p); g.globalAlpha = (0.25 + 0.2 * s.z) * tw; g.fillStyle = s.c; g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill(); });
}
function starsLoop(now) {
  if (!B.open || isDay() || document.hidden || reduced()) { stars.raf = 0; return; }
  if (now - stars.last > 33) { stars.last = now; stars.list.forEach((s) => { s.x -= 0.05 * s.z; if (s.x < -4) s.x = stars.w + 4; }); starsDraw(now); }
  stars.raf = requestAnimationFrame(starsLoop);
}
function bgStart() { if (!R.bg) return; applyMode(); drawScene(); starsInit(); if (!stars.raf && !isDay() && !reduced()) stars.raf = requestAnimationFrame(starsLoop); R.dayBtn.textContent = isDay() ? '☾ Night' : '☀ Day'; R.sceneSel.hidden = !isDay(); }
function setTheme(v) {
  if (v === 'night') lsSet('gm_day', '0');
  else { lsSet('gm_day', '1'); if (SCENES[v]) lsSet('rb_scene', v); }
  bgStart(); return v;
}

/* ---------- build the overlay ---------- */
function build() {
  if (B.built) return; B.built = true;
  const root = el('section'); root.id = 'rb'; root.hidden = true; root.setAttribute('aria-label', 'Rounds board');
  const bg = el('div', 'rb-bg'); const cv = el('canvas'); const neb = el('div', 'rb-neb'); const sc = el('div', 'rb-scene'); bg.append(cv, neb, sc); root.appendChild(bg);
  const bar = el('header', 'rb-bar'); bar.appendChild(el('b', null, 'Rounds'));
  const mk = (txt, fn, cls, label) => { const b = el('button', 'rb-btn' + (cls ? ' ' + cls : ''), txt); b.type = 'button'; if (label) b.setAttribute('aria-label', label); b.onclick = fn; return b; };
  R.tabs = [['wall', 'Wall'], ['single', 'Single'], ['list', 'List']].map(([m, t]) => { const b = mk(t, () => setMode(m)); b.dataset.mode = m; b.setAttribute('aria-pressed', 'false'); bar.appendChild(b); return b; });
  bar.appendChild(el('span', 'rb-sep'));
  R.zoomWrap = el('span'); R.zoomWrap.style.cssText = 'display:inline-flex;gap:.3rem;align-items:center';
  R.pct = mk('50%', () => anim({ k: 1, x: B.x, y: B.y }, 300), 'rb-zoomro', 'Zoom level, tap for 100 percent');
  R.gridBtn = mk('Grid', () => { R.track.classList.toggle('grid'); R.gridBtn.setAttribute('aria-pressed', String(R.track.classList.contains('grid'))); setTimeout(fitAll, 30); }); R.gridBtn.setAttribute('aria-pressed', 'false');
  R.zoomWrap.append(mk('−', () => zoomBy(1 / 1.4), '', 'Zoom out'), R.pct, mk('+', () => zoomBy(1.4), '', 'Zoom in'), mk('Fit', fitAll));
  bar.append(R.zoomWrap, R.gridBtn, mk('‹', () => stepRound(1), '', 'Older round'), mk('›', () => stepRound(-1), '', 'Newer round'));
  bar.appendChild(el('span', 'rb-sp'));
  R.sceneSel = el('select'); R.sceneSel.setAttribute('aria-label', 'Day scene'); Object.entries(SCENES).forEach(([v, t]) => { const o = el('option', null, t); o.value = v; R.sceneSel.appendChild(o); }); R.sceneSel.onchange = () => setTheme(R.sceneSel.value);
  R.dayBtn = mk('', () => setTheme(isDay() ? 'night' : 'day'), '', 'Toggle day and night');
  bar.append(R.sceneSel, R.dayBtn, mk('Close', () => RoomBoards.close(), 'gold'));
  root.appendChild(bar);
  const stage = el('main', 'rb-stage');
  R.wall = el('div', 'rb-wall'); R.track = el('div', 'rb-track'); R.wall.appendChild(R.track);
  R.single = el('div', 'rb-single'); R.list = el('div', 'rb-list');
  R.empty = el('div', 'rb-empty', 'Sign in to see the rounds.'); R.empty.hidden = true;
  stage.append(R.wall, R.single, R.list, R.empty); root.appendChild(stage);
  R.scrub = el('nav', 'rb-scrub'); R.scrub.setAttribute('aria-label', 'Jump to round'); root.appendChild(R.scrub);
  R.toast = el('div', 'rb-toast'); R.toast.setAttribute('role', 'status'); root.appendChild(R.toast);
  // lightbox
  R.lb = el('div', 'rb-lb'); R.lb.hidden = true; const lt = el('div', 'rb-lbtop'); lt.append(el('span', 'rb-sp'));
  const lbDl = mk('Download', () => { const m = LB.list[LB.i]; if (m) downloadRound(LB.round); }, '', 'Download this round');
  lt.append(lbDl, mk('Close', lbClose, 'gold')); R.lbSt = el('div', 'rb-lbst'); R.lbCap = el('div', 'rb-lbcap');
  const pv = el('button', 'rb-lbnav', '‹'); pv.style.left = '8px'; pv.onclick = () => lbMove(-1); const nx = el('button', 'rb-lbnav', '›'); nx.style.right = '8px'; nx.onclick = () => lbMove(1); R.lbNav = [pv, nx];
  R.lbSt.append(pv, nx); R.lb.append(lt, R.lbSt, R.lbCap); root.appendChild(R.lb);
  // compare
  R.cmp = el('div', 'rb-cmp'); R.cmp.hidden = true; const ct = el('div', 'rb-bar'); R.cmpTitle = el('b', null, 'Compare'); ct.append(R.cmpTitle, el('span', 'rb-sp'), mk('Close', () => { R.cmp.hidden = true; }, 'gold'));
  R.cmpCols = el('div', 'rb-cmpcols'); R.cmp.append(ct, R.cmpCols); root.appendChild(R.cmp);
  document.body.appendChild(root);
  R.root = root; R.bg = bg; R.stars = cv; R.scene = sc; R.stage = stage;
  wireWall(); wireLB();
  document.addEventListener('keydown', (e) => {
    if (!B.open || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    if (!R.lb.hidden) { if (e.key === 'ArrowRight') lbMove(1); else if (e.key === 'ArrowLeft') lbMove(-1); else if (e.key === 'Escape') lbClose(); return; }
    if (e.key === 'Escape') { if (!R.cmp.hidden) R.cmp.hidden = true; else RoomBoards.close(); } else if (e.key === 'ArrowRight') stepRound(1); else if (e.key === 'ArrowLeft') stepRound(-1); else if (e.key === '+' || e.key === '=') zoomBy(1.3); else if (e.key === '-') zoomBy(1 / 1.3);
  });
  addEventListener('resize', () => { place(); if (B.open) starsInit(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && B.open && !stars.raf) stars.raf = requestAnimationFrame(starsLoop); });
}
function place() { const d = document.getElementById('dock'); const top = d ? Math.round(d.getBoundingClientRect().bottom) : 0; if (R.root) R.root.style.setProperty('--rb-top', top + 'px'); }
function setMode(m) { if (B.mode === m) return; B.mode = m; renderAll(); }

/* ---------- live refresh while open ---------- */
async function refresh(first) {
  try {
    const before = new Map(); B.rounds.forEach((r) => before.set(r, roundSig(r)));
    await Promise.all([loadRounds(), loadMedia(), loadNotes(first)]);
    if (first) { renderAll(); return; }
    patchChanged();
  } catch (e) {
    if (first) { R.empty.hidden = false; R.empty.textContent = /signed out/.test(e.message) ? 'Sign in to God Mode first, then come back here.' : 'Could not load the rounds (' + e.message + ').'; }
  }
}
function poll() { clearInterval(B.timer); B.timer = setInterval(() => { if (B.open && !document.hidden) refresh(false); }, 4000); }

/* ---------- public API ---------- */
async function ensureOpen() { if (B.open) return; build(); B.open = true; R.root.hidden = false; place(); bgStart(); if (!B.me && !TEST) rpc('room_member', {}).then((m) => { B.me = m; }).catch(() => {}); else if (TEST) B.me = 'Woz'; await refresh(true); poll(); }
const RoomBoards = {
  version: 1,
  async open() { await ensureOpen(); },
  close() { if (!B.open) return; B.open = false; R.root.hidden = true; clearInterval(B.timer); cancelAnimationFrame(stars.raf); stars.raf = 0; if (!R.lb.hidden) lbClose(); },
  async run(c) {
    if (typeof c === 'string') { const a = RoomBoards.parse(c); if (!a) return { ok: false, message: 'No board command in that.' }; c = a; }
    if (!c || !c.action) return { ok: false, message: 'No action.' };
    await ensureOpen();
    const has = (rn) => B.byRound.has(rn);
    switch (c.action) {
      case 'open': { const rn = +c.round; if (!has(rn)) return { ok: false, message: 'Round ' + rn + ' is not on the board.' }; B.cur = rn; if (B.mode === 'wall' || B.mode === 'list') B.mode = 'single'; renderAll(); toast('Round ' + rn); return { ok: true, message: 'Opened round ' + rn }; }
      case 'zoom': { if (B.mode !== 'wall') { B.mode = 'wall'; renderAll(); } const t = c.to; if (t === 'fit') fitAll(); else if (t === 'in') zoomBy(1.5); else if (t === 'out') zoomBy(1 / 1.5); else if (typeof t === 'number') { const { w, h } = vp(); zoomAt(w / 2, h / 2, clampK(t > 3 ? t / 100 : t) / B.k); } return { ok: true, message: 'Zoom ' + Math.round(B.k * 100) + '%' }; }
      case 'compare': { const [a, b] = (c.rounds || []).map(Number); if (!has(a) || !has(b)) return { ok: false, message: 'Both rounds must be on the board.' }; openCompare(a, b); return { ok: true, message: `Showing round ${a} next to round ${b}` }; }
      case 'next': { const n = stepRound(-1); toast('Round ' + n); return { ok: true, message: 'Round ' + n }; }
      case 'prev': { const n = stepRound(1); toast('Round ' + n); return { ok: true, message: 'Round ' + n }; }
      case 'theme': { const v = c.value; if (v !== 'night' && v !== 'day' && !SCENES[v]) return { ok: false, message: 'Unknown theme.' }; setTheme(v); return { ok: true, message: 'Theme: ' + v }; }
      case 'note': {
        const rn = +c.round, t = String(c.text || '').trim().slice(0, 1000); if (!t || !has(rn)) return { ok: false, message: 'Need a round and the note text.' };
        try {
          if (TEST) await TEST.rpc('note', { rn, t });
          else { if (!B.me) B.me = await rpc('room_member', {}); const r = await api('/rest/v1/room_round_notes', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ board_name: BOARD, round_no: rn, author: B.me, kind: 'note', words: t }) }); if (!r.ok) throw new Error('save ' + r.status); }
          await loadNotes(false); patchChanged(); toast('Note saved on round ' + rn); return { ok: true, message: 'Saved your note on round ' + rn };
        } catch (e) { toast('Note not saved'); return { ok: false, message: 'Could not save the note (' + e.message + ').' }; }
      }
      case 'status': {
        const rn = +c.round, v = String(c.value || '').trim(); if (!has(rn) || !v) return { ok: false, message: 'Need a round and a status.' };
        try { await rpc('room_set_round_status', { p_round: rn, p_status: v }); await loadRounds(); patchChanged(); toast('Round ' + rn + ': ' + v); return { ok: true, message: `Round ${rn} marked ${v}` }; }
        catch (e) { return { ok: false, message: 'Could not set the status (' + e.message + ').' }; }
      }
    }
    return { ok: false, message: 'Unknown action ' + c.action };
  },
  parse(text) {
    const o = String(text || '').trim(); const t = o.toLowerCase().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
    let m;
    if ((m = o.match(/\b(?:note|comment)\s+(?:on|for)\s+round\s*(\d+)\s*[:,\-]?\s*(.+)$/i))) return { action: 'note', round: +m[1], text: m[2].trim() };
    if ((m = t.match(/\b(approve|reject)\s+round\s*(\d+)/))) return { action: 'status', round: +m[2], value: m[1] === 'approve' ? 'approved' : 'rejected' };
    if ((m = t.match(/(?:show (?:me )?|compare )(?:round )?(\d+)\s*(?:next to|and|with|vs\.?|versus|against|beside|to)\s*(?:round )?(\d+)/))) return { action: 'compare', rounds: [+m[1], +m[2]] };
    if ((m = t.match(/\b(?:open|go to|show(?: me)?|jump to|take me to)\s+round\s*(\d+)/))) return { action: 'open', round: +m[1] };
    if ((m = t.match(/\bzoom (?:to )?(\d+)\s*(?:%|percent)/))) return { action: 'zoom', to: +m[1] / 100 };
    if (/\bzoom out\b/.test(t)) return { action: 'zoom', to: 'out' };
    if (/\bzoom in\b/.test(t)) return { action: 'zoom', to: 'in' };
    if (/\b(zoom (?:to )?fit|fit (?:all|everything|the board)|show (?:me )?(?:all|everything)|all rounds)\b/.test(t)) return { action: 'zoom', to: 'fit' };
    if (/\b(next round|next one|^next)\b/.test(t)) return { action: 'next' };
    if (/\b(previous round|prev round|last round|^previous|^prev|^back one)\b/.test(t)) return { action: 'prev' };
    if (/\b(costa rica|jungle|beach)\b/.test(t)) return { action: 'theme', value: 'costa-rica' };
    if (/\b(montana|river|mountains?)\b/.test(t) && /\b(mode|theme|background|scene|day)\b|^(montana|river)$/.test(t)) return { action: 'theme', value: 'montana' };
    if (/\bmeadow\b/.test(t)) return { action: 'theme', value: 'meadow' };
    if (/\b(night|dark|space) ?(mode|theme)?\b/.test(t) && /\b(mode|theme|night|dark)\b/.test(t)) return { action: 'theme', value: 'night' };
    if (/\b(day|light) mode\b|\bdaytime\b/.test(t)) return { action: 'theme', value: 'day' };
    return null;
  },
};
window.RoomBoards = RoomBoards;

/* ---------- the one hook: a button in the dock row, and the page follows day/night from the start ---------- */
function mountButton() {
  const row = document.querySelector('#chatForm .row'); if (!row || document.getElementById('rbOpen')) return;
  const b = el('button', 'pill gold', 'Rounds board'); b.id = 'rbOpen'; b.type = 'button'; b.setAttribute('aria-controls', 'rb'); b.onclick = () => RoomBoards.open();
  row.appendChild(b);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountButton); else mountButton();
