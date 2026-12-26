<?php
/**
 * Public reviews API.   /api/reviews.php?action=<name>
 *
 *   GET  list    [limit=6 offset=0 service= rating=]  -> {summary, reviews[], hasMore}     (published reviews only)
 *   GET  person  id=<review id>                       -> {person{name, photo, since, count, average, reviews[]}}
 *   GET  mine                                         -> {authenticated, csrf, profile, reviews[], services}   (signed-in user)
 *   POST save    service rating title body displayName [photo file] [removePhoto=1]       (signed-in, CSRF)
 *   POST delete  id=<review id>                                                           (signed-in, CSRF; own reviews only)
 *
 * Reviews are written by signed-in account holders only. Every POST needs the same-origin check + CSRF token
 * (shared with api/auth.php), a honeypot field and per-IP / per-user rate limits.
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

function rv_require_user(): array
{
    $u = ttt_user_current();
    if (!$u) {
        rv_fail('Please sign in to continue.', 401, ['signedOut' => true]);
    }
    return $u;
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
            $user = ttt_user_current();
            if (!$user) {
                ttt_json(['ok' => true, 'authenticated' => false]);
            }
            ttt_json(['ok' => true, 'authenticated' => true, 'csrf' => ttt_csrf_token(),
                      'services' => TTT_REVIEW_SERVICES, 'autoPublish' => TTT_REVIEWS_AUTO_PUBLISH] + ttt_reviews_mine($user));
        }

        case 'save': {
            ttt_auth_guard_post();
            if (trim(rv_post('website')) !== '') {                                   // honeypot
                ttt_json(['ok' => true, 'message' => 'Thank you for your review.']);
            }
            $user = rv_require_user();
            if (!ttt_rate_limit('review', 20, 3600, false) || !ttt_rate_key('review|' . $user['id'], 10, 3600, true)) {
                rv_fail('You are sending reviews too quickly. Please try again in a little while.', 429);
            }
            ttt_rate_limit('review', 20, 3600, true);

            [$clean, $errors] = ttt_review_validate($_POST);
            $name = '';
            if ($m = ttt_review_clean_name(rv_post('displayName'), $name)) {
                $errors['displayName'] = $m;
            }
            if ($errors) {
                rv_fail('Please correct the highlighted fields.', 422, ['errors' => $errors]);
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
                [$row, $wasNew] = ttt_review_save($user, $name, $clean, $photo);
            } catch (Throwable $e) {
                if ($photo) {
                    ttt_review_delete_photo_files($photo);
                }
                throw $e;
            }
            $review = ttt_review_public($row) + ['status' => $row['status']];
            $msg = $row['status'] === 'pending'
                ? 'Thank you! Your review has been received and will appear once it is approved.'
                : ($row['status'] === 'hidden' ? 'Your review has been updated.' : ($wasNew ? 'Thank you! Your review is now live.' : 'Your review has been updated.'));
            ttt_json(['ok' => true, 'message' => $msg, 'review' => $review, 'created' => $wasNew] + ttt_reviews_mine($user));
        }

        case 'delete': {
            ttt_auth_guard_post();
            $user = rv_require_user();
            $id = rv_post('id');
            if (!rv_valid_id($id) || !ttt_review_delete_own($user['id'], $id)) {
                rv_fail('Review not found.', 404);
            }
            ttt_json(['ok' => true, 'message' => 'Your review has been deleted.'] + ttt_reviews_mine($user));
        }

        default:
            rv_fail('Unknown action.', 404);
    }
} catch (Throwable $e) {
    error_log('[ttt-reviews] ' . $action . ' failed: ' . $e->getMessage());
    rv_fail('Something went wrong on our side. Please try again later.', 500);
}
