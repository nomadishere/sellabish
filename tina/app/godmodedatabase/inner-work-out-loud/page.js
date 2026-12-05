import { installVersionEleven } from "./version-eleven.js?v=1";
import { installVersionTen } from "./version-ten.js?v=1";
import { installVersionNine } from "./version-nine.js?v=1";
import { addSceneLab } from "./scene-lab.js?v=addons";

import { addResearch } from "./research.js";

import { installPortal } from './portal.js';
import { installGyroscope } from './gyroscope.js';

const origin = 'https://cstozxwrwbaufyzbetba.supabase.co';
const key = 'sb_publishable_RLZzx3hwpm9Dvv0qfDq-dA_FlabMEGO';
const bucket = 'inner-work-out-loud';
const sessionKey = 'godmode_session_v1';
const gate = document.querySelector('#gate');
const status = document.querySelector('#status');
const page = document.querySelector('#page');
const retry = document.querySelector('#retry');

function session() {
  try {
    return JSON.parse(localStorage.getItem(sessionKey));
  } catch {
    return null;
  }
}

async function accessToken() {
  const renew = async () => {
    const saved = session();
    if (!saved?.a) return null;
    if (saved.e > Date.now() / 1000 + 30) return saved.a;
    if (!saved.r) return null;

    const response = await fetch(origin + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: saved.r }),
    });
    if (session()?.a !== saved.a) return session()?.a ?? null;
    if (!response.ok) return null;

    const next = await response.json();
    if (session()?.a !== saved.a) return session()?.a ?? null;
    localStorage.setItem(sessionKey, JSON.stringify({
      a: next.access_token, r: next.refresh_token, e: next.expires_at,
    }));
    return next.access_token;
  };

  return navigator.locks ? navigator.locks.request(sessionKey, renew) : renew();
}

