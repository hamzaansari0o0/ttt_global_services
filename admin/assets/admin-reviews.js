/* TTT Global Services - admin: Reviews tab (vanilla JS, no inline code: strict CSP) */
(function () {
  'use strict';
  var body = document.body;
  if (!body.classList.contains('dash-reviews')) return;

  var CSRF = body.getAttribute('data-csrf');
  var API = 'reviews-api.php';
  var $ = function (id) { return document.getElementById(id); };
  var state = { reviews: [], stats: null, services: {}, statuses: {}, tab: 'all', q: '', service: '', rating: '', openId: null };
  var lastFocus = null, confirmEl = null;
  var COLORS = ['#c8102e', '#d9480f', '#b7791f', '#2f855a', '#2b6cb0', '#6b46c1', '#b83280', '#0f766e'];

  /* ---------- helpers ---------- */
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  var NS = 'http://www.w3.org/2000/svg';
  var ICONS = {
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
    trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 5v6m4-6v6',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    eyeoff: 'M17.9 17.9A10.9 10.9 0 0 1 12 19c-6.4 0-10-7-10-7a18 18 0 0 1 5.1-5.9M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-2.2 3.2M1 1l22 22M14.1 14.1a3 3 0 1 1-4.2-4.2',
    check: 'M20 6 9 17l-5-5'
  };
  function icon(name) {
    var svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
    path.setAttribute('d', ICONS[name]); svg.appendChild(path); return svg;
  }
  function verifiedIcon() {
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    p.setAttribute('d', 'M12 1.8 14.5 4l3.3-.3.9 3.2 2.9 1.6-1 3.1 1 3.1-2.9 1.6-.9 3.2-3.3-.3L12 22.2 9.5 20l-3.3.3-.9-3.2-2.9-1.6 1-3.1-1-3.1 2.9-1.6.9-3.2L9.5 4 12 1.8Zm-1.2 13.6 5-5-1.2-1.2-3.8 3.8-1.6-1.6-1.2 1.2 2.8 2.8Z');
    s.appendChild(p);
    var w = el('span', { class: 'rv-ver', title: 'Verified e-mail address' }); w.appendChild(s); return w;
  }
  function stars(n) {
    return el('span', { class: 'rv-stars', role: 'img', 'aria-label': n + ' out of 5 stars' }, [
      el('span', { class: 'on', text: new Array(n + 1).join('★') }), el('span', { class: 'off', text: new Array(6 - n).join('★') })]);
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return { date: iso || '', time: '' };
    return { date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }), time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) };
  }
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }
  function colorOf(name) {
    var h = 0, s = String(name || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function avatar(r, big) {
    var cls = 'rv-av' + (big ? ' rv-av-lg' : '');
    if (r.photo) return el('img', { class: cls, src: big && r.photoLarge ? r.photoLarge : r.photo, alt: '', loading: 'lazy' });
    var a = el('span', { class: cls, text: initials(r.name), 'aria-hidden': 'true' });
    a.style.background = colorOf(r.name);
    return a;
  }
  function toast(msg, kind) {
    var t = $('toast');
    if (!t) { t = el('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }); body.appendChild(t); }
    t.textContent = msg; t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.className = 'toast'; }, 3200);
  }
  function api(url, opts) {
    return fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json' } }, opts || {}))
      .then(function (res) {
        if (res.status === 401) { window.location.reload(); throw new Error('Session expired'); }
        return res.json().catch(function () { throw new Error('Server error (' + res.status + '). Please try again.'); })
          .then(function (j) { if (!j.ok) { var er = new Error(j.message || 'Request failed'); er.errors = j.errors; throw er; } return j; });
      });
  }
  function post(action, data) {
    var fd = new FormData();
    Object.keys(data).forEach(function (k) { if (data[k] !== null && data[k] !== undefined) fd.append(k, data[k]); });
    return api(API + '?action=' + action, { method: 'POST', body: fd, headers: { 'Accept': 'application/json', 'X-CSRF-Token': CSRF } });
  }
  function find(id) { return state.reviews.filter(function (r) { return r.id === id; })[0] || null; }
  function statusBadge(s) { return el('span', { class: 'badge rv-st-' + s, text: state.statuses[s] || s }); }

  /* ---------- data ---------- */
  function load() {
    var tb = $('rvBody'); tb.innerHTML = '';
    tb.appendChild(el('tr', null, [el('td', { class: 'empty', colspan: '6', text: 'Loading reviews…' })]));
    return api(API + '?action=list').then(function (j) {
      state.reviews = j.reviews; state.stats = j.stats; state.services = j.services; state.statuses = j.statuses;
      buildFilters(); render(); stats();
      if (state.openId && find(state.openId)) openDrawer(state.openId, true);
    }).catch(function (e) {
      tb.innerHTML = '';
      tb.appendChild(el('tr', null, [el('td', { class: 'empty', colspan: '6', text: 'Could not load reviews: ' + e.message })]));
    });
  }
  function stats() {
    var s = state.stats;
    $('rvStatTotal').textContent = s.total; $('rvStatPublished').textContent = s.published;
    $('rvStatPending').textContent = s.pending; $('rvStatHidden').textContent = s.hidden;
    $('rvStatAvg').textContent = s.published ? s.average.toFixed(1) + ' ★' : '–';
    buildTabs();
  }
  function buildFilters() {
    var sel = $('rvService');
    if (sel.options.length > 1) return;
    Object.keys(state.services).forEach(function (k) { sel.appendChild(el('option', { value: k, text: state.services[k] })); });
  }
  function buildTabs() {
    var box = $('rvTabs'); box.innerHTML = '';
    var s = state.stats;
    [['all', 'All', s.total], ['published', 'Published', s.published], ['pending', 'Pending', s.pending], ['hidden', 'Hidden', s.hidden]].forEach(function (t) {
      var b = el('button', { type: 'button', class: 'rv-tab', role: 'tab', 'data-tab': t[0], 'aria-selected': state.tab === t[0] ? 'true' : 'false' }, [t[1], el('em', { text: String(t[2]) })]);
      b.addEventListener('click', function () { state.tab = t[0]; buildTabs(); render(); });
      box.appendChild(b);
    });
  }

  function visible() {
    var q = state.q.trim().toLowerCase();
    return state.reviews.filter(function (r) {
      if (state.tab !== 'all' && r.status !== state.tab) return false;
      if (state.service && r.service !== state.service) return false;
      if (state.rating && String(r.rating) !== state.rating) return false;
      if (!q) return true;
      return [r.name, r.email, r.phone, r.location, r.title, r.body, r.serviceLabel, r.id].join(' ').toLowerCase().indexOf(q) !== -1;
    });
  }

  function render() {
    var tb = $('rvBody'); tb.innerHTML = '';
    var rows = visible();
    if (!rows.length) {
      tb.appendChild(el('tr', null, [el('td', { class: 'empty', colspan: '6',
        text: state.reviews.length ? 'No reviews match your filters.' : 'No reviews yet. Reviews posted by visitors on the home page will appear here.' })]));
    }
    rows.forEach(function (r) {
      var tr = el('tr', { class: 'row' + (r.status === 'hidden' ? ' row-hidden' : ''), tabindex: '0', 'aria-label': 'Open review by ' + r.name });
      var who = el('div', { class: 'rv-who' }, [avatar(r, false), el('div', { class: 'rv-who-txt' }, [
        el('span', { class: 'name' }, [r.name, r.verified ? verifiedIcon() : null]), el('small', { text: r.phone || r.email || '—' }),
        el('small', { text: [r.location, r.guest ? 'Guest (no account)' : 'Account'].filter(Boolean).join(' · ') })])]);
      var d = fmtDate(r.createdAt);
      var text = el('div', { class: 'rv-text' }, [r.title ? el('strong', { text: r.title }) : null, el('p', { text: r.body }),
        el('span', { class: 'rv-svc', text: r.serviceLabel }), r.editedByAdmin ? el('span', { class: 'rv-edited', text: 'Edited by admin' }) : null]);
      tr.appendChild(el('td', null, [who]));
      tr.appendChild(el('td', null, [stars(r.rating), el('span', { class: 'rv-num', text: r.rating + '.0' })]));
      tr.appendChild(el('td', null, [text]));
      tr.appendChild(el('td', { class: 'date' }, [d.date, el('small', { text: d.time })]));
      tr.appendChild(el('td', null, [statusBadge(r.status)]));
      tr.appendChild(el('td', { class: 'col-actions' }, [actions(r)]));
      tr.addEventListener('click', function () { openDrawer(r.id); });
      tr.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === tr) { e.preventDefault(); openDrawer(r.id); } });
      tb.appendChild(tr);
    });
    $('rvFoot').textContent = rows.length === state.reviews.length ? state.reviews.length + ' review' + (state.reviews.length === 1 ? '' : 's')
      : 'Showing ' + rows.length + ' of ' + state.reviews.length + ' reviews';
  }

  function actions(r) {
    var g = el('div', { class: 'act-group' });
    function btn(label, ico, cls, fn) {
      var b = el('button', { type: 'button', class: 'act-btn ' + (cls || ''), title: label, 'aria-label': label + ': ' + r.name }, [icon(ico)]);
      b.addEventListener('click', function (e) { e.stopPropagation(); fn(b); });
      g.appendChild(b);
    }
    btn('View / edit', 'edit', '', function (b) { lastFocus = b; openDrawer(r.id); });
    if (r.status === 'published') btn('Hide from website', 'eyeoff', 'rv-act-eye is-hide', function () { setStatus(r.id, 'hidden'); });
    else if (r.status === 'pending') btn('Approve and publish', 'check', 'rv-act-ok', function () { setStatus(r.id, 'published'); });
    else btn('Show on website', 'eye', 'rv-act-ok', function () { setStatus(r.id, 'published'); });
    btn('Delete', 'trash', 'act-danger', function (b) { askDelete(r.id, b); });
    return g;
  }

  function setStatus(id, status) {
    return post('status', { id: id, status: status }).then(function () {
      var r = find(id); if (r) r.status = status;
      recount(); render(); stats();
      if (state.openId === id) openDrawer(id, true);
      toast(status === 'published' ? 'Review is now visible on the website.' : status === 'hidden' ? 'Review hidden from the website.' : 'Status updated.', 'ok');
    }).catch(function (e) { toast(e.message, 'err'); });
  }
  function recount() {
    var s = { total: state.reviews.length, published: 0, pending: 0, hidden: 0, average: 0, week: 0 }, sum = 0;
    state.reviews.forEach(function (r) { s[r.status]++; if (r.status === 'published') sum += r.rating; });
    s.average = s.published ? Math.round(sum / s.published * 10) / 10 : 0;
    state.stats = s;
  }

  /* ---------- delete ---------- */
  function askDelete(id, opener) {
    var r = find(id); if (!r) return;
    lastFocus = opener || document.activeElement;
    var err = el('p', { class: 'field-err', role: 'alert' });
    var cancel = el('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel' });
    var ok = el('button', { type: 'button', class: 'btn btn-danger', text: 'Delete review' });
    confirmEl = el('div', { class: 'confirm-backdrop' }, [el('div', { class: 'confirm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'rvConfTitle' }, [
      el('span', { class: 'confirm-ico' }, [icon('trash')]),
      el('h2', { id: 'rvConfTitle', text: 'Delete this review?' }),
      el('p', null, ['The ' + r.rating + '-star review by ', el('strong', { text: r.name }), ' will be permanently removed from the website and the database. This cannot be undone.']),
      el('p', { class: 'muted-note', text: 'Want to keep it but not show it? Use “Hide” instead.' }),
      err, el('div', { class: 'confirm-actions' }, [cancel, ok])])]);
    confirmEl.returnTo = lastFocus;
    body.appendChild(confirmEl);
    cancel.addEventListener('click', closeConfirm);
    confirmEl.addEventListener('mousedown', function (e) { if (e.target === confirmEl) closeConfirm(); });
    ok.addEventListener('click', function () {
      ok.disabled = true; cancel.disabled = true; ok.textContent = 'Deleting…';
      post('delete', { id: id }).then(function () {
        state.reviews = state.reviews.filter(function (x) { return x.id !== id; });
        closeConfirm(); if (state.openId === id) closeDrawer();
        recount(); render(); stats(); toast('Review deleted.', 'ok');
      }).catch(function (e) { ok.disabled = false; cancel.disabled = false; ok.textContent = 'Delete review'; err.textContent = e.message; });
    });
    cancel.focus();
  }
  function closeConfirm() {
    if (!confirmEl) return;
    var back = confirmEl.returnTo;
    confirmEl.parentNode.removeChild(confirmEl); confirmEl = null;
    if (back && back.focus && document.contains(back)) back.focus();
  }

  /* ---------- drawer ---------- */
  function openDrawer(id, keepFocus) {
    var r = find(id); if (!r) return;
    state.openId = id;
    if (!keepFocus) lastFocus = lastFocus || document.activeElement;
    $('rvDrawerId').textContent = r.id;
    $('rvDrawerTitle').textContent = 'Review by ' + r.name;
    var b = $('rvDrawerBody'); b.innerHTML = '';

    var created = fmtDate(r.createdAt), since = fmtDate(r.reviewerSince);
    var n = r.reviewerReviews || 1;
    b.appendChild(el('div', { class: 'rv-person' }, [avatar(r, true), el('div', null, [
      el('h3', null, [r.name, r.verified ? verifiedIcon() : null]),
      el('p', { text: (r.guest ? 'Guest reviewer (no account)' : 'Signed-in account holder') + ' · reviewing since ' + since.date + ' · ' + n + ' review' + (n === 1 ? '' : 's') })])]));
    /* contact details: visible to the admin only - the phone number and e-mail are never shown on the website */
    var digits = (r.phone || '').replace(/\D/g, '');
    if (/^0[^0]/.test(r.phone || '') && digits.length >= 10) digits = '92' + digits.slice(1);      // 0300... -> Pakistan country code, for the WhatsApp link only
    var phoneKids = [];
    if (r.phone) { phoneKids.push(el('a', { href: 'tel:' + r.phone, text: r.phone })); if (digits) phoneKids.push(' · ', el('a', { href: 'https://wa.me/' + digits, target: '_blank', rel: 'noopener noreferrer', text: 'WhatsApp' })); }
    var phoneNode = r.phone ? el('span', null, phoneKids) : el('span', { class: 'muted-note', text: 'Not provided' });
    var emailNode = r.email ? el('span', null, [el('a', { href: 'mailto:' + r.email, text: r.email }), r.verified ? ' · verified' : ' · not verified']) : el('span', { class: 'muted-note', text: 'No e-mail (guest review)' });
    function crow(k, node) { return el('div', { class: 'rv-crow' }, [el('dt', { text: k }), el('dd', null, [node])]); }
    b.appendChild(el('dl', { class: 'rv-contact' }, [crow('Phone', phoneNode), crow('E-mail', emailNode),
      crow('Location', r.location ? document.createTextNode(r.location) : el('span', { class: 'muted-note', text: 'Not provided' }))]));
    b.appendChild(el('p', { class: 'rv-private', text: 'Private: phone number and e-mail are visible here only. The website shows the name, photo and location.' }));

    var quick = el('div', { class: 'rv-quick' });
    function qbtn(label, ico, cls, fn) { var x = el('button', { type: 'button', class: 'btn btn-sm ' + cls }, [icon(ico), label]); x.addEventListener('click', fn); quick.appendChild(x); }
    if (r.status !== 'published') qbtn(r.status === 'pending' ? 'Approve & publish' : 'Show on website', r.status === 'pending' ? 'check' : 'eye', 'btn-primary', function () { setStatus(r.id, 'published'); });
    if (r.status !== 'hidden') qbtn('Hide from website', 'eyeoff', 'btn-ghost', function () { setStatus(r.id, 'hidden'); });
    qbtn('Delete', 'trash', 'btn-danger-ghost', function (e) { askDelete(r.id, e.currentTarget); });
    b.appendChild(quick);
    b.appendChild(el('div', { class: 'rv-note-box', text: 'Posted ' + created.date + ' at ' + created.time + ' · currently ' + (state.statuses[r.status] || r.status).toLowerCase() + (r.editedByAdmin ? ' · text edited by admin' : '') }));

    b.appendChild(el('h3', { class: 'section-title', text: 'Edit review' }));
    b.appendChild(buildForm(r));

    b.appendChild(el('h3', { class: 'section-title', text: 'Activity' }));
    var logBox = el('ul', { class: 'rv-log' }, [el('li', null, [el('span', { class: 'muted-note', text: 'Loading…' })])]);
    b.appendChild(logBox);
    api(API + '?action=log&id=' + encodeURIComponent(id)).then(function (j) {
      logBox.innerHTML = '';
      if (!j.log.length) { logBox.appendChild(el('li', null, [el('span', { class: 'muted-note', text: 'No activity recorded.' })])); return; }
      j.log.forEach(function (x) {
        var d = fmtDate(x.created_at);
        logBox.appendChild(el('li', null, [el('span', null, [el('b', { text: x.action.replace(':', ' → ') }), ' by ' + x.actor, x.detail ? el('small', { text: x.detail }) : null]),
          el('time', { text: d.date + ', ' + d.time })]));
      });
    }).catch(function () { logBox.innerHTML = ''; logBox.appendChild(el('li', null, [el('span', { class: 'muted-note', text: 'Activity could not be loaded.' })])); });

    $('rvDrawer').hidden = false; $('rvBackdrop').hidden = false;
    document.documentElement.style.overflow = 'hidden';
    if (!keepFocus) $('rvDrawerClose').focus();
  }

  function buildForm(r) {
    var form = el('form', { class: 'edit-form', novalidate: 'novalidate' });
    var rating = r.rating;
    function field(label, name, input, half, hint) {
      return el('div', { class: 'field' + (half ? ' half' : ''), 'data-f': name }, [
        el('label', { for: 'rvf-' + name }, [label, name === 'body' || name === 'name' ? el('span', { class: 'req', text: ' *' }) : null]),
        input, hint || null, el('p', { class: 'field-err', 'data-err': name })]);
    }
    var name = el('input', { id: 'rvf-name', name: 'name', type: 'text', value: r.name, maxlength: '60', autocomplete: 'off' });
    var loc = el('input', { id: 'rvf-location', name: 'location', type: 'text', value: r.location || '', maxlength: '60', placeholder: 'e.g. Lahore, Pakistan', autocomplete: 'off' });
    var service = el('select', { id: 'rvf-service', name: 'service' }, Object.keys(state.services).map(function (k) { return el('option', { value: k, text: state.services[k], selected: k === r.service ? 'selected' : null }); }));
    var pick = el('div', { class: 'rv-star-pick', role: 'radiogroup', 'aria-label': 'Rating' });
    function paint() { Array.prototype.forEach.call(pick.children, function (c, i) { c.className = i < rating ? 'on' : ''; c.setAttribute('aria-checked', i + 1 === rating ? 'true' : 'false'); }); }
    for (var i = 1; i <= 5; i++) (function (n) {
      var sb = el('button', { type: 'button', role: 'radio', 'aria-label': n + (n === 1 ? ' star' : ' stars'), text: '★' });
      sb.addEventListener('click', function () { rating = n; paint(); });
      pick.appendChild(sb);
    })(i);
    paint();
    var title = el('input', { id: 'rvf-title', name: 'title', type: 'text', value: r.title, maxlength: '80', placeholder: 'Optional short headline' });
    var text = el('textarea', { id: 'rvf-body', name: 'body', rows: '6', maxlength: '1000' }); text.value = r.body;
    var count = el('span', { class: 'rv-count' });
    function upd() { count.textContent = text.value.length + ' / 1000'; }
    text.addEventListener('input', upd); upd();
    var status = el('select', { id: 'rvf-status', name: 'status' }, Object.keys(state.statuses).map(function (k) { return el('option', { value: k, text: state.statuses[k], selected: k === r.status ? 'selected' : null }); }));
    var note = el('textarea', { id: 'rvf-adminNote', name: 'adminNote', rows: '3', maxlength: '500', placeholder: 'Private note (never shown to visitors)' }); note.value = r.adminNote || '';
    var rm = el('input', { type: 'checkbox', id: 'rvf-removePhoto', name: 'removePhoto', value: '1' });

    form.appendChild(el('div', { class: 'edit-sec', text: 'Reviewer' }));
    form.appendChild(field('Name shown on the website', 'name', name, false));
    form.appendChild(field('Location shown on the website', 'location', loc, false));
    form.appendChild(field('Service', 'service', service, true));
    if (r.photo) form.appendChild(el('div', { class: 'field' }, [el('label', { class: 'chk' }, [rm, 'Remove profile photo (the initials avatar will be shown instead)'])]));
    form.appendChild(el('div', { class: 'edit-sec', text: 'Review' }));
    form.appendChild(el('div', { class: 'field', 'data-f': 'rating' }, [el('span', { class: 'field-label', text: 'Rating' }), pick, el('p', { class: 'field-err', 'data-err': 'rating' })]));
    form.appendChild(field('Headline', 'title', title, false));
    form.appendChild(field('Comment', 'body', text, false, count));
    form.appendChild(el('div', { class: 'edit-sec', text: 'Moderation' }));
    form.appendChild(field('Status', 'status', status, true));
    form.appendChild(field('Internal note', 'adminNote', note, false));
    var msg = el('span', { class: 'save-note', role: 'status' });
    var save = el('button', { type: 'submit', class: 'btn btn-primary', text: 'Save changes' });
    var cancel = el('button', { type: 'button', class: 'btn btn-link', text: 'Close' });
    cancel.addEventListener('click', closeDrawer);
    form.appendChild(el('div', { class: 'edit-actions' }, [save, cancel, msg]));

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      Array.prototype.forEach.call(form.querySelectorAll('[data-err]'), function (p) { p.textContent = ''; });
      Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (x) { x.removeAttribute('aria-invalid'); });
      msg.textContent = ''; msg.className = 'save-note'; save.disabled = true; save.textContent = 'Saving…';
      var data = { id: r.id, name: name.value, location: loc.value, service: service.value, rating: String(rating), title: title.value, body: text.value, status: status.value, adminNote: note.value, removePhoto: rm.checked ? '1' : '0' };
      post('update', data).then(function (j) {
        var i = state.reviews.indexOf(r); if (i !== -1) state.reviews[i] = j.review;
        recount(); render(); stats(); toast('Changes saved.', 'ok'); openDrawer(j.review.id, true);
      }).catch(function (er) {
        save.disabled = false; save.textContent = 'Save changes';
        var shown = false;
        Object.keys(er.errors || {}).forEach(function (k) {
          var p = form.querySelector('[data-err="' + k + '"]'); if (!p) return;
          p.textContent = er.errors[k]; shown = true;
          var inp = form.querySelector('[name="' + k + '"]'); if (inp) inp.setAttribute('aria-invalid', 'true');
        });
        msg.textContent = shown ? 'Please correct the highlighted fields.' : er.message; msg.className = 'save-note err';
        var first = form.querySelector('[aria-invalid]'); if (first) first.focus();
      });
    });
    return form;
  }

  function closeDrawer() {
    if ($('rvDrawer').hidden) return;
    $('rvDrawer').hidden = true; $('rvBackdrop').hidden = true; state.openId = null;
    document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
    lastFocus = null;
  }

  /* ---------- wire up ---------- */
  $('rvSearch').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  $('rvService').addEventListener('change', function (e) { state.service = e.target.value; render(); });
  $('rvRating').addEventListener('change', function (e) { state.rating = e.target.value; render(); });
  $('rvRefresh').addEventListener('click', load);
  $('rvDrawerClose').addEventListener('click', closeDrawer);
  $('rvBackdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) {
    if (confirmEl) {
      if (e.key === 'Escape') { e.preventDefault(); closeConfirm(); return; }
      if (e.key === 'Tab') {
        var cb = confirmEl.querySelectorAll('button:not([disabled])');
        if (cb.length) { var i = Array.prototype.indexOf.call(cb, document.activeElement); e.preventDefault(); cb[(i + (e.shiftKey ? cb.length - 1 : 1)) % cb.length].focus(); }
      }
      return;
    }
    if (e.key === 'Escape') closeDrawer();
    if (e.key === 'Tab' && !$('rvDrawer').hidden) {
      var f = $('rvDrawer').querySelectorAll('button:not([disabled]),a[href],select,input,textarea,[tabindex]:not([tabindex="-1"])');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  load();
})();
