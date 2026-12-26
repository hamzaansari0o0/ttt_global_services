<?php
/**
 * Public reviews API.   /api/reviews.php?action=<name>
 *
 *   GET  list    [limit=6 offset=0 service= rating=]  -> {summary, reviews[], hasMore}     (published reviews only)
 *   GET  person  id=<review id>                       -> {person{name, photo, since, count, average, reviews[]}}
 *   GET  mine                                         -> {authenticated, csrf, profile, reviews[], services}   (own reviews + saved profile)
 *   POST save    service rating title body displayName location phone [photo file] [removePhoto=1]   (CSRF)
 *   POST delete  id=<review id>                                                           (CSRF; own reviews only)
 *
 * Anyone can write a review - with or without an account. Account holders are recognised by their session, guests by a private
 * cookie (so the same browser can edit / delete its own reviews later). The phone number is stored for the admin only and is never
 * returned by any public endpoint. Every POST needs the same-origin check + CSRF token (shared with api/auth.php), a honeypot,
 * a minimum "time to write" and per-IP / per-owner / per-phone rate limits.
 */
require __DIR__ . '/lib/bootstrap.php';
require __DIR__ . '/lib/users.php';
require __DIR__ . '/lib/reviews.php';

function rv_fail(string $message, int $status = 400, array $extra = []): void
{
    ttt_json(array_merge(['ok' => false, 'message' => $message], $extra), $status);
}

function rv_post(string $key): string
{
    $v = $_POST[$key] ?? '';
    return is_string($v) ? $v : '';
}

/**
 * The person writing: the signed-in account holder, otherwise a guest recognised by the private cookie.
 * $create = true issues a new guest token when there is none yet (only when a review is being saved).
 * Returns null for a guest without cookie when $create is false.
 */
function rv_owner(bool $create): ?array
{
    $u = ttt_user_current();
    if ($u) {
        return ttt_review_owner_user($u);
    }
    $token = (string) ($_COOKIE[TTT_REVIEW_GUEST_COOKIE] ?? '');
    $fresh = false;
    if (!preg_match('/^[a-f0-9]{48}$/', $token)) {
        if (!$create) {
            return null;
        }
        $token = bin2hex(random_bytes(24));
        $fresh = true;
    }
    $hash = hash('sha256', $token);
    $id = $fresh ? null : ttt_review_guest_find(ttt_reviews_db(), $hash);
    return ['id' => $id ?: 'g_' . bin2hex(random_bytes(8)), 'email' => '', 'verified' => 0, 'guest' => true, 'hash' => $hash, 'token' => $token, 'name' => ''];
}

function rv_remember_guest(array $owner): void
{
    if (!empty($owner['guest']) && !empty($owner['token'])) {
        setcookie(TTT_REVIEW_GUEST_COOKIE, $owner['token'], ['expires' => time() + 3 * 365 * 86400, 'path' => '/', 'secure' => ttt_is_https(), 'httponly' => true, 'samesite' => 'Lax']);
    }
}

function rv_valid_id(string $id): bool
{
    return (bool) preg_match('/^rv_[a-f0-9]{12}$/', $id);
}

$action = (string) ($_GET['action'] ?? 'list');

if (!ttt_reviews_available()) {
    rv_fail('Reviews are temporarily unavailable.', 503, ['unavailable' => true]);
}

