<?php
/**
 * Session-based authentication for /admin/ (server side; nothing relies on client JS).
 */
defined('TTT_APP') || exit;
require_once __DIR__ . '/admin-config.php';

function admin_security_headers(): void
{
    ttt_no_cache();
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('X-Robots-Tag: noindex, nofollow');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
    header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; "
        . "connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'; object-src 'none'");
    if (ttt_is_https()) {
        header('Strict-Transport-Security: max-age=31536000');
    }
}

function admin_session_start(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.cookie_httponly', '1');
    session_name('TTT_ADMIN');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/admin/',
        'secure'   => ttt_is_https(),
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
}

/** True when a valid, non-expired admin session exists (also refreshes the idle timer). */
function admin_is_logged_in(): bool
{
    admin_session_start();
    if (empty($_SESSION['admin_user'])) {
        return false;
    }
    $now = time();
    $expired = ($now - ($_SESSION['last_seen'] ?? 0)) > ADMIN_IDLE_TIMEOUT
            || ($now - ($_SESSION['login_at'] ?? 0)) > ADMIN_MAX_LIFETIME
            || !hash_equals($_SESSION['ua'] ?? '', hash('sha256', $_SERVER['HTTP_USER_AGENT'] ?? ''));
    if ($expired) {
        admin_logout();
        admin_session_start();
        $_SESSION['flash'] = 'Your session has expired. Please sign in again.';
        return false;
    }
    $_SESSION['last_seen'] = $now;
    return true;
}

function admin_csrf_token(): string
{
    admin_session_start();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function admin_check_csrf(?string $token): bool
{
    admin_session_start();
    return is_string($token) && !empty($_SESSION['csrf']) && hash_equals($_SESSION['csrf'], $token);
}

/** Returns null on success or an error message. */
function admin_attempt_login(string $user, string $pass): ?string
{
    if (!ttt_rate_limit('login', ADMIN_MAX_ATTEMPTS, ADMIN_LOCK_WINDOW, false)) {
        return 'Too many failed attempts. Please wait 15 minutes and try again.';
    }
    $userOk = hash_equals(ADMIN_USERNAME, $user);
    $passOk = password_verify($pass, ADMIN_PASSWORD_HASH);   // always run, to keep timing constant
    if (!$userOk || !$passOk) {
        ttt_rate_limit('login', ADMIN_MAX_ATTEMPTS, ADMIN_LOCK_WINDOW, true);
        usleep(400000);
        return 'Invalid username or password.';
    }
    ttt_rate_limit_clear('login');
    admin_session_start();
    session_regenerate_id(true);
    $_SESSION = [
        'admin_user' => ADMIN_USERNAME,
        'login_at'   => time(),
        'last_seen'  => time(),
        'ua'         => hash('sha256', $_SERVER['HTTP_USER_AGENT'] ?? ''),
        'csrf'       => bin2hex(random_bytes(32)),
    ];
    return null;
}

function admin_logout(): void
{
    admin_session_start();
    $_SESSION = [];
    $p = session_get_cookie_params();
    setcookie(session_name(), '', [
        'expires'  => time() - 3600,
        'path'     => $p['path'],
        'secure'   => $p['secure'],
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_destroy();
}

function admin_e($s): string
{
    return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