async function load() {
  retry.disabled = true;
  status.textContent = 'Checking your God Mode session…';
  try {
    const token = await accessToken();
    if (!token) {
      status.textContent = 'Sign in to God Mode, then return here.';
      return;
    }

    const headers = { apikey: key, Authorization: 'Bearer ' + token };
    const storage = origin + '/storage/v1';
    const read = path => fetch(storage + '/object/authenticated/' + bucket + '/' + path, {
      headers, cache: 'no-store',
    });
    const [source, inventory] = await Promise.all([read('index.html'), read('manifest.json')]);
    if (!source.ok || !inventory.ok) {
      status.textContent = 'This page requires the owner’s God Mode login.';
      return;
    }

    const [html, manifest] = await Promise.all([source.text(), inventory.json()]);
    const paths = Object.keys(manifest.files).filter(path => path !== 'index.html');
    const signed = await fetch(storage + '/object/sign/' + bucket, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths, expiresIn: 3600 }),
      cache: 'no-store',
    });
    if (!signed.ok) throw new Error('Asset access failed');
    const assets = await signed.json();
    if (assets.length !== paths.length || assets.some(asset => !asset.signedURL)) {
      throw new Error('An archived asset is unavailable');
    }

    const urls = new Map(assets.map(asset => [asset.path, storage + asset.signedURL]));
    const markup = html.replace(/(?:images|twelve-ways)\/[a-z0-9-]+\.(?:jpg|png)/g,
      path => urls.get(path) ?? path);
    const doc = new DOMParser().parseFromString(markup, 'text/html');
    const noReferrer = doc.createElement('meta');
    noReferrer.name = 'referrer';
    noReferrer.content = 'no-referrer';
    doc.head.prepend(noReferrer);
    const versionRequest = new URLSearchParams(location.search).get('version');
    const gyroscope = versionRequest !== '5' && installGyroscope(doc);
    if (gyroscope && versionRequest !== '6') installPortal(doc);
    const nav = doc.querySelector('nav');
    if (nav) {
      const brain = doc.createElement('a');
      brain.href = 'https://supabase.com/dashboard/project/cstozxwrwbaufyzbetba/editor/53022?schema=mini&filter=id%3Aeq%3A6';
      brain.textContent = 'God Brain experience';
      brain.className = 'nav-chip';
      nav.append(brain);
      for (const [query, label] of [['?version=11', 'Version 11'], ['?version=10', 'Version 10'], ['?version=9', 'Version 9'], ['./', 'Version 7'], ['?version=6', 'Version 6'], ['?version=5', 'Version 5']]) {
        const version = doc.createElement('a');
        version.href = new URL(query, location.href);
        version.textContent = label;
        version.className = 'nav-chip';
        nav.append(version);
      }
    }
    const animations = doc.createElement('section');
    animations.setAttribute('aria-labelledby', 'living-memory-web-animations');
    const animationHeading = doc.createElement('h2');
    animationHeading.id = 'living-memory-web-animations';
    animationHeading.textContent = 'Living Memory Web animations';
    const animationLinks = doc.createElement('ul');
    for (const [version, label] of [
      ['11', 'Version 11 · Walk into the Lotus Library'],
      ['10', 'Version 10 · Animated concept art and worlds'],
      ['9', 'Version 9 · Interactive 3D gyroscope']
    ]) {
      const item = doc.createElement('li');
      if (version === versionRequest) {
        item.textContent = label + ' (current)';
      } else {
        const link = doc.createElement('a');
        link.href = new URL('?version=' + version, location.href).href;
        link.textContent = label;
        item.append(link);
      }
      animationLinks.append(item);
    }
    animations.append(animationHeading, animationLinks);
    (doc.querySelector('main') ?? doc.body).prepend(animations);

    if (!versionRequest || new URLSearchParams(location.search).get('rewind') === '2026-12-03') {
      const panel = doc.createElement('section');
      panel.setAttribute('aria-labelledby', 'december-rewind');
      const heading = doc.createElement('h2');
      heading.id = 'december-rewind';
      heading.textContent = 'December 3 rewind';
      const intro = doc.createElement('p');
      intro.textContent = 'December 4 · Inner Work, Out Loud';
      const tasks = doc.createElement('ol');
      for (const label of [
        'Read the halving ladder in order and agree on Level One.',
        'Verify original turns, then close books, moments and experiences.',
        'Verify Indra and Professor Indra with separate live receipts.',
        'Complete and verify God Brain 5.1 mappings in both directions.',
        'Review the Living Memory Web animation against the approved concept.',
        'Reconcile Codex, Claude and Tina closeout evidence.',
        'Review and approve the exact Agentic Work Upgrade revision.',
        'Verify current dispatch state and evidence of assignment release.'
      ]) {
        const item = doc.createElement('li');
        item.textContent = label;
        tasks.append(item);
      }
      const checklist = doc.createElement('a');
      checklist.href = 'https://chatgpt.com/space/page_09e569008c88819183edbc5fe2094200';
      checklist.textContent = 'Morning Closeout Checklist';
      const handoff = doc.createElement('li');
      handoff.textContent = 'Review Claude’s handoff before committing Indra’s closing method.';
      tasks.insertBefore(handoff, tasks.children[2]);
      const memoryStatus = doc.createElement('p');
      memoryStatus.id = 'december-rewind-status';
      memoryStatus.textContent = 'Connecting to the closed moments…';
      const minutes = doc.createElement('div');
      minutes.id = 'december-rewind-memories';
      const rules = doc.createElement('style');
      rules.textContent = '#december-rewind-memories details{margin:.5rem 0;padding:.35rem .65rem;border:1px solid #545369;border-radius:.65rem} #december-rewind-memories summary{cursor:pointer;padding:.55rem 0} .rewind-wiring{max-height:18rem;max-width:100%;overflow:auto} .rewind-wiring th,.rewind-wiring td{padding:.5rem;vertical-align:top;overflow-wrap:anywhere;text-align:left}';
      doc.head.append(rules);
      const receiver = doc.createElement('script');
      receiver.textContent = '(' + receiveRewind.toString() + ')(' + JSON.stringify(location.origin) + ');';
      doc.body.append(receiver);
      panel.append(heading, intro, tasks, checklist, memoryStatus, minutes);
      const main = doc.querySelector('main') ?? doc.body;
      main.prepend(panel);
    }
    if (versionRequest === '9') installVersionNine(doc);
    if (versionRequest === '10') installVersionTen(doc);
    if (versionRequest === '11') installVersionEleven(doc);
    if (!versionRequest || versionRequest === "7") { addResearch(doc); addSceneLab(doc); }

    for (const link of doc.querySelectorAll('a[href^="https://"]')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }

    if (!session()?.a) return;
    rewindReady = false;
    page.srcdoc = '<!doctype html>' + doc.documentElement.outerHTML;
    document.title = doc.title;
    page.hidden = false;
    gate.hidden = true;
  } catch {
    status.textContent = 'The archive could not load. Try again.';
  } finally {
    retry.disabled = false;
  }
}