try {
    switch ($action) {

        case 'list': {
            $limit = max(1, min(12, (int) ($_GET['limit'] ?? 6)));
            $offset = max(0, min(5000, (int) ($_GET['offset'] ?? 0)));
            $service = is_string($_GET['service'] ?? null) ? $_GET['service'] : '';
            $rating = (int) ($_GET['rating'] ?? 0);
            [$reviews, $more] = ttt_reviews_list($limit, $offset, $service, $rating);
            ttt_json(['ok' => true, 'summary' => ttt_reviews_summary(), 'reviews' => $reviews, 'hasMore' => $more]);
        }

        case 'person': {
            $id = (string) ($_GET['id'] ?? '');
            $person = rv_valid_id($id) ? ttt_reviews_person($id) : null;
            if (!$person) {
                rv_fail('This review is no longer available.', 404);
            }
            ttt_json(['ok' => true, 'person' => $person]);
        }

        case 'mine': {
            $owner = rv_owner(false);
            $signedIn = (bool) ttt_user_current();
            ttt_csrf_token();                                                         // starts the session used for the CSRF token
            $_SESSION['rv_open'] = time();                                            // "time to write" check in save
            ttt_json(['ok' => true, 'authenticated' => $signedIn, 'guest' => !$signedIn, 'csrf' => ttt_csrf_token(),
                      'services' => TTT_REVIEW_SERVICES, 'autoPublish' => $signedIn ? TTT_REVIEWS_AUTO_PUBLISH : TTT_REVIEWS_GUEST_AUTO_PUBLISH]
                     + ttt_reviews_mine($owner['id'] ?? '', $owner['name'] ?? ''));
        }

        case 'save': {
            ttt_auth_guard_post();
            if (trim(rv_post('website')) !== '') {                                   // honeypot
                ttt_json(['ok' => true, 'message' => 'Thank you for your review.']);
            }
            $opened = (int) ($_SESSION['rv_open'] ?? 0);
            if (!$opened || time() - $opened < 3 || time() - $opened > 86400) {
                rv_fail($opened ? 'Please take a moment to write your review, then press Post review again.' : 'Your session has expired. Please refresh the page and try again.', $opened ? 429 : 403, $opened ? [] : ['csrf' => true]);
            }
            $owner = rv_owner(true);
            if (!ttt_rate_limit('review', 20, 3600, false) || !ttt_rate_key('review|' . $owner['id'], 10, 3600, true)
                || ($owner['guest'] && !ttt_rate_limit('review-guest', 8, 3600, false))) {
                rv_fail('You are sending reviews too quickly. Please try again in a little while.', 429);
            }

            [$clean, $errors] = ttt_review_validate($_POST);
            $name = $location = $phone = '';
            if ($m = ttt_review_clean_name(rv_post('displayName'), $name)) {
                $errors['displayName'] = $m;
            }
            if ($m = ttt_review_clean_location(rv_post('location'), $location)) {
                $errors['location'] = $m;
            }
            if ($m = ttt_review_clean_phone(rv_post('phone'), $phone)) {
                $errors['phone'] = $m;
            }
            if (!$errors && !empty($clean['service']) && ttt_review_phone_conflict($phone, $clean['service'], $owner['id'])) {
                $errors['phone'] = 'A review for this service has already been posted with this phone number.';
            }
            if (!$errors && !ttt_rate_key('review-phone|' . ttt_review_phone_key($phone), 6, 86400, true)) {
                rv_fail('Too many reviews were sent with this phone number today. Please try again tomorrow.', 429);
            }
            if ($errors) {
                rv_fail('Please correct the highlighted fields.', 422, ['errors' => $errors]);
            }
            ttt_rate_limit('review', 20, 3600, true);
            if ($owner['guest']) {
                ttt_rate_limit('review-guest', 8, 3600, true);
            }

            $photo = null;                                                            // null = keep the current photo
            if (!empty($_FILES['photo']) && is_array($_FILES['photo'])) {
                [$stem, $err] = ttt_review_process_photo($_FILES['photo']);
                if ($err) {
                    rv_fail('Please correct the highlighted fields.', 422, ['errors' => ['photo' => $err]]);
                }
                if ($stem) {
                    $photo = $stem;
                }
            }
            if ($photo === null && rv_post('removePhoto') === '1') {
                $photo = '';
            }
            try {
                [$row, $wasNew] = ttt_review_save($owner, $name, ['phone' => $phone, 'location' => $location], $clean, $photo);
            } catch (Throwable $e) {
                if ($photo) {
                    ttt_review_delete_photo_files($photo);
                }
                throw $e;
            }
            rv_remember_guest($owner);
            $_SESSION['rv_open'] = time();
            $review = ttt_review_public($row) + ['status' => $row['status']];
            $msg = $row['status'] === 'pending'
                ? 'Thank you! Your review has been received and will appear once it is approved.'
                : ($row['status'] === 'hidden' ? 'Your review has been updated.' : ($wasNew ? 'Thank you! Your review is now live.' : 'Your review has been updated.'));
            ttt_json(['ok' => true, 'message' => $msg, 'review' => $review, 'created' => $wasNew] + ttt_reviews_mine($owner['id'], $owner['name']));
        }

        case 'delete': {
            ttt_auth_guard_post();
            $owner = rv_owner(false);
            $id = rv_post('id');
            if (!$owner || !rv_valid_id($id) || !ttt_review_delete_own($owner['id'], $id)) {
                rv_fail('Review not found.', 404);
            }
            ttt_json(['ok' => true, 'message' => 'Your review has been deleted.'] + ttt_reviews_mine($owner['id'], $owner['name']));
        }

        default:
            rv_fail('Unknown action.', 404);
    }
} catch (Throwable $e) {
    error_log('[ttt-reviews] ' . $action . ' failed: ' . $e->getMessage());
    rv_fail('Something went wrong on our side. Please try again later.', 500);
}
