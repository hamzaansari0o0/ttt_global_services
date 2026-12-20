<?php
/**
 * Public user accounts (sign up / sign in) for tttglobalservice.com.
 *
 * - Users live in storage/submissions/users.json (same locked JSON store as the forms; never in git, never web-readable).
 * - Passwords: bcrypt (cost 12). Verification / reset tokens: random 256-bit, only their SHA-256 is stored.
 * - Sessions: own cookie (TTT_USER, HttpOnly, SameSite=Lax, Secure on https, path /api/) and own session folder
 *   (storage/sessions) so the host's session garbage collector can never log people out early.
 * - CSRF token bound to the session, same-origin check, honeypot, per-IP and per-account rate limits.
 * - The admin panel (/admin/) has its own separate login and is not affected by anything in here.
 */
defined('TTT_APP') || exit;

const TTT_USERS_STORE        = 'users';
const TTT_USER_COOKIE        = 'TTT_USER';
const TTT_USER_HINT_COOKIE   = 'ttt_u';              // non-sensitive "someone is signed in" flag read by the site's JS ('1' or 'r')
const TTT_USER_IDLE          = 2 * 3600;             // normal session: signed out after 2 h of inactivity ...
const TTT_USER_MAX_LIFETIME  = 12 * 3600;            // ... or 12 h in total
const TTT_USER_REMEMBER      = 30 * 86400;           // "Keep me signed in": 30 days
const TTT_VERIFY_TTL         = 48 * 3600;            // e-mail verification link validity
const TTT_RESET_TTL          = 3600;                 // password reset link validity
const TTT_PASSWORD_MIN       = 8;
const TTT_PASSWORD_MAX       = 72;                   // bcrypt only looks at the first 72 bytes
/** true = people must confirm their e-mail address before they can sign in. Switch on once you have seen a verification mail arrive. */
const TTT_REQUIRE_VERIFIED_EMAIL = false;
const TTT_SITE_NAME          = 'TTT Global Services';
const TTT_SUPPORT_EMAIL      = 'info@tttglobalservice.com';

/* ------------------------------------------------------------------ */
/*  Environment                                                        */
/* ------------------------------------------------------------------ */

function ttt_is_local(): bool
{
    return (bool) preg_match('/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/', (string) ($_SERVER['HTTP_HOST'] ?? ''));
}

/** Base URL used inside e-mails. Fixed to the real domain in production so a forged Host header can never poison a link. */
function ttt_site_url(): string
{
    return ttt_is_local() ? (ttt_is_https() ? 'https://' : 'http://') . $_SERVER['HTTP_HOST'] : 'https://tttglobalservice.com';
}

/* ------------------------------------------------------------------ */
/*  Sessions + CSRF                                                    */
/* ------------------------------------------------------------------ */

function ttt_user_cookie_flags(int $lifetime = 0): array
{
    return [
        'lifetime' => $lifetime,
        'path'     => '/api/',
        'secure'   => ttt_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ];
}

/** Starts the account session. With $create=false nothing happens unless the visitor already has a session cookie. */
function ttt_user_session_start(bool $create = true): bool
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return true;
    }
    if (!$create && empty($_COOKIE[TTT_USER_COOKIE])) {
        return false;
    }
    $dir = TTT_STORAGE . '/sessions';
    ttt_ensure_dir($dir);
    session_save_path($dir);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.cookie_httponly', '1');
    ini_set('session.gc_maxlifetime', (string) (TTT_USER_REMEMBER + 86400));
    ini_set('session.gc_probability', '1');
    ini_set('session.gc_divisor', '100');
    session_name(TTT_USER_COOKIE);
    $remember = (($_COOKIE[TTT_USER_HINT_COOKIE] ?? '') === 'r');
    session_set_cookie_params(ttt_user_cookie_flags($remember ? TTT_USER_REMEMBER : 0));
    return session_start();
}

function ttt_user_set_hint(bool $signedIn, bool $remember = false): void
{
    $opts = ['path' => '/', 'secure' => ttt_is_https(), 'httponly' => false, 'samesite' => 'Lax'];
    if ($signedIn) {
        $opts['expires'] = $remember ? time() + TTT_USER_REMEMBER : 0;
        setcookie(TTT_USER_HINT_COOKIE, $remember ? 'r' : '1', $opts);
    } else {
        $opts['expires'] = time() - 3600;
        setcookie(TTT_USER_HINT_COOKIE, '', $opts);
    }
}

