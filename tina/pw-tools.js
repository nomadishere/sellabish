/* pw-tools.js v1 (Dec 1 2026)
   One shared script for every sign-in page:
   1) a little eye button on every password field (tap to show or hide)
   2) a "Forgot password?" link that emails a reset link
   3) a "Choose a new password" screen when someone arrives from that email link
   Use: <script src="/tina/pw-tools.js?v=1" data-url="https://PROJECT.supabase.co" data-key="PUBLISHABLE_OR_ANON_KEY" defer></script>
   Passwords are never stored or logged here. */
(function () {
  'use strict';
  var sc = document.currentScript;
  var URL_ = sc && sc.getAttribute('data-url');
  var KEY = sc && sc.getAttribute('data-key');
  var TURQ = '#3FD6C4', GOLD = '#E3C06A';

  var css = document.createElement('style');
  css.textContent =
    '.pwt-eye{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:36px;height:36px;border:0;background:transparent;' +
    'padding:0;margin:0;cursor:pointer;display:flex;align-items:center;justify-content:center;opacity:.75;border-radius:50%;z-index:2}' +
    '.pwt-eye:hover,.pwt-eye:focus-visible{opacity:1;outline:1px solid ' + TURQ + '}' +
    '.pwt-eye svg{width:20px;height:20px;pointer-events:none}' +
    '.pwt-forgot{display:inline-block;margin:6px 2px 8px;font:600 14px/1.3 -apple-system,Helvetica,Arial,sans-serif;color:' + TURQ + ';' +
    'text-decoration:underline;cursor:pointer;background:none;border:0;padding:8px 6px;text-align:center;text-shadow:0 0 4px #000,0 0 9px #000}' +
    '.pwt-msg{font:600 13px/1.4 -apple-system,Helvetica,Arial,sans-serif;color:' + TURQ + ';margin:2px 2px 8px;text-shadow:0 0 4px #000,0 0 9px #000}' +
    '.pwt-msg.bad{color:#ff8f8f}' +
    '#pwt-ov{position:fixed;inset:0;z-index:2147483000;background:#050505;display:flex;align-items:center;justify-content:center;padding:20px;' +
    'font-family:-apple-system,Helvetica,Arial,sans-serif;color:#f3ead2}' +
    '#pwt-ov .pwt-c{width:min(380px,100%);background:#0b0b0b;border:1px solid rgba(227,192,106,.35);border-radius:20px;padding:28px 24px;text-align:center}' +
    '#pwt-ov h1{font:400 28px Georgia,serif;margin:0 0 4px;color:' + GOLD + ';letter-spacing:2px}' +
    '#pwt-ov .pwt-l{height:1px;width:56px;background:' + TURQ + ';margin:10px auto 16px}' +
    '#pwt-ov h2{font:400 19px Georgia,serif;margin:0 0 14px;color:' + GOLD + '}' +
    '#pwt-ov input{width:100%;box-sizing:border-box;height:46px;padding:0 44px 0 14px;border-radius:12px;border:1px solid rgba(227,192,106,.35);' +
    'background:#141414;color:#f3ead2;font-size:16px;margin:0}' +
    '#pwt-ov .pwt-w{margin:0 0 10px;padding:0;background:none;border:0}' +
    '#pwt-ov button.pwt-go{width:100%;height:46px;border:0;border-radius:999px;background:' + GOLD + ';color:#000;font-weight:700;font-size:16px;cursor:pointer;margin-top:4px}' +
    '#pwt-ov button.pwt-go[disabled]{opacity:.6}' +
    '#pwt-ov .pwt-m{min-height:20px;font-size:14px;margin:10px 0 0;padding:0;background:none;border:0;color:' + TURQ + '}#pwt-ov .pwt-m.pwt-bad{color:#ff8f8f}' +
    '#pwt-ov .pwt-eye{color:#f3ead2!important;opacity:.9}' +
    '#pwt-ov input{background:#141414!important;color:#f3ead2!important;border:1px solid rgba(227,192,106,.35)!important;height:46px!important}';
  document.head.appendChild(css);

  var EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 19C5 19 1 12 1 12a18.6 18.6 0 0 1 5.06-5.94M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>';

  function addEye(inp, opts) {
    if (inp.dataset.pwtDone) return;
    inp.dataset.pwtDone = '1';
    var par = inp.parentNode;
    if (!par) return;
    var cs = getComputedStyle(inp);
    var w = document.createElement('span');
    w.className = 'pwt-wrap';
    w.style.position = 'relative';
    /* copy the input's own CSS (works even while the form is hidden): same display, width, margin, flex */
    var d = cs.display;
    w.style.display = (d === 'inline' || d === 'none') ? 'inline-block' : d;
    var wd = cs.width, auto = (!wd || wd === 'auto');
    if (!auto) w.style.width = wd;
    w.style.maxWidth = cs.maxWidth;
    w.style.margin = cs.margin;
    w.style.flex = cs.flex;
    w.style.alignSelf = cs.alignSelf;
    par.insertBefore(w, inp);
    w.appendChild(inp);
    inp.style.margin = '0';
    if (!auto) inp.style.width = '100%';
    inp.style.maxWidth = 'none';
    inp.style.boxSizing = 'border-box';
    inp.style.paddingRight = '44px';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pwt-eye';
    b.setAttribute('aria-label', 'Show password');
    b.title = 'Show password';
    b.style.color = cs.color;
    b.innerHTML = EYE;
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.innerHTML = show ? EYE_OFF : EYE;
      b.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      b.title = show ? 'Hide password' : 'Show password';
    });
    w.appendChild(b);
    if (!(opts && opts.noForgot) && URL_ && KEY) addForgot(w);
  }

  function findEmail(from) {
    var node = from, i;
    for (i = 0; i < 4 && node; i++) {
      node = node.parentNode;
      if (!node || !node.querySelector) continue;
      var e = node.querySelector('input[type=email],input[autocomplete=username],input[autocomplete=email],input[id*=em],input[name*=email]');
      if (e) return e;
    }
    return null;
  }

  function addForgot(wrap) {
    var a = document.createElement('button');
    a.type = 'button';
    a.className = 'pwt-forgot';
    a.textContent = 'Forgot password?';
    var msg = document.createElement('div');
    msg.className = 'pwt-msg';
    msg.style.display = 'none';
    wrap.parentNode.insertBefore(a, wrap.nextSibling);
    a.parentNode.insertBefore(msg, a.nextSibling);
    function say(t, bad) { msg.textContent = t; msg.className = 'pwt-msg' + (bad ? ' bad' : ''); msg.style.display = 'block'; }
    a.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      var em = findEmail(wrap);
      var addr = em && em.value ? em.value.trim().toLowerCase() : '';
      if (!addr || addr.indexOf('@') < 1) { say('Type your email above, then tap Forgot password again.', true); if (em) em.focus(); return; }
      a.disabled = true;
      say('Sending...');
      fetch(URL_ + '/auth/v1/recover?redirect_to=' + encodeURIComponent(location.origin + location.pathname), {
        method: 'POST',
        headers: { apikey: KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: addr })
      }).then(function (r) {
        if (r.ok) say('If that email has an account, a reset link is on its way. Check your inbox and spam.');
        else r.json().then(function (j) { say((j && (j.msg || j.error_description || j.message)) || 'Could not send. Try again in a minute.', true); }, function () { say('Could not send. Try again in a minute.', true); });
      }).catch(function () { say('Could not reach the server. Check your connection.', true); })
        .then(function () { setTimeout(function () { a.disabled = false; }, 30000); });
    });
  }

  function scan(root) {
    var list = (root || document).querySelectorAll('input[type=password]');
    for (var i = 0; i < list.length; i++) addEye(list[i], list[i].dataset.pwtNoforgot ? { noForgot: true } : null);
  }

  /* ---- set a new password, when arriving from the reset email ---- */
  function recovery() {
    var h = location.hash && location.hash.length > 1 ? location.hash.slice(1) : '';
    if (!h || h.indexOf('=') < 0) return false;
    var p = new URLSearchParams(h);
    var err = p.get('error_description') || p.get('error_code') || p.get('error');
    var tok = p.get('access_token');
    var typ = p.get('type');
    if (!(typ === 'recovery' || err)) return false;
    if (err && typ !== 'recovery' && !/otp|expired|invalid|denied/i.test(err + '')) return false;
    var ov = document.createElement('div');
    ov.id = 'pwt-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-label', 'Choose a new password');
    var c = document.createElement('div');
    c.className = 'pwt-c';
    ov.appendChild(c);
    c.innerHTML = '<h1>TINA</h1><div class="pwt-l"></div>';
    var m = document.createElement('div');
    m.className = 'pwt-m';
    function say(t, bad) { m.textContent = t; m.className = 'pwt-m' + (bad ? ' pwt-bad' : ''); }
    if (!tok) {
      c.insertAdjacentHTML('beforeend', '<h2>That link has expired</h2>');
      var back = document.createElement('button');
      back.className = 'pwt-go';
      back.textContent = 'Back to sign in';
      back.onclick = function () { history.replaceState(null, '', location.pathname); ov.remove(); };
      c.appendChild(back);
      say('Reset links work once and expire fast. Tap Forgot password for a fresh one.', true);
      c.appendChild(m);
      document.body.appendChild(ov);
      return true;
    }
    c.insertAdjacentHTML('beforeend', '<h2>Choose a new password</h2>');
    var f1 = document.createElement('input'), f2 = document.createElement('input');
    [f1, f2].forEach(function (f, i) {
      f.type = 'password';
      f.autocomplete = 'new-password';
      f.placeholder = i ? 'Type it again' : 'New password (8 or more characters)';
      f.dataset.pwtNoforgot = '1';
      var d = document.createElement('div');
      d.className = 'pwt-w';
      d.appendChild(f);
      c.appendChild(d);
    });
    var go = document.createElement('button');
    go.className = 'pwt-go';
    go.textContent = 'Save new password';
    c.appendChild(go);
    c.appendChild(m);
    document.body.appendChild(ov);
    scan(ov);
    go.onclick = function () {
      var a = f1.value, b = f2.value;
      if (a.length < 8) { say('Use 8 or more characters.', true); return; }
      if (a !== b) { say('The two passwords do not match.', true); return; }
      if (!URL_ || !KEY) { say('This page is not set up for resets yet.', true); return; }
      go.disabled = true; say('Saving...');
      fetch(URL_ + '/auth/v1/user', {
        method: 'PUT',
        headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: a })
      }).then(function (r) {
        return r.json().then(function (j) { return { ok: r.ok, j: j }; }, function () { return { ok: r.ok, j: {} }; });
      }).then(function (x) {
        if (x.ok) {
          say('Password changed. Taking you to sign in...');
          history.replaceState(null, '', location.pathname);
          setTimeout(function () { location.reload(); }, 1400);
        } else {
          go.disabled = false;
          say((x.j && (x.j.msg || x.j.error_description || x.j.message)) || 'Could not save. The link may have expired.', true);
        }
      }).catch(function () { go.disabled = false; say('Could not reach the server.', true); });
    };
    setTimeout(function () { f1.focus(); }, 50);
    return true;
  }

  function start() {
    recovery();
    scan(document);
    new MutationObserver(function () { scan(document); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
