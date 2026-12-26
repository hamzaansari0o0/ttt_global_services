<?php
/**
 * /admin/  —  TTT Global Services admin panel (login + dashboard shell).
 * Data is loaded by assets/admin.js from api.php (session-protected).
 */
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/auth.php';

const ADMIN_ASSET_VERSION = '7';

// A link inside an old page (shown in the dashboard frame) pointed back to /admin/:
// open the dashboard in the whole window instead of nesting it inside the frame.
if (strtolower($_SERVER['HTTP_SEC_FETCH_DEST'] ?? '') === 'iframe') {
    ttt_no_cache();
    header('X-Frame-Options: SAMEORIGIN');
    header("Content-Security-Policy: default-src 'none'; script-src 'self'; frame-ancestors 'self'");
    echo '<!DOCTYPE html><meta charset="utf-8"><script src="assets/frame-exit.js"></script>';
    exit;
}

admin_security_headers();
admin_session_start();

$action = $_POST['action'] ?? '';

// ---- POST: login / logout (Post/Redirect/Get) ----
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!admin_check_csrf($_POST['csrf'] ?? null)) {
        $_SESSION['flash'] = 'Your session expired. Please try again.';
        header('Location: ./', true, 303);
        exit;
    }
    if ($action === 'login') {
        $err = admin_attempt_login(trim((string) ($_POST['username'] ?? '')), (string) ($_POST['password'] ?? ''));
        if ($err) {
            $_SESSION['flash'] = $err;
            $_SESSION['last_user'] = substr(trim((string) ($_POST['username'] ?? '')), 0, 60);
        }
    } elseif ($action === 'logout') {
        admin_logout();
        admin_session_start();
        $_SESSION['flash_ok'] = 'You have been signed out.';
    }
    header('Location: ./', true, 303);
    exit;
}

$loggedIn = admin_is_logged_in();
$csrf = admin_csrf_token();
$flash = $_SESSION['flash'] ?? '';
$flashOk = $_SESSION['flash_ok'] ?? '';
unset($_SESSION['flash'], $_SESSION['flash_ok']);

/*
 * ONE sidebar for everything. Two kinds of tabs:
 *   form   = website form submissions (one per file in api/forms/)
 *   legacy = old static admin pages, shown inside this dashboard (served by gate.php)
 * New working tabs (e.g. Social Links) will replace their legacy entry here.
 */
$tabs = [];
if ($loggedIn) {
    foreach (ttt_all_forms() as $id => $f) {
        $tabs[$id] = ['group' => 'Submissions', 'kind' => 'form', 'label' => $f['admin_tab'] ?? $f['title'] ?? $id,
                      'sub' => ($f['title'] ?? '') . ' · submitted from the website'];
    }
    $pendingReviews = 0;
    try {
        require_once dirname(__DIR__) . '/api/lib/reviews.php';
        if (ttt_reviews_available()) {
            $pendingReviews = (int) ttt_reviews_db()->query("SELECT COUNT(*) FROM reviews WHERE status = 'pending'")->fetchColumn();
        }
    } catch (Throwable $e) {
        error_log('[ttt-admin] review count failed: ' . $e->getMessage());
    }
    $tabs['reviews'] = ['group' => 'Customer feedback', 'kind' => 'reviews', 'label' => 'Reviews', 'tag' => $pendingReviews ?: '',
                        'sub' => 'Ratings and comments posted by visitors (with or without an account) · edit, hide or delete'];
    foreach ([
        'courses'        => ['Courses', 'courses/'],
        'tours'          => ['Tours', 'tours/'],
        'blogs'          => ['Blogs', 'blogs/'],
        'certifications' => ['Certifications', 'certifications/'],
        'social-links'   => ['Social Links', 'settings/social-links/'],
        'edit-content'   => ['Edit Content', 'edit-content/'],
    ] as $id => [$label, $path]) {
        $tabs[$id] = ['group' => 'Website content', 'kind' => 'legacy', 'label' => $label, 'path' => $path,
                      'sub' => 'Old panel page · changes made here are not saved yet'];
    }
}
$tab = (string) ($_GET['tab'] ?? '');
if (!isset($tabs[$tab])) {
    $tab = (string) array_key_first($tabs);
}
$current = $tabs[$tab] ?? null;
$v = '?v=' . ADMIN_ASSET_VERSION;
?><!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title><?= $loggedIn ? 'Admin Dashboard' : 'Admin Login' ?> | TTT Global Services</title>
<link rel="icon" href="/favicon.png">
<link rel="stylesheet" href="assets/admin.css<?= $v ?>">
<?php if ($loggedIn && $current['kind'] === 'reviews'): ?><link rel="stylesheet" href="assets/admin-reviews.css<?= $v ?>"><?php endif; ?>
</head>
<?php if (!$loggedIn): ?>
<body class="login-page">
  <main class="login-wrap">
    <div class="login-card">
      <div class="login-brand">
        <img src="/ttt-final-logo.png" alt="TTT Global Services" width="64" height="64">
        <div>
          <strong>TTT Global Services</strong>
          <span>Admin Panel</span>
        </div>
      </div>
      <h1>Sign in</h1>
      <p class="login-sub">Enter your admin credentials to continue.</p>
      <?php if ($flash): ?><div class="alert alert-error" role="alert"><?= admin_e($flash) ?></div><?php endif; ?>
      <?php if ($flashOk): ?><div class="alert alert-ok" role="status"><?= admin_e($flashOk) ?></div><?php endif; ?>
      <form method="post" action="./" class="login-form" autocomplete="on">
        <input type="hidden" name="action" value="login">
        <input type="hidden" name="csrf" value="<?= admin_e($csrf) ?>">
        <label for="username">Username</label>
        <input id="username" name="username" type="text" required autocomplete="username" autocapitalize="none" spellcheck="false"
               value="<?= admin_e($_SESSION['last_user'] ?? '') ?>" <?= empty($_SESSION['last_user']) ? 'autofocus' : '' ?>>
        <label for="password">Password</label>
        <input id="password" name="password" type="password" required autocomplete="current-password" <?= empty($_SESSION['last_user']) ? '' : 'autofocus' ?>>
        <button type="submit" class="btn btn-primary btn-block">Sign In</button>
      </form>
      <a class="login-back" href="/">&larr; Back to website</a>
    </div>
  </main>