function ttt_csrf_token(): string
{
    ttt_user_session_start();
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

/** POST guard: same-origin + CSRF token (header X-CSRF-Token or field _csrf). Answers 403 JSON on failure. */
function ttt_auth_guard_post(): void
{
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
        ttt_json(['ok' => false, 'message' => 'Method not allowed.'], 405);
    }
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin === '' && !empty($_SERVER['HTTP_REFERER'])) {
        $origin = $_SERVER['HTTP_REFERER'];
    }
    if ($origin === '') {
        ttt_json(['ok' => false, 'message' => 'Request not allowed.'], 403);
    }
    $host = parse_url($origin, PHP_URL_HOST);
    if (!$host || strcasecmp($host, explode(':', (string) ($_SERVER['HTTP_HOST'] ?? ''))[0]) !== 0) {
        ttt_json(['ok' => false, 'message' => 'Request not allowed.'], 403);
    }
    $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['_csrf'] ?? '');
    if (!ttt_user_session_start(false) || empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], $sent)) {
        ttt_json(['ok' => false, 'message' => 'Your session has expired. Please refresh the page and try again.', 'csrf' => true], 403);
    }
}

/* ------------------------------------------------------------------ */
/*  Rate limiting by an arbitrary key (e.g. an e-mail address)         */
/* ------------------------------------------------------------------ */

function ttt_rate_key(string $key, int $max, int $windowSeconds, bool $record = true): bool
{
    ttt_ensure_dir(TTT_RATE_DIR);
    $file = TTT_RATE_DIR . '/k-' . hash('sha256', $key) . '.json';
    $now = time();
    $fh = fopen($file, 'c+b');
    if (!$fh) {
        return true;
    }
    flock($fh, LOCK_EX);
    $hits = json_decode(stream_get_contents($fh) ?: '[]', true);
    $hits = array_values(array_filter(is_array($hits) ? $hits : [], function ($t) use ($now, $windowSeconds) {
        return is_int($t) && $t > $now - $windowSeconds;
    }));
    $allowed = count($hits) < $max;
    if ($allowed && $record) {
        $hits[] = $now;
    }
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, json_encode($hits));
    flock($fh, LOCK_UN);
    fclose($fh);
    return $allowed;
}

function ttt_rate_key_clear(string $key): void
{
    $file = TTT_RATE_DIR . '/k-' . hash('sha256', $key) . '.json';
    if (is_file($file)) {
        @unlink($file);
    }
}

/* ------------------------------------------------------------------ */
/*  Validation                                                         */
/* ------------------------------------------------------------------ */

const TTT_DISPOSABLE = [
    'mailinator.com', 'guerrillamail.com', 'guerrillamail.net', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com',
    'trashmail.com', 'throwawaymail.com', 'sharklasers.com', 'getnada.com', 'maildrop.cc', 'dispostable.com', 'fakeinbox.com',
    'mailnesia.com', 'tempmailo.com', 'emailondeck.com', 'mohmal.com', 'burnermail.io',
];
const TTT_TYPO_DOMAINS = [
    'gmial.com' => 'gmail.com', 'gamil.com' => 'gmail.com', 'gmai.com' => 'gmail.com', 'gnail.com' => 'gmail.com', 'gmail.co' => 'gmail.com',
    'gmail.con' => 'gmail.com', 'gmaill.com' => 'gmail.com', 'hotmial.com' => 'hotmail.com', 'hotmai.com' => 'hotmail.com',
    'yaho.com' => 'yahoo.com', 'yahooo.com' => 'yahoo.com', 'yahoo.con' => 'yahoo.com', 'outlok.com' => 'outlook.com', 'outlook.con' => 'outlook.com',
];
const TTT_COMMON_PASSWORDS = [
    'password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop', 'qwerty123', 'iloveyou1', 'welcome1',
    'welcome123', 'admin123', 'letmein123', 'abc12345', 'pakistan1', 'pakistan123', 'china123', 'chinese123', 'passw0rd', 'p@ssw0rd',
    'monkey123', 'dragon123', 'football1', 'baseball1', '11111111', '00000000', 'asdfghjkl', 'zxcvbnm123', 'changeme1', 'test1234',
];

