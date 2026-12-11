/* TTT Global Services - admin dashboard (vanilla JS, no inline code: strict CSP) */
(function () {
  'use strict';
  var body = document.body;
  if (!body.classList.contains('dash')) return;

  var CSRF = body.getAttribute('data-csrf');
  var FORM = body.getAttribute('data-form');
  var $ = function (id) { return document.getElementById(id); };

  var state = { form: null, statuses: {}, records: [], query: '', status: '', sortKey: 'created_at', sortDir: 'desc' };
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
  function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.round(b / 1024) + ' KB'; }
  function nameOf(r) { var f = state.form.name_field; return (f && r.fields[f]) || '(no name)'; }
  function photoOf(r) { var k = Object.keys(r.files || {}); return k.length ? r.files[k[0]] : null; }
  var ICONS = {
    edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
    trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m5 5v6m4-6v6'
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
  }

  function columns() {
    var cols = [
      { key: 'photo', label: 'Photo', sortable: false },
      { key: 'id', label: 'Submission ID' },
      { key: 'name', label: 'Name' }
    ];
    (state.form.table_fields || []).forEach(function (f) {
      var def = state.form.fields.filter(function (x) { return x.name === f; })[0];
      cols.push({ key: 'f:' + f, label: def ? def.label : f });
    });
    cols.push({ key: 'created_at', label: 'Submitted' }, { key: 'status', label: 'Status' }, { key: 'actions', label: 'Actions', sortable: false });
    return cols;
  }

  function sortValue(r, key) {
    if (key === 'name') return nameOf(r).toLowerCase();
    if (key.indexOf('f:') === 0) return String(r.fields[key.slice(2)] || '').toLowerCase();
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
    var list = state.records.filter(function (r) {
      if (state.status && r.status !== state.status) return false;
      if (!q) return true;
      var hay = [r.id, r.status, r.created_at].concat(Object.keys(r.fields).map(function (k) { return r.fields[k]; })).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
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
        } else if (c.key === 'id') td.appendChild(el('span', { class: 'mono', text: r.id }));
        else if (c.key === 'name') td.appendChild(el('span', { class: 'name', text: nameOf(r) }));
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
        else td.textContent = r.fields[c.key.slice(2)] || '—';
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

    // photos (every photo-type field)
    state.form.fields.filter(function (f) { return f.type === 'photo'; }).forEach(function (f) {
      var p = r.files[f.name];
      b.appendChild(el('h3', { class: 'section-title', text: f.label }));
      if (!p) { b.appendChild(el('p', { class: 'save-note', text: 'No photo uploaded.' })); return; }
      b.appendChild(el('div', { class: 'photo-card' }, [
        el('img', { src: p.url, alt: f.label + ' of ' + nameOf(r) }),
        el('div', { class: 'photo-actions' }, [
          el('a', { class: 'btn btn-ghost', href: p.url, target: '_blank', rel: 'noopener', text: 'View full size' }),
          el('a', { class: 'btn btn-primary', href: p.download, text: 'Download' }),
          el('small', { text: (p.width ? p.width + '×' + p.height + ' · ' : '') + fmtSize(p.size) })
        ])
      ]));
    });

    // all submitted fields (schema order, then any extra keys from older versions of the form)
    b.appendChild(el('h3', { class: 'section-title', text: 'Submitted details' }));
    var dl = el('dl', { class: 'dl' });
    var shown = {};
    state.form.fields.forEach(function (f) {
      if (f.type === 'photo') return;
      shown[f.name] = true;
      var v = r.fields[f.name];
      var link = v && f.type === 'email' ? 'mailto:' + v : v && f.type === 'tel' ? 'tel:' + String(v).replace(/[^\d+]/g, '') : null;
      dl.appendChild(row(f.label, v, link));
    });
    Object.keys(r.fields).forEach(function (k) { if (!shown[k]) dl.appendChild(row(k, r.fields[k])); });
    b.appendChild(dl);

    // submission info
    var d = fmtDate(r.created_at);
    b.appendChild(el('h3', { class: 'section-title', text: 'Submission' }));
    var info = el('dl', { class: 'dl' });
    info.appendChild(row('Submission ID', r.id));
    info.appendChild(row('Submitted on', d.date + ', ' + d.time));
    info.appendChild(row('Exact timestamp', r.created_at));
    if (r.updated_at) { var u = fmtDate(r.updated_at); info.appendChild(row('Last edited', u.date + ', ' + u.time)); }
    info.appendChild(row('IP address', (r.meta || {}).ip || ''));
    info.appendChild(row('Device / browser', (r.meta || {}).user_agent || ''));
    b.appendChild(info);

    // status
    b.appendChild(el('h3', { class: 'section-title', text: 'Status' }));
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
  function renderEdit(r, b) {
    $('drawerTitle').textContent = 'Edit · ' + nameOf(r);
    var form = el('form', { class: 'edit-form', novalidate: 'novalidate' });
    var inputs = {}, errs = {}, newPhotos = {};

    function fieldWrap(f, control) {
      var id = 'ed-' + f.name;
      control.id = id;
      var err = el('p', { class: 'field-err', id: id + '-err', role: 'alert' });
      errs[f.name] = err;
      control.setAttribute('aria-describedby', id + '-err');
      return el('div', { class: 'field' + (f.width === 'half' ? ' half' : '') }, [
        el('label', { for: id }, [f.label, f.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null]),
        control, err
      ]);
    }

    state.form.fields.forEach(function (f) {
      if (f.type === 'photo') {
        var cur = r.files[f.name];
        var img = el('img', { class: 'edit-photo-img', alt: f.label, src: cur ? cur.thumb : '' });
        if (!cur) img.hidden = true;
        var file = el('input', { type: 'file', accept: f.accept || 'image/jpeg,image/png,image/webp', class: 'sr-file', tabindex: '-1', 'aria-hidden': 'true' });
        var pick = el('button', { type: 'button', class: 'btn btn-ghost', text: cur ? 'Replace photo' : 'Upload photo', 'aria-describedby': 'ed-' + f.name + '-err' });
        pick.addEventListener('click', function () { file.click(); });
        var undo = el('button', { type: 'button', class: 'btn btn-link', text: 'Keep current photo', hidden: 'hidden' });
        var hint = el('small', { class: 'edit-photo-hint', text: cur ? 'Leave as is to keep the current photo. JPG, PNG or WEBP, up to ' + (f.max_mb || 5) + ' MB.' : 'JPG, PNG or WEBP, up to ' + (f.max_mb || 5) + ' MB.' });
        var wrap = fieldWrap(f, file);
        wrap.removeChild(wrap.querySelector('label'));
        wrap.insertBefore(el('span', { class: 'field-label' }, [f.label, f.required ? el('span', { class: 'req', 'aria-hidden': 'true', text: ' *' }) : null]), wrap.firstChild);
        wrap.insertBefore(el('div', { class: 'edit-photo' }, [img, el('div', { class: 'edit-photo-side' }, [el('div', { class: 'edit-photo-btns' }, [pick, undo]), hint])]), file);
        file.addEventListener('change', function () {
          errs[f.name].textContent = '';
          var fl = file.files && file.files[0];
          if (!fl) return;
          var max = (f.max_mb || 5) * 1048576;
          if (['image/jpeg', 'image/png', 'image/webp'].indexOf(fl.type) === -1) { errs[f.name].textContent = 'Please choose a JPG, PNG or WEBP image.'; file.value = ''; return; }
          if (fl.size > max) { errs[f.name].textContent = 'The photo is too large. Maximum size is ' + (f.max_mb || 5) + ' MB.'; file.value = ''; return; }
          newPhotos[f.name] = fl;
          if (img.dataset.blob) URL.revokeObjectURL(img.dataset.blob);
          img.dataset.blob = URL.createObjectURL(fl); img.src = img.dataset.blob; img.hidden = false;
          hint.textContent = 'New photo: ' + fl.name + ' (' + fmtSize(fl.size) + ')';
          if (cur) undo.hidden = false;
        });
        undo.addEventListener('click', function () {
          delete newPhotos[f.name]; file.value = '';
          if (img.dataset.blob) { URL.revokeObjectURL(img.dataset.blob); delete img.dataset.blob; }
          img.src = cur.thumb; undo.hidden = true;
          hint.textContent = 'Leave as is to keep the current photo. JPG, PNG or WEBP, up to ' + (f.max_mb || 5) + ' MB.';
          errs[f.name].textContent = '';
        });
        form.appendChild(wrap);
        return;
      }
      var v = r.fields[f.name] == null ? '' : String(r.fields[f.name]);
      var c;
      if (f.type === 'textarea') c = el('textarea', { rows: String(f.rows || 4) });
      else if (f.type === 'select' || f.type === 'radio') {
        c = el('select');
        c.appendChild(el('option', { value: '', text: f.required ? 'Select…' : '—' }));
        (f.options || []).forEach(function (o) { c.appendChild(el('option', { value: String(o), text: String(o) })); });
      } else c = el('input', { type: f.type === 'tel' ? 'tel' : f.type === 'email' ? 'email' : f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text' });
      if (f.placeholder) c.setAttribute('placeholder', f.placeholder);
      if (f.max && ['text', 'textarea', 'email', 'tel'].indexOf(f.type) !== -1) c.setAttribute('maxlength', String(f.max));
      if (f.required) c.setAttribute('aria-required', 'true');
      c.value = v;
      c.addEventListener('input', function () { errs[f.name].textContent = ''; c.removeAttribute('aria-invalid'); });
      inputs[f.name] = c;
      form.appendChild(fieldWrap(f, c));
    });

    // keep values of fields that are no longer part of the form (read-only)
    Object.keys(r.fields).forEach(function (k) {
      if (!state.form.fields.some(function (f) { return f.name === k; })) form.appendChild(el('dl', { class: 'dl' }, [row(k, r.fields[k])]));
    });

    var note = el('p', { class: 'save-note', role: 'status' });
    var save = el('button', { class: 'btn btn-primary', type: 'submit', text: 'Save changes' });
    var cancel = el('button', { class: 'btn btn-ghost', type: 'button', text: 'Cancel' });
    cancel.addEventListener('click', function () { openDrawer(r, null); });
    form.appendChild(el('div', { class: 'edit-actions' }, [save, cancel, note]));

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var first = null;
      Object.keys(errs).forEach(function (k) { errs[k].textContent = ''; });
      state.form.fields.forEach(function (f) {
        var c = inputs[f.name]; if (!c) return;
        var val = c.value.trim(), msg = '';
        if (!val && f.required) msg = f.label + ' is required.';
        else if (val && f.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) msg = 'Please enter a valid email address.';
        else if (val && f.type === 'tel' && !/^\+?[0-9 ()\-]{7,20}$/.test(val)) msg = 'Please enter a valid phone number.';
        if (msg) { errs[f.name].textContent = msg; c.setAttribute('aria-invalid', 'true'); first = first || c; }
      });
      if (first) { first.focus(); note.className = 'save-note err'; note.textContent = 'Please correct the highlighted fields.'; return; }

      var fd = new FormData();
      fd.append('id', r.id);
      Object.keys(inputs).forEach(function (k) { fd.append(k, inputs[k].value); });
      Object.keys(newPhotos).forEach(function (k) { fd.append(k, newPhotos[k]); });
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
        if (er.errors) Object.keys(er.errors).forEach(function (k) { if (errs[k]) { errs[k].textContent = er.errors[k]; if (inputs[k]) inputs[k].setAttribute('aria-invalid', 'true'); } });
      });
    });

    b.appendChild(form);
    setTimeout(function () { var c = inputs[state.form.name_field] || form.querySelector('input:not([type=file]),select,textarea'); if (c) c.focus(); }, 60);
  }

  /* ---------- delete ---------- */
  var confirmEl = null;
  function confirmDelete(r, fromEl) {
    closeConfirm();
    var returnTo = fromEl || document.activeElement;
    var title = el('h2', { id: 'confirmTitle', text: 'Delete this submission?' });
    var msg = el('p', null, ['This will permanently delete ', el('strong', { text: nameOf(r) }), ' (', el('span', { class: 'mono', text: r.id }), ') and the uploaded photo. This cannot be undone.']);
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
