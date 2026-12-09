const pages = Object.freeze({
  home: { path: '/tina/', label: 'Meet Tina' },
  privacy: { path: '/tina/privacy.html', label: 'Privacy Policy' },
  terms: { path: '/tina/terms.html', label: 'Terms of Service' },
});

const label = value => value.replace(/\s+/g, ' ').trim();

function pageName(words) {
  const name = words.replace(/^the\s+/, '');
  if (/^(?:tina(?:'s)? (?:home(?:page)?|website)|meet tina|home(?:page)?)$/.test(name)) return 'home';
  if (/^(?:tina(?:'s)? )?privacy(?: policy)?$/.test(name)) return 'privacy';
  if (/^(?:tina(?:'s)? )?terms(?: of service)?$/.test(name)) return 'terms';
}

export function browserCommand(value) {
  const words = label(value.toLowerCase().replaceAll('’', "'"))
    .replace(/^(?:hey[ ,]+tina[ ,.!?:]+|tina[,.!?:][ ,.!?:]*)/, '')
    .replace(/^please\s+/, '').replace(/[.!?]+$/, '');
  if (/^(?:open|show)(?: me)? (?:your|tina's|the) browser$/.test(words)) return { action: 'open', page: 'home' };
  if (/^close (?:your|tina's|the) browser$/.test(words)) return { action: 'close' };
  if (/^read (?:your|tina's|the) browser(?: page)?$/.test(words)) return { action: 'read' };
  const move = /^(?:go )?(back|forward|reload) in (?:your|tina's|the) browser$/.exec(words);
  if (move) return { action: move[1] };
  const find = /^find (.{1,80}) in (?:your|tina's|the) browser$/.exec(words);
  if (find) return { action: 'find', query: find[1] };
  const open = /^(?:open|show)(?: me)? (.{1,80}) in (?:your|tina's|the) browser$/.exec(words);
  const follow = /^(?:click|follow) (.{1,80}) link in (?:your|tina's|the) browser$/.exec(words);
  if (!open && !follow) return;
  const page = pageName((open || follow)[1]);
  return page ? { action: open ? 'open' : 'follow', page } : { action: 'unknown' };
}

function targetPage(href, path, origin) {
  try {
    const url = new URL(href, origin + path);
    if (url.origin !== origin || url.search || url.hash || url.username || url.password) return;
    if (url.pathname === '/tina/index.html') return 'home';
    return Object.keys(pages).find(key => pages[key].path === url.pathname);
  } catch { /* A malformed link is outside the browser catalog. */ }
}

export function readBrowserPage(html, page, doc, origin) {
  const template = doc.createElement('template');
  template.innerHTML = html;
  const source = template.content;
  for (const node of source.querySelectorAll('script, style, form, template, iframe, svg, nav, [hidden], [aria-hidden="true"]')) node.remove();
  const headline = source.querySelector('h1');
  const title = label(headline?.textContent || '');
  if (!title) throw new Error('Page heading missing.');
  const sections = [...source.querySelectorAll('h2, h3, p, li')]
    .filter(node => headline.compareDocumentPosition(node) & node.DOCUMENT_POSITION_FOLLOWING)
    .map(node => ({ heading: node.matches('h2, h3'), text: label(node.textContent).slice(0, 750) }))
    .filter(({ text }) => text).slice(0, 24);
  const links = [...new Set([...source.querySelectorAll('a[href]')]
    .map(link => targetPage(link.getAttribute('href'), pages[page].path, origin)).filter(key => key && key !== page))];
  return { title, sections, links };
}

export function connectRoomBrowser(doc, { room, request = fetch, origin = location.origin }) {
  const id = name => doc.getElementById('tina-browser-' + name);
  const toggle = id('toggle');
  const panel = id('panel');
  const status = id('status');
  const body = id('page');
  const sourceLink = id('source');
  const back = id('back');
  const forward = id('forward');
  const reload = id('reload');
  let history = [];
  let cursor = -1;
  let currentPage;
  let pending;

  function updateButtons() {
    back.disabled = cursor <= 0 || Boolean(pending);
    forward.disabled = cursor < 0 || cursor >= history.length - 1 || Boolean(pending);
    reload.disabled = cursor < 0 || Boolean(pending);
  }

  function close() {
    pending?.abort();
    pending = currentPage = undefined;
    cursor = -1;
    history = [];
    panel.hidden = true;
    body.replaceChildren();
    sourceLink.hidden = true;
    sourceLink.removeAttribute('href');
    status.textContent = '';
    toggle.setAttribute('aria-expanded', 'false');
    updateButtons();
  }

  function render(page, published) {
    const heading = doc.createElement('h3');
    heading.textContent = published.title;
    body.replaceChildren(heading);
    for (const item of published.sections) {
      const node = doc.createElement(item.heading ? 'h4' : 'p');
      node.textContent = item.text;
      body.append(node);
    }
    if (published.links.length) {
      const group = doc.createElement('div');
      group.className = 'actions';
      for (const target of published.links) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'secondary';
        button.textContent = pages[target].label;
        button.addEventListener('click', () => { void run({ action: 'follow', page: target }); });
        group.append(button);
      }
      body.append(group);
    }
    sourceLink.href = pages[page].path;
    sourceLink.hidden = false;
  }

  async function run(command) {
    const scope = room();
    if (!scope || doc.hidden) return;
    if (command.action === 'close') {
      close();
      return 'I closed my browser.';
    }
    if (command.action === 'unknown') return 'My browser can open Meet Tina, Privacy Policy, and Terms of Service.';
    if (command.action === 'find' || command.action === 'read') {
      if (!currentPage) return 'Open a page in my browser first.';
      const { title, sections } = currentPage;
      const excerpt = command.action === 'read' ? sections.find(item => !item.heading)
        : sections.find(item => item.text.toLowerCase().includes(command.query));
      const answer = excerpt ? title + ' · ' + excerpt.text : 'I couldn’t find that text on ' + title + '.';
      status.textContent = answer;
      return answer;
    }

    const index = { back: cursor - 1, forward: cursor + 1, reload: cursor }[command.action];
    const page = command.page ?? history[index];
    if (!Object.hasOwn(pages, page)) return 'There’s no page to open in that direction.';
    if (command.action === 'follow' && !currentPage?.links.includes(page)) {
      return 'That link is unavailable on this page.';
    }
    if (!['open', 'follow', 'back', 'forward', 'reload'].includes(command.action)) return;

    pending?.abort();
    const operation = pending = new AbortController();
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    status.textContent = 'Opening ' + pages[page].label + '…';
    updateButtons();
    const matches = () => pending === operation && scope === room() && !doc.hidden;
    try {
      const response = await request(origin + pages[page].path, {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        cache: 'no-cache', signal: AbortSignal.any([operation.signal, AbortSignal.timeout(8000)]),
      });
      if (!response.ok || response.url !== origin + pages[page].path ||
          !/^text\/html(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) {
        throw new Error('The source did not return an approved HTML page.');
      }
      const html = await response.text();
      if (html.length > 256_000) throw new Error('Page exceeds the browser size limit.');
      if (!matches()) return;
      const published = readBrowserPage(html, page, doc, origin);
      if (index === undefined) {
        if (history[cursor] !== page) {
          history = [...history.slice(0, cursor + 1), page];
          cursor = history.length - 1;
        }
      } else cursor = index;
      currentPage = published;
      render(page, published);
      const answer = 'I opened ' + published.title.replace(/[.!?]+$/, '') + ' in my browser.';
      status.textContent = answer;
      return answer;
    } catch {
      if (!matches()) return;
      const answer = 'I couldn’t open ' + pages[page].label + '.';
      status.textContent = answer;
      return answer;
    } finally {
      if (pending === operation) {
        pending = undefined;
        updateButtons();
      }
    }
  }

  toggle.addEventListener('click', () => {
    void run(panel.hidden ? { action: 'open', page: 'home' } : { action: 'close' });
  });
  for (const [control, action] of [[back, 'back'], [forward, 'forward'], [reload, 'reload']]) {
    control.addEventListener('click', () => { void run({ action }); });
  }
  doc.addEventListener('visibilitychange', () => { if (doc.hidden) close(); });
  return {
    run,
    sync() {
      toggle.hidden = !room();
      if (toggle.hidden) close();
    },
    stop() {
      close();
      toggle.hidden = true;
    },
  };
}