/** @return string|null error message, null when the address is acceptable. Sets $normalized. */
function ttt_check_email(string $raw, ?string &$normalized = null): ?string
{
    $e = strtolower(trim($raw));
    $normalized = $e;
    if ($e === '') {
        return 'Please enter your email address.';
    }
    if (strlen($e) > 254 || !filter_var($e, FILTER_VALIDATE_EMAIL) || strpos($e, '..') !== false || !preg_match('/^[\x21-\x7E]+$/', $e)) {
        return 'Please enter a valid email address.';
    }
    [$local, $domain] = explode('@', $e, 2);
    if (strlen($local) > 64 || strpos($domain, '.') === false) {
        return 'Please enter a valid email address.';
    }
    if (isset(TTT_TYPO_DOMAINS[$domain])) {
        return 'Did you mean ' . $local . '@' . TTT_TYPO_DOMAINS[$domain] . '?';
    }
    if (in_array($domain, TTT_DISPOSABLE, true)) {
        return 'Temporary email addresses are not allowed. Please use your real email.';
    }
    // the domain must be able to receive mail (skipped on a local test machine without internet)
    if (!ttt_is_local() && function_exists('checkdnsrr')
        && !(@checkdnsrr($domain . '.', 'MX') || @checkdnsrr($domain . '.', 'A') || @checkdnsrr($domain . '.', 'AAAA'))) {
        return 'This email domain does not seem to exist. Please check the spelling.';
    }
    return null;
}

function ttt_check_name(string $raw, string $label, ?string &$clean = null): ?string
{
    $v = trim(preg_replace('/\s+/u', ' ', $raw) ?? '');
    $clean = $v;
    if ($v === '') {
        return $label . ' is required.';
    }
    if (mb_strlen($v) > 50) {
        return $label . ' is too long (50 characters maximum).';
    }
    if (!preg_match("/^[\\p{L}\\p{M}][\\p{L}\\p{M} .'’-]*$/u", $v)) {
        return $label . ' may only contain letters, spaces, hyphens and apostrophes.';
    }
    return null;
}

function ttt_check_password(string $pw, string $email = '', string $first = '', string $last = ''): ?string
{
    if (strlen($pw) < TTT_PASSWORD_MIN) {
        return 'Password must be at least ' . TTT_PASSWORD_MIN . ' characters.';
    }
    if (strlen($pw) > TTT_PASSWORD_MAX) {
        return 'Password can be at most ' . TTT_PASSWORD_MAX . ' characters.';
    }
    if (!preg_match('/\p{L}/u', $pw) || !preg_match('/\d/', $pw)) {
        return 'Password must contain at least one letter and one number.';
    }
    if (in_array(strtolower($pw), TTT_COMMON_PASSWORDS, true) || preg_match('/^(.)\1+$/u', $pw)) {
        return 'This password is too common. Please choose a stronger one.';
    }
    $local = strtolower(explode('@', $email)[0] ?? '');
    $lp = strtolower($pw);
    if (strlen($local) >= 4 && strpos($lp, $local) !== false) {
        return 'Password must not contain your email name.';
    }
    foreach ([$first, $last] as $n) {
        $n = strtolower(trim($n));
        if (mb_strlen($n) >= 4 && strpos($lp, $n) !== false) {
            return 'Password must not contain your name.';
        }
    }
    return null;
}

function ttt_hash_password(string $pw): string
{
    return password_hash($pw, PASSWORD_BCRYPT, ['cost' => 12]);
}

/* ------------------------------------------------------------------ */
/*  User store                                                         */
/* ------------------------------------------------------------------ */

function ttt_users_all(): array
{
    return ttt_read_records(TTT_USERS_STORE);
}

function ttt_user_find_email(string $email): ?array
{
    foreach (ttt_users_all() as $u) {
        if (($u['email'] ?? '') === $email) {
            return $u;
        }
    }
    return null;
}

function ttt_user_find_id(string $id): ?array
{
    foreach (ttt_users_all() as $u) {
        if (($u['id'] ?? '') === $id) {
            return $u;
        }
    }
    return null;
}

