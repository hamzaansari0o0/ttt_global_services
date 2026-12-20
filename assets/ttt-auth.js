/*! TTT Global Services - sign up / sign in / forgot + reset password / account page.
 *  Mounts into <div data-ttt-auth="signup|signin|forgot|reset|account">. Talks to /api/auth.php. No dependencies. */
(function () {
  'use strict';
  if (window.__tttAuth) { return; }
  window.__tttAuth = true;

  var API = '/api/auth.php';
  var CSS = '/assets/ttt-auth.css?v=1';
  var ART = '/assets/auth-art.svg?v=1';
  var csrf = '';

  /* ------------------------------------------------------------ helpers */
  var ICONS = {
    eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
    back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
    mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/>',
    arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>'
  };
  function svg(n) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ICONS[n] + '</svg>';
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function params() { try { return new URLSearchParams(location.search); } catch (e) { return { get: function () { return null; } }; } }
  function nextUrl() {
    var n = params().get('next');
    return (n && /^\/(?!\/)[A-Za-z0-9\/_\-.#?=&%]*$/.test(n)) ? n : '/account/';
  }
  function ensureCss() {
    return new Promise(function (resolve) {
      if ($('link[data-ttt-auth-css]')) { resolve(); return; }
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = CSS; l.setAttribute('data-ttt-auth-css', '1');
      var done = false;
      function fin() { if (!done) { done = true; resolve(); } }
      l.onload = fin; l.onerror = fin; setTimeout(fin, 4000);
      document.head.appendChild(l);
    });
  }

  /* ------------------------------------------------------------ API */
  function getMe(withCsrf) {
    return fetch(API + '?action=me' + (withCsrf ? '&csrf=1' : ''), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j && typeof j.csrf === 'string') { csrf = j.csrf; } return j; })
      .catch(function () { return { ok: false, authenticated: false }; });
  }
  function post(action, data, retried) {
    var fd = new FormData();
    Object.keys(data || {}).forEach(function (k) { fd.append(k, data[k]); });
    return fetch(API + '?action=' + action, { method: 'POST', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf, Accept: 'application/json' }, body: fd })
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, message: 'Unexpected response from the server. Please try again.' }; })
          .then(function (j) { j.status = r.status; return j; });
      })
      .then(function (j) {
        if (j && j.csrf === true && !retried) {                    // token expired: fetch a fresh one and repeat once
          return getMe(true).then(function () { return post(action, data, true); });
        }
        if (j && typeof j.csrf === 'string') { csrf = j.csrf; }
        return j;
      })
      .catch(function () { return { ok: false, status: 0, message: 'Network problem. Please check your connection and try again.' }; });
  }

  /* ------------------------------------------------------------ validation (mirrors the server rules) */
  var TYPOS = { 'gmial.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'hotmial.com': 'hotmail.com', 'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'outlok.com': 'outlook.com' };
  function emailError(v) {
    v = v.trim().toLowerCase();
    if (!v) { return 'Please enter your email address.'; }
    if (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || /\.\./.test(v)) { return 'Please enter a valid email address.'; }
    var d = v.split('@')[1];
    if (TYPOS[d]) { return 'Did you mean ' + v.split('@')[0] + '@' + TYPOS[d] + '?'; }
    return '';
  }
  function nameError(v, label) {
    v = v.trim().replace(/\s+/g, ' ');
    if (!v) { return label + ' is required.'; }
    if (v.length > 50) { return label + ' is too long (50 characters maximum).'; }
    try { if (!/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u.test(v)) { return label + ' may only contain letters, spaces, hyphens and apostrophes.'; } } catch (e) { /* very old browser: the server checks it */ }
    return '';
  }
  function pwRules(pw) {
    return { len: pw.length >= 8, letter: /[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0600-\u06FF]/.test(pw), num: /\d/.test(pw) };
  }
  function pwError(pw) {
    if (pw.length < 8) { return 'Password must be at least 8 characters.'; }
    if (pw.length > 72) { return 'Password can be at most 72 characters.'; }
    var r = pwRules(pw);
    if (!r.letter || !r.num) { return 'Password must contain at least one letter and one number.'; }
    return '';
  }
  function pwScore(pw) {
    if (!pw) { return 0; }
    var s = 0;
    if (pw.length >= 8) { s++; }
    if (pw.length >= 12) { s++; }
    if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) { s++; }
    if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) { s++; }
    var r = pwRules(pw);
    if (pw.length < 8 || !r.letter || !r.num) { s = Math.min(s, 1); }
    return Math.max(1, Math.min(4, s));
  }
  var SCORE_TXT = ['', 'Weak', 'Fair', 'Good', 'Strong'];

  /* ------------------------------------------------------------ UI pieces */
  function field(o) {
    var id = 'tau-' + o.pfx + '-' + o.name;
    var input = '<input class="tau-input" id="' + id + '" name="' + o.name + '" type="' + (o.type || 'text') + '" autocomplete="' + (o.auto || 'off') + '"' +
      (o.ph ? ' placeholder="' + esc(o.ph) + '"' : '') + ' aria-describedby="' + id + '-err" required' + (o.extra ? ' ' + o.extra : '') + '>';
    if (o.pw) {
      input = '<div class="tau-pw">' + input + '<button type="button" class="tau-eye" data-eye aria-label="Show password" aria-pressed="false">' + svg('eye') + '</button></div>';
    }
    var after = '';
    if (o.meter) {
      after = '<div class="tau-meter" data-meter data-s="0" aria-hidden="true"><i></i><i></i><i></i><i></i></div>' +
        '<div class="tau-mtxt"><span data-mtxt>&nbsp;</span></div>' +
        '<ul class="tau-rules" data-rules><li data-r="len">8+ characters</li><li data-r="letter">A letter</li><li data-r="num">A number</li></ul>';
    }
    return '<div class="tau-f" data-f="' + o.name + '"><label for="' + id + '">' + o.label + '</label>' + input + after + '<p class="tau-err" id="' + id + '-err" role="alert"></p></div>';
  }
  function button(label, cls) {
    return '<button type="submit" class="tau-btn ' + (cls || '') + '"><span data-lbl>' + label + '</span><span class="tau-spin" aria-hidden="true"></span></button>';
  }
  function alertHtml(type, msg) {
    return '<div class="tau-alert ' + type + '">' + svg(type === 'ok' ? 'check' : 'alert') + '<div>' + msg + '</div></div>';
  }
  function say(root, type, msg) {
    var slot = $('[data-slot]', root);
    if (slot) { slot.innerHTML = msg ? alertHtml(type, msg) : ''; }
  }
  function art(kind) {
    var copy = kind === 'signup'
      ? { h: 'Start your journey with TTT Global Services', li: ['Chinese language courses, from beginner to HSK', 'Trusted China&ndash;Pakistan import &amp; export support', 'Study tours, visas and travel planning'] }
      : { h: 'Welcome back to TTT Global Services', li: ['Manage your account details securely', 'Quick access to our courses and services', 'Your information stays private and protected'] };
    return '<aside class="tau-art"><a class="tau-back" href="/" aria-label="Back to the home page">' + svg('back') + '</a>' +
      '<img class="tau-art-img" src="' + ART + '" alt="" width="560" height="480" decoding="async">' +
      '<div class="tau-art-copy"><h2>' + copy.h + '</h2><ul>' + copy.li.map(function (t) { return '<li>' + svg('check') + '<span>' + t + '</span></li>'; }).join('') + '</ul></div></aside>';
  }

  /* ------------------------------------------------------------ form behaviour */
  function setBusy(form, on, label) {
    var b = $('button[type=submit]', form);
    if (!b) { return; }
    b.disabled = !!on;
    b.classList.toggle('is-busy', !!on);
    var l = $('[data-lbl]', b);
    if (l) {
      if (on && label) { l.setAttribute('data-orig', l.textContent); l.textContent = label; }
      else if (!on && l.getAttribute('data-orig')) { l.textContent = l.getAttribute('data-orig'); l.removeAttribute('data-orig'); }
    }
  }
  function clearErr(f) {
    f.classList.remove('has-err');
    var e = $('.tau-err', f); if (e) { e.textContent = ''; }
    var i = $('.tau-input', f); if (i) { i.removeAttribute('aria-invalid'); }
  }
  function showErr(form, name, msg) {
    var f = $('[data-f="' + name + '"]', form);
    if (!f || !msg) { return false; }
    f.classList.add('has-err');
    $('.tau-err', f).textContent = msg;
    var i = $('.tau-input', f) || $('input', f); if (i) { i.setAttribute('aria-invalid', 'true'); }
    return true;
  }
  function showErrors(form, errors) {
    var first = null;
    Object.keys(errors || {}).forEach(function (k) {
      if (showErr(form, k, errors[k]) && !first) { first = k; }
    });
    if (first) { var i = $('[data-f="' + first + '"] input', form); if (i) { i.focus(); } }
    return !!first;
  }
  function wire(form) {
    $$('[data-eye]', form).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var inp = $('input', btn.parentNode);
        var show = inp.type === 'password';
        inp.type = show ? 'text' : 'password';
        btn.innerHTML = svg(show ? 'eyeOff' : 'eye');
        btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        btn.setAttribute('aria-pressed', show ? 'true' : 'false');
        inp.focus();
      });
    });
    $$('.tau-f', form).forEach(function (f) {
      $$('input', f).forEach(function (i) { i.addEventListener('input', function () { clearErr(f); }); i.addEventListener('change', function () { clearErr(f); }); });
    });
    $$('[data-meter]', form).forEach(function (m) {
      var f = m.parentNode, inp = $('.tau-input', f), txt = $('[data-mtxt]', f), rules = $$('[data-r]', f);
      function upd() {
        var pw = inp.value, s = pwScore(pw), r = pwRules(pw);
        m.setAttribute('data-s', s);
        txt.textContent = s ? 'Password strength: ' + SCORE_TXT[s] : '\u00a0';
        rules.forEach(function (li) { li.classList.toggle('ok', !!r[li.getAttribute('data-r')]); });
      }
      inp.addEventListener('input', upd); upd();
    });
    var em = $('input[name=email]', form);
    if (em && form.hasAttribute('data-check-email')) {
      em.addEventListener('blur', function () { if (em.value.trim()) { showErr(form, 'email', emailError(em.value)); } });
    }
  }
  function state(panel, o) {
    panel.innerHTML = '<div class="tau-state"><div class="tau-ico ' + (o.icon === 'mail' ? 'mail' : '') + '">' + svg(o.icon === 'mail' ? 'mail' : 'check') + '</div>' +
      '<h2 class="tau-title" style="font-size:26px">' + o.title + '</h2><p>' + o.text + '</p><div class="tau-actions">' + (o.actions || '') + '</div></div>';
  }

  /* ------------------------------------------------------------ views */
  var views = {};

  views.signup = function (el, me) {
    if (me.authenticated) { location.replace(nextUrl()); return; }
    var q = location.search;
    el.innerHTML = '<div class="tau-card">' + art('signup') +
      '<div class="tau-panel"><div data-panel>' +
      '<div class="tau-head"><h2 class="tau-title">Create an account</h2><p class="tau-sub">Already have an account? <a class="tau-link" href="/signin/' + esc(q) + '">Sign in</a></p></div>' +
      '<div data-slot aria-live="assertive"></div>' +
      '<form novalidate data-check-email>' +
      '<div class="tau-row">' + field({ pfx: 'su', name: 'firstName', label: 'First name', auto: 'given-name', ph: 'Ali' }) + field({ pfx: 'su', name: 'lastName', label: 'Last name', auto: 'family-name', ph: 'Khan' }) + '</div>' +
      field({ pfx: 'su', name: 'email', label: 'Email address', type: 'email', auto: 'email', ph: 'you@example.com', extra: 'inputmode="email" autocapitalize="none" spellcheck="false"' }) +
      field({ pfx: 'su', name: 'password', label: 'Password', type: 'password', auto: 'new-password', ph: 'Create a password', pw: true, meter: true, extra: 'maxlength="72"' }) +
      '<div class="tau-f" data-f="agreeToTerms"><div class="tau-check"><input type="checkbox" id="tau-su-terms" name="agreeToTerms" value="1" aria-describedby="tau-su-terms-err"><label for="tau-su-terms">I agree to the <a class="tau-link" href="/privacy-policy/" target="_blank" rel="noopener">Privacy Policy</a> and to receive account emails from TTT Global Services.</label></div><p class="tau-err" id="tau-su-terms-err" role="alert"></p></div>' +
      '<div style="position:absolute;left:-9999px;top:auto;width:1px;height:1px;overflow:hidden" aria-hidden="true"><label>Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label></div>' +
      button('Create account') + '</form></div></div></div>';
    var panel = $('[data-panel]', el), form = $('form', el);
    wire(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      say(el, '', '');
      $$('.tau-f', form).forEach(clearErr);
      var d = {};
      ['firstName', 'lastName', 'email', 'password', 'website'].forEach(function (k) { d[k] = form.elements[k].value; });
      d.email = d.email.trim();
      d.agreeToTerms = form.elements.agreeToTerms.checked ? '1' : '';
      var errs = {};
      var m;
      if ((m = nameError(d.firstName, 'First name'))) { errs.firstName = m; }
      if ((m = nameError(d.lastName, 'Last name'))) { errs.lastName = m; }
      if ((m = emailError(d.email))) { errs.email = m; }
      if ((m = pwError(d.password))) { errs.password = m; }
      if (!d.agreeToTerms) { errs.agreeToTerms = 'Please accept the Privacy Policy to continue.'; }
      if (showErrors(form, errs)) { return; }
      setBusy(form, true, 'Creating account\u2026');
      post('signup', d).then(function (j) {
        setBusy(form, false);
        if (j.ok) {
          var first = j.user ? j.user.firstName : d.firstName;
          var mailTxt = j.mailed
            ? 'We have sent a verification link to <strong>' + esc(d.email) + '</strong>. Please open it to confirm your email address.'
            : 'Your account is ready. We could not send the verification email right now; you can resend it from your account page.';
          if (j.needsVerification) {
            state(panel, { icon: 'mail', title: 'Check your email', text: mailTxt + ' You can sign in once your email is verified.', actions: '<a class="tau-btn" href="/signin/">Go to sign in</a>' });
            return;
          }
          state(panel, { icon: 'check', title: 'Welcome, ' + esc(first) + '!', text: 'Your account has been created. ' + mailTxt, actions: '<a class="tau-btn" href="' + esc(nextUrl()) + '">Go to my account ' + svg('arrow').replace('<svg ', '<svg width="18" height="18" ') + '</a>' });
          setTimeout(function () { location.href = nextUrl(); }, 4500);
          return;
        }
        if (j.errors && showErrors(form, j.errors)) { say(el, 'err', esc(j.message || 'Please correct the highlighted fields.')); return; }
        say(el, 'err', esc(j.message || 'Something went wrong. Please try again.'));
      });
    });
  };

  views.signin = function (el, me) {
    if (me.authenticated) { location.replace(nextUrl()); return; }
    var q = location.search, v = params().get('verify'), note = '';
    if (v === 'ok') { note = alertHtml('ok', 'Your email address has been verified. Please sign in.'); }
    else if (v === 'invalid') { note = alertHtml('warn', 'That verification link is invalid or has expired. Sign in and request a new one from your account page.'); }
    el.innerHTML = '<div class="tau-card">' + art('signin') +
      '<div class="tau-panel"><div data-panel>' +
      '<div class="tau-head"><h2 class="tau-title">Sign in</h2><p class="tau-sub">New to TTT Global Services? <a class="tau-link" href="/signup/' + esc(q) + '">Create an account</a></p></div>' +
      '<div data-slot aria-live="assertive">' + note + '</div>' +
      '<form novalidate>' +
      field({ pfx: 'si', name: 'email', label: 'Email address', type: 'email', auto: 'username', ph: 'you@example.com', extra: 'inputmode="email" autocapitalize="none" spellcheck="false"' }) +
      field({ pfx: 'si', name: 'password', label: 'Password', type: 'password', auto: 'current-password', ph: 'Your password', pw: true, extra: 'maxlength="128"' }) +
      '<div class="tau-between"><div class="tau-check"><input type="checkbox" id="tau-si-remember" name="remember" value="1"><label for="tau-si-remember">Keep me signed in</label></div>' +
      '<a class="tau-link" href="/forgot-password/">Forgot password?</a></div>' +
      button('Sign in') + '</form></div></div></div>';
    var form = $('form', el);
    wire(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      say(el, '', '');
      $$('.tau-f', form).forEach(clearErr);
      var email = form.elements.email.value.trim(), pw = form.elements.password.value, errs = {};
      if (!email) { errs.email = 'Please enter your email address.'; } else if (emailError(email) === 'Please enter a valid email address.') { errs.email = 'Please enter a valid email address.'; }
      if (!pw) { errs.password = 'Please enter your password.'; }
      if (showErrors(form, errs)) { return; }
      setBusy(form, true, 'Signing in\u2026');
      post('signin', { email: email, password: pw, remember: form.elements.remember.checked ? '1' : '' }).then(function (j) {
        if (j.ok) { location.href = nextUrl(); return; }
        setBusy(form, false);
        if (j.errors) { showErrors(form, j.errors); }
        say(el, j.needsVerification ? 'warn' : 'err', esc(j.message || 'Could not sign you in. Please try again.'));
        if (j.status === 401) { form.elements.password.value = ''; form.elements.password.focus(); }
      });
    });
  };

  views.forgot = function (el, me) {
    el.innerHTML = '<div class="tau-card tau-narrow"><div class="tau-panel"><div data-panel>' +
      '<div class="tau-head"><h2 class="tau-title">Forgot your password?</h2><p class="tau-sub">Enter the email address of your account and we will send you a link to choose a new password.</p></div>' +
      '<div data-slot aria-live="assertive"></div>' +
      '<form novalidate>' + field({ pfx: 'fp', name: 'email', label: 'Email address', type: 'email', auto: 'email', ph: 'you@example.com', extra: 'inputmode="email" autocapitalize="none" spellcheck="false"' }) +
      button('Send reset link') + '</form>' +
      '<p class="tau-foot">Remembered it?<a class="tau-link" href="/signin/">Back to sign in</a></p></div></div></div>';
    var panel = $('[data-panel]', el), form = $('form', el);
    wire(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      say(el, '', ''); $$('.tau-f', form).forEach(clearErr);
      var email = form.elements.email.value.trim(), m = emailError(email);
      if (m && m.indexOf('Did you mean') !== 0) { showErrors(form, { email: m }); return; }
      setBusy(form, true, 'Sending\u2026');
      post('forgot', { email: email }).then(function (j) {
        setBusy(form, false);
        if (j.ok) { state(panel, { icon: 'mail', title: 'Check your email', text: esc(j.message) + ' Don\u2019t see it? Check your spam folder.', actions: '<a class="tau-btn tau-ghost" href="/signin/">Back to sign in</a>' }); return; }
        if (j.errors) { showErrors(form, j.errors); }
        say(el, 'err', esc(j.message || 'Something went wrong. Please try again.'));
      });
    });
  };

  views.reset = function (el, me) {
    var token = params().get('token') || '';
    if (token && history.replaceState) { history.replaceState(null, '', location.pathname); }   // keep the secret out of the address bar / history
    if (!/^[a-f0-9]{64}$/.test(token)) {
      el.innerHTML = '<div class="tau-card tau-narrow"><div class="tau-panel"><div data-panel></div></div></div>';
      state($('[data-panel]', el), { icon: 'mail', title: 'Link not valid', text: 'This password reset link is missing or incomplete. Please request a new one.', actions: '<a class="tau-btn" href="/forgot-password/">Request a new link</a>' });
      return;
    }
    el.innerHTML = '<div class="tau-card tau-narrow"><div class="tau-panel"><div data-panel>' +
      '<div class="tau-head"><h2 class="tau-title">Choose a new password</h2><p class="tau-sub">Pick a strong password that you do not use anywhere else.</p></div>' +
      '<div data-slot aria-live="assertive"></div>' +
      '<form novalidate>' + field({ pfx: 'rp', name: 'password', label: 'New password', type: 'password', auto: 'new-password', ph: 'New password', pw: true, meter: true, extra: 'maxlength="72"' }) +
      field({ pfx: 'rp', name: 'confirm', label: 'Confirm new password', type: 'password', auto: 'new-password', ph: 'Repeat the password', pw: true, extra: 'maxlength="72"' }) +
      button('Update password') + '</form></div></div></div>';
    var panel = $('[data-panel]', el), form = $('form', el);
    wire(form);
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      say(el, '', ''); $$('.tau-f', form).forEach(clearErr);
      var pw = form.elements.password.value, errs = {}, m;
      if ((m = pwError(pw))) { errs.password = m; }
      else if (pw !== form.elements.confirm.value) { errs.confirm = 'The two passwords do not match.'; }
      if (showErrors(form, errs)) { return; }
      setBusy(form, true, 'Updating\u2026');
      post('reset', { token: token, password: pw }).then(function (j) {
        setBusy(form, false);
        if (j.ok) { state(panel, { icon: 'check', title: 'Password updated', text: 'Your password has been changed. You can now sign in with your new password.', actions: '<a class="tau-btn" href="/signin/">Sign in</a>' }); return; }
        if (j.expired) { state(panel, { icon: 'mail', title: 'Link expired', text: esc(j.message), actions: '<a class="tau-btn" href="/forgot-password/">Request a new link</a>' }); return; }
        if (j.errors) { showErrors(form, j.errors); }
        say(el, 'err', esc(j.message || 'Something went wrong. Please try again.'));
      });
    });
  };

  function fmtDate(iso, withTime) {
    if (!iso) { return '\u2014'; }
    try { return new Date(iso).toLocaleString(undefined, withTime ? { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' } : { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch (e) { return iso; }
  }

  views.account = function (el, me) {
    if (!me.authenticated) { location.replace('/signin/?next=' + encodeURIComponent('/account/')); return; }
    var user = me.user;
    function render() {
      var initials = ((user.firstName || '?').charAt(0) + (user.lastName || '').charAt(0)).toUpperCase();
      var v = params().get('verify'), note = '';
      if (v === 'ok') { note = alertHtml('ok', 'Thank you! Your email address is now verified.'); }
      else if (v === 'invalid') { note = alertHtml('err', 'That verification link is invalid or has expired. Use the button below to get a new one.'); }
      el.innerHTML = '<div class="tau-dash">' +
        '<div class="tau-box"><div class="tau-me"><div class="tau-avatar" aria-hidden="true">' + esc(initials) + '</div>' +
        '<div class="tau-me-info"><h2>' + esc(user.firstName + ' ' + user.lastName) + '</h2><p class="em">' + esc(user.email) + '</p>' +
        '<span class="tau-badge ' + (user.verified ? 'ok' : 'warn') + '">' + svg(user.verified ? 'shield' : 'alert') + (user.verified ? 'Email verified' : 'Email not verified') + '</span></div>' +
        '<div class="tau-top-actions"><button type="button" class="tau-btn tau-sm tau-ghost" data-signout>' + svg('logout').replace('<svg ', '<svg width="18" height="18" ') + '<span data-lbl>Sign out</span><span class="tau-spin"></span></button></div></div>' +
        '<div data-slot aria-live="polite" style="margin-top:20px">' + note + '</div>' +
        (user.verified ? '' : '<div class="tau-alert warn" style="margin-top:20px">' + svg('mail') + '<div>Please verify your email address. We sent a link to <strong>' + esc(user.email) + '</strong> when you signed up. <button type="button" class="tau-link" data-resend>Resend the email</button></div></div>') +
        '<dl class="tau-meta"><div><dt>Member since</dt><dd>' + esc(fmtDate(user.createdAt)) + '</dd></div><div><dt>Last sign-in</dt><dd>' + esc(fmtDate(user.lastLogin, true)) + '</dd></div></dl></div>' +
        '<div class="tau-grid2">' +
        '<div class="tau-box"><h2>Profile</h2><p class="tau-hint">Update the name we use on your account.</p><div data-slot-profile aria-live="polite"></div>' +
        '<form novalidate data-form="profile"><div class="tau-row">' +
        field({ pfx: 'ac', name: 'firstName', label: 'First name', auto: 'given-name' }) + field({ pfx: 'ac', name: 'lastName', label: 'Last name', auto: 'family-name' }) + '</div>' +
        '<div class="tau-f"><label for="tau-ac-email">Email address</label><input class="tau-input" id="tau-ac-email" type="email" value="' + esc(user.email) + '" disabled style="background:#f9fafb;color:#6b7280"></div>' +
        button('Save changes', 'tau-sm') + '</form></div>' +
        '<div class="tau-box"><h2>Change password</h2><p class="tau-hint">Changing your password signs you out on all other devices.</p><div data-slot-password aria-live="polite"></div>' +
        '<form novalidate data-form="password">' +
        field({ pfx: 'ac', name: 'currentPassword', label: 'Current password', type: 'password', auto: 'current-password', pw: true }) +
        field({ pfx: 'ac', name: 'newPassword', label: 'New password', type: 'password', auto: 'new-password', pw: true, meter: true, extra: 'maxlength="72"' }) +
        button('Update password', 'tau-sm') + '</form></div></div>' +
        '<div class="tau-grid2">' +
        '<div class="tau-box"><h2>Explore our services</h2><p class="tau-hint">Jump straight to what you need.</p><div class="tau-links">' +
        '<a href="/training/#registration"><span>Register for a Chinese course</span>' + svg('arrow') + '</a>' +
        '<a href="/trading/"><span>Import &amp; export trading support</span>' + svg('arrow') + '</a>' +
        '<a href="/traveling/"><span>China&ndash;Pakistan travel services</span>' + svg('arrow') + '</a>' +
        '<a href="/contact/"><span>Contact our team</span>' + svg('arrow') + '</a></div></div>' +
        '<div class="tau-box tau-danger-zone"><h2>Delete account</h2><p class="tau-hint">Permanently removes your account and personal details from our website. This cannot be undone.</p>' +
        '<button type="button" class="tau-btn tau-sm tau-danger" data-delete style="width:auto">Delete my account</button></div></div></div>';

      var pf = $('[data-form=profile]', el), pwf = $('[data-form=password]', el);
      pf.elements.firstName.value = user.firstName; pf.elements.lastName.value = user.lastName;
      wire(pf); wire(pwf);
      if (v && history.replaceState) { history.replaceState(null, '', location.pathname); }

      $('[data-signout]', el).addEventListener('click', function () {
        var b = this; b.disabled = true; b.classList.add('is-busy');
        post('signout', {}).then(function () { location.href = '/signin/'; });
      });
      var rs = $('[data-resend]', el);
      if (rs) { rs.addEventListener('click', function () {
        rs.disabled = true;
        post('resend-verification', {}).then(function (j) { rs.disabled = false; say(el, j.ok ? 'ok' : 'err', esc(j.message || 'Please try again later.')); });
      }); }
      pf.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var s = $('[data-slot-profile]', el); s.innerHTML = ''; $$('.tau-f', pf).forEach(clearErr);
        var errs = {}, a = nameError(pf.elements.firstName.value, 'First name'), b = nameError(pf.elements.lastName.value, 'Last name');
        if (a) { errs.firstName = a; } if (b) { errs.lastName = b; }
        if (showErrors(pf, errs)) { return; }
        setBusy(pf, true, 'Saving\u2026');
        post('profile', { firstName: pf.elements.firstName.value, lastName: pf.elements.lastName.value }).then(function (j) {
          setBusy(pf, false);
          if (j.ok) { user = j.user; var msg = j.message; render(); $('[data-slot-profile]', el).innerHTML = alertHtml('ok', esc(msg)); return; }
          if (j.errors) { showErrors(pf, j.errors); }
          s.innerHTML = alertHtml('err', esc(j.message || 'Could not save. Please try again.'));
          if (j.signedOut) { location.replace('/signin/?next=/account/'); }
        });
      });
      pwf.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var s = $('[data-slot-password]', el); s.innerHTML = ''; $$('.tau-f', pwf).forEach(clearErr);
        var errs = {}, cur = pwf.elements.currentPassword.value, nw = pwf.elements.newPassword.value, m;
        if (!cur) { errs.currentPassword = 'Please enter your current password.'; }
        if ((m = pwError(nw))) { errs.newPassword = m; }
        if (showErrors(pwf, errs)) { return; }
        setBusy(pwf, true, 'Updating\u2026');
        post('password', { currentPassword: cur, newPassword: nw }).then(function (j) {
          setBusy(pwf, false);
          if (j.ok) { pwf.reset(); wire(pwf); $$('[data-meter]', pwf).forEach(function (x) { x.setAttribute('data-s', 0); }); s.innerHTML = alertHtml('ok', esc(j.message)); return; }
          if (j.errors) { showErrors(pwf, j.errors); }
          s.innerHTML = alertHtml('err', esc(j.message || 'Could not update the password.'));
          if (j.signedOut) { location.replace('/signin/?next=/account/'); }
        });
      });
      $('[data-delete]', el).addEventListener('click', openDelete);
    }

    function openDelete() {
      var m = document.createElement('div');
      m.className = 'tau-modal';
      m.innerHTML = '<div class="tau-modal-box" role="dialog" aria-modal="true" aria-labelledby="tau-del-t"><h2 id="tau-del-t">Delete your account?</h2>' +
        '<p>This permanently deletes your account. Enter your password to confirm.</p><div data-slot aria-live="assertive"></div>' +
        '<form novalidate>' + field({ pfx: 'dl', name: 'password', label: 'Password', type: 'password', auto: 'current-password', pw: true }) +
        '<div class="tau-modal-actions"><button type="button" class="tau-btn tau-sm tau-ghost" data-cancel style="width:100%">Cancel</button>' + button('Delete', 'tau-sm tau-danger').replace('class="tau-btn', 'style="width:100%" class="tau-btn') + '</div></form></div>';
      var wrap = document.createElement('div'); wrap.className = 'tau'; wrap.appendChild(m); document.body.appendChild(wrap);
      var form = $('form', m); wire(form);
      var prevFocus = document.activeElement;
      form.elements.password.focus();
      function close() { document.removeEventListener('keydown', onKey); if (wrap.parentNode) { wrap.parentNode.removeChild(wrap); } if (prevFocus && prevFocus.focus) { prevFocus.focus(); } }
      function onKey(e) { if (e.key === 'Escape') { close(); } }
      document.addEventListener('keydown', onKey);
      m.addEventListener('click', function (e) { if (e.target === m) { close(); } });
      $('[data-cancel]', m).addEventListener('click', close);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        $$('.tau-f', form).forEach(clearErr); say(m, '', '');
        if (!form.elements.password.value) { showErrors(form, { password: 'Please enter your password.' }); return; }
        setBusy(form, true, 'Deleting\u2026');
        post('delete', { password: form.elements.password.value }).then(function (j) {
          if (j.ok) { location.href = '/'; return; }
          setBusy(form, false);
          if (j.errors) { showErrors(form, j.errors); }
          else { say(m, 'err', esc(j.message || 'Could not delete the account.')); }
        });
      });
    }
    render();
  };

  /* ------------------------------------------------------------ mounting (also after client-side navigation) */
  function mount(el) {
    if (el.getAttribute('data-mounted')) { return; }
    el.setAttribute('data-mounted', '1');
    var mode = el.getAttribute('data-ttt-auth');
    ensureCss().then(function () { return getMe(true); }).then(function (me) {
      el.className = 'tau';
      if (!views[mode]) { return; }
      views[mode](el, me || {});
    }).catch(function () {
      el.className = 'tau';
      el.innerHTML = '<p style="text-align:center;padding:40px 0;color:#991b1b">Sorry, this page could not be loaded. Please refresh and try again.</p>';
    });
  }
  function scan() { $$('[data-ttt-auth]:not([data-mounted])').forEach(mount); }
  if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', scan); } else { scan(); }
  var t = null;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(scan, 60); }).observe(document.documentElement, { childList: true, subtree: true });
})();