retry.addEventListener('click', load);
window.addEventListener('storage', event => {
  if (event.key === sessionKey && !session()?.a) location.reload();
});
function receiveRewind(parentOrigin) {
  const panel = document.getElementById('december-rewind-memories');
  const status = document.getElementById('december-rewind-status');
  const create = (name, value) => {
    const element = document.createElement(name);
    if (value != null) element.textContent = value;
    return element;
  };
  const branch = (key, label) => {
    const element = create('details');
    element.dataset.key = key;
    element.append(create('summary', label));
    return element;
  };
  const columns = ['term', 'weight', 'kind', 'target', 'gestalt', 'turn', 'confidence', 'set_by'];
  const labels = ['Word or phrase', 'Weight', 'Link kind', 'Target', 'Gestalt', 'Source turn', 'Confidence', 'Recorded by'];
  let snapshot;
  window.addEventListener('message', event => {
    if (event.source !== window.parent || event.origin !== parentOrigin || event.data?.type !== 'inner-work-rewind') return;
    const { moments } = event.data;
    if (!Array.isArray(moments)) {
      status.textContent = 'Could not sync. Retrying automatically.';
      return;
    }
    status.textContent = moments.length + ' closed moments · updates automatically';
    const current = JSON.stringify(moments);
    if (current === snapshot) return;
    snapshot = current;

    const expanded = new Set(Array.from(panel.querySelectorAll('details[open]'), element => element.dataset.key));
    const positions = new Map(Array.from(panel.querySelectorAll('.rewind-wiring'), element => [
      element.dataset.key, [element.scrollTop, element.scrollLeft]
    ]));
    const viewport = [window.scrollX, window.scrollY];
    const next = document.createDocumentFragment();
    for (const moment of moments) {
      const item = branch('moment-' + moment.id, moment.title);
      item.append(create('h3', moment.title), create('p', 'Moment weight ' + (moment.weight ?? '—')));
      const groups = new Map();
      for (const link of moment.links) {
        const table = link.table ?? (link.gestalt ? 'Gestalts' : link.turn ? 'Source turns' : 'Other links');
        if (!groups.has(table)) groups.set(table, []);
        groups.get(table).push(link);
      }
      for (const [table, links] of groups) {
        const key = moment.id + ':' + table;
        const group = branch(key, table + ' · ' + links.length + ' links');
        const scroll = create('div');
        scroll.className = 'rewind-wiring';
        scroll.dataset.key = key;
        scroll.tabIndex = 0;
        scroll.setAttribute('role', 'region');
        scroll.setAttribute('aria-label', table + ' wiring');
        const grid = create('table');
        const keys = grid.createTHead().insertRow();
        for (const label of labels) keys.append(create('th', label));
        const body = grid.createTBody();
        for (const link of links) {
          const row = body.insertRow();
          for (const column of columns) row.insertCell().textContent = link[column] ?? '—';
        }
        scroll.append(grid);
        group.append(scroll);
        item.append(group);
      }
      next.append(item);
    }
    for (const element of next.querySelectorAll('details')) element.open = expanded.has(element.dataset.key);
    panel.replaceChildren(next);
    for (const element of panel.querySelectorAll('.rewind-wiring')) {
      const position = positions.get(element.dataset.key);
      if (position) element.scrollTo(...position);
    }
    if (expanded.size) window.scrollTo(...viewport);
  });
  window.parent.postMessage({type: 'inner-work-rewind-ready'}, parentOrigin);
}

let rewindReady = false;
let rewindBusy = false;

async function syncRewind() {
  if (!rewindReady || rewindBusy || document.hidden) return;
  rewindBusy = true;
  let moments = null;
  try {
    const token = await accessToken();
    if (!token) return;
    const response = await fetch(origin + '/rest/v1/rpc/inner_work_december_rewind', {
      method: 'POST',
      cache: 'no-store',
      headers: { apikey: key, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}'
    });
    if (response.ok) moments = await response.json();
  } catch {
    // Retain the last successful snapshot during a connection failure.
  } finally {
    rewindBusy = false;
    page.contentWindow.postMessage({type: 'inner-work-rewind', moments}, '*');
  }
}

window.addEventListener('message', event => {
  if (event.source !== page.contentWindow || event.data?.type !== 'inner-work-rewind-ready') return;
  rewindReady = true;
  void syncRewind();
});
window.addEventListener('online', syncRewind);
document.addEventListener('visibilitychange', syncRewind);
window.setInterval(syncRewind, 5000);

load();