/** Looks a user up by the SHA-256 of an emailed token. $field = verify | reset */
function ttt_user_find_token(string $field, string $token): ?array
{
    if (!preg_match('/^[a-f0-9]{64}$/', $token)) {
        return null;
    }
    $hash = hash('sha256', $token);
    foreach (ttt_users_all() as $u) {
        if (!empty($u[$field . '_hash']) && hash_equals($u[$field . '_hash'], $hash)) {
            return $u;
        }
    }
    return null;
}

/** What the browser is allowed to see about a user. */
function ttt_user_public(array $u): array
{
    return [
        'id'        => $u['id'],
        'firstName' => $u['first_name'],
        'lastName'  => $u['last_name'],
        'email'     => $u['email'],
        'verified'  => !empty($u['email_verified_at']),
        'createdAt' => $u['created_at'],
        'lastLogin' => $u['last_login_at'] ?? null,
    ];
}

function ttt_user_patch(string $id, array $changes): ?array
{
    return ttt_update_records(TTT_USERS_STORE, function (array $users, &$result) use ($id, $changes) {
        foreach ($users as &$u) {
            if (($u['id'] ?? '') === $id) {
                $u = array_merge($u, $changes);
                $result = $u;
                break;
            }
        }
        return $users;
    });
}

/* ------------------------------------------------------------------ */
/*  Login state                                                        */
/* ------------------------------------------------------------------ */

function ttt_user_login(array $user, bool $remember): void
{
    ttt_user_session_start();
    session_regenerate_id(true);                              // new id = no session fixation
    $csrf = bin2hex(random_bytes(32));
    $_SESSION = [
        'uid'       => $user['id'],
        'login_at'  => time(),
        'last_seen' => time(),
        'remember'  => $remember,
        'csrf'      => $csrf,
    ];
    ttt_user_set_hint(true, $remember);
}

function ttt_user_logout(): void
{
    if (ttt_user_session_start(false)) {
        $_SESSION = [];
        $p = session_get_cookie_params();
        setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => $p['path'], 'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Lax']);
        session_destroy();
    }
    ttt_user_set_hint(false);
}

/** The signed-in user (full record) or null. Enforces idle/absolute timeouts and password-change invalidation. */
function ttt_user_current(): ?array
{
    if (!ttt_user_session_start(false) || empty($_SESSION['uid'])) {
        return null;
    }
    $now = time();
    $remember = !empty($_SESSION['remember']);
    $idle = $remember ? TTT_USER_REMEMBER : TTT_USER_IDLE;
    $max = $remember ? TTT_USER_REMEMBER : TTT_USER_MAX_LIFETIME;
    $user = ttt_user_find_id((string) $_SESSION['uid']);
    $bad = !$user
        || ($now - (int) ($_SESSION['last_seen'] ?? 0)) > $idle
        || ($now - (int) ($_SESSION['login_at'] ?? 0)) > $max
        || (int) ($user['pw_changed_at'] ?? 0) > (int) ($_SESSION['login_at'] ?? 0)
        || !empty($user['disabled']);
    if ($bad) {
        ttt_user_logout();
        return null;
    }
    $_SESSION['last_seen'] = $now;
    return $user;
}

/* ------------------------------------------------------------------ */
/*  E-mail                                                             */
/* ------------------------------------------------------------------ */

function ttt_mail_from(): string
{
    $host = ttt_is_local() ? 'tttglobalservice.com' : preg_replace('/^www\./', '', strtolower(explode(':', (string) ($_SERVER['HTTP_HOST'] ?? 'tttglobalservice.com'))[0]));
    return 'no-reply@' . $host;
}

function ttt_send_mail(string $to, string $subject, string $text, string $html): bool
{
    $from = ttt_mail_from();
    $boundary = 'b' . bin2hex(random_bytes(12));
    $headers = [
        'From: ' . TTT_SITE_NAME . ' <' . $from . '>',
        'Reply-To: ' . TTT_SUPPORT_EMAIL,
        'MIME-Version: 1.0',
        'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
        'X-Mailer: TTT-Accounts',
    ];
    $body = "--$boundary\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($text))
        . "--$boundary\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n"
        . chunk_split(base64_encode($html))
        . "--$boundary--";
    $encSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    if (ttt_is_local()) {                                     // local test machine has no mail server: keep the mail where the developer can read it
        ttt_ensure_dir(TTT_STORAGE);
        file_put_contents(TTT_STORAGE . '/mail-outbox.log', "=== " . date('c') . " TO: $to\nSUBJECT: $subject\n$text\n\n", FILE_APPEND | LOCK_EX);
        return true;
    }
    $ok = @mail($to, $encSubject, $body, implode("\r\n", $headers));
    if (!$ok) {
        error_log('[ttt-accounts] mail() failed for a ' . $subject . ' message');
    }
    return $ok;
}

