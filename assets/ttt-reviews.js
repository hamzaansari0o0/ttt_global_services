/*!
 * TTT Global Services - customer reviews (home page).
 * Adds a "Customer reviews" section right above the footer of the home page:
 *   - rating summary (average, distribution) + list of published reviews with "show more" and filters
 *   - click on a reviewer's photo / name -> pop-up with the big picture, the full review and their other reviews
 *   - "Write a review" form open to everyone (account optional): stars, comment, location, private phone number, optional profile photo (shown as a circle)
 * Data comes from /api/reviews.php (SQLite database). Works with the Next.js static export: the section is added AFTER
 * React has hydrated (so it can never cause a hydration mismatch) and is removed again when the visitor leaves the home page.
 */
(function () {
  'use strict';
  if (window.__tttReviews) { window.__tttReviews.ensure(); return; }

  var API = '/api/reviews.php';
  var PAGE = 6;
  var SERVICES = { training: 'Training', trading: 'Trading', traveling: 'Traveling', general: 'Overall' };
  var SERVICE_FULL = { training: 'Chinese Language Training', trading: 'Import / Export Trading', traveling: 'Travel & Visa', general: 'Overall Experience' };
  var RATING_WORDS = ['', 'Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  var COLORS = ['#c8102e', '#d9480f', '#b7791f', '#2f855a', '#2b6cb0', '#6b46c1', '#b83280', '#0f766e'];
  var SIGNIN = '/signin/?next=' + encodeURIComponent('/?review=1#reviews');

  var CSS = [
    '.rvw{padding:84px 0 96px;background:#fff;color:#151d2d;border-top:1px solid #edf0f4}',
    '.rvw *{box-sizing:border-box}',
    '.rvw-wrap{max-width:1152px;margin:0 auto;padding:0 20px}',
    '@media(min-width:640px){.rvw-wrap{padding:0 28px}}',
    '.rvw-head{max-width:720px;margin:0 auto 48px;text-align:center}',
    '.rvw-badge{display:inline-block;margin-bottom:22px;padding:8px 16px;border-radius:999px;background:#fff1f1;color:#e1000a;font-size:12px;font-weight:700;letter-spacing:.08em}',
    '.rvw-h2{margin:0 0 14px;font-size:clamp(28px,4.6vw,44px);line-height:1.1;letter-spacing:-.02em;font-weight:800;color:#151d2d}',
    '.rvw-h2 span{color:#e1000a}',
    '.rvw-sub{margin:0;color:#4b5563;font-size:clamp(15px,2vw,18px);line-height:1.65}',
    ':where(.rvw,.rvm) button{appearance:none;-webkit-appearance:none;font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit}',
    '.rvw button:focus-visible,.rvm button:focus-visible,.rvm a:focus-visible,.rvm select:focus-visible,.rvm input:focus-visible,.rvm textarea:focus-visible{outline:3px solid #ffdf20;outline-offset:2px}',
    '.rvw-layout{display:grid;gap:28px;align-items:start}',
    '@media(min-width:1024px){.rvw-layout{grid-template-columns:330px minmax(0,1fr);gap:36px}.rvw-summary{position:sticky;top:104px}}',
    /* summary card */
    '.rvw-summary{padding:28px 26px;border-radius:22px;background:#fff;border:1px solid #edf0f4;box-shadow:0 1px 2px rgba(21,29,45,.04),0 18px 40px -26px rgba(21,29,45,.35)}',
    '.rvw-avg{display:flex;align-items:center;gap:16px}',
    '.rvw-avg-num{font-size:56px;line-height:1;font-weight:800;letter-spacing:-.03em;color:#151d2d}',
    '.rvw-avg-side{display:flex;flex-direction:column;gap:6px;font-size:14px;color:#6b7280}',
    '.rvw-dist{margin:22px 0 4px;padding:0;list-style:none;display:grid;gap:8px}',
    '.rvw-dist button{display:grid;grid-template-columns:34px 1fr 30px;align-items:center;gap:10px;width:100%;padding:3px 6px;margin:0 -6px;border-radius:8px;font-size:13px;color:#4b5563;transition:background .2s}',
    '.rvw-dist button:hover{background:#f6f7f9}',
    '.rvw-dist button[aria-pressed="true"]{background:#fff1f1;color:#b80008;font-weight:700}',
    '.rvw-dist button[disabled]{cursor:default;opacity:.55}',
    '.rvw-bar{height:8px;border-radius:99px;background:#eef0f3;overflow:hidden}',
    '.rvw-bar i{display:block;height:100%;border-radius:99px;background:#f5a300}',
    '.rvw-dist em{font-style:normal;text-align:right;color:#6b7280}',
    '.rvw-cta{margin-top:22px;padding-top:22px;border-top:1px solid #edf0f4}',
    '.rvw-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:14px 22px;border-radius:12px;background:#e1000a;color:#fff!important;font-size:15px;font-weight:700;line-height:1.2;text-decoration:none;box-shadow:0 16px 30px -14px rgba(225,0,10,.7);transition:background .2s,transform .2s}',
    '.rvw-btn:hover{background:#b80008;transform:translateY(-1px)}',
    '.rvw-btn svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.rvw-btn-line{background:#fff;color:#151d2d!important;border:1.5px solid #d7dce3;box-shadow:none}',
    '.rvw-btn-line:hover{background:#fff;border-color:#e1000a;color:#e1000a!important}',
    '.rvw-trust{margin:14px 0 0;padding:0;list-style:none;display:grid;gap:8px;font-size:12.5px;color:#6b7280}',
    '.rvw-trust li{display:flex;align-items:flex-start;gap:8px;line-height:1.45}',
    '.rvw-trust svg{flex:0 0 15px;width:15px;height:15px;margin-top:1px;fill:none;stroke:#067647;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}',
    '.rvw-empty-sum{margin:0;color:#4b5563;font-size:15px;line-height:1.6}',
    '.rvw-empty-sum strong{display:block;margin-bottom:6px;font-size:20px;color:#151d2d}',
    /* stars */
    '.rvw-stars{position:relative;display:inline-block;width:5em;height:1em;font-size:16px;line-height:1;vertical-align:middle;flex:0 0 auto}',
    '.rvw-stars-row{position:absolute;left:0;top:0;height:1em;white-space:nowrap;overflow:hidden;display:flex}',
    '.rvw-stars svg{flex:0 0 1em;width:1em;height:1em;fill:currentColor}',
    '.rvw-stars-bg{color:#dfe3e8;width:100%}',
    '.rvw-stars-fg{color:#f5a300}',
    /* filters */
    '.rvw-filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px}',
    '.rvw-chip{padding:9px 16px;border-radius:999px;border:1px solid #e5e7eb;background:#fff;color:#374151;font-size:14px;font-weight:600;line-height:1;transition:background .2s,color .2s,border-color .2s}',
    '.rvw-chip:hover{border-color:#e1000a;color:#e1000a}',
    '.rvw-chip[aria-pressed="true"]{background:#e1000a;border-color:#e1000a;color:#fff}',
    '.rvw-active{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin:-6px 0 18px;font-size:14px;color:#6b7280}',
    '.rvw-active button{color:#e1000a;font-weight:700;text-decoration:underline}',
    /* cards */
    '.rvw-grid{display:grid;gap:20px;grid-template-columns:minmax(0,1fr)}',
    '@media(min-width:700px){.rvw-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}',
    '.rvw-card{display:flex;flex-direction:column;min-width:0;padding:22px;border-radius:20px;background:#fff;border:1px solid #edf0f4;box-shadow:0 1px 2px rgba(21,29,45,.04),0 14px 30px -22px rgba(21,29,45,.3);transition:transform .25s,box-shadow .25s}',
    '.rvw-card:hover{transform:translateY(-3px);box-shadow:0 2px 4px rgba(21,29,45,.05),0 24px 40px -22px rgba(21,29,45,.38)}',
    '.rvw-card-top{display:flex;align-items:center;gap:14px;margin-bottom:14px}',
    '.rvw-av{position:relative;flex:0 0 56px;width:56px;height:56px;padding:0!important;border-radius:50%!important;overflow:hidden;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:19px;letter-spacing:.02em;box-shadow:0 0 0 3px #fff,0 0 0 4px #e5e7eb;transition:box-shadow .2s,transform .2s}',
    '.rvw-av:hover{box-shadow:0 0 0 3px #fff,0 0 0 5px #e1000a;transform:scale(1.04)}',
    '.rvw-av img{display:block;width:100%;height:100%;object-fit:cover}',
    '.rvw-who{min-width:0;flex:1}',
    '.rvw-name{display:block;max-width:100%;font-size:16px;font-weight:700;color:#151d2d;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.rvw-name:hover{color:#e1000a}',
    '.rvw-loc{display:flex;align-items:center;gap:4px;margin-top:2px;max-width:100%;font-size:12.5px;color:#6b7280;line-height:1.3}',
    '.rvw-loc span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.rvm-side .rvw-loc{justify-content:center;margin-bottom:2px;font-size:13.5px}',
    '.rvw-loc svg{flex:0 0 13px;width:13px;height:13px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}',
    '.rvw-meta{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;margin-top:3px;font-size:12.5px;color:#6b7280}',
    '.rvw-ver{display:inline-flex;align-items:center;gap:4px;color:#0b6bcb;font-weight:600}',
    '.rvw-ver svg{width:14px;height:14px;fill:currentColor}',
    '.rvw-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;margin-bottom:10px}',
    '.rvw-svc{padding:3px 10px;border-radius:999px;background:#f3f4f6;color:#4b5563;font-size:12px;font-weight:600}',
    '.rvw-title{margin:0 0 6px;font-size:16.5px;font-weight:700;line-height:1.35;color:#151d2d}',
    '.rvw-body{margin:0;font-size:14.5px;line-height:1.7;color:#4b5563;white-space:pre-line;overflow-wrap:anywhere;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:5;line-clamp:5;overflow:hidden}',
    '.rvw-more-link{align-self:flex-start;margin-top:12px;font-size:13.5px;font-weight:700;color:#e1000a}',
    '.rvw-more-link:hover{text-decoration:underline}',
    '.rvw-load{display:flex;justify-content:center;margin-top:28px}',
    '.rvw-load .rvw-btn{width:auto}',
    '.rvw-skel{height:230px;border-radius:20px;background:linear-gradient(90deg,#f3f4f6 25%,#eceef1 37%,#f3f4f6 63%);background-size:400% 100%;animation:rvw-sk 1.3s ease infinite}',
    '@keyframes rvw-sk{0%{background-position:100% 50%}100%{background-position:0 50%}}',
    '.rvw-note{grid-column:1/-1;padding:46px 22px;border-radius:20px;border:1.5px dashed #d7dce3;background:#fafbfc;text-align:center;color:#4b5563}',
    '.rvw-note svg.rvw-note-ico{display:block;margin:0 auto 12px;width:46px;height:46px;fill:none;stroke:#e1000a;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.rvw-note h3{margin:0 0 6px;font-size:20px;font-weight:700;color:#151d2d}',
    '.rvw-note p{margin:0 auto 18px;max-width:420px;font-size:15px;line-height:1.6}',
    '.rvw-note .rvw-btn{width:auto}',
    /* modals */
    '.rvm{position:fixed;inset:0;z-index:2000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(10,14,22,.62);animation:rvm-in .2s ease}',
    '@keyframes rvm-in{from{opacity:0}to{opacity:1}}',
    '@keyframes rvm-up{from{opacity:0;transform:translateY(16px) scale(.98)}to{opacity:1;transform:none}}',
    '.rvm *{box-sizing:border-box}',
    '.rvm-box{position:relative;display:flex;flex-direction:column;width:100%;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);overflow:hidden;border-radius:24px;background:#fff;color:#151d2d;box-shadow:0 40px 80px -30px rgba(0,0,0,.6);animation:rvm-up .28s cubic-bezier(.2,.8,.2,1)}',
    '.rvm-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain}',
    '.rvm-person{max-width:880px}',
    '.rvm-form{max-width:560px}',
    '.rvm-x{position:absolute;top:14px;right:14px;z-index:3;width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(255,255,255,.92);color:#374151;box-shadow:0 2px 8px rgba(0,0,0,.18);cursor:pointer;border:0;transition:background .2s,color .2s}',
    '.rvm-x:hover{background:#e1000a;color:#fff}',
    '.rvm-x svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round}',
    '.rvm-grid{display:grid;grid-template-columns:minmax(0,1fr)}',
    '@media(min-width:760px){.rvm-grid{grid-template-columns:320px minmax(0,1fr)}}',
    '.rvm-side{display:flex;flex-direction:column;align-items:center;padding:36px 26px 30px;text-align:center;background:linear-gradient(180deg,#fff5f4,#fff);border-bottom:1px solid #f1e3e1}',
    '@media(min-width:760px){.rvm-side{border-bottom:0;border-right:1px solid #f1e3e1;border-radius:24px 0 0 24px;justify-content:flex-start}}',
    '.rvm-pic{width:min(240px,62vw);aspect-ratio:1;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:76px;letter-spacing:.02em;box-shadow:0 0 0 6px #fff,0 0 0 7px #ead9d6,0 28px 50px -22px rgba(21,29,45,.55)}',
    '.rvm-pic img{display:block;width:100%;height:100%;object-fit:cover}',
    '.rvm-pname{margin:22px 0 4px;font-size:22px;font-weight:800;line-height:1.25;letter-spacing:-.01em}',
    '.rvm-pmeta{margin:0;font-size:13.5px;line-height:1.6;color:#6b7280}',
    '.rvm-pavg{display:flex;align-items:center;gap:8px;margin-top:14px;font-size:14px;font-weight:700}',
    '.rvm-main{padding:34px 30px 30px}',
    '@media(max-width:759px){.rvm-main{padding:24px 20px 24px}}',
    '.rvm-kicker{margin:0 0 10px;font-size:12px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:#e1000a}',
    '.rvm-title{margin:12px 0 8px;font-size:20px;font-weight:800;line-height:1.3}',
    '.rvm-text{margin:0;font-size:15.5px;line-height:1.75;color:#374151;white-space:pre-line;overflow-wrap:anywhere}',
    '.rvm-h3{margin:30px 0 12px;padding-top:24px;border-top:1px solid #edf0f4;font-size:14px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:#6b7280}',
    '.rvm-others{display:grid;gap:10px;margin:0;padding:0;list-style:none}',
    '.rvm-other{display:block;width:100%;padding:14px 16px;border-radius:14px;border:1px solid #edf0f4;background:#fafbfc;transition:border-color .2s,background .2s}',
    '.rvm-other:hover{border-color:#e1000a;background:#fff}',
    '.rvm-other-top{display:flex;align-items:center;flex-wrap:wrap;gap:6px 10px;margin-bottom:6px;font-size:12.5px;color:#6b7280}',
    '.rvm-other p{margin:0;font-size:14px;line-height:1.55;color:#4b5563;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden}',
    '.rvm-none{margin:0;font-size:14px;color:#6b7280}',
    /* form */
    '.rvm-fhead{padding:30px 30px 6px}',
    '.rvm-fhead h2{margin:0 0 6px;padding-right:40px;font-size:24px;font-weight:800;letter-spacing:-.01em}',
    '.rvm-fhead p{margin:0;font-size:14.5px;line-height:1.6;color:#6b7280}',
    '.rvm-form form,.rvm-pad{padding:18px 30px 28px}',
    '@media(max-width:520px){.rvm-fhead{padding:26px 20px 4px}.rvm-form form,.rvm-pad{padding:16px 20px 24px}}',
    '.rvf{margin:0 0 18px;border:0;padding:0;min-width:0}',
    '.rvf label,.rvf legend{display:block;margin:0 0 7px;padding:0;font-size:14px;font-weight:700;color:#151d2d}',
    '.rvf label small,.rvf legend small{font-weight:500;color:#6b7280}',
    '.rvf input[type=text],.rvf input[type=tel],.rvf select,.rvf textarea{display:block;width:100%;padding:12px 14px;border-radius:12px;border:1.5px solid #d9dee5;background:#fff;color:#151d2d;font:inherit;font-size:15px;line-height:1.5;transition:border-color .2s,box-shadow .2s}',
    '.rvf textarea{min-height:130px;resize:vertical}',
    '.rvf input:focus,.rvf select:focus,.rvf textarea:focus{outline:none;border-color:#e1000a;box-shadow:0 0 0 4px rgba(225,0,10,.12)}',
    '.rvf.has-err input,.rvf.has-err select,.rvf.has-err textarea{border-color:#d92d20;background:#fffafa}',
    '.rvf-err{min-height:0;margin:6px 0 0;font-size:13px;color:#b42318}',
    '.rvf-err:empty{display:none}',
    '.rvf-hint{display:flex;justify-content:space-between;gap:10px;margin-top:6px;font-size:12.5px;color:#6b7280}',
    '.rvf-pick{display:flex;align-items:center;gap:12px}',
    '.rvf-pick-stars{display:flex;gap:2px}',
    '.rvf-pick-stars button{width:44px;height:44px;display:flex;align-items:center;justify-content:center;padding:0;border-radius:10px;color:#d3d8de;transition:color .15s,transform .15s}',
    '.rvf-pick-stars button svg{width:34px;height:34px;fill:currentColor}',
    '.rvf-pick-stars button.on{color:#f5a300}',
    '.rvf-pick-stars button:hover{transform:scale(1.12)}',
    '.rvf-word{min-width:90px;font-size:14px;font-weight:700;color:#b45309}',
    '.rvf-photo{display:flex;align-items:center;gap:16px;padding:14px;border:1.5px dashed #d9dee5;border-radius:16px;background:#fafbfc}',
    '.rvf-photo-pic{flex:0 0 76px;width:76px;height:76px;border-radius:50%;overflow:hidden;display:flex;align-items:center;justify-content:center;background:#e9edf1;color:#9aa4b2;box-shadow:0 0 0 3px #fff,0 0 0 4px #dfe3e8}',
    '.rvf-photo-pic img{display:block;width:100%;height:100%;object-fit:cover}',
    '.rvf-photo-pic svg{width:34px;height:34px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}',
    '.rvf-photo-side{min-width:0}',
    '.rvf-photo-btns{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:6px}',
    '.rvf-mini{padding:8px 14px;border-radius:10px;border:1.5px solid #d7dce3;background:#fff;color:#151d2d;font-size:13.5px;font-weight:700;transition:border-color .2s,color .2s}',
    '.rvf-mini:hover{border-color:#e1000a;color:#e1000a}',
    '.rvf-mini.danger:hover{border-color:#d92d20;color:#d92d20}',
    '.rvf-photo-side small{display:block;font-size:12.5px;line-height:1.5;color:#6b7280}',
    '.rvc{position:absolute;inset:0;z-index:6;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px 22px 22px;background:#fff;overflow-y:auto}',
    '.rvc h2{margin:0;font-size:21px;font-weight:800;color:#151d2d;text-align:center}',
    '.rvc>p{margin:-6px 0 0;font-size:13.5px;line-height:1.5;color:#6b7280;text-align:center;max-width:340px}',
    '.rvc-stage{position:relative;flex:0 0 auto;width:min(300px,calc(100vw - 72px));aspect-ratio:1/1;border-radius:18px;overflow:hidden;background:#0f172a;touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;outline-offset:3px}',
    '.rvc-stage.is-drag{cursor:grabbing}',
    '.rvc-stage img{position:absolute;left:0;top:0;max-width:none;max-height:none;transform-origin:0 0;pointer-events:none;-webkit-user-drag:none;user-select:none}',
    '.rvc-mask{position:absolute;inset:0;border-radius:50%;box-shadow:0 0 0 999px rgba(15,23,42,.58);border:2px solid rgba(255,255,255,.95);pointer-events:none}',
    '.rvc-zoom{display:flex;align-items:center;gap:10px;width:min(300px,calc(100vw - 72px))}',
    '.rvc-zoom button{flex:0 0 36px;width:36px;height:36px;border-radius:50%;border:1.5px solid #d7dce3;background:#fff;color:#151d2d;font-size:20px;font-weight:700;line-height:1;display:flex;align-items:center;justify-content:center}',
    '.rvc-zoom button:hover{border-color:#e1000a;color:#e1000a}',
    '.rvc-zoom input[type=range]{flex:1;min-width:0;height:28px;margin:0;accent-color:#e1000a;cursor:pointer}',
    '.rvc-acts{display:flex;gap:10px;width:min(300px,calc(100vw - 72px));margin-top:4px}',
    '.rvc-acts .rvw-btn{flex:1;padding-left:12px;padding-right:12px}',
    '.rvc-acts .rvw-btn:not(.rvw-btn-line){border:0}',
    '.rvf-file{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}',
    '.rvf-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}',
    '.rvf-alert{margin:0 0 16px;padding:12px 14px;border-radius:12px;background:#fef3f2;border:1px solid #fecdca;color:#b42318;font-size:14px;line-height:1.5}',
    '.rvf-alert:empty{display:none}',
    '.rvf-actions{display:flex;flex-direction:column;gap:12px;margin-top:6px}',
    '.rvf-actions .rvw-btn{width:100%;border:0}',
    '.rvf-actions .rvw-btn[disabled]{opacity:.7;cursor:progress;transform:none}',
    '.rvf-spin{display:none;width:18px;height:18px;border-radius:50%;border:2.5px solid rgba(255,255,255,.45);border-top-color:#fff;animation:rvw-spin .7s linear infinite}',
    '.is-busy .rvf-spin{display:inline-block}',
    '@keyframes rvw-spin{to{transform:rotate(360deg)}}',
    '.rvf-delete{align-self:center;font-size:13.5px;font-weight:600;color:#6b7280;text-decoration:underline;cursor:pointer;background:none;border:0;padding:4px}',
    '.rvf-delete:hover{color:#d92d20}',
    '.rvf-priv{margin:14px 0 0;font-size:12.5px;line-height:1.55;color:#6b7280;text-align:center}',
    '.rvm-state{padding:44px 30px 34px;text-align:center}',
    '.rvm-state .ico{display:inline-flex;align-items:center;justify-content:center;width:68px;height:68px;margin-bottom:16px;border-radius:50%;background:#ecfdf3;color:#067647}',
    '.rvm-state .ico.info{background:#fff1f1;color:#e1000a}',
    '.rvm-state .ico svg{width:32px;height:32px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}',
    '.rvm-state h2{margin:0 0 8px;font-size:23px;font-weight:800}',
    '.rvm-state p{margin:0 auto 22px;max-width:380px;font-size:15px;line-height:1.65;color:#4b5563}',
    '.rvm-state .rvw-btn{display:flex;margin:0 auto 10px;max-width:320px}',
    '@media(max-width:639px){.rvw{padding:64px 0 72px}.rvw-head{margin-bottom:34px}.rvm{padding:0;align-items:flex-end}.rvm-box{max-height:94vh;max-height:94dvh;border-radius:24px 24px 0 0}.rvw-summary{padding:24px 20px}}',
    '@media(prefers-reduced-motion:reduce){.rvw *,.rvm,.rvm *{animation:none!important;transition:none!important}}'
  ].join('\n');

  /* ---------- tiny helpers ---------- */
  var NS = 'http://www.w3.org/2000/svg';
  var ICON = {
    star: 'M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z',
    pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
    check: 'M20 6 9 17l-5-5',
    x: 'M18 6 6 18M6 6l12 12',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z',
    pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
    chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    badge: 'M12 1.8 14.5 4l3.3-.3.9 3.2 2.9 1.6-1 3.1 1 3.1-2.9 1.6-.9 3.2-3.3-.3L12 22.2 9.5 20l-3.3.3-.9-3.2-2.9-1.6 1-3.1-1-3.1 2.9-1.6.9-3.2L9.5 4 12 1.8Zm-1.2 13.6 5-5-1.2-1.2-3.8 3.8-1.6-1.6-1.2 1.2 2.8 2.8Z'
  };
  function svg(name, cls, filled) {
    var s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    p.setAttribute('d', ICON[name]); s.appendChild(p); return s;
  }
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
  function initials(name) {
    var p = String(name || '?').trim().split(/\s+/);
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : '')).toUpperCase();
  }
  function colorOf(name) {
    var h = 0, s = String(name || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function fmtDate(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    try { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); } catch (e) { return iso; }
  }
  function fmtMonth(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    try { return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); } catch (e) { return iso; }
  }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many || one + 's'); }
  function stars(value, size) {
    var make = function (cls) { var row = el('span', { class: 'rvw-stars-row ' + cls }); for (var i = 0; i < 5; i++) row.appendChild(svg('star')); return row; };
    var fg = make('rvw-stars-fg'); fg.style.width = Math.max(0, Math.min(5, value)) / 5 * 100 + '%';
    var wrap = el('span', { class: 'rvw-stars', role: 'img', 'aria-label': (Math.round(value * 10) / 10) + ' out of 5 stars' }, [make('rvw-stars-bg'), fg]);
    if (size) wrap.style.fontSize = size + 'px';
    return wrap;
  }
  function avatarNode(r, big) {
    var url = big ? r.photoLarge : r.photo;
    if (url) {
      var img = el('img', { src: url, alt: r.name + ' – profile photo', width: big ? 480 : 120, height: big ? 480 : 120, decoding: 'async' });
      if (!big) img.setAttribute('loading', 'lazy');
      return img;
    }
    return document.createTextNode(initials(r.name));
  }
  function verifiedBadge() {
    return el('span', { class: 'rvw-ver', title: 'Verified review' }, [svg('badge'), 'Verified']);
  }
  function api(url, opts) {
    return fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'Accept': 'application/json' } }, opts || {}))
      .then(function (res) { return res.json().catch(function () { return { ok: false, message: 'Server error. Please try again.' }; }).then(function (j) { j._status = res.status; return j; }); })
      .catch(function () { return { ok: false, message: 'Network error. Please check your connection and try again.', _status: 0 }; });
  }

  /* ---------- state ---------- */
  var S = { summary: null, reviews: [], hasMore: false, service: '', rating: 0, loading: false, error: '', me: null, root: null };
  var refs = {};
  var modal = null;

  /* ---------- section ---------- */
  function build() {
    var sec = el('section', { id: 'reviews', class: 'rvw', 'aria-labelledby': 'rvw-title', 'data-ttt-reviews': '1' });
    var h2 = el('h2', { id: 'rvw-title', class: 'rvw-h2 font-heading' }, ['What Our ', el('span', { text: 'Community' }), ' Says']);
    var head = el('header', { class: 'rvw-head' }, [
      el('span', { class: 'rvw-badge', text: 'CUSTOMER REVIEWS' }), h2,
      el('p', { class: 'rvw-sub', text: 'Honest feedback from people who have studied, traded and travelled with TTT Global Services. Anyone who has used our services can leave a review.' })]);
    refs.summary = el('aside', { class: 'rvw-summary', 'aria-label': 'Rating summary' });
    refs.filters = el('div', { class: 'rvw-filters', role: 'group', 'aria-label': 'Filter reviews by service' });
    refs.active = el('div', { class: 'rvw-active', hidden: true });
    refs.grid = el('div', { class: 'rvw-grid', 'aria-live': 'polite' });
    refs.load = el('div', { class: 'rvw-load', hidden: true });
    var main = el('div', { class: 'rvw-main' }, [refs.filters, refs.active, refs.grid, refs.load]);
    sec.appendChild(el('div', { class: 'rvw-wrap' }, [head, el('div', { class: 'rvw-layout' }, [refs.summary, main])]));
    return sec;
  }

  function renderSummary() {
    var box = refs.summary; box.innerHTML = '';
    var sum = S.summary;
    if (sum && sum.count > 0) {
      box.appendChild(el('div', { class: 'rvw-avg' }, [
        el('div', { class: 'rvw-avg-num', text: sum.average.toFixed(1) }),
        el('div', { class: 'rvw-avg-side' }, [stars(sum.average, 20), el('span', { text: 'Based on ' + plural(sum.count, 'review') })])]));
      var ul = el('ul', { class: 'rvw-dist' });
      [5, 4, 3, 2, 1].forEach(function (n) {
        var c = sum.distribution[n] || 0, pct = sum.count ? Math.round(c / sum.count * 100) : 0;
        var bar = el('span', { class: 'rvw-bar' }, [el('i')]); bar.firstChild.style.width = pct + '%';
        var b = el('button', { type: 'button', 'aria-pressed': S.rating === n ? 'true' : 'false', 'aria-label': 'Show only ' + n + '-star reviews (' + c + ')', disabled: c === 0 && S.rating !== n });
        b.appendChild(el('span', { text: n + ' ★' })); b.appendChild(bar); b.appendChild(el('em', { text: String(c) }));
        b.addEventListener('click', function () { S.rating = S.rating === n ? 0 : n; reload(); });
        ul.appendChild(el('li', null, [b]));
      });
      box.appendChild(ul);
    } else {
      box.appendChild(el('p', { class: 'rvw-empty-sum' }, [el('strong', { text: S.error ? 'Reviews are unavailable' : 'No reviews yet' }),
        S.error ? 'Please check back in a little while.' : 'Be the first to share your experience with TTT Global Services and help others decide.']));
    }
    var cta = el('div', { class: 'rvw-cta' });
    var write = el('button', { type: 'button', class: 'rvw-btn' }, [svg('pen'), 'Write a review']);
    write.addEventListener('click', function () { openForm(write); });
    cta.appendChild(write);
    var trust = el('ul', { class: 'rvw-trust' });
    ['Reviews are posted by real customers. No account is needed.', 'Phone numbers are kept private and never shown on this website.'].forEach(function (t) {
      trust.appendChild(el('li', null, [svg('check'), t]));
    });
    cta.appendChild(trust);
    box.appendChild(cta);
  }

  function renderFilters() {
    var box = refs.filters; box.innerHTML = '';
    var any = S.summary && S.summary.count > 0;
    box.hidden = !any && !S.service;
    [['', 'All']].concat(Object.keys(SERVICES).map(function (k) { return [k, SERVICES[k]]; })).forEach(function (f) {
      var b = el('button', { type: 'button', class: 'rvw-chip', 'aria-pressed': S.service === f[0] ? 'true' : 'false', text: f[1] });
      b.addEventListener('click', function () { S.service = f[0]; reload(); });
      box.appendChild(b);
    });
    var act = refs.active; act.innerHTML = '';
    if (S.rating || S.service) {
      var parts = [];
      if (S.rating) parts.push(S.rating + '-star');
      if (S.service) parts.push(SERVICE_FULL[S.service]);
      var clear = el('button', { type: 'button', text: 'Clear filters' });
      clear.addEventListener('click', function () { S.rating = 0; S.service = ''; reload(); });
      act.appendChild(document.createTextNode('Showing ' + parts.join(' · ') + ' reviews. ')); act.appendChild(clear);
      act.hidden = false;
    } else act.hidden = true;
  }

  function locNode(loc) { return loc ? el('div', { class: 'rvw-loc' }, [svg('pin'), el('span', { text: loc })]) : null; }

  function card(r) {
    var av = el('button', { type: 'button', class: 'rvw-av', 'aria-label': 'Open ' + r.name + '’s profile and reviews', 'aria-haspopup': 'dialog' }, [avatarNode(r, false)]);
    if (!r.photo) av.style.background = colorOf(r.name);
    av.addEventListener('click', function () { openPerson(r.id, av); });
    var name = el('button', { type: 'button', class: 'rvw-name', text: r.name, 'aria-haspopup': 'dialog' });
    name.addEventListener('click', function () { openPerson(r.id, name); });
    var meta = el('div', { class: 'rvw-meta' }, [r.verified ? verifiedBadge() : null, el('time', { datetime: r.date, text: fmtDate(r.date) })]);
    var c = el('article', { class: 'rvw-card' });
    c.appendChild(el('div', { class: 'rvw-card-top' }, [av, el('div', { class: 'rvw-who' }, [name, locNode(r.location), meta])]));
    c.appendChild(el('div', { class: 'rvw-row' }, [stars(r.rating, 17), el('span', { class: 'rvw-svc', text: SERVICES[r.service] || r.serviceLabel })]));
    if (r.title) c.appendChild(el('h3', { class: 'rvw-title', text: r.title }));
    c.appendChild(el('p', { class: 'rvw-body', text: r.body }));
    if (r.body.length > 170 || r.body.indexOf('\n') !== -1) {
      var more = el('button', { type: 'button', class: 'rvw-more-link', text: 'Read full review', 'aria-haspopup': 'dialog' });
      more.addEventListener('click', function () { openPerson(r.id, more); });
      c.appendChild(more);
    }
    return c;
  }

  function renderList(append) {
    var g = refs.grid;
    if (!append) g.innerHTML = '';
    if (S.loading && !append) { for (var i = 0; i < 4; i++) g.appendChild(el('div', { class: 'rvw-skel', 'aria-hidden': 'true' })); }
    else if (!S.reviews.length && !append) {
      var filtered = S.rating || S.service;
      var write = el('button', { type: 'button', class: 'rvw-btn' }, [svg('pen'), 'Write a review']);
      write.addEventListener('click', function () { openForm(write); });
      g.appendChild(el('div', { class: 'rvw-note' }, [svg('chat', 'rvw-note-ico'),
        el('h3', { text: S.error ? 'Reviews are temporarily unavailable' : filtered ? 'No reviews match this filter' : 'No reviews yet' }),
        el('p', { text: S.error ? 'We could not load the reviews right now. Please try again in a moment.' : filtered ? 'Try another rating or service to see more reviews.' : 'Our first members have not posted a review yet. Be the first to tell others about your experience.' }),
        S.error ? (function () { var b = el('button', { type: 'button', class: 'rvw-btn rvw-btn-line', text: 'Try again' }); b.addEventListener('click', reload); return b; })() : filtered ? null : write]));
    }
    refs.load.innerHTML = ''; refs.load.hidden = !S.hasMore;
    if (S.hasMore) {
      var m = el('button', { type: 'button', class: 'rvw-btn rvw-btn-line', text: 'Show more reviews' });
      m.addEventListener('click', function () { m.disabled = true; m.textContent = 'Loading…'; fetchPage(true); });
      refs.load.appendChild(m);
    }
  }
  function appendCards(list) { list.forEach(function (r) { refs.grid.appendChild(card(r)); }); }

  function fetchPage(append) {
    var offset = append ? S.reviews.length : 0;
    var q = API + '?action=list&limit=' + PAGE + '&offset=' + offset + (S.service ? '&service=' + S.service : '') + (S.rating ? '&rating=' + S.rating : '');
    return api(q).then(function (j) {
      S.loading = false;
      if (!j.ok) { S.error = j.message || 'error'; if (!append) { S.reviews = []; S.hasMore = false; } renderSummary(); renderFilters(); renderList(false); return; }
      S.error = '';
      S.summary = j.summary;
      S.reviews = append ? S.reviews.concat(j.reviews) : j.reviews; S.hasMore = j.hasMore;
      if (!append) { renderSummary(); renderFilters(); renderList(false); appendCards(j.reviews); }
      else { renderList(true); appendCards(j.reviews); }
    });
  }
  function reload() {
    S.loading = true; S.reviews = []; S.hasMore = false;
    renderFilters(); renderList(false);
    if (S.summary) renderSummary();
    return fetchPage(false);
  }

  /* ---------- modal plumbing ---------- */
  function openModal(kind, node, opener, label) {
    closeModal(true);
    var x = el('button', { type: 'button', class: 'rvm-x', 'aria-label': 'Close' }, [svg('x')]);
    x.addEventListener('click', function () { closeModal(); });
    var scroll = el('div', { class: 'rvm-scroll' }, [node]);
    var box = el('div', { class: 'rvm-box rvm-' + kind, role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' }, [x, scroll]);
    var back = el('div', { class: 'rvm' }, [box]);
    back.addEventListener('mousedown', function (e) { if (e.target === back) closeModal(); });
    document.body.appendChild(back);
    modal = { back: back, box: box, scroll: scroll, opener: opener || document.activeElement, overflow: document.documentElement.style.overflow };
    document.documentElement.style.overflow = 'hidden';
    box.focus();
    return modal;
  }
  function closeModal(silent) {
    if (!modal) return;
    var m = modal; modal = null;
    if (m.back.parentNode) m.back.parentNode.removeChild(m.back);
    document.documentElement.style.overflow = m.overflow || '';
    if (!silent && m.opener && m.opener.focus && document.contains(m.opener)) m.opener.focus();
  }
  document.addEventListener('keydown', function (e) {
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
    if (e.key === 'Tab') {
      var f = modal.box.querySelectorAll('button,a[href],select,input,textarea');
      f = Array.prototype.filter.call(f, function (n) { return !n.disabled && n.tabIndex >= 0 && n.offsetParent !== null && n.type !== 'hidden'; });
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === modal.box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ---------- person pop-up ---------- */
  function openPerson(reviewId, opener) {
    var holder = el('div', { class: 'rvm-state' }, [el('p', { text: 'Loading…' })]);
    openModal('person', holder, opener, 'Reviewer profile');
    var current = modal;
    api(API + '?action=person&id=' + encodeURIComponent(reviewId)).then(function (j) {
      if (modal !== current) return;
      if (!j.ok) { holder.innerHTML = ''; holder.appendChild(el('p', { text: j.message || 'This review is no longer available.' })); return; }
      showPerson(holder, j.person, reviewId);
    });
  }
  function showPerson(holder, p, activeId) {
    var active = p.reviews.filter(function (r) { return r.id === activeId; })[0] || p.reviews[0];
    holder.className = ''; holder.innerHTML = '';
    var pic = el('div', { class: 'rvm-pic' }, [avatarNode({ name: p.name, photoLarge: p.photoLarge, photo: p.photo }, true)]);
    if (!p.photoLarge) pic.style.background = colorOf(p.name);
    var side = el('div', { class: 'rvm-side' }, [pic, el('h3', { class: 'rvm-pname', text: p.name }),
      p.location ? el('div', { class: 'rvw-loc' }, [svg('pin'), el('span', { text: p.location })]) : null,
      p.verified ? el('p', { class: 'rvm-pmeta' }, [verifiedBadge()]) : null,
      el('p', { class: 'rvm-pmeta', text: 'Reviewing since ' + fmtMonth(p.since) }),
      el('div', { class: 'rvm-pavg' }, [stars(p.average, 18), el('span', { text: p.average.toFixed(1) + ' · ' + plural(p.count, 'review') })])]);

    var main = el('div', { class: 'rvm-main' });
    main.appendChild(el('p', { class: 'rvm-kicker', text: SERVICE_FULL[active.service] || active.serviceLabel }));
    main.appendChild(el('div', { class: 'rvw-row' }, [stars(active.rating, 22), el('span', { class: 'rvw-meta' }, [el('time', { datetime: active.date, text: fmtDate(active.date) })])]));
    if (active.title) main.appendChild(el('h3', { class: 'rvm-title', text: active.title }));
    main.appendChild(el('p', { class: 'rvm-text', text: active.body }));
    var others = p.reviews.filter(function (r) { return r.id !== active.id; });
    main.appendChild(el('h4', { class: 'rvm-h3', text: others.length ? 'More reviews by ' + p.name.split(' ')[0] : 'Other reviews' }));
    if (!others.length) main.appendChild(el('p', { class: 'rvm-none', text: p.name.split(' ')[0] + ' has not posted any other reviews yet.' }));
    else {
      var ul = el('ul', { class: 'rvm-others' });
      others.forEach(function (r) {
        var b = el('button', { type: 'button', class: 'rvm-other' }, [
          el('div', { class: 'rvm-other-top' }, [stars(r.rating, 15), el('span', { class: 'rvw-svc', text: SERVICES[r.service] || r.serviceLabel }), el('span', { text: fmtDate(r.date) })]),
          r.title ? el('strong', { text: r.title }) : null, el('p', { text: r.body })]);
        b.addEventListener('click', function () { showPerson(holder, p, r.id); var sc = modal && modal.scroll; if (sc) { sc.scrollTop = 0; modal.box.focus(); } });
        ul.appendChild(el('li', null, [b]));
      });
      main.appendChild(ul);
    }
    holder.appendChild(el('div', { class: 'rvm-grid' }, [side, main]));
  }

  /* ---------- write-a-review ---------- */
  function openForm(opener) {
    var holder = el('div', { class: 'rvm-state' }, [el('p', { text: 'Loading…' })]);
    openModal('form', holder, opener, 'Write a review');
    var current = modal;
    api(API + '?action=mine').then(function (j) {
      if (modal !== current) return;
      if (!j.ok) { holder.innerHTML = ''; holder.appendChild(el('p', { text: j.message || 'Reviews are temporarily unavailable.' })); return; }
      S.me = j;
      holder.className = ''; holder.innerHTML = '';
      showForm(holder);
    });
  }
  /* ---------- profile-photo cropper: drag + zoom the picture inside a circle ---------- */
  var CROP_OUT = 640;
  function openCropper(file, startState, onDone) {
    if (!modal) { onDone(null); return; }
    var host = modal.box, under = modal.scroll;
    var url = URL.createObjectURL(file), img = new Image();
    img.onerror = function () { URL.revokeObjectURL(url); onDone(null, 'We could not read this image. Please try a different JPG, PNG or WEBP photo.'); };
    img.onload = function () { build(); };
    img.src = url;

    function build() {
      var W = img.naturalWidth, H = img.naturalHeight;
      if (!W || !H) { img.onerror(); return; }
      var stage = el('div', { class: 'rvc-stage', tabindex: '0', role: 'application', 'aria-label': 'Photo position. Drag to move, scroll or use plus and minus to zoom, arrow keys to nudge.' });
      var pic = el('img', { src: url, alt: '', draggable: 'false' });
      stage.appendChild(pic); stage.appendChild(el('div', { class: 'rvc-mask' }));
      var range = el('input', { type: 'range', min: '100', max: '400', step: '1', value: '100', 'aria-label': 'Zoom' });
      var minus = el('button', { type: 'button', 'aria-label': 'Zoom out', text: '\u2212' }), plus = el('button', { type: 'button', 'aria-label': 'Zoom in', text: '+' });
      var cancel = el('button', { type: 'button', class: 'rvw-btn rvw-btn-line', text: 'Cancel' });
      var use = el('button', { type: 'button', class: 'rvw-btn', text: 'Use photo' });
      var panel = el('div', { class: 'rvc', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Adjust your photo' }, [
        el('h2', { text: 'Adjust your photo' }),
        el('p', { text: 'Drag the picture to position it inside the circle, and zoom to fit your face.' }),
        stage, el('div', { class: 'rvc-zoom' }, [minus, range, plus]),
        el('div', { class: 'rvc-acts' }, [cancel, use])
      ]);
      host.appendChild(panel);
      try { under.setAttribute('inert', ''); } catch (e) {}
      under.setAttribute('aria-hidden', 'true');

      var S = stage.clientWidth || 300, base = Math.max(S / W, S / H), z = 1, ox = 0, oy = 0;
      if (startState) { z = startState.z; ox = startState.nx * S; oy = startState.ny * S; }
      function clamp() {
        z = Math.min(4, Math.max(1, z));
        var sc = base * z, mx = Math.max(0, (W * sc - S) / 2), my = Math.max(0, (H * sc - S) / 2);
        ox = Math.min(mx, Math.max(-mx, ox)); oy = Math.min(my, Math.max(-my, oy));
      }
      function apply() {
        clamp();
        var sc = base * z;
        pic.style.width = (W * sc) + 'px'; pic.style.height = (H * sc) + 'px';
        pic.style.transform = 'translate(' + (S / 2 + ox - W * sc / 2) + 'px,' + (S / 2 + oy - H * sc / 2) + 'px)';
        range.value = String(Math.round(z * 100));
      }
      function setZoom(nz) {
        var old = z; z = nz; clamp();
        if (old !== z) { var r = z / old; ox *= r; oy *= r; }
        apply();
      }
      apply();

      var ptrs = {}, pinch = 0;
      function dist() { var k = Object.keys(ptrs); if (k.length < 2) return 0; var a = ptrs[k[0]], b = ptrs[k[1]]; return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2)); }
      stage.addEventListener('pointerdown', function (e) {
        ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; pinch = dist();
        try { stage.setPointerCapture(e.pointerId); } catch (x) {}
        stage.classList.add('is-drag'); stage.focus({ preventScroll: true });
      });
      stage.addEventListener('pointermove', function (e) {
        var p = ptrs[e.pointerId]; if (!p) return;
        var n = Object.keys(ptrs).length;
        if (n >= 2) {
          ptrs[e.pointerId] = { x: e.clientX, y: e.clientY };
          var d = dist(); if (pinch && d) setZoom(z * d / pinch); pinch = d;
        } else { ox += e.clientX - p.x; oy += e.clientY - p.y; ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; apply(); }
      });
      function endPtr(e) { delete ptrs[e.pointerId]; pinch = dist(); if (!Object.keys(ptrs).length) stage.classList.remove('is-drag'); }
      stage.addEventListener('pointerup', endPtr); stage.addEventListener('pointercancel', endPtr);
      stage.addEventListener('wheel', function (e) { e.preventDefault(); setZoom(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)); }, { passive: false });
      range.addEventListener('input', function () { setZoom(range.value / 100); });
      minus.addEventListener('click', function () { setZoom(z - 0.2); });
      plus.addEventListener('click', function () { setZoom(z + 0.2); });

      function finish(result, msg) {
        if (panel.parentNode) panel.parentNode.removeChild(panel);
        try { under.removeAttribute('inert'); } catch (e) {}
        under.removeAttribute('aria-hidden');
        URL.revokeObjectURL(url);
        onDone(result, msg);
      }
      cancel.addEventListener('click', function () { finish(null); });
      use.addEventListener('click', function () {
        use.disabled = true; use.textContent = 'Saving…';
        var sc = base * z, ix = S / 2 + ox - W * sc / 2, iy = S / 2 + oy - H * sc / 2;
        var cv = document.createElement('canvas'); cv.width = CROP_OUT; cv.height = CROP_OUT;
        var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, CROP_OUT, CROP_OUT);
        cx.imageSmoothingQuality = 'high';
        cx.drawImage(img, -ix / sc, -iy / sc, S / sc, S / sc, 0, 0, CROP_OUT, CROP_OUT);
        var state = { z: z, nx: ox / S, ny: oy / S };
        function done(blob) {
          if (!blob) { use.disabled = false; use.textContent = 'Use photo'; return; }
          finish({ blob: blob, state: state });
        }
        if (cv.toBlob) cv.toBlob(done, 'image/jpeg', 0.9);
        else { try { var d = cv.toDataURL('image/jpeg', 0.9).split(',')[1], bin = atob(d), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); done(new Blob([u], { type: 'image/jpeg' })); } catch (e) { done(null); } }
      });

      /* keyboard: handled here so the page-level handler never sees it (Esc closes only the cropper) */
      panel.addEventListener('keydown', function (e) {
        var k = e.key, step = e.shiftKey ? 30 : 10, hit = true;
        if (k === 'Escape') { finish(null); }
        else if (k === 'Tab') {
          var f = Array.prototype.filter.call(panel.querySelectorAll('button,input,[tabindex="0"]'), function (n) { return !n.disabled && n.offsetParent !== null; });
          var i = f.indexOf(document.activeElement);
          if (e.shiftKey && i <= 0) f[f.length - 1].focus(); else if (!e.shiftKey && i === f.length - 1) f[0].focus(); else hit = false;
        }
        else if (document.activeElement === stage) {
          if (k === 'ArrowLeft') { ox += step; apply(); } else if (k === 'ArrowRight') { ox -= step; apply(); }
          else if (k === 'ArrowUp') { oy += step; apply(); } else if (k === 'ArrowDown') { oy -= step; apply(); }
          else if (k === '+' || k === '=') setZoom(z + 0.1); else if (k === '-' || k === '_') setZoom(z - 0.1);
          else hit = false;
        } else hit = false;
        if (hit) { e.preventDefault(); }
        e.stopPropagation();
      });
      stage.focus({ preventScroll: true });
    }
  }

  function showForm(holder) {
    var me = S.me, mine = {};
    me.reviews.forEach(function (r) { mine[r.service] = r; });
    holder.className = '';
    var wrap = el('div');
    holder.appendChild(wrap);
    var rating = 0, photoFile = null, removePhoto = false, currentPhoto = me.profile.photo, loadedFor = '', existing = null;

    var alertBox = el('div', { class: 'rvf-alert', role: 'alert' });
    var fService = el('select', { id: 'rvf-service', name: 'service', required: true });
    fService.appendChild(el('option', { value: '', text: 'Select…' }));
    Object.keys(me.services).forEach(function (k) { fService.appendChild(el('option', { value: k, text: me.services[k] + (mine[k] ? ' (you reviewed this)' : '') })); });
    var title = el('input', { id: 'rvf-title', name: 'title', type: 'text', maxlength: '80', placeholder: 'e.g. Best Chinese classes in Lahore', autocomplete: 'off' });
    var text = el('textarea', { id: 'rvf-body', name: 'body', maxlength: '1000', placeholder: 'What did you like? What could be better? Tell others what it was really like.', rows: '5' });
    var count = el('span', { text: '0 / 1000' });
    var tip = el('span', { text: 'At least 20 characters' });
    var nameIn = el('input', { id: 'rvf-name', name: 'displayName', type: 'text', maxlength: '60', autocomplete: 'name', placeholder: 'e.g. Ayesha Rahman' }); nameIn.value = me.profile.displayName || '';
    var locIn = el('input', { id: 'rvf-location', name: 'location', type: 'text', maxlength: '60', autocomplete: 'off', placeholder: 'e.g. Lahore, Pakistan' }); locIn.value = me.profile.location || '';
    var phoneIn = el('input', { id: 'rvf-phone', name: 'phone', type: 'tel', inputmode: 'tel', maxlength: '24', autocomplete: 'tel', placeholder: 'e.g. +92 300 1234567' }); phoneIn.value = me.profile.phone || '';
    var hp = el('div', { class: 'rvf-hp', 'aria-hidden': 'true' }, [el('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' })]);

    /* star picker */
    var starBtns = [], word = el('span', { class: 'rvf-word', 'aria-live': 'polite' });
    var picker = el('div', { class: 'rvf-pick-stars', role: 'radiogroup', 'aria-label': 'Your rating' });
    function paint(n) { starBtns.forEach(function (b, i) { b.className = i < n ? 'on' : ''; }); word.textContent = RATING_WORDS[n] || ''; }
    function setRating(n) {
      rating = n; paint(n);
      starBtns.forEach(function (b, i) { b.setAttribute('aria-checked', i + 1 === n ? 'true' : 'false'); b.tabIndex = (n ? i + 1 === n : i === 0) ? 0 : -1; });
    }
    for (var i = 1; i <= 5; i++) (function (n) {
      var b = el('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'aria-label': n + (n === 1 ? ' star' : ' stars') + ' – ' + RATING_WORDS[n], tabindex: n === 1 ? '0' : '-1' }, [svg('star')]);
      b.addEventListener('click', function () { setRating(n); });
      b.addEventListener('mouseenter', function () { paint(n); });
      b.addEventListener('mouseleave', function () { paint(rating); });
      b.addEventListener('focus', function () { if (!rating) word.textContent = ''; });
      b.addEventListener('keydown', function (e) {
        var k = e.key, next = k === 'ArrowRight' || k === 'ArrowUp' ? Math.min(5, (rating || n) + 1) : k === 'ArrowLeft' || k === 'ArrowDown' ? Math.max(1, (rating || n) - 1) : 0;
        if (next) { e.preventDefault(); setRating(next); starBtns[next - 1].focus(); }
      });
      starBtns.push(b); picker.appendChild(b);
    })(i);

    /* photo */
    var fileIn = el('input', { type: 'file', class: 'rvf-file', id: 'rvf-photo', accept: 'image/jpeg,image/png,image/webp', 'aria-label': 'Choose a profile photo', tabindex: '-1' });
    var pic = el('div', { class: 'rvf-photo-pic' });
    var photoErr = el('p', { class: 'rvf-err', 'data-err': 'photo' });
    var btnPick = el('button', { type: 'button', class: 'rvf-mini' }), btnRemove = el('button', { type: 'button', class: 'rvf-mini danger', text: 'Remove' });
    var btnAdjust = el('button', { type: 'button', class: 'rvf-mini', text: 'Adjust', hidden: true });
    function paintPhoto() {
      pic.innerHTML = '';
      var src = photoFile ? photoFile.url : (removePhoto ? null : currentPhoto);
      if (src) pic.appendChild(el('img', { src: src, alt: 'Your profile photo preview' })); else pic.appendChild(svg('user'));
      btnPick.textContent = src ? 'Change photo' : 'Upload photo';
      btnRemove.hidden = !src;
      btnAdjust.hidden = !(photoFile && photoFile.orig);
    }
    btnPick.addEventListener('click', function () { fileIn.click(); });
    btnRemove.addEventListener('click', function () { photoFile = null; fileIn.value = ''; removePhoto = true; photoErr.textContent = ''; paintPhoto(); });
    fileIn.addEventListener('change', function () {
      photoErr.textContent = '';
      var f = fileIn.files && fileIn.files[0]; if (!f) return;
      if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { photoErr.textContent = 'Please choose a JPG, PNG or WEBP image.'; fileIn.value = ''; return; }
      if (f.size > 12 * 1024 * 1024) { photoErr.textContent = 'This photo is larger than 12 MB. Please choose a smaller one.'; fileIn.value = ''; return; }
      cropPhoto(f, null); fileIn.value = '';
    });
    /* position the picture in the circle, then keep the cropped square as the upload */
    function cropPhoto(f, state) {
      openCropper(f, state, function (res, msg) {
        if (!res) { if (msg) photoErr.textContent = msg; return; }
        if (photoFile) URL.revokeObjectURL(photoFile.url);
        var out; try { out = new File([res.blob], 'profile.jpg', { type: 'image/jpeg' }); } catch (e) { out = res.blob; out.name = 'profile.jpg'; }
        photoFile = { file: out, url: URL.createObjectURL(res.blob), orig: f, state: res.state }; removePhoto = false; photoErr.textContent = ''; paintPhoto();
      });
    }
    btnAdjust.addEventListener('click', function () { if (photoFile && photoFile.orig) cropPhoto(photoFile.orig, photoFile.state); });
    paintPhoto();

    function group(label, node, name, hint, small) {
      var g = el('div', { class: 'rvf', 'data-f': name }, [
        el('label', { for: node.id || null }, [label, small ? el('small', { text: ' ' + small }) : null]), node, hint || null, el('p', { class: 'rvf-err', 'data-err': name })]);
      return g;
    }

    var submit = el('button', { type: 'submit', class: 'rvw-btn' }, [el('span', { class: 'rvf-spin', 'aria-hidden': 'true' }), el('span', { 'data-lbl': '1', text: 'Post review' })]);
    var delBtn = el('button', { type: 'button', class: 'rvf-delete', text: 'Delete my review', hidden: true });
    var headTitle = el('h2', { text: 'Share your experience' });
    var headSub = el('p', { text: 'Your honest review helps others choose. It will appear on this page with your name, location and photo.' });
    var form = el('form', { novalidate: true }, [
      alertBox,
      group('What is your review about?', fService, 'service'),
      el('fieldset', { class: 'rvf', 'data-f': 'rating' }, [el('legend', { text: 'Your rating' }), el('div', { class: 'rvf-pick' }, [picker, word]), el('p', { class: 'rvf-err', 'data-err': 'rating' })]),
      group('Headline', title, 'title', null, '(optional)'),
      group('Your review', text, 'body', el('div', { class: 'rvf-hint' }, [tip, count])),
      el('div', { class: 'rvf', 'data-f': 'photo' }, [el('label', { for: 'rvf-photo' }, ['Profile photo ', el('small', { text: '(optional)' })]),
        el('div', { class: 'rvf-photo' }, [pic, el('div', { class: 'rvf-photo-side' }, [el('div', { class: 'rvf-photo-btns' }, [btnPick, btnAdjust, btnRemove]), el('small', { text: 'Shown as a circle next to your review. After choosing a photo you can drag and zoom it into place. JPG, PNG or WEBP.' })])]), fileIn, photoErr]),
      group('Your name', nameIn, 'displayName', null, '(shown with your review)'),
      group('Where are you from?', locIn, 'location', null, '(city / country, shown with your review)'),
      group('Phone number', phoneIn, 'phone', el('div', { class: 'rvf-hint' }, [el('span', { text: 'Private: only our team can see it. It is never shown on the website.' })])),
      hp,
      el('div', { class: 'rvf-actions' }, [submit, delBtn]),
      el('p', { class: 'rvf-priv', text: 'Your phone number stays private. Please do not include links or contact details in your review.' })]);
    wrap.appendChild(el('div', { class: 'rvm-fhead' }, [headTitle, headSub]));
    wrap.appendChild(form);

    function updCount() { count.textContent = text.value.length + ' / 1000'; }
    text.addEventListener('input', updCount);
    function loadService(k) {
      existing = k ? mine[k] || null : null;
      if (existing) {
        setRating(existing.rating); title.value = existing.title || ''; text.value = existing.body;
        headTitle.textContent = 'Edit your review'; headSub.textContent = 'You already reviewed this service. Update it below – your latest version replaces the old one.';
        submit.querySelector('[data-lbl]').textContent = 'Update review'; delBtn.hidden = false;
      } else {
        if (loadedFor && mine[loadedFor]) { setRating(0); title.value = ''; text.value = ''; }
        headTitle.textContent = 'Share your experience'; headSub.textContent = 'Your honest review helps others choose. It will appear on this page with your name, location and photo.';
        submit.querySelector('[data-lbl]').textContent = 'Post review'; delBtn.hidden = true;
      }
      loadedFor = k; updCount();
    }
    fService.addEventListener('change', function () { loadService(fService.value); });
    var firstFree = Object.keys(me.services).filter(function (k) { return !mine[k]; })[0] || Object.keys(me.services)[0];
    fService.value = firstFree; loadService(firstFree); if (!existing) setRating(0);

    delBtn.addEventListener('click', function () {
      if (!existing) return;
      if (!delBtn.getAttribute('data-sure')) {
        delBtn.setAttribute('data-sure', '1'); delBtn.textContent = 'Click again to delete permanently';
        setTimeout(function () { delBtn.removeAttribute('data-sure'); delBtn.textContent = 'Delete my review'; }, 4000); return;
      }
      delBtn.disabled = true;
      var fd = new FormData(); fd.append('id', existing.id);
      api(API + '?action=delete', { method: 'POST', body: fd, headers: { 'Accept': 'application/json', 'X-CSRF-Token': me.csrf } }).then(function (j) {
        if (!j.ok) { delBtn.disabled = false; alertBox.textContent = j.message || 'The review could not be deleted.'; return; }
        done(holder, 'Review deleted', 'Your review has been removed. You can write a new one at any time.');
        reload();
      });
    });

    function fieldErr(name, msg) {
      var g = form.querySelector('[data-f="' + name + '"]'); if (!g) return;
      g.classList.add('has-err'); var p = g.querySelector('[data-err]'); if (p) p.textContent = msg;
    }
    function clearErr() {
      alertBox.textContent = '';
      Array.prototype.forEach.call(form.querySelectorAll('.has-err'), function (g) { g.classList.remove('has-err'); });
      Array.prototype.forEach.call(form.querySelectorAll('[data-err]'), function (p) { p.textContent = ''; });
    }
    /* editing a field clears that field's own error straight away */
    function clearFieldErr(e) {
      var g = e.target.closest ? e.target.closest('[data-f]') : null; if (!g || !g.classList.contains('has-err')) return;
      g.classList.remove('has-err'); var p = g.querySelector('[data-err]'); if (p) p.textContent = '';
    }
    form.addEventListener('input', clearFieldErr); form.addEventListener('change', clearFieldErr); form.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[role=radio]')) clearFieldErr(e); });
    form.addEventListener('submit', function (e) {
      e.preventDefault(); clearErr();
      var bad = false, firstBad = null;
      function flag(n, m, node) { fieldErr(n, m); bad = true; if (!firstBad) firstBad = node; }
      if (!fService.value) flag('service', 'Please choose what your review is about.', fService);
      if (!rating) flag('rating', 'Please choose a star rating.', starBtns[0]);
      if (text.value.trim().length < 20) flag('body', text.value.trim() ? 'Please write at least 20 characters so others get a useful picture.' : 'Please write a few words about your experience.', text);
      if (nameIn.value.trim().length < 2) flag('displayName', 'Please enter the name to show with your review.', nameIn);
      if (locIn.value.trim().length < 2) flag('location', 'Please tell us where you are from, for example Lahore, Pakistan.', locIn);
      var pd = phoneIn.value.replace(/[\s().\-+]/g, '');
      if (!/^\d{7,15}$/.test(pd)) flag('phone', phoneIn.value.trim() ? 'Please enter a valid phone number, for example +92 300 1234567.' : 'Please enter your phone number. It is never shown on the website.', phoneIn);
      if (bad) { alertBox.textContent = 'Please correct the highlighted fields.'; if (firstBad) firstBad.focus(); return; }
      var fd = new FormData();
      fd.append('service', fService.value); fd.append('rating', String(rating)); fd.append('title', title.value); fd.append('body', text.value);
      fd.append('displayName', nameIn.value); fd.append('location', locIn.value); fd.append('phone', phoneIn.value); fd.append('website', hp.firstChild.value);
      if (photoFile) fd.append('photo', photoFile.file, (photoFile.file.name || 'profile.jpg'));
      else if (removePhoto) fd.append('removePhoto', '1');
      submit.disabled = true; submit.classList.add('is-busy'); submit.querySelector('[data-lbl]').textContent = 'Saving…';
      api(API + '?action=save', { method: 'POST', body: fd, headers: { 'Accept': 'application/json', 'X-CSRF-Token': me.csrf } }).then(function (j) {
        submit.disabled = false; submit.classList.remove('is-busy'); submit.querySelector('[data-lbl]').textContent = existing ? 'Update review' : 'Post review';
        if (j.ok) {
          S.me = Object.assign({}, me, { profile: j.profile, reviews: j.reviews });
          done(holder, j.created ? 'Thank you!' : 'Review updated', j.message);
          S.service = ''; S.rating = 0; reload();
          return;
        }
        if (j.csrf) { alertBox.textContent = j.message; return; }
        var shown = false, firstBadNode = null;
        Object.keys(j.errors || {}).forEach(function (k) {
          fieldErr(k, j.errors[k]); shown = true;
          if (!firstBadNode) firstBadNode = form.querySelector('[name="' + k + '"]') || (k === 'photo' ? btnPick : null);
        });
        alertBox.textContent = shown ? (j.message || 'Please correct the highlighted fields.') : (j.message || 'Something went wrong. Please try again.');
        if (firstBadNode) firstBadNode.focus();
      });
    });
    setTimeout(function () { (existing ? text : fService).focus(); }, 30);
  }

  function done(holder, title, message) {
    holder.innerHTML = '';
    holder.className = 'rvm-state';
    holder.appendChild(el('span', { class: 'ico' }, [svg('check')]));
    holder.appendChild(el('h2', { text: title }));
    holder.appendChild(el('p', { text: message }));
    var b = el('button', { type: 'button', class: 'rvw-btn', text: 'Done' });
    b.addEventListener('click', function () { closeModal(); var s = document.getElementById('reviews'); if (s && s.scrollIntoView) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    holder.appendChild(b); b.focus();
  }

  /* ---------- hydration-safe mounting ---------- */
  function isHydrated(node) {
    for (var k in node) { if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactProps$') === 0) return true; }
    return false;
  }
  function onHome() { return location.pathname === '/' || location.pathname === '/index.html'; }
  var waitSince = 0;
  function ensure() {
    var existing = document.getElementById('reviews');
    if (!onHome()) {
      if (existing && existing.getAttribute('data-ttt-reviews')) { closeModal(true); existing.parentNode.removeChild(existing); S.root = null; }
      return;
    }
    if (existing) return;
    var main = document.querySelector('main');
    if (!main) return;
    if (!waitSince) waitSince = Date.now();
    if (!isHydrated(main) && Date.now() - waitSince < 8000) { setTimeout(ensure, 80); return; }
    mount(main);
  }
  function mount(main) {
    waitSince = 0;
    if (!document.getElementById('ttt-reviews-css')) { var st = el('style', { id: 'ttt-reviews-css' }); st.textContent = CSS; document.head.appendChild(st); }
    var sec = build(); S.root = sec;
    main.parentNode.insertBefore(sec, main.nextSibling);
    S.service = ''; S.rating = 0; S.loading = true; S.error = '';
    renderSummary(); renderFilters(); renderList(false);
    fetchPage(false).then(function () { handleDeepLink(); });
  }
  function handleDeepLink() {
    if (!/[?&]review=1(&|$)/.test(location.search)) return;
    try { history.replaceState(null, '', '/#reviews'); } catch (e) { /* ignore */ }
    var s = document.getElementById('reviews');
    if (s && s.scrollIntoView) s.scrollIntoView({ block: 'start' });
    setTimeout(function () { openForm(null); }, 350);
  }

  window.__tttReviews = { ensure: ensure };
  var queued = false;
  new MutationObserver(function () {
    if (queued) return; queued = true;
    setTimeout(function () { queued = false; ensure(); }, 60);
  }).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('popstate', ensure);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensure); else ensure();
})();
