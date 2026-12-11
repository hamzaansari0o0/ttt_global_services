/* TTT Global Services - admin dashboard (vanilla JS, no inline code: strict CSP) */
(function () {
  'use strict';
  var body = document.body;
  if (!body.classList.contains('dash')) return;

  var CSRF = body.getAttribute('data-csrf');
  var FORM = body.getAttribute('data-form');
  var $ = function (id) { return document.getElementById(id); };

  var state = { form: null, statuses: {}, records: [], query: '', status: '', filters: {}, sortKey: 'created_at', sortDir: 'desc' };
  var lastFocus = null;

  /* ---------- helpers ---------- */
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (attrs[k] !== null && attrs[k] !== undefined) n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function fmtDate(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return { date: iso || '', time: '' };
    return {
      date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
      time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    };
  }
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function nameOf(r) { var f = state.form.name_field; return (f && r.fields[f]) || '(no name)'; }
  function photoOf(r) {
    var pf = state.form.fields.filter(function (f) { return f.type === 'photo'; })[0];
    return pf ? (r.files || {})[pf.name] || null : null;
  }
  function fieldDef(name) { return state.form.fields.filter(function (x) { return x.name === name; })[0] || null; }
  function otherOf(r, f) { return String(r.fields[f.name + '_other'] || ''); }
  function hasVal(v) { return Array.isArray(v) ? v.length > 0 : v !== '' && v !== null && v !== undefined; }
  /** One field as plain text (table cells, search, older records). */
  function textOf(r, f) {
    var v = r.fields[f.name];
    if (Array.isArray(v)) return v.map(function (x) { return x === 'Other' && otherOf(r, f) ? 'Other: ' + otherOf(r, f) : x; }).join(', ');
    if (v === 'Other' && f.other && otherOf(r, f)) return 'Other: ' + otherOf(r, f);
    if (f.type === 'date' && v) return fmtDay(v);
    return v === null || v === undefined ? '' : String(v);
  }
  function fmtDay(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || ''); if (!m) return ymd || '';
    return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function ageOf(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || ''); if (!m) return null;
    var now = new Date(), a = now.getFullYear() - m[1];
    if (now.getMonth() + 1 < +m[2] || (now.getMonth() + 1 === +m[2] && now.getDate() < +m[3])) a--;
    return a >= 0 && a < 130 ? a : null;
  }
  function waLink(num) {
    var d = String(num || '').replace(/\D/g, '');
    if (/^0\d{10}$/.test(d)) d = '92' + d.slice(1);           // Pakistani local format 03xx -> 923xx
    return d.length >= 7 ? 'https://wa.me/' + d : null;
  }
  var ICONS = {
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
    trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 5v6m4-6v6',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
    down: 'M12 3v12m0 0-5-5m5 5 5-5M4 21h16'
  };
  function icon(name) {
    var ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
    path.setAttribute('d', ICONS[name]); svg.appendChild(path); return svg;
  }
  function postForm(action, fd) {
    fd.append('form', FORM);
    return api('api.php?action=' + action + '&form=' + encodeURIComponent(FORM), { method: 'POST', body: fd, headers: { 'Accept': 'application/json', 'X-CSRF-Token': CSRF } });
  }
  function findRecord(id) { return state.records.filter(function (x) { return x.id === id; })[0] || null; }
  function toast(msg, kind) {
    var t = $('toast');
    if (!t) { t = el('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }); body.appendChild(t); }
    t.textContent = msg; t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.className = 'toast'; }, 3200);
  }
  function statusBadge(s) { return el('span', { class: 'badge st-' + s, text: state.statuses[s] || s }); }
  function api(url, opts) {
    return fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json' } }, opts || {}))
      .then(function (res) {
        if (res.status === 401) { window.location.reload(); throw new Error('Session expired'); }
        return res.json().catch(function () { throw new Error('Server error (' + res.status + '). Please try again.'); })
          .then(function (j) { if (!j.ok) { var er = new Error(j.message || 'Request failed'); er.errors = j.errors; throw er; } return j; });
      });
  }

  /* ---------- data ---------- */
  function load() {
    $('tbody').innerHTML = '';
    $('tbody').appendChild(el('tr', null, [el('td', { class: 'empty', colspan: '9', text: 'Loading submissions…' })]));
    return api('api.php?action=list&form=' + encodeURIComponent(FORM)).then(function (j) {
      state.form = j.form; state.statuses = j.statuses; state.records = j.records;
      buildFilters(); buildHead(); render(); stats();
    }).catch(function (e) {
      $('tbody').innerHTML = '';
      $('tbody').appendChild(el('tr', null, [el('td', { class: 'empty', colspan: '9', text: 'Could not load submissions: ' + e.message })]));
    });
  }

  function stats() {
    var today = new Date().toDateString();
    $('statTotal').textContent = state.records.length;
    $('statNew').textContent = state.records.filter(function (r) { return r.status === 'new'; }).length;
    $('statToday').textContent = state.records.filter(function (r) { return new Date(r.created_at).toDateString() === today; }).length;
  }

  function buildFilters() {
    var sel = $('statusFilter');
    if (sel.options.length > 1) return;
    Object.keys(state.statuses).forEach(function (k) { sel.appendChild(el('option', { value: k, text: state.statuses[k] })); });
    // one dropdown per filter field (e.g. Course, Class Mode), placed before the status filter
    (state.form.filter_fields || []).forEach(function (name) {
      var f = fieldDef(name); if (!f) return;
      var opts = (f.options || []).slice(); if (f.other) opts.push('Other');
      var fs = el('select', { 'aria-label': 'Filter by ' + f.label, class: 'field-filter' }, [el('option', { value: '', text: 'All: ' + f.label })]
        .concat(opts.map(function (o) { return el('option', { value: o, text: o }); })));
      fs.addEventListener('change', function () { state.filters[name] = fs.value; render(); });
      sel.parentNode.insertBefore(fs, sel);
    });
  }

  function columns() {
    var cols = [
      { key: 'photo', label: 'Photo', sortable: false },
      { key: 'name', label: 'Name' }
    ];
    (state.form.table_columns || []).forEach(function (tc, i) {
      var defs = (tc.fields || []).map(fieldDef).filter(Boolean);
      if (!defs.length) return;
      cols.push({ key: 'c:' + i, label: tc.label || defs[0].label, defs: defs });
    });
    cols.push({ key: 'created_at', label: 'Date Submitted' }, { key: 'status', label: 'Status' }, { key: 'actions', label: 'Actions', sortable: false });
    return cols;
  }

  function sortValue(r, key) {
    if (key === 'name') return nameOf(r).toLowerCase();
    if (key.indexOf('c:') === 0) { var c = columns().filter(function (x) { return x.key === key; })[0]; return c ? textOf(r, c.defs[0]).toLowerCase() : ''; }
    return String(r[key] || '').toLowerCase();
  }

  function buildHead() {
    var tr = $('thead'); tr.innerHTML = '';
    columns().forEach(function (c) {
      var th = el('th', { scope: 'col' });
      if (c.key === 'actions') th.className = 'col-actions';
      if (c.sortable === false) { th.textContent = c.label; }
      else {
        if (state.sortKey === c.key) th.setAttribute('aria-sort', state.sortDir === 'asc' ? 'ascending' : 'descending');
        var b = el('button', { type: 'button' }, [c.label, el('span', { class: 'sort', 'aria-hidden': 'true', text: state.sortKey === c.key ? (state.sortDir === 'asc' ? '▲' : '▼') : '▲▼' })]);
        b.addEventListener('click', function () {
          if (state.sortKey === c.key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
          else { state.sortKey = c.key; state.sortDir = c.key === 'created_at' ? 'desc' : 'asc'; }
          buildHead(); render();
        });
        th.appendChild(b);
      }
      tr.appendChild(th);
    });
  }

  function visible() {
    var q = state.query.trim().toLowerCase();
    var qDigits = q.replace(/[\s\-()+]/g, '');
    var list = state.records.filter(function (r) {
      if (state.status && r.status !== state.status) return false;
      var keep = true;
      Object.keys(state.filters).forEach(function (k) {
        var want = state.filters[k], v = r.fields[k];
        if (want && !(Array.isArray(v) ? v.indexOf(want) !== -1 : v === want)) keep = false;
      });
      if (!keep) return false;
      if (!q) return true;
      var hay = [r.id, state.statuses[r.status] || r.status, fmtDate(r.created_at).date]
        .concat(Object.keys(r.fields).map(function (k) { var v = r.fields[k]; return Array.isArray(v) ? v.join(' ') : v; }))
        .concat(Object.keys(r.files || {}).map(function (k) { return r.files[k].original_name || ''; }))
        .join(' ').toLowerCase();
      if (hay.indexOf(q) !== -1) return true;
      // phone / CNIC typed without spaces or dashes
      return /^\d{4,}$/.test(qDigits) && hay.replace(/[\s\-()+]/g, '').indexOf(qDigits) !== -1;
    });
    var dir = state.sortDir === 'asc' ? 1 : -1, key = state.sortKey;
    return list.sort(function (a, b) { var x = sortValue(a, key), y = sortValue(b, key); return x < y ? -dir : x > y ? dir : 0; });
  }

  function render() {
    var tb = $('tbody'); tb.innerHTML = '';
    var rows = visible(), cols = columns();
    if (!rows.length) {
      tb.appendChild(el('tr', null, [el('td', { class: 'empty', colspan: String(cols.length),
        text: state.records.length ? 'No submissions match your search.' : 'No submissions yet. New registrations from the website will appear here.' })]));
    }
    rows.forEach(function (r) {
      var tr = el('tr', { class: 'row', tabindex: '0', 'aria-label': 'Open details for ' + nameOf(r) });
      cols.forEach(function (c) {
        var td = el('td');
        if (c.key === 'photo') {
          var p = photoOf(r);
          td.appendChild(p ? el('img', { class: 'thumb', src: p.thumb, alt: '', loading: 'lazy', width: '44', height: '44' })
                           : el('span', { class: 'thumb thumb-ph', text: nameOf(r).charAt(0).toUpperCase() }));
        } else if (c.key === 'name') { td.appendChild(el('span', { class: 'name', text: nameOf(r) })); td.appendChild(el('small', { class: 'mono sub-id', text: r.id })); }
        else if (c.defs) {
          var lines = 0;
          c.defs.forEach(function (f, i) {
            var t = textOf(r, f);
            if (!t) return;
            if (i > 0 && f.type === 'tel' && t === textOf(r, c.defs[0])) t = 'same';
            var tag = i > 0 ? el('span', { class: 'cell-tag', text: f.label.replace(/ Number$/, '') }) : null;
            var pill = f.type === 'radio' && (f.options || []).length <= 3 && !f.other;
            td.appendChild(el('span', { class: 'cell-line' + (i > 0 ? ' cell-sub' : '') }, [tag, pill ? el('span', { class: 'pill pill-' + t.toLowerCase().replace(/[^a-z]+/g, '-'), text: t }) : t]));
            lines++;
          });
          if (!lines) td.textContent = '—';
        }
        else if (c.key === 'created_at') { var d = fmtDate(r.created_at); td.className = 'date'; td.appendChild(document.createTextNode(d.date)); td.appendChild(el('small', { text: d.time })); }
        else if (c.key === 'status') td.appendChild(statusBadge(r.status));
        else if (c.key === 'actions') {
          td.className = 'col-actions';
          var eb = el('button', { type: 'button', class: 'act-btn', title: 'Edit', 'aria-label': 'Edit ' + nameOf(r) }, [icon('edit')]);
          var db = el('button', { type: 'button', class: 'act-btn act-danger', title: 'Delete', 'aria-label': 'Delete ' + nameOf(r) }, [icon('trash')]);
          eb.addEventListener('click', function (e) { e.stopPropagation(); openDrawer(r, tr, 'edit'); });
          db.addEventListener('click', function (e) { e.stopPropagation(); confirmDelete(r, db); });
          eb.addEventListener('keydown', function (e) { e.stopPropagation(); });
          db.addEventListener('keydown', function (e) { e.stopPropagation(); });
          td.appendChild(el('div', { class: 'act-group' }, [eb, db]));
        }
        tr.appendChild(td);
      });
      tr.addEventListener('click', function () { openDrawer(r, tr); });
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDrawer(r, tr); } });
      tb.appendChild(tr);
    });
    $('tableFoot').textContent = 'Showing ' + rows.length + ' of ' + state.records.length + ' submission' + (state.records.length === 1 ? '' : 's');
  }

  /* ---------- detail drawer ---------- */
  function row(label, value, isLink) {
    var dd = el('dd');
    if (value === '' || value === null || value === undefined) dd.appendChild(el('span', { class: 'empty-val', text: 'Not provided' }));
    else if (isLink) dd.appendChild(el('a', { href: isLink, text: value }));
    else dd.textContent = value;
    return el('div', null, [el('dt', { text: label }), dd]);
  }

  /** Uploaded document (B Form etc.): preview for images, type badge otherwise, View + Download. */
  function docCard(f, p, r) {
    var ext = (p.ext || '').toLowerCase();
    var lead = p.kind === 'image'
      ? el('a', { href: p.url, target: '_blank', rel: 'noopener', class: 'doc-thumb', title: 'Open ' + f.label }, [el('img', { src: p.url, alt: f.label + ' of ' + nameOf(r), loading: 'lazy' })])
      : el('span', { class: 'doc-badge', 'data-ext': ext, 'aria-hidden': 'true', text: (ext || 'file').toUpperCase() });
    var btns = [];
    if (p.viewable) btns.push(el('a', { class: 'btn btn-ghost btn-sm', href: p.url, target: '_blank', rel: 'noopener' }, [icon('eye'), 'View']));
    btns.push(el('a', { class: 'btn btn-primary btn-sm', href: p.download }, [icon('down'), 'Download']));
    return el('div', { class: 'doc-card' }, [lead, el('div', { class: 'doc-info' }, [
      el('strong', { class: 'doc-name', text: p.original_name || (f.label + '.' + ext) }),
      el('small', { text: (ext ? ext.toUpperCase() + ' · ' : '') + fmtSize(p.size) + (p.width ? ' · ' + p.width + '×' + p.height : '') }),
      el('div', { class: 'doc-btns' }, btns)
    ])]);
  }

  /** One schema field as a <div><dt><dd> row of the detail view. */
  function detailRow(f, r) {
    var v = r.fields[f.name], dd = el('dd');
    if (f.type === 'file') {
      var p = (r.files || {})[f.name];
      if (p) dd.appendChild(docCard(f, p, r)); else dd.appendChild(el('span', { class: 'empty-val', text: 'Not uploaded' }));
    } else if (!hasVal(v)) {
      dd.appendChild(el('span', { class: 'empty-val', text: 'Not provided' }));
    } else if (f.type === 'checkbox' || Array.isArray(v)) {
      var list = el('div', { class: 'chips' });
      (Array.isArray(v) ? v : [v]).forEach(function (x) {
        list.appendChild(x === 'Other'
          ? el('span', { class: 'chip chip-other' }, [el('em', { text: 'Other: ' }), otherOf(r, f) || '(not specified)'])
          : el('span', { class: 'chip', text: x }));
      });
      dd.appendChild(list);
    } else if (v === 'Other' && f.other) {
      dd.appendChild(document.createTextNode(otherOf(r, f) || '(not specified)'));
      dd.appendChild(el('span', { class: 'other-tag', text: 'Other' }));
    } else if (f.type === 'tel') {
      dd.appendChild(el('a', { href: 'tel:' + String(v).replace(/[^\d+]/g, ''), text: v }));
      var wa = f.whatsapp ? waLink(v) : null;
      if (wa) dd.appendChild(el('a', { class: 'wa-link', href: wa, target: '_blank', rel: 'noopener', text: 'Chat on WhatsApp' }));
    } else if (f.type === 'email') {
      dd.appendChild(el('a', { href: 'mailto:' + v, text: v }));
    } else if (f.type === 'date') {
      dd.textContent = fmtDay(v);
      var age = f.past ? ageOf(v) : null;
      if (age !== null) dd.appendChild(el('span', { class: 'muted-note', text: ' · ' + age + ' years old' }));
    } else {
      dd.textContent = v;
      if (f.format === 'cnic') dd.className = 'mono';
    }
    return el('div', { class: f.type === 'file' ? 'dl-file' : null }, [el('dt', { text: f.label }), dd]);
  }

  function openDrawer(r, fromEl, mode, flash) {
    if (fromEl !== null) lastFocus = fromEl || document.activeElement;
    $('drawerId').textContent = r.id;
    $('drawerTitle').textContent = nameOf(r);
    var b = $('drawerBody'); b.innerHTML = '';
    if (mode === 'edit') { renderEdit(r, b); showDrawer(); return; }

    // quick actions
    var editBtn = el('button', { class: 'btn btn-ghost', type: 'button' }, [icon('edit'), 'Edit details']);
    var delBtn = el('button', { class: 'btn btn-danger-ghost', type: 'button' }, [icon('trash'), 'Delete']);
    editBtn.addEventListener('click', function () { openDrawer(r, null, 'edit'); });
    delBtn.addEventListener('click', function () { confirmDelete(r, delBtn); });
    b.appendChild(el('div', { class: 'drawer-actions' }, [editBtn, delBtn]));
    if (flash) b.appendChild(el('p', { class: 'flash-ok', role: 'status', text: flash }));

    // every field in form order, grouped under the form's section headings
    var dl = null, shown = {};
    function section(title) { b.appendChild(el('h3', { class: 'section-title', text: title })); dl = null; }
    if (!state.form.fields[0] || !state.form.fields[0].section) section('Submitted details');
    state.form.fields.forEach(function (f) {
      shown[f.name] = true; if (f.other) shown[f.name + '_other'] = true;
      if (f.section) section(f.section);
      if (f.type === 'photo') {
        var p = r.files[f.name];
        b.appendChild(el('p', { class: 'photo-label', text: f.label }));
        if (!p) { b.appendChild(el('p', { class: 'save-note', text: 'No photo uploaded.' })); return; }
        b.appendChild(el('div', { class: 'photo-card' }, [
          el('img', { src: p.url, alt: f.label + ' of ' + nameOf(r) }),
          el('div', { class: 'photo-actions' }, [
            el('a', { class: 'btn btn-ghost', href: p.url, target: '_blank', rel: 'noopener' }, [icon('eye'), 'View full size']),
            el('a', { class: 'btn btn-primary', href: p.download }, [icon('down'), 'Download']),
            el('small', { text: (p.width ? p.width + '×' + p.height + ' · ' : '') + fmtSize(p.size) })
          ])
        ]));
        return;
      }
      if (!dl) { dl = el('dl', { class: 'dl' }); b.appendChild(dl); }
      dl.appendChild(detailRow(f, r));
    });
    // values from older versions of the form
    var extra = Object.keys(r.fields).filter(function (k) { return !shown[k] && hasVal(r.fields[k]); });
    if (extra.length) {
      section('Other details (older form)');
      var xl = el('dl', { class: 'dl' });
      extra.forEach(function (k) { var v = r.fields[k]; xl.appendChild(row(k.replace(/_/g, ' '), Array.isArray(v) ? v.join(', ') : v)); });
      b.appendChild(xl);
    }

    // submission info
    var d = fmtDate(r.created_at);
    section('Submission');
    var info = el('dl', { class: 'dl' });
    info.appendChild(row('Submission ID', r.id));
    info.appendChild(row('Submitted on', d.date + ', ' + d.time));
    info.appendChild(row('Exact timestamp', r.created_at));
    if (r.updated_at) { var u = fmtDate(r.updated_at); info.appendChild(row('Last edited', u.date + ', ' + u.time)); }
    info.appendChild(row('IP address', (r.meta || {}).ip || ''));
    info.appendChild(row('Device / browser', (r.meta || {}).user_agent || ''));
    b.appendChild(info);

    // status
    section('Status');
    var sel = el('select', { 'aria-label': 'Submission status' });
    Object.keys(state.statuses).forEach(function (k) { var o = el('option', { value: k, text: state.statuses[k] }); if (k === r.status) o.selected = true; sel.appendChild(o); });
    var save = el('button', { class: 'btn btn-primary', type: 'button', text: 'Save status' });
    var note = el('span', { class: 'save-note', role: 'status' });
    save.addEventListener('click', function () {
      save.disabled = true; note.className = 'save-note'; note.textContent = 'Saving…';
      var fd = new FormData(); fd.append('form', FORM); fd.append('id', r.id); fd.append('status', sel.value);
      api('api.php?action=status&form=' + encodeURIComponent(FORM), { method: 'POST', body: fd, headers: { 'Accept': 'application/json', 'X-CSRF-Token': CSRF } })
        .then(function () { r.status = sel.value; note.className = 'save-note ok'; note.textContent = 'Saved'; render(); stats(); })
        .catch(function (e) { note.className = 'save-note err'; note.textContent = e.message; })
        .then(function () { save.disabled = false; });
    });
    b.appendChild(el('div', { class: 'status-row' }, [sel, save, note]));

    showDrawer();
  }

  function showDrawer() {
    var wasHidden = $('drawer').hidden;
    $('drawer').hidden = false; $('drawerBackdrop').hidden = false;
    document.documentElement.style.overflow = 'hidden';
    $('drawerBody').scrollTop = 0;
    if (wasHidden) $('drawerClose').focus();
  }

  /* ---------- edit ---------- */
  var IMG_MIME = ['image/jpeg', 'image/png', 'image/webp'];
  function extOf(n) { var m = /\.([a-z0-9]+)$/i.exec(n || ''); return m ? m[1].toLowerCase() : ''; }

  function renderEdit(r, b) {
    $('drawerTitle').textContent = 'Edit · ' + nameOf(r);
    var form = el('form', { class: 'edit-form', novalidate: 'novalidate' });
    var ctl = {}, errs = {}, newFiles = {}, removeFiles = {};

    function req(f) { return f.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null; }
    function fieldWrap(f, control, useSpanLabel) {
      var id = 'ed-' + f.name;
      if (!useSpanLabel || control.tagName === 'INPUT') control.id = id;
      var err = el('p', { class: 'field-err', id: id + '-err', role: 'alert' });
      errs[f.name] = err;
      control.setAttribute('aria-describedby', id + '-err');
      return el('div', { class: 'field' + (f.width === 'half' ? ' half' : '') }, [
        useSpanLabel ? el('span', { class: 'field-label', id: id + '-lbl' }, [f.label, req(f)]) : el('label', { for: id }, [f.label, req(f)]),
        control, err
      ]);
    }
    function clearErr(name) { if (errs[name]) errs[name].textContent = ''; }

    /* photo or document: keep / replace / (optional document) remove */
    function fileField(f) {
      var isPhoto = f.type === 'photo';
      var cur = r.files[f.name] || null;
      var maxMb = f.max_mb || (isPhoto ? 5 : 10);
      var exts = (f.extensions || ['jpg', 'jpeg', 'png', 'webp']).map(function (x) { return x.toLowerCase(); });
      var typesText = isPhoto ? 'JPG, PNG or WEBP' : exts.filter(function (x) { return x !== 'jpeg'; }).map(function (x) { return x.toUpperCase(); }).join(', ');
      var what = isPhoto ? 'photo' : 'file';
      function curHint() { return (cur ? 'Current: ' + (cur.original_name || f.label) + '. Leave as is to keep it. ' : '') + typesText + ', up to ' + maxMb + ' MB.'; }
      var img = el('img', { class: 'edit-photo-img', alt: f.label });
      var badge = el('span', { class: 'doc-badge edit-doc-badge', 'aria-hidden': 'true' });
      function showBadge(ext) { img.hidden = true; badge.hidden = false; badge.textContent = ext ? ext.toUpperCase() : 'NONE'; badge.setAttribute('data-ext', ext || 'none'); }
      function showCur() {
        if (cur && (isPhoto || cur.kind === 'image')) { img.src = cur.thumb || cur.url; img.hidden = false; badge.hidden = true; }
        else showBadge(cur ? cur.ext || 'file' : '');
      }
      showCur();
      var file = el('input', { type: 'file', accept: f.accept || IMG_MIME.join(','), class: 'sr-file', tabindex: '-1', 'aria-hidden': 'true' });
      var pick = el('button', { type: 'button', class: 'btn btn-ghost', text: (cur ? 'Replace ' : 'Upload ') + what, 'aria-describedby': 'ed-' + f.name + '-err' });
      var undo = el('button', { type: 'button', class: 'btn btn-link', text: 'Keep current ' + what, hidden: 'hidden' });
      var rm = cur && !f.required ? el('button', { type: 'button', class: 'btn btn-link btn-link-danger', text: 'Remove ' + what }) : null;
      var hint = el('small', { class: 'edit-photo-hint', text: curHint() });
      pick.addEventListener('click', function () { file.click(); });
      var wrap = fieldWrap(f, file, true);
      wrap.insertBefore(el('div', { class: 'edit-photo' }, [img, badge, el('div', { class: 'edit-photo-side' }, [el('div', { class: 'edit-photo-btns' }, [pick, undo, rm]), hint])]), file);
      file.addEventListener('change', function () {
        clearErr(f.name);
        var fl = file.files && file.files[0];
        if (!fl) return;
        var bad = isPhoto ? IMG_MIME.indexOf(fl.type) === -1 : exts.indexOf(extOf(fl.name)) === -1;
        if (bad) { errs[f.name].textContent = 'Please choose a ' + typesText + ' file.'; file.value = ''; return; }
        if (fl.size > maxMb * 1048576) { errs[f.name].textContent = 'The file is too large. Maximum size is ' + maxMb + ' MB.'; file.value = ''; return; }
        newFiles[f.name] = fl; delete removeFiles[f.name];
        if (img.dataset.blob) { URL.revokeObjectURL(img.dataset.blob); delete img.dataset.blob; }
        if (IMG_MIME.indexOf(fl.type) !== -1) { img.dataset.blob = URL.createObjectURL(fl); img.src = img.dataset.blob; img.hidden = false; badge.hidden = true; }
        else showBadge(extOf(fl.name));
        hint.textContent = 'New ' + what + ': ' + fl.name + ' (' + fmtSize(fl.size) + ')';
        undo.hidden = false; if (rm) rm.hidden = true;
      });
      undo.addEventListener('click', function () {
        delete newFiles[f.name]; delete removeFiles[f.name]; file.value = '';
        if (img.dataset.blob) { URL.revokeObjectURL(img.dataset.blob); delete img.dataset.blob; }
        showCur(); undo.hidden = true; if (rm) rm.hidden = false;
        hint.textContent = curHint();
        clearErr(f.name);
      });
      if (rm) rm.addEventListener('click', function () {
        removeFiles[f.name] = true; delete newFiles[f.name]; file.value = '';
        showBadge('');
        hint.textContent = 'The current ' + what + ' will be removed when you save.';
        rm.hidden = true; undo.hidden = false;
      });
      ctl[f.name] = { file: true, focusEl: pick };
      return wrap;
    }

    /* radio/select (single) or checkbox (many), with an optional "Other" text box */
    function choiceField(f) {
      var multi = f.type === 'checkbox';
      var v = r.fields[f.name];
      var opts = (f.options || []).slice(); if (f.other) opts.push('Other');
      var other = null;
      if (f.other) {
        other = el('input', { type: 'text', maxlength: '100', class: 'other-input', placeholder: f.other_placeholder || 'Please specify', 'aria-label': f.label + ': Other' });
        other.value = otherOf(r, f);
        other.addEventListener('input', function () { clearErr(f.name); other.removeAttribute('aria-invalid'); });
      }
      var control, get, focusEl;
      if (multi) {
        var picked = Array.isArray(v) ? v : (v ? [v] : []);
        control = el('div', { class: 'chk-group', role: 'group', 'aria-labelledby': 'ed-' + f.name + '-lbl' });
        var boxes = opts.map(function (o) {
          var cb = el('input', { type: 'checkbox', value: o });
          cb.checked = picked.indexOf(o) !== -1;
          control.appendChild(el('label', { class: 'chk' }, [cb, el('span', { text: o })]));
          return cb;
        });
        get = function () { return boxes.filter(function (x) { return x.checked; }).map(function (x) { return x.value; }); };
        focusEl = boxes[0];
        control.addEventListener('change', function () { clearErr(f.name); sync(); });
      } else {
        control = el('select');
        control.appendChild(el('option', { value: '', text: f.required ? 'Select…' : '—' }));
        opts.forEach(function (o) { control.appendChild(el('option', { value: String(o), text: String(o) })); });
        if (v && opts.indexOf(String(v)) === -1) {      // a value no longer in the option list: keep it selectable
          control.appendChild(el('option', { value: String(v), text: String(v) + ' (old option)' }));
        }
        control.value = v == null ? '' : String(v);
        get = function () { return control.value; };
        focusEl = control;
        control.addEventListener('change', function () { clearErr(f.name); control.removeAttribute('aria-invalid'); sync(); });
      }
      function sync() {
        if (!other) return;
        var val = get();
        other.hidden = !(multi ? val.indexOf('Other') !== -1 : val === 'Other');
      }
      var wrap = fieldWrap(f, control, multi);
      if (other) wrap.insertBefore(other, errs[f.name]);
      sync();
      ctl[f.name] = { get: get, other: other, focusEl: focusEl, select: multi ? null : control };
      return wrap;
    }

    state.form.fields.forEach(function (f) {
      if (f.section) form.appendChild(el('h4', { class: 'edit-sec', text: f.section }));
      if (f.type === 'photo' || f.type === 'file') { form.appendChild(fileField(f)); return; }
      if (f.type === 'radio' || f.type === 'select' || f.type === 'checkbox') { form.appendChild(choiceField(f)); return; }
      var v = r.fields[f.name] == null ? '' : String(r.fields[f.name]);
      var c;
      if (f.type === 'textarea') c = el('textarea', { rows: String(f.rows || 4) });
      else c = el('input', { type: f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text' });
      if (f.placeholder) c.setAttribute('placeholder', f.placeholder);
      if (f.max && ['text', 'textarea', 'email', 'tel'].indexOf(f.type) !== -1) c.setAttribute('maxlength', String(f.max));
      if (f.required) c.setAttribute('aria-required', 'true');
      c.value = v;
      c.addEventListener('input', function () { clearErr(f.name); c.removeAttribute('aria-invalid'); });
      ctl[f.name] = { get: function () { return c.value; }, focusEl: c, input: c };
      form.appendChild(fieldWrap(f, c));
    });

    // keep values of fields that are no longer part of the form (read-only)
    var known = {};
    state.form.fields.forEach(function (f) { known[f.name] = true; if (f.other) known[f.name + '_other'] = true; });
    var extra = Object.keys(r.fields).filter(function (k) { return !known[k] && hasVal(r.fields[k]); });
    if (extra.length) {
      form.appendChild(el('h4', { class: 'edit-sec', text: 'Other details (older form, read-only)' }));
      form.appendChild(el('dl', { class: 'dl' }, extra.map(function (k) { var v = r.fields[k]; return row(k.replace(/_/g, ' '), Array.isArray(v) ? v.join(', ') : v); })));
    }

    var note = el('p', { class: 'save-note', role: 'status' });
    var save = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save changes' });
    var cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: 'Cancel' });
    cancel.addEventListener('click', function () { openDrawer(r, null); });
    form.appendChild(el('div', { class: 'edit-actions' }, [save, cancel, note]));

    function fail(name, msg, onOther) {
      if (!errs[name]) return null;
      errs[name].textContent = msg;
      var c = ctl[name]; if (!c) return null;
      var target = onOther && c.other ? c.other : (c.input || c.select);
      if (target) target.setAttribute('aria-invalid', 'true');
      return onOther && c.other ? c.other : c.focusEl;
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var first = null;
      Object.keys(errs).forEach(function (k) { errs[k].textContent = ''; });
      state.form.fields.forEach(function (f) {
        var c = ctl[f.name]; if (!c || c.file) return;
        var val = c.get(), msg = '', onOther = false;
        var empty = Array.isArray(val) ? !val.length : !String(val).trim();
        var otherOn = c.other && (Array.isArray(val) ? val.indexOf('Other') !== -1 : val === 'Other');
        if (empty && f.required) msg = f.type === 'checkbox' ? 'Select at least one option.' : f.label + ' is required.';
        else if (otherOn && !c.other.value.trim()) { msg = 'Please specify the "Other" value.'; onOther = true; }
        else if (!empty && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) msg = 'Please enter a valid email address.';
        else if (!empty && f.type === 'tel' && !/^\+?[0-9 ()\-]{7,20}$/.test(val.trim())) msg = 'Please enter a valid phone number.';
        else if (!empty && f.format === 'cnic' && val.replace(/\D/g, '').length !== 13) msg = 'Please enter a valid 13-digit CNIC, e.g. 12345-1234567-1.';
        if (msg) { var fe = fail(f.name, msg, onOther); first = first || fe; }
      });
      if (first) { first.focus(); note.className = 'save-note err'; note.textContent = 'Please correct the highlighted fields.'; return; }

      var fd = new FormData();
      fd.append('id', r.id);
      Object.keys(ctl).forEach(function (k) {
        var c = ctl[k]; if (c.file) return;
        var val = c.get();
        if (Array.isArray(val)) val.forEach(function (x) { fd.append(k + '[]', x); }); else fd.append(k, val);
        if (c.other) fd.append(k + '_other', c.other.hidden ? '' : c.other.value);
      });
      Object.keys(newFiles).forEach(function (k) { fd.append(k, newFiles[k]); });
      Object.keys(removeFiles).forEach(function (k) { fd.append('remove_' + k, '1'); });
      save.disabled = true; cancel.disabled = true; note.className = 'save-note'; note.textContent = 'Saving…';
      postForm('update', fd).then(function () {
        return load().then(function () {
          var fresh = findRecord(r.id);
          if (fresh) openDrawer(fresh, null, 'view', 'Changes saved.'); else closeDrawer();
          toast('Changes saved');
        });
      }).catch(function (er) {
        save.disabled = false; cancel.disabled = false;
        note.className = 'save-note err'; note.textContent = er.message;
        var fe = null;
        if (er.errors) Object.keys(er.errors).forEach(function (k) { var x = fail(k, er.errors[k], /Other/.test(er.errors[k])); fe = fe || x; });
        if (fe) fe.focus();
      });
    });

    b.appendChild(form);
    setTimeout(function () { var c = ctl[state.form.name_field]; c = c ? c.focusEl : form.querySelector('input:not([type=file]),select,textarea'); if (c) c.focus(); }, 60);
  }

  /* ---------- delete ---------- */
  var confirmEl = null;
  function confirmDelete(r, fromEl) {
    closeConfirm();
    var returnTo = fromEl || document.activeElement;
    var title = el('h2', { id: 'confirmTitle', text: 'Delete this submission?' });
    var msg = el('p', null, ['This will permanently delete ', el('strong', { text: nameOf(r) }), ' (', el('span', { class: 'mono', text: r.id }), ') and all uploaded files (photo, B Form). This cannot be undone.']);
    var err = el('p', { class: 'save-note err', role: 'alert' });
    var cancel = el('button', { type: 'button', class: 'btn btn-ghost', text: 'Cancel' });
    var ok = el('button', { type: 'button', class: 'btn btn-danger' }, [icon('trash'), 'Delete permanently']);
    var box = el('div', { class: 'confirm', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'confirmTitle' }, [
      el('div', { class: 'confirm-ico', 'aria-hidden': 'true' }, [icon('trash')]), title, msg, err,
      el('div', { class: 'confirm-actions' }, [cancel, ok])
    ]);
    confirmEl = el('div', { class: 'confirm-backdrop' }, [box]);
    confirmEl.returnTo = returnTo;
    body.appendChild(confirmEl);
    cancel.addEventListener('click', closeConfirm);
    confirmEl.addEventListener('click', function (e) { if (e.target === confirmEl) closeConfirm(); });
    ok.addEventListener('click', function () {
      ok.disabled = true; cancel.disabled = true; err.textContent = '';
      var fd = new FormData(); fd.append('id', r.id);
      postForm('delete', fd).then(function () {
        state.records = state.records.filter(function (x) { return x.id !== r.id; });
        if (confirmEl) confirmEl.returnTo = null;
        closeConfirm();
        if (!$('drawer').hidden) { lastFocus = null; closeDrawer(); }
        render(); stats();
        toast('Submission deleted');
        var s = $('search'); if (s) s.focus();
      }).catch(function (er) { ok.disabled = false; cancel.disabled = false; err.textContent = er.message; });
    });
    cancel.focus();
  }
  function closeConfirm() {
    if (!confirmEl) return;
    var back = confirmEl.returnTo;
    confirmEl.parentNode.removeChild(confirmEl); confirmEl = null;
    if (back && back.focus && document.contains(back)) back.focus();
  }

  function closeDrawer() {
    if ($('drawer').hidden) return;
    $('drawer').hidden = true; $('drawerBackdrop').hidden = true;
    document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
    else if ($('search')) $('search').focus();
  }

  /* ---------- sidebar (mobile) ---------- */
  function setMenu(open) {
    $('sidebar').classList.toggle('open', open);
    $('sideOverlay').hidden = !open;
    $('menuBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  /* ---------- wire up ---------- */
  $('menuBtn').addEventListener('click', function () { setMenu(!$('sidebar').classList.contains('open')); });
  $('sideOverlay').addEventListener('click', function () { setMenu(false); });
  if (!FORM || !$('tbody')) {                                 // content tab (old page in a frame): menu only
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setMenu(false); });
    return;
  }
  $('search').addEventListener('input', function (e) { state.query = e.target.value; render(); });
  $('statusFilter').addEventListener('change', function (e) { state.status = e.target.value; render(); });
  $('refreshBtn').addEventListener('click', load);
  $('drawerClose').addEventListener('click', closeDrawer);
  $('drawerBackdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) {
    if (confirmEl) {                                          // delete confirmation is on top
      if (e.key === 'Escape') { e.preventDefault(); closeConfirm(); return; }
      if (e.key === 'Tab') {
        var cb = confirmEl.querySelectorAll('button:not([disabled])');
        if (cb.length) { var i = Array.prototype.indexOf.call(cb, document.activeElement); e.preventDefault(); cb[(i + (e.shiftKey ? cb.length - 1 : 1)) % cb.length].focus(); }
      }
      return;
    }
    if (e.key === 'Escape') { closeDrawer(); setMenu(false); }
    if (e.key === 'Tab' && !$('drawer').hidden) {            // keep focus inside the drawer
      var f = $('drawer').querySelectorAll('button:not([disabled]),a[href],select,input:not(.sr-file),textarea,[tabindex]:not([tabindex="-1"])');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  load();
})();
