/*!
 * TTT Global Services - student testimonial videos.
 * Renders every <div data-ttt-testimonials="page|strip"> from /api/testimonials.php (YouTube playlist feed)
 * and plays the videos in an on-site lightbox. Works with the Next.js static export: waits for React hydration
 * and re-mounts after client-side navigation.
 *
 *   data-ttt-testimonials="page"                          full page: filter tabs + Videos group + Shorts group
 *   data-ttt-testimonials="strip" data-kind="short|video|any" data-limit="4"   compact showcase row
 */
(function () {
  'use strict';
  if (window.__tttTestimonials) { window.__tttTestimonials.scan(); return; }

  var API = '/api/testimonials.php';
  var SNAPSHOT = '/data/testimonials-snapshot.json';
  var REG_URL = '/training/#registration';
  var WA_URL = 'https://wa.me/923232727100?text=' + encodeURIComponent('Assalamu Alaikum, I would like to join the Chinese language course.');
  var PLAYLIST_FALLBACK = 'https://www.youtube.com/playlist?list=PLZPYfGkdoEEk';

  var CSS = [
    '.ttm-root{color:#151d2d}',
    '.ttm-note{text-align:center;color:#6b7280;font-size:15px;padding:40px 16px}',
    '.ttm-note a{color:#e1000a;font-weight:600;text-decoration:underline}',
    /* tabs */
    '.ttm-tabs{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:0 0 40px}',
    '.ttm-tab{appearance:none;cursor:pointer;border:1px solid #e5e7eb;background:#fff;color:#374151;font:inherit;font-size:14px;font-weight:600;line-height:1;padding:11px 20px;border-radius:999px;transition:background .2s,color .2s,border-color .2s,box-shadow .2s}',
    '.ttm-tab:hover{border-color:#e1000a;color:#e1000a}',
    '.ttm-tab[aria-pressed="true"]{background:#e1000a;border-color:#e1000a;color:#fff;box-shadow:0 12px 22px -12px rgba(225,0,10,.75)}',
    '.ttm-tab span{margin-left:7px;font-weight:500;opacity:.75}',
    '.ttm-tab:focus-visible,.ttm-btn:focus-visible,.ttm-card a:focus-visible,.ttm-lb button:focus-visible,.ttm-lb a:focus-visible{outline:3px solid #ffdf20;outline-offset:2px}',
    /* groups + grids */
    '.ttm-group{margin:0 0 56px}',
    '.ttm-group[hidden]{display:none}',
    '.ttm-gh{display:flex;align-items:center;gap:12px;margin:0 0 22px;font-size:22px;font-weight:700;color:#151d2d}',
    '.ttm-gh::before{content:"";width:4px;height:24px;border-radius:2px;background:#e1000a}',
    '.ttm-gh small{font-size:14px;font-weight:500;color:#6b7280}',
    '.ttm-grid{display:grid;gap:24px}',
    '.ttm-grid-v{grid-template-columns:repeat(auto-fill,minmax(min(100%,330px),1fr))}',
    '.ttm-grid-s{grid-template-columns:repeat(4,minmax(0,1fr))}',
    '@media (max-width:1023px){.ttm-grid-s{grid-template-columns:repeat(3,minmax(0,1fr))}}',
    '@media (max-width:767px){.ttm-grid-s{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.ttm-grid{gap:18px}.ttm-gh{font-size:19px}}',
    /* strip (home / training): horizontal snap row on phones */
    '@media (max-width:767px){.ttm-strip{display:flex;overflow-x:auto;gap:14px;margin:0 -16px;padding:4px 16px 14px;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch;scrollbar-width:none}.ttm-strip::-webkit-scrollbar{display:none}.ttm-strip .ttm-card{flex:0 0 66%;scroll-snap-align:start}.ttm-strip.ttm-strip-v .ttm-card{flex-basis:84%}}',
    /* card */
    '.ttm-card{display:flex;flex-direction:column;min-width:0;background:#fff;border:1px solid #edf0f4;border-radius:18px;overflow:hidden;box-shadow:0 1px 2px rgba(21,29,45,.04),0 12px 28px -18px rgba(21,29,45,.28);transition:transform .25s ease,box-shadow .25s ease}',
    '.ttm-card:hover{transform:translateY(-4px);box-shadow:0 2px 4px rgba(21,29,45,.05),0 24px 40px -20px rgba(21,29,45,.38)}',
    '.ttm-thumb{position:relative;display:block;overflow:hidden;background:#151d2d;aspect-ratio:16/9}',
    '.ttm-card-s .ttm-thumb{aspect-ratio:9/16}',
    '.ttm-thumb img{position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;transition:transform .5s ease}',
    '.ttm-card:hover .ttm-thumb img{transform:scale(1.045)}',
    '.ttm-thumb::after{content:"";position:absolute;left:0;right:0;bottom:0;height:42%;background:linear-gradient(to top,rgba(10,14,24,.55),rgba(10,14,24,0));pointer-events:none}',
    '.ttm-play{position:absolute;z-index:2;top:50%;left:50%;width:62px;height:62px;margin:-31px 0 0 -31px;border-radius:50%;background:rgba(225,0,10,.94);box-shadow:0 12px 26px -8px rgba(225,0,10,.85),0 0 0 6px rgba(255,255,255,.28);display:flex;align-items:center;justify-content:center;transition:transform .25s ease,background .25s}',
    '.ttm-card:hover .ttm-play{transform:scale(1.1);background:#e1000a}',
    '.ttm-play svg{width:24px;height:24px;margin-left:3px;fill:#fff}',
    '.ttm-card-s .ttm-play{width:52px;height:52px;margin:-26px 0 0 -26px}',
    '.ttm-badge{position:absolute;z-index:2;top:12px;left:12px;padding:5px 11px;border-radius:999px;background:rgba(21,29,45,.78);color:#fff;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;backdrop-filter:blur(4px)}',
    '.ttm-body{display:flex;flex-direction:column;flex:1;padding:18px 20px 20px}',
    '.ttm-title{margin:0 0 8px;font-size:17px;font-weight:700;line-height:1.35;color:#151d2d;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}',
    '.ttm-title a{color:inherit;text-decoration:none}',
    '.ttm-title a:hover{color:#e1000a}',
    '.ttm-ex{margin:0 0 14px;font-size:14px;line-height:1.6;color:#4b5563;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden}',
    '.ttm-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;margin-top:auto;padding-top:12px;border-top:1px solid #f0f2f5;font-size:12.5px;color:#6b7280}',
    '.ttm-meta b{margin-left:auto;color:#e1000a;font-weight:700}',
    '.ttm-card-s .ttm-body{padding:14px 14px 16px}',
    '.ttm-card-s .ttm-title{font-size:15px;-webkit-line-clamp:3;line-clamp:3}',
    '.ttm-card-s .ttm-ex{font-size:13px;-webkit-line-clamp:3;line-clamp:3}',
    '@media (max-width:767px){.ttm-card-s .ttm-title{font-size:14px}.ttm-card-s .ttm-ex{display:none}.ttm-card-s .ttm-meta b{display:none}.ttm-play{width:54px;height:54px;margin:-27px 0 0 -27px}.ttm-card-s .ttm-play{width:46px;height:46px;margin:-23px 0 0 -23px}.ttm-badge{top:9px;left:9px}}',
    /* buttons */
    'a.ttm-btn,button.ttm-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:11px 22px;border-radius:10px;border:2px solid transparent;font:inherit;font-size:14px;font-weight:600;line-height:1.2;text-decoration:none;cursor:pointer;transition:background .2s,color .2s,border-color .2s,transform .2s}',
    '.ttm-btn:hover{transform:translateY(-1px)}',
    '.ttm-btn-red{background:#e1000a;color:#fff}.ttm-btn-red:hover{background:#b80008}',
    '.ttm-btn-line{background:#fff;color:#151d2d;border-color:#d7dce3}.ttm-btn-line:hover{border-color:#e1000a;color:#e1000a}',
    '.ttm-btn-wa{background:#fff;color:#128c4a;border-color:#bfe6d0}.ttm-btn-wa:hover{background:#128c4a;border-color:#128c4a;color:#fff}',
    '.ttm-btn svg{width:16px;height:16px;flex:none;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    /* lightbox */
    '.ttm-lb{position:fixed;top:0;left:0;right:0;bottom:0;z-index:100000;display:none;align-items:center;justify-content:center;padding:16px}',
    '.ttm-lb[data-open]{display:flex}',
    '.ttm-lb-bg{position:absolute;top:0;left:0;right:0;bottom:0;background:rgba(9,13,22,.86);-webkit-backdrop-filter:blur(5px);backdrop-filter:blur(5px)}',
    '.ttm-lb-dlg{position:relative;display:flex;flex-direction:column;width:min(960px,100%,calc((100vh - 250px)*1.7778 + 2px));min-width:min(100%,340px);max-height:calc(100vh - 32px);background:#fff;border-radius:20px;overflow:hidden;box-shadow:0 40px 90px -20px rgba(0,0,0,.7)}',
    '.ttm-lb-media{display:flex;justify-content:center;background:#000;flex:none}',
    '.ttm-lb-frame{position:relative;width:100%;aspect-ratio:16/9;background:#000}',
    '.ttm-lb-frame iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}',
    '.ttm-lb-info{padding:22px 26px 24px;overflow-y:auto;overscroll-behavior:contain;min-height:0}',
    '.ttm-lb-kicker{display:inline-block;margin:0 0 8px;padding:4px 11px;border-radius:999px;background:#fde8e9;color:#e1000a;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase}',
    '.ttm-lb-title{margin:0 40px 6px 0;font-size:21px;font-weight:700;line-height:1.35;color:#151d2d}',
    '.ttm-lb-meta{margin:0 0 14px;font-size:13px;color:#6b7280}',
    '.ttm-lb-desc{margin:0 0 20px;font-size:14.5px;line-height:1.7;color:#374151;white-space:pre-line;overflow-wrap:anywhere}',
    '.ttm-lb-actions{display:flex;flex-wrap:wrap;gap:10px}',
    '.ttm-lb-nav{display:flex;gap:8px;margin-left:auto}',
    '.ttm-lb-nav button{width:42px;padding:0;height:42px}',
    '.ttm-lb-close{position:absolute;z-index:5;top:12px;right:12px;width:40px;height:40px;padding:0;border:0;border-radius:50%;background:rgba(21,29,45,.82);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:background .2s}',
    '.ttm-lb-close:hover{background:#e1000a}',
    '.ttm-lb-close svg{flex:none;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round}',
    /* vertical (Shorts) lightbox */
    '.ttm-lb.is-vert .ttm-lb-dlg{flex-direction:row;width:min(880px,100%);min-width:0}',
    '.ttm-lb.is-vert .ttm-lb-media{width:auto}',
    '.ttm-lb.is-vert .ttm-lb-frame{width:auto;height:min(calc(100vh - 32px),760px);aspect-ratio:9/16}',
    '.ttm-lb.is-vert .ttm-lb-info{flex:1;padding-top:30px}',
    '.ttm-lb.is-vert .ttm-lb-close{background:rgba(21,29,45,.82)}',
    '@media (max-width:767px){.ttm-lb{padding:10px}.ttm-lb-dlg{width:100%!important;min-width:0;max-height:calc(100vh - 20px);border-radius:16px}.ttm-lb-info{padding:16px 16px 18px}.ttm-lb-title{font-size:17px}.ttm-lb.is-vert .ttm-lb-dlg{flex-direction:column}.ttm-lb.is-vert .ttm-lb-frame{height:min(60vh,520px)}.ttm-lb.is-vert .ttm-lb-info{padding-top:16px}.ttm-lb-actions .ttm-btn{flex:1 1 140px}.ttm-lb-nav{margin:0 auto;width:100%;justify-content:center}.ttm-lb-nav button{flex:1;width:auto}}',
    'html.ttm-lock,html.ttm-lock body{overflow:hidden}',
    '@media (prefers-reduced-motion:reduce){.ttm-card,.ttm-thumb img,.ttm-play,.ttm-btn{transition:none}.ttm-card:hover{transform:none}.ttm-card:hover .ttm-thumb img{transform:none}}'
  ].join('');

  var dataPromise = null;
  var lb = null;
  var lastFocus = null;

  /* ---------- tiny helpers ---------- */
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
  var NS = 'http://www.w3.org/2000/svg';
  function svg(paths, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    paths.forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    return s;
  }
  var ICON_PLAY = 'M8 5.14v13.72a1 1 0 0 0 1.5.86l11.04-6.86a1 1 0 0 0 0-1.72L9.5 4.28A1 1 0 0 0 8 5.14z';
  function watchUrl(v) { return 'https://www.youtube.com/watch?v=' + v.id; }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso + 'T00:00:00Z');
    if (isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); } catch (e) { return iso; }
  }
  function fmtViews(n) { return n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K views' : n + ' views'; }

  /* ---------- hydration-safe mounting (same approach as ttt-forms.js) ---------- */
  function isHydrated(node) {
    for (var k in node) { if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0) return true; }
    return false;
  }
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
    Array.prototype.forEach.call(document.querySelectorAll('[data-ttt-testimonials]:not([data-ttt-state])'), function (n) { whenHydrated(n, mount); });
  }

  /* ---------- data ---------- */
  function load() {
    if (dataPromise) return dataPromise;
    function get(url) { return fetch(url, { headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }); }
    dataPromise = get(API).catch(function () { return get(SNAPSHOT); }).then(function (j) {
      if (!j || !j.videos || !j.videos.length) throw new Error('empty');
      return j;
    });
    dataPromise.catch(function () { dataPromise = null; });
    return dataPromise;
  }

  /* ---------- cards ---------- */
  function thumb(v) {
    var img = el('img', { alt: '', loading: 'lazy', decoding: 'async', width: v.vertical ? 405 : 1280, height: v.vertical ? 720 : 720,
      src: 'https://i.ytimg.com/vi/' + v.id + '/hq720.jpg' });
    var tried = false;
    img.addEventListener('error', function () {
      if (tried) return; tried = true;
      img.src = 'https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg';
    });
    img.addEventListener('load', function () {                  // YouTube answers 404 placeholders (120px wide) for missing sizes
      if (!tried && img.naturalWidth && img.naturalWidth < 200) { tried = true; img.src = 'https://i.ytimg.com/vi/' + v.id + '/hqdefault.jpg'; }
    });
    return img;
  }

  function card(v, list) {
    var open = function (e) {
      if (e && (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1)) return;   // let "open in new tab" work
      e.preventDefault();
      openLightbox(list, list.indexOf(v), e.currentTarget);
    };
    var thumbA = el('a', { class: 'ttm-thumb', href: watchUrl(v), 'aria-label': 'Play video: ' + v.title }, [
      thumb(v),
      el('span', { class: 'ttm-badge', text: v.vertical ? 'Short' : 'Video' }),
      el('span', { class: 'ttm-play', 'aria-hidden': 'true' }, [svg([ICON_PLAY])])
    ]);
    thumbA.addEventListener('click', open);
    var titleA = el('a', { href: watchUrl(v), text: v.shortTitle || v.title });
    titleA.addEventListener('click', open);
    var meta = [fmtDate(v.published), v.views ? fmtViews(v.views) : ''].filter(Boolean);
    return el('article', { class: 'ttm-card ' + (v.vertical ? 'ttm-card-s' : 'ttm-card-v') }, [
      thumbA,
      el('div', { class: 'ttm-body' }, [
        el('h3', { class: 'ttm-title', title: v.title }, [titleA]),
        v.excerpt ? el('p', { class: 'ttm-ex', text: v.excerpt }) : null,
        el('div', { class: 'ttm-meta' }, meta.map(function (m) { return el('span', { text: m }); }).concat([el('b', { text: 'Watch now' })]))
      ])
    ]);
  }

  /* ---------- lightbox player ---------- */
  function buildLightbox() {
    var closeBtn = el('button', { type: 'button', class: 'ttm-lb-close', 'aria-label': 'Close video' }, [svg(['M18 6 6 18', 'm6 6 12 12'])]);
    var media = el('div', { class: 'ttm-lb-media' }, [el('div', { class: 'ttm-lb-frame' })]);
    var kicker = el('span', { class: 'ttm-lb-kicker' });
    var title = el('h3', { class: 'ttm-lb-title', id: 'ttm-lb-title' });
    var meta = el('p', { class: 'ttm-lb-meta' });
    var desc = el('p', { class: 'ttm-lb-desc' });
    var yt = el('a', { class: 'ttm-btn ttm-btn-line', target: '_blank', rel: 'noopener noreferrer', href: PLAYLIST_FALLBACK }, [
      svg(['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6']), 'Watch on YouTube']);
    var reg = el('a', { class: 'ttm-btn ttm-btn-red', href: REG_URL }, ['Register Now']);
    var wa = el('a', { class: 'ttm-btn ttm-btn-wa', target: '_blank', rel: 'noopener noreferrer', href: WA_URL }, ['WhatsApp Us']);
    var prev = el('button', { type: 'button', class: 'ttm-btn ttm-btn-line', 'aria-label': 'Previous video' }, [svg(['m15 18-6-6 6-6'])]);
    var next = el('button', { type: 'button', class: 'ttm-btn ttm-btn-line', 'aria-label': 'Next video' }, [svg(['m9 18 6-6-6-6'])]);
    var nav = el('div', { class: 'ttm-lb-nav' }, [prev, next]);
    var info = el('div', { class: 'ttm-lb-info' }, [kicker, title, meta, desc, el('div', { class: 'ttm-lb-actions' }, [reg, yt, wa, nav])]);
    var dlg = el('div', { class: 'ttm-lb-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ttm-lb-title' }, [closeBtn, media, info]);
    var bg = el('div', { class: 'ttm-lb-bg' });
    var root = el('div', { class: 'ttm-lb', 'aria-hidden': 'true' }, [bg, dlg]);
    document.body.appendChild(root);

    var s = { root: root, dlg: dlg, media: media, kicker: kicker, title: title, meta: meta, desc: desc, yt: yt, nav: nav, prev: prev, next: next, close: closeBtn, list: [], index: 0 };
    bg.addEventListener('click', closeLightbox);
    closeBtn.addEventListener('click', closeLightbox);
    reg.addEventListener('click', closeLightbox);
    prev.addEventListener('click', function () { step(-1); });
    next.addEventListener('click', function () { step(1); });
    document.addEventListener('keydown', function (e) {
      if (!root.hasAttribute('data-open')) return;
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
      else if (e.key === 'ArrowLeft' && s.list.length > 1) { step(-1); }
      else if (e.key === 'ArrowRight' && s.list.length > 1) { step(1); }
      else if (e.key === 'Tab') {                               // keep focus inside the dialog
        var f = dlg.querySelectorAll('a[href],button:not([disabled])');
        if (!f.length) return;
        var first = f[0], last = f[f.length - 1];
        if (e.shiftKey && (document.activeElement === first || !dlg.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !dlg.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    });
    return s;
  }

  function show(v) {
    var frameWrap = lb.media;
    while (frameWrap.firstChild) frameWrap.removeChild(frameWrap.firstChild);       // removing the iframe also stops playback
    var frame = el('div', { class: 'ttm-lb-frame' }, [el('iframe', {
      src: 'https://www.youtube-nocookie.com/embed/' + v.id + '?autoplay=1&rel=0&modestbranding=1&playsinline=1',
      title: v.title, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true,
      referrerpolicy: 'strict-origin-when-cross-origin'
    })]);
    frameWrap.appendChild(frame);
    lb.root.classList.toggle('is-vert', !!v.vertical);
    lb.kicker.textContent = v.vertical ? 'Student Short' : 'Student Video';
    lb.title.textContent = v.title.replace(/\s+\|\s+/g, ' \u00b7 ');
    lb.meta.textContent = [fmtDate(v.published), v.views ? v.views + ' views' : ''].filter(Boolean).join('  ·  ');
    lb.desc.textContent = v.description || '';
    lb.desc.style.display = v.description ? '' : 'none';
    lb.yt.href = watchUrl(v);
    lb.nav.style.display = lb.list.length > 1 ? '' : 'none';
    lb.dlg.querySelector('.ttm-lb-info').scrollTop = 0;
  }

  function step(d) {
    var n = lb.list.length;
    lb.index = (lb.index + d + n) % n;
    show(lb.list[lb.index]);
  }

  function openLightbox(list, index, trigger) {
    if (!lb) lb = buildLightbox();
    lb.list = list; lb.index = Math.max(0, index);
    lastFocus = trigger || document.activeElement;
    show(list[lb.index]);
    lb.root.setAttribute('data-open', ''); lb.root.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('ttm-lock');
    lb.close.focus();
  }

  function closeLightbox() {
    if (!lb || !lb.root.hasAttribute('data-open')) return;
    lb.root.removeAttribute('data-open'); lb.root.setAttribute('aria-hidden', 'true');
    while (lb.media.firstChild) lb.media.removeChild(lb.media.firstChild);
    document.documentElement.classList.remove('ttm-lock');
    if (lastFocus && document.contains(lastFocus) && lastFocus.focus) lastFocus.focus();
  }
  // leaving the page through client-side navigation must not leave a locked body behind
  window.addEventListener('popstate', closeLightbox);

  /* ---------- structured data (VideoObject list) ---------- */
  function injectJsonLd(videos) {
    var old = document.getElementById('ttm-jsonld');
    if (old) old.parentNode.removeChild(old);
    var items = videos.map(function (v, i) {
      return {
        '@type': 'ListItem', position: i + 1,
        item: {
          '@type': 'VideoObject', name: v.title, description: v.excerpt || v.title,
          thumbnailUrl: ['https://i.ytimg.com/vi/' + v.id + '/hq720.jpg'], uploadDate: v.published,
          embedUrl: 'https://www.youtube.com/embed/' + v.id, contentUrl: watchUrl(v)
        }
      };
    });
    var s = el('script', { type: 'application/ld+json', id: 'ttm-jsonld' });
    s.text = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'TTT Global Services - Student Testimonials', itemListElement: items });
    document.head.appendChild(s);
  }

  /* ---------- renderers ---------- */
  function group(title, sub, cls, videos, list, extra) {
    var grid = el('div', { class: 'ttm-grid ' + cls }, videos.map(function (v) { return card(v, list); }));
    return el('section', { class: 'ttm-group', 'data-kind': extra }, [
      el('h2', { class: 'ttm-gh' }, [title, el('small', { text: sub })]), grid
    ]);
  }

  function renderPage(node, data) {
    var vids = data.videos.filter(function (v) { return !v.vertical; });
    var shorts = data.videos.filter(function (v) { return v.vertical; });
    node.innerHTML = '';
    node.classList.remove('tms-ph'); node.classList.add('ttm-root');
    var list = vids.concat(shorts);                              // prev / next follows the on-screen order
    var groups = [];
    if (vids.length) groups.push(group('Videos', vids.length + (vids.length === 1 ? ' video' : ' videos'), 'ttm-grid-v', vids, list, 'video'));
    if (shorts.length) groups.push(group('Shorts', shorts.length + (shorts.length === 1 ? ' short' : ' shorts'), 'ttm-grid-s', shorts, list, 'short'));
    if (vids.length && shorts.length) {
      var tabs = el('div', { class: 'ttm-tabs', role: 'group', 'aria-label': 'Filter testimonials' });
      [['all', 'All', list.length], ['video', 'Videos', vids.length], ['short', 'Shorts', shorts.length]].forEach(function (t, i) {
        var b = el('button', { type: 'button', class: 'ttm-tab', 'aria-pressed': i === 0 ? 'true' : 'false' }, [t[1], el('span', { text: String(t[2]) })]);
        b.addEventListener('click', function () {
          Array.prototype.forEach.call(tabs.children, function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
          groups.forEach(function (g) { g.hidden = !(t[0] === 'all' || g.getAttribute('data-kind') === t[0]); });
        });
        tabs.appendChild(b);
      });
      node.appendChild(tabs);
    }
    groups.forEach(function (g) { node.appendChild(g); });
    injectJsonLd(list);
    var m = /^#video=([A-Za-z0-9_-]{11})$/.exec(window.location.hash || '');   // shareable /testimonials/#video=ID
    if (m) {
      for (var i = 0; i < list.length; i++) if (list[i].id === m[1]) { openLightbox(list, i, null); break; }
    }
  }

  function renderStrip(node, data) {
    var kind = node.getAttribute('data-kind') || 'any';
    var limit = parseInt(node.getAttribute('data-limit'), 10) || 4;
    var pool = data.videos.filter(function (v) { return kind === 'any' || (kind === 'short') === !!v.vertical; });
    // real "testimonial" videos first, then the rest (the feed is already newest-first)
    var pick = pool.filter(function (v) { return /testimonial/i.test(v.title); })
      .concat(pool.filter(function (v) { return !/testimonial/i.test(v.title); })).slice(0, limit);
    node.innerHTML = '';
    node.classList.remove('tms-ph'); node.classList.add('ttm-root');
    var allShorts = pick.length > 0 && pick.every(function (v) { return v.vertical; });
    var cols = pick.length >= 4 && allShorts ? 4 : Math.min(pick.length, 3) || 1;
    var grid = el('div', { class: 'ttm-grid ttm-strip ' + (allShorts ? 'ttm-strip-v' : '') });
    grid.style.gridTemplateColumns = 'repeat(' + cols + ',minmax(0,1fr))';
    if (cols < 4 && allShorts) grid.style.maxWidth = (cols * 280 + (cols - 1) * 24) + 'px';
    if (cols < 4 && allShorts) { grid.style.marginLeft = 'auto'; grid.style.marginRight = 'auto'; }
    pick.forEach(function (v) { grid.appendChild(card(v, pick)); });
    node.appendChild(grid);
  }

  function mount(node) {
    node.setAttribute('data-ttt-state', 'loading');
    if (!document.getElementById('ttm-css')) document.head.appendChild(el('style', { id: 'ttm-css', text: CSS }));
    load().then(function (data) {
      if (node.getAttribute('data-ttt-testimonials') === 'strip') renderStrip(node, data); else renderPage(node, data);
      node.setAttribute('data-ttt-state', 'ready');
    }).catch(function () {
      node.setAttribute('data-ttt-state', 'error');
      node.innerHTML = '';
      node.classList.remove('tms-ph'); node.classList.add('ttm-root');
      node.appendChild(el('p', { class: 'ttm-note' }, ['Our testimonial videos could not be loaded right now. You can watch them all on ',
        el('a', { href: PLAYLIST_FALLBACK, target: '_blank', rel: 'noopener noreferrer', text: 'our YouTube channel' }), '.']));
    });
  }

  /* ---------- start ---------- */
  window.__tttTestimonials = { scan: scan };
  var queued = false;
  new MutationObserver(function () {
    if (queued) return; queued = true;
    setTimeout(function () { queued = false; scan(); }, 50);
  }).observe(document.documentElement, { childList: true, subtree: true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scan); else scan();
})();