</body>
<?php unset($_SESSION['last_user']); else: ?>
<body class="dash<?= $current['kind'] === 'legacy' ? ' dash-legacy' : '' ?><?= $current['kind'] === 'reviews' ? ' dash-reviews' : '' ?>" data-csrf="<?= admin_e($csrf) ?>" data-form="<?= $current['kind'] === 'form' ? admin_e($tab) : '' ?>">
  <aside class="sidebar" id="sidebar">
    <div class="side-brand">
      <img src="/ttt-final-logo.png" alt="" width="40" height="40">
      <div><strong>TTT Global</strong><span>Admin Panel</span></div>
    </div>
    <nav class="side-nav" aria-label="Admin sections">
      <?php $group = null; foreach ($tabs as $id => $t): ?>
        <?php if ($t['group'] !== $group): $group = $t['group']; ?>
          <span class="side-label<?= $id === array_key_first($tabs) ? '' : ' side-label-gap' ?>"><?= admin_e($group) ?></span>
        <?php endif; ?>
        <a href="?tab=<?= admin_e($id) ?>" class="side-link<?= $id === $tab ? ' active' : '' ?>"<?= $id === $tab ? ' aria-current="page"' : '' ?>>
          <span class="side-ico" aria-hidden="true"></span><span class="side-text"><?= admin_e($t['label']) ?></span>
          <?php if (!empty($t['tag'])): ?><em class="side-tag" title="Waiting for approval"><?= admin_e((string) $t['tag']) ?></em><?php endif; ?>
        </a>
      <?php endforeach; ?>
    </nav>
    <div class="side-foot">
      <a href="/" class="side-link side-link-muted" target="_blank" rel="noopener">View website &nearr;</a>
    </div>
  </aside>
  <div class="side-overlay" id="sideOverlay" hidden></div>

  <div class="main">
    <header class="topbar">
      <button class="icon-btn menu-btn" id="menuBtn" type="button" aria-label="Open menu" aria-controls="sidebar" aria-expanded="false"><span></span><span></span><span></span></button>
      <div class="top-title">
        <h1><?= admin_e($current['label']) ?></h1>
        <p><?= admin_e($current['sub']) ?></p>
      </div>
      <div class="top-user">
        <span class="user-chip"><span class="avatar" aria-hidden="true">A</span><?= admin_e(ADMIN_USERNAME) ?></span>
        <form method="post" action="./">
          <input type="hidden" name="action" value="logout">
          <input type="hidden" name="csrf" value="<?= admin_e($csrf) ?>">
          <button type="submit" class="btn btn-ghost">Logout</button>
        </form>
      </div>
    </header>

    <?php if ($current['kind'] === 'legacy'): ?>
    <section class="legacy">
      <iframe class="legacy-frame" src="/admin/<?= admin_e($current['path']) ?>?embed=1" title="<?= admin_e($current['label']) ?>"></iframe>
    </section>
  </div>
    <?php elseif ($current['kind'] === 'reviews'): ?>
    <section class="stats stats-5" aria-label="Review summary">
      <div class="stat"><span>Total reviews</span><strong id="rvStatTotal">&ndash;</strong></div>
      <div class="stat"><span>Published</span><strong id="rvStatPublished">&ndash;</strong></div>
      <div class="stat"><span>Pending approval</span><strong id="rvStatPending">&ndash;</strong></div>
      <div class="stat"><span>Hidden</span><strong id="rvStatHidden">&ndash;</strong></div>
      <div class="stat"><span>Average rating</span><strong id="rvStatAvg">&ndash;</strong></div>
    </section>

    <section class="panel">
      <div class="rv-tabs" id="rvTabs" role="tablist" aria-label="Filter reviews by status"></div>
      <div class="toolbar">
        <div class="search">
          <input type="search" id="rvSearch" placeholder="Search by name, phone, e-mail, location or comment..." aria-label="Search reviews">
        </div>
        <select id="rvService" aria-label="Filter by service"><option value="">All services</option></select>
        <select id="rvRating" aria-label="Filter by rating">
          <option value="">All ratings</option>
          <option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option>
          <option value="2">2 stars</option><option value="1">1 star</option>
        </select>
        <button class="btn btn-ghost" id="rvRefresh" type="button">Refresh</button>
      </div>
      <div class="table-wrap">
        <table class="table rv-table">
          <thead><tr>
            <th scope="col">Reviewer</th><th scope="col">Rating</th><th scope="col">Review</th>
            <th scope="col">Date</th><th scope="col">Status</th><th scope="col" class="col-actions">Actions</th>
          </tr></thead>
          <tbody id="rvBody"><tr><td class="empty" colspan="6">Loading reviews&hellip;</td></tr></tbody>
        </table>
      </div>
      <p class="table-foot" id="rvFoot"></p>
    </section>
  </div>

  <div class="drawer-backdrop" id="rvBackdrop" hidden></div>
  <aside class="drawer" id="rvDrawer" role="dialog" aria-modal="true" aria-labelledby="rvDrawerTitle" hidden>
    <div class="drawer-head">
      <div>
        <span class="drawer-kicker" id="rvDrawerId"></span>
        <h2 id="rvDrawerTitle">Review</h2>
      </div>
      <button class="icon-btn" id="rvDrawerClose" type="button" aria-label="Close details">&times;</button>
    </div>
    <div class="drawer-body" id="rvDrawerBody"></div>
  </aside>
    <?php else: ?>
    <section class="stats" aria-label="Summary">
      <div class="stat"><span>Total submissions</span><strong id="statTotal">&ndash;</strong></div>
      <div class="stat"><span>New (not reviewed)</span><strong id="statNew">&ndash;</strong></div>
      <div class="stat"><span>Received today</span><strong id="statToday">&ndash;</strong></div>
    </section>

    <section class="panel">
      <div class="toolbar">
        <div class="search">
          <input type="search" id="search" placeholder="Search by name, phone, CNIC, course, ID..." aria-label="Search submissions">
        </div>
        <select id="statusFilter" aria-label="Filter by status">
          <option value="">All statuses</option>
        </select>
        <button class="btn btn-ghost" id="refreshBtn" type="button">Refresh</button>
      </div>
      <div class="table-wrap">
        <table class="table" id="table">
          <thead><tr id="thead"></tr></thead>
          <tbody id="tbody"><tr><td class="empty">Loading submissions&hellip;</td></tr></tbody>
        </table>
      </div>
      <p class="table-foot" id="tableFoot"></p>
    </section>
  </div>

  <div class="drawer-backdrop" id="drawerBackdrop" hidden></div>
  <aside class="drawer" id="drawer" role="dialog" aria-modal="true" aria-labelledby="drawerTitle" hidden>
    <div class="drawer-head">
      <div>
        <span class="drawer-kicker" id="drawerId"></span>
        <h2 id="drawerTitle">Submission</h2>
      </div>
      <button class="icon-btn" id="drawerClose" type="button" aria-label="Close details">&times;</button>
    </div>
    <div class="drawer-body" id="drawerBody"></div>
  </aside>
    <?php endif; ?>

  <script src="assets/admin.js<?= $v ?>"></script>
  <?php if ($current['kind'] === 'reviews'): ?><script src="assets/admin-reviews.js<?= $v ?>"></script><?php endif; ?>
</body>
<?php endif; ?>
</html>
