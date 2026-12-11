<?php
/**
 * /admin/login (the old panel's "Logout" link) is routed here by admin/.htaccess.
 * Signs the admin out and returns to the login screen.
 *
 * Next.js PREFETCHES links that are visible on screen by requesting their *.txt data files.
 * Those requests must never log anyone out, so they only get a 401: on a real click the
 * Next.js router then falls back to a full page load of /admin/login, which logs out.
 * A GET logout is otherwise safe: the session cookie is SameSite=Strict, so other sites cannot trigger it.
 */
require dirname(__DIR__) . '/api/lib/bootstrap.php';
require dirname(__DIR__) . '/api/lib/auth.php';

admin_security_headers();

// Real clicks/page loads are "navigate" requests; Next.js prefetches are fetch() calls ("cors"/"same-origin").
$mode = strtolower((string) ($_SERVER['HTTP_SEC_FETCH_MODE'] ?? 'navigate'));
if ($mode !== 'navigate' || preg_match('/\.txt$/', (string) ($_GET['p'] ?? '')) || isset($_GET['_rsc'])
    || isset($_SERVER['HTTP_RSC']) || isset($_SERVER['HTTP_NEXT_ROUTER_PREFETCH'])) {
    http_response_code(401);
    exit;
}

if (admin_is_logged_in()) {
    admin_logout();
    admin_session_start();
    $_SESSION['flash_ok'] = 'You have been signed out.';
}
header('Location: /admin/', true, 303);
exit;
