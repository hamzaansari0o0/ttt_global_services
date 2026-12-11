<?php
/**
 * /admin/gate.php  —  serves the OLD static admin pages (Courses, Tours, Blogs, Certifications,
 * Edit Content, Social Links) only to a logged-in admin. admin/.htaccess routes those URLs here.
 * Their files are unchanged; without a valid session nothing under them is served.
 */
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/auth.php';

const GATE_SECTIONS = ['courses', 'tours', 'blogs', 'certifications', 'edit-content', 'settings'];
const GATE_TYPES = [
    'html' => 'text/html; charset=utf-8',
    'txt'  => 'text/plain; charset=utf-8',
];

/** Old page folder => tab id in the new dashboard (admin/index.php) */
const GATE_TABS = [
    'courses'               => 'courses',
    'tours'                 => 'tours',
    'blogs'                 => 'blogs',
    'certifications'        => 'certifications',
    'settings/social-links' => 'social-links',
    'edit-content'          => 'edit-content',
];

/** Hides the old panel's own sidebar, header, site footer and WhatsApp button when shown inside the dashboard. */
const GATE_EMBED_CSS = '<style id="ttt-embed">'
    . 'body>main>.min-h-screen>aside,body>main>.min-h-screen>div>header,body>footer,body>div.block,body>a.fixed{display:none!important}'
    . 'body>main>.min-h-screen{min-height:0!important}'
    . '</style>';

$p = (string) ($_GET['p'] ?? '');
$section = explode('/', $p)[0];
$isPageData = (bool) preg_match('/\.txt$/', $p);      // Next.js client-side navigation data
$dest = strtolower((string) ($_SERVER['HTTP_SEC_FETCH_DEST'] ?? ''));
$embed = $dest === 'iframe' || isset($_GET['embed']);

if (!admin_is_logged_in()) {
    ttt_no_cache();
    if ($isPageData) {                                 // the Next.js router then reloads the page → login
        http_response_code(401);
        exit;
    }
    header('Location: /admin/', true, 302);
    exit;
}

if (!in_array($section, GATE_SECTIONS, true) || !preg_match('#^[A-Za-z0-9._~$/-]+$#', $p) || strpos($p, '..') !== false) {
    http_response_code(404);
    exit('Not found');
}

// Opened directly in the browser tab: show it inside the dashboard instead (one sidebar for everything)
if (!$isPageData && !$embed && $dest === 'document') {
    $tab = 'courses';
    foreach (GATE_TABS as $prefix => $id) {
        if (strpos(rtrim($p, '/') . '/', $prefix . '/') === 0) {
            $tab = $id;
        }
    }
    header('Location: /admin/?tab=' . $tab, true, 302);
    exit;
}

$file = __DIR__ . '/' . $p;
if (is_dir($file)) {
    if (substr($p, -1) !== '/') {                      // same behaviour as Apache: folder URLs end with "/"
        $qs = $_GET;
        unset($qs['p']);
        header('Location: /admin/' . $p . '/' . ($qs ? '?' . http_build_query($qs) : ''), true, 301);
        exit;
    }
    $file .= 'index.html';
}
$real = realpath($file);
$ext = strtolower(pathinfo((string) $real, PATHINFO_EXTENSION));
if (!$real || strpos($real, realpath(__DIR__ . '/' . $section)) !== 0 || !is_file($real) || !isset(GATE_TYPES[$ext])) {
    http_response_code(404);
    exit('Not found');
}

$body = file_get_contents($real);
if ($ext === 'html') {
    $body = preg_replace('#</head>#', GATE_EMBED_CSS . '</head>', $body, 1);
}

ttt_no_cache();
header('Content-Type: ' . GATE_TYPES[$ext]);
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');                  // may only be framed by our own dashboard
header("Content-Security-Policy: frame-ancestors 'self'");
header('Referrer-Policy: same-origin');
header('X-Robots-Tag: noindex, nofollow');
header('Content-Length: ' . strlen($body));
echo $body;