function ttt_mail_layout(string $heading, string $intro, string $buttonLabel, string $url, string $outro): string
{
    $e = function ($s) { return htmlspecialchars($s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); };
    return '<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif;color:#151d2d">'
        . '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">'
        . '<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:14px;overflow:hidden">'
        . '<tr><td style="background:#e1000a;padding:22px 28px;color:#fff;font-size:18px;font-weight:700">' . $e(TTT_SITE_NAME) . '</td></tr>'
        . '<tr><td style="padding:30px 28px 8px"><h1 style="margin:0 0 14px;font-size:22px">' . $e($heading) . '</h1>'
        . '<p style="margin:0 0 22px;font-size:15px;line-height:1.6;color:#374151">' . $e($intro) . '</p>'
        . '<p style="margin:0 0 24px"><a href="' . $e($url) . '" style="display:inline-block;background:#e1000a;color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:10px;font-size:15px">' . $e($buttonLabel) . '</a></p>'
        . '<p style="margin:0 0 6px;font-size:13px;line-height:1.6;color:#6b7280">If the button does not work, copy this link into your browser:<br><a href="' . $e($url) . '" style="color:#e1000a;word-break:break-all">' . $e($url) . '</a></p>'
        . '<p style="margin:18px 0 0;font-size:13px;line-height:1.6;color:#6b7280">' . $e($outro) . '</p></td></tr>'
        . '<tr><td style="padding:22px 28px 26px;font-size:12px;color:#9ca3af">' . $e(TTT_SITE_NAME) . ' &middot; Lahore, Pakistan &middot; ' . $e(TTT_SUPPORT_EMAIL) . '</td></tr>'
        . '</table></td></tr></table></body></html>';
}

/** Creates a fresh verification token for the user and e-mails the link. Returns whether the mail was handed to the mail system. */
function ttt_send_verification(array $user): bool
{
    $token = bin2hex(random_bytes(32));
    ttt_user_patch($user['id'], ['verify_hash' => hash('sha256', $token), 'verify_expires' => time() + TTT_VERIFY_TTL]);
    $url = ttt_site_url() . '/api/auth.php?action=verify&token=' . $token;
    $name = $user['first_name'];
    $text = "Hi $name,\n\nWelcome to " . TTT_SITE_NAME . "! Please confirm your email address by opening this link (valid for 48 hours):\n\n$url\n\n"
        . "If you did not create this account, you can safely ignore this email.\n\n" . TTT_SITE_NAME;
    $html = ttt_mail_layout('Confirm your email address', "Hi $name, welcome to " . TTT_SITE_NAME . '! Please confirm your email address to finish setting up your account. This link is valid for 48 hours.',
        'Verify my email', $url, 'If you did not create this account, you can safely ignore this email.');
    return ttt_send_mail($user['email'], 'Confirm your email address - ' . TTT_SITE_NAME, $text, $html);
}

function ttt_send_reset(array $user): bool
{
    $token = bin2hex(random_bytes(32));
    ttt_user_patch($user['id'], ['reset_hash' => hash('sha256', $token), 'reset_expires' => time() + TTT_RESET_TTL]);
    $url = ttt_site_url() . '/reset-password/?token=' . $token;
    $name = $user['first_name'];
    $text = "Hi $name,\n\nWe received a request to reset your password. Open this link to choose a new one (valid for 1 hour):\n\n$url\n\n"
        . "If you did not ask for this, you can safely ignore this email; your password will not change.\n\n" . TTT_SITE_NAME;
    $html = ttt_mail_layout('Reset your password', "Hi $name, we received a request to reset your " . TTT_SITE_NAME . ' password. This link is valid for 1 hour.',
        'Choose a new password', $url, 'If you did not ask for this, you can safely ignore this email. Your password will not change.');
    return ttt_send_mail($user['email'], 'Reset your password - ' . TTT_SITE_NAME, $text, $html);
}
