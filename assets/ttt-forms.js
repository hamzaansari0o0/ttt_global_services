/*!
 * TTT Global Services - schema-driven website forms.
 * Renders any <div data-ttt-form="FORM_ID"> from /api/form-schema.php and submits to /api/submit.php.
 * Works with the Next.js static export: waits for React hydration and re-mounts after client-side navigation.
 */
(function () {
  'use strict';
  if (window.__tttForms) { window.__tttForms.scan(); return; }

  var API = '/api/';
  var INPUT = 'w-full px-4 py-2.5 rounded-lg border text-sm bg-light focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-colors border-gray-200';
  var LABEL = 'block text-sm font-medium text-dark mb-1.5';
  var BUTTON = 'inline-flex items-center justify-center gap-2 px-8 py-3 bg-primary text-white font-medium rounded-lg hover:bg-primary-dark transition-all duration-200 hover:scale-[1.03] disabled:opacity-60 disabled:cursor-not-allowed';
  var IMG_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
  var EXT_LABEL = { pdf: 'PDF', jpg: 'JPG', jpeg: 'JPG', png: 'PNG', webp: 'WEBP', doc: 'DOC', docx: 'DOCX' };
  var AUTOCOMPLETE = { full_name: 'name', email: 'email', phone: 'tel', whatsapp: 'tel', address: 'street-address', dob: 'bday' };
  var schemaCache = {};
  var uid = 0;

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else n.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function fmtSize(b) { return b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }

  /* ---------- mounting ---------- */
  function isHydrated(node) {
    for (var k in node) { if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0) return true; }
    return false;
  }

  // never touch the DOM before React has hydrated it (would cause a hydration mismatch)
  function whenHydrated(node, fn) {
    node.setAttribute('data-ttt-state', 'waiting');
    var started = Date.now();
    (function wait() {
      if (!document.contains(node)) return;
      if (isHydrated(node) || Date.now() - started > 8000) fn(node);
      else setTimeout(wait, 60);
    })();
  }

  function scan() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-ttt-form]:not([data-ttt-state])'), function (n) { whenHydrated(n, mount); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-ttt-fab]:not([data-ttt-state])'), function (n) { whenHydrated(n, initFab); });
    syncGlobalFab();
  }

  /* ---------- floating "Register Now" button ---------- */
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function formTarget(sectionId) {
    var s = document.getElementById(sectionId);
    return s ? (s.querySelector('.tff-card') || s) : null;
  }

  function scrollToForm(sectionId, smooth) {
    var t = formTarget(sectionId);
    if (!t) return false;
    var y = t.getBoundingClientRect().top + window.pageYOffset - 96;     // clear the sticky site header
    window.scrollTo({ top: Math.max(0, y), behavior: smooth && !reduceMotion ? 'smooth' : 'auto' });
    return t;
  }

  /**
   * Opened from a shared link (/training/#registration): bring the form into view.
   * The site scrolls to the top once while it starts up, so re-check a few times,
   * and stop immediately if the visitor starts scrolling on their own.
   */
  function landOnForm(sectionId) {
    var userMoved = false;
    var stop = function () { userMoved = true; };
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, stop, { once: true, passive: true }); });
    var tries = 0;
    (function check() {
      if (userMoved) return;
      var t = formTarget(sectionId);
      if (!t) return;
      var top = t.getBoundingClientRect().top;
      if (top < 60 || top > 140) {
        // Jump without animation (the site sets smooth scrolling in CSS).
        var html = document.documentElement, prev = html.style.scrollBehavior;
        html.style.scrollBehavior = 'auto';
        window.scrollTo(0, Math.max(0, top + window.pageYOffset - 96));
        html.style.scrollBehavior = prev;
      }
      if (++tries < 6) setTimeout(check, 400);
    })();
  }

  function initFab(fab) {
    fab.setAttribute('data-ttt-state', 'ready');
    var sectionId = fab.getAttribute('data-ttt-fab');
    fab.addEventListener('click', function (e) {
      var t = scrollToForm(sectionId, true);
      if (!t) return;                                   // no form on this page: let the link work normally
      e.preventDefault();
      setTimeout(function () {                          // move keyboard focus to the form without opening the mobile keyboard
        t.setAttribute('tabindex', '-1');
        try { t.focus({ preventScroll: true }); } catch (x) { /* old browsers */ }
      }, reduceMotion ? 0 : 650);
    });
    // hide the button while the form itself is on screen
    var t = formTarget(sectionId);
    if (t && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        if (!document.contains(fab)) { io.disconnect(); return; }
        if (entries[0].isIntersecting) fab.setAttribute('data-hidden', '');
        else fab.removeAttribute('data-hidden');
      }, { threshold: 0.12 });
      io.observe(t);
    }
  }

  /* ---------- the same button on every other page: links to /training/#registration ---------- */
  var REG_URL = '/training/#registration';
  var NO_GLOBAL_FAB = /^\/(training|trading|traveling|contact|admin|admin-certifications|signup|signin|forgot-password|reset-password|account)(\/|$)/;  // training has its own button; trading/traveling get their own forms; contact already has a form
  var FAB_CSS = ".tff-fab{position:fixed;left:50%;bottom:22px;z-index:45;display:inline-flex;align-items:center;gap:10px;padding:10px 22px 10px 10px;border-radius:999px;color:#fff;font-size:15px;font-weight:700;letter-spacing:.01em;line-height:1;white-space:nowrap;text-decoration:none;background:linear-gradient(135deg,#e1000a,#c8102e);box-shadow:0 18px 36px -14px rgba(200,16,46,.8),0 6px 14px -6px rgba(17,24,39,.35),inset 0 0 0 1px rgba(255,255,255,.18);transform:translateX(-50%);transition:opacity .3s ease,transform .3s ease,visibility .3s,box-shadow .25s ease}.tff-fab:hover{transform:translateX(-50%) translateY(-2px);box-shadow:0 22px 40px -14px rgba(200,16,46,.9),0 8px 16px -6px rgba(17,24,39,.35),inset 0 0 0 1px rgba(255,255,255,.22)}.tff-fab:focus-visible{outline:3px solid #d4af37;outline-offset:3px}.tff-fab[data-hidden]{opacity:0;visibility:hidden;pointer-events:none;transform:translateX(-50%) translateY(24px)}.tff-fab-ico{position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;flex:0 0 34px;border-radius:50%;background:rgba(255,255,255,.2)}.tff-fab-ico::after{content:\"\";position:absolute;top:0;right:0;bottom:0;left:0;border-radius:50%;animation:tff-pulse 2.4s ease-out infinite}.tff-fab svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}.tff-fab-arrow{display:inline-block;margin-left:2px;transition:transform .25s ease}.tff-fab:hover .tff-fab-arrow{transform:translateY(2px)}.tff-fab,.tff-fab *{overflow:visible}@keyframes tff-pulse{0%{box-shadow:0 0 0 0 rgba(255,255,255,.55)}75%,100%{box-shadow:0 0 0 12px rgba(255,255,255,0)}}@media (max-width:639px){.tff-fab{left:calc(50% - 32px);bottom:17px;height:46px;gap:8px;font-size:14px;padding:0 16px 0 7px}.tff-fab-ico{width:32px;height:32px;flex-basis:32px}.tff-fab svg{width:15px;height:15px}body>a.fixed[href*=\"wa.me\"]{width:48px;height:48px;padding:0;border-radius:50%;right:16px;bottom:16px}body>a.fixed[href*=\"wa.me\"] svg{width:24px;height:24px}}@media (prefers-reduced-motion:reduce){.tff-fab,.tff-fab-ico::after{animation:none;transition:none}}.tff-fab-global:hover .tff-fab-arrow{transform:translateX(2px)}";
  var bodyReady = false, bodyWaiting = false;

  function syncGlobalFab() {
    if (!bodyReady) {                                   // change nothing until React has hydrated the page
      if (!bodyWaiting) { bodyWaiting = true; whenHydrated(document.body, function () { bodyReady = true; syncGlobalFab(); }); }
      return;
    }
    // styles go on every page (they also keep the WhatsApp button round on mobile)
    if (!document.getElementById('tff-fab-css')) {
      document.head.appendChild(el('style', { id: 'tff-fab-css', text: FAB_CSS }));
    }
    var existing = document.getElementById('tff-global-fab');
    var want = !NO_GLOBAL_FAB.test(window.location.pathname) && !document.querySelector('[data-ttt-fab]');
    if (!want) { if (existing) existing.parentNode.removeChild(existing); return; }
    if (existing) return;
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    ['M12 20h9', 'M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z'].forEach(function (d) {
      var path = document.createElementNS(ns, 'path'); path.setAttribute('d', d); svg.appendChild(path);
    });
    document.body.appendChild(el('a', { id: 'tff-global-fab', class: 'tff-fab tff-fab-global', href: REG_URL,
      'aria-label': 'Register now for Chinese training' }, [
      el('span', { class: 'tff-fab-ico', 'aria-hidden': 'true' }, [svg]),
      'Register Now',
      el('span', { class: 'tff-fab-arrow', 'aria-hidden': 'true', text: '→' })
    ]));
  }

  function mount(node) {
    var id = node.getAttribute('data-ttt-form');
    node.setAttribute('data-ttt-state', 'loading');
    var p = schemaCache[id] || (schemaCache[id] = fetch(API + 'form-schema.php?form=' + encodeURIComponent(id), { headers: { Accept: 'application/json' } })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.message); return j.form; }));
    p.then(function (schema) {
      render(node, schema);
      node.setAttribute('data-ttt-state', 'ready');
      // shared link like /training/#registration: land exactly on the form once it has rendered
      var sec = node.closest('section');
      if (sec && sec.id && window.location.hash === '#' + sec.id && (window.performance ? performance.now() : 0) < 8000) {
        landOnForm(sec.id);
      }
    })
     .catch(function () {
       delete schemaCache[id];
       node.setAttribute('data-ttt-state', 'error');
       node.innerHTML = '';
       node.appendChild(el('div', { class: 'tff-alert tff-alert-err', role: 'alert' }, [
         'The form could not be loaded right now. Please refresh the page or contact us on WhatsApp: ',
         el('a', { href: 'https://wa.me/923232727100', target: '_blank', rel: 'noopener noreferrer', text: '+92 323 2727100' })
       ]));
     });
  }

  /* ---------- rendering ---------- */
  function render(node, schema) {
    var form = el('form', { class: 'tff-form', novalidate: true, 'data-form-id': schema.id });
    var grid = el('div', { class: 'tff-grid' });
    form.appendChild(grid);

    schema.fields.forEach(function (f) {
      var fid = 'tff-' + schema.id + '-' + f.name + '-' + (++uid);
      if (f.section) grid.appendChild(el('div', { class: 'tff-sec' }, [el('h4', { text: f.section })]));
      var wrap = el('div', { class: 'tff-field' + (f.width === 'half' ? ' tff-half' : ''), 'data-field': f.name });
      var req = f.required ? el('span', { class: 'tff-req', 'aria-hidden': 'true', text: ' *' }) : null;
      var errId = fid + '-err', helpId = fid + '-help';
      var described = (f.help ? helpId + ' ' : '') + errId;

      if (f.type === 'photo' || f.type === 'file') {
        wrap.appendChild(el('span', { class: LABEL, id: fid + '-lbl' }, [f.label, req, f.required ? null : el('span', { class: 'tff-opt-tag', text: ' (optional)' })]));
        wrap.appendChild(f.type === 'photo' ? photoInput(f, fid, described) : docInput(f, fid, described));
      } else if (f.type === 'radio' || f.type === 'checkbox') {
        wrap.appendChild(choiceInput(f, fid, described, req));
      } else {
        wrap.appendChild(el('label', { class: LABEL, for: fid }, [f.label, req, f.required ? null : el('span', { class: 'tff-opt-tag', text: ' (optional)' })]));
        var input;
        var common = { id: fid, name: f.name, class: INPUT, required: !!f.required, 'aria-describedby': described, placeholder: f.placeholder || null };
        if (f.type === 'textarea') {
          input = el('textarea', Object.assign(common, { rows: f.rows || 4, maxlength: f.max || 2000, class: INPUT + ' resize-none' }));
        } else if (f.type === 'select') {
          input = el('select', common, [el('option', { value: '', text: f.placeholder || 'Select an option' })]
            .concat((f.options || []).map(function (o) { return el('option', { value: o, text: o }); })));
        } else {
          var t = ['email', 'tel', 'number', 'date'].indexOf(f.type) !== -1 ? f.type : 'text';
          input = el('input', Object.assign(common, {
            type: t,
            maxlength: t === 'number' || t === 'date' ? null : (f.max || 150),
            min: t === 'number' ? f.min : (t === 'date' && f.past ? '1900-01-01' : null),
            max: t === 'number' ? f.max : (t === 'date' && f.past ? yesterday() : null),
            autocomplete: AUTOCOMPLETE[f.name] || null,
            inputmode: t === 'tel' ? 'tel' : (f.format === 'cnic' ? 'numeric' : null)
          }));
          if (f.format === 'cnic') input.addEventListener('input', function () { formatCnic(input); });
        }
        wrap.appendChild(input);
      }
      if (f.help && f.type !== 'photo' && f.type !== 'file') wrap.appendChild(el('p', { class: 'tff-help', id: helpId, text: f.help }));
      wrap.appendChild(el('p', { class: 'tff-error', id: errId, role: 'alert', 'aria-live': 'polite' }));
      grid.appendChild(wrap);
    });

    // honeypot (hidden from people and screen readers; bots fill it in)
    form.appendChild(el('div', { class: 'tff-hp', 'aria-hidden': 'true' }, [
      el('label', { text: 'Website' }, [el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })])
    ]));

    var status = el('div', { class: 'tff-status', role: 'status', 'aria-live': 'polite' });
    var btn = el('button', { type: 'submit', class: BUTTON + ' tff-submit' }, [el('span', { class: 'tff-spin', 'aria-hidden': 'true' }), el('span', { class: 'tff-btn-text', text: schema.submit_label || 'Submit' })]);
    form.appendChild(status);
    form.appendChild(el('div', { class: 'tff-actions' }, [btn, el('p', { class: 'tff-privacy', text: 'Your information is kept private and is only used by TTT Global Services to process your registration.' })]));

    form.addEventListener('submit', function (e) { e.preventDefault(); submit(form, schema, node); });
    form.addEventListener('input', function (e) { clearFor(form, e.target); });
    form.addEventListener('change', function (e) { clearFor(form, e.target); });

    node.innerHTML = '';
    node.appendChild(form);
  }

  function yesterday() { var d = new Date(Date.now() - 864e5); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  // 12345-1234567-1 while typing (digits only, dashes added automatically)
  function formatCnic(input) {
    var d = input.value.replace(/\D/g, '').slice(0, 13);
    var v = d.length > 12 ? d.slice(0, 5) + '-' + d.slice(5, 12) + '-' + d.slice(12) : d.length > 5 ? d.slice(0, 5) + '-' + d.slice(5) : d;
    if (v !== input.value) input.value = v;
  }

  /* radio group or checkbox group, optionally with an "Other" choice that reveals a text box */
  function choiceInput(f, fid, described, req) {
    var multi = f.type === 'checkbox';
    var fs = el('fieldset', { class: 'tff-choices', 'aria-describedby': described });
    fs.appendChild(el('legend', { class: LABEL }, [f.label, req]));
    var opts = (f.options || []).slice();
    if (f.other) opts.push('Other');
    var wide = opts.some(function (o) { return o.length > 24; });
    var short = !wide && opts.length > 3 && opts.every(function (o) { return o.length <= 12; });
    var grid = el('div', { class: 'tff-options' + (wide ? ' tff-options-wide' : short ? ' tff-options-short' : '') });
    opts.forEach(function (o) {
      grid.appendChild(el('label', { class: 'tff-opt' + (multi ? ' tff-opt-check' : '') }, [
        el('input', { type: multi ? 'checkbox' : 'radio', name: multi ? f.name + '[]' : f.name, value: o }),
        el('span', { class: 'tff-opt-mark', 'aria-hidden': 'true' }),
        el('span', { class: 'tff-opt-text', text: o })
      ]));
    });
    fs.appendChild(grid);
    if (f.other) {
      var otherId = fid + '-other';
      var other = el('input', { type: 'text', id: otherId, name: f.name + '_other', class: INPUT, maxlength: 100, placeholder: f.other_placeholder || 'Please specify', 'aria-label': f.label + ': please specify "Other"', disabled: true });
      var box = el('div', { class: 'tff-other', hidden: true }, [other]);
      fs.appendChild(box);
      fs.addEventListener('change', function () {
        var on = !!fs.querySelector('input[value="Other"]:checked');
        if (on === !box.hidden) return;
        box.hidden = !on; other.disabled = !on;
        if (on) setTimeout(function () { other.focus(); }, 30);
      });
      fs._reset = function () { box.hidden = true; other.disabled = true; other.value = ''; };
    }
    return fs;
  }

  /* any-document upload (B Form): PDF, image or Word file */
  function docInput(f, fid, described) {
    var maxMb = f.max_mb || 10;
    var exts = (f.extensions || ['pdf']).map(function (e) { return e.toLowerCase(); });
    var input = el('input', { type: 'file', id: fid, name: f.name, accept: f.accept || exts.map(function (e) { return '.' + e; }).join(','), class: 'tff-file', 'aria-describedby': described, 'aria-labelledby': fid + '-lbl' });
    var drop = el('label', { class: 'tff-drop tff-drop-doc', for: fid }, [
      el('span', { class: 'tff-drop-ico tff-ico-doc', 'aria-hidden': 'true' }),
      el('span', { class: 'tff-drop-title' }, [el('strong', { text: 'Click to upload' }), ' or drag and drop']),
      el('span', { class: 'tff-drop-help', id: fid + '-help', text: f.help || ('Up to ' + maxMb + ' MB') })
    ]);
    var badge = el('span', { class: 'tff-doc-badge', 'aria-hidden': 'true' });
    var img = el('img', { class: 'tff-preview-img', alt: 'Preview of your selected file', hidden: true });
    var name = el('strong', { class: 'tff-preview-name' });
    var meta = el('span', { class: 'tff-preview-meta' });
    var change = el('label', { class: 'tff-link', for: fid, text: 'Change file' });
    var remove = el('button', { type: 'button', class: 'tff-link tff-link-muted', text: 'Remove' });
    var preview = el('div', { class: 'tff-preview', hidden: true }, [badge, img, el('div', { class: 'tff-preview-info' }, [name, meta, el('div', { class: 'tff-preview-actions' }, [change, remove])])]);
    var box = el('div', { class: 'tff-photo tff-doc' }, [input, drop, preview]);
    var url = null;

    function show(file) {
      var err = checkDoc(file, exts, maxMb, f.label);
      var form = input.form;
      if (err) { input.value = ''; reset(); setError(form, f.name, err); return; }
      var ext = extOf(file.name);
      if (url) { URL.revokeObjectURL(url); url = null; }
      if (IMG_TYPES.indexOf(file.type) !== -1) { url = URL.createObjectURL(file); img.src = url; img.hidden = false; badge.hidden = true; }
      else { img.hidden = true; img.removeAttribute('src'); badge.hidden = false; badge.textContent = EXT_LABEL[ext] || ext.toUpperCase(); badge.setAttribute('data-ext', ext); }
      name.textContent = file.name; meta.textContent = fmtSize(file.size) + ' · ' + (EXT_LABEL[ext] || ext.toUpperCase());
      drop.hidden = true; preview.hidden = false;
      clearError(form, f.name);
    }
    function reset() { if (url) URL.revokeObjectURL(url); url = null; img.removeAttribute('src'); preview.hidden = true; drop.hidden = false; }

    input.addEventListener('change', function () { if (input.files && input.files[0]) show(input.files[0]); else reset(); });
    remove.addEventListener('click', function () { input.value = ''; reset(); input.focus(); });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('tff-drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('tff-drag'); }); });
    drop.addEventListener('drop', function (e) {
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      try { var dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; } catch (x) { /* very old browsers: use the picker */ }
      show(file);
    });
    box._reset = function () { input.value = ''; reset(); };
    return box;
  }

  function extOf(n) { var m = /\.([a-z0-9]+)$/i.exec(n || ''); return m ? m[1].toLowerCase() : ''; }
  function checkDoc(file, exts, maxMb, label) {
    if (!file) return null;
    if (exts.indexOf(extOf(file.name)) === -1) {
      var names = []; exts.forEach(function (e) { var l = EXT_LABEL[e] || e.toUpperCase(); if (names.indexOf(l) === -1) names.push(l); });
      return 'Please choose a ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names[names.length - 1] : names[0]) + ' file.';
    }
    if (file.size > maxMb * 1024 * 1024) return 'This file is ' + fmtSize(file.size) + '. The maximum size is ' + maxMb + ' MB.';
    if (!file.size) return 'This file is empty.';
    return null;
  }

  function photoInput(f, fid, described) {
    var maxMb = f.max_mb || 5;
    var input = el('input', { type: 'file', id: fid, name: f.name, accept: f.accept || IMG_TYPES.join(','), class: 'tff-file', required: !!f.required, 'aria-describedby': described, 'aria-labelledby': fid + '-lbl' });
    var drop = el('label', { class: 'tff-drop', for: fid }, [
      el('span', { class: 'tff-drop-ico', 'aria-hidden': 'true' }),
      el('span', { class: 'tff-drop-title' }, [el('strong', { text: 'Click to upload' }), ' or drag and drop']),
      el('span', { class: 'tff-drop-help', id: fid + '-help', text: f.help || ('JPG, PNG or WEBP, up to ' + maxMb + ' MB') })
    ]);
    var img = el('img', { class: 'tff-preview-img', alt: 'Preview of your selected photo' });
    var name = el('strong', { class: 'tff-preview-name' });
    var meta = el('span', { class: 'tff-preview-meta' });
    var change = el('label', { class: 'tff-link', for: fid, text: 'Change photo' });
    var remove = el('button', { type: 'button', class: 'tff-link tff-link-muted', text: 'Remove' });
    var preview = el('div', { class: 'tff-preview', hidden: true }, [img, el('div', { class: 'tff-preview-info' }, [name, meta, el('div', { class: 'tff-preview-actions' }, [change, remove])])]);
    var box = el('div', { class: 'tff-photo' }, [input, drop, preview]);
    var url = null;

    function show(file) {
      var err = checkImage(file, maxMb, f.label);
      var form = input.form;
      if (err) { input.value = ''; reset(); setError(form, f.name, err); return; }
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(file);
      img.src = url; name.textContent = file.name; meta.textContent = fmtSize(file.size) + ' · ' + file.type.replace('image/', '').toUpperCase();
      drop.hidden = true; preview.hidden = false;
      clearError(form, f.name);
    }
    function reset() { if (url) URL.revokeObjectURL(url); url = null; img.removeAttribute('src'); preview.hidden = true; drop.hidden = false; }

    input.addEventListener('change', function () { if (input.files && input.files[0]) show(input.files[0]); else reset(); });
    remove.addEventListener('click', function () { input.value = ''; reset(); input.focus(); });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('tff-drag'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('tff-drag'); }); });
    drop.addEventListener('drop', function (e) {
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      try { var dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; } catch (x) { /* very old browsers: use the picker */ }
      show(file);
    });
    box._reset = function () { input.value = ''; reset(); };
    return box;
  }

  function checkImage(file, maxMb, label) {
    if (!file) return null;
    if (IMG_TYPES.indexOf(file.type) === -1) return 'Please choose a JPG, PNG or WEBP image.';
    if (file.size > maxMb * 1024 * 1024) return 'This photo is ' + fmtSize(file.size) + '. The maximum size is ' + maxMb + ' MB.';
    return null;
  }

  /* ---------- validation + errors ---------- */
  function field(form, name) { return form.querySelector('[data-field="' + name + '"]'); }
  function clearFor(form, target) { var w = target && target.closest && target.closest('[data-field]'); if (w) clearError(form, w.getAttribute('data-field')); }
  function setError(form, name, msg) {
    var w = field(form, name); if (!w) return;
    w.classList.add('tff-invalid');
    var p = w.querySelector('.tff-error'); if (p) p.textContent = msg;
    Array.prototype.forEach.call(w.querySelectorAll('input,select,textarea'), function (i) { i.setAttribute('aria-invalid', 'true'); });
  }
  function clearError(form, name) {
    var w = field(form, name); if (!w || !w.classList.contains('tff-invalid')) return;
    w.classList.remove('tff-invalid');
    var p = w.querySelector('.tff-error'); if (p) p.textContent = '';
    Array.prototype.forEach.call(w.querySelectorAll('[aria-invalid]'), function (i) { i.removeAttribute('aria-invalid'); });
    if (!form.querySelector('.tff-invalid')) {                  // every error fixed: drop the summary message too
      var s = form.querySelector('.tff-status');
      if (s && s.getAttribute('data-kind') === 'validation') { s.className = 'tff-status'; s.textContent = ''; s.removeAttribute('data-kind'); }
    }
  }

  function validate(form, schema) {
    var errors = {};
    schema.fields.forEach(function (f) {
      var label = f.label || f.name;
      var inp, file, e;
      if (f.type === 'photo' || f.type === 'file') {
        inp = form.querySelector('input[name="' + f.name + '"]');
        file = inp && inp.files && inp.files[0];
        if (!file) { if (f.required) errors[f.name] = 'Please upload your ' + label.toLowerCase() + '.'; return; }
        e = f.type === 'photo' ? checkImage(file, f.max_mb || 5, label) : checkDoc(file, (f.extensions || ['pdf']).map(function (x) { return x.toLowerCase(); }), f.max_mb || 10, label);
        if (e) errors[f.name] = e;
        return;
      }
      var other = f.other ? form.elements[f.name + '_other'] : null;
      var otherMissing = function () { return other && !String(other.value).trim(); };
      if (f.type === 'checkbox') {
        var picked = form.querySelectorAll('input[name="' + f.name + '[]"]:checked');
        if (!picked.length) { if (f.required) errors[f.name] = 'Please select at least one option for ' + label + '.'; return; }
        if (form.querySelector('input[name="' + f.name + '[]"][value="Other"]:checked') && otherMissing()) errors[f.name] = 'Please specify your "Other" choice for ' + label + '.';
        return;
      }
      var v;
      if (f.type === 'radio') { var c = form.querySelector('input[name="' + f.name + '"]:checked'); v = c ? c.value : ''; }
      else { var i = form.elements[f.name]; v = i ? String(i.value).trim() : ''; }
      if (!v) { if (f.required) errors[f.name] = (f.type === 'radio' ? 'Please choose your ' + label.toLowerCase() + '.' : label + ' is required.'); return; }
      if (v === 'Other' && otherMissing()) errors[f.name] = 'Please specify your "Other" choice for ' + label + '.';
      if (f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) errors[f.name] = 'Please enter a valid email address.';
      if (f.type === 'tel') { var d = v.replace(/\D/g, ''); if (!/^\+?[0-9 ()\-]{7,20}$/.test(v) || d.length < 7 || d.length > 15) errors[f.name] = 'Please enter a valid phone number.'; }
      if (f.format === 'cnic' && (v.replace(/\D/g, '').length !== 13 || /[^0-9\- ]/.test(v))) errors[f.name] = 'Please enter a valid 13-digit CNIC, e.g. 12345-1234567-1.';
      if (f.type === 'date' && f.past && (v >= todayIso() || v < '1900-01-01')) errors[f.name] = 'Please enter a valid ' + label.toLowerCase() + ' (it must be in the past).';
    });
    return errors;
  }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }

  function showErrors(form, errors) {
    var first = null;
    Object.keys(errors).forEach(function (name) { setError(form, name, errors[name]); if (!first) first = field(form, name); });
    if (first) {
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var f = first.querySelector('input:not([type=hidden]),select,textarea');
      if (f) setTimeout(function () { try { f.focus({ preventScroll: true }); } catch (x) { f.focus(); } }, 250);
    }
  }

  /* ---------- submit ---------- */
  function submit(form, schema, node) {
    var status = form.querySelector('.tff-status');
    var btn = form.querySelector('.tff-submit');
    status.className = 'tff-status'; status.textContent = ''; status.removeAttribute('data-kind');
    schema.fields.forEach(function (f) { clearError(form, f.name); });

    var errors = validate(form, schema);
    if (Object.keys(errors).length) {
      showErrors(form, errors);
      status.className = 'tff-status tff-alert tff-alert-err'; status.textContent = 'Please correct the highlighted fields.';
      status.setAttribute('data-kind', 'validation');
      return;
    }

    btn.disabled = true; form.classList.add('tff-busy');
    btn.querySelector('.tff-btn-text').textContent = 'Submitting…';

    fetch(API + 'submit.php?form=' + encodeURIComponent(schema.id), { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } })
      .then(function (res) {
        return res.json().catch(function () {
          throw new Error(res.status === 413 ? 'The files are too large. Please choose smaller files.' : 'Unexpected server response. Please try again.');
        });
      })
      .then(function (j) {
        if (!j.ok) {
          if (j.errors) { showErrors(form, j.errors); status.setAttribute('data-kind', 'validation'); }
          throw new Error(j.message || 'Submission failed. Please try again.');
        }
        success(node, form, schema, j);
      })
      .catch(function (err) {
        status.className = 'tff-status tff-alert tff-alert-err';
        status.textContent = err && err.message && err.message !== 'Failed to fetch' ? err.message : 'Could not reach the server. Please check your internet connection and try again.';
      })
      .then(function () {
        btn.disabled = false; form.classList.remove('tff-busy');
        btn.querySelector('.tff-btn-text').textContent = schema.submit_label || 'Submit';
      });
  }

  function success(node, form, schema, j) {
    var again = el('button', { type: 'button', class: 'tff-link', text: 'Submit another registration' });
    var card = el('div', { class: 'tff-success', role: 'status', tabindex: '-1' }, [
      el('span', { class: 'tff-success-ico', 'aria-hidden': 'true' }),
      el('h3', { class: 'font-heading', text: 'Registration received' }),
      el('p', { text: j.message || schema.success }),
      j.id ? el('p', { class: 'tff-ref' }, ['Your reference ID: ', el('strong', { text: j.id })]) : null,
      again
    ]);
    again.addEventListener('click', function () {
      form.reset();
      Array.prototype.forEach.call(form.querySelectorAll('.tff-photo,.tff-choices'), function (b) { if (b._reset) b._reset(); });
      var s = form.querySelector('.tff-status'); s.className = 'tff-status'; s.textContent = '';
      node.replaceChild(form, card);
      var first = form.querySelector('input,select,textarea'); if (first) first.focus();
    });
    node.replaceChild(card, form);
    card.focus();
  }

  /* ---------- start ---------- */
  window.__tttForms = { scan: scan };
  var queued = false;
  new MutationObserver(function () {
    if (queued) return; queued = true;
    setTimeout(function () { queued = false; scan(); }, 50);
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
})();
