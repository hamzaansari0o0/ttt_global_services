<?php
/**
 * Account API for the public site.   /api/auth.php?action=<name>
 *
 *   GET  me                  -> {authenticated, user?, csrf}           (csrf token for the next POST)
 *   POST signup | signin | signout | forgot | reset
 *   POST resend-verification | profile | password | delete             (signed-in users)
 *   GET  verify&token=...    -> redirect (link inside the verification e-mail)
 *
 * Every answer is JSON {ok, message?, errors?{field:msg}, ...} except `verify`, which redirects.
 * Every POST needs the same-origin check + CSRF token (see ttt_auth_guard_post in lib/users.php).
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/users.php';

const TTT_DUMMY_HASH = '$2y$12$8kBGM5M1AFKwkklwxc.vY.qgnHsjUFIzANVd.yZZE0yEzbI6TDkIe';   // only used to keep sign-in timing constant

function auth_fail(string $message, int $status = 400, array $extra = []): void
{
    ttt_json(array_merge(['ok' => false, 'message' => $message], $extra), $status);
}

function auth_require_user(): array
{
    $u = ttt_user_current();
    if (!$u) {
        auth_fail('Please sign in to continue.', 401, ['signedOut' => true]);
    }
    return $u;
}

function auth_post(string $key): string
{
    $v = $_POST[$key] ?? '';
    return is_string($v) ? $v : '';
}

$action = (string) ($_GET['action'] ?? '');

try {
    switch ($action) {

        /* ------------------------------------------------ session info */
        case 'me': {
            $user = ttt_user_current();
            $out = ['ok' => true, 'authenticated' => (bool) $user];
            if ($user) {
                $out['user'] = ttt_user_public($user);
                $out['csrf'] = ttt_csrf_token();
            } else {
                if (isset($_COOKIE[TTT_USER_HINT_COOKIE])) {
                    ttt_user_set_hint(false);                   // stale "signed in" hint after expiry
                }
                if (!empty($_GET['csrf'])) {
                    $out['csrf'] = ttt_csrf_token();
                }
            }
            ttt_json($out);
        }

        /* ------------------------------------------------ sign up */
        case 'signup': {
            ttt_auth_guard_post();
            if (trim(auth_post('website')) !== '') {                         // honeypot
                ttt_json(['ok' => true, 'message' => 'Account created.']);
            }
            if (!ttt_rate_limit('signup', 5, 3600, false)) {
                auth_fail('Too many sign-up attempts from your network. Please try again in an hour.', 429);
            }
            $errors = [];
            $first = $last = '';
            if ($m = ttt_check_name(auth_post('firstName'), 'First name', $first)) { $errors['firstName'] = $m; }
            if ($m = ttt_check_name(auth_post('lastName'), 'Last name', $last)) { $errors['lastName'] = $m; }
            $email = '';
            if ($m = ttt_check_email(auth_post('email'), $email)) { $errors['email'] = $m; }
            $password = auth_post('password');
            if ($m = ttt_check_password($password, $email, $first, $last)) { $errors['password'] = $m; }
            if (auth_post('agreeToTerms') !== '1') { $errors['agreeToTerms'] = 'Please accept the Privacy Policy to continue.'; }
            if ($errors) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => $errors]);
            }

            $hash = ttt_hash_password($password);
            $created = ttt_update_records(TTT_USERS_STORE, function (array $users, &$result) use ($first, $last, $email, $hash) {
                foreach ($users as $u) {
                    if (($u['email'] ?? '') === $email) {
                        $result = null;                                      // already registered
                        return $users;
                    }
                }
                $user = [
                    'id'                => ttt_new_id('USR', $users),
                    'first_name'        => $first,
                    'last_name'         => $last,
                    'email'             => $email,
                    'password_hash'     => $hash,
                    'created_at'        => date('c'),
                    'email_verified_at' => null,
                    'last_login_at'     => null,
                    'login_count'       => 0,
                    'pw_changed_at'     => 0,
                    'signup_ip'         => ttt_client_ip(),
                ];
                $users[] = $user;
                $result = $user;
                return $users;
            });
            if (!$created) {
                auth_fail('Please correct the highlighted fields.', 409, ['errors' => ['email' => 'An account with this email already exists. Please sign in.']]);
            }
            ttt_rate_limit('signup', 5, 3600, true);

            $mailed = ttt_send_verification($created);
            if (TTT_REQUIRE_VERIFIED_EMAIL) {
                ttt_json(['ok' => true, 'needsVerification' => true, 'mailed' => $mailed,
                    'message' => 'Account created. Please check your email and click the verification link to sign in.']);
            }
            ttt_user_login($created, false);
            ttt_user_patch($created['id'], ['last_login_at' => date('c'), 'login_count' => 1]);
            ttt_json(['ok' => true, 'mailed' => $mailed, 'user' => ttt_user_public($created), 'csrf' => $_SESSION['csrf'],
                'message' => 'Your account has been created.']);
        }

        /* ------------------------------------------------ sign in */
        case 'signin': {
            ttt_auth_guard_post();
            $email = strtolower(trim(auth_post('email')));
            $password = auth_post('password');
            if ($email === '' || $password === '') {
                auth_fail('Please enter your email and password.', 422, ['errors' => [
                    'email' => $email === '' ? 'Please enter your email address.' : '',
                    'password' => $password === '' ? 'Please enter your password.' : '',
                ]]);
            }
            $emailKey = 'signin-email|' . $email;
            if (!ttt_rate_limit('signin', 10, 900, false) || !ttt_rate_key($emailKey, 5, 900, false)) {
                auth_fail('Too many failed attempts. Please wait 15 minutes, or reset your password.', 429);
            }
            $user = ttt_user_find_email($email);
            $ok = password_verify($password, $user['password_hash'] ?? TTT_DUMMY_HASH);   // always runs: constant timing
            if (!$user || !$ok) {
                ttt_rate_limit('signin', 10, 900, true);
                ttt_rate_key($emailKey, 5, 900, true);
                usleep(350000);
                auth_fail('Incorrect email or password.', 401);
            }
            if (!empty($user['disabled'])) {
                auth_fail('This account has been disabled. Please contact us for help.', 403);
            }
            if (TTT_REQUIRE_VERIFIED_EMAIL && empty($user['email_verified_at'])) {
                auth_fail('Please verify your email address first. We sent you a link when you signed up.', 403, ['needsVerification' => true]);
            }
            ttt_rate_key_clear($emailKey);
            $remember = auth_post('remember') === '1';
            $patch = ['last_login_at' => date('c'), 'login_count' => (int) ($user['login_count'] ?? 0) + 1];
            if (password_needs_rehash($user['password_hash'], PASSWORD_BCRYPT, ['cost' => 12])) {
                $patch['password_hash'] = ttt_hash_password($password);
            }
            $user = ttt_user_patch($user['id'], $patch) ?: $user;
            ttt_user_login($user, $remember);
            ttt_json(['ok' => true, 'user' => ttt_user_public($user), 'csrf' => $_SESSION['csrf'], 'message' => 'Welcome back!']);
        }

        /* ------------------------------------------------ sign out */
        case 'signout': {
            if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && ttt_user_session_start(false)) {
                ttt_auth_guard_post();
            }
            ttt_user_logout();
            ttt_json(['ok' => true]);
        }

        /* ------------------------------------------------ e-mail verification */
        case 'verify': {
            $token = (string) ($_GET['token'] ?? '');
            $user = null;
            if (ttt_rate_limit('verify', 30, 3600)) {
                $user = ttt_user_find_token('verify', $token);
            }
            $valid = $user && (int) ($user['verify_expires'] ?? 0) >= time();
            if ($valid) {
                ttt_user_patch($user['id'], ['email_verified_at' => date('c'), 'verify_hash' => null, 'verify_expires' => null]);
            }
            $signedIn = ttt_user_current() !== null;
            ttt_no_cache();
            header('Referrer-Policy: no-referrer');
            header('Location: ' . ($signedIn ? '/account/' : '/signin/') . '?verify=' . ($valid ? 'ok' : 'invalid'), true, 302);
            exit;
        }

        case 'resend-verification': {
            ttt_auth_guard_post();
            $user = auth_require_user();
            if (!empty($user['email_verified_at'])) {
                ttt_json(['ok' => true, 'message' => 'Your email address is already verified.']);
            }
            if (!ttt_rate_key('resend|' . $user['id'], 3, 3600, true) || !ttt_rate_limit('resend', 10, 3600)) {
                auth_fail('Too many requests. Please try again in a while.', 429);
            }
            $mailed = ttt_send_verification($user);
            ttt_json(['ok' => $mailed, 'message' => $mailed ? 'Verification email sent. Please check your inbox (and spam folder).'
                : 'We could not send the email right now. Please try again later or contact us.'], $mailed ? 200 : 503);
        }

        /* ------------------------------------------------ forgot / reset password */
        case 'forgot': {
            ttt_auth_guard_post();
            $email = strtolower(trim(auth_post('email')));
            $generic = 'If an account exists for that email, a password reset link is on its way. It is valid for 1 hour.';
            if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 254) {
                auth_fail('Please enter a valid email address.', 422, ['errors' => ['email' => 'Please enter a valid email address.']]);
            }
            if (!ttt_rate_limit('forgot', 5, 3600) || !ttt_rate_key('forgot|' . $email, 3, 3600)) {
                auth_fail('Too many requests. Please try again in an hour.', 429);
            }
            $user = ttt_user_find_email($email);
            if ($user && empty($user['disabled'])) {
                ttt_send_reset($user);
            } else {
                usleep(150000);
            }
            ttt_json(['ok' => true, 'message' => $generic]);
        }

        case 'reset': {
            ttt_auth_guard_post();
            if (!ttt_rate_limit('reset', 10, 3600)) {
                auth_fail('Too many attempts. Please try again later.', 429);
            }
            $user = ttt_user_find_token('reset', auth_post('token'));
            if (!$user || (int) ($user['reset_expires'] ?? 0) < time()) {
                auth_fail('This reset link is invalid or has expired. Please request a new one.', 400, ['expired' => true]);
            }
            $password = auth_post('password');
            if ($m = ttt_check_password($password, $user['email'], $user['first_name'], $user['last_name'])) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => ['password' => $m]]);
            }
            ttt_user_patch($user['id'], [
                'password_hash'     => ttt_hash_password($password),
                'pw_changed_at'     => time(),
                'reset_hash'        => null,
                'reset_expires'     => null,
                'email_verified_at' => $user['email_verified_at'] ?: date('c'),     // they proved they own the mailbox
            ]);
            ttt_json(['ok' => true, 'message' => 'Your password has been changed. You can now sign in.']);
        }

        /* ------------------------------------------------ signed-in actions */
        case 'profile': {
            ttt_auth_guard_post();
            $user = auth_require_user();
            $errors = [];
            $first = $last = '';
            if ($m = ttt_check_name(auth_post('firstName'), 'First name', $first)) { $errors['firstName'] = $m; }
            if ($m = ttt_check_name(auth_post('lastName'), 'Last name', $last)) { $errors['lastName'] = $m; }
            if ($errors) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => $errors]);
            }
            $user = ttt_user_patch($user['id'], ['first_name' => $first, 'last_name' => $last]);
            ttt_json(['ok' => true, 'user' => ttt_user_public($user), 'message' => 'Your profile has been updated.']);
        }

        case 'password': {
            ttt_auth_guard_post();
            $user = auth_require_user();
            if (!ttt_rate_key('chpw|' . $user['id'], 5, 900, false)) {
                auth_fail('Too many attempts. Please try again in 15 minutes.', 429);
            }
            if (!password_verify(auth_post('currentPassword'), $user['password_hash'])) {
                ttt_rate_key('chpw|' . $user['id'], 5, 900, true);
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => ['currentPassword' => 'Your current password is not correct.']]);
            }
            $new = auth_post('newPassword');
            if ($m = ttt_check_password($new, $user['email'], $user['first_name'], $user['last_name'])) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => ['newPassword' => $m]]);
            }
            if (hash_equals(auth_post('currentPassword'), $new)) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => ['newPassword' => 'The new password must be different from the current one.']]);
            }
            $now = time();
            ttt_user_patch($user['id'], ['password_hash' => ttt_hash_password($new), 'pw_changed_at' => $now]);
            ttt_rate_key_clear('chpw|' . $user['id']);
            // every other device is signed out (their login_at is older than pw_changed_at); this one stays
            session_regenerate_id(true);
            $_SESSION['login_at'] = $now;
            ttt_json(['ok' => true, 'csrf' => $_SESSION['csrf'], 'message' => 'Your password has been changed. Other devices have been signed out.']);
        }

        case 'delete': {
            ttt_auth_guard_post();
            $user = auth_require_user();
            if (!ttt_rate_key('delacc|' . $user['id'], 5, 900, true)) {
                auth_fail('Too many attempts. Please try again in 15 minutes.', 429);
            }
            if (!password_verify(auth_post('password'), $user['password_hash'])) {
                auth_fail('Please correct the highlighted fields.', 422, ['errors' => ['password' => 'Your password is not correct.']]);
            }
            $id = $user['id'];
            ttt_update_records(TTT_USERS_STORE, function (array $users) use ($id) {
                return array_values(array_filter($users, function ($u) use ($id) { return ($u['id'] ?? '') !== $id; }));
            });
            try {                                              // their reviews and profile photo go with the account
                require_once __DIR__ . '/lib/reviews.php';
                ttt_reviews_delete_user($id);
            } catch (Throwable $e) {
                error_log('[ttt-accounts] review cleanup failed: ' . $e->getMessage());
            }
            ttt_user_logout();
            ttt_json(['ok' => true, 'message' => 'Your account has been deleted.']);
        }

        default:
            auth_fail('Unknown action.', 404);
    }
} catch (Throwable $e) {
    error_log('[ttt-accounts] ' . $action . ' failed: ' . $e->getMessage());
    auth_fail('Something went wrong on our side. Please try again later.', 500);
}
